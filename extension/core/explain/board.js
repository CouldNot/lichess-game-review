// Board geometry, safety, exchange, and piece-threat primitives for the coach explainer.
import { Chess } from '../../vendor/chess.js';
import { exchangeGain } from '../exchange.js';
import { positionKey } from '../position.js';

export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const ERRORS = new Set(['mistake', 'miss', 'blunder']);
export const IGNORED_RELATIVE_PIN = 'The pin is ignored here, leaving a bigger target exposed.';
export const WEAKENED_KING_SHIELD = 'Advancing the pawns in front of the king can compromise the king’s safety.';
export const STRONG_REPLY_FALLBACK = 'This allows a strong reply.';
export const LADDER_THREAT = 'This threatens to deliver a ladder mate.';
export const ONLY_GOOD_MOVE_MISSED = 'This was a tough spot. There was only one good move, and it was easy to miss.';
export const EQUAL_CP = 100;
export const WINNING_CP = 225;

export const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
export const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const RAYS = { b: DIAG, r: ORTH, q: [...DIAG, ...ORTH] };

export function toMoveObj(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

export function sqName(file, rankIdx) {
  return String.fromCharCode(97 + file) + String(8 - rankIdx);
}

export function scoreToCp(score) {
  if (!score) return null;
  if ('mate' in score) return score.mate > 0 ? 10000 : -10000;
  return score.cp;
}

// A drawn line must return to the same legal position with checks on the mover's turns.
export function perpetualCheck(fenAfter, replyUci, replyScore, replyPv) {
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
export function isHangingAfter(chessAfter, sq) {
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
export function isUndefendedCapture(probe, move) {
  try {
    const after = new Chess(probe.fen());
    const cap = after.move({ from: move.from, to: move.to, promotion: move.promotion });
    if (!cap) return false;
    return !after.moves({ verbose: true }).some((x) => x.to === cap.to && x.captured);
  } catch { return false; }
}

/** True if `sq` (occupied by `sideColor`) is defended by a friendly pawn. */
export function isDefendedByPawn(board, sq, sideColor) {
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
export function isSquareDefendedBy(board, sq, sideColor) {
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

export function netCaptureValue(move) {
  return move?.captured ? VAL[move.captured] - exchangeGain(new Chess(move.after), move.to) : 0;
}

export function moveOnBoard(fen, uci) {
  try {
    return new Chess(fen).move(toMoveObj(uci));
  } catch { return null; }
}

/** Detect if a move rescues an attacked non-pawn piece to a safe square (not an immediate equal trade). */
export function detectSavesPiece(fenBefore, uci, { includePawns = false, allowLosingCaptures = false } = {}) {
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

/** Detect if a safe move attacks a higher-value or undefended enemy non-pawn piece (excluding equal trade offers). */
export function detectPieceAttack(fen, uci) {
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

