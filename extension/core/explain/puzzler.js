// PV-verified tactical motif classifier ported from ornicar/lichess-puzzler (tagger/cook.py & util.py),
// hardened for full-game PVs with SEE winning-capture checks, clear-ray verification, and PV material-gain guards.
// License: GPL-3.0-or-later (matching both ornicar/lichess-puzzler and this repository).
// Controlled by PUZZLER_MODE ('primary' | 'fallback' | 'off') in extension/core/config.js.
import { Chess } from '../../vendor/chess.js';
import { exchangeGain } from '../exchange.js';
import { NAMES, toMoveObj } from './board.js';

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

function materialDiff(chess, side) {
  let diff = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      diff += (cell.color === side ? 1 : -1) * VAL[cell.type];
    }
  }
  return diff;
}

/**
 * Verify that `pov` actually gains settled material (>= minGain) or checkmates along the PV.
 * Prevents full-game positional PVs (0 material gain) from triggering material-winning puzzle motifs.
 */
function pvWinsMaterialOrMate(nodes, pov, minGain = 2) {
  if (nodes.length < 2) return false;
  const startDiff = materialDiff(nodes[0].boardAfter, pov);
  let lastSettled = startDiff;
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.move.color === pov && n.boardAfter.isCheckmate()) return true;
    const next = nodes[i + 1];
    const pendingRecapture = Boolean(n.move.captured && next?.move?.captured && next.move.to === n.move.to);
    if (!pendingRecapture) {
      // Also check if the capturing piece is immediately hanging at the end of the PV
      const diff = materialDiff(n.boardAfter, pov)
        - (i === nodes.length - 1 && n.move.color === pov && n.move.captured
          ? exchangeGain(n.boardAfter, n.move.to) : 0);
      lastSettled = diff;
    }
  }
  return lastSettled - startDiff >= minGain;
}

function formatPair(types) {
  const unique = [...types].sort((a, b) => KING_VAL[b] - KING_VAL[a]).slice(0, 2);
  if (unique.length < 2) return '';
  if (unique[0] === unique[1]) return `two ${NAMES[unique[0]]}s`;
  return `the ${NAMES[unique[0]]} and ${NAMES[unique[1]]}`;
}

/**
 * Build a mainline array matching cook.py's `Puzzle.mainline`:
 * - nodes[0] is the trigger move (e.g. opponent's mistake/blunder)
 * - nodes[1], nodes[3], ... are the punishing side (`pov`)'s PV moves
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
    const afterFen = chess.fen();
    let b = null;
    let a = null;
    nodes.push({
      beforeFen,
      afterFen,
      move,
      get boardBefore() { return b || (b = new Chess(beforeFen)); },
      get boardAfter() { return a || (a = new Chess(afterFen)); },
    });
  }
  return nodes;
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

function detectDiscoveredCheck(nodes) {
  for (let i = 1; i < Math.min(nodes.length, 4); i += 2) {
    const node = nodes[i];
    if (isCastling(node.move)) continue;
    const board = node.boardAfter;
    if (!board.inCheck()) continue;
    const opp = node.move.color === 'w' ? 'b' : 'w';
    const kingSq = findKingSq(board, opp);
    if (!kingSq) continue;
    const checkers = board.attackers(kingSq, node.move.color);
    if (checkers.length > 0 && !checkers.includes(node.move.to)) {
      return { tag: 'discoveredCheck' };
    }
  }
  return null;
}

function detectDiscoveredAttack(nodes, pov) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    if (!isWinningCapture(node)) continue;
    const prevOp = nodes[i - 1];
    const prevPov = nodes[i - 2];
    if (prevOp.move.to === node.move.to) continue;
    const between = betweenSquares(node.move.from, node.move.to);
    if (
      !between.includes(prevPov.move.from)
      || node.move.to === prevPov.move.to
      || node.move.from === prevPov.move.to
      || isCastling(prevPov.move)
    ) continue;
    // Hardening 1: slider must have ALREADY been on node.move.from before prevPov moved
    const sliderBefore = prevPov.boardBefore.get(node.move.from);
    if (!sliderBefore || sliderBefore.color !== pov || !RAY_TYPES.has(sliderBefore.type)) continue;
    // Hardening 2: ray between slider and target must be COMPLETELY CLEAR right after prevPov vacates it
    if (between.some((sq) => prevPov.boardAfter.get(sq) !== null)) continue;
    return { tag: 'discoveredAttack', target: NAMES[node.move.captured], targetType: node.move.captured };
  }
  return null;
}

function detectSkewer(nodes) {
  for (let i = 3; i < Math.min(nodes.length, 6); i += 2) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    if (!isWinningCapture(node) || node.move.captured === 'p' || !RAY_TYPES.has(node.move.piece) || node.boardAfter.isCheckmate()) continue;
    const between = betweenSquares(node.move.from, node.move.to);
    if (prev.move.to === node.move.to || !between.includes(prev.move.from)) continue;
    if (
      KING_VAL[prev.move.piece] > KING_VAL[node.move.captured]
      && isInBadSpot(prev.boardAfter, node.move.to)
    ) {
      return {
        tag: 'skewer',
        front: NAMES[prev.move.piece],
        back: NAMES[node.move.captured],
      };
    }
  }
  return null;
}

function detectFork(nodes, pov) {
  const opp = pov === 'w' ? 'b' : 'w';
  for (let i = 1; i + 1 < Math.min(nodes.length, 5); i += 2) {
    const node = nodes[i];
    const board = node.boardAfter;
    if (isInBadSpot(board, node.move.to)) continue;
    // If the opponent immediately captures the forking piece for equal/less value, it's not a fork
    const nextOp = nodes[i + 1];
    if (nextOp?.move.to === node.move.to && (VAL[nextOp.move.piece] ?? 0) <= (VAL[node.move.piece] ?? 0)) continue;
    const targets = [];
    for (const { piece, sq } of attackedOpponentSquares(board, node.move.to, pov)) {
      if (piece.type === 'p') continue;
      if (
        KING_VAL[piece.type] > KING_VAL[node.move.piece]
        || (isHanging(board, piece, sq) && !board.attackers(node.move.to, opp).includes(sq))
      ) {
        targets.push(piece.type);
      }
    }
    if (targets.length > 1) {
      return { tag: 'fork', targets, pairText: formatPair(targets) };
    }
  }
  return null;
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

function detectHangingPiece(nodes, pov) {
  if (nodes.length < 2) return null;
  const trigger = nodes[0];
  const reply = nodes[1];
  const to = reply.move.to;
  const captured = trigger.boardAfter.get(to);
  if (!captured || captured.type === 'p' || !isWinningCapture(reply)) return null;
  if (!isHanging(trigger.boardAfter, captured, to)) return null;
  // Exclude equal/higher recaptures on the same square
  const opCap = trigger.boardBefore.get(trigger.move.to);
  if (opCap && VAL[opCap.type] >= VAL[captured.type] && trigger.move.to === to) return null;
  if (nodes.length >= 4 && materialDiff(nodes[3].boardAfter, pov) < materialDiff(reply.boardAfter, pov)) {
    return null;
  }
  return { tag: 'hangingPiece', piece: NAMES[captured.type] };
}

// ---------- Collection & Natural Phrasing ----------

function collectMotifs(nodes, pov, { includeHanging = false } = {}) {
  const out = [];
  const add = (m) => { if (m) out.push(m); };
  add(detectBackRankMate(nodes, pov));
  add(detectSmotheredMate(nodes, pov));
  const dc = detectDiscoveredCheck(nodes);
  if (dc) add(dc);
  // Material-winning tactical motifs require the PV to actually gain material (>= 2) or deliver mate
  if (!pvWinsMaterialOrMate(nodes, pov, 2)) return out;
  if (!dc) add(detectDiscoveredAttack(nodes, pov));
  add(detectSkewer(nodes));
  add(detectFork(nodes, pov));
  add(detectDeflection(nodes));
  add(detectAttraction(nodes, pov));
  add(detectCapturingDefender(nodes));
  add(detectIntermezzo(nodes, pov));
  add(detectInterference(nodes));
  add(detectXRay(nodes));
  add(detectTrappedPiece(nodes));
  if (includeHanging) add(detectHangingPiece(nodes, pov));
  return out;
}

function phraseAllows(m) {
  switch (m.tag) {
    case 'backRankMate': return 'This allows a back-rank checkmate.';
    case 'smotheredMate': return 'This allows a smothered checkmate.';
    case 'discoveredCheck': return 'This allows a discovered check.';
    case 'discoveredAttack':
      return m.target && m.target !== 'pawn'
        ? `This allows the opponent to win a ${m.target} through a discovered attack.`
        : 'This allows the opponent to win material through an eventual discovered attack.';
    case 'skewer':
      return m.front && m.back
        ? `This allows a skewer on the ${m.front} and ${m.back}.`
        : 'This allows the opponent to win material through a skewer.';
    case 'fork':
      return m.pairText
        ? `This allows a fork on ${m.pairText}.`
        : 'This allows the opponent to win material through a fork.';
    case 'deflection':
      return m.deflected && m.target && m.target !== 'pawn'
        ? `This allows the opponent to deflect the ${m.deflected} defending the ${m.target}.`
        : 'This allows the opponent to deflect a key defender.';
    case 'attraction':
      return m.piece
        ? `This allows the opponent to lure the ${m.piece} onto a vulnerable square.`
        : 'This allows the opponent to lure a piece onto a vulnerable square.';
    case 'capturingDefender':
      return m.defender && m.target && m.target !== 'pawn'
        ? `This allows the opponent to remove the ${m.defender} defending the ${m.target}.`
        : 'This allows the opponent to remove a key defender.';
    case 'intermezzo': return 'This allows a strong in-between move.';
    case 'interference': return 'This allows an interference tactic.';
    case 'xRay': return 'This allows an x-ray tactic.';
    case 'trappedPiece':
      return m.piece ? `This allows the ${m.piece} to be trapped.` : 'This allows a piece to be trapped.';
    case 'hangingPiece':
      return m.piece ? `This leaves the ${m.piece} hanging.` : null;
    default: return null;
  }
}

function phraseMisses(m) {
  switch (m.tag) {
    case 'backRankMate': return 'This misses a back-rank checkmate.';
    case 'smotheredMate': return 'This misses a smothered checkmate.';
    case 'discoveredCheck': return 'This misses a discovered check.';
    case 'discoveredAttack':
      return m.target && m.target !== 'pawn'
        ? `This misses an opportunity to win a ${m.target} through a discovered attack.`
        : 'This misses an opportunity to win material through a discovered attack.';
    case 'skewer':
      return m.front && m.back
        ? `This misses a skewer on the ${m.front} and ${m.back}.`
        : 'This misses an opportunity to win material through a skewer.';
    case 'fork':
      return m.pairText
        ? `This misses a fork on ${m.pairText}.`
        : 'This misses an opportunity to win material through a fork.';
    case 'deflection':
      return m.deflected && m.target && m.target !== 'pawn'
        ? `This misses an opportunity to deflect the ${m.deflected} defending the ${m.target}.`
        : 'This misses an opportunity to deflect a key defender.';
    case 'attraction':
      return m.piece
        ? `This misses an opportunity to lure the ${m.piece} onto a vulnerable square.`
        : 'This misses an opportunity to lure a piece onto a vulnerable square.';
    case 'capturingDefender':
      return m.defender && m.target && m.target !== 'pawn'
        ? `This misses an opportunity to remove the ${m.defender} defending the ${m.target}.`
        : 'This misses an opportunity to remove a key defender.';
    case 'intermezzo': return 'This misses a strong in-between move.';
    case 'interference': return 'This misses an interference tactic.';
    case 'xRay': return 'This misses an x-ray tactic.';
    case 'trappedPiece':
      return m.piece ? `This misses a chance to trap the ${m.piece}.` : 'This misses a chance to trap a piece.';
    default: return null;
  }
}

// ---------- Public API ----------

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

export function cookPunishmentTags(fenBefore, playedUci, replyPv, options = {}) {
  if (!fenBefore || !playedUci || !replyPv?.length) return [];
  const nodes = buildMainline(fenBefore, [playedUci, ...replyPv], 6);
  if (nodes.length < 2) return [];
  const pov = nodes[1].move.color;
  return collectMotifs(nodes, pov, options).map((m) => m.tag);
}

export function cookWinningTags(fenBefore, pv) {
  if (!fenBefore || !pv?.length) return [];
  const raw = buildMainline(fenBefore, pv, 5);
  if (!raw.length) return [];
  const pov = raw[0].move.color;
  const dummy = {
    beforeFen: fenBefore,
    afterFen: fenBefore,
    move: { from: 'a1', to: 'a1', piece: 'p', color: pov === 'w' ? 'b' : 'w', captured: null },
    boardBefore: raw[0].boardBefore,
    boardAfter: raw[0].boardBefore,
  };
  return collectMotifs([dummy, ...raw], pov).map((m) => m.tag);
}

/**
 * Explain a punishment line using hardened cook.py motifs with concrete piece names.
 * Returns `{ tag, text }` or `null`.
 */
export function explainPuzzlerAllows(fenBefore, playedUci, replyPv, { includeHanging = false } = {}) {
  if (!fenBefore || !playedUci || !replyPv?.length) return null;
  const nodes = buildMainline(fenBefore, [playedUci, ...replyPv], 6);
  if (nodes.length < 2) return null;
  const pov = nodes[1].move.color;
  for (const m of collectMotifs(nodes, pov, { includeHanging })) {
    const text = phraseAllows(m);
    if (text) return { tag: m.tag, text };
  }
  return null;
}

/**
 * Explain a missed winning line using hardened cook.py motifs with concrete piece names.
 * Returns `{ tag, text }` or `null`.
 */
export function explainPuzzlerMisses(fenBefore, bestPv) {
  if (!fenBefore || !bestPv?.length) return null;
  const raw = buildMainline(fenBefore, bestPv, 5);
  if (!raw.length) return null;
  const pov = raw[0].move.color;
  const dummy = {
    beforeFen: fenBefore,
    afterFen: fenBefore,
    move: { from: 'a1', to: 'a1', piece: 'p', color: pov === 'w' ? 'b' : 'w', captured: null },
    boardBefore: raw[0].boardBefore,
    boardAfter: raw[0].boardBefore,
  };
  for (const m of collectMotifs([dummy, ...raw], pov)) {
    const text = phraseMisses(m);
    if (text) return { tag: m.tag, text };
  }
  return null;
}
