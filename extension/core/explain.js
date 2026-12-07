// Deterministic tactical motif detector & concise coach explanations (no LLM, <1 ms/game).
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

/** Detect if playing `uci` on `fen` creates a fork (>= 2 non-pawn enemy pieces / king attacked by moved piece). */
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
    const hits = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k')
      .map((x) => x.captured);
    if (chess.inCheck()) hits.push('k');
    if (hits.length < 2) return null;
    hits.sort((a, b) => VAL[b] - VAL[a]);
    return { pieces: [NAMES[hits[0]], NAMES[hits[1]]] };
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
      // Skewer: higher-value piece in front of a valuable non-pawn piece behind it
      if (VAL[first.type] > VAL[second.type] && VAL[second.type] >= 3) {
        return { kind: 'skewer', front: NAMES[first.type], back: NAMES[second.type] };
      }
      // Pin: lower-value non-king piece pinned to King, Queen, or Rook
      if (VAL[first.type] < VAL[second.type] && first.type !== 'k' && VAL[second.type] >= 5) {
        return { kind: 'pin', front: NAMES[first.type], back: NAMES[second.type] };
      }
    }
    return null;
  } catch { return null; }
}

/** Detect if `uci` on `fen` captures a free/undefended non-pawn piece (no legal recapture on destination square). */
export function detectFreeCapture(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !m.captured || m.captured === 'p') return null;
    const recaptures = chess.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured);
    if (recaptures.length === 0) return NAMES[m.captured];
    // Or capturing a higher-value piece with a lower-value piece (e.g. pawn takes knight)
    if (VAL[m.captured] > VAL[m.piece]) return NAMES[m.captured];
    return null;
  } catch { return null; }
}

/** Find the net material lost by `moverColor` along the 6-ply reply PV. */
function detectLostPieceInPv(fenBefore, fenAfter, pv, moverColor) {
  if (!fenBefore || !fenAfter || !pv?.length) return null;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const countPieces = (fen, color) => {
    const c = { q: 0, r: 0, b: 0, n: 0, p: 0 };
    for (const ch of fen.split(' ')[0]) {
      const low = ch.toLowerCase();
      if (!(low in c)) continue;
      const isW = ch === ch.toUpperCase();
      if ((color === 'w') === isW) c[low]++;
    }
    return c;
  };
  const matScore = (c) => c.q * 9 + c.r * 5 + c.b * 3 + c.n * 3 + c.p;
  try {
    const chess = new Chess(fenAfter);
    let lastQuietFen = fenAfter;
    const moves = pv.slice(0, MATERIAL.plies);
    for (let k = 0; k < moves.length; k++) {
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      const next = moves[k + 1];
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      // Don't treat a PV-ending capture as quiet if the side to move can recapture on that square.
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

    const netLost = (t) => (beforeMe[t] - afterMe[t]) - (beforeOpp[t] - afterOpp[t]);
    // Rook lost for a minor piece (the exchange)
    if (netLost('r') > 0 && (netLost('b') + netLost('n')) < 0 && netLoss <= 2) {
      return 'the exchange';
    }
    const minNetFor = { q: 7, r: 4, b: 2, n: 2, p: 1 };
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      if (netLost(t) > 0 && netLoss >= minNetFor[t]) return `a ${NAMES[t]}`;
    }
    return 'material';
  } catch { return null; }
}

/** Generate a concise, insightful one-line coach message for key moments and errors. */
export function explainMove({
  label, san, uci, color, keyMoment, tacticalError,
  fenBefore, fenAfter, bestUci, bestSan, bestScore,
  replyUci, replySan, replyScore, replyPv,
  prevLabel, openingName,
}) {
  const me = color === 'white' ? 'w' : 'b';
  const bestHint = bestSan && bestSan !== san ? `${bestSan} was best.` : '';

  if (label === 'book') {
    if (!keyMoment) return '';
    return openingName ? `Book move: ${openingName}.` : 'Book move.';
  }
  if (label === 'forced') return 'Only legal move.';

  if (label === 'brilliant') {
    const pieceChar = /^[NBRQ]/.test(san) ? san[0].toLowerCase() : null;
    return pieceChar ? `Brilliant ${NAMES[pieceChar]} sacrifice!` : 'Brilliant sacrifice!';
  }

  if (label === 'great') {
    const fork = detectFork(fenBefore, uci);
    if (fork) return `Great fork on the ${fork.pieces[0]} and ${fork.pieces[1]}!`;
    const ps = detectPinOrSkewer(fenBefore, uci);
    if (ps) return `Great ${ps.kind} on the ${ps.front} and ${ps.back}!`;
    if (prevLabel && ERRORS.has(prevLabel)) return "Punishes the opponent's error.";
    return 'Only move that holds the position.';
  }

  if (label === 'blunder' || (label === 'mistake' && tacticalError)) {
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      return replyScore.mate === 1 ? 'Allows checkmate in 1.' : `Allows checkmate in ${replyScore.mate}.`;
    }
    if (replyUci && replySan) {
      const fork = detectFork(fenAfter, replyUci);
      if (fork) return `Allows ${replySan}, forking the ${fork.pieces[0]} and ${fork.pieces[1]}.`;
      const ps = detectPinOrSkewer(fenAfter, replyUci);
      if (ps) return `Allows a ${ps.kind} with ${replySan} (${ps.front} and ${ps.back}).`;
      const free = detectFreeCapture(fenAfter, replyUci);
      if (free) return `Leaves the ${free} hanging to ${replySan}.`;
      const lost = detectLostPieceInPv(fenBefore, fenAfter, replyPv, me);
      if (lost) return `Loses ${lost} after ${replySan}.`;
      return `Allows ${replySan}.`;
    }
    return bestHint;
  }

  if (label === 'miss') {
    if (bestScore && 'mate' in bestScore && bestScore.mate > 0 && bestSan) {
      return `Missed forced checkmate (${bestSan}).`;
    }
    if (bestUci && bestSan) {
      const fork = detectFork(fenBefore, bestUci);
      if (fork) return `Missed a fork with ${bestSan} (${fork.pieces[0]} and ${fork.pieces[1]}).`;
      const ps = detectPinOrSkewer(fenBefore, bestUci);
      if (ps) return `Missed a ${ps.kind} with ${bestSan}.`;
      const free = detectFreeCapture(fenBefore, bestUci);
      if (free) return `Missed a free ${free} (${bestSan}).`;
    }
    return bestHint || 'Missed an opportunity.';
  }

  if (label === 'mistake' || label === 'inaccuracy') {
    return bestHint;
  }

  // Plain best / excellent / good: keep clean unless it's a key turning point
  if (keyMoment && (label === 'best' || label === 'excellent') && prevLabel && ERRORS.has(prevLabel)) {
    return "Capitalizes on the opponent's error.";
  }
  return '';
}

/** Personalize a neutral coach explanation with You / They (or White / Black when spectating). */
export function personalizeExplanation(note, plyColor, viewerColor, spectating = false) {
  if (!note) return '';
  if (spectating || !viewerColor) {
    const side = plyColor === 'white' ? 'White' : 'Black';
    const opp = plyColor === 'white' ? 'Black' : 'White';
    return note
      .replace(/^Loses /, `${side} loses `)
      .replace(/^Leaves the /, `${side} leaves a `)
      .replace(/^Allows /, `${side} allows `)
      .replace(/^Missed /, `${side} missed `)
      .replace(/^Punishes the opponent's error\.$/, `${side} punishes ${opp}'s error.`)
      .replace(/^Capitalizes on the opponent's error\.$/, `${side} capitalizes on ${opp}'s error.`);
  }
  const isMe = plyColor === viewerColor;
  const subj = isMe ? 'You' : 'They';
  const poss = isMe ? 'your' : 'their';
  const oppPoss = isMe ? 'their' : 'your';
  return note
    .replace(/^Loses /, `${subj} lose `)
    .replace(/^Leaves the /, `${subj} leave ${poss} `)
    .replace(/^Allows ([^,]+), forking the /, `${subj} allow $1, forking ${poss} `)
    .replace(/^Allows a (pin|skewer) with ([^(]+)\(/, `${subj} allow a $1 with $2(${poss} `)
    .replace(/^Allows /, `${subj} allow `)
    .replace(/^Missed /, `${subj} missed `)
    .replace(/^Punishes the opponent's error\.$/, `${subj} punish ${oppPoss} error.`)
    .replace(/^Capitalizes on the opponent's error\.$/, `${subj} capitalize on ${oppPoss} error.`)
    .replace(/^Great (fork|pin|skewer) on the /, `Great $1 on ${oppPoss} `);
}
