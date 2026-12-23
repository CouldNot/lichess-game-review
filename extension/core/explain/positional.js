// Positional helpers shared by move review and coaching.
import { Chess } from '../../vendor/chess.js';
import { exchangeGain } from '../exchange.js';
import {
  NAMES, RAYS, VAL, isHangingAfter, isUndefendedCapture, moveOnBoard, netCaptureValue, sqName, toMoveObj,
} from './board.js';
import { firstPieceAlongRay } from './tactics.js';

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

const capturesOn = (fen) => new Chess(fen).moves({ verbose: true }).filter((move) => move.captured);

function captureProbe(fen, color) {
  const parts = fen.split(' ');
  parts[1] = color;
  parts[3] = '-';
  return parts.join(' ');
}

// A recapture can lose material on another square. Count that payoff only if the reply makes it available.
export function holdsCaptureThreat(take) {
  const prize = VAL[take.captured];
  const beforeReply = captureProbe(take.after, take.color);
  return capturesOn(take.after).every((reply) => {
    if (reply.promotion) return false;
    if (netCaptureValue(reply) < prize) return true;
    if (reply.to !== take.to) return false;
    return capturesOn(reply.after).some((payoff) => payoff.to !== take.to && !payoff.promotion
      && prize + netCaptureValue(payoff) > VAL[reply.captured]
      && netCaptureValue(moveOnBoard(beforeReply, payoff.lan)) <= 0);
  });
}

/** Find an existing capture that a quiet move makes profitable, including replies on other squares. */
export function newCaptureThreat(before, after, move) {
  if (move.captured || move.promotion || before.inCheck() || after.inCheck() || exchangeGain(after, move.to) > 0) return null;
  const prior = capturesOn(before.fen()).filter((take) => !take.promotion && !take.isEnPassant())
    .sort((a, b) => VAL[b.captured] - VAL[a.captured]);
  const probe = captureProbe(after.fen(), move.color);
  for (const oldTake of prior) {
    if (oldTake.from === move.from || netCaptureValue(oldTake) > 0) continue;
    const take = moveOnBoard(probe, oldTake.lan);
    if (take?.captured === oldTake.captured && holdsCaptureThreat(take)
      && !prior.some((priorTake) => priorTake.to === take.to && holdsCaptureThreat(priorTake))) {
      return { target: NAMES[take.captured], targetId: take.to, attackUci: take.lan };
    }
  }
  return null;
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
