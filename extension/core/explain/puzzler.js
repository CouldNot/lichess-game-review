// PV-verified tactical motif classifier ported from ornicar/lichess-puzzler (tagger/cook.py & util.py).
// License: GPL-3.0-or-later (matching both ornicar/lichess-puzzler and this repository).
// Controlled by USE_PUZZLER_MOTIFS in extension/core/config.js so it can be toggled off cleanly.
import { Chess } from '../../vendor/chess.js';
import { toMoveObj } from './board.js';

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

function attackedOpponentSquares(chess, fromSq, pov) {
  const out = [];
  for (const sq of attacksFrom(chess, fromSq)) {
    const p = chess.get(sq);
    if (p && p.color !== pov) out.push({ piece: p, sq });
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

function isTrapped(chess, sq) {
  if (chess.inCheck()) return false;
  const piece = chess.get(sq);
  if (!piece || piece.type === 'p' || piece.type === 'k') return false;
  if (!isInBadSpot(chess, sq)) return false;
  const escapes = chess.moves({ square: sq, verbose: true });
  for (const esc of escapes) {
    if (esc.captured && VAL[esc.captured] >= VAL[piece.type]) return false;
    const copy = new Chess(chess.fen());
    copy.move(esc);
    if (!isInBadSpot(copy, esc.to)) return false;
  }
  return true;
}

function isCastling(move) {
  if (move.piece !== 'k') return false;
  const [f1] = sqCoords(move.from);
  const [f2] = sqCoords(move.to);
  return Math.abs(f2 - f1) > 1;
}

function findKingSq(chess, color) {
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === 'k') return cell.square;
    }
  }
  return null;
}

/**
 * Build a mainline array matching cook.py's `Puzzle.mainline`:
 * - nodes[0] is the trigger move (e.g. opponent's mistake/blunder)
 * - nodes[1], nodes[3], nodes[5], ... are the punishing side (`pov`)'s PV moves
 * - nodes[2], nodes[4], ... are the defending side's PV responses
 */
function buildMainline(fenStart, ucis, maxPlies = 6) {
  const chess = new Chess(fenStart);
  const nodes = [];
  for (const uci of ucis.slice(0, maxPlies)) {
    if (!uci || uci.length < 4) break;
    const beforeFen = chess.fen();
    let move;
    try {
      move = chess.move(toMoveObj(uci));
    } catch {
      break;
    }
    if (!move) break;
    nodes.push({
      beforeFen,
      afterFen: chess.fen(),
      move,
      before: () => new Chess(beforeFen),
      after: () => new Chess(chess.fen()),
    });
  }
  // Memoize Chess instances per node so repeated checks are fast
  return nodes.map((n) => {
    let b = null;
    let a = null;
    return {
      ...n,
      get boardBefore() { return b || (b = new Chess(n.beforeFen)); },
      get boardAfter() { return a || (a = new Chess(n.afterFen)); },
    };
  });
}

// ---------- Ported cook.py Motif Detectors ----------

function detectDiscoveredCheck(nodes) {
  for (let i = 1; i < nodes.length; i += 2) {
    const node = nodes[i];
    if (isCastling(node.move)) continue;
    const board = node.boardAfter;
    if (!board.inCheck()) continue;
    const opp = node.move.color === 'w' ? 'b' : 'w';
    const kingSq = findKingSq(board, opp);
    if (!kingSq) continue;
    const checkers = board.attackers(kingSq, node.move.color);
    if (checkers.length > 0 && !checkers.includes(node.move.to)) return true;
  }
  return false;
}

function detectDiscoveredAttack(nodes) {
  if (detectDiscoveredCheck(nodes)) return true;
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    if (!node.move.captured) continue;
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    if (prevOp.move.to === node.move.to) return false;
    const between = betweenSquares(node.move.from, node.move.to);
    if (
      between.includes(prevPov.move.from)
      && node.move.to !== prevPov.move.to
      && node.move.from !== prevPov.move.to
      && !isCastling(prevPov.move)
    ) {
      return true;
    }
  }
  return false;
}

function detectSkewer(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    if (!node.move.captured || !RAY_TYPES.has(node.move.piece) || node.boardAfter.isCheckmate()) continue;
    const between = betweenSquares(node.move.from, node.move.to);
    if (prev.move.to === node.move.to || !between.includes(prev.move.from)) continue;
    if (
      KING_VAL[prev.move.piece] > KING_VAL[node.move.captured]
      && isInBadSpot(prev.boardAfter, node.move.to)
    ) {
      return true;
    }
  }
  return false;
}

function detectFork(nodes, pov) {
  const opp = pov === 'w' ? 'b' : 'w';
  for (let i = 1; i + 1 < nodes.length; i += 2) {
    const node = nodes[i];
    const board = node.boardAfter;
    if (isInBadSpot(board, node.move.to)) continue;
    let count = 0;
    for (const { piece, sq } of attackedOpponentSquares(board, node.move.to, pov)) {
      if (piece.type === 'p') continue;
      if (
        KING_VAL[piece.type] > KING_VAL[node.move.piece]
        || (isHanging(board, piece, sq) && !board.attackers(node.move.to, opp).includes(sq))
      ) {
        count++;
      }
    }
    if (count > 1) return true;
  }
  return false;
}

function detectCapturingDefender(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const capture = prevOp.boardAfter.get(node.move.to);
    const qualifies = node.boardAfter.isCheckmate() || (
      capture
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
      return true;
    }
  }
  return false;
}

function detectDeflection(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const grandpa = nodes[i - 2];
    const captured = prevOp.boardAfter.get(node.move.to);
    if (!captured && !node.move.promotion) continue;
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
      return true;
    }
  }
  return false;
}

function detectAttraction(nodes, pov) {
  for (let i = 1; i + 2 < nodes.length; i += 2) {
    const node = nodes[i];
    const opReply = nodes[i + 1];
    if (opReply.move.to !== node.move.to) continue;
    if (!['k', 'q', 'r'].includes(opReply.move.piece)) continue;
    const attractedSq = opReply.move.to;
    const follow = nodes[i + 2];
    if (!follow.boardAfter.attackers(attractedSq, pov).includes(follow.move.to)) continue;
    if (opReply.move.piece === 'k') return true;
    const n3 = nodes[i + 4];
    if (n3 && n3.move.to === attractedSq) return true;
  }
  return false;
}

function detectIntermezzo(nodes, pov) {
  const opp = pov === 'w' ? 'b' : 'w';
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    if (!node.move.captured) continue;
    const capSq = node.move.to;
    const opNode = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const prevOp = nodes[i - 3];
    if (prevPov.boardAfter.attackers(capSq, opp).includes(opNode.move.from)) continue;
    if (prevPov.move.to === capSq) continue;
    if (prevOp.move.to === capSq && prevOp.move.captured) {
      const wasLegal = prevOp.boardAfter.moves({ verbose: true })
        .some((m) => m.from === node.move.from && m.to === node.move.to);
      if (wasLegal) return true;
    }
  }
  return false;
}

function detectInterference(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    const sq = node.move.to;
    const cap = prevOp.boardAfter.get(sq);
    if (!cap || sq === prevOp.move.to || !isHanging(prevOp.boardAfter, cap, sq)) continue;
    const initBoard = prevPov.boardBefore;
    const defenders = initBoard.attackers(sq, cap.color);
    const defenderSq = defenders[0];
    const defender = defenderSq ? initBoard.get(defenderSq) : null;
    if (defender && RAY_TYPES.has(defender.type) && betweenSquares(sq, defenderSq).includes(prevPov.move.to)) {
      return true;
    }
  }
  return false;
}

function detectXRay(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    if (!node.move.captured) continue;
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    if (prevOp.move.to !== node.move.to || prevOp.move.piece === 'k') continue;
    if (prevPov.move.to !== prevOp.move.to) continue;
    if (betweenSquares(node.move.from, node.move.to).includes(prevOp.move.from)) return true;
  }
  return false;
}

function detectTrappedPiece(nodes) {
  for (let i = 3; i < nodes.length; i += 2) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    let sq = node.move.to;
    const cap = prev.boardAfter.get(sq);
    if (!cap || cap.type === 'p') continue;
    if (prev.move.to === sq) sq = prev.move.from;
    if (isTrapped(prev.boardBefore, sq)) return true;
  }
  return false;
}

function detectBackRankMate(nodes, pov) {
  const last = nodes[nodes.length - 1];
  if (!last || last.move.color !== pov) return false;
  const board = last.boardAfter;
  if (!board.isCheckmate()) return false;
  const opp = pov === 'w' ? 'b' : 'w';
  const kingSq = findKingSq(board, opp);
  if (!kingSq) return false;
  const [kf, kr] = sqCoords(kingSq);
  const backRank = pov === 'w' ? 7 : 0;
  if (kr !== backRank) return false;
  const shieldRank = pov === 'w' ? 6 : 1;
  for (const df of [-1, 0, 1]) {
    const s = coordsSq(kf + df, shieldRank);
    if (!s) continue;
    const p = board.get(s);
    if (!p || p.color === pov || board.attackers(s, pov).length > 0) return false;
  }
  const checkers = board.attackers(kingSq, pov);
  return checkers.some((c) => sqCoords(c)[1] === backRank);
}

// ---------- Public API ----------

/**
 * Run lichess-puzzler's PV motif detectors on an error move (`playedUci`) and its punishment (`replyPv`).
 * Returns an ordered array of verified tag names (highest-signal first).
 */
export function cookPunishmentTags(fenBefore, playedUci, replyPv) {
  if (!fenBefore || !playedUci || !replyPv?.length) return [];
  const nodes = buildMainline(fenBefore, [playedUci, ...replyPv], 6);
  if (nodes.length < 2) return [];
  const pov = nodes[1].move.color;
  return collectTags(nodes, pov);
}

/**
 * Run lichess-puzzler's PV motif detectors on a missed or played winning line (`pv` starting at `fenBefore`).
 * Inserts a synthetic no-op index 0 so `nodes[1], nodes[3], ...` are `pov`'s moves.
 */
export function cookWinningTags(fenBefore, pv) {
  if (!fenBefore || !pv?.length) return [];
  const raw = buildMainline(fenBefore, pv, 5);
  if (!raw.length) return [];
  const pov = raw[0].move.color;
  // Prepend a placeholder node 0 whose boardAfter is fenBefore (used only for index parity)
  const dummy = {
    beforeFen: fenBefore,
    afterFen: fenBefore,
    move: { from: 'a1', to: 'a1', piece: 'p', color: pov === 'w' ? 'b' : 'w', captured: null },
    boardBefore: raw[0].boardBefore,
    boardAfter: raw[0].boardBefore,
  };
  return collectTags([dummy, ...raw], pov);
}

function collectTags(nodes, pov) {
  const tags = [];
  if (detectBackRankMate(nodes, pov)) tags.push('backRankMate');
  if (detectDiscoveredCheck(nodes)) tags.push('discoveredCheck');
  else if (detectDiscoveredAttack(nodes)) tags.push('discoveredAttack');
  if (detectSkewer(nodes)) tags.push('skewer');
  if (detectFork(nodes, pov)) tags.push('fork');
  if (detectDeflection(nodes)) tags.push('deflection');
  if (detectAttraction(nodes, pov)) tags.push('attraction');
  if (detectCapturingDefender(nodes)) tags.push('capturingDefender');
  if (detectIntermezzo(nodes, pov)) tags.push('intermezzo');
  if (detectInterference(nodes)) tags.push('interference');
  if (detectXRay(nodes)) tags.push('xRay');
  if (detectTrappedPiece(nodes)) tags.push('trappedPiece');
  return tags;
}

const ALLOWS_TEXT = {
  backRankMate: 'This allows a back-rank checkmate.',
  discoveredCheck: 'This allows a discovered check.',
  discoveredAttack: 'This allows the opponent to win material through an eventual discovered attack.',
  skewer: 'This allows the opponent to win material through a skewer.',
  fork: 'This allows the opponent to win material through a fork.',
  deflection: 'This allows the opponent to deflect a key defender.',
  attraction: 'This allows the opponent to lure a piece onto a vulnerable square.',
  capturingDefender: 'This allows the opponent to remove a key defender.',
  intermezzo: 'This allows a strong in-between move.',
  interference: 'This allows an interference tactic.',
  xRay: 'This allows an x-ray tactic.',
  trappedPiece: 'This allows a piece to be trapped.',
};

const MISSES_TEXT = {
  backRankMate: 'This misses a back-rank checkmate.',
  discoveredCheck: 'This misses a discovered check.',
  discoveredAttack: 'This misses an opportunity to win material through a discovered attack.',
  skewer: 'This misses an opportunity to win material through a skewer.',
  fork: 'This misses an opportunity to win material through a fork.',
  deflection: 'This misses an opportunity to deflect a key defender.',
  attraction: 'This misses an opportunity to lure a piece onto a vulnerable square.',
  capturingDefender: 'This misses an opportunity to remove a key defender.',
  intermezzo: 'This misses a strong in-between move.',
  interference: 'This misses an interference tactic.',
  xRay: 'This misses an x-ray tactic.',
  trappedPiece: 'This misses a chance to trap a piece.',
};

/**
 * Explain a punishment line using cook.py motifs (only when a verified PV tactic is found).
 * Returns null if no motif fires (caller falls back normally).
 */
export function explainPuzzlerAllows(fenBefore, playedUci, replyPv) {
  const tags = cookPunishmentTags(fenBefore, playedUci, replyPv);
  for (const tag of tags) {
    if (ALLOWS_TEXT[tag]) return { tag, text: ALLOWS_TEXT[tag] };
  }
  return null;
}

/**
 * Explain a missed winning line using cook.py motifs.
 * Returns null if no motif fires (or if the played line had the same motif).
 */
export function explainPuzzlerMisses(fenBefore, bestPv) {
  const tags = cookWinningTags(fenBefore, bestPv);
  for (const tag of tags) {
    if (MISSES_TEXT[tag]) return { tag, text: MISSES_TEXT[tag] };
  }
  return null;
}
