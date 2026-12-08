// Tier 2 & 3 piece-action, pawn-structure, coordination, and king-safety detectors.
import { Chess } from '../../vendor/chess.js';
import { MATERIAL } from '../config.js';
import { exchangeGain } from '../exchange.js';
import { positionKey } from '../position.js';
import {
  NAMES, RAYS, VAL, detectPieceAttack, detectSavesPiece, isDefendedByPawn, isHangingAfter, isSquareDefendedBy, isUndefendedCapture, moveOnBoard, netCaptureValue, sqName, toMoveObj,
} from './board.js';
import {
  detectForkTargets, detectNewPinOrSkewer, firstPieceAlongRay, pvNetMaterialChange,
} from './tactics.js';

export function isPassedPawn(board, file, rankIdx, color) {
  const step = color === 'w' ? -1 : 1;
  for (let r = rankIdx + step; r >= 0 && r < 8; r += step) {
    for (let df = -1; df <= 1; df++) {
      const f = file + df;
      if (f < 0 || f > 7) continue;
      const sq = board[r][f];
      if (sq && sq.type === 'p' && sq.color !== color) return false;
    }
  }
  return true;
}

export function createsPassedPawn(before, after, move) {
  if (move.piece !== 'p' || move.promotion) return false;
  const file = (square) => square.charCodeAt(0) - 97;
  const rank = (square) => 8 - Number(square[1]);
  return !isPassedPawn(before, file(move.from), rank(move.from), move.color)
    && isPassedPawn(after, file(move.to), rank(move.to), move.color);
}

/** Find an enemy passer whose advance or promotion is blocked by the move. */
export function passedPawnBlockade(move, after) {
  if (move.captured || move.piece === 'p' || after.inCheck()) return null;
  const board = after.board();
  const file = move.to.charCodeAt(0) - 97;
  const rank = 8 - Number(move.to[1]);
  const opponent = after.turn();
  const towardPawn = opponent === 'w' ? 1 : -1;
  const immediate = rank + towardPawn;
  const promotionSquare = rank === (opponent === 'w' ? 0 : 7);
  let pawnRank = immediate;
  let pawn = board[pawnRank]?.[file];

  // A piece on the promotion square can stop a sixth-rank passer with one square to advance.
  if (!pawn && promotionSquare) {
    pawnRank += towardPawn;
    pawn = board[pawnRank]?.[file];
  }
  if (pawn?.type !== 'p' || pawn.color !== opponent || !isPassedPawn(board, file, pawnRank, opponent)
    || exchangeGain(after, move.to) > 0) return null;
  return { kind: promotionSquare && pawnRank === immediate ? 'promotion' : 'advance', pawn: sqName(file, pawnRank) };
}

export function explainPassedPawnBlockade(kind) {
  return kind === 'promotion' ? 'This occupies the promotion square.' : 'This blockades a passed pawn.';
}

export function allowsOccupationOfPromotionSquare(fen, uci, replyUci) {
  const push = moveOnBoard(fen, uci);
  if (!push || push.piece !== 'p' || push.promotion || push.to[1] !== (push.color === 'w' ? '7' : '2')) return false;
  const reply = moveOnBoard(push.after, replyUci);
  return Boolean(reply && reply.to[0] === push.to[0] && passedPawnBlockade(reply, new Chess(reply.after))?.kind === 'promotion');
}

export function isOpenOrSemiOpenFile(board, file, color) {
  for (let r = 0; r < 8; r++) {
    const sq = board[r][file];
    if (sq && sq.type === 'p' && sq.color === color) return false;
  }
  return true;
}

export function isCompletelyOpenFile(board, file) {
  for (let r = 0; r < 8; r++) {
    const sq = board[r][file];
    if (sq && sq.type === 'p') return false;
  }
  return true;
}

function pieceBehindPin(board, targetSq, pinnerSq) {
  const file = targetSq.charCodeAt(0) - 97;
  const rank = 8 - Number(targetSq[1]);
  const pinnerFile = pinnerSq.charCodeAt(0) - 97;
  const pinnerRank = 8 - Number(pinnerSq[1]);
  if (!RAYS[board[pinnerRank][pinnerFile]?.type]) return null;
  return firstPieceAlongRay(board, file, rank, Math.sign(file - pinnerFile), Math.sign(rank - pinnerRank));
}

function isPinnedToKing(board, targetSq, pinnerSq, color) {
  const rear = pieceBehindPin(board, targetSq, pinnerSq);
  return rear?.piece.type === 'k' && rear.piece.color !== color;
}

/** An apparent recapture can leave a second target without its defender. */
export function overloadAtCapture(fen, uci) {
  const first = moveOnBoard(fen, uci);
  if (!first?.captured || first.promotion) return null;
  const after = new Chess(first.after);
  const recaptures = after.moves({ verbose: true }).filter((move) => move.to === first.to && move.captured);
  if (recaptures.length !== 1) return null;
  const [recapture] = recaptures;
  const exchange = VAL[first.captured] - VAL[recapture.captured];
  if (exchange > 0 || netCaptureValue(recapture) < 0) return null;

  const before = new Chess(fen);
  const exposed = new Chess(recapture.after);
  for (const payoff of exposed.moves({ verbose: true })) {
    if (!payoff.captured || payoff.to === first.to || payoff.to === recapture.from
      || !before.attackers(payoff.to, recapture.color).includes(recapture.from)) continue;
    const value = netCaptureValue(payoff);
    if (exchange + value <= 0) continue;
    const oldCapture = moveOnBoard(fen, payoff.lan);
    if (oldCapture?.captured !== payoff.captured || netCaptureValue(oldCapture) > 0) continue;
    const oldDefense = moveOnBoard(oldCapture.after, recapture.from + payoff.to);
    if (!oldDefense?.captured || netCaptureValue(oldDefense) <= 0) continue;
    return first.captured;
  }
  return null;
}

export function explainOverload(piece, prefix) {
  const target = piece === 'p' ? 'a pawn' : 'material';
  return `${prefix} ${target} by overloading a defender.`;
}

export function overloadInLine(fen, pv) {
  if (!pv?.[0]) return null;
  const direct = overloadAtCapture(fen, pv[0]);
  if (direct || !pv[2]) return direct;
  const setup = moveOnBoard(fen, pv[0]);
  if (!setup?.san.endsWith('+')) return null;
  const response = moveOnBoard(setup.after, pv[1]);
  return response ? overloadAtCapture(response.after, pv[2]) : null;
}

/** A legal move off a relative pin can let the pinning piece take a more valuable target. */
function captureExposedByPin(move, pinnerSq) {
  if (!move || !pinnerSq) return null;
  const before = new Chess(move.before);
  const pinner = before.get(pinnerSq);
  if (!pinner || pinner.color === move.color || !before.attackers(move.from, pinner.color).includes(pinnerSq)) return null;
  const rear = pieceBehindPin(before.board(), move.from, pinnerSq);
  if (!rear || rear.piece.color !== move.color || rear.piece.type === 'k'
    || VAL[rear.piece.type] <= VAL[move.piece]) return null;
  const take = moveOnBoard(move.after, pinnerSq + rear.square);
  return netCaptureValue(take) > (VAL[move.captured] ?? 0) ? take : null;
}

export function ignoresRelativePin(fen, uci, bestUci, replyUci) {
  if (!bestUci || bestUci === uci || !replyUci) return false;
  const played = moveOnBoard(fen, uci);
  const punishment = captureExposedByPin(played, replyUci.slice(0, 2));
  if (punishment?.lan !== replyUci) return false;
  const best = moveOnBoard(fen, bestUci);
  if (!best) return false;
  const playedLoss = netCaptureValue(punishment) - (VAL[played.captured] ?? 0);
  const bestLoss = netCaptureValue(moveOnBoard(best.after, replyUci)) - (VAL[best.captured] ?? 0);
  return playedLoss > bestLoss;
}

/** Check whether aligning two sliders makes a capture more profitable. */
export function coordinatesSliders(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const chess = new Chess(fen);
    const move = chess.move(toMoveObj(uci));
    if (!RAYS[move.piece] || move.captured || chess.inCheck() || exchangeGain(chess, move.to) > 0) return false;

    const board = chess.board();
    const file = move.to.charCodeAt(0) - 97;
    const rank = 8 - Number(move.to[1]);
    const moved = { square: move.to, piece: chess.get(move.to) };
    const ownTurn = chess.fen().split(' ');
    ownTurn[1] = move.color;
    ownTurn[3] = '-';
    const after = ownTurn.join(' ');
    for (const [df, dr] of RAYS[move.piece]) {
      const ahead = firstPieceAlongRay(board, file, rank, df, dr);
      if (!ahead) continue;
      const movedFront = ahead.piece.color !== move.color;
      const rear = movedFront ? firstPieceAlongRay(board, file, rank, -df, -dr) : moved;
      const front = movedFront ? moved : ahead;
      const other = movedFront ? rear : front;
      if (other?.piece.color !== move.color
        || !RAYS[other.piece.type]?.some(([f, r]) => f === df && r === dr)
        || (move.piece === 'r' && other.piece.type === 'r')) continue;
      const target = movedFront ? ahead : firstPieceAlongRay(board,
        front.square.charCodeAt(0) - 97, 8 - Number(front.square[1]), df, dr);
      if (!target || target.piece.color === move.color || target.piece.type === 'k') continue;

      const capture = front.square + target.square;
      const supported = moveOnBoard(after, capture);
      if (!supported?.captured) continue;
      const withSupport = new Chess(supported.after);
      const cost = exchangeGain(withSupport, target.square);
      if (cost >= VAL[supported.captured]) continue;

      if (movedFront) {
        withSupport.remove(rear.square);
        if (exchangeGain(withSupport, target.square) > cost) return true;
      } else {
        const earlier = moveOnBoard(fen, capture);
        if (earlier?.captured === supported.captured
          && exchangeGain(new Chess(earlier.after), target.square) > cost) return true;
      }
    }
  } catch {}
  return false;
}

export function stackingExplanation(color) {
  return `By stacking pieces, ${color === 'w' ? 'White' : 'Black'} improves coordination.`;
}

function firstExchangesEqualMaterial(fen, line) {
  if (!line?.[0] || !line[1]) return false;
  const first = moveOnBoard(fen, line[0]);
  if (!first?.captured || first.promotion) return false;
  const recapture = moveOnBoard(first.after, line[1]);
  return recapture?.to === first.to && !recapture.promotion && VAL[first.captured] === VAL[recapture.captured]
    && exchangeGain(new Chess(recapture.after), first.to) === 0;
}

export function coordinatesBeforeEqualTrade(fen, uci, bestPv) {
  return Boolean(uci && bestPv?.[2] === uci
    && firstExchangesEqualMaterial(fen, bestPv) && coordinatesSliders(fen, uci));
}

/** Find a safe move that adds an attacker, preferring pressure on an already pinned target. */
export function detectAddedPressure(fenBefore, uci, { allowCapture = false } = {}) {
  if (!fenBefore || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    const beforeBoard = before.board();
    const after = new Chess(fenBefore);
    const m = after.move(toMoveObj(uci));
    if (!m || (m.captured && !allowCapture)) return null;
    const hanging = isHangingAfter(after, m.to);
    const capturesOfAttacker = hanging ? after.moves({ verbose: true }).filter((move) => move.to === m.to && move.captured) : [];
    const afterBoard = after.board();
    const f = after.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const caps = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'k');
    caps.sort((a, b) => VAL[b.captured] - VAL[a.captured]);
    let first;
    for (const c of caps) {
      const attBefore = before.attackers(c.to, m.color);
      const attAfter = after.attackers(c.to, m.color);
      if (!attBefore.length || attAfter.length <= attBefore.length) continue;
      const pressure = { piece: NAMES[c.captured], targetSq: c.to, attackerSq: m.to, color: m.color, fenAfter: after.fen() };
      if (hanging) {
        if (netCaptureValue(c) > 0 && capturesOfAttacker.length && capturesOfAttacker.every((reply) =>
          reply.from === c.to && attBefore.some((pinner) => captureExposedByPin(reply, pinner)))) {
          return { ...pressure, relativePin: true };
        }
        continue;
      }
      if (!attBefore.includes(m.from) && attBefore.some((sq) =>
        isPinnedToKing(beforeBoard, c.to, sq, m.color)
        && attAfter.includes(sq) && isPinnedToKing(afterBoard, c.to, sq, m.color))) {
        return { ...pressure, pinned: true };
      }
      first ??= pressure;
    }
    return first ?? null;
  } catch { return null; }
}

export function pressuresPinnedPiece(fen, uci) {
  return Boolean(detectAddedPressure(fen, uci)?.pinned);
}

export function addsPressureToPinnedTarget(fen, uci, targetSq) {
  const pressure = detectAddedPressure(fen, uci);
  return Boolean(pressure?.pinned && pressure.targetSq === targetSq);
}

function pinnedPressureWinsMaterial(pressure, continuation) {
  if (!pressure?.pinned || !continuation?.length) return false;
  const line = pvNetMaterialChange(pressure.fenAfter, continuation, pressure.color, {
    targetSq: pressure.targetSq, sliderSq: pressure.attackerSq,
  });
  return Boolean(line?.settledTargetCapture && line.netDelta > 0);
}

export function explainPinnedPressure(pressure, continuation) {
  if (pinnedPressureWinsMaterial(pressure, continuation)) return 'Threatening that pinned piece is going to win material.';
  return pressure.piece === 'pawn'
    ? 'The pawn comes under even more pressure now.'
    : `This adds pressure to the pinned ${pressure.piece}.`;
}

/** Taking the sacrifice can draw a pinning piece onto the pinned piece's capture square. */
export function sacrificeReleasesPinnedPiece(fenBefore, uci, replyPv) {
  const move = moveOnBoard(fenBefore, uci);
  if (!move?.captured || !replyPv?.[1]) return null;
  const takesSacrifice = moveOnBoard(move.after, replyPv[0]);
  if (!takesSacrifice?.captured || takesSacrifice.to !== move.to) return null;
  const released = moveOnBoard(takesSacrifice.after, replyPv[1]);
  if (!released?.captured || released.to !== move.to
    || VAL[move.piece] <= VAL[move.captured] + VAL[released.captured]) return null;

  const before = new Chess(fenBefore);
  return before.attackers(released.from, takesSacrifice.color).includes(takesSacrifice.from)
    && isPinnedToKing(before.board(), released.from, takesSacrifice.from, takesSacrifice.color)
    ? NAMES[move.piece] : null;
}

export function ignoredPinnedCapture(fenAfter, replyUci, best) {
  if (!best || !replyUci) return null;
  const take = moveOnBoard(fenAfter, replyUci);
  if (!take?.captured || take.captured === 'p' || VAL[take.piece] >= VAL[take.captured]) return null;
  const board = new Chess(fenAfter);
  const pieces = board.board();
  const pinner = board.attackers(take.to, take.color).find((sq) =>
    isPinnedToKing(pieces, take.to, sq, take.color));
  if (!pinner || exchangeGain(board, take.to) <= 0) return null;
  const againstBest = moveOnBoard(best.after, replyUci);
  if (againstBest?.captured === take.captured && exchangeGain(new Chess(best.after), take.to) > 0
    && exchangeGain(new Chess(againstBest.after), pinner) <= VAL[take.captured]) return null;
  return NAMES[take.captured];
}

export function replyWinningPinnedPressure(fenAfter, replyUci, replyPv) {
  if (!replyUci || replyPv?.[0] !== replyUci) return null;
  const attackerSq = replyUci.slice(2, 4);
  const continuation = replyPv.slice(1, MATERIAL.plies + 1);
  if (!continuation.some((move) => move.startsWith(attackerSq))) return null;
  const pressure = detectAddedPressure(fenAfter, replyUci);
  return pinnedPressureWinsMaterial(pressure, continuation) ? pressure : null;
}

/** Detect an in-between move (zwischenzug) or counterthreat instead of retreating/recapturing. */
export function detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me) {
  if (!fenBefore || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    if (before.inCheck()) return null;
    const after = new Chess(fenBefore);
    const m = after.move(toMoveObj(uci));
    if (!m || isHangingAfter(after, m.to)) return null;
    const createsThreat = after.inCheck() || Boolean(detectPieceAttack(fenBefore, uci));
    if (!createsThreat) return null;
    // Zwischenzug: opponent just captured, we had a legal recapture, yet played a threat elsewhere (not a routine pawn kick)
    if (prevCaptured && prevUci && m.to !== prevUci.slice(2, 4) && m.piece !== 'p') {
      const prevSq = prevUci.slice(2, 4);
      if (before.moves({ verbose: true }).some((x) => x.to === prevSq && x.captured)) {
        return 'zwischenzug';
      }
    }
    // Counterthreat: another friendly non-pawn piece was in danger and REMAINS undefended (not defended by this move)
    const beforeBoard = before.board();
    const afterBoard = after.board();
    const opp = me === 'w' ? 'b' : 'w';
    const f = fenBefore.split(' ');
    f[1] = opp;
    f[3] = '-';
    const oppProbe = new Chess(f.join(' '));
    const stillUnanswered = oppProbe.moves({ verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k' && x.to !== m.from)
      .some((x) => (VAL[x.captured] > VAL[x.piece] || !isSquareDefendedBy(beforeBoard, x.to, me))
        && !isSquareDefendedBy(afterBoard, x.to, me));
    if (stillUnanswered) {
      return 'counterthreat';
    }
    return null;
  } catch { return null; }
}

/** True if a non-capture pawn push weakens the pawn shield directly in front of the mover's castled king. */
export function weakensKingShield(fenBefore, uci, me) {
  if (!fenBefore || !uci || nonPawnCount(fenBefore) < 8) return false;
  try {
    const c = new Chess(fenBefore);
    const m = c.move(toMoveObj(uci));
    if (!m || m.piece !== 'p' || m.captured || m.from[1] !== (me === 'w' ? '2' : '7')) return false;
    const board = c.board();
    const backR = me === 'w' ? 7 : 0;
    let kf = -1;
    for (let f = 0; f < 8; f++) {
      const sq = board[backR][f];
      if (sq && sq.type === 'k' && sq.color === me) { kf = f; break; }
    }
    if (kf < 0) return false;
    const pf = m.from.charCodeAt(0) - 97;
    if ((kf > 2 && kf < 6) || Math.abs(pf - kf) > 1) return false;
    const innerFile = kf >= 6 ? kf - 1 : kf + 1;
    const twoSquares = Math.abs(Number(m.to[1]) - Number(m.from[1])) === 2;
    if (pf === innerFile || twoSquares) return true;

    // A flank pawn can give the king an escape square when the new pawn position is not contested by a queen.
    const opponent = c.turn();
    return c.attackers(m.from, opponent).length > 0
      || c.attackers(m.to, opponent).some((square) => c.get(square)?.type === 'q');
  } catch { return false; }
}

/** Verify that the opponent's reply pins a piece to the king on its new castled square. */
export function castlesIntoAttack(fen, uci, bestUci, replyUci) {
  const played = moveOnBoard(fen, uci);
  if (!played || !/[kq]/.test(played.flags)) return false;
  const danger = detectNewPinOrSkewer(played.after, replyUci);
  if (danger?.kind !== 'pin' || danger.back !== 'king') return false;
  const best = moveOnBoard(fen, bestUci);
  if (!best) return false;
  const alternative = detectNewPinOrSkewer(best.after, replyUci);
  return alternative?.kind !== 'pin' || alternative.back !== 'king';
}

export function nonPawnCount(fen) {
  return fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length;
}

/** Detect if `uci` defends a friendly non-pawn piece that was hanging before the move. */
export function detectDefendsPiece(fenBefore, uci, { pawnOnly = false } = {}) {
  if (!fenBefore || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    if (before.inCheck()) return null;
    const turn = before.turn();
    const after = new Chess(fenBefore);
    const m = after.move(toMoveObj(uci));
    if (!m) return null;
    const board = before.board();
    const afterBoard = after.board();
    const opp = turn === 'w' ? 'b' : 'w';
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const sq = board[r][f];
        if (!sq || sq.color !== turn || sq.type === 'k' || (sq.type === 'p') !== pawnOnly) continue;
        const name = sqName(f, r);
        if (name === m.from) continue;
        if (isSquareDefendedBy(board, name, opp)
          && !isSquareDefendedBy(board, name, turn)
          && isSquareDefendedBy(afterBoard, name, turn)
          && isSquareDefendedBy(afterBoard, name, opp)
          && (!pawnOnly || !isHangingAfter(after, name))) {
          return NAMES[sq.type];
        }
      }
    }
    return null;
  } catch { return null; }
}

// An interposition protects a piece by putting the mover on the attacker's ray.
export function blocksAttackOn(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const after = new Chess(fen);
    if (after.inCheck()) return null;
    const move = after.move(toMoveObj(uci));
    if (after.inCheck() || isHangingAfter(after, move.to)) return null;

    const prior = fen.split(' ');
    prior[1] = after.turn();
    prior[3] = '-';
    const opponent = new Chess(prior.join(' '));
    const captures = opponent.moves({ verbose: true }).filter((capture) =>
      capture.captured && capture.captured !== 'k' && capture.to !== move.from
      && ['b', 'r', 'q'].includes(capture.piece));
    for (const attack of captures) {
      const loosePawn = attack.captured === 'p' && exchangeGain(opponent, attack.to) > 0;
      if (!(loosePawn || VAL[attack.captured] > VAL[attack.piece] || isUndefendedCapture(opponent, attack))) continue;
      if (attack.from === move.to || isHangingAfter(after, attack.to)) continue;
      if (after.attackers(attack.to).includes(attack.from)) continue;
      const { from, to } = attack;
      const df = Math.sign(to.charCodeAt(0) - from.charCodeAt(0));
      const dr = Math.sign(Number(to[1]) - Number(from[1]));
      let file = from.charCodeAt(0) + df;
      let rank = Number(from[1]) + dr;
      while (file !== to.charCodeAt(0) || rank !== Number(to[1])) {
        if (move.to === String.fromCharCode(file) + rank) return { piece: NAMES[attack.captured], target: to };
        file += df;
        rank += dr;
      }
    }
  } catch {}
  return null;
}

/** Find new, profitable captures a quiet piece move threatens against pawns. */
export function threatenedPawnSquares(move) {
  if (!move || move.captured || !'nbrq'.includes(move.piece)) return [];
  const after = new Chess(move.after);
  if (after.inCheck() || isHangingAfter(after, move.to)) return [];
  const before = new Chess(move.before);
  const pass = move.after.split(' ');
  pass[1] = move.color;
  pass[3] = '-';
  return new Chess(pass.join(' ')).moves({ square: move.to, verbose: true })
    .filter((capture) => capture.captured === 'p'
      && !before.attackers(capture.to, move.color).includes(move.from)
      && netCaptureValue(capture) > 0)
    .map((capture) => capture.to);
}

/** Verify a new threat with a profitable capture and a retreat in the evaluated line. */
export function tempoAttack(fen, uci, responseUci) {
  if (!fen || !uci || !responseUci) return null;
  try {
    const chess = new Chess(fen);
    const targetSq = responseUci.slice(0, 2);
    const target = chess.get(targetSq);
    if (!target || !'nbrq'.includes(target.type) || target.color === chess.turn()
      || chess.inCheck() || chess.attackers(targetSq, chess.turn()).includes(uci.slice(0, 2))) return null;

    const move = chess.move(toMoveObj(uci));
    if (move.captured || !'nbrq'.includes(move.piece) || chess.inCheck()
      || VAL[move.piece] === VAL[target.type] || VAL[target.type] < VAL.r
      || !chess.attackers(targetSq, move.color).includes(move.to)
      || exchangeGain(chess, move.to) > 0) return null;
    const pass = chess.fen().split(' ');
    pass[1] = move.color;
    pass[3] = '-';
    const take = moveOnBoard(pass.join(' '), move.to + targetSq);
    if (!take?.captured) return null;
    const cost = exchangeGain(new Chess(take.after), targetSq);
    if (cost >= VAL[target.type]) return null;
    const response = chess.move(toMoveObj(responseUci));
    if (response.to === move.to || chess.attackers(response.to, move.color).includes(move.to)) return null;

    const backRank = move.color === 'w' ? '1' : '8';
    const startingFiles = move.piece === 'n' ? 'bg' : move.piece === 'b' ? 'cf' : '';
    const minorDevelops = move.from[1] === backRank && startingFiles.includes(move.from[0]);
    const rookDevelops = move.piece === 'r' && move.from[1] === backRank && move.from[0] !== move.to[0]
      && isCompletelyOpenFile(chess.board(), move.to.charCodeAt(0) - 97);
    return { piece: NAMES[target.type], square: targetSq, develops: minorDevelops || rookDevelops };
  } catch { return null; }
}

export function tempoAction(tempo) {
  return tempo.develops ? `develop a piece while also winning a tempo on a ${tempo.piece}`
    : `win a tempo by threatening a ${tempo.piece}`;
}

export function explainTempo(tempo) {
  return tempo.develops ? `This develops a piece while also winning a tempo on a ${tempo.piece}.`
    : `This wins a tempo by threatening a ${tempo.piece}.`;
}

export function allowedTempo(fenBefore, fenAfter, bestUci, bestPv, replyUci, replyPv) {
  if (!bestUci || replyPv?.[0] !== replyUci) return '';
  const danger = tempoAttack(fenAfter, replyUci, replyPv?.[1]);
  if (!danger || (!danger.develops && danger.piece !== 'queen')) return '';
  const best = moveOnBoard(fenBefore, bestUci);
  if (!best) return '';
  if (bestPv?.[0] !== bestUci || !bestPv[1]) return '';
  const alternative = tempoAttack(best.after, bestPv[1], bestPv[2]);
  if (alternative?.piece === danger.piece) return '';
  return `This allows the opponent to ${tempoAction(danger)}.`;
}

/** True if a safe queen move offers a queen trade (faces an enemy queen that can legally capture on `m.to`). */
export function detectQueenTradeOffer(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || m.piece !== 'q' || isHangingAfter(chess, m.to)) return false;
    return chess.moves({ verbose: true }).some((om) => om.piece === 'q' && om.to === m.to);
  } catch { return false; }
}

export function lostCastlingRights(fenBefore, fenAfter, color) {
  if (!fenBefore || !fenAfter) return false;
  const b = fenBefore.split(' ')[2] || '-';
  const a = fenAfter.split(' ')[2] || '-';
  const mask = color === 'w' ? /[KQ]/ : /[kq]/;
  return mask.test(b) && !mask.test(a);
}

export function hasFriendlyRookOnFile(board, file, color, excludeRankIdx) {
  for (let r = 0; r < 8; r++) {
    if (r === excludeRankIdx) continue;
    const sq = board[r][file];
    if (sq && sq.type === 'r' && sq.color === color) return true;
  }
  return false;
}

/** Describe the pawn structure created by every legal recapture on a square. */
export function doubledPawnsOnRecapture(chessAfter, square) {
  const recaptures = chessAfter.moves({ verbose: true }).filter((move) => move.to === square && move.captured);
  if (!recaptures.length || recaptures.some((move) => move.piece !== 'p' || move.promotion)) return null;

  const file = square.charCodeAt(0) - 97;
  const color = chessAfter.turn();
  const hasPawn = (board, fileIndex) => board.some((rank) =>
    rank[fileIndex]?.type === 'p' && rank[fileIndex].color === color);
  if (!hasPawn(chessAfter.board(), file)) return null;
  const resultingBoards = recaptures.map(({ after }) => new Chess(after).board());
  if (resultingBoards.every((board) => !hasPawn(board, file - 1) && !hasPawn(board, file + 1))) return 'isolated';

  const backRank = color === 'w' ? 7 : 0;
  const shieldRank = color === 'w' ? 6 : 1;
  const advancedShieldRank = color === 'w' ? '3' : '6';
  const initial = chessAfter.board();
  const kingFile = initial[backRank].findIndex((piece) => piece?.type === 'k' && piece.color === color);
  const standingPawn = initial[shieldRank][file];
  if ('bcgh'.includes('abcdefgh'[kingFile]) && Math.abs(kingFile - file) <= 1 && square[1] === advancedShieldRank
    && standingPawn?.type === 'p' && standingPawn.color === color
    && resultingBoards.every((board) => !isDefendedByPawn(board, square, color))) return 'castle';
  return 'doubled';
}

export function moveDoublesPawns(move, replyUci) {
  if (!move?.captured || move.captured === 'p' || replyUci?.slice(2, 4) !== move.to) return null;
  const recapture = moveOnBoard(move.after, replyUci);
  return recapture?.captured ? doubledPawnsOnRecapture(new Chess(move.after), move.to) : null;
}

export function isKingLuft(board, m) {
  if (m.piece !== 'p') return false;
  const startRank = m.color === 'w' ? '2' : '7';
  const nextRank = m.color === 'w' ? '3' : '6';
  if (m.from[1] !== startRank || m.to[1] !== nextRank || !'gh'.includes(m.to[0])) return false;
  const backRankIdx = m.color === 'w' ? 7 : 0;
  for (const kf of [6, 7]) {
    const sq = board[backRankIdx][kf];
    if (sq && sq.type === 'k' && sq.color === m.color) return true;
  }
  return false;
}

export function connectsRooks(fenBefore, fenAfter, color) {
  if (!fenBefore || !fenAfter) return false;
  const areConnected = (fen) => {
    const board = new Chess(fen).board();
    const r = color === 'w' ? 7 : 0;
    const rooks = [];
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (sq && sq.type === 'r' && sq.color === color) rooks.push(f);
    }
    if (rooks.length !== 2) return false;
    for (let f = rooks[0] + 1; f < rooks[1]; f++) {
      if (board[r][f]) return false;
    }
    return true;
  };
  try {
    return !areConnected(fenBefore) && areConnected(fenAfter);
  } catch { return false; }
}

export function preparesCastling(fenBefore, fenAfter, color) {
  if (!fenBefore || !fenAfter) return false;
  const mask = color === 'w' ? /[KQ]/ : /[kq]/;
  if (!mask.test(fenAfter.split(' ')[2] || '-')) return false;
  try {
    const canCastle = (fen) => {
      const f = fen.split(' ');
      f[1] = color;
      f[3] = '-';
      const c = new Chess(f.join(' '));
      return c.moves({ verbose: true }).some((x) => x.flags.includes('k') || x.flags.includes('q'));
    };
    return !canCastle(fenBefore) && canCastle(fenAfter);
  } catch { return false; }
}

function safePieceMobility(fen, square, color) {
  const setup = fen.split(' ');
  setup[1] = color;
  setup[3] = '-';
  return new Chess(setup.join(' ')).moves({ square, verbose: true })
    .filter((move) => exchangeGain(new Chess(move.after), move.to) <= (VAL[move.captured] ?? 0)).length;
}

/** Count the change in mobility for a minor or major piece on a non-back-rank square. */
export function pieceMobilityGain(fenBefore, uci, { safeOnly = false, allowBackRank = false } = {}) {
  if (!fenBefore || !uci) return 0;
  try {
    const after = new Chess(fenBefore);
    const m = after.move(toMoveObj(uci));
    if (!m || !'nbrq'.includes(m.piece) || (!allowBackRank && '18'.includes(m.to[1]))
      || (safeOnly && after.inCheck()) || isHangingAfter(after, m.to)) return 0;
    if (safeOnly) {
      return safePieceMobility(m.after, m.to, m.color) - safePieceMobility(fenBefore, m.from, m.color);
    }
    const mobBefore = new Chess(fenBefore).moves({ square: m.from }).length;
    const f = after.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const mobAfter = probe.moves({ square: m.to }).length;
    return mobAfter - mobBefore;
  } catch { return 0; }
}

function knightForkNeedsBishopDefense(kick, retreat) {
  const sameSide = kick.after.split(' ');
  sameSide[1] = kick.color;
  sameSide[3] = '-';
  const beforeRetreat = new Chess(sameSide.join(' '));
  const bishopThreat = moveOnBoard(beforeRetreat.fen(), kick.to + retreat.from);
  if (bishopThreat?.captured !== 'b' || netCaptureValue(bishopThreat) < 0) return false;

  return beforeRetreat.moves({ square: kick.to, verbose: true }).some((take) => {
    if (take.captured !== 'p' || netCaptureValue(take) !== VAL.p) return false;
    const defendedTake = moveOnBoard(retreat.after, take.lan);
    const recapture = defendedTake && moveOnBoard(defendedTake.after, retreat.to + take.to);
    return Boolean(recapture?.captured && netCaptureValue(defendedTake) <= 0);
  });
}

/** An attack can drive a bishop back and reduce its safe mobility. */
export function forcesPassiveBishop(fen, pv, playedUci, bestUci) {
  if (!pv?.[1]) return false;
  const kick = moveOnBoard(fen, pv[0]);
  if (!kick || !'pn'.includes(kick.piece) || kick.promotion || (kick.piece === 'n' && kick.captured)) return false;
  const retreat = moveOnBoard(kick.after, pv[1]);
  if (retreat?.piece !== 'b' || retreat.captured || /[+#]$/.test(retreat.san)
    || retreat.from === playedUci?.slice(2, 4)) return false;
  const goesBack = (square) => (Number(square[1]) - Number(retreat.from[1])) * (retreat.color === 'b' ? 1 : -1) > 0;
  if (!goesBack(retreat.to)) return false;
  const attacksKickerFirst = kick.piece === 'n' && bestUci === retreat.from + kick.from;
  if (bestUci?.startsWith(retreat.from) && !goesBack(bestUci.slice(2, 4)) && !attacksKickerFirst) return false;
  const afterKick = new Chess(kick.after);
  if (!afterKick.attackers(retreat.from, kick.color).includes(kick.to)) return false;
  if (kick.piece === 'p' && !detectSavesPiece(kick.after, pv[1], { allowLosingCaptures: true })) return false;
  if (kick.piece === 'n' && (!knightForkNeedsBishopDefense(kick, retreat)
    || exchangeGain(afterKick, kick.to) > 0 || exchangeGain(new Chess(retreat.after), retreat.to) > 0)) return false;

  // An even exchange on the pawn's square does not relieve pressure if a new pawn can kick again.
  for (const take of afterKick.moves({ verbose: true })) {
    if (take.to !== kick.to || take.captured !== kick.piece) continue;
    const gain = netCaptureValue(take);
    if (gain < 0) continue;
    const renewedKick = new Chess(take.after).moves({ verbose: true }).some((reply) =>
      reply.captured && reply.to === kick.to && reply.piece === 'p'
      && new Chess(reply.after).attackers(retreat.from, kick.color).includes(reply.to));
    if (gain > 0 || !renewedKick) return false;
  }
  return safePieceMobility(fen, retreat.from, retreat.color)
    >= safePieceMobility(retreat.after, retreat.to, retreat.color) + 2;
}

/** Verify that the moved piece can take a newly promoted queen. */
export function gainsControlOfPromotionSquare(move) {
  if (!move || move.captured) return false;
  const before = new Chess(move.before);
  const after = new Chess(move.after);
  const opponent = after.turn();
  const penultimateRank = opponent === 'w' ? '7' : '2';
  const promotionRank = opponent === 'w' ? '8' : '1';
  return after.findPiece({ type: 'p', color: opponent }).some((pawn) => {
    if (pawn[1] !== penultimateRank) return false;
    const target = pawn[0] + promotionRank;
    if (after.get(target) || !after.attackers(target, move.color).includes(move.to)
      || before.attackers(target, move.color).length) return false;
    const promotion = moveOnBoard(move.after, pawn + target + 'q');
    return Boolean(promotion && moveOnBoard(promotion.after, move.to + target)?.captured === 'q');
  });
}

/** Describe how a move responds when the mover's king was in check before the move. */
export function classifyCheckResponse(fenBefore, uci) {
  if (!fenBefore || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    if (!before.inCheck()) return null;
    const turn = before.turn();
    const king = before.findPiece({ type: 'k', color: turn })[0];
    const checkingPieces = before.attackers(king, turn === 'w' ? 'b' : 'w');
    const m = before.move(toMoveObj(uci));
    if (!m) return null;
    const capturedSquare = m.flags.includes('e') ? m.to[0] + m.from[1] : m.to;
    if (m.captured && checkingPieces.includes(capturedSquare)) return 'capture';
    return m.piece === 'k' ? 'evade' : 'block';
  } catch { return null; }
}

/** Detect if a Brilliant move ignored an existing attack on a different friendly non-pawn piece. */
export function detectIgnoredThreat(fenBefore, uci, me) {
  if (!fenBefore || !uci) return null;
  try {
    const movedFrom = uci.slice(0, 2);
    const movedTo = uci.slice(2, 4);
    const opp = me === 'w' ? 'b' : 'w';
    const f = fenBefore.split(' ');
    f[1] = opp;
    f[3] = '-';
    const oppProbe = new Chess(f.join(' '));
    const before = new Chess(fenBefore);
    const after = new Chess(fenBefore);
    if (!after.move(toMoveObj(uci))) return null;
    const afterBoard = after.board();
    const threatened = oppProbe.moves({ verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k' && x.to !== movedFrom && x.from !== movedTo)
      .filter((x) => (VAL[x.captured] > VAL[x.piece] || !isSquareDefendedBy(before.board(), x.to, me))
        && !isSquareDefendedBy(afterBoard, x.to, me))
      .sort((a, b) => VAL[b.captured] - VAL[a.captured]);
    if (!threatened.length) return null;
    const piece = before.get(threatened[0].to);
    return piece ? NAMES[piece.type] : null;
  } catch { return null; }
}

export function entersKingZone(board, m) {
  if (!'qrbn'.includes(m.piece)) return false;
  const opp = m.color === 'w' ? 'b' : 'w';
  let kf = -1, kr = -1;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (sq && sq.type === 'k' && sq.color === opp) { kf = f; kr = r; break; }
    }
    if (kf >= 0) break;
  }
  if (kf < 0) return false;
  const f1 = m.from.charCodeAt(0) - 97, r1 = 8 - Number(m.from[1]);
  const f2 = m.to.charCodeAt(0) - 97, r2 = 8 - Number(m.to[1]);
  const d1 = Math.max(Math.abs(f1 - kf), Math.abs(r1 - kr));
  const d2 = Math.max(Math.abs(f2 - kf), Math.abs(r2 - kr));
  return d2 <= 2 && d1 > 2;
}

export function invadesEnemyHalf(m) {
  if (!'qrbn'.includes(m.piece)) return false;
  const r1 = Number(m.from[1]), r2 = Number(m.to[1]);
  return m.color === 'w' ? (r1 <= 4 && r2 >= 5) : (r1 >= 5 && r2 <= 4);
}

export function preparesCentralPawnPush(move, replyUci, pushUci) {
  if (move?.piece !== 'p' || move.captured || move.promotion || !replyUci || !pushUci) return false;
  const target = pushUci.slice(2, 4);
  const centralRank = move.color === 'w' ? '4' : '5';
  if (!'de'.includes(target[0]) || target[1] !== centralRank) return false;

  try {
    const chess = new Chess(move.after);
    chess.move(toMoveObj(replyUci));
    const support = chess.get(move.to);
    const push = chess.move(toMoveObj(pushUci));
    return push.piece === 'p' && !push.captured && support?.type === 'p' && support.color === move.color
      && chess.attackers(push.to, move.color).includes(move.to);
  } catch { return false; }
}

export function supportsCentralPawn(board, m) {
  if (m.piece !== 'p') return false;
  const supRank = m.color === 'w' ? '3' : '6';
  if (m.to[1] !== supRank || !'cdef'.includes(m.to[0])) return false;
  const f = m.to.charCodeAt(0) - 97;
  const aheadR = m.color === 'w' ? 4 : 3; // rank 4 for White (idx 4), rank 5 for Black (idx 3)
  for (const df of [-1, 1]) {
    const tf = f + df;
    if (tf < 3 || tf > 4) continue; // d or e file
    const sq = board[aheadR][tf];
    if (sq && sq.type === 'p' && sq.color === m.color) return true;
  }
  return false;
}

export function preparesFianchetto(board, m) {
  if (m.piece !== 'p') return false;
  const map = m.color === 'w'
    ? { b2b3: [7, 2], g2g3: [7, 5] }
    : { b7b6: [0, 2], g7g6: [0, 5] };
  const bPos = map[m.from + m.to];
  if (!bPos) return false;
  const sq = board[bPos[0]][bPos[1]];
  return Boolean(sq && sq.type === 'b' && sq.color === m.color);
}

export function detectSavesOrDefendsPawn(fenBefore, fenAfter, bestUci, replyUci, me) {
  if (!fenBefore || !fenAfter || !bestUci || !replyUci) return '';
  try {
    const cAfter = new Chess(fenAfter);
    const r = cAfter.move(toMoveObj(replyUci));
    if (!r || r.captured !== 'p') return '';
    const targetSq = r.to;
    // The threatened pawn must have already been on `targetSq` before the played move
    const before = new Chess(fenBefore);
    const pawnBefore = before.get(targetSq);
    if (!pawnBefore || pawnBefore.type !== 'p' || pawnBefore.color !== me) return '';
    if (bestUci.slice(0, 2) === targetSq) return 'Saving the pawn was better.';
    const cBest = new Chess(fenBefore);
    if (!cBest.move(toMoveObj(bestUci))) return '';
    const fenBest = cBest.fen();
    if (!isSquareDefendedBy(before.board(), targetSq, me) && isSquareDefendedBy(cBest.board(), targetSq, me)) {
      return 'Defending the pawn was better.';
    }
    return '';
  } catch { return ''; }
}

/** Identify a previously exposed pawn whose defense explains the engine's recommendation. */
export function defendThreatenedPawn(best, played, replyUci) {
  if (!played || best.to === played.to || best.captured
    || !'qbnr'.includes(best.piece) || /[+#]$/.test(best.san)) return '';
  const before = new Chess(best.before);
  if (before.inCheck()) return '';
  const pass = best.before.split(' ');
  pass[1] = new Chess(best.after).turn();
  pass[3] = '-';
  const opponent = new Chess(pass.join(' '));
  const recommended = new Chess(best.after);
  const actual = new Chess(played.after);
  const replyAgainstBest = moveOnBoard(best.after, replyUci);
  const replyAgainstPlayed = replyAgainstBest && moveOnBoard(played.after, replyUci);
  for (const take of opponent.moves({ verbose: true })) {
    if (take.captured !== 'p' || netCaptureValue(take) <= 0
      || exchangeGain(recommended, take.to) > 0) continue;
    const answered = moveOnBoard(best.after, take.lan);
    const newDefense = recommended.attackers(take.to, best.color).includes(best.to)
      || (answered && moveOnBoard(answered.after, best.to + take.to)?.captured);
    const counterattack = answered && moveOnBoard(answered.after, best.to + take.from)?.captured;
    if (!newDefense && !counterattack) continue;
    if (exchangeGain(actual, take.to) > 0) {
      return 'The better move was to defend a pawn that was under attack.';
    }
    if (newDefense && actual.attackers(take.to, played.color).includes(played.to) && replyAgainstPlayed
      && new Chess(replyAgainstPlayed.after).attackers(take.to, take.color).includes(replyAgainstPlayed.to)
      && exchangeGain(new Chess(replyAgainstBest.after), replyAgainstBest.to) > 0
      && exchangeGain(new Chess(replyAgainstPlayed.after), replyAgainstPlayed.to) === 0) {
      return 'This misses a better way to defend a pawn that was under attack.';
    }
  }
  return '';
}

export function opposingRookChallengesOpenFile(played, best, replyUci) {
  const reply = moveOnBoard(played.after, replyUci);
  if (reply?.piece !== 'r' || reply.captured || reply.from[0] === reply.to[0]) return false;
  const file = reply.to.charCodeAt(0) - 97;
  const after = new Chess(reply.after);
  if (!isCompletelyOpenFile(after.board(), file)) return false;
  const rookCapture = after.moves({ verbose: true }).find((capture) =>
    capture.piece === 'r' && capture.to === reply.to && capture.from[0] === reply.to[0]);
  return Boolean(rookCapture && new Chess(best.after).attackers(rookCapture.from, best.color).includes(best.to)
    && !new Chess(played.after).attackers(rookCapture.from, played.color).includes(played.to));
}

export function passivelyRetreatsWithRook(played, best, replyUci) {
  if (played.piece !== 'r' || !replyUci) return false;
  const attacker = replyUci.slice(0, 2);
  if (!new Chess(best.before).attackers(best.from, best.color === 'w' ? 'b' : 'w').includes(attacker)
    || !new Chess(best.after).attackers(attacker, best.color).includes(best.to)
    || new Chess(played.after).attackers(attacker, played.color).includes(played.to)) return false;
  return Boolean(detectForkTargets(played.after, replyUci)?.some((target) => target.to === played.to));
}

/** A quiet queen escape can give up the chance to turn the attack back on its source. */
export function queenEscapeLosesCounterplay(fen, uci, bestUci) {
  if (!uci || !bestUci || uci === bestUci || uci.slice(0, 2) !== bestUci.slice(0, 2)) return false;
  const played = moveOnBoard(fen, uci);
  if (played?.piece !== 'q' || played.captured || /[+#]$/.test(played.san)) return false;
  const best = moveOnBoard(fen, bestUci);
  if (!best || best.captured || /[+#]$/.test(best.san)
    || !detectSavesPiece(fen, bestUci, { allowLosingCaptures: true })
    || !detectSavesPiece(fen, uci, { allowLosingCaptures: true })) return false;

  const before = new Chess(fen);
  if (before.inCheck()) return false;
  const attackers = before.attackers(best.from, best.color === 'w' ? 'b' : 'w');
  const threats = (move) => {
    const fields = move.after.split(' ');
    fields[1] = move.color;
    fields[3] = '-';
    return new Chess(fields.join(' ')).moves({ square: move.to, verbose: true })
      .filter((capture) => capture.captured && netCaptureValue(capture) > 0);
  };
  return threats(best).some((capture) => capture.captured !== 'p' && attackers.includes(capture.to))
    && threats(played).length === 0;
}

