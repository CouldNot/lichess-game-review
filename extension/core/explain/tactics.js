// Tier 1 concrete tactical motif detectors (forks, pins, skewers, discoveries, traps, PV material).
import { Chess } from '../../vendor/chess.js';
import { MATERIAL } from '../config.js';
import { exchangeGain } from '../exchange.js';
import { createsLadderThreat, ladderMateInLine } from '../ladder.js';
import { positionKey } from '../position.js';
import { queenLossAfterEvasion } from '../evasion.js';
import {
  DIAG, NAMES, ORTH, RAYS, VAL, detectPieceAttack, detectSavesPiece, isDefendedByPawn, isHangingAfter, isSquareDefendedBy, isUndefendedCapture, moveOnBoard, netCaptureValue, sqName, toMoveObj,
} from './board.js';

/**
 * Detect if playing `uci` on `fen` creates a fork:
 * - >= 2 genuinely threatened non-pawn targets (king, greater value than the forker, or a profitable capture), OR
 * - 1 genuinely threatened non-king piece + 1 undefended enemy pawn.
 * Rejects moves where the forking piece immediately hangs, or where a target is a defended lower/equal piece.
 */
export function detectForkTargets(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    if (isHangingAfter(chess, m.to)) return null;
    const oppMoves = chess.moves({ verbose: true });
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const capMoves = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'k');
    // A non-pawn piece is only a genuine fork target if it is strictly higher value than the forker
    // or the forking piece can take it profitably (excluding a mutual equal-value capture).
    const nonPawns = capMoves
      .filter((x) => {
        if (x.captured === 'p') return false;
        if (VAL[x.captured] === VAL[m.piece] && oppMoves.some((om) => om.from === x.to && om.to === m.to)) {
          return false;
        }
        return VAL[x.captured] > VAL[m.piece] || VAL[x.captured] > exchangeGain(new Chess(x.after), x.to);
      });
    if (chess.inCheck()) {
      const king = chess.findPiece({ type: 'k', color: chess.turn() })[0];
      if (chess.attackers(king, m.color).includes(m.to)) nonPawns.push({ captured: 'k', to: king });
    }
    if (nonPawns.length >= 2) return nonPawns.sort((a, b) => VAL[b.captured] - VAL[a.captured]);
    if (nonPawns.length === 1 && nonPawns[0].captured !== 'k') {
      const undefPawn = capMoves.find((x) => x.captured === 'p' && isUndefendedCapture(probe, x));
      if (undefPawn) return [nonPawns[0], undefPawn];
    }
    return null;
  } catch { return null; }
}

export function detectFork(fen, uci) {
  const targets = detectForkTargets(fen, uci);
  return targets && { pieces: targets.slice(0, 2).map((target) => NAMES[target.captured]) };
}

function forkOnPawnDefender(fen, pv) {
  if (!fen || !pv || pv.length < 3) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move(toMoveObj(pv[0]));
    if (chess.inCheck()) return null;
    const afterFork = chess.fen();
    const defender = chess.move(toMoveObj(pv[1]));
    if (VAL[defender.piece] <= VAL[move.piece] || defender.captured) return null;

    // Check whether the threatened piece was also responsible for defending the pawn.
    const pass = afterFork.split(' ');
    pass[1] = move.color;
    pass[3] = '-';
    const beforeDefense = new Chess(pass.join(' '));
    const captures = beforeDefense.moves({ square: move.to, verbose: true }).filter((take) => take.captured);
    const landed = pv[2].startsWith(move.to) ? pv[2] : pv[4];
    const pawn = captures.find((take) => take.lan === landed && take.captured === 'p');
    if (!pawn || !captures.some((take) => take.to === defender.from)) return null;
    const originallyDefended = new Chess(pawn.after);
    const recapture = originallyDefended.moves({ square: defender.from, verbose: true })
      .some((take) => take.to === pawn.to && take.captured);
    if (!recapture) return null;

    let payoff;
    for (const next of pv.slice(2, landed === pv[2] ? 3 : 5)) payoff = chess.move(toMoveObj(next));
    return payoff?.captured === 'p' && exchangeGain(chess, pawn.to) === 0
      ? { gain: VAL.p, piece: 'pawn' } : null;
  } catch { return null; }
}

/** Check a legal retreat of an attacked defender for a free capture on a second square. */
export function defenderDisplacementThreat(fen, uci) {
  const attack = moveOnBoard(fen, uci);
  if (!attack || attack.captured || !'nbrq'.includes(attack.piece)) return null;
  const before = new Chess(fen);
  const after = new Chess(attack.after);
  if (after.inCheck() || isHangingAfter(after, attack.to)) return null;
  const pass = attack.after.split(' ');
  pass[1] = attack.color;
  pass[3] = '-';
  const attackerTurn = pass.join(' ');
  const attackedDefenders = new Chess(attackerTurn).moves({ square: attack.to, verbose: true })
    .filter((move) => move.captured && 'nbrq'.includes(move.captured)
      && !before.attackers(move.to, attack.color).includes(attack.from) && netCaptureValue(move) > 0);

  let target = null;
  for (const defender of attackedDefenders) {
    for (const retreat of after.moves({ square: defender.to, verbose: true })) {
      if (retreat.captured) continue;
      const exposed = new Chess(retreat.after);
      if (exchangeGain(exposed, retreat.to) > 0) continue;
      for (const take of exposed.moves({ verbose: true })) {
        if (!take.captured || !'nbrq'.includes(take.captured) || VAL[take.captured] < VAL[defender.captured]
          || (target && VAL[take.captured] <= VAL[target])
          || !after.attackers(take.to, retreat.color).includes(retreat.from)
          || !after.attackers(take.to, attack.color).includes(take.from)
          || exchangeGain(new Chess(take.after), take.to) > 0) continue;

        const oldCapture = moveOnBoard(attackerTurn, take.lan);
        if (!oldCapture) {
          if (take.piece === 'k') target = take.captured;
          continue;
        }
        if (netCaptureValue(oldCapture) > 0) continue;
        const recapture = moveOnBoard(oldCapture.after, retreat.from + take.to);
        if (recapture?.captured && netCaptureValue(recapture) >= 0) target = take.captured;
      }
    }
  }
  return target ? NAMES[target] : null;
}

/** A defender can answer the pawn fork by taking the pawn at the cost of a piece. */
export function pawnForkForcesExchange(fen, pv) {
  if (!pv?.[2]) return null;
  const fork = moveOnBoard(fen, pv[0]);
  if (fork?.piece !== 'p' || fork.captured || fork.promotion) return null;
  const defense = moveOnBoard(fork.after, pv[1]);
  if (defense?.captured !== 'p' || defense.to !== fork.to || VAL[defense.piece] < VAL.n) return null;
  const take = moveOnBoard(defense.after, pv[2]);
  if (take?.to !== fork.to || take.captured !== defense.piece) return null;

  const passingFen = fork.after.split(' ');
  passingFen[1] = fork.color;
  passingFen[3] = '-';
  const probe = new Chess(passingFen.join(' '));
  const targets = probe.moves({ square: fork.to, verbose: true }).filter((move) =>
    move.captured && 'nbrq'.includes(move.captured));
  if (targets.length !== 2) return null;
  const gain = netCaptureValue(take) - VAL.p;
  const piece = targets.some((target) => target.captured === defense.piece) ? NAMES[defense.piece] : null;
  return gain > 0 ? { gain, piece } : null;
}

/** Verify that an attacker's second turn forks two targets and can win one of them. */
function winningDelayedFork(fen, pv) {
  if (!fen || !pv || pv.length < 4) return null;
  const [setup, response, fork, defense, payoff] = pv;
  try {
    const chess = new Chess(fen);
    const first = chess.move(toMoveObj(setup));
    const forcedSetup = chess.inCheck();
    chess.move(toMoveObj(response));
    const opp = first.color === 'w' ? 'b' : 'w';
    const balance = (position) => matScore(countPieces(position, first.color)) - matScore(countPieces(position, opp));
    const targets = detectForkTargets(chess.fen(), fork);
    const pawn = pawnForkForcesExchange(chess.fen(), pv.slice(2))
      || (!targets && forkOnPawnDefender(chess.fen(), pv.slice(2)));
    if (pawn) {
      const cost = Math.max(0, balance(fen) - balance(chess.fen()));
      if (pawn.gain > cost) return { ...pawn, gain: pawn.gain - cost, delayed: true };
    }
    if (!targets) return null;
    const move = chess.move(toMoveObj(fork));
    const givesCheck = chess.inCheck();
    const reply = chess.move(toMoveObj(defense));
    const earlierTargets = detectForkTargets(fen, fork);
    const currentTargets = targets.filter((target) => target.to !== reply.from && target.to !== reply.to);
    const captures = chess.moves({ square: move.to, verbose: true });
    const costSoFar = Math.max(VAL[reply.captured] ?? 0, balance(fen) - balance(chess.fen()));
    const verifyCapture = (capture) => {
      const target = currentTargets.find((item) => item.to === capture.to && item.captured === capture.captured);
      if (!target || earlierTargets?.some((item) => item.to === target.to && item.captured === target.captured)) return null;
      const cost = exchangeGain(new Chess(capture.after), capture.to);
      const gain = VAL[capture.captured] - cost - costSoFar;
      if (gain <= 0) return null;
      const compensated = cost > 0 || costSoFar > 0;
      const compensatedQueen = compensated && capture.captured === 'q'
        && countPieces(fen, first.color).q === countPieces(capture.after, first.color).q;
      return { gain, piece: compensated ? null : NAMES[capture.captured], delayed: true, compensatedQueen };
    };
    const played = captures.find((capture) => capture.lan === payoff);
    if (played) {
      const win = verifyCapture(played);
      if (win) return win;
    }
    if (forcedSetup && givesCheck && reply.piece === 'k') {
      const wins = captures.map(verifyCapture).filter(Boolean);
      return wins.sort((a, b) => b.gain - a.gain)[0] ?? null;
    }
  } catch {}
  return null;
}

/** A check forks a pawn, and taking that pawn attacks a second piece. */
export function forkFollowedByCapture(fen, pv) {
  if (!fen || !pv || pv.length < 5) return null;
  const [check, checkReply, pawnCapture, reply, pieceCapture] = pv;
  const checkSquare = check.slice(2, 4);
  const pawnSquare = pawnCapture.slice(2, 4);
  const pieceSquare = pieceCapture.slice(2, 4);
  if (!pawnCapture.startsWith(checkSquare) || !pieceCapture.startsWith(pawnSquare)
    || reply.startsWith(pieceSquare) || reply.slice(2, 4) === pieceSquare) return null;

  try {
    const chess = new Chess(fen);
    const first = chess.move(toMoveObj(check));
    if (!chess.inCheck() || first.captured) return null;
    const opponent = chess.turn();
    const king = chess.findPiece({ type: 'k', color: opponent })[0];
    const pawn = chess.get(pawnSquare);
    const target = chess.get(pieceSquare);
    if (pawn?.type !== 'p' || pawn.color !== opponent || !target || target.color !== opponent
      || !'nbrq'.includes(target.type) || !chess.attackers(king, first.color).includes(checkSquare)
      || !chess.attackers(pawnSquare, first.color).includes(checkSquare)
      || chess.attackers(pieceSquare, first.color).includes(checkSquare)) return null;

    const response = chess.move(toMoveObj(checkReply));
    if (response.from === pawnSquare || response.from === pieceSquare || response.to === pieceSquare) return null;
    const takePawn = chess.move(toMoveObj(pawnCapture));
    if (takePawn.captured !== 'p' || exchangeGain(chess, pawnSquare) > 0
      || !chess.attackers(pieceSquare, first.color).includes(pawnSquare)) return null;
    const answer = chess.move(toMoveObj(reply));
    const takePiece = chess.move(toMoveObj(pieceCapture));
    if (takePiece.captured !== target.type) return null;
    const gain = VAL.p + VAL[takePiece.captured] - (VAL[response.captured] ?? 0)
      - (VAL[answer.captured] ?? 0) - exchangeGain(chess, pieceSquare);
    return gain > 0 ? { gain } : null;
  } catch { return null; }
}

/** A checking fork can win its other target on the following move. */
export function winningCheckingFork(fen, pv) {
  if (!pv?.[2]) return null;
  const fork = moveOnBoard(fen, pv[0]);
  if (!fork?.san.endsWith('+')) return null;
  const targets = detectForkTargets(fen, pv[0]);
  if (!targets?.some((target) => target.captured === 'k')) return null;
  const defense = moveOnBoard(fork.after, pv[1]);
  const payoff = defense && moveOnBoard(defense.after, pv[2]);
  // Report the main target, rather than a smaller capture the defender concedes.
  const mainTarget = targets.find((target) => target.captured !== 'k');
  if (!payoff?.captured || payoff.from !== fork.to
    || mainTarget?.to !== payoff.to || mainTarget.captured !== payoff.captured
    || defense.from === payoff.to || defense.to === payoff.to) return null;
  const gain = netCaptureValue(payoff) - (VAL[defense.captured] ?? 0);
  return gain >= VAL[payoff.captured] ? { gain, piece: NAMES[payoff.captured] } : null;
}

export function winningForkSequence(fen, pv) {
  return forkFollowedByCapture(fen, pv) || winningDelayedFork(fen, pv)
    || pawnForkForcesExchange(fen, pv) || forkOnPawnDefender(fen, pv);
}

export function explainForkWin(fork, prefix) {
  const target = fork.piece ? `a ${fork.piece}` : 'material';
  const motif = fork.delayed ? 'an eventual fork' : 'a fork';
  return `${prefix} ${target} through ${motif}.`;
}

function findPinOrSkewerFromSq(board, f0, r0, pieceType, color, fen) {
  const dirs = RAYS[pieceType];
  if (!dirs) return null;
  for (const [df, dr] of dirs) {
    let first = null, second = null, firstSq = null, secondSq = null;
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const sq = board[r][f];
      if (!sq) continue;
      if (!first) { first = sq; firstSq = sqName(f, r); }
      else { second = sq; secondSq = sqName(f, r); break; }
    }
    if (!first || !second || first.color === color || second.color === color) continue;
    // Skewer: higher-value piece in front of a valuable piece that can actually be won (higher value than slider OR undefended)
    if (VAL[first.type] > VAL[second.type] && VAL[second.type] >= 3) {
      if (VAL[second.type] > VAL[pieceType] || !isSquareDefendedBy(board, secondSq, second.color)) {
        return { kind: 'skewer', front: NAMES[first.type], back: NAMES[second.type], firstSq, firstType: first.type, secondSq, secondType: second.type };
      }
    }
    // Pin: only real pieces (never pawns); absolute pin to king, or relative pin on non-pawn-defended target
    if (VAL[first.type] < VAL[second.type] && first.type !== 'k' && first.type !== 'p' && VAL[second.type] >= 5) {
      const meaningful = second.type === 'k'
        || (!isDefendedByPawn(board, firstSq, first.color)
          && (VAL[first.type] >= VAL[pieceType] || !isSquareDefendedBy(board, firstSq, first.color)));
      if (meaningful) {
        return { kind: 'pin', front: NAMES[first.type], back: NAMES[second.type], firstSq, firstType: first.type };
      }
    }
  }
  return null;
}

/** Detect if playing slider move `uci` on `fen` creates a new, safe, meaningful pin or skewer. */
export function detectNewPinOrSkewer(fen, uci, replyUci) {
  if (!fen || !uci) return null;
  try {
    const before = new Chess(fen);
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !RAYS[m.piece]) return null;
    if (isHangingAfter(chess, m.to)) return null;
    const f0 = m.to.charCodeAt(0) - 97;
    const r0 = 8 - Number(m.to[1]);
    const res = findPinOrSkewerFromSq(chess.board(), f0, r0, m.piece, m.color, chess.fen());
    if (!res) return null;
    // Reject equal trades where the "pinned" front piece can legally capture the pinner for equal/less value
    if (VAL[res.firstType] <= VAL[m.piece]
      && chess.moves({ square: res.firstSq, verbose: true }).some((x) => x.to === m.to)) return null;
    // Ensure the same piece wasn't already pinned from `m.from` before this move
    const bf = m.from.charCodeAt(0) - 97;
    const br = 8 - Number(m.from[1]);
    const prev = findPinOrSkewerFromSq(before.board(), bf, br, m.piece, m.color, fen);
    if (prev && prev.kind === res.kind && prev.firstSq === res.firstSq) return null;
    if (res.kind === 'skewer' && res.firstType !== 'k') {
      // Reject non-king skewers that can be safely blocked by interposing on a square between slider and front piece (e.g. Bg5-Qe7-Rd8 blocked by f6)
      const [tf, tr] = [res.firstSq.charCodeAt(0) - 97, 8 - Number(res.firstSq[1])];
      const df = Math.sign(tf - f0), dr = Math.sign(tr - r0);
      const between = new Set();
      for (let sf = f0 + df, sr = r0 + dr; sf !== tf || sr !== tr; sf += df, sr += dr) {
        between.add(sqName(sf, sr));
      }
      if (between.size) {
        const canBlockSafely = chess.moves({ verbose: true }).some((blk) => {
          if (!between.has(blk.to)) return false;
          const afterBlk = new Chess(chess.fen());
          afterBlk.move(blk);
          return !isHangingAfter(afterBlk, blk.to);
        });
        if (canBlockSafely) return null;
      }
    }
    if (res.kind === 'skewer' && res.firstType === 'k' && VAL[res.secondType] < VAL[m.piece]
      && replyUci?.slice(0, 2) === res.firstSq) {
      const king = chess.move(toMoveObj(replyUci));
      if (chess.attackers(res.secondSq, king.color).includes(king.to)
        && !detectFreeCapture(chess.fen(), m.to + res.secondSq, { allowTrade: false })) return null;
    }
    return res;
  } catch { return null; }
}

export function detectPinOrSkewer(fen, uci, replyUci) {
  const detail = detectNewPinOrSkewer(fen, uci, replyUci);
  return detail && { kind: detail.kind, front: detail.front, back: detail.back };
}

/** Verify an immediate skewer and the material it wins after the front piece moves. */
function winningDirectSkewer(fen, pv) {
  if (!pv?.[2]) return null;
  const [attack, evade, capture] = pv;
  const skewer = detectNewPinOrSkewer(fen, attack, evade);
  if (skewer?.kind !== 'skewer' || !evade.startsWith(skewer.firstSq) || capture !== attack.slice(2, 4) + skewer.secondSq) return null;
  const move = moveOnBoard(fen, attack);
  if (move.captured) return null;
  const retreat = moveOnBoard(move.after, evade);
  const payoff = retreat && moveOnBoard(retreat.after, capture);
  if (payoff?.captured !== skewer.secondType) return null;
  const value = netCaptureValue(payoff);
  const gain = value - (VAL[retreat.captured] ?? 0);
  return gain > 0 ? { gain, square: skewer.secondSq } : null;
}

export function exposesPieceToWinningSkewer({ fenBefore, fenAfter, uci, bestUci, bestPv, replyUci, replyPv }) {
  if (!bestUci || !uci || uci === bestUci || bestPv?.[0] !== bestUci
    || !bestPv[1] || !replyPv?.[2] || replyPv[0] !== replyUci) return false;
  const played = moveOnBoard(fenBefore, uci);
  if (!played || played.captured || !fenAfter || positionKey(played.after) !== positionKey(fenAfter)) return false;
  const win = winningDirectSkewer(fenAfter, replyPv);
  if (!win || win.square !== played.to) return false;
  const best = moveOnBoard(fenBefore, bestUci);
  return Boolean(best && (winningDirectSkewer(best.after, replyPv)?.gain ?? 0) < win.gain
    && (winningDirectSkewer(best.after, bestPv.slice(1))?.gain ?? 0) < win.gain);
}

/** Follow the next turn's skewer and verify what the attacker gains. */
export function winningDelayedSkewer(fen, pv) {
  if (!fen || !pv || pv.length < 5) return null;
  const [setup, response, attack, evade, capture] = pv;
  try {
    const chess = new Chess(fen);
    chess.move(toMoveObj(setup));
    chess.move(toMoveObj(response));
    const move = chess.move(toMoveObj(attack));
    if (!RAYS[move.piece] || !capture.startsWith(move.to)) return null;
    const skewer = detectNewPinOrSkewer(move.before, attack, evade);
    if (skewer?.kind !== 'skewer' || !evade.startsWith(skewer.firstSq)
      || capture !== move.to + skewer.secondSq) return null;

    const already = detectNewPinOrSkewer(fen, attack);
    if (already?.kind === 'skewer' && already.secondSq === skewer.secondSq) {
      const early = moveOnBoard(fen, attack);
      const canExchangeSlider = new Chess(early.after).moves({ verbose: true }).some((reply) =>
        reply.to === early.to && reply.captured && VAL[reply.piece] <= VAL[early.piece]);
      if (!canExchangeSlider) return null;
    }
    const retreat = chess.move(toMoveObj(evade));
    const payoff = chess.move(toMoveObj(capture));
    if (payoff.captured !== skewer.secondType) return null;
    const cost = exchangeGain(chess, payoff.to);
    const gain = VAL[payoff.captured] - cost - (VAL[retreat.captured] ?? 0);
    return gain > 0 ? { gain, piece: cost ? null : skewer.back } : null;
  } catch { return null; }
}

/** The setup in the engine line can enable a forcing skewer on a different continuation. */
export function winningSkewerAfterSetup(fen, pv) {
  const mainLine = winningDelayedSkewer(fen, pv);
  if (mainLine || !pv?.[1]) return mainLine;
  const setup = moveOnBoard(fen, pv[0]);
  if (!setup || setup.captured || !RAYS[setup.piece]) return null;
  const response = moveOnBoard(setup.after, pv[1]);
  if (!response || response.to === setup.to) return null;

  const staged = new Chess(response.after);
  for (const attack of staged.moves({ square: setup.to, verbose: true })) {
    if (attack.captured || !attack.san.endsWith('+')) continue;
    const detail = detectNewPinOrSkewer(attack.before, attack.lan);
    if (detail?.kind !== 'skewer' || detail.front !== 'king') continue;
    const replies = new Chess(attack.after).moves({ verbose: true });
    const capture = attack.to + detail.secondSq;
    const repliesToSkewer = replies.map((reply) =>
      winningDelayedSkewer(fen, [setup.lan, response.lan, attack.lan, reply.lan, capture]));
    if (!repliesToSkewer.length || repliesToSkewer.some((result) => !result)) continue;

    const gain = Math.min(...repliesToSkewer.map((result) => result.gain)) - (VAL[response.captured] ?? 0);
    if (gain <= 0) continue;
    const piece = repliesToSkewer.every((result) => result.piece === detail.back) ? detail.back : null;
    return { gain, piece };
  }
  return null;
}

export function explainDelayedSkewer(tactic, prefix) {
  const target = tactic.piece ? `a ${tactic.piece}` : 'material';
  return `${prefix} ${target} through an eventual skewer.`;
}

/** Detect if moving a piece uncovers a check, a higher-value target, or an undefended piece. */
export function detectDiscoveredAttack(fen, uci) {
  const motif = detectedDiscovery(fen, uci);
  return motif?.kind === 'attack' ? { kind: motif.kind, target: motif.target } : motif;
}

export function detectedDiscovery(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    const board = chess.board();
    const f0 = m.from.charCodeAt(0) - 97;
    const r0 = 8 - Number(m.from[1]);
    for (const [df, dr] of [...DIAG, ...ORTH]) {
      const isDiag = df !== 0 && dr !== 0;
      let slider = null;
      let sliderSq;
      for (let step = 1; step < 8; step++) {
        const f = f0 - df * step, r = r0 - dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color === m.color && (sq.type === 'q' || (isDiag ? sq.type === 'b' : sq.type === 'r'))) {
          slider = sq;
          sliderSq = sqName(f, r);
        }
        break;
      }
      if (!slider || sliderSq === m.to) continue;
      for (let step = 1; step < 8; step++) {
        const f = f0 + df * step, r = r0 + dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color !== m.color) {
          if (sq.type === 'k') return { kind: 'check' };
          if (VAL[sq.type] >= 3) {
            const targetSq = sqName(f, r);
            // Equal slider faceoffs usually offer a trade instead of a gain.
            if (VAL[sq.type] <= VAL[slider.type]
              && (sq.type === slider.type || isSquareDefendedBy(board, targetSq, sq.color))) break;
            if (chess.attackers(m.to, sq.color).includes(targetSq)) {
              const escape = chess.moves({ square: targetSq, verbose: true }).find((move) => move.to === m.to);
              // A more valuable target cannot safely escape by capturing a defended blocker.
              if (escape && (VAL[escape.piece] <= VAL[m.piece] || isUndefendedCapture(chess, escape))) break;
            }
            return { kind: 'attack', target: NAMES[sq.type], targetSq, sliderSq };
          }
        }
        break;
      }
    }
    return null;
  } catch { return null; }
}

/** Detect if `uci` on `fen` captures a free/undefended piece (or higher-value piece with lower-value). */
export function detectFreeCapture(fen, uci, { includePawns = false, allowTrade = true } = {}) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !m.captured) return null;
    if (!includePawns && m.captured === 'p') return null;
    const recaptures = chess.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured);
    if (recaptures.length === 0) return NAMES[m.captured];
    if (allowTrade && VAL[m.captured] > VAL[m.piece]) return NAMES[m.captured];
    return null;
  } catch { return null; }
}

/** A queen move newly gives away the queen when the recommended square keeps it safe. */
export function exposesQueenToFreeCapture({ fenBefore, fenAfter, uci, bestUci, replyUci }) {
  if (!uci || !bestUci || uci === bestUci || uci.slice(0, 2) !== bestUci.slice(0, 2)
    || replyUci?.slice(2, 4) !== uci.slice(2, 4)) return false;
  const played = moveOnBoard(fenBefore, uci);
  if (played?.piece !== 'q' || played.captured || !fenAfter
    || positionKey(played.after) !== positionKey(fenAfter)
    || detectFreeCapture(fenAfter, replyUci, { allowTrade: false }) !== 'queen') return false;
  const best = moveOnBoard(fenBefore, bestUci);
  return Boolean(best && exchangeGain(new Chess(best.after), best.to) === 0);
}

export function firstPieceAlongRay(board, file, rank, df, dr) {
  for (let f = file + df, r = rank + dr; board[r] && f >= 0 && f < 8; f += df, r += dr) {
    if (board[r][f]) return { piece: board[r][f], square: sqName(f, r) };
  }
  return null;
}

/** Return the captured piece when a pinned pawn is what makes the capture profitable. */
export function winsMaterialThroughPinnedPawn(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const capture = chess.move(toMoveObj(uci));
    if (!capture.captured || capture.promotion || VAL[capture.captured] > VAL[capture.piece]) return null;

    const board = chess.board();
    const defender = chess.turn();
    const pawns = chess.attackers(capture.to, defender).filter((sq) => chess.get(sq).type === 'p');
    if (!pawns.length) return null;
    const recaptures = chess.moves({ verbose: true }).filter((reply) => reply.to === capture.to && reply.captured);
    if (recaptures.some((reply) => reply.piece !== 'p')) return null;

    const targetFile = capture.to.charCodeAt(0) - 97;
    const targetRank = 8 - Number(capture.to[1]);
    const losingRecaptures = new Set();
    let hasPin = false;
    for (const pawn of pawns) {
      const file = pawn.charCodeAt(0) - 97;
      const rank = 8 - Number(pawn[1]);
      const recapture = recaptures.find((reply) => reply.from === pawn);
      for (const pinner of chess.attackers(pawn, capture.color)) {
        if (!RAYS[chess.get(pinner).type]) continue;
        const df = Math.sign(file - (pinner.charCodeAt(0) - 97));
        const dr = Math.sign(rank - (8 - Number(pinner[1])));
        if (df * (targetRank - rank) === dr * (targetFile - file)) continue;
        const rear = firstPieceAlongRay(board, file, rank, df, dr);
        if (!rear || rear.piece.color !== defender) continue;
        if (!recapture && rear.piece.type === 'k') {
          hasPin = true;
          break;
        }
        // A relative pin matters only if taking the rear piece wins net material.
        if (!recapture || recapture.promotion || VAL[capture.captured] + VAL[rear.piece.type] <= VAL[capture.piece]) continue;
        if (detectFreeCapture(recapture.after, pinner + rear.square, { allowTrade: false, includePawns: true })) {
          losingRecaptures.add(pawn);
          hasPin = true;
          break;
        }
      }
    }
    return hasPin && recaptures.every((reply) => losingRecaptures.has(reply.from)) ? capture.captured : null;
  } catch { return null; }
}

export function pinnedPawnWin(fen, uci) {
  const captured = winsMaterialThroughPinnedPawn(fen, uci);
  if (!captured) return '';
  return captured === 'p'
    ? 'This wins material because the pawn is pinned.'
    : 'This wins material, taking advantage of the pinned defender.';
}

export function isEqualOrBetterRecapture(fen, uci, reply) {
  if (!fen || !uci || !reply || uci.slice(2, 4) !== reply.slice(2, 4)) return false;
  try {
    const move = new Chess(fen).move(toMoveObj(uci));
    return Boolean(move.captured && VAL[move.captured] >= VAL[move.piece]);
  } catch { return false; }
}

/** Detect if a forced mate (<= 3 moves) is a back-rank checkmate (king boxed behind own pawns). */
export function isBackRankMate(fenAfter, replyUci, replyScore, moverColor) {
  if (!fenAfter || !replyScore || !('mate' in replyScore) || replyScore.mate <= 0 || replyScore.mate > 3) return false;
  try {
    const c = new Chess(fenAfter);
    const board = c.board();
    const backR = moverColor === 'w' ? 7 : 0;
    const frontR = moverColor === 'w' ? 6 : 1;
    let kf = -1;
    for (let f = 0; f < 8; f++) {
      const sq = board[backR][f];
      if (sq && sq.type === 'k' && sq.color === moverColor) { kf = f; break; }
    }
    if (kf < 0) return false;
    // King must have no empty escape square directly in front of it, with >= 2 friendly pawns blocking
    let pawns = 0;
    for (let df = -1; df <= 1; df++) {
      const f = kf + df;
      if (f < 0 || f > 7) continue;
      const sq = board[frontR][f];
      if (!sq) return false;
      if (sq.type === 'p' && sq.color === moverColor) pawns++;
    }
    if (pawns < 2) return false;
    if (replyUci) {
      const m = c.move(toMoveObj(replyUci));
      if (m && (m.piece === 'r' || m.piece === 'q') && Number(m.to[1]) === (moverColor === 'w' ? 1 : 8)) {
        return true;
      }
    }
    return false;
  } catch { return false; }
}

export function formatForkTargets(pieces) {
  return pieces[0] === pieces[1] ? `two ${pieces[0]}s` : `the ${pieces[0]} and ${pieces[1]}`;
}

/** Detect if playing `uci` on `fen` traps an attacked enemy non-pawn piece (zero safe escapes). */
export function detectTrappedPiece(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || chess.inCheck() || isHangingAfter(chess, m.to)) return null;
    // Find enemy non-pawn pieces directly attacked by the moved piece on `m.to`
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const attacked = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k');
    if (!attacked.length) return null;
    const oppColor = m.color === 'w' ? 'b' : 'w';
    for (const att of attacked) {
      const targetSq = att.to;
      const targetType = att.captured;
      // Only consider pieces threatened profitably (attacker < target) or undefended
      if (VAL[m.piece] >= VAL[targetType] && isSquareDefendedBy(chess.board(), targetSq, oppColor)) continue;
      const escapes = chess.moves({ square: targetSq, verbose: true });
      const hasSafeEscape = escapes.some((esc) => {
        // Capturing an equal/higher-value piece counts as escaping
        if (esc.captured && VAL[esc.captured] >= VAL[targetType]) return true;
        const c2 = new Chess(chess.fen());
        const em = c2.move({ from: esc.from, to: esc.to, promotion: esc.promotion });
        return em && !isHangingAfter(c2, em.to);
      });
      if (!hasSafeEscape && escapes.length <= 4) return NAMES[targetType];
    }
    return null;
  } catch { return null; }
}

/** True if moving `uci` abandoned the sole defense of the piece captured by `replyUci`. */
export function detectAbandonedDefender(fenBefore, uci, replyUci, me) {
  if (!fenBefore || !uci || !replyUci) return null;
  try {
    const movedFrom = uci.slice(0, 2);
    const targetSq = replyUci.slice(2, 4);
    if (movedFrom === targetSq) return null;
    const before = new Chess(fenBefore);
    const movedPiece = before.get(movedFrom);
    const targetPiece = before.get(targetSq);
    if (!movedPiece || movedPiece.color !== me) return null;
    if (!targetPiece || targetPiece.color !== me) return null;
    // `targetSq` must have been defended before `uci`, AND removing `movedFrom` must leave it undefended
    if (!isSquareDefendedBy(before.board(), targetSq, me)) return null;
    const withoutMoved = new Chess(fenBefore);
    withoutMoved.remove(movedFrom);
    return !isSquareDefendedBy(withoutMoved.board(), targetSq, me) ? NAMES[movedPiece.type] : null;
  } catch { return null; }
}

/** Verify that moving a defender leaves an existing capture without a sound recapture. */
export function freeCaptureAfterMovingDefender(fen, uci, bestUci, replyUci, replyPv) {
  if (!bestUci || uci === bestUci || !replyUci) return '';
  const played = moveOnBoard(fen, uci);
  if (!played || played.captured) return '';
  const before = new Chess(fen);
  if (before.inCheck()) return '';
  const first = moveOnBoard(played.after, replyUci);
  const recaptures = (take) => new Chess(take.after).moves({ verbose: true })
    .filter((reply) => reply.to === take.to && reply.captured);
  const holds = (reply) => netCaptureValue(reply) >= 0;

  const explainCapture = (capture) => {
    if (!capture?.captured || capture.to === played.to
      || !before.attackers(capture.to, played.color).includes(played.from)) return '';

    const replies = recaptures(capture);
    if (replies.some(holds)) return '';

    // The same capture must have had a viable defender before the move.
    const pass = fen.split(' ');
    pass[1] = capture.color;
    pass[3] = '-';
    const previous = moveOnBoard(pass.join(' '), capture.lan);
    if (previous?.captured !== capture.captured) return '';
    const defenders = recaptures(previous).filter(holds);
    if (defenders.length !== 1 || defenders[0].from !== played.from) return '';

    const best = moveOnBoard(fen, bestUci);
    if (!best || new Chess(best.after).moves({ verbose: true }).some((take) =>
      take.to === capture.to && take.captured && !recaptures(take).some(holds))) return '';
    if (replies.length) return `This removes a key defender and leaves a ${NAMES[capture.captured]} hanging.`;
    const opponent = capture.color === 'w' ? 'White' : 'Black';
    return `This removes protection from the ${NAMES[capture.captured]}, allowing ${opponent} a free capture.`;
  };

  const direct = explainCapture(first);
  if (direct || replyPv?.[0] !== replyUci || !replyPv[1]
    || !equalCaptureSequence(first, [replyPv[1]])) return direct;

  // A neutral exchange can precede the capture of the piece that lost its defender.
  const traded = moveOnBoard(first.after, replyPv[1]);
  const continuation = new Chess(traded.after).moves({ verbose: true })
    .filter((take) => take.captured && (!replyPv[2] || take.lan === replyPv[2]));
  for (const take of continuation) {
    const consequence = explainCapture(take);
    if (consequence) return consequence;
  }
  return '';
}

/** True if `targetSq` was ALREADY threatened profitably/undefended before `uci` and `uci` ignored the threat on it. */
export function detectIgnoredHangingPiece(fenBefore, uci, replyUci, me) {
  if (!fenBefore || !uci || !replyUci) return false;
  try {
    const targetSq = replyUci.slice(2, 4);
    if (uci.slice(0, 2) === targetSq || uci.slice(2, 4) === targetSq) return false;
    const before = new Chess(fenBefore);
    const target = before.get(targetSq);
    if (!target || target.color !== me || target.type === 'p' || target.type === 'k') return false;
    const opp = me === 'w' ? 'b' : 'w';
    const f = fenBefore.split(' ');
    f[1] = opp;
    f[3] = '-';
    const oppProbe = new Chess(f.join(' '));
    const oppCaps = oppProbe.moves({ verbose: true }).filter((x) => x.to === targetSq && x.captured);
    if (!oppCaps.length) return false;
    return oppCaps.some((x) => VAL[x.piece] < VAL[target.type]) || !isSquareDefendedBy(before.board(), targetSq, me);
  } catch { return false; }
}

/** True if a knight lands on an outpost (ranks 4-6, c-f files, pawn-defended, no enemy pawns can attack it). */
export function isKnightOutpost(board, m) {
  if (m.piece !== 'n') return false;
  const rank = Number(m.to[1]);
  if (m.color === 'w' ? (rank < 4 || rank > 6) : (rank < 3 || rank > 5)) return false;
  if (!'cdef'.includes(m.to[0])) return false;
  if (!isDefendedByPawn(board, m.to, m.color)) return false;
  const f = m.to.charCodeAt(0) - 97;
  const rIdx = 8 - rank;
  const step = m.color === 'w' ? -1 : 1;
  for (let r = rIdx + step; r >= 0 && r < 8; r += step) {
    for (const df of [-1, 1]) {
      const af = f + df;
      if (af < 0 || af > 7) continue;
      const sq = board[r][af];
      if (sq && sq.type === 'p' && sq.color !== m.color) return false;
    }
  }
  return true;
}

/** Detect if `bestUci` prevented a concrete threat that `replyUci` creates after the played move. */
export function detectProphylaxis(fenBefore, fenAfter, uci, bestUci, replyUci, replyPv) {
  if (!fenBefore || !fenAfter || !bestUci || !replyUci) return '';
  try {
    const cBest = new Chess(fenBefore);
    if (!cBest.move(toMoveObj(bestUci))) return '';
    const fenBest = cBest.fen();
    const replyStillLegal = (fen) => {
      try {
        const c = new Chess(fen);
        return Boolean(c.move(toMoveObj(replyUci)));
      } catch { return false; }
    };
    const stillWorks = replyStillLegal(fenBest);

    if (detectFork(fenAfter, replyUci) && (!stillWorks || !detectFork(fenBest, replyUci))) {
      return 'Preventing the fork was better.';
    }
    const ps = detectPinOrSkewer(fenAfter, replyUci);
    if (ps && (!stillWorks || !detectPinOrSkewer(fenBest, replyUci))) {
      return `Preventing the ${ps.kind} was better.`;
    }
    if (detectMateThreat(fenAfter, replyUci) && (!stillWorks || !detectMateThreat(fenBest, replyUci))) {
      return 'Preventing the checkmate threat was better.';
    }
    const target = detectPieceAttack(fenAfter, replyUci);
    const cRep = new Chess(fenAfter);
    const rm = cRep.move(toMoveObj(replyUci));
    if (target && (!stillWorks || detectPieceAttack(fenBest, replyUci) !== target)) {
      const square = uci?.slice(2, 4);
      const response = replyPv?.[0] === replyUci ? replyPv[1] : null;
      const retreat = square && response?.startsWith(square) && NAMES[cRep.get(square)?.type] === target
        && cRep.attackers(square, rm.color).includes(rm.to) ? moveOnBoard(cRep.fen(), response) : null;
      // A reply that simply sends the moved piece to safety is weak evidence for the alternative's purpose.
      if (!retreat || exchangeGain(new Chess(retreat.after), retreat.to) > 0) {
        return `Preventing the attack on the ${target} was better.`;
      }
      if (bestUci.slice(0, 2) === uci.slice(0, 2)) return `Moving the ${target} to safety was better.`;
    }
    if (rm && cRep.inCheck() && !isHangingAfter(cRep, rm.to)) {
      const cRepBest = new Chess(fenBest);
      const rm2 = stillWorks ? cRepBest.move(toMoveObj(replyUci)) : null;
      if (!rm2 || !cRepBest.inCheck() || isHangingAfter(cRepBest, rm2.to)) {
        return 'Preventing the check was better.';
      }
    }
    return '';
  } catch { return ''; }
}

export function captureGain(chess, move) {
  return VAL[move.captured] - (isUndefendedCapture(chess, move) ? 0 : VAL[move.piece]);
}

export function pawnForkWins(chess, forker) {
  const sameSide = chess.fen().split(' ');
  sameSide[1] = forker.color;
  sameSide[3] = '-';
  const probe = new Chess(sameSide.join(' '));
  const pawns = new Set(probe.moves({ square: forker.to, verbose: true })
    .filter((move) => move.captured === 'p' && captureGain(probe, move) > 0).map((move) => move.to));
  if (pawns.size < 2) return false;
  const replies = chess.moves({ verbose: true });
  return replies.length > 0 && replies.every((reply) => {
    if (reply.captured) return false;
    const after = new Chess(reply.after);
    return after.moves({ square: forker.to, verbose: true }).some((move) =>
      move.captured === 'p' && pawns.has(move.to) && captureGain(after, move) > 0);
  });
}

function pinWins(chess, pin) {
  const replies = chess.moves({ verbose: true });
  return replies.length > 0 && replies.every((reply) => {
    const target = reply.from === pin.firstSq ? reply.to : pin.firstSq;
    const after = new Chess(reply.after);
    return after.moves({ verbose: true }).some((move) =>
      move.to === target && move.captured === pin.firstType && captureGain(after, move) > (VAL[reply.captured] ?? 0));
  });
}

export function winningAbsolutePin(chess, move) {
  if (!RAYS[move.piece]) return null;
  const file = move.to.charCodeAt(0) - 97;
  const rank = 8 - Number(move.to[1]);
  const pin = findPinOrSkewerFromSq(chess.board(), file, rank, move.piece, move.color);
  return pin?.kind === 'pin' && pin.back === 'king' && pinWins(chess, pin) ? pin.front : null;
}

/** A move can stop a direct mate by guarding the mating square. */
export function guardsAgainstImmediateMate(fen, uci) {
  const move = moveOnBoard(fen, uci);
  if (!move || /[+#]$/.test(move.san)) return false;
  const after = new Chess(move.after);
  const pass = move.before.split(' ');
  pass[1] = after.turn();
  pass[3] = '-';
  const threatened = new Chess(pass.join(' '));
  const stopsMate = threatened.moves({ verbose: true }).some((mate) => {
    if (!mate.san.endsWith('#')) return false;
    const check = moveOnBoard(move.after, mate.lan);
    return Boolean(check && moveOnBoard(check.after, move.to + check.to)?.captured);
  });
  return stopsMate && !after.moves().some((san) => san.endsWith('#'));
}

/** Check tactics that work before the defense but can be answered by the newly placed defender. */
export function detectPreventedTactic(after, move) {
  if (move.captured || move.promotion || /[+#]$/.test(move.san) || move.flags.includes('k') || move.flags.includes('q')) return '';
  try {
    const earlier = new Chess(move.before);
    if (earlier.inCheck()) return '';
    const passFen = move.before.split(' ');
    passFen[1] = after.turn();
    passFen[3] = '-';
    const before = new Chess(passFen.join(' '));
    if (before.inCheck()) return '';
    for (const threat of before.moves({ verbose: true })) {
      if (!RAYS[threat.piece] && threat.piece !== 'n') continue;
      if (!after.attackers(threat.to, move.color).includes(move.to)
        || before.attackers(threat.to, move.color).includes(move.from)) continue;
      const contested = moveOnBoard(after.fen(), threat.lan);
      if (!contested) continue;
      const defense = new Chess(contested.after);
      if (!defense.moves({ square: move.to, verbose: true }).some((capture) =>
        capture.to === threat.to && capture.captured && captureGain(defense, capture) > (VAL[contested.captured] ?? 0))) continue;

      const tactical = new Chess(threat.after);
      if (isHangingAfter(tactical, threat.to)) continue;
      const pinned = winningAbsolutePin(tactical, threat);
      if (pinned) return `This stops the opponent from being able to win a ${pinned} by pinning a piece to the king.`;
      if (threat.piece === 'n' && pawnForkWins(tactical, threat)) {
        return 'This stops the opponent from being able to win a pawn through a fork.';
      }
    }
    return '';
  } catch { return ''; }
}

/** Detect if playing `uci` on `fen` newly creates a direct mate-in-1 threat (not an immediate trade). */
export function detectMateThreat(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || chess.isCheckmate() || chess.inCheck()) return false;
    // Reject if the threatening piece can be immediately captured for equal/less value or hangs
    if (isHangingAfter(chess, m.to)) return false;
    if (chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured && VAL[x.piece] <= VAL[m.piece])) {
      return false;
    }
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    if (!probe.moves().some((san) => san.endsWith('#'))) return false;
    // Ensure there wasn't already a mate-in-1 before `uci`
    const before = new Chess(fen);
    return !before.moves().some((san) => san.endsWith('#'));
  } catch { return false; }
}

function countPieces(fen, color) {
  const c = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  for (const ch of fen.split(' ')[0]) {
    const low = ch.toLowerCase();
    if (!(low in c)) continue;
    const isW = ch === ch.toUpperCase();
    if ((color === 'w') === isW) c[low]++;
  }
  return c;
}
const matScore = (c) => c.q * 9 + c.r * 5 + c.b * 3 + c.n * 3 + c.p;

function describeMaterialSwing(beforeLoser, afterLoser, beforeWinner, afterWinner, netSwing) {
  const netLost = (t) => (beforeLoser[t] - afterLoser[t]) - (beforeWinner[t] - afterWinner[t]);
  if (netLost('r') === 1 && netLost('q') === 0 && netLost('b') + netLost('n') === -1) {
    if (netLost('p') === 1) return 'the exchange and a pawn';
    if (netSwing <= 2) return 'the exchange';
  }
  const minNetFor = { q: 7, r: 4, b: 1, n: 1, p: 1 };
  const lostMinor = netLost('b') + netLost('n') > 0;
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    if ((t === 'b' || t === 'n') && !lostMinor) continue;
    if (beforeLoser[t] > afterLoser[t] && netLost(t) > 0 && netSwing >= minNetFor[t]) return `a ${NAMES[t]}`;
  }
  return 'material';
}

export function pvNetMaterialChange(fenStart, pv, forColor, { targetSq, sliderSq, fenBefore = fenStart } = {}) {
  if (!fenStart || !pv?.length) return null;
  const oppColor = forColor === 'w' ? 'b' : 'w';
  try {
    const chess = new Chess(fenStart);
    let lastQuietFen = fenStart;
    let targetPresent = Boolean(targetSq);
    let sliderPresent = Boolean(sliderSq);
    let targetCaptured = false;
    let settledTargetCapture = false;
    const moves = pv.slice(0, MATERIAL.plies);
    for (let k = 0; k < moves.length; k++) {
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      if (k === 0 && !m.captured && !chess.inCheck() && !targetSq) return null;
      if (targetPresent && (m.from === targetSq || m.to === targetSq)) {
        targetCaptured = sliderPresent && m.from === sliderSq && m.to === targetSq && Boolean(m.captured);
        targetPresent = false;
      }
      if (m.from === sliderSq || m.to === sliderSq) sliderPresent = false;
      const next = moves[k + 1];
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      const pendingRecapture = !next && Boolean(m.captured) &&
        chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (!nextIsCapture && !pendingRecapture) {
        lastQuietFen = chess.fen();
        settledTargetCapture = targetCaptured;
      }
    }
    const bMe = countPieces(fenBefore, forColor);
    const aMe = countPieces(lastQuietFen, forColor);
    const bOpp = countPieces(fenBefore, oppColor);
    const aOpp = countPieces(lastQuietFen, oppColor);
    const netDelta = (matScore(aMe) - matScore(aOpp)) - (matScore(bMe) - matScore(bOpp));
    return { netDelta, bMe, aMe, bOpp, aOpp, settledTargetCapture };
  } catch { return null; }
}

/** Name a newly pinned piece when the pinning move wins it in the continuation. */
export function winningAbsolutePinInLine(fen, pv) {
  if (!pv?.[2]) return null;
  const move = moveOnBoard(fen, pv[0]);
  if (!move || !RAYS[move.piece]) return null;
  const pin = detectNewPinOrSkewer(fen, pv[0]);
  if (pin?.kind !== 'pin' || pin.back !== 'king') return null;
  const result = pvNetMaterialChange(move.after, pv.slice(1), move.color, {
    targetSq: pin.firstSq, sliderSq: move.to, fenBefore: fen,
  });
  return result?.settledTargetCapture && result.netDelta >= VAL[pin.firstType] ? pin.front : null;
}

/** Find a gain from a discovered check or a forcing check that sets up a fork. */
export function winningCheckContinuation(fen, uci, pv) {
  if (!fen || !uci || pv?.[0] !== uci || pv.length < 2) return null;
  try {
    const chess = new Chess(fen);
    const first = chess.move(toMoveObj(uci));
    if (!chess.inCheck()) return null;
    let discovery = first;
    let index = 0;
    let kind = 'discovered check';
    if (detectedDiscovery(fen, uci)?.kind !== 'check') {
      if (pv[2]?.slice(0, 2) !== first.to) return null;
      chess.move(toMoveObj(pv[1]));
      const setupFen = chess.fen();
      discovery = chess.move(toMoveObj(pv[2]));
      if (!chess.inCheck() || detectedDiscovery(setupFen, pv[2])?.kind !== 'check') {
        if (!detectFork(setupFen, pv[2])) return null;
        kind = 'fork';
      }
      index = 2;
    }
    const color = discovery.color;
    const from = discovery.to;
    const targets = new Set(chess.board().flat().filter((piece) =>
      piece && piece.color !== color && piece.type !== 'k' && chess.attackers(piece.square, color).includes(from))
      .map((piece) => piece.square));
    let gain = VAL[discovery.captured] ?? 0;
    let wonPiece;
    const continuation = pv.slice(index + 1, MATERIAL.plies);
    for (const [i, move] of continuation.entries()) {
      const followUp = chess.move(toMoveObj(move));
      if (followUp.to === from) {
        if (followUp.captured) gain -= VAL[followUp.captured];
        break;
      }
      if (followUp.from === from) {
        if (followUp.captured && targets.has(followUp.to)) {
          const next = continuation[i + 1];
          const recapture = next?.slice(2, 4) === followUp.to;
          const settled = next || !chess.moves({ verbose: true }).some((m) => m.to === followUp.to && m.captured);
          if (settled) {
            gain += VAL[followUp.captured] - (recapture ? VAL[followUp.piece] : 0);
            if (!recapture) wonPiece = followUp.captured;
          }
        }
        break;
      }
      // The intended victim can move or be captured before the discovered piece strikes.
      targets.delete(followUp.from);
      targets.delete(followUp.to);
    }
    if (gain <= 0) return null;
    const settledGain = Math.min(gain, pvNetMaterialChange(fen, pv, color)?.netDelta ?? 0);
    return settledGain > 0 ? { kind, gain: settledGain, piece: settledGain >= VAL[wonPiece] ? NAMES[wonPiece] : null } : null;
  } catch { return null; }
}

/** A check can uncover a queen attack and retain it until the queen is lost. */
export function exposesQueenToDiscoveredAttack({ fenBefore, fenAfter, uci, bestUci, bestPv, replyUci, replyPv }) {
  if (!bestUci || uci === bestUci || !replyPv?.[2] || replyPv[0] !== replyUci || bestPv?.[0] !== bestUci) return false;
  const threat = moveOnBoard(fenAfter, replyUci);
  if (!threat?.san.endsWith('+')) return false;
  const discovery = detectedDiscovery(fenAfter, replyUci);
  if (discovery?.kind !== 'attack' || discovery.target !== 'queen') return false;
  const line = pvNetMaterialChange(fenAfter, replyPv, threat.color, { ...discovery, fenBefore });
  if (!line?.settledTargetCapture || line.netDelta < VAL.n) return false;
  const best = moveOnBoard(fenBefore, bestUci);
  if (!best) return false;
  const sameThreat = detectedDiscovery(best.after, replyUci);
  if (sameThreat?.targetSq === discovery.targetSq) return false;
  return !(pvNetMaterialChange(best.after, bestPv.slice(1), threat.color, { ...discovery, fenBefore })?.settledTargetCapture);
}

/** A forcing setup (check or capture) can set up a discovered attack winning material. */
export function winsThroughDelayedDiscovery(fen, pv) {
  if (!pv?.[4]) return false;
  const setup = moveOnBoard(fen, pv[0]);
  if (!setup || (!setup.san.endsWith('+') && !setup.captured)) return false;
  const response = moveOnBoard(setup.after, pv[1]);
  const reveal = response && moveOnBoard(response.after, pv[2]);
  if (!reveal) return false;
  const discovery = detectedDiscovery(response.after, pv[2]);
  if (discovery?.kind !== 'attack') return false;

  // Case A: Checking discovery (e.g. Bxf3 Bxf3 Bh2+ Kxh2 Rxd1) where the uncovered slider wins the target after the king deals with check
  if (reveal.san.endsWith('+')) {
    const evade = moveOnBoard(reveal.after, pv[3]);
    const payoff = evade && moveOnBoard(evade.after, pv[4]);
    if (payoff && payoff.from === discovery.sliderSq && payoff.to === discovery.targetSq && payoff.captured) {
      const afterPayoff = new Chess(payoff.after);
      const cost = exchangeGain(afterPayoff, payoff.to);
      const balance = (VAL[setup.captured] ?? 0) - (VAL[response.captured] ?? 0)
        + (VAL[reveal.captured] ?? 0) - (VAL[evade.captured] ?? 0)
        + (VAL[payoff.captured] ?? 0) - cost;
      if (balance > 0) return true;
    }
  }

  // Case B: Check-setup double attack where the moving piece itself wins a second target
  if (!setup.san.endsWith('+')) return false;
  const pass = reveal.after.split(' ');
  pass[1] = reveal.color;
  pass[3] = '-';
  const threatFen = pass.join(' ');
  const sliderCapture = moveOnBoard(threatFen, discovery.sliderSq + discovery.targetSq);
  if (netCaptureValue(sliderCapture) <= 0) return false;
  const targets = new Map(new Chess(threatFen).moves({ square: reveal.to, verbose: true })
    .filter((move) => move.captured && move.captured !== 'p' && move.to !== discovery.targetSq
      && netCaptureValue(move) > 0)
    .map((move) => [move.to, move.captured]));
  if (!targets.size) return false;

  const chess = new Chess(reveal.after);
  let balance = (VAL[setup.captured] ?? 0) + (VAL[reveal.captured] ?? 0) - (VAL[response.captured] ?? 0);
  try {
    for (const uci of pv.slice(3, MATERIAL.plies + 1)) {
      const move = chess.move(toMoveObj(uci));
      if (move.to === reveal.to) return false;
      if (move.from === reveal.to) {
        const gain = netCaptureValue(move);
        return targets.get(move.to) === move.captured && gain > 0 && balance + gain > 0;
      }
      balance += (move.color === reveal.color ? 1 : -1) * (VAL[move.captured] ?? 0);
      targets.delete(move.from);
      targets.delete(move.to);
    }
  } catch {}
  return false;
}

/** Resolve a pawn capture answered by a pawn capture on a different square. */
export function crossSquarePawnTrade(fen, pv) {
  if (!pv?.[0] || !pv[1] || pv[0].slice(2, 4) === pv[1].slice(2, 4)) return null;
  const first = moveOnBoard(fen, pv[0]);
  if (first?.captured !== 'p' || first.promotion || netCaptureValue(first) !== VAL.p) return null;
  const reply = moveOnBoard(first.after, pv[1]);
  if (reply?.captured !== 'p' || reply.promotion) return null;

  const recaptures = new Chess(reply.after).moves({ verbose: true })
    .filter((move) => move.to === reply.to && move.captured && !move.promotion && netCaptureValue(move) === VAL.p);
  for (const recapture of recaptures) {
    if (pv[2] && pv[2] !== recapture.lan) continue;
    if (recapture.from !== first.to && exchangeGain(new Chess(recapture.after), first.to) === 0) return 'win';
  }

  // An unresolved profitable recapture, or further material in the PV, is insufficient evidence of equality.
  if (recaptures.length || pv[2]) return null;
  const pass = reply.after.split(' ');
  pass[1] = reply.color;
  pass[3] = '-';
  return exchangeGain(new Chess(pass.join(' ')), first.to) === 0 ? 'equal' : null;
}

/** Find a settled gain from a capture, including a recapture delayed by an in-between move. */
export function winningCaptureSequence(fen, uci, pv) {
  if (!fen || !uci || pv?.[0] !== uci) return null;
  if (crossSquarePawnTrade(fen, pv) === 'win') return 'pawn';
  if (pv.length < 3) return null;
  const target = uci.slice(2, 4);
  const delayed = pv[1].slice(2, 4) !== target;
  const recaptureIndex = delayed ? 3 : 1;
  if (pv[recaptureIndex]?.slice(2, 4) !== target || pv[recaptureIndex + 1]?.slice(2, 4) !== target) return null;
  if (delayed && pv[2].slice(2, 4) !== pv[1].slice(2, 4)) return null;
  try {
    const chess = new Chess(fen);
    const first = chess.move(toMoveObj(uci));
    if (!first.captured || first.promotion) return null;
    let net = VAL[first.captured];
    if (delayed) {
      // Resolve an intervening exchange before returning to the original landing square.
      if (!chess.moves({ verbose: true }).some((move) => move.to === target && move.captured)) return null;
      const between = chess.move(toMoveObj(pv[1]));
      if (between.promotion) return null;
      const answer = chess.move(toMoveObj(pv[2]));
      if (answer.captured !== between.piece || answer.from === target || answer.promotion) return null;
      net += VAL[answer.captured] - (VAL[between.captured] ?? 0);
    }
    for (const reply of pv.slice(recaptureIndex, MATERIAL.plies)) {
      if (reply.slice(2, 4) !== target) break;
      const trade = chess.move(toMoveObj(reply));
      if (!trade.captured || trade.promotion) return null;
      net += (trade.color === first.color ? 1 : -1) * VAL[trade.captured];
    }
    if (net <= 0 || chess.moves({ verbose: true }).some((move) => move.to === target && move.captured)) return null;
    const settled = pvNetMaterialChange(fen, pv, first.color);
    if (!settled || settled.netDelta <= 0) return null;
    // Keep the trade reason only when the initial victim describes the main gain.
    const winsMoreValuablePiece = ['q', 'r', 'b', 'n'].some((piece) =>
      VAL[piece] > VAL[first.captured]
      && settled.bOpp[piece] - settled.aOpp[piece] > settled.bMe[piece] - settled.aMe[piece]);
    return winsMoreValuablePiece ? null : NAMES[first.captured];
  } catch { return null; }
}

/** Recognize a completed exchange of two minor pieces for a rook. */
export function tradesTwoActivePiecesForRook(fen, pv) {
  if (!pv?.[3] || pv.slice(1, 4).some((uci) => uci.slice(2, 4) !== pv[0].slice(2, 4))) return false;
  const start = moveOnBoard(fen, pv[0]);
  if (!start || !'bn'.includes(start.piece) || !start.san.endsWith('+')
    || (start.captured && start.captured !== 'p')) return false;
  const takeMinor = moveOnBoard(start.after, pv[1]);
  if (takeMinor?.piece !== 'r' || takeMinor.captured !== start.piece) return false;
  const takeRook = moveOnBoard(takeMinor.after, pv[2]);
  if (!takeRook || !'bn'.includes(takeRook.piece) || takeRook.captured !== 'r') return false;
  const takeSecondMinor = moveOnBoard(takeRook.after, pv[3]);
  return Boolean(takeSecondMinor?.captured === takeRook.piece
    && exchangeGain(new Chess(takeSecondMinor.after), takeSecondMinor.to) === 0);
}

/** Describe a completed equal exchange rather than an incidental effect of its first capture. */
export function equalCaptureSequence(first, replyPv) {
  if (!first?.captured || first.promotion || replyPv?.[0]?.slice(2, 4) !== first.to) return '';
  try {
    const chess = new Chess(first.after);
    let net = VAL[first.captured];
    const pieceTrade = first.captured !== first.piece && VAL[first.captured] === VAL[first.piece]
      ? `This trades a ${NAMES[first.piece]} for a ${NAMES[first.captured]}.`
      : 'This is an equal trade.';
    for (const uci of replyPv.slice(0, MATERIAL.plies - 1)) {
      const move = chess.move(toMoveObj(uci));
      if (move.to !== first.to) return net === 0 && !move.captured && !move.promotion ? pieceTrade : '';
      if (!move.captured || move.promotion) return '';
      net += (move.color === first.color ? 1 : -1) * VAL[move.captured];
    }
    return net === 0 && !chess.moves({ verbose: true }).some((move) => move.to === first.to && move.captured)
      ? pieceTrade : '';
  } catch { return ''; }
}

/** A forcing exchange can put off the retreat of a different attacked piece. */
export function tradeDelaysRetreat(first, replyPv) {
  if (!replyPv?.[1] || first.piece !== first.captured || first.piece === 'p') return false;
  const exchange = moveOnBoard(first.after, replyPv[0]);
  if (!exchange?.captured || exchange.to !== first.to) return false;
  const retreat = moveOnBoard(exchange.after, replyPv[1]);
  if (!retreat || retreat.captured || retreat.from === first.to
    || !detectSavesPiece(exchange.after, replyPv[1], { allowLosingCaptures: true })) return false;

  const original = new Chess(first.before);
  if (original.inCheck()) return false;
  const turns = first.before.split(' ');
  turns[1] = exchange.color;
  turns[3] = '-';
  const wasAttacked = new Chess(turns.join(' ')).moves({ verbose: true }).some((take) =>
    take.to === retreat.from && take.captured === retreat.piece && netCaptureValue(take) > 0);
  if (!wasAttacked) return false;

  const after = first.after.split(' ');
  after[1] = first.color;
  after[3] = '-';
  return new Chess(after.join(' ')).moves({ square: first.to, verbose: true }).some((take) =>
    take.captured === 'q' && !original.attackers(take.to, first.color).includes(first.from)
    && netCaptureValue(take) > 0);
}

/** A checking capture can uncover a pawn attack while the chosen continuation wins material elsewhere. */
export function checkingTradeUncoversPawn(first, replyPv) {
  if (!first?.san.endsWith('+') || first.piece !== 'n' || !first.captured || !replyPv?.[3]) return false;
  const recapture = moveOnBoard(first.after, replyPv[0]);
  if (recapture?.to !== first.to || recapture.captured !== first.piece) return false;
  const before = new Chess(first.before);
  const after = new Chess(first.after);
  const next = new Chess(recapture.after);
  const revealed = next.moves({ verbose: true }).some((take) =>
    take.captured === 'p' && RAYS[take.piece] && after.get(take.to)?.type === 'p'
    && after.attackers(take.to, first.color).includes(take.from)
    && !before.attackers(take.to, first.color).includes(take.from)
    && netCaptureValue(take) > 0);
  if (!revealed) return false;
  return pvNetMaterialChange(first.before, [first.lan, ...replyPv], first.color)?.netDelta > 0;
}

export function explainsPromotion(piece) {
  return `This promotes a pawn to a ${NAMES[piece]}.`;
}

export function detectLostPieceInPv(fenBefore, fenAfter, pv, moverColor) {
  if (!fenBefore || !fenAfter || !pv?.length) return null;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  try {
    const chess = new Chess(fenAfter);
    let lastQuietFen = fenAfter;
    const moves = pv.slice(0, MATERIAL.plies + MATERIAL.recaptureTailPlies);
    let captureSquare = null;
    for (let k = 0; k < moves.length; k++) {
      if (k >= MATERIAL.plies && moves[k].slice(2, 4) !== captureSquare) break;
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      if (k === 0 && !m.captured && !chess.inCheck() && !detectPieceAttack(fenAfter, moves[0])) return null;
      captureSquare = m.captured ? m.to : null;
      const following = moves[k + 1];
      // Finish a recapture chain already in progress at the normal search horizon.
      const next = k + 1 < MATERIAL.plies || following?.slice(2, 4) === captureSquare ? following : null;
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      const pendingRecapture = !next && Boolean(m.captured) &&
        chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (!nextIsCapture && !pendingRecapture) lastQuietFen = chess.fen();
    }
    const bMe = countPieces(fenBefore, moverColor);
    const aMe = countPieces(lastQuietFen, moverColor);
    const bOpp = countPieces(fenBefore, oppColor);
    const aOpp = countPieces(lastQuietFen, oppColor);
    const netLoss = (matScore(bMe) - matScore(bOpp)) - (matScore(aMe) - matScore(aOpp));
    // For quiet ply-0 attacks (like b5 kicking/trapping a queen), require losing a non-pawn piece
    const firstQuiet = (() => {
      try { const c0 = new Chess(fenAfter); const m0 = c0.move(toMoveObj(moves[0])); return m0 && !m0.captured && !c0.inCheck(); } catch { return false; }
    })();
    if (netLoss < 1) return null;
    if (firstQuiet && !['q', 'r', 'b', 'n'].some((t) => (bMe[t] - aMe[t]) > (bOpp[t] - aOpp[t]))) return null;
    if (netLoss >= VAL.q - VAL.r && bMe.q > aMe.q && bMe.q - aMe.q > bOpp.q - aOpp.q) return 'a queen';
    return describeMaterialSwing(bMe, aMe, bOpp, aOpp, netLoss);
  } catch { return null; }
}

// Require the quiet move to create the capture before the defender chooses a reply.
export function threatensFreePawn(fen, uci, pv) {
  if (!fen || !uci || pv?.[0] !== uci || !pv[2]) return false;
  try {
    const chess = new Chess(fen);
    const target = pv[2].slice(2, 4);
    const victim = chess.get(target);
    const origin = uci.slice(0, 2);
    const mover = chess.get(origin);
    if (victim?.type !== 'p' || !mover || victim.color === mover.color
      || chess.attackers(target, mover.color).includes(origin)) return false;
    const move = chess.move(toMoveObj(uci));
    if (move.captured || move.to !== pv[2].slice(0, 2) || chess.inCheck() || isHangingAfter(chess, move.to)) return false;
    const threat = chess.fen().split(' ');
    threat[1] = move.color;
    threat[3] = '-';
    if (!detectFreeCapture(threat.join(' '), pv[2], { includePawns: true, allowTrade: false })) return false;
    chess.move(toMoveObj(pv[1]));
    return detectFreeCapture(chess.fen(), pv[2], { includePawns: true, allowTrade: false }) === 'pawn';
  } catch { return false; }
}

/** A knight can threaten a royal fork by taking a pawn on its next turn. */
export function pawnCaptureForkThreat(fen, uci, replyUci, replyPv) {
  if (!replyPv?.[1] || replyPv[0] !== replyUci) return '';
  const move = moveOnBoard(fen, uci);
  if (move?.piece !== 'n' || !threatensFreePawn(fen, uci, [uci, ...replyPv])) return '';
  const sameSide = move.after.split(' ');
  sameSide[1] = move.color;
  sameSide[3] = '-';
  const probe = sameSide.join(' ');
  const forkUci = replyPv[1];
  const targets = detectForkTargets(probe, forkUci);
  if (!targets?.some((target) => target.captured === 'k')) return '';
  const fork = moveOnBoard(probe, forkUci);
  const defenses = new Chess(fork.after).moves({ verbose: true });
  if (!defenses.length) return '';
  const target = targets.find((piece) => 'rq'.includes(piece.captured)
    && defenses.every((reply) => netCaptureValue(moveOnBoard(reply.after, fork.to + piece.to)) > 0));
  return target ? `This threatens to win a ${NAMES[target.captured]} through a fork.` : '';
}

export function detectWonMaterialInPv(fenBefore, pv, moverColor) {
  const res = pvNetMaterialChange(fenBefore, pv, moverColor);
  if (!res || res.netDelta < 1) return null;
  return describeMaterialSwing(res.bOpp, res.aOpp, res.bMe, res.aMe, res.netDelta);
}

// ---------------- Tier 2 & 3: Concrete Piece Actions & Positional Principles ----------------

