// Deterministic tactical motif detector & concise notation-free coach explanations (no LLM, <1 ms/game).
import { Chess } from '../vendor/chess.js';
import { MATERIAL } from './config.js';

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const ERRORS = new Set(['mistake', 'miss', 'blunder']);

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const RAYS = { b: DIAG, r: ORTH, q: [...DIAG, ...ORTH] };

function toMoveObj(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

function isUndefendedCapture(probe, move) {
  try {
    const after = new Chess(probe.fen());
    const cap = after.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (!cap) return false;
    return !after.moves({ verbose: true }).some((x) => x.to === cap.to && x.captured);
  } catch { return false; }
}

/**
 * Detect if playing `uci` on `fen` creates a fork:
 * - >= 2 non-pawn enemy pieces / king attacked by the moved piece, OR
 * - >= 1 non-pawn enemy piece / king + an undefended enemy pawn.
 */
export function detectFork(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const capMoves = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'k');
    const nonPawns = capMoves.filter((x) => x.captured !== 'p').map((x) => x.captured);
    if (chess.inCheck()) nonPawns.push('k');
    if (nonPawns.length >= 2) {
      nonPawns.sort((a, b) => VAL[b] - VAL[a]);
      return { pieces: [NAMES[nonPawns[0]], NAMES[nonPawns[1]]] };
    }
    if (nonPawns.length === 1 && nonPawns[0] !== 'k') {
      const undefPawn = capMoves.find((x) => x.captured === 'p' && isUndefendedCapture(probe, x));
      if (undefPawn) return { pieces: [NAMES[nonPawns[0]], 'pawn'] };
    }
    return null;
  } catch { return null; }
}

/** Detect if playing slider move `uci` on `fen` creates a pin or skewer along a ray from the destination square. */
export function detectPinOrSkewer(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    const dirs = RAYS[m.piece];
    if (!dirs) return null;
    const board = chess.board();
    const f0 = m.to.charCodeAt(0) - 97;
    const r0 = 8 - Number(m.to[1]); // board[0] is rank 8
    for (const [df, dr] of dirs) {
      let first = null, second = null;
      for (let step = 1; step < 8; step++) {
        const f = f0 + df * step, r = r0 + dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (!first) first = sq;
        else { second = sq; break; }
      }
      if (!first || !second || first.color === m.color || second.color === m.color) continue;
      if (VAL[first.type] > VAL[second.type] && VAL[second.type] >= 3) {
        return { kind: 'skewer', front: NAMES[first.type], back: NAMES[second.type] };
      }
      if (VAL[first.type] < VAL[second.type] && first.type !== 'k' && VAL[second.type] >= 5) {
        return { kind: 'pin', front: NAMES[first.type], back: NAMES[second.type] };
      }
    }
    return null;
  } catch { return null; }
}

/** Detect if moving a piece uncovers an attack (or check) from a friendly slider behind `m.from`. */
export function detectDiscoveredAttack(fen, uci) {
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
      for (let step = 1; step < 8; step++) {
        const f = f0 - df * step, r = r0 - dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color === m.color && (sq.type === 'q' || (isDiag ? sq.type === 'b' : sq.type === 'r'))) {
          slider = sq;
        }
        break;
      }
      if (!slider) continue;
      for (let step = 1; step < 8; step++) {
        const f = f0 + df * step, r = r0 + dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color !== m.color && (sq.type === 'k' || VAL[sq.type] >= 3)) {
          return sq.type === 'k' ? { kind: 'check' } : { kind: 'attack', target: NAMES[sq.type] };
        }
        break;
      }
    }
    return null;
  } catch { return null; }
}

/** Detect if `uci` on `fen` captures a free/undefended piece (or higher-value piece with lower-value). */
export function detectFreeCapture(fen, uci, { includePawns = false } = {}) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !m.captured) return null;
    if (!includePawns && m.captured === 'p') return null;
    const recaptures = chess.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured);
    if (recaptures.length === 0) return NAMES[m.captured];
    if (VAL[m.captured] > VAL[m.piece]) return NAMES[m.captured];
    return null;
  } catch { return null; }
}

/** Detect a 2-move forcing fork/pin/skewer in PV: ply 0 is capture/check, ply 2 is fork/pin/skewer. */
function detectTwoMoveMotif(fen, pv) {
  if (!fen || !pv || pv.length < 3) return null;
  try {
    const c = new Chess(fen);
    const m0 = c.move(toMoveObj(pv[0]));
    if (!m0 || (!m0.captured && !c.inCheck())) return null;
    const m1 = c.move(toMoveObj(pv[1]));
    if (!m1) return null;
    const fen2 = c.fen();
    // If pv[3] immediately recaptures pv[2] on its destination square, pv[2] is a trade, not a fork/pin.
    if (pv[3] && pv[3].slice(2, 4) === pv[2].slice(2, 4)) return null;
    const fork = detectFork(fen2, pv[2]);
    if (fork) return { kind: 'fork', pieces: fork.pieces };
    const ps = detectPinOrSkewer(fen2, pv[2]);
    if (ps) return ps;
    return null;
  } catch { return null; }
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

function describeMaterialSwing(beforeMe, afterMe, beforeOpp, afterOpp, netSwing) {
  // netSwing > 0 means `me` lost net material
  const netLost = (t) => (beforeMe[t] - afterMe[t]) - (beforeOpp[t] - afterOpp[t]);
  if (netLost('r') > 0 && (netLost('b') + netLost('n')) < 0 && netSwing <= 2) {
    return 'the exchange';
  }
  const minNetFor = { q: 7, r: 4, b: 2, n: 2, p: 1 };
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    if (netLost(t) > 0 && netSwing >= minNetFor[t]) return `a ${NAMES[t]}`;
  }
  return 'material';
}

/** Find net material lost by `moverColor` along a forcing reply PV (gated on ply-0 capture/check). */
function detectLostPieceInPv(fenBefore, fenAfter, pv, moverColor) {
  if (!fenBefore || !fenAfter || !pv?.length) return null;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  try {
    const chess = new Chess(fenAfter);
    let lastQuietFen = fenAfter;
    const moves = pv.slice(0, MATERIAL.plies);
    for (let k = 0; k < moves.length; k++) {
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      if (k === 0 && !m.captured && !chess.inCheck()) return null;
      const next = moves[k + 1];
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      const pendingRecapture = !next && Boolean(m.captured) &&
        chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (!nextIsCapture && !pendingRecapture) lastQuietFen = chess.fen();
    }
    const beforeMe = countPieces(fenBefore, moverColor);
    const afterMe = countPieces(lastQuietFen, moverColor);
    const beforeOpp = countPieces(fenBefore, oppColor);
    const afterOpp = countPieces(lastQuietFen, oppColor);
    const netLoss = (matScore(beforeMe) - matScore(beforeOpp)) - (matScore(afterMe) - matScore(afterOpp));
    if (netLoss < 1) return null;
    return describeMaterialSwing(beforeMe, afterMe, beforeOpp, afterOpp, netLoss);
  } catch { return null; }
}

/** Find net material won by `moverColor` along a forcing best PV (gated on ply-0 capture/check). */
function detectWonMaterialInPv(fenBefore, pv, moverColor) {
  if (!fenBefore || !pv?.length) return null;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  try {
    const chess = new Chess(fenBefore);
    let lastQuietFen = fenBefore;
    const moves = pv.slice(0, MATERIAL.plies);
    for (let k = 0; k < moves.length; k++) {
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      if (k === 0 && !m.captured && !chess.inCheck()) return null;
      const next = moves[k + 1];
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      const pendingRecapture = !next && Boolean(m.captured) &&
        chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (!nextIsCapture && !pendingRecapture) lastQuietFen = chess.fen();
    }
    const beforeMe = countPieces(fenBefore, moverColor);
    const afterMe = countPieces(lastQuietFen, moverColor);
    const beforeOpp = countPieces(fenBefore, oppColor);
    const afterOpp = countPieces(lastQuietFen, oppColor);
    const netGain = (matScore(afterMe) - matScore(afterOpp)) - (matScore(beforeMe) - matScore(beforeOpp));
    if (netGain < 1) return null;
    return describeMaterialSwing(beforeOpp, afterOpp, beforeMe, afterMe, netGain);
  } catch { return null; }
}

/** Detect if a non-capturing move saves a non-pawn piece that was under attack on `m.from`. */
function detectSavesPiece(fenBefore, fenAfter, uci) {
  if (!fenBefore || !fenAfter || !uci) return null;
  try {
    const before = new Chess(fenBefore);
    const piece = before.get(uci.slice(0, 2));
    if (!piece || piece.type === 'p' || piece.type === 'k') return null;
    const f = fenBefore.split(' ');
    f[1] = piece.color === 'w' ? 'b' : 'w';
    f[3] = '-';
    const oppProbe = new Chess(f.join(' '));
    const wasAttacked = oppProbe.moves({ verbose: true }).some((x) => x.to === uci.slice(0, 2) && x.captured);
    if (!wasAttacked) return null;
    const after = new Chess(fenAfter);
    const stillAttacked = after.moves({ verbose: true }).some((x) => x.to === uci.slice(2, 4) && x.captured);
    return stillAttacked ? null : NAMES[piece.type];
  } catch { return null; }
}

function explainMissedBest(fenBefore, bestUci, bestScore, bestPv, me) {
  if (bestScore && 'mate' in bestScore && bestScore.mate > 0) {
    return 'This misses forced checkmate.';
  }
  if (!bestUci) return '';
  const fork = detectFork(fenBefore, bestUci);
  if (fork) return `This misses a fork on the ${fork.pieces[0]} and ${fork.pieces[1]}.`;
  const ps = detectPinOrSkewer(fenBefore, bestUci);
  if (ps) return `This misses a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
  const disc = detectDiscoveredAttack(fenBefore, bestUci);
  if (disc) return disc.kind === 'check' ? 'This misses a discovered check.' : `This misses a discovered attack on the ${disc.target}.`;
  const free = detectFreeCapture(fenBefore, bestUci, { includePawns: true });
  if (free) return `This misses a free ${free}.`;
  const two = detectTwoMoveMotif(fenBefore, bestPv);
  if (two) {
    if (two.kind === 'fork') return `This misses a fork on the ${two.pieces[0]} and ${two.pieces[1]}.`;
    return `This misses a ${two.kind} on the ${two.front} and ${two.back}.`;
  }
  const won = detectWonMaterialInPv(fenBefore, bestPv, me);
  if (won) return `This misses a chance to win ${won}.`;
  return '';
}

/** Generate a concise, notation-free coach message for key moments and errors. */
export function explainMove({
  label, san, uci, color, keyMoment, tacticalError,
  fenBefore, fenAfter, bestUci, bestScore, bestPv, secondScore,
  replyUci, replyScore, replyPv,
  prevLabel, openingName,
}) {
  const me = color === 'white' ? 'w' : 'b';

  if (label === 'book') {
    if (!keyMoment) return '';
    return openingName ? `Book move: ${openingName}.` : 'Book move.';
  }
  if (label === 'forced') return 'Only legal move.';

  if (label === 'brilliant') {
    const pieceChar = /^[NBRQ]/.test(san || '') ? san[0].toLowerCase() : null;
    return pieceChar ? `Brilliant ${NAMES[pieceChar]} sacrifice!` : 'Brilliant sacrifice!';
  }

  if (label === 'great') {
    const fork = detectFork(fenBefore, uci);
    if (fork) return `Great fork on the ${fork.pieces[0]} and ${fork.pieces[1]}!`;
    const ps = detectPinOrSkewer(fenBefore, uci);
    if (ps) return `Great ${ps.kind} on the ${ps.front} and ${ps.back}!`;
    const disc = detectDiscoveredAttack(fenBefore, uci);
    if (disc) return disc.kind === 'check' ? 'Great discovered check!' : `Great discovered attack on the ${disc.target}!`;
    if (secondScore && 'mate' in secondScore && secondScore.mate < 0) return 'This stops checkmate.';
    if (prevLabel && ERRORS.has(prevLabel)) return 'This punishes the mistake.';
    const saved = detectSavesPiece(fenBefore, fenAfter, uci);
    if (saved) return `This saves the ${saved}.`;
    return 'Only move that holds the position.';
  }

  if (label === 'blunder' || (label === 'mistake' && tacticalError)) {
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      return replyScore.mate === 1 ? 'This allows checkmate in 1.' : `This allows checkmate in ${replyScore.mate}.`;
    }
    if (replyUci) {
      const fork = detectFork(fenAfter, replyUci);
      if (fork) return `This allows a fork on the ${fork.pieces[0]} and ${fork.pieces[1]}.`;
      const ps = detectPinOrSkewer(fenAfter, replyUci);
      if (ps) return `This allows a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
      const disc = detectDiscoveredAttack(fenAfter, replyUci);
      if (disc) return disc.kind === 'check' ? 'This allows a discovered check.' : `This allows a discovered attack on the ${disc.target}.`;
      const free = detectFreeCapture(fenAfter, replyUci);
      if (free) return `This leaves a ${free} hanging.`;
      const two = detectTwoMoveMotif(fenAfter, replyPv);
      if (two) {
        if (two.kind === 'fork') return `This allows a fork on the ${two.pieces[0]} and ${two.pieces[1]}.`;
        return `This allows a ${two.kind} on the ${two.front} and ${two.back}.`;
      }
      const lost = detectLostPieceInPv(fenBefore, fenAfter, replyPv, me);
      if (lost) return `This gives away ${lost}.`;
      return 'This allows a strong reply.';
    }
    return 'A better move was available.';
  }

  if (label === 'miss') {
    const missed = explainMissedBest(fenBefore, bestUci, bestScore, bestPv, me);
    return missed || 'This misses a strong continuation.';
  }

  if (label === 'mistake' || label === 'inaccuracy') {
    const missed = explainMissedBest(fenBefore, bestUci, bestScore, bestPv, me);
    if (missed) return missed;
    return 'A better move was available.';
  }

  // Plain best / excellent / good: keep clean unless it's a key turning point
  if (keyMoment && (label === 'best' || label === 'excellent') && prevLabel && ERRORS.has(prevLabel)) {
    return 'This capitalizes on the mistake.';
  }
  return '';
}
