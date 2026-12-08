// PV-verified tactical motif classifier ported from ornicar/lichess-puzzler (tagger/cook.py & util.py),
// hardened for full-game PVs with SEE winning-capture checks, clear-ray verification, and PV material-gain guards.
// License: GPL-3.0-or-later (matching both ornicar/lichess-puzzler and this repository).
import { Chess } from '../../vendor/chess.js';
import { exchangeGain } from '../exchange.js';
import { NAMES } from './board.js';

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const KING_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
const RAY_TYPES = new Set(['q', 'r', 'b']);

function sqCoords(sq) {
  return [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
}

function coordsSq(f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return String.fromCharCode(97 + f) + (r + 1);
}

/** Squares strictly between `a` and `b` on a shared rank, file, or diagonal. */
function betweenSquares(a, b) {
  const [f1, r1] = sqCoords(a);
  const [f2, r2] = sqCoords(b);
  const df = f2 - f1;
  const dr = r2 - r1;
  if (df !== 0 && dr !== 0 && Math.abs(df) !== Math.abs(dr)) return [];
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  const out = [];
  for (let f = f1 + sf, r = r1 + sr; f !== f2 || r !== r2; f += sf, r += sr) {
    out.push(coordsSq(f, r));
  }
  return out;
}

/** Direct squares attacked by the piece currently on `fromSq` on `chess`. */
function attacksFrom(chess, fromSq) {
  const piece = chess.get(fromSq);
  if (!piece) return [];
  const [f0, r0] = sqCoords(fromSq);
  const out = [];
  if (piece.type === 'p') {
    const dr = piece.color === 'w' ? 1 : -1;
    const l = coordsSq(f0 - 1, r0 + dr);
    const r = coordsSq(f0 + 1, r0 + dr);
    if (l) out.push(l);
    if (r) out.push(r);
  } else if (piece.type === 'n') {
    for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
      const s = coordsSq(f0 + df, r0 + dr);
      if (s) out.push(s);
    }
  } else if (piece.type === 'k') {
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        const s = coordsSq(f0 + df, r0 + dr);
        if (s) out.push(s);
      }
    }
  } else {
    const dirs = [];
    if (piece.type === 'r' || piece.type === 'q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
    if (piece.type === 'b' || piece.type === 'q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    for (const [df, dr] of dirs) {
      for (let step = 1; step < 8; step++) {
        const s = coordsSq(f0 + df * step, r0 + dr * step);
        if (!s) break;
        out.push(s);
        if (chess.get(s)) break;
      }
    }
  }
  return out;
}

function isDefended(chess, piece, sq) {
  const opp = piece.color === 'w' ? 'b' : 'w';
  if (chess.attackers(sq, piece.color).length > 0) return true;
  // Ray defense behind an attacking slider (direct port of util.py:is_defended)
  for (const attackerSq of chess.attackers(sq, opp)) {
    const ap = chess.get(attackerSq);
    if (ap && RAY_TYPES.has(ap.type)) {
      const copy = new Chess(chess.fen());
      copy.remove(attackerSq);
      if (copy.attackers(sq, piece.color).length > 0) return true;
    }
  }
  return false;
}

function isHanging(chess, piece, sq) {
  return !isDefended(chess, piece, sq);
}

function canBeTakenByLowerPiece(chess, piece, sq) {
  const opp = piece.color === 'w' ? 'b' : 'w';
  for (const attackerSq of chess.attackers(sq, opp)) {
    const ap = chess.get(attackerSq);
    if (ap && ap.type !== 'k' && VAL[ap.type] < VAL[piece.type]) return true;
  }
  return false;
}

function isInBadSpot(chess, sq) {
  const piece = chess.get(sq);
  if (!piece || piece.type === 'k') return false;
  const opp = piece.color === 'w' ? 'b' : 'w';
  return chess.attackers(sq, opp).length > 0
    && (isHanging(chess, piece, sq) || canBeTakenByLowerPiece(chess, piece, sq));
}

/** True iff `node`'s capture actually wins material by SEE (rejects equal trades like Rxe1+ Rxe1). */
function isWinningCapture(node) {
  if (!node?.move?.captured) return false;
  const gained = VAL[node.move.captured] ?? 0;
  const lostBack = exchangeGain(node.boardAfter, node.move.to);
  return gained - lostBack > 0;
}

function isTrapped(chess, sq) {
  if (chess.inCheck()) return false;
  const piece = chess.get(sq);
  if (!piece || piece.type === 'p' || piece.type === 'k') return false;
  if (!isInBadSpot(chess, sq)) return false;
  for (const m of chess.moves({ verbose: true })) {
    if (m.from === sq) {
      if (m.captured && VAL[m.captured] >= VAL[piece.type]) return false;
      const copy = new Chess(chess.fen());
      copy.move(m);
      if (!isInBadSpot(copy, m.to)) return false;
    } else {
      // If another piece can safely block the attack, defend sq, or capture the attacker so sq is no longer in a bad spot, it's not strictly trapped
      const copy = new Chess(chess.fen());
      copy.move(m);
      if (!isInBadSpot(copy, sq) && !isInBadSpot(copy, m.to)) return false;
    }
  }
  return true;
}

function findKingSq(chess, color) {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === 'k') return cell.square;
    }
  }
  return null;
}

// ---------- Hardened cook.py Motif Detectors (with piece details) ----------

function detectBackRankMate(nodes, pov) {
  const last = nodes[nodes.length - 1];
  if (!last || last.move.color !== pov) return null;
  const board = last.boardAfter;
  if (!board.isCheckmate()) return null;
  const opp = pov === 'w' ? 'b' : 'w';
  const kingSq = findKingSq(board, opp);
  if (!kingSq) return null;
  const [kf, kr] = sqCoords(kingSq);
  const backRank = pov === 'w' ? 7 : 0;
  if (kr !== backRank) return null;
  const shieldRank = pov === 'w' ? 6 : 1;
  for (const df of [-1, 0, 1]) {
    const s = coordsSq(kf + df, shieldRank);
    if (!s) continue;
    const p = board.get(s);
    if (!p || p.color === pov || board.attackers(s, pov).length > 0) return null;
  }
  const checkers = board.attackers(kingSq, pov);
  return checkers.some((c) => sqCoords(c)[1] === backRank) ? { tag: 'backRankMate' } : null;
}

function detectSmotheredMate(nodes, pov) {
  const last = nodes[nodes.length - 1];
  if (!last || last.move.color !== pov || last.move.piece !== 'n') return null;
  const board = last.boardAfter;
  if (!board.isCheckmate()) return null;
  const opp = pov === 'w' ? 'b' : 'w';
  const kingSq = findKingSq(board, opp);
  if (!kingSq) return null;
  const [kf, kr] = sqCoords(kingSq);
  for (let df = -1; df <= 1; df++) {
    for (let dr = -1; dr <= 1; dr++) {
      if (!df && !dr) continue;
      const s = coordsSq(kf + df, kr + dr);
      if (!s) continue;
      const p = board.get(s);
      if (!p || p.color !== opp) return null;
    }
  }
  return { tag: 'smotheredMate' };
}

function detectCapturingDefender(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const capture = prevOp.boardAfter.get(node.move.to);
    const qualifies = node.boardAfter.isCheckmate() || (
      capture
      && isWinningCapture(node)
      && node.move.piece !== 'k'
      && VAL[capture.type] <= VAL[node.move.piece]
      && isHanging(prevOp.boardAfter, capture, node.move.to)
      && prevOp.move.to !== node.move.to
    );
    if (!qualifies) continue;
    if (prevPov.boardAfter.inCheck() || prevPov.move.to === node.move.from) continue;
    const initBoard = prevPov.boardBefore;
    const defenderSq = prevPov.move.to;
    const defender = initBoard.get(defenderSq);
    if (
      defender
      && initBoard.attackers(node.move.to, defender.color).includes(defenderSq)
      && !initBoard.inCheck()
    ) {
      return {
        tag: 'capturingDefender', ply: i - 2, capturePly: i,
        defender: NAMES[defender.type],
        target: capture ? NAMES[capture.type] : null,
      };
    }
  }
  return null;
}

function detectDeflection(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const grandpa = nodes[i - 2];
    const captured = prevOp.boardAfter.get(node.move.to);
    if (!captured && !node.move.promotion) continue;
    if (captured && !isWinningCapture(node)) continue;
    if (captured && KING_VAL[captured.type] > KING_VAL[node.move.piece]) continue;
    const sq = node.move.to;
    const prevCap = grandpa.boardBefore.get(grandpa.move.to);
    if (
      (!prevCap || VAL[prevCap.type] < VAL[grandpa.move.piece])
      && sq !== prevOp.move.to
      && sq !== grandpa.move.to
      && (prevOp.move.to === grandpa.move.to || grandpa.boardAfter.inCheck())
      && (
        attacksFrom(grandpa.boardAfter, prevOp.move.from).includes(sq)
        || (node.move.promotion && node.move.to[0] === prevOp.move.from[0]
          && attacksFrom(grandpa.boardAfter, prevOp.move.from).includes(node.move.from))
      )
      && !attacksFrom(prevOp.boardAfter, prevOp.move.to).includes(sq)
    ) {
      return {
        tag: 'deflection', ply: i - 2, capturePly: i,
        deflected: NAMES[prevOp.move.piece],
        target: captured ? NAMES[captured.type] : null,
      };
    }
  }
  return null;
}

function detectAttraction(nodes, pov) {
  if (nodes.length < 4) return null;
  const node = nodes[1];
  const opReply = nodes[2];
  if (opReply.move.to !== node.move.to) return null;
  if (!['k', 'q', 'r'].includes(opReply.move.piece)) return null;
  const attractedSq = opReply.move.to;
  const follow = nodes[3];
  if (!follow.boardAfter.attackers(attractedSq, pov).includes(follow.move.to)) return null;
  if (opReply.move.piece === 'k') return { tag: 'attraction', piece: 'king', ply: 1, capturePly: 3 };
  const n3 = nodes[5];
  if (n3 && n3.move.to === attractedSq && isWinningCapture(n3)) return { tag: 'attraction', piece: NAMES[opReply.move.piece], ply: 1, capturePly: 5 };
  return null;
}

function detectIntermezzo(nodes, pov) {
  const opp = pov === 'w' ? 'b' : 'w';
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    if (!isWinningCapture(node)) continue;
    const capSq = node.move.to;
    const opNode = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const prevOp = nodes[i - 3];
    if (prevPov.boardAfter.attackers(capSq, opp).includes(opNode.move.from)) continue;
    if (prevPov.move.to === capSq) continue;
    if (prevOp.move.to === capSq && prevOp.move.captured) {
      const wasLegal = prevOp.boardAfter.moves({ verbose: true })
        .some((m) => m.from === node.move.from && m.to === node.move.to);
      if (wasLegal) return { tag: 'intermezzo', ply: i - 2, capturePly: i };
    }
  }
  return null;
}

function detectInterference(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const sq = node.move.to;
    const cap = prevOp.boardAfter.get(sq);
    if (!cap || !isWinningCapture(node) || sq === prevOp.move.to || !isHanging(prevOp.boardAfter, cap, sq)) continue;
    const initBoard = prevPov.boardBefore;
    const defenders = initBoard.attackers(sq, cap.color);
    const defenderSq = defenders[0];
    const defender = defenderSq ? initBoard.get(defenderSq) : null;
    if (defender && RAY_TYPES.has(defender.type) && betweenSquares(sq, defenderSq).includes(prevPov.move.to)) {
      return { tag: 'interference', ply: i - 2, capturePly: i, target: NAMES[cap.type] };
    }
  }
  return null;
}

function detectXRay(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    if (!isWinningCapture(node)) continue;
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    if (prevOp.move.to !== node.move.to || prevOp.move.piece === 'k') continue;
    if (prevPov.move.to !== prevOp.move.to) continue;
    if (betweenSquares(node.move.from, node.move.to).includes(prevOp.move.from)) {
      return { tag: 'xRay', ply: i - 2, capturePly: i, target: NAMES[node.move.captured] };
    }
  }
  return null;
}

function detectTrappedPiece(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    let sq = node.move.to;
    const cap = prev.boardAfter.get(sq);
    if (!cap || cap.type === 'p' || !isWinningCapture(node)) continue;
    if (prev.move.to === sq) sq = prev.move.from;
    if (isTrapped(prev.boardBefore, sq)) return { tag: 'trappedPiece', ply: i - 2, capturePly: i, piece: NAMES[cap.type] };
  }
  return null;
}

/** Inspect legal coach replay nodes directly and retain the witnessed motif and payoff plies. */
export function inspectCoachMotifs(line, color, start) {
  const first = line[start];
  if (!first) return [];
  const offset = start - 1;
  const window = line.slice(start, start + 5);
  const adapt = (n) => ({ move: n.move, boardBefore: n.before, boardAfter: n.after });
  const trigger = start ? adapt(line[offset]) : {
    move: { piece: null }, boardBefore: first.before, boardAfter: first.before,
  };
  const nodes = [trigger, ...window.map(adapt)];
  const motifs = [
    detectBackRankMate(window.map(adapt), color), detectSmotheredMate(window.map(adapt), color),
    detectCapturingDefender(nodes), detectDeflection(nodes), detectAttraction(nodes, color),
    detectIntermezzo(nodes, color), detectInterference(nodes), detectXRay(nodes), detectTrappedPiece(nodes),
  ];
  return motifs.filter(Boolean).map((m) => m.ply == null ? m
    : { ...m, ply: m.ply + offset, capturePly: m.capturePly + offset });
}
