// Deterministic 4-tier tactical & positional coach explainer (notation-free, no LLM).
import { Chess } from '../vendor/chess.js';
import { MATERIAL } from './config.js';
import { exchangeGain } from './exchange.js';
import { queenLossAfterEvasion } from './evasion.js';
import { createsLadderThreat, ladderMateInLine } from './ladder.js';
import { positionKey } from './position.js';

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ERRORS = new Set(['mistake', 'miss', 'blunder']);
const IGNORED_RELATIVE_PIN = 'The pin is ignored here, leaving a bigger target exposed.';
const WEAKENED_KING_SHIELD = 'Advancing the pawns in front of the king can compromise the king’s safety.';
const STRONG_REPLY_FALLBACK = 'This allows a strong reply.';
const LADDER_THREAT = 'This threatens to deliver a ladder mate.';
const ONLY_GOOD_MOVE_MISSED = 'This was a tough spot. There was only one good move, and it was easy to miss.';
const EQUAL_CP = 100;
const WINNING_CP = 225;

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const RAYS = { b: DIAG, r: ORTH, q: [...DIAG, ...ORTH] };

function toMoveObj(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

function sqName(file, rankIdx) {
  return String.fromCharCode(97 + file) + String(8 - rankIdx);
}

function scoreToCp(score) {
  if (!score) return null;
  if ('mate' in score) return score.mate > 0 ? 10000 : -10000;
  return score.cp;
}

// A drawn line must return to the same legal position with checks on the mover's turns.
function perpetualCheck(fenAfter, replyUci, replyScore, replyPv) {
  if (!fenAfter || replyScore?.cp !== 0 || !replyUci || replyPv?.[0] !== replyUci || replyPv.length < 4) {
    return false;
  }
  try {
    const chess = new Chess(fenAfter);
    if (!chess.inCheck()) return false;
    const start = positionKey(fenAfter);
    const moves = replyPv.slice(0, 8);
    for (let i = 0; i < moves.length; i++) {
      const move = chess.move(toMoveObj(moves[i]));
      if (move.captured || move.piece === 'p') return false;
      if (i % 2 === 1) {
        if (!chess.inCheck()) return false;
        if (positionKey(chess.fen()) === start) return true;
      }
    }
  } catch {}
  return false;
}

/** True if `sq` (occupied by the side that just moved) can be captured profitably or for free. */
function isHangingAfter(chessAfter, sq) {
  try {
    const piece = chessAfter.get(sq);
    if (!piece) return false;
    const caps = chessAfter.moves({ verbose: true }).filter((x) => x.to === sq && x.captured);
    if (!caps.length) return false;
    // Lower-value attacker can take profitably
    if (caps.some((x) => VAL[x.piece] < VAL[piece.type])) return true;
    // Otherwise check if `sq` is undefended after the cheapest capture
    caps.sort((a, b) => VAL[a.piece] - VAL[b.piece]);
    const c2 = new Chess(chessAfter.fen());
    c2.move({ from: caps[0].from, to: caps[0].to, promotion: caps[0].promotion });
    return !c2.moves({ verbose: true }).some((x) => x.to === sq && x.captured);
  } catch { return false; }
}

/** True if the side to move in `chess` has NO legal recapture after capturing on `move.to`. */
function isUndefendedCapture(probe, move) {
  try {
    const after = new Chess(probe.fen());
    const cap = after.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (!cap) return false;
    return !after.moves({ verbose: true }).some((x) => x.to === cap.to && x.captured);
  } catch { return false; }
}

/** True if `sq` (occupied by `sideColor`) is defended by a friendly pawn. */
function isDefendedByPawn(board, sq, sideColor) {
  const f = sq.charCodeAt(0) - 97;
  const r = 8 - Number(sq[1]);
  const pr = sideColor === 'w' ? r + 1 : r - 1;
  if (pr < 0 || pr > 7) return false;
  for (const df of [-1, 1]) {
    const pf = f + df;
    if (pf < 0 || pf > 7) continue;
    const p = board[pr][pf];
    if (p && p.color === sideColor && p.type === 'p') return true;
  }
  return false;
}

/** Fast geometric check: true if `sq` is defended by another piece of `sideColor` on `board` (immune to check-masking). */
function isSquareDefendedBy(board, sq, sideColor) {
  const f0 = sq.charCodeAt(0) - 97;
  const r0 = 8 - Number(sq[1]);
  // Pawns
  const pr = sideColor === 'w' ? r0 + 1 : r0 - 1;
  if (pr >= 0 && pr <= 7) {
    for (const df of [-1, 1]) {
      const pf = f0 + df;
      if (pf >= 0 && pf <= 7) {
        const p = board[pr][pf];
        if (p && p.color === sideColor && p.type === 'p') return true;
      }
    }
  }
  // Knights
  for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
    const f = f0 + df, r = r0 + dr;
    if (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const p = board[r][f];
      if (p && p.color === sideColor && p.type === 'n') return true;
    }
  }
  // King
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (df === 0 && dr === 0) continue;
      const f = f0 + df, r = r0 + dr;
      if (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        const p = board[r][f];
        if (p && p.color === sideColor && p.type === 'k') return true;
      }
    }
  }
  // Diagonal sliders (bishop / queen)
  for (const [df, dr] of DIAG) {
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const p = board[r][f];
      if (!p) continue;
      if (p.color === sideColor && (p.type === 'b' || p.type === 'q')) return true;
      break;
    }
  }
  // Orthogonal sliders (rook / queen)
  for (const [df, dr] of ORTH) {
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const p = board[r][f];
      if (!p) continue;
      if (p.color === sideColor && (p.type === 'r' || p.type === 'q')) return true;
      break;
    }
  }
  return false;
}

// ---------------- Tier 1: Concrete Tactical Motifs ----------------

/**
 * Detect if playing `uci` on `fen` creates a fork:
 * - >= 2 genuinely threatened non-pawn targets (king, greater value than the forker, or a profitable capture), OR
 * - 1 genuinely threatened non-king piece + 1 undefended enemy pawn.
 * Rejects moves where the forking piece immediately hangs, or where a target is a defended lower/equal piece.
 */
function detectForkTargets(fen, uci) {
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
function defenderDisplacementThreat(fen, uci) {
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
function pawnForkForcesExchange(fen, pv) {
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
function forkFollowedByCapture(fen, pv) {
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
function winningCheckingFork(fen, pv) {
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

function winningForkSequence(fen, pv) {
  return forkFollowedByCapture(fen, pv) || winningDelayedFork(fen, pv)
    || pawnForkForcesExchange(fen, pv) || forkOnPawnDefender(fen, pv);
}

function explainForkWin(fork, prefix) {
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
function detectNewPinOrSkewer(fen, uci, replyUci) {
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
function winningDelayedSkewer(fen, pv) {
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
function winningSkewerAfterSetup(fen, pv) {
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

function explainDelayedSkewer(tactic, prefix) {
  const target = tactic.piece ? `a ${tactic.piece}` : 'material';
  return `${prefix} ${target} through an eventual skewer.`;
}

/** Detect if moving a piece uncovers a check, a higher-value target, or an undefended piece. */
export function detectDiscoveredAttack(fen, uci) {
  const motif = detectedDiscovery(fen, uci);
  return motif?.kind === 'attack' ? { kind: motif.kind, target: motif.target } : motif;
}

function detectedDiscovery(fen, uci) {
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
      if (!slider) continue;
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

function firstPieceAlongRay(board, file, rank, df, dr) {
  for (let f = file + df, r = rank + dr; board[r] && f >= 0 && f < 8; f += df, r += dr) {
    if (board[r][f]) return { piece: board[r][f], square: sqName(f, r) };
  }
  return null;
}

/** Return the captured piece when a pinned pawn is what makes the capture profitable. */
function winsMaterialThroughPinnedPawn(fen, uci) {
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

function pinnedPawnWin(fen, uci) {
  const captured = winsMaterialThroughPinnedPawn(fen, uci);
  if (!captured) return '';
  return captured === 'p'
    ? 'This wins material because the pawn is pinned.'
    : 'This wins material, taking advantage of the pinned defender.';
}

function isEqualOrBetterRecapture(fen, uci, reply) {
  if (!fen || !uci || !reply || uci.slice(2, 4) !== reply.slice(2, 4)) return false;
  try {
    const move = new Chess(fen).move(toMoveObj(uci));
    return Boolean(move.captured && VAL[move.captured] >= VAL[move.piece]);
  } catch { return false; }
}

/** Detect if a forced mate (<= 3 moves) is a back-rank checkmate (king boxed behind own pawns). */
function isBackRankMate(fenAfter, replyUci, replyScore, moverColor) {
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

function formatForkTargets(pieces) {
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
function detectAbandonedDefender(fenBefore, uci, replyUci, me) {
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
function freeCaptureAfterMovingDefender(fen, uci, bestUci, replyUci, replyPv) {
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
function detectIgnoredHangingPiece(fenBefore, uci, replyUci, me) {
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
function isKnightOutpost(board, m) {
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
function detectProphylaxis(fenBefore, fenAfter, uci, bestUci, replyUci, replyPv) {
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

function captureGain(chess, move) {
  return VAL[move.captured] - (isUndefendedCapture(chess, move) ? 0 : VAL[move.piece]);
}

function pawnForkWins(chess, forker) {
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

function winningAbsolutePin(chess, move) {
  if (!RAYS[move.piece]) return null;
  const file = move.to.charCodeAt(0) - 97;
  const rank = 8 - Number(move.to[1]);
  const pin = findPinOrSkewerFromSq(chess.board(), file, rank, move.piece, move.color);
  return pin?.kind === 'pin' && pin.back === 'king' && pinWins(chess, pin) ? pin.front : null;
}

/** A move can stop a direct mate by guarding the mating square. */
function guardsAgainstImmediateMate(fen, uci) {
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
function detectPreventedTactic(after, move) {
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
function detectMateThreat(fen, uci) {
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
    if (netLost(t) > 0 && netSwing >= minNetFor[t]) return `a ${NAMES[t]}`;
  }
  return 'material';
}

function pvNetMaterialChange(fenStart, pv, forColor, { targetSq, sliderSq, fenBefore = fenStart } = {}) {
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
function winningAbsolutePinInLine(fen, pv) {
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
function winningCheckContinuation(fen, uci, pv) {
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

/** A check can set up a discovered double attack whose moving piece wins the second target. */
function winsThroughDelayedDiscovery(fen, pv) {
  if (!pv?.[4]) return false;
  const setup = moveOnBoard(fen, pv[0]);
  if (!setup?.san.endsWith('+')) return false;
  const response = moveOnBoard(setup.after, pv[1]);
  const reveal = response && moveOnBoard(response.after, pv[2]);
  if (!reveal) return false;
  const discovery = detectedDiscovery(response.after, pv[2]);
  if (discovery?.kind !== 'attack') return false;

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
function crossSquarePawnTrade(fen, pv) {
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
function winningCaptureSequence(fen, uci, pv) {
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
function tradesTwoActivePiecesForRook(fen, pv) {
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
function equalCaptureSequence(first, replyPv) {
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
function tradeDelaysRetreat(first, replyPv) {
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
function checkingTradeUncoversPawn(first, replyPv) {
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

function explainsPromotion(piece) {
  return `This promotes a pawn to a ${NAMES[piece]}.`;
}

function detectLostPieceInPv(fenBefore, fenAfter, pv, moverColor) {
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
    if (netLoss >= VAL.q - VAL.r && bMe.q - aMe.q > bOpp.q - aOpp.q) return 'a queen';
    return describeMaterialSwing(bMe, aMe, bOpp, aOpp, netLoss);
  } catch { return null; }
}

// Require the quiet move to create the capture before the defender chooses a reply.
function threatensFreePawn(fen, uci, pv) {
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
function pawnCaptureForkThreat(fen, uci, replyUci, replyPv) {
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

function detectWonMaterialInPv(fenBefore, pv, moverColor) {
  const res = pvNetMaterialChange(fenBefore, pv, moverColor);
  if (!res || res.netDelta < 1) return null;
  return describeMaterialSwing(res.bOpp, res.aOpp, res.bMe, res.aMe, res.netDelta);
}

// ---------------- Tier 2 & 3: Concrete Piece Actions & Positional Principles ----------------

function isPassedPawn(board, file, rankIdx, color) {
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

function createsPassedPawn(before, after, move) {
  if (move.piece !== 'p' || move.promotion) return false;
  const file = (square) => square.charCodeAt(0) - 97;
  const rank = (square) => 8 - Number(square[1]);
  return !isPassedPawn(before, file(move.from), rank(move.from), move.color)
    && isPassedPawn(after, file(move.to), rank(move.to), move.color);
}

/** Find an enemy passer whose advance or promotion is blocked by the move. */
function passedPawnBlockade(move, after) {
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

function explainPassedPawnBlockade(kind) {
  return kind === 'promotion' ? 'This occupies the promotion square.' : 'This blockades a passed pawn.';
}

function allowsOccupationOfPromotionSquare(fen, uci, replyUci) {
  const push = moveOnBoard(fen, uci);
  if (!push || push.piece !== 'p' || push.promotion || push.to[1] !== (push.color === 'w' ? '7' : '2')) return false;
  const reply = moveOnBoard(push.after, replyUci);
  return Boolean(reply && reply.to[0] === push.to[0] && passedPawnBlockade(reply, new Chess(reply.after))?.kind === 'promotion');
}

function isOpenOrSemiOpenFile(board, file, color) {
  for (let r = 0; r < 8; r++) {
    const sq = board[r][file];
    if (sq && sq.type === 'p' && sq.color === color) return false;
  }
  return true;
}

function isCompletelyOpenFile(board, file) {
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

function netCaptureValue(move) {
  return move?.captured ? VAL[move.captured] - exchangeGain(new Chess(move.after), move.to) : 0;
}

/** An apparent recapture can leave a second target without its defender. */
function overloadAtCapture(fen, uci) {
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

function explainOverload(piece, prefix) {
  const target = piece === 'p' ? 'a pawn' : 'material';
  return `${prefix} ${target} by overloading a defender.`;
}

function overloadInLine(fen, pv) {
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

function ignoresRelativePin(fen, uci, bestUci, replyUci) {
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
function coordinatesSliders(fen, uci) {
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

function stackingExplanation(color) {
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
function detectAddedPressure(fenBefore, uci, { allowCapture = false } = {}) {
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

function addsPressureToPinnedTarget(fen, uci, targetSq) {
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

function explainPinnedPressure(pressure, continuation) {
  if (pinnedPressureWinsMaterial(pressure, continuation)) return 'Threatening that pinned piece is going to win material.';
  return pressure.piece === 'pawn'
    ? 'The pawn comes under even more pressure now.'
    : `This adds pressure to the pinned ${pressure.piece}.`;
}

function moveOnBoard(fen, uci) {
  try {
    return new Chess(fen).move(toMoveObj(uci));
  } catch { return null; }
}

/** Taking the sacrifice can draw a pinning piece onto the pinned piece's capture square. */
function sacrificeReleasesPinnedPiece(fenBefore, uci, replyPv) {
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

function ignoredPinnedCapture(fenAfter, replyUci, best) {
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

function replyWinningPinnedPressure(fenAfter, replyUci, replyPv) {
  if (!replyUci || replyPv?.[0] !== replyUci) return null;
  const attackerSq = replyUci.slice(2, 4);
  const continuation = replyPv.slice(1, MATERIAL.plies + 1);
  if (!continuation.some((move) => move.startsWith(attackerSq))) return null;
  const pressure = detectAddedPressure(fenAfter, replyUci);
  return pinnedPressureWinsMaterial(pressure, continuation) ? pressure : null;
}

/** Detect an in-between move (zwischenzug) or counterthreat instead of retreating/recapturing. */
function detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me) {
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
function weakensKingShield(fenBefore, uci, me) {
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
function castlesIntoAttack(fen, uci, bestUci, replyUci) {
  const played = moveOnBoard(fen, uci);
  if (!played || !/[kq]/.test(played.flags)) return false;
  const danger = detectNewPinOrSkewer(played.after, replyUci);
  if (danger?.kind !== 'pin' || danger.back !== 'king') return false;
  const best = moveOnBoard(fen, bestUci);
  if (!best) return false;
  const alternative = detectNewPinOrSkewer(best.after, replyUci);
  return alternative?.kind !== 'pin' || alternative.back !== 'king';
}

function nonPawnCount(fen) {
  return fen.split(' ')[0].replace(/[^nbrqNBRQ]/g, '').length;
}

/** Detect if a move rescues an attacked non-pawn piece to a safe square (not an immediate equal trade). */
function detectSavesPiece(fenBefore, uci, { includePawns = false, allowLosingCaptures = false } = {}) {
  if (!fenBefore || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    const fromSq = uci.slice(0, 2);
    const piece = before.get(fromSq);
    if (!piece || piece.type === 'k' || (piece.type === 'p' && !includePawns)) return null;
    const f = fenBefore.split(' ');
    f[1] = piece.color === 'w' ? 'b' : 'w';
    f[3] = '-';
    const oppProbe = new Chess(f.join(' '));
    const oppCaps = oppProbe.moves({ verbose: true }).filter((x) => x.to === fromSq && x.captured);
    if (!oppCaps.length) return null;
    // Piece must actually be in danger: undefended OR attacked by a strictly lower-value piece
    const inDanger = oppCaps.some((x) => VAL[x.piece] < VAL[piece.type])
      || !isSquareDefendedBy(before.board(), fromSq, piece.color);
    if (!inDanger) return null;
    const after = new Chess(fenBefore);
    const m = after.move(toMoveObj(uci));
    if (!m || isHangingAfter(after, m.to)) return null;
    // An immediate equal trade is not a retreat. Captures that lose material do not
    // make the destination unsafe.
    if (after.moves({ verbose: true }).some((capture) => capture.to === m.to && capture.captured
      && (!allowLosingCaptures || VAL[capture.captured] >= exchangeGain(new Chess(capture.after), capture.to)))) return null;
    return NAMES[piece.type];
  } catch { return null; }
}

/** Detect if `uci` defends a friendly non-pawn piece that was hanging before the move. */
function detectDefendsPiece(fenBefore, uci, { pawnOnly = false } = {}) {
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

/** Detect if a safe move attacks a higher-value or undefended enemy non-pawn piece (excluding equal trade offers). */
function detectPieceAttack(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || isHangingAfter(chess, m.to)) return null;
    const oppMoves = chess.moves({ verbose: true });
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const caps = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k');
    caps.sort((a, b) => VAL[b.captured] - VAL[a.captured]);
    for (const c of caps) {
      // Mutual equal-piece faceoff (e.g. Qe5+ facing Qc5 or Bf4 facing Be4) is a trade offer, not an attack
      if (VAL[c.captured] === VAL[m.piece] && oppMoves.some((om) => om.from === c.to && om.to === m.to)) {
        continue;
      }
      if (VAL[c.captured] > VAL[m.piece] || isUndefendedCapture(probe, c)) {
        return NAMES[c.captured];
      }
    }
    return null;
  } catch { return null; }
}

/** Find new, profitable captures a quiet piece move threatens against pawns. */
function threatenedPawnSquares(move) {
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
function tempoAttack(fen, uci, responseUci) {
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

function tempoAction(tempo) {
  return tempo.develops ? `develop a piece while also winning a tempo on a ${tempo.piece}`
    : `win a tempo by threatening a ${tempo.piece}`;
}

function explainTempo(tempo) {
  return tempo.develops ? `This develops a piece while also winning a tempo on a ${tempo.piece}.`
    : `This wins a tempo by threatening a ${tempo.piece}.`;
}

function allowedTempo(fenBefore, fenAfter, bestUci, bestPv, replyUci, replyPv) {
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
function detectQueenTradeOffer(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || m.piece !== 'q' || isHangingAfter(chess, m.to)) return false;
    return chess.moves({ verbose: true }).some((om) => om.piece === 'q' && om.to === m.to);
  } catch { return false; }
}

function lostCastlingRights(fenBefore, fenAfter, color) {
  if (!fenBefore || !fenAfter) return false;
  const b = fenBefore.split(' ')[2] || '-';
  const a = fenAfter.split(' ')[2] || '-';
  const mask = color === 'w' ? /[KQ]/ : /[kq]/;
  return mask.test(b) && !mask.test(a);
}

function hasFriendlyRookOnFile(board, file, color, excludeRankIdx) {
  for (let r = 0; r < 8; r++) {
    if (r === excludeRankIdx) continue;
    const sq = board[r][file];
    if (sq && sq.type === 'r' && sq.color === color) return true;
  }
  return false;
}

/** Describe the pawn structure created by every legal recapture on a square. */
function doubledPawnsOnRecapture(chessAfter, square) {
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

function moveDoublesPawns(move, replyUci) {
  if (!move?.captured || move.captured === 'p' || replyUci?.slice(2, 4) !== move.to) return null;
  const recapture = moveOnBoard(move.after, replyUci);
  return recapture?.captured ? doubledPawnsOnRecapture(new Chess(move.after), move.to) : null;
}

function isKingLuft(board, m) {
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

function connectsRooks(fenBefore, fenAfter, color) {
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

function preparesCastling(fenBefore, fenAfter, color) {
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
function pieceMobilityGain(fenBefore, uci, { safeOnly = false, allowBackRank = false } = {}) {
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
function forcesPassiveBishop(fen, pv, playedUci, bestUci) {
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
function gainsControlOfPromotionSquare(move) {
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
function classifyCheckResponse(fenBefore, uci) {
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
function detectIgnoredThreat(fenBefore, uci, me) {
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

function entersKingZone(board, m) {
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

function invadesEnemyHalf(m) {
  if (!'qrbn'.includes(m.piece)) return false;
  const r1 = Number(m.from[1]), r2 = Number(m.to[1]);
  return m.color === 'w' ? (r1 <= 4 && r2 >= 5) : (r1 >= 5 && r2 <= 4);
}

function preparesCentralPawnPush(move, replyUci, pushUci) {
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

function supportsCentralPawn(board, m) {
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

function preparesFianchetto(board, m) {
  if (m.piece !== 'p') return false;
  const map = m.color === 'w'
    ? { b2b3: [7, 2], g2g3: [7, 5] }
    : { b7b6: [0, 2], g7g6: [0, 5] };
  const bPos = map[m.from + m.to];
  if (!bPos) return false;
  const sq = board[bPos[0]][bPos[1]];
  return Boolean(sq && sq.type === 'b' && sq.color === m.color);
}

function detectSavesOrDefendsPawn(fenBefore, fenAfter, bestUci, replyUci, me) {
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
function defendThreatenedPawn(best, played, replyUci) {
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

function opposingRookChallengesOpenFile(played, best, replyUci) {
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

function passivelyRetreatsWithRook(played, best, replyUci) {
  if (played.piece !== 'r' || !replyUci) return false;
  const attacker = replyUci.slice(0, 2);
  if (!new Chess(best.before).attackers(best.from, best.color === 'w' ? 'b' : 'w').includes(attacker)
    || !new Chess(best.after).attackers(attacker, best.color).includes(best.to)
    || new Chess(played.after).attackers(attacker, played.color).includes(played.to)) return false;
  return Boolean(detectForkTargets(played.after, replyUci)?.some((target) => target.to === played.to));
}

/** A quiet queen escape can give up the chance to turn the attack back on its source. */
function queenEscapeLosesCounterplay(fen, uci, bestUci) {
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

/** Describe concrete Tier 2 & Tier 3 features of a better move (`bestUci` on `fenBefore`). */
function explainBetterMoveAction({
  fenBefore, fenAfter, uci, bestUci, replyUci, bestScore, ply, me, prevUci, prevCaptured, missedOnlyWin, bestPv, replyPv,
  kingShield, promotionBlocked,
}) {
  if (!fenBefore || !bestUci) return '';
  try {
    const c = new Chess(fenBefore);
    const wasInCheck = c.inCheck();
    const m = c.move(toMoveObj(bestUci));
    if (!m) return '';
    const cPlayed = uci ? new Chess(fenBefore) : null;
    const played = cPlayed ? cPlayed.move(toMoveObj(uci)) : null;
    const playedInCheck = Boolean(cPlayed && cPlayed.inCheck());
    const bestCp = scoreToCp(bestScore);
    const oppColor = m.color === 'w' ? 'b' : 'w';
    const board = c.board();
    const safe = !isHangingAfter(c, m.to);

    // Check response when king was in check before the move
    if (wasInCheck) {
      const bestResp = classifyCheckResponse(fenBefore, bestUci);
      const playedResp = classifyCheckResponse(fenBefore, uci);
      if (bestResp === 'capture' && playedResp !== 'capture') return 'Capturing the checking piece was better.';
      if (bestResp === 'block' && playedResp !== 'block') return 'Blocking the check was better.';
      if (bestResp === 'evade' && playedResp !== 'evade') return 'Evading the check with the king was better.';
      if (bestResp === 'evade') return 'Evading the check to a better square was better.';
      if (bestResp === 'block') return 'Blocking the check a different way was better.';
      return 'A better way to get out of check was available.';
    }

    // The same piece can be active on either square while only one square is safe.
    if (played?.from === m.from && !played.captured && safe && replyUci?.slice(2, 4) === played.to
      && detectFreeCapture(fenAfter || cPlayed.fen(), replyUci, { allowTrade: false }) === NAMES[m.piece]) {
      return `Moving the ${NAMES[m.piece]} to a safer square was better.`;
    }
    // Tier 2: Concrete piece actions
    if (m.promotion) return 'Promoting the pawn was better.';
    if (m.flags.includes('k') || m.flags.includes('q')) {
      if (played && (played.flags.includes('k') || played.flags.includes('q'))) {
        return m.flags.includes('k') ? 'Castling kingside was better.' : 'Castling queenside was better.';
      }
      return 'Castling was better.';
    }
    // Recapturing on the square where opponent just captured (when played move didn't recapture)
    if (prevCaptured && prevUci && m.captured && m.to === prevUci.slice(2, 4) && played?.to !== m.to) {
      return `Recapturing the ${NAMES[m.captured]} was better.`;
    }
    if (m.piece === 'b' && played?.from === m.from && !m.captured && !played.captured
      && '18'.includes(m.to[1]) && exchangeGain(c, m.to) === 0) {
      const allowBackRank = { allowBackRank: true };
      const safeSquares = { ...allowBackRank, safeOnly: true };
      if (pieceMobilityGain(fenBefore, bestUci, allowBackRank) >= 3
        && pieceMobilityGain(fenBefore, bestUci, safeSquares) > Math.max(0, pieceMobilityGain(fenBefore, uci, safeSquares))) {
        return 'The better move was to move a bishop to a more active position.';
      }
    }
    const saved = detectSavesPiece(fenBefore, bestUci, { includePawns: true, allowLosingCaptures: true });
    if (saved) {
      if (saved === 'pawn') return 'The best option was to move a pawn out of danger.';
      if (played && played.from === m.from) {
        if (isHangingAfter(cPlayed, played.to)) return `Moving the ${saved} to a safer square was better.`;
        const retreat = `The best option was to move a ${saved} to safety.`;
        if (passivelyRetreatsWithRook(played, m, replyUci)) {
          return 'This places the rook in a passive position. This misses a better way to move a rook out of danger.';
        }
        if (bestPv?.[1] && bestPv[1] !== replyUci && opposingRookChallengesOpenFile(played, m, replyUci)) {
          return retreat + ' This allows the opponent to challenge the opposing rook for the open file.';
        }
        return retreat;
      }
      return `Moving the ${saved} to safety was better.`;
    }
    const doublesRooks = m.piece === 'r' && m.from[0] !== m.to[0]
      && hasFriendlyRookOnFile(board, m.to.charCodeAt(0) - 97, m.color, 8 - Number(m.to[1]));
    if (doublesRooks && safe) return 'Doubling rooks was better.';
    const defended = detectDefendsPiece(fenBefore, bestUci);
    if (defended) return `Defending the ${defended} was better.`;
    const block = blocksAttackOn(fenBefore, bestUci);
    if (block && blocksAttackOn(fenBefore, uci)?.target !== block.target) {
      return `The better move was to block an attack on a vulnerable ${block.piece}.`;
    }
    if (m.piece === 'p' && !m.captured && isPassedPawn(board, m.to.charCodeAt(0) - 97, 8 - Number(m.to[1]), m.color)) {
      if (!played || played.from !== m.from) return 'Pushing the passed pawn was better.';
    }
    if (m.captured === 'q' && m.piece === 'q' && !(played?.piece === 'q' && played?.captured === 'q')) {
      return 'Trading queens was better.';
    }
    const doubled = m.captured && m.captured !== 'p' && doubledPawnsOnRecapture(c, m.to);
    if (doubled === 'isolated') return 'The better move was to force isolated doubled pawns.';
    if (doubled === 'castle') return 'The better move was to force doubling of castle pawns.';
    if (doubled) return "Damaging the opponent's pawn structure was better.";
    if (m.captured && m.captured !== 'p' && VAL[m.captured] >= VAL[m.piece] && bestCp != null && bestCp >= 200) {
      return missedOnlyWin && VAL[m.captured] === VAL[m.piece] ? ONLY_GOOD_MOVE_MISSED : 'Simplifying the position was better.';
    }
    const pressure = detectAddedPressure(fenBefore, bestUci);
    if (pressure?.pinned && !addsPressureToPinnedTarget(fenBefore, uci, pressure.targetSq)) {
      const target = pressure.piece === 'pawn' ? 'pawn' : 'piece';
      return `The better move was to add pressure to a pinned ${target}.`;
    }
    const tempo = bestUci !== uci && bestCp >= -WINNING_CP && bestPv?.[0] === bestUci
      && tempoAttack(fenBefore, bestUci, bestPv[1]);
    if (tempo) {
      const playedTempo = tempoAttack(fenBefore, uci, replyUci);
      if (playedTempo?.square === tempo.square && playedTempo.develops === tempo.develops) {
        return `This misses a better way to ${tempoAction(tempo)}.`;
      }
      return `The better move was to ${tempoAction(tempo)}.`;
    }
    const target = detectPieceAttack(fenBefore, bestUci);
    if (target && detectPieceAttack(fenBefore, uci) !== target) {
      if (m.piece === 'p' && kingShield) return `The best option was to attack the ${target} with a pawn.`;
      return m.piece === 'p' ? `Kicking the ${target} with a pawn was better.` : `Attacking the ${target} was better.`;
    }
    const blockade = passedPawnBlockade(m, c);
    if (blockade && !(played?.captured === 'p' && played.to === blockade.pawn)) {
      return blockade.kind === 'promotion' ? 'The better move was to occupy the promotion square.'
        : 'The better move was to blockade a passed pawn.';
    }
    const pawnChallenge = classifyPawnChallenge(board, m);
    const attacksNewPawnChain = !m.captured && pawnChallenge === 'chain'
      && !(played?.piece === 'p' && classifyPawnChallenge(cPlayed.board(), played) === 'chain');
    if (pressure && (pressure.piece !== 'pawn' || !attacksNewPawnChain)) {
      return kingShield || promotionBlocked ? `The better move was to add an attacker against a ${pressure.piece}.`
        : `Adding an attacker on the ${pressure.piece} was better.`;
    }
    if (c.inCheck() && safe) {
      if (playedInCheck && played?.from === m.from && played.to !== m.to
        && !played.captured && !m.captured) {
        const king = c.findPiece({ type: 'k', color: oppColor })[0];
        if (c.attackers(king, m.color).includes(m.to) && cPlayed.attackers(king, m.color).includes(played.to)) {
          return `This misses a better way to check the king with a ${NAMES[m.piece]}.`;
        }
      }
      if (!playedInCheck) return 'Giving check was better.';
    }
    if (m.captured === 'p' && !played?.captured) {
      return safe ? 'Winning the pawn was better.' : 'Capturing the pawn was better.';
    }
    if (m.captured && m.captured !== 'p' && (safe || VAL[m.captured] >= VAL[m.piece])) {
      if (played?.captured !== m.captured) return `Trading the ${NAMES[m.captured]} was better.`;
    }
    if (safe && bestPv?.[0] === bestUci && preparesCentralPawnPush(m, bestPv[1], bestPv[2])) {
      return 'The better move was to prepare a central pawn push.';
    }
    const pawnDef = detectSavesOrDefendsPawn(fenBefore, fenAfter, bestUci, replyUci, me);
    if (pawnDef) return pawnDef;

    if (missedOnlyWin) {
      if (threatensFreePawn(fenBefore, bestUci, bestPv)
        && !threatensFreePawn(fenBefore, uci, [uci, ...(replyPv ?? [])])) {
        return 'The better move was to threaten to capture a pawn.';
      }
      return ONLY_GOOD_MOVE_MISSED;
    }

    // Tier 3: Phase-aware positional principles
    const endgame = nonPawnCount(fenBefore) <= 6;
    const backRank = m.color === 'w' ? '1' : '8';
    const seventhRank = m.color === 'w' ? '7' : '2';
    const toFile = m.to.charCodeAt(0) - 97;
    if (ply <= 30 && (m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank && played?.from !== m.from) {
      return `Developing the ${NAMES[m.piece]} was better.`;
    }
    if (connectsRooks(fenBefore, c.fen(), me) && !connectsRooks(fenBefore, fenAfter, me)) {
      return 'Connecting the rooks was better.';
    }
    if (preparesCastling(fenBefore, c.fen(), me) && !preparesCastling(fenBefore, fenAfter, me)) {
      return 'Preparing to castle was better.';
    }
    if (attacksNewPawnChain) {
      return 'The better move was to attack a pawn chain.';
    }
    if (safe && createsPawnChain(board, m) && !(played?.piece === 'p' && createsPawnChain(cPlayed.board(), played))) {
      if (opensBackRankBishop(board, m) && !(played && opensBackRankBishop(cPlayed.board(), played))) {
        return 'The better move was to prepare a bishop for development.';
      }
      return 'The best option was to create a pawn chain.';
    }
    if (ply <= 24 && m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1])) {
      return 'Fighting for the center was better.';
    }
    if (pawnChallenge) {
      return 'Pushing a pawn break was better.';
    }
    if (supportsCentralPawn(board, m)) {
      return 'Supporting the center was better.';
    }
    if (preparesFianchetto(board, m)) {
      return 'Preparing to fianchetto the bishop was better.';
    }
    if (isKingLuft(board, m) && !(played && cPlayed && isKingLuft(cPlayed.board(), played))) {
      return 'Giving the king an escape square was better.';
    }
    if (safe && nonPawnCount(fenBefore) > 4 && entersKingZone(board, m)) {
      return `Bringing the ${NAMES[m.piece]} toward the king was better.`;
    }
    if (m.piece === 'r' && m.from[1] !== seventhRank && m.to[1] === seventhRank) {
      return 'Bringing the rook to the 7th rank was better.';
    }
    if (m.piece === 'r' && m.from[0] !== m.to[0] && isOpenOrSemiOpenFile(board, toFile, m.color)) {
      if (played?.from === m.from) return 'Putting the rook on a better file was better.';
      return isCompletelyOpenFile(board, toFile)
        ? 'Activating the rook on an open file was better.'
        : 'Activating the rook on a semi-open file was better.';
    }
    if (m.piece === 'r' && m.from[1] === backRank && 'abgh'.includes(m.from[0]) && 'cde'.includes(m.to[0])) {
      return 'Centralizing the rook was better.';
    }
    if (m.piece === 'r' && m.from[1] !== m.to[1] && '3456'.includes(m.to[1])) {
      return 'Activating the rook was better.';
    }
    if (isKnightOutpost(board, m)) {
      return 'Placing the knight on an outpost was better.';
    }
    if (m.piece === 'k') {
      if (played?.piece === 'k') {
        const centerDist = (sq) => Math.abs((sq.charCodeAt(0) - 97) - 3.5) + Math.abs(Number(sq[1]) - 4.5);
        if (endgame && centerDist(m.to) + 0.5 < centerDist(played.to)) {
          return 'Moving the king closer to the center was better.';
        }
        return 'Moving the king to a better square was better.';
      }
      return endgame ? 'Activating the king was better.' : 'Moving the king to safety was better.';
    }
    if (safe && invadesEnemyHalf(m)) {
      return `Activating the ${NAMES[m.piece]} was better.`;
    }
    if (pieceMobilityGain(fenBefore, bestUci) >= 3 && (played?.from !== m.from || pieceMobilityGain(fenBefore, bestUci) > pieceMobilityGain(fenBefore, uci) + 2)) {
      return `Moving the ${NAMES[m.piece]} to a more active square was better.`;
    }
    if ((m.piece === 'n' || m.piece === 'b' || m.piece === 'q')
      && ('ah'.includes(m.from[0]) || m.from[1] === backRank)
      && 'cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])) {
      return `Activating the ${NAMES[m.piece]} was better.`;
    }
    if (m.piece === 'p' && safe && '45'.includes(m.to[1])) {
      return endgame ? 'Advancing the pawn was better.' : 'Gaining space with the pawn was better.';
    }
    const pawnThreats = threatenedPawnSquares(m);
    if (pawnThreats.length) {
      const playedThreats = threatenedPawnSquares(played);
      if (played?.from === m.from && pawnThreats.some((square) => playedThreats.includes(square))) {
        return 'This misses a better way to threaten to capture a pawn.';
      }
      if (!playedThreats.length) {
        const threat = `The better move was to threaten a capture with a ${NAMES[m.piece]}.`;
        const reply = moveOnBoard(played?.after, replyUci);
        if (reply?.piece === 'b' && !reply.captured && bestPv?.[1] && bestPv[1] !== replyUci
          && pieceMobilityGain(played.after, replyUci, { safeOnly: true }) >= 2) {
          return threat + ' This allows the opponent to move a bishop to a more active position.';
        }
        return threat;
      }
    }
    if (m.piece === 'b' && !m.captured && pieceMobilityGain(fenBefore, bestUci) < 2
      && pieceMobilityGain(fenBefore, bestUci, { safeOnly: true }) >= 2
      && pieceMobilityGain(fenBefore, uci, { safeOnly: true }) < 2) {
      return 'The best option was to move a bishop to a more active position.';
    }
    return defendThreatenedPawn(m, played, replyUci);
  } catch { return ''; }
}

/** Describe concrete Tier 2 features of an opponent's punishing reply (`replyUci` on `fenAfter`). */
function explainReplyAction(fenBefore, fenAfter, uci, replyUci, me, replyPv) {
  if (!fenAfter || !replyUci) return '';
  try {
    const c = new Chess(fenAfter);
    const r = c.move(toMoveObj(replyUci));
    if (!r) return '';
    const played = fenBefore && uci ? new Chess(fenBefore).move(toMoveObj(uci)) : null;
    const isEqualRecapture = Boolean(played?.captured && r.to === played.to && VAL[played.captured] >= VAL[played.piece]);
    const board = c.board();
    const safe = !isHangingAfter(c, r.to);
    if (r.promotion) return 'This allows pawn promotion.';
    if (r.captured && c.inCheck()) {
      return r.captured === 'p' ? 'This exposes the king.' : 'This allows a strong check.';
    }
    if (r.piece === 'p' && !r.captured && isPassedPawn(board, r.to.charCodeAt(0) - 97, 8 - Number(r.to[1]), r.color)) {
      return 'This allows the passed pawn to advance.';
    }
    if (r.captured === 'q' && r.piece === 'q') return 'This allows a queen trade.';
    if (r.captured === 'p' && safe) {
      if (!isEqualRecapture) {
        const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
        if (abandoned) return `Moving the ${abandoned} leaves a pawn undefended.`;
      }
      return 'This gives up a pawn.';
    }
    if (r.captured && r.captured !== 'p' && !isEqualRecapture) {
      return safe ? 'This allows a favorable trade.' : `This allows the opponent to capture a ${NAMES[r.captured]}.`;
    }
    if (!r.captured) {
      const tempo = replyPv?.[0] === replyUci && tempoAttack(fenAfter, replyUci, replyPv[1]);
      if (tempo) return `This allows the opponent to ${tempoAction(tempo)}.`;
      const target = detectPieceAttack(fenAfter, replyUci);
      if (target) return r.piece === 'p' ? `This allows the ${target} to be kicked.` : `This allows an attack on the ${target}.`;
      if (c.inCheck() && detectQueenTradeOffer(fenAfter, replyUci)) return 'This allows a queen trade.';
    }
    if (c.inCheck() && safe) return 'This allows a strong check.';
    if (r.flags.includes('k') || r.flags.includes('q')) return 'This lets the opponent castle safely.';
    if (safe && nonPawnCount(fenAfter) > 4 && entersKingZone(board, r)) return 'This allows an attack near the king.';
    if (safe && invadesEnemyHalf(r)) return `This lets the opponent's ${NAMES[r.piece]} invade.`;
    if (uci && lostCastlingRights(fenBefore, fenAfter, me)) {
      const moved = new Chess(fenBefore).get(uci.slice(0, 2));
      if (moved?.type === 'k') return 'This gives up castling rights.';
    }
    return '';
  } catch { return ''; }
}

function offersDecoy(fen, uci) {
  const check = moveOnBoard(fen, uci);
  if (!check || check.captured || !check.san.endsWith('+')) return false;
  const checked = new Chess(check.after);
  return checked.moves({ verbose: true }).some((accept) => {
    if (accept.to !== check.to || !accept.captured || accept.piece === 'k') return false;
    const after = new Chess(accept.after);
    return after.moves({ verbose: true }).some((capture) => {
      if (!capture.captured || VAL[capture.captured] < VAL[check.piece]) return false;
      const original = moveOnBoard(fen, capture.lan);
      if (original?.captured !== capture.captured) return false;
      const before = new Chess(original.after);
      const oldRecapture = before.moves({ square: accept.from, verbose: true })
        .find((move) => move.to === capture.to && move.captured);
      return oldRecapture && captureGain(before, oldRecapture) > 0
        && exchangeGain(new Chess(capture.after), capture.to) === 0;
    });
  });
}

/** Find the material the opponent can take on the moved piece's square. */
function recommendedPieceOffer(fen, uci, bestUci, bestScore, playedScore) {
  if (!fen || !bestUci || bestUci === uci || !Number.isFinite(bestScore?.cp) || bestScore.cp < -WINNING_CP) return null;
  const move = moveOnBoard(fen, bestUci);
  if (!move || !'nbrq'.includes(move.piece)) return null;
  const after = new Chess(move.after);
  const gain = exchangeGain(after, move.to);
  if (move.captured) {
    const played = scoreToCp(playedScore);
    if (!Number.isFinite(played) || bestScore.cp - played < EQUAL_CP || gain <= VAL[move.captured]) return null;
  } else if (bestScore.cp < -EQUAL_CP || gain !== VAL[move.piece]) {
    return null;
  }
  return {
    capture: Boolean(move.captured),
    text: move.captured
      ? `The better move was to sacrifice a ${NAMES[move.piece]} with a capture.`
      : `The better move was to leave a ${NAMES[move.piece]} en prise.`,
  };
}

/** Tier 1 missed-opportunity check on `bestUci` (aligned with the green arrow). */
function explainMissedTactic({ fenBefore, fenAfter, uci, bestUci, bestScore, bestPv, playedScore, replyUci, replyPv, me }) {
  if (bestScore?.mate > 0) {
    if (!(playedScore?.mate > 0)) {
      const free = uci?.slice(2, 4) !== replyUci?.slice(2, 4)
        && detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
      return free ? `This leaves a ${free} undefended. This misses an opportunity to deliver checkmate.`
        : 'This misses forced checkmate.';
    }
    return bestScore.mate < playedScore.mate ? 'A faster checkmate was available.' : '';
  }
  if (!bestUci) return '';
  const trade = bestUci !== uci ? winningCaptureSequence(fenBefore, bestUci, bestPv) : null;
  if (trade && (trade !== 'pawn' || crossSquarePawnTrade(fenBefore, bestPv) !== 'win'
    || replyPv?.[0] !== replyUci || crossSquarePawnTrade(fenBefore, [uci, ...(replyPv ?? [])]) !== 'win')) {
    return `This misses an opportunity to capture a ${trade} and win material after the follow-up trades.`;
  }
  const check = bestUci !== uci ? winningCheckContinuation(fenBefore, bestUci, bestPv) : null;
  if (check) {
    const playedLine = replyUci && replyPv?.[0] === replyUci ? [uci, ...replyPv] : null;
    if ((winningCheckContinuation(fenBefore, uci, playedLine)?.gain ?? 0) < check.gain) {
      const gain = check.kind === 'fork' && check.piece ? `a ${check.piece}` : 'material';
      return `This misses an opportunity to win ${gain} through a ${check.kind}.`;
    }
  }
  if (bestUci !== uci && bestPv?.[0] === bestUci) {
    if (overloadInLine(fenBefore, bestPv) && !overloadInLine(fenBefore, [uci, ...(replyPv ?? [])])) {
      return 'This misses an opportunity to exploit an overloaded defender.';
    }
    const skewer = winningDelayedSkewer(fenBefore, bestPv);
    if (skewer && skewer.gain > (winningDelayedSkewer(fenBefore, [uci, ...(replyPv ?? [])])?.gain ?? 0)) {
      return explainDelayedSkewer(skewer, 'This misses an opportunity to win');
    }
    const playedLine = [uci, ...(replyPv ?? [])];
    const fork = winningForkSequence(fenBefore, bestPv) || winningCheckingFork(fenBefore, bestPv);
    const playedFork = fork && (winningForkSequence(fenBefore, playedLine) || winningCheckingFork(fenBefore, playedLine));
    if (fork && fork.gain > (playedFork?.gain ?? 0)) {
      return explainForkWin(fork, 'This misses an opportunity to win');
    }
  }
  if (bestUci !== uci && offersDecoy(fenBefore, bestUci) && !offersDecoy(fenBefore, uci)) {
    return 'This misses an opportunity to decoy a piece away from its post.';
  }
  if (queenEscapeLosesCounterplay(fenBefore, uci, bestUci)) {
    return 'This move escapes the attack, but the piece lands on a passive square. This misses a better way to move a queen out of danger.';
  }
  const fork = detectFork(fenBefore, bestUci);
  if (fork) return `This misses a fork on ${formatForkTargets(fork.pieces)}.`;
  const ps = detectPinOrSkewer(fenBefore, bestUci);
  if (ps) return `This misses a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
  const disc = detectedDiscovery(fenBefore, bestUci);
  if (disc?.kind === 'check') return 'This misses a discovered check.';
  const playedDiscovery = disc ? detectedDiscovery(fenBefore, uci) : null;
  const repeatsDiscovery = disc && playedDiscovery?.targetSq === disc.targetSq
    && playedDiscovery.sliderSq === disc.sliderSq;
  if (disc) {
    if (bestPv?.[0] === bestUci) {
      const discovery = { targetSq: disc.targetSq, sliderSq: disc.sliderSq, fenBefore };
      const bestLine = pvNetMaterialChange(fenBefore, bestPv, me, discovery);
      if (bestLine?.settledTargetCapture && bestLine.netDelta > 0) {
        const playedLine = repeatsDiscovery && replyUci && replyPv?.[0] === replyUci
          ? pvNetMaterialChange(fenAfter, replyPv, me, discovery)
          : null;
        // Both moves can uncover the same attack but only one can win the target.
        if (!repeatsDiscovery || (playedLine && (!playedLine.settledTargetCapture || playedLine.netDelta <= 0))) {
          return `This misses an opportunity to win a ${disc.target} through a discovered attack.`;
        }
      }
    }
    if (!repeatsDiscovery) return `This misses a discovered attack on the ${disc.target}.`;
  }
  if (bestUci !== uci && winsMaterialThroughPinnedPawn(fenBefore, bestUci)) {
    return 'This misses an opportunity to win material because the pawn is pinned.';
  }
  const free = detectFreeCapture(fenBefore, bestUci, { includePawns: true, allowTrade: false });
  if (free) return `This misses a free ${free}.`;
  const trapped = detectTrappedPiece(fenBefore, bestUci);
  if (trapped) return `This misses a chance to trap the ${trapped}.`;
  if (detectMateThreat(fenBefore, bestUci)) return 'This misses a checkmate threat.';
  const offer = recommendedPieceOffer(fenBefore, uci, bestUci, bestScore, playedScore);
  if (offer?.capture) return offer.text;
  const won = detectWonMaterialInPv(fenBefore, bestPv, me);
  if (won) {
    // Don't say "misses a chance to win X" if the played move itself already captured a piece of >= that value
    if (fenBefore && uci) {
      try {
        const pm = new Chess(fenBefore).move(toMoveObj(uci));
        const wonVal = { 'a pawn': 1, 'a knight': 3, 'a bishop': 3, 'a rook': 5, 'a queen': 9 }[won] ?? 0;
        if (pm?.captured && wonVal && VAL[pm.captured] >= wonVal) return offer?.text ?? '';
      } catch {}
    }
    return `This misses a chance to win ${won}.`;
  }
  return offer?.text ?? '';
}

/** Tier 4 eval-aware outcome fallback when no concrete tactical or positional motif matched. */
function explainEvaluationTransition(best, played, me) {
  if (!Number.isFinite(best?.cp) || !Number.isFinite(played?.cp) || best.cp - played.cp < 40) return '';
  const mover = me === 'w' ? 'White' : 'Black';
  const opponent = me === 'w' ? 'Black' : 'White';
  const equal = EQUAL_CP;
  const losing = WINNING_CP;
  if (Math.abs(best.cp) <= equal) {
    if (played.cp <= -losing) return `The game was close to equal, but now ${mover} is in a losing position.`;
    if (played.cp < -equal) return `The game was close to equal, but now ${opponent} has the advantage.`;
  }
  if (best.cp < -equal && best.cp > -losing && played.cp <= -losing) {
    return `${mover} was worse off, but now they are in a losing position.`;
  }
  if (best.cp > equal && played.cp < -equal) {
    return `The advantage has moved from ${mover} to ${opponent}.`;
  }
  if (best.cp > equal && Math.abs(played.cp) <= equal) {
    if (best.cp >= losing) return `${mover} lost their winning advantage and now the game is close to equal.`;
    return `The game is still close to equal, but ${mover} lost their advantage.`;
  }
  return '';
}

function outcomeFallback(label, isPunish, bestScore, playedScore, me) {
  const transition = explainEvaluationTransition(bestScore, playedScore, me);
  if (transition) return transition;
  const bestCp = scoreToCp(bestScore);
  const playedCp = scoreToCp(playedScore);
  if (label === 'miss') {
    if (bestCp != null && playedCp != null && bestCp >= 200 && playedCp < 100) {
      return 'This lets a winning advantage slip.';
    }
    return 'This misses a strong continuation.';
  }
  if (label === 'blunder' || label === 'mistake') {
    if (bestCp != null && playedCp != null) {
      if (bestCp >= 150 && playedCp < 80) return 'This gives away the advantage.';
      if (bestCp >= -80 && playedCp <= -200) return 'This gives the opponent a winning edge.';
    }
    return isPunish ? STRONG_REPLY_FALLBACK : 'A more accurate move was available.';
  }
  return 'A slightly more accurate move was available.';
}

function isPawnAt(board, rank, file, color) {
  const piece = board[rank]?.[file];
  return piece?.type === 'p' && piece.color === color;
}

function hasPawnChainLink(board, rank, file, color) {
  return DIAG.some(([df, dr]) => isPawnAt(board, rank + dr, file + df, color));
}

function createsPawnChain(board, move) {
  if (move.piece !== 'p' || move.captured || move.promotion) return false;
  const rank = 8 - Number(move.to[1]);
  const file = move.to.charCodeAt(0) - 97;
  const homeRank = move.color === 'w' ? 6 : 1;
  let before;
  for (const [df, dr] of DIAG) {
    const neighborRank = rank + dr;
    const neighborFile = file + df;
    if (neighborRank === homeRank || !isPawnAt(board, neighborRank, neighborFile, move.color)) continue;
    before ??= new Chess(move.before).board();
    if (!hasPawnChainLink(before, neighborRank, neighborFile, move.color)) return true;
  }
  return false;
}

function pawnChainExplanation(board, move) {
  if (!createsPawnChain(board, move)) return '';
  if (detectSavesPiece(move.before, move.lan, { includePawns: true })) return 'This moves the pawn out of danger.';
  return 'This creates a pawn chain, linked pawns that form a strong structure.';
}

function opensBackRankBishop(board, move) {
  const rank = move.color === 'w' ? 6 : 1;
  const step = move.color === 'w' ? -1 : 1;
  if (move.piece !== 'p' || move.captured || 8 - Number(move.from[1]) !== rank) return false;
  const file = move.from.charCodeAt(0) - 97;
  return [-1, 1].some((df) => {
    const bishop = board[rank - step][file - df];
    return bishop?.type === 'b' && bishop.color === move.color;
  });
}

/** Classify what a pawn push challenges: 'chain' (enemy pawn supported by/supporting another pawn), 'center' (d/e pawn), or 'pawn'. */
function classifyPawnChallenge(board, m) {
  if (m.piece !== 'p') return null;
  const rank = Number(m.to[1]);
  if (rank < 3 || rank > 6) return null;
  const f = m.to.charCodeAt(0) - 97;
  const targetRankIdx = m.color === 'w' ? (8 - (rank + 1)) : (8 - (rank - 1));
  if (targetRankIdx < 0 || targetRankIdx > 7) return null;
  const opp = m.color === 'w' ? 'b' : 'w';
  let foundFile = -1;
  for (const df of [-1, 1]) {
    const tf = f + df;
    if (tf < 0 || tf > 7) continue;
    if (!isPawnAt(board, targetRankIdx, tf, opp)) continue;
    if (hasPawnChainLink(board, targetRankIdx, tf, opp)) return 'chain';
    foundFile = tf;
  }
  if (foundFile < 0) return null;
  return (foundFile === 3 || foundFile === 4) ? 'center' : 'pawn';
}

/** An opening pawn offer can be taken without an immediate material recovery. */
function takesOfferedBookPawn(move, prevCaptured, prevUci) {
  return move.captured === 'p' && !prevCaptured && prevUci?.slice(2, 4) === move.to
    && netCaptureValue(move) === VAL.p;
}

function offersBookPawn(move, chess) {
  if (!'cdef'.includes(move.to[0]) || !'45'.includes(move.to[1])) return false;
  const opponent = chess.turn();
  const targets = chess.findPiece({ type: 'p', color: opponent })
    .filter((square) => 'de'.includes(square[0]) && chess.attackers(square, move.color).includes(move.to));
  return targets.length > 0 && chess.moves({ verbose: true }).some((capture) =>
    capture.to === move.to && capture.captured === 'p' && netCaptureValue(capture) === VAL.p);
}

/** Produce a natural, notation-free description of a book move (avoiding robotic "Book move: X: Y."). */
function explainBookMove(fenBefore, uci, openingName, prevCaptured, prevUci, ply) {
  const suffix = openingName
    ? ` in ${/^the /i.test(openingName) ? openingName : `the ${openingName}`}`
    : '';
  if (!fenBefore || !uci) return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
  try {
    const c = new Chess(fenBefore);
    const m = c.move(toMoveObj(uci));
    if (!m) return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
    const board = c.board();
    const backRank = m.color === 'w' ? '1' : '8';
    let lead = '';

    if (m.flags.includes('k') || m.flags.includes('q')) {
      lead = 'Castles to safety';
    } else if (m.captured) {
      const isRecap = Boolean(prevCaptured && prevUci && m.to === prevUci.slice(2, 4));
      const advancesIntoOpponentHalf = m.color === 'w' ? Number(m.to[1]) >= 5 : Number(m.to[1]) <= 4;
      if (takesOfferedBookPawn(m, prevCaptured, prevUci)) {
        lead = m.piece === 'p' && advancesIntoOpponentHalf && 'bcdefg'.includes(m.to[0])
          ? "Accepts the gambit and takes control of squares in the opponent's half"
          : 'Accepts the gambit';
      } else if (m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1])) lead = 'Captures in the center';
      else if (m.captured === 'p') lead = 'Captures a pawn';
      else if (m.piece === m.captured) lead = `Trades the ${NAMES[m.captured]}`;
      else lead = isRecap ? `Recaptures the ${NAMES[m.captured]}` : `Captures the ${NAMES[m.captured]}`;
    } else if (m.piece === 'b' && ['b2', 'g2', 'b7', 'g7'].includes(m.to) && m.from[1] === backRank) {
      lead = 'Fianchettoes the bishop';
    } else if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank) {
      const target = detectPieceAttack(fenBefore, uci);
      if (target) lead = `Develops the ${NAMES[m.piece]} and attacks the ${target}`;
      else if ('cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])) lead = `Develops the ${NAMES[m.piece]} toward the center`;
      else lead = `Develops the ${NAMES[m.piece]}`;
    } else if (m.piece === 'p') {
      const target = detectPieceAttack(fenBefore, uci);
      const opensBishop = opensBackRankBishop(board, m);
      if (target) lead = `Challenges the ${target}`;
      else if (offersBookPawn(m, c)) lead = 'Offers a pawn to challenge the center';
      else if (createsPawnChain(board, m)) lead = 'Creates a pawn chain';
      else if ('cdef'.includes(m.to[0]) && '45'.includes(m.to[1])) {
        lead = opensBishop ? 'Controls the center and opens a diagonal for the bishop' : 'Fights for the center';
      } else if (supportsCentralPawn(board, m)) lead = 'Supports the center';
      else if (preparesFianchetto(board, m)) lead = 'Prepares to fianchetto the bishop';
      else {
        const ch = classifyPawnChallenge(board, m);
        if (ch === 'chain') lead = 'Challenges the pawn chain';
        else if (ch === 'center') lead = 'Challenges the center';
        else if (ch === 'pawn') lead = 'Challenges the pawn';
        else if (opensBishop) {
          lead = ply === 1 && 'de'.includes(m.to[0])
            ? 'Prepares the bishop for development with a modest claim to the center'
            : 'Prepares the bishop for development';
        }
        else lead = 'Standard theory';
      }
    } else if (m.piece === 'q') {
      if (m.to[1] === backRank) lead = 'Retreats the queen';
      else if (m.from[1] === backRank) lead = 'Brings the queen into play';
      else lead = 'Repositions the queen';
    } else if (m.piece === 'r') {
      lead = 'Activates the rook';
    } else {
      lead = `Repositions the ${NAMES[m.piece]}`;
    }
    return `${lead}${suffix}.`;
  } catch {
    return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
  }
}

function offersEqualExchange(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const board = new Chess(fen);
    const move = board.move(toMoveObj(uci));
    if (move.captured || !board.inCheck() || !['r', 'q'].includes(move.piece)) return false;
    return board.moves({ verbose: true }).some((reply) => {
      if (reply.to !== move.to || reply.piece !== move.piece || !reply.captured) return false;
      const recapture = new Chess(board.fen());
      recapture.move({ from: reply.from, to: reply.to });
      return recapture.moves({ verbose: true }).some((m) => m.to === move.to && m.captured);
    });
  } catch { return false; }
}

function captureRemovesThreat(move) {
  const fen = move.before.split(' ');
  fen[1] = move.color === 'w' ? 'b' : 'w';
  fen[3] = '-';
  const before = new Chess(fen.join(' '));
  if (before.inCheck()) return false;
  return before.moves({ square: move.to, verbose: true }).some((attack) => {
    if (!attack.captured) return false;
    const after = new Chess(attack.after);
    return VAL[attack.captured] > exchangeGain(after, attack.to);
  });
}

/** Concise, factual description for positive moves (Best / Excellent / Good) when something concrete occurred. */
function explainPositiveMove({ ply, uci, fenBefore, fenAfter, playedScore, me, prevLabel, prevUci, prevCaptured, replyUci, replyPv }) {
  if (!fenBefore || !uci) return '';
  try {
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return playedScore.mate === 1 ? 'This forces checkmate in 1.' : `This forces checkmate in ${playedScore.mate}.`;
    }
    const c = new Chess(fenBefore);
    const wasInCheck = c.inCheck();
    const m = c.move(toMoveObj(uci));
    if (!m) return '';
    const board = c.board();
    const safe = !isHangingAfter(c, m.to);
    if (wasInCheck) {
      const response = classifyCheckResponse(fenBefore, uci);
      if (response === 'capture') return 'This captures the checking piece.';
      if (response === 'evade') return 'This evades the check.';
      return 'This blocks the check.';
    }
    if (m.promotion) return explainsPromotion(m.promotion);
    if (m.piece === 'n' && replyPv?.[0] === replyUci && replyUci
      && forcesPassiveBishop(fenBefore, [uci, ...replyPv])) {
      return 'This forces the opponent to move a bishop to a passive square.';
    }
    const overloaded = replyPv?.[0] === replyUci && overloadInLine(fenBefore, [uci, ...(replyPv ?? [])]);
    if (overloaded) return explainOverload(overloaded, 'This will win');
    if (m.captured && replyPv?.length) {
      const trade = winningCaptureSequence(fenBefore, uci, [uci, ...replyPv]);
      if (trade) return `Capturing that ${trade} wins material after the follow-up trades.`;
      if (crossSquarePawnTrade(fenBefore, [uci, ...replyPv]) === 'equal') return 'This is an equal trade.';
    }
    if (replyUci && replyPv?.[0] === replyUci && checkingTradeUncoversPawn(m, replyPv)) {
      return 'This uncovers an attack on a pawn. The continuation wins material.';
    }
    if (m.captured && VAL[m.captured] === VAL[m.piece] && replyUci && replyPv?.[0] === replyUci) {
      const doubled = moveDoublesPawns(m, replyUci);
      if (doubled === 'isolated') return 'This forces the opponent to have isolated doubled pawns.';
      if (doubled === 'castle') return 'This forces the opponent to double castle pawns.';
      if (doubled) return 'This forces the opponent to double pawns.';
    }
    if (prevCaptured && prevUci && m.captured && m.to === prevUci.slice(2, 4)) {
      return 'A clean recapture.';
    }
    if (m.captured) {
      const pinnedWin = pinnedPawnWin(fenBefore, uci);
      if (pinnedWin) return pinnedWin;
    }
    if (m.captured) {
      const cost = exchangeGain(c, m.to);
      const immediateRecapture = replyUci?.slice(2, 4) === m.to ? moveOnBoard(m.after, replyUci) : null;
      if (cost === 0 && !immediateRecapture?.captured) {
        const capture = `This captures a free ${NAMES[m.captured]}.`;
        if (m.captured === 'r' && detectMateThreat(fenBefore, uci)
          && !createsLadderThreat(fenBefore, m.after, me)) {
          return capture + ' This threatens checkmate.';
        }
        return m.captured !== 'p' && createsPassedPawn(new Chess(fenBefore).board(), board, m)
          ? capture + ' This makes a passed pawn.'
          : capture;
      }
      if (immediateRecapture?.captured && m.captured === 'p' && m.piece === 'p'
        && exchangeGain(new Chess(immediateRecapture.after), m.to) === 0) return 'This is an equal trade.';
      if (cost > 0 && VAL[m.captured] > cost && captureRemovesThreat(m)) {
        return `This captures a ${NAMES[m.captured]} and eliminates a threat.`;
      }
    }
    const check = replyPv?.length && winningCheckContinuation(fenBefore, uci, [uci, ...replyPv]);
    if (check) return `This will win material through a ${check.kind}.`;
    const skewer = replyPv?.length && winningDelayedSkewer(fenBefore, [uci, ...replyPv]);
    if (skewer) return explainDelayedSkewer(skewer, 'This will win');
    const laterFork = replyPv?.length && winningForkSequence(fenBefore, [uci, ...replyPv]);
    if (laterFork) return explainForkWin(laterFork, 'This will win');
    const equalTrade = equalCaptureSequence(m, replyPv);
    if (equalTrade) return equalTrade;
    const pawnFork = m.piece === 'n' && pawnCaptureForkThreat(fenBefore, uci, replyUci, replyPv);
    if (pawnFork) return pawnFork;
    const fork = detectFork(fenBefore, uci);
    const guardedTarget = !fork || fork.pieces.includes('pawn') ? defenderDisplacementThreat(fenBefore, uci) : null;
    if (guardedTarget) return `This threatens to win a ${guardedTarget} by eventually kicking a key defender.`;
    if (fork) return `This forks ${formatForkTargets(fork.pieces)}.`;
    const ps = detectPinOrSkewer(fenBefore, uci);
    if (ps) return `This creates a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
    const disc = detectDiscoveredAttack(fenBefore, uci);
    if (disc) return disc.kind === 'check' ? 'This delivers a discovered check.' : `This creates a discovered attack on the ${disc.target}.`;
    const pressure = detectAddedPressure(fenBefore, uci);
    if (pressure?.pinned || pressure?.relativePin) return explainPinnedPressure(pressure, replyPv);
    const trapped = detectTrappedPiece(fenBefore, uci);
    if (trapped) return `This traps the ${trapped}.`;
    const counter = detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me);
    if (counter === 'zwischenzug') return 'This plays an in-between move instead of recapturing.';
    if (counter === 'counterthreat') return 'This creates a counterthreat instead of retreating.';
    if (m.captured && m.captured !== 'p' && VAL[m.captured] === VAL[m.piece] && replyUci?.slice(2, 4) === m.to
      && replyPv?.[0] === replyUci && pvNetMaterialChange(fenBefore, [uci, ...replyPv], me)?.netDelta === 0) {
      return `This trades a ${NAMES[m.piece]} for a ${NAMES[m.captured]}.`;
    }
    if (offersEqualExchange(fenBefore, uci)) return 'This offers to exchange pieces of equal value.';
    if (m.captured === 'r' && (m.piece === 'n' || m.piece === 'b')
      && replyUci?.slice(2, 4) === m.to && replyPv?.[0] === replyUci
      && pvNetMaterialChange(fenBefore, [uci, ...replyPv], me)?.netDelta > 0) {
      return 'This wins the exchange.';
    }
    const tempo = tempoAttack(fenBefore, uci, replyUci);
    if (tempo) return explainTempo(tempo);
    if (coordinatesSliders(fenBefore, uci)) return stackingExplanation(me);
    if (prevLabel && ERRORS.has(prevLabel)) return 'This capitalizes on the mistake.';
    if (m.flags.includes('k') || m.flags.includes('q')) return 'This gets the king to safety.';
    const saved = detectSavesPiece(fenBefore, uci);
    if (saved) return `This moves the ${saved} to safety.`;
    const block = blocksAttackOn(fenBefore, uci);
    if (block) return `This blocks an attack on a ${block.piece}.`;
    const defended = detectDefendsPiece(fenBefore, uci);
    if (defended) return `This defends the attacked ${defended}.`;
    if (detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'This defends the attacked pawn.';
    const prevented = detectPreventedTactic(c, m);
    if (prevented) return prevented;
    const blockade = passedPawnBlockade(m, c);
    if (blockade) return explainPassedPawnBlockade(blockade.kind);
    if (m.piece === 'p' && !m.captured && isPassedPawn(board, m.to.charCodeAt(0) - 97, 8 - Number(m.to[1]), m.color)) {
      return 'This pushes the passed pawn.';
    }
    if (m.piece === 'p') {
      const target = detectPieceAttack(fenBefore, uci);
      if (target) return `This kicks the ${target}.`;
    }
    if (safe && replyPv?.[0] === replyUci && preparesCentralPawnPush(m, replyUci, replyPv?.[1])) {
      return 'This move strengthens the base for a future center push.';
    }
    if (connectsRooks(fenBefore, fenAfter, me)) return 'This connects the rooks.';
    if (preparesCastling(fenBefore, fenAfter, me)) return 'This clears the way to castle.';
    const backRank = m.color === 'w' ? '1' : '8';
    const seventhRank = m.color === 'w' ? '7' : '2';
    if (m.piece === 'r' && m.from[1] !== seventhRank && m.to[1] === seventhRank) {
      return 'This brings the rook to the 7th rank.';
    }
    if (m.piece === 'r' && m.from[0] !== m.to[0] && isOpenOrSemiOpenFile(board, m.to.charCodeAt(0) - 97, m.color)) {
      return isCompletelyOpenFile(board, m.to.charCodeAt(0) - 97)
        ? 'This brings the rook to an open file.'
        : 'This brings the rook to a semi-open file.';
    }
    if (m.captured && VAL[m.captured] === VAL[m.piece]) {
      const hasRecap = c.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (hasRecap) return 'This is an equal trade.';
    }
    if (ply <= 24 && (m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank) {
      return 'cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])
        ? `This develops the ${NAMES[m.piece]} toward the center.`
        : `This develops the ${NAMES[m.piece]}.`;
    }
    if (!m.captured && classifyPawnChallenge(board, m) === 'chain') {
      if (safe) return 'This attacks a pawn chain.';
      if (replyPv?.[0] === replyUci && replyPv?.[1]?.startsWith(m.to)) {
        const response = moveOnBoard(m.after, replyUci);
        const take = response && moveOnBoard(response.after, replyPv[1]);
        if (take?.captured === 'p') return 'This attacks a pawn chain.';
      }
    }
    if (safe) {
      const chain = pawnChainExplanation(board, m);
      if (chain) return chain;
    }
    if (ply <= 20 && m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1]) && safe) {
      return 'This fights for the center.';
    }
    if (ply <= 20 && m.piece === 'p' && supportsCentralPawn(board, m) && safe) {
      return 'This supports the center.';
    }
    const attTarget = detectPieceAttack(fenBefore, uci);
    if (attTarget) return `This attacks the ${attTarget}.`;
    if (pressure) return `This adds an attacker on the ${pressure.piece}.`;
    if (safe && pieceMobilityGain(fenBefore, uci) >= 3) {
      return `This moves the ${NAMES[m.piece]} to a more active square.`;
    }
    return '';
  } catch { return ''; }
}

function explainGreatFallback({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, me, pressure }) {
  if (!fenBefore || !uci) return '';
  if (detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'This defends the attacked pawn.';
  try {
    const chess = new Chess(fenBefore);
    const before = chess.board();
    const move = chess.move(toMoveObj(uci));
    if (!move.captured) {
      const prevented = detectPreventedTactic(chess, move);
      if (prevented) return prevented;
      if (move.piece === 'p' && isPassedPawn(chess.board(), move.to.charCodeAt(0) - 97, 8 - Number(move.to[1]), me)
        && !isHangingAfter(chess, move.to)) return 'This pushes the passed pawn.';
      if (move.piece === 'r' && move.from[0] !== move.to[0] && isCompletelyOpenFile(chess.board(), move.to.charCodeAt(0) - 97)
        && !isHangingAfter(chess, move.to)) return 'This brings the rook to an open file.';
      if (move.piece === 'p' && !isHangingAfter(chess, move.to)) {
        const chain = pawnChainExplanation(chess.board(), move);
        if (chain) return chain;
      }
      return pressure ? `This adds an attacker on the ${pressure.piece}.` : '';
    }
    if (createsPassedPawn(before, chess.board(), move) && !isHangingAfter(chess, move.to)) {
      return 'This creates a passed pawn.';
    }
    const pv = bestUci === uci && bestPv?.[0] === uci ? bestPv
      : replyUci && replyPv?.[0] === replyUci ? [uci, ...replyPv] : null;
    if (!pv || pv.length < 3) return '';
    const material = pvNetMaterialChange(fenBefore, pv, me);
    if (material?.netDelta > 0 && pv[1].slice(2, 4) === move.to) {
      const captured = move.captured;
      return `Capturing that ${NAMES[captured]} wins material after the follow-up trades.`;
    }
    if (material?.netDelta === 0 && pv[1].slice(2, 4) === move.to
      && VAL[move.captured] === VAL[move.piece]) return 'This is an equal trade.';
  } catch {}
  return '';
}

function addMissedOpportunity(primary, { fenBefore, uci, bestUci, bestScore }) {
  if (!bestUci || !uci || uci.slice(2, 4) === bestUci.slice(2, 4)) return primary;
  if (bestScore?.mate > 0) return primary + ' This misses an opportunity to force eventual checkmate.';
  const free = detectFreeCapture(fenBefore, bestUci, { includePawns: true, allowTrade: false });
  if (!free) return primary;
  const playedFree = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
  const pieceType = (name) => Object.keys(NAMES).find((type) => NAMES[type] === name);
  if (playedFree && VAL[pieceType(playedFree)] >= VAL[pieceType(free)]) return primary;
  return primary + ' This misses an opportunity to capture a free ' + free + '.';
}

/** Generate a concise, notation-free coach message aligned with the board arrow. */
export function explainMove({
  ply = 20, label, san, uci, color, tacticalError, exposesSkewer, exposesQueen, discoveredQueenLoss,
  fenBefore, fenAfter, bestUci, bestScore, bestPv, playedScore, secondScore,
  replyUci, replyScore, replyPv,
  prevLabel, prevUci, prevCaptured, openingName,
}) {
  const me = color === 'white' ? 'w' : 'b';

  if (label === 'book') {
    return explainBookMove(fenBefore, uci, openingName, prevCaptured, prevUci, ply);
  }
  if (label === 'forced') return 'Only legal move.';
  if (san?.endsWith('#')) return ladderMateInLine(fenBefore, [uci]) ? 'This delivers a ladder mate.' : 'Checkmate.';
  if (replyScore?.mate > 0 && replyUci
    && (!(bestScore?.mate < 0) || ERRORS.has(label) || label === 'inaccuracy')
    && ladderMateInLine(fenAfter, replyPv?.[0] === replyUci ? replyPv : [replyUci])) {
    return addMissedOpportunity('This allows the opponent to deliver a ladder mate.', { fenBefore, uci, bestUci, bestScore });
  }
  if (bestScore?.mate > 0 && bestUci && bestUci !== uci
    && (!(playedScore?.mate > 0) || playedScore.mate > bestScore.mate)
    && ladderMateInLine(fenBefore, bestPv?.[0] === bestUci ? bestPv : [bestUci])) {
    return 'This misses an opportunity to deliver a ladder mate.';
  }

  if (discoveredQueenLoss) return 'This leads to losing a queen.';
  if (exposesQueen) return 'This gives away a free queen.';

  if ((label === 'mistake' || label === 'miss' || label === 'inaccuracy')
    && bestUci !== uci && bestPv?.[0] === bestUci && replyPv?.[0] === replyUci
    && tradesTwoActivePiecesForRook(fenBefore, [uci, ...(replyPv ?? [])])
    && !tradesTwoActivePiecesForRook(fenBefore, bestPv)) {
    return 'This exchange gives up two active pieces for a single rook.';
  }

  if (san?.startsWith('K') && !(replyScore?.mate > 0) && !(bestScore?.mate > 0)) {
    const queenLoss = queenLossAfterEvasion({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, bestScore, playedScore });
    if (queenLoss?.discoveredCheck) return 'This allows the opponent to win a queen through a discovered check.';
    if (queenLoss) return queenLoss.freeQueen ? 'This gives away a free queen.' : 'This loses a queen.';
  }

  if (label === 'brilliant') {
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return 'Brilliant sacrifice forcing checkmate!';
    }
    const checkResponse = classifyCheckResponse(fenBefore, uci);
    if (checkResponse === 'block') return 'This blocks the check.';
    if (checkResponse === 'capture') return 'This captures the checking piece.';
    const sacrificed = replyPv?.[0] === replyUci && sacrificeReleasesPinnedPiece(fenBefore, uci, replyPv);
    if (sacrificed) return `The ${sacrificed} was sacrificed. A stunning move!`;
    const ignored = detectIgnoredThreat(fenBefore, uci, me);
    if (ignored) return `Brilliant! Ignoring the threat on the ${ignored}!`;
    const pinnedTarget = winsMaterialThroughPinnedPawn(fenBefore, uci);
    if (pinnedTarget && pinnedTarget !== 'p') return 'This wins material, taking advantage of the pinned defender.';
    if (fenBefore && uci) {
      try {
        const m = new Chess(fenBefore).move(toMoveObj(uci));
        if (m?.promotion) return explainsPromotion(m.promotion);
        if (m?.captured && m.captured !== 'p') {
          return `Brilliant sacrifice capturing the ${NAMES[m.captured]}!`;
        }
      } catch {}
    }
    const pieceChar = /^[NBRQ]/.test(san || '') ? san[0].toLowerCase() : null;
    return pieceChar ? `Brilliant ${NAMES[pieceChar]} sacrifice!` : 'Brilliant sacrifice!';
  }

  if (label === 'great') {
    if (perpetualCheck(fenAfter, replyUci, replyScore, replyPv)) return 'This can draw by repetition.';
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return 'Great move forcing checkmate!';
    }
    if (uci?.length === 5 && fenBefore) {
      const promotion = moveOnBoard(fenBefore, uci)?.promotion;
      if (promotion) return explainsPromotion(promotion);
    }
    const overloaded = replyPv?.[0] === replyUci && overloadInLine(fenBefore, [uci, ...(replyPv ?? [])]);
    if (overloaded) return explainOverload(overloaded, 'This will win');
    const trade = replyPv?.length ? winningCaptureSequence(fenBefore, uci, [uci, ...replyPv]) : null;
    if (trade) return `Capturing that ${trade} wins material after the follow-up trades.`;
    if (createsLadderThreat(fenBefore, fenAfter, me)) {
      const free = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
      return free ? `This captures a free ${free}. ${LADDER_THREAT}` : LADDER_THREAT;
    }
    const check = replyPv?.length && winningCheckContinuation(fenBefore, uci, [uci, ...replyPv]);
    if (check) return `This will win material through a ${check.kind}.`;
    const skewer = replyPv?.length && winningDelayedSkewer(fenBefore, [uci, ...replyPv]);
    if (skewer) return explainDelayedSkewer(skewer, 'This will win');
    const laterFork = replyPv?.length && winningForkSequence(fenBefore, [uci, ...replyPv]);
    if (laterFork) return explainForkWin(laterFork, 'This will win');
    if (replyPv?.[0]?.slice(2, 4) === uci?.slice(2, 4) && fenBefore && uci) {
      const first = moveOnBoard(fenBefore, uci);
      const equalTrade = equalCaptureSequence(first, replyPv);
      if (equalTrade) {
        if (tradeDelaysRetreat(first, replyPv)) {
          return 'This delays answering the threat by creating an immediate threat first.';
        }
        if (checkingTradeUncoversPawn(first, replyPv)) {
          return 'This uncovers an attack on a pawn. The continuation wins material.';
        }
        return equalTrade;
      }
    }
    const pawnFork = pawnCaptureForkThreat(fenBefore, uci, replyUci, replyPv);
    if (pawnFork) return pawnFork;
    const fork = detectFork(fenBefore, uci);
    const guardedTarget = !fork || fork.pieces.includes('pawn') ? defenderDisplacementThreat(fenBefore, uci) : null;
    if (guardedTarget) return `This threatens to win a ${guardedTarget} by eventually kicking a key defender.`;
    if (fork) return `Great fork on ${formatForkTargets(fork.pieces)}!`;
    const ps = detectPinOrSkewer(fenBefore, uci, replyUci);
    if (ps) return `Great ${ps.kind} on the ${ps.front} and ${ps.back}!`;
    const disc = detectDiscoveredAttack(fenBefore, uci);
    if (disc) return disc.kind === 'check' ? 'Great discovered check!' : `Great discovered attack on the ${disc.target}!`;
    const pressure = detectAddedPressure(fenBefore, uci);
    if (pressure?.pinned || pressure?.relativePin) return explainPinnedPressure(pressure, replyPv);
    const trapped = detectTrappedPiece(fenBefore, uci);
    if (trapped) return `Great move! Traps the ${trapped}!`;
    const counter = detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me);
    if (counter === 'zwischenzug') return 'Great in-between move!';
    if (counter === 'counterthreat') return 'Great counterthreat!';
    if (san?.startsWith('R') && guardsAgainstImmediateMate(fenBefore, uci)) return 'This prevents checkmate.';
    if (secondScore && 'mate' in secondScore && secondScore.mate < 0) return 'This stops checkmate.';
    const chkResp = classifyCheckResponse(fenBefore, uci);
    if (chkResp === 'capture') return 'Only move! Captures the checking piece.';
    if (chkResp === 'block') return 'Only move! Blocks the check.';
    if (chkResp === 'evade') return 'Only move! Evades the check.';
    if (detectMateThreat(fenBefore, uci)) return 'Great move! Threatens checkmate.';
    const pinnedWin = pinnedPawnWin(fenBefore, uci);
    if (pinnedWin) return pinnedWin;
    const freeGreat = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
    if (freeGreat) {
      const capture = `This captures a free ${freeGreat}.`;
      return freeGreat === 'pawn' && guardsAgainstImmediateMate(fenBefore, uci)
        ? capture + ' This prevents checkmate.' : capture;
    }
    const saved = detectSavesPiece(fenBefore, uci);
    if (saved) return `This saves the ${saved}.`;
    const defended = detectDefendsPiece(fenBefore, uci);
    if (defended) return `This defends the ${defended}.`;
    if (fenBefore && uci) {
      try {
        const m = new Chess(fenBefore).move(toMoveObj(uci));
        if (m?.piece === 'p') {
          const target = detectPieceAttack(fenBefore, uci);
          if (target) return `Great move! Kicks the ${target}.`;
        }
      } catch {}
    }
    if (offersEqualExchange(fenBefore, uci)) return 'This offers to exchange pieces of equal value.';
    const block = blocksAttackOn(fenBefore, uci);
    if (block) return `This blocks an attack on a ${block.piece}.`;
    const followUp = explainGreatFallback({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, me, pressure });
    if (followUp) return followUp;
    if (coordinatesSliders(fenBefore, uci)) return stackingExplanation(me);
    const tempo = tempoAttack(fenBefore, uci, replyUci);
    if (tempo) return explainTempo(tempo);
    const defensiveMove = moveOnBoard(fenBefore, uci);
    const blockade = defensiveMove && passedPawnBlockade(defensiveMove, new Chess(defensiveMove.after));
    if (blockade) return explainPassedPawnBlockade(blockade.kind);
    if (san?.startsWith('N') && !san.includes('x')) {
      if (gainsControlOfPromotionSquare(moveOnBoard(fenBefore, uci))) {
        return 'This gains control of the opposing pawn’s promotion square.';
      }
      if (pieceMobilityGain(fenBefore, uci, { safeOnly: true }) >= 3) {
        return 'This allows the knight to control more squares.';
      }
    }
    if (prevLabel && ERRORS.has(prevLabel)) return 'This punishes the mistake.';
    return 'Only move that holds the position.';
  }

  // Red/Blue arrow: Blunder or tactical Mistake -> explain `replyUci`
  const passiveBishop = (ERRORS.has(label) || label === 'inaccuracy') && bestUci !== uci
    && bestPv?.[1] && bestPv[0] === bestUci && replyUci && bestPv[1] !== replyUci
    && replyPv?.[0] === replyUci && forcesPassiveBishop(fenAfter, replyPv, uci, bestUci);
  let bishopRetreat = 'This permits the opponent to force moving the bishop to a passive square.';
  if (passiveBishop) {
    const doubled = moveDoublesPawns(moveOnBoard(fenBefore, bestUci), bestPv[1]);
    if (doubled === 'isolated') bishopRetreat += ' The better move was to force isolated doubled pawns.';
    if (doubled === 'castle') bishopRetreat += ' The better move was to force doubling of castle pawns.';
  }
  const isPunish = label === 'blunder' || (label === 'mistake' && tacticalError);
  if (isPunish) {
    const explainAlso = (primary) => {
      const combined = addMissedOpportunity(primary, { fenBefore, uci, bestUci, bestScore });
      if (combined !== primary || bestUci === uci || bestPv?.[0] !== bestUci) return combined;
      const fork = pawnForkForcesExchange(fenBefore, bestPv);
      return fork ? combined + ' ' + explainForkWin(fork, 'This misses an opportunity to win') : combined;
    };
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      if (isBackRankMate(fenAfter, replyUci, replyScore, me)) return explainAlso('This allows a back-rank checkmate.');
      return explainAlso(
        replyScore.mate === 1 ? 'This allows checkmate in 1.' : `This allows checkmate in ${replyScore.mate}.`,
      );
    }
    if (replyUci) {
      if (ignoresRelativePin(fenBefore, uci, bestUci, replyUci)) return explainAlso(IGNORED_RELATIVE_PIN);
      const missedOverload = bestUci !== uci && bestPv?.[0] === bestUci && overloadInLine(fenBefore, bestPv);
      if (missedOverload && detectFreeCapture(fenAfter, replyUci, { includePawns: true, allowTrade: false }) === 'pawn'
        && !overloadInLine(fenBefore, [uci, ...(replyPv ?? [])])) {
        return 'This gives away a free pawn. This misses an opportunity to exploit an overloaded defender.';
      }
      const trade = winningCaptureSequence(fenAfter, replyUci, replyPv);
      if (trade && !isEqualOrBetterRecapture(fenBefore, uci, replyUci)) {
        return explainAlso(`This allows the opponent to capture a ${trade} and win material after the follow-up trades.`);
      }
      const check = winningCheckContinuation(fenAfter, replyUci, replyPv);
      if (check) return explainAlso(`This permits the opponent to win material through a ${check.kind}.`);
      if (replyPv?.[0] === replyUci && bestUci && bestUci !== uci && winsThroughDelayedDiscovery(fenAfter, replyPv)) {
        const best = moveOnBoard(fenBefore, bestUci);
        if (best && !winsThroughDelayedDiscovery(best.after, replyPv)
          && !(bestPv?.[0] === bestUci && winsThroughDelayedDiscovery(best.after, bestPv.slice(1)))) {
          return explainAlso('This allows the opponent to win material through an eventual discovered attack.');
        }
      }
      const fork = detectFork(fenAfter, replyUci);
      if (fork) return explainAlso(`This allows a fork on ${formatForkTargets(fork.pieces)}.`);
      const ps = detectPinOrSkewer(fenAfter, replyUci);
      const reply = fenAfter ? moveOnBoard(fenAfter, replyUci) : null;
      if (ps) {
        if (ps.kind === 'skewer' && exposesSkewer) {
          return explainAlso('This allows the opponent to win material through a skewer.');
        }
        const pinned = ps.kind === 'pin' && ps.back === 'king' && reply
          ? winningAbsolutePin(new Chess(reply.after), reply) : null;
        return pinned
          ? explainAlso(`This allows the opponent to win a ${pinned} by pinning a piece to the king.`)
          : `This allows a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
      }
      if (reply?.piece === 'n' && !reply.captured && pawnForkWins(new Chess(reply.after), reply)) {
        return explainAlso('This allows the opponent to win a pawn through a fork.');
      }
      const disc = detectedDiscovery(fenAfter, replyUci);
      if (disc?.kind === 'check') return 'This allows a discovered check.';
      if (disc) {
        const opponent = me === 'w' ? 'b' : 'w';
        const line = replyPv?.[0] === replyUci
          ? pvNetMaterialChange(fenAfter, replyPv, opponent, { targetSq: disc.targetSq, sliderSq: disc.sliderSq, fenBefore })
          : null;
        return line?.settledTargetCapture && line.netDelta > 0
          ? `This allows the opponent to win a ${disc.target} through a discovered attack.`
          : `This allows a discovered attack on the ${disc.target}.`;
      }
      if (!isEqualOrBetterRecapture(fenBefore, uci, replyUci)) {
        const pinnedTarget = winsMaterialThroughPinnedPawn(fenAfter, replyUci);
        if (pinnedTarget) {
          const defender = pinnedTarget === 'p' ? 'pawn' : 'defender';
          return explainAlso(`This allows the opponent to win material because the ${defender} is pinned.`);
        }
        const abandonedProtection = freeCaptureAfterMovingDefender(fenBefore, uci, bestUci, replyUci);
        if (abandonedProtection) return explainAlso(abandonedProtection);
        const free = detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
        if (free) {
          const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
          if (abandoned) return `Moving the ${abandoned} leaves the ${free} undefended.`;
          if (detectIgnoredHangingPiece(fenBefore, uci, replyUci, me)) return `This ignores the threat on the ${free}.`;
          return explainAlso(`This leaves a ${free} hanging.`);
        }
      }
      if (replyWinningPinnedPressure(fenAfter, replyUci, replyPv)) {
        return explainAlso('This permits the opponent to win material by adding pressure to a pinned piece.');
      }
      const trapped = detectTrappedPiece(fenAfter, replyUci);
      if (trapped) return `This allows the ${trapped} to be trapped.`;
      const skewer = replyPv?.[0] === replyUci ? winningDelayedSkewer(fenAfter, replyPv) : null;
      if (skewer) return explainAlso(explainDelayedSkewer(skewer, 'This allows the opponent to win'));
      const laterFork = replyPv?.[0] === replyUci ? winningForkSequence(fenAfter, replyPv) : null;
      if (laterFork?.compensatedQueen) return explainAlso('This leads to losing a queen.');
      if (laterFork) return explainAlso(explainForkWin(laterFork, 'This allows the opponent to win'));
      if (passiveBishop) return explainAlso(bishopRetreat);
      const lost = replyPv?.[0] === replyUci ? detectLostPieceInPv(fenBefore, fenAfter, replyPv, me) : null;
      if (lost === 'the exchange' && san?.startsWith('R') && uci?.slice(2, 4) === replyUci.slice(2, 4)) {
        return explainAlso('This moves the rook to an unsafe square and loses the exchange.');
      }
      if (lost) {
        if (weakensKingShield(fenBefore, uci, me) && !weakensKingShield(fenBefore, bestUci, me)) {
          const alternative = detectAddedPressure(fenBefore, bestUci, { allowCapture: true });
          if (alternative && detectAddedPressure(fenBefore, uci)?.targetSq !== alternative.targetSq) {
            return WEAKENED_KING_SHIELD + ` The best option was to add an attacker against a ${alternative.piece}.`;
          }
        }
        return explainAlso(`This loses ${lost}.`);
      }
      if (detectMateThreat(fenAfter, replyUci)) return 'This allows a checkmate threat.';
      if (threatensFreePawn(fenAfter, replyUci, replyPv)) return explainAlso('This leads to losing a pawn.');
      const replyAct = explainReplyAction(fenBefore, fenAfter, uci, replyUci, me, replyPv);
      if (replyAct === 'This allows a strong check.' && bestUci && bestUci !== uci) {
        const target = detectPieceAttack(fenBefore, bestUci);
        if (target && target !== detectPieceAttack(fenBefore, uci)) {
          return replyAct + ` This misses an opportunity to threaten the ${target}.`;
        }
      }
      if (replyAct && replyAct !== 'This allows a strong check.') return replyAct;
      const fallback = replyAct || outcomeFallback(label, true, bestScore, playedScore, me);
      if (fallback === STRONG_REPLY_FALLBACK && bestUci !== uci) {
        const retreat = detectSavesPiece(fenBefore, bestUci, { allowLosingCaptures: true });
        if (retreat) return `The better move was to move a ${retreat} out of danger.`;
      }
      const offer = recommendedPieceOffer(fenBefore, uci, bestUci, bestScore, playedScore);
      return offer && (!replyAct || offer.capture) ? fallback + ' ' + offer.text : fallback;
    }
    return outcomeFallback(label, false, bestScore, playedScore, me);
  }

  // Green arrow: Miss, non-tactical Mistake, Inaccuracy -> explain `bestUci`
  if (label === 'miss' || label === 'mistake' || label === 'inaccuracy') {
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      if (isBackRankMate(fenAfter, replyUci, replyScore, me)) return 'This allows a back-rank checkmate.';
      return replyScore.mate === 1 ? 'This allows checkmate in 1.' : `This allows checkmate in ${replyScore.mate}.`;
    }

    const replyFork = replyPv?.[0] === replyUci && forkFollowedByCapture(fenAfter, replyPv);
    if (replyFork && bestUci && bestUci !== uci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !forkFollowedByCapture(best.after, replyPv)
        && !(bestPv?.[0] === bestUci && forkFollowedByCapture(best.after, bestPv.slice(1)))) {
        const consequence = explainForkWin(replyFork, 'This allows the opponent to win');
        const explanation = addMissedOpportunity(consequence, { fenBefore, uci, bestUci, bestScore });
        if (explanation !== consequence) return explanation;
      }
    }
    const tempo = allowedTempo(fenBefore, fenAfter, bestUci, bestPv, replyUci, replyPv);
    const withTempo = (explanation) => tempo ? explanation + ' ' + tempo : explanation;
    // If both the played move and best move capture on the exact same square, explain recapturing with the right piece
    if (fenBefore && uci && bestUci && uci.slice(2, 4) === bestUci.slice(2, 4)) {
      try {
        const playedM = new Chess(fenBefore).move(toMoveObj(uci));
        const bestM = new Chess(fenBefore).move(toMoveObj(bestUci));
        if (playedM?.captured && bestM?.captured && playedM.piece !== bestM.piece) {
          return withTempo(`Capturing with the ${NAMES[bestM.piece]} was better.`);
        }
      } catch {}
    }
    const tactic = explainMissedTactic({ fenBefore, fenAfter, uci, bestUci, bestScore, bestPv, playedScore, replyUci, replyPv, me });
    if (tactic) return tactic;
    if (passiveBishop) return bishopRetreat;
    if (replyPv?.[0] === replyUci && bestPv?.[0] === bestUci && bestUci !== uci) {
      const overloaded = overloadAtCapture(fenAfter, replyUci);
      const best = overloaded && moveOnBoard(fenBefore, bestUci);
      if (best && !overloadAtCapture(best.after, replyUci) && !overloadInLine(best.after, bestPv.slice(1))) {
        return explainOverload(overloaded, 'This allows the opponent to win');
      }
    }
    if (ignoresRelativePin(fenBefore, uci, bestUci, replyUci)) return IGNORED_RELATIVE_PIN;
    const abandoned = freeCaptureAfterMovingDefender(fenBefore, uci, bestUci, replyUci, replyPv);
    if (abandoned) return abandoned;
    const ignoredPinned = label !== 'inaccuracy' && uci !== bestUci
      && ignoredPinnedCapture(fenAfter, replyUci, moveOnBoard(fenBefore, bestUci));
    if (ignoredPinned) return `That leaves a ${ignoredPinned} open to being captured.`;
    const pinned = replyPv?.[0] === replyUci && winningAbsolutePinInLine(fenAfter, replyPv);
    if (pinned && bestPv?.[0] === bestUci && bestUci !== uci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !winningAbsolutePinInLine(best.after, bestPv.slice(1))
        && !winningAbsolutePinInLine(best.after, replyPv)) {
        return `This permits the opponent to win a ${pinned} by pinning a piece to the king.`;
      }
    }
    // Distinguish a single winning continuation from a generally favorable position.
    const missedOnlyWin = label !== 'inaccuracy' && bestUci !== uci && bestScore?.cp >= WINNING_CP
      && Math.abs(secondScore?.cp) <= EQUAL_CP && Math.abs(playedScore?.cp) <= EQUAL_CP;
    const kingShield = weakensKingShield(fenBefore, uci, me) && !weakensKingShield(fenBefore, bestUci, me);
    const sameReplySquare = bestPv?.[0] === bestUci && bestPv?.[1]?.slice(2, 4) === replyUci?.slice(2, 4);
    const promotionBlocked = !sameReplySquare && /^[a-h]/.test(san ?? '')
      && allowsOccupationOfPromotionSquare(fenBefore, uci, replyUci);
    const action = explainBetterMoveAction({
      fenBefore, fenAfter, uci, bestUci, replyUci, bestScore, ply, me, prevUci, prevCaptured, missedOnlyWin, bestPv, replyPv,
      kingShield, promotionBlocked,
    });
    // The green arrow can point to a different piece while the danger is on the played square.
    if (uci && bestUci && uci.slice(0, 2) !== bestUci.slice(0, 2)
      && replyUci?.slice(2, 4) === uci.slice(2, 4) && san && !san.includes('x')) {
      const hanging = detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
      if (hanging) {
        const danger = 'This move places the ' + hanging + ' on an unsafe square.';
        return action ? danger + ' ' + action : danger;
      }
    }
    const pressure = replyWinningPinnedPressure(fenAfter, replyUci, replyPv);
    if (pressure && fenBefore && bestUci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !addsPressureToPinnedTarget(best.after, replyUci, pressure.targetSq)) {
        const reason = 'This permits the opponent to win material by adding pressure to a pinned piece.';
        return action ? action + ' ' + reason : reason;
      }
    }
    if (replyPv?.[0] === replyUci && bestPv?.[0] === bestUci) {
      const best = moveOnBoard(fenBefore, bestUci);
      for (const [motif, find] of [['skewer', winningSkewerAfterSetup], ['fork', winningForkSequence]]) {
        const found = motif === 'skewer' && action ? null : find(fenAfter, replyPv);
        if (found && best && found.gain > Math.max(find(best.after, bestPv.slice(1))?.gain ?? 0,
          find(best.after, replyPv)?.gain ?? 0)) {
          return motif === 'fork' ? explainForkWin(found, 'This allows the opponent to win')
            : explainDelayedSkewer(found, 'This allows the opponent to win');
        }
      }
    }
    let kingDanger = kingShield ? WEAKENED_KING_SHIELD : '';
    if (san?.startsWith('O-O') && castlesIntoAttack(fenBefore, uci, bestUci, replyUci)) {
      kingDanger = 'This castles into an attack, giving the opponent strong pressure on the king.';
    }
    if (action) {
      const recommendation = kingDanger ? kingDanger + ' ' + action : action;
      if (promotionBlocked) {
        return withTempo(recommendation + ' This permits the opponent to occupy the promotion square.');
      }
      return withTempo(recommendation);
    }
    if (tempo) return kingDanger ? kingDanger + ' ' + tempo : tempo;
    const transition = explainEvaluationTransition(bestScore, playedScore, me);
    if (transition && replyUci && replyPv?.[0] === replyUci
      && replyUci.slice(2, 4) === uci?.slice(2, 4)
      && equalCaptureSequence(moveOnBoard(fenBefore, uci), replyPv)) return transition;
    const proph = detectProphylaxis(fenBefore, fenAfter, uci, bestUci, replyUci, replyPv);
    if (proph) return proph;
    if (detectDefendsPiece(fenBefore, bestUci, { pawnOnly: true })
      && !detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'The better move was to defend a pawn that was under attack.';
    if (replyUci && detectFreeCapture(fenAfter, replyUci, { includePawns: true }) === 'pawn') {
      const played = fenBefore && uci ? (() => { try { return new Chess(fenBefore).move(toMoveObj(uci)); } catch { return null; } })() : null;
      const isPawnTradeRecap = Boolean(played?.captured && replyUci.slice(2, 4) === played.to);
      if (!isPawnTradeRecap) {
        const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
        return abandoned ? `Moving the ${abandoned} leaves a pawn undefended.` : 'This leaves a pawn undefended.';
      }
    }
    return kingDanger || outcomeFallback(label, false, bestScore, playedScore, me);
  }

  // Positive moves (Best / Excellent / Good): concise factual description when something concrete occurred
  if (label === 'best' || label === 'excellent' || label === 'good') {
    if (perpetualCheck(fenAfter, replyUci, replyScore, replyPv)) return 'This can draw by repetition.';
    const note = explainPositiveMove({ ply, uci, fenBefore, fenAfter, playedScore, me, prevLabel, prevUci, prevCaptured, replyUci, replyPv });
    if (createsLadderThreat(fenBefore, fenAfter, me)) {
      return note ? note + ' ' + LADDER_THREAT : LADDER_THREAT;
    }
    return note;
  }
  return '';
}
