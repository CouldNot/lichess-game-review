// Mechanical Truth Auditor for coach explanations.
// Verifies factual claims emitted by explainMove() against independent chess.js
// board geometry and Stockfish PV ground truth across all cached games.
//
// Usage:
//   npm run audit:truth                    # Audit all cached games
//   npm run audit:truth -- --verbose       # Show up to 10 examples per bug class
//   npm run audit:truth -- --rule=FAKE_DISCOVERED_ATTACK
//   npm run audit:truth -- --strict        # Exit non-zero if any violation found
//   npm run audit:truth -- --strict --corpus=/tmp/fresh.json  # Eval and game bundle from prepare-coach-games.mjs
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Chess } from '../extension/vendor/chess.js';
import { classificationInput, labelPlies } from '../extension/core/analyze.js';
import { CONFIG_VERSION } from '../extension/core/config.js';
import { explainMoveDebug } from '../extension/core/explain.js';
import { renderCoach } from '../extension/core/coach/render.js';
import { MAX_COPY_VARIANTS } from '../extension/core/coach/copy.js';
import { cannotBlockSkewer, checkingForkCost, hasPendingRecapture, verifiedTrap } from '../extension/core/coach/facts.js';
import { MATERIAL_GAIN_CLAIMS } from '../extension/core/coach/contrast.js';
import { exchangeGain } from '../extension/core/exchange.js';
import { holdsCaptureThreat } from '../extension/core/explain/positional.js';
import { arrowForPly } from '../extension/core/keymoments.js';
import { loadCorpus, prepareCachedPlies } from './coach-corpus.mjs';

const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const STRICT = args.includes('--strict');
const RULE_FILTER = args.find((a) => a.startsWith('--rule='))?.slice('--rule='.length) || null;
const CORPUS_PATH = args.find((a) => a.startsWith('--corpus='))?.slice('--corpus='.length);
const MAX_EXAMPLES = VERBOSE ? 12 : 4;

const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const NAME_PIECE = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
const PIECE_VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const PIECE_RE = '(pawn|knight|bishop|rook|queen|king)';

// ---------- Independent Chess Geometry Helpers (zero shared code with tactics.js) ----------

function sqToCoords(sq) {
  return [sq.charCodeAt(0) - 97, parseInt(sq[1], 10) - 1];
}

function coordsToSq(f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return String.fromCharCode(97 + f) + (r + 1);
}

function applyUci(fen, uci) {
  if (!uci || uci.length < 4) return null;
  const ch = new Chess(fen);
  try {
    const m = ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    if (!m) return null;
    return { move: m, after: ch, fenAfter: ch.fen() };
  } catch {
    return null;
  }
}

function piecesOf(ch, color, type = null) {
  const out = [];
  for (const row of ch.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && (!type || cell.type === type)) out.push(cell);
    }
  }
  return out;
}

// Independent discovered-attack verifier for move `uci` played from `fenBefore`.
// Returns array of { sliderSq, sliderType, targetSq, targetType } actually uncovered by vacating m.from.
function findTrueDiscoveries(fenBefore, uci) {
  const res = applyUci(fenBefore, uci);
  if (!res) return [];
  const { move, after } = res;
  const moverColor = move.color;
  const oppColor = moverColor === 'w' ? 'b' : 'w';
  const before = new Chess(fenBefore);
  const vacated = move.isEnPassant() ? [move.from, move.to[0] + move.from[1]] : [move.from];
  const out = [];
  for (const slider of piecesOf(before, moverColor).filter(({ type }) => 'brq'.includes(type))) {
    if (slider.square === move.from || after.get(slider.square)?.type !== slider.type) continue;
    const [f, r] = sqToCoords(slider.square);
    const oldTargets = directTargetsFrom(before, slider.square, moverColor);
    for (const target of directTargetsFrom(after, slider.square, moverColor)) {
      if (before.get(target.sq)?.color !== oppColor || before.get(target.sq)?.type !== target.type
        || oldTargets.some(({ sq }) => sq === target.sq)) continue;
      const [tf, tr] = sqToCoords(target.sq);
      const df = Math.sign(tf - f), dr = Math.sign(tr - r);
      const opened = vacated.filter((sq) => {
        const [vf, vr] = sqToCoords(sq);
        for (let step = 1; step < Math.max(Math.abs(tf - f), Math.abs(tr - r)); step++) {
          if (f + step * df === vf && r + step * dr === vr) return true;
        }
        return false;
      });
      if (opened.length) out.push({ sliderSq: slider.square, sliderType: slider.type,
        targetSq: target.sq, targetType: target.type, opened });
    }
  }
  return out;
}

// Independent direct-attack finder from `sq` on `ch` (respecting chess.js pseudo-legal attacks).
function directTargetsFrom(ch, sq, attackerColor) {
  const piece = ch.get(sq);
  if (!piece || piece.color !== attackerColor) return [];
  const opp = attackerColor === 'w' ? 'b' : 'w';
  const [f0, r0] = sqToCoords(sq);
  const targets = [];

  const addIfOpp = (f, r) => {
    const s = coordsToSq(f, r);
    if (!s) return false;
    const p = ch.get(s);
    if (!p) return true; // continue sliding
    if (p.color === opp) targets.push({ sq: s, type: p.type });
    return false;
  };

  if (piece.type === 'p') {
    const dr = attackerColor === 'w' ? 1 : -1;
    addIfOpp(f0 - 1, r0 + dr);
    addIfOpp(f0 + 1, r0 + dr);
  } else if (piece.type === 'n') {
    for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
      addIfOpp(f0 + df, r0 + dr);
    }
  } else if (piece.type === 'k') {
    for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
      if (df || dr) addIfOpp(f0 + df, r0 + dr);
    }
  } else {
    const dirs = [];
    if (piece.type === 'r' || piece.type === 'q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
    if (piece.type === 'b' || piece.type === 'q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    for (const [df, dr] of dirs) {
      for (let step = 1; step < 8; step++) {
        if (!addIfOpp(f0 + df * step, r0 + dr * step)) break;
      }
    }
  }
  return targets;
}

// Independent pin/skewer finder on `ch` for `attackerColor` sliders.
// Returns { pins: [{ sliderSq, pinnedSq, pinnedType, behindSq, behindType }], skewers: [...] }
function findTruePinsAndSkewers(ch, attackerColor) {
  const opp = attackerColor === 'w' ? 'b' : 'w';
  const pins = [];
  const skewers = [];
  const dirs = [
    [1, 0, ['r', 'q']], [-1, 0, ['r', 'q']], [0, 1, ['r', 'q']], [0, -1, ['r', 'q']],
    [1, 1, ['b', 'q']], [1, -1, ['b', 'q']], [-1, 1, ['b', 'q']], [-1, -1, ['b', 'q']],
  ];
  for (const row of ch.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== attackerColor) continue;
      const [f0, r0] = sqToCoords(cell.square);
      for (const [df, dr, types] of dirs) {
        if (!types.includes(cell.type)) continue;
        let first = null;
        let second = null;
        for (let step = 1; step < 8; step++) {
          const sq = coordsToSq(f0 + df * step, r0 + dr * step);
          if (!sq) break;
          const p = ch.get(sq);
          if (!p) continue;
          if (!first) {
            if (p.color === opp) first = { sq, type: p.type };
            else break;
          } else {
            if (p.color === opp) second = { sq, type: p.type };
            break;
          }
        }
        if (first && second) {
          if (PIECE_VAL[second.type] > PIECE_VAL[first.type] || second.type === 'k') {
            pins.push({ sliderSq: cell.square, pinnedSq: first.sq, pinnedType: first.type, behindSq: second.sq, behindType: second.type });
          }
          if (PIECE_VAL[first.type] > PIECE_VAL[second.type] || first.type === 'k') {
            skewers.push({ sliderSq: cell.square, frontSq: first.sq, frontType: first.type, behindSq: second.sq, behindType: second.type });
          }
        }
      }
    }
  }
  return { pins, skewers };
}

// Simulate up to `maxPlies` of a UCI PV from `fen` and return captured pieces per side + mate info.
function tracePv(fen, pv = [], maxPlies = 8) {
  const ch = new Chess(fen);
  const capturedBy = { w: [], b: [] };
  let promotedBy = { w: false, b: false };
  let deliveredMate = false;
  let moves = [];
  for (const uci of pv.slice(0, maxPlies)) {
    if (!uci || uci.length < 4) break;
    try {
      const m = ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
      if (!m) break;
      moves.push(m);
      if (m.captured) capturedBy[m.color].push(m.captured);
      if (m.promotion) promotedBy[m.color] = true;
      if (ch.isCheckmate()) { deliveredMate = true; break; }
    } catch {
      break;
    }
  }
  const sum = (arr) => arr.reduce((s, t) => s + PIECE_VAL[t], 0);
  return { moves, capturedBy, promotedBy, deliveredMate, netW: sum(capturedBy.w) - sum(capturedBy.b) };
}

// Check if `side` has a legal mate-in-1 if it were their turn in `fen`.
function hasMateInOneIfTurn(fen, side) {
  const parts = fen.split(' ');
  parts[1] = side;
  parts[3] = '-'; // clear ep to avoid illegal fen
  try {
    const ch = new Chess(parts.join(' '));
    // If opponent king is already in check, passing turn isn't legal, skip
    for (const m of ch.moves({ verbose: true })) {
      ch.move(m);
      const mate = ch.isCheckmate();
      ch.undo();
      if (mate) return true;
    }
  } catch {
    return false;
  }
  return false;
}

// ---------- Audit Rules ----------

const AUDITED_PIECES = new Set(Object.values(PIECE_NAME));

function auditLine(fen, pv) {
  if (!fen) return [];
  const line = [];
  for (const uci of pv.slice(0, 10)) {
    const node = applyUci(fen, uci);
    if (!node) break;
    line.push({ ...node, before: new Chess(fen), uci });
    fen = node.fenAfter;
  }
  return line;
}

function reciprocalCapture(before, opener, counter) {
  const move = counter?.move;
  const target = moveVictim(move);
  if (!before || !target || move.promotion || opener?.to === target
    || !opener?.captured || opener.captured === 'p') return false;
  if (counter.before.inCheck() && counter.before.moves().length === 1) return true;
  if (move.captured === 'p') return false;
  const witness = applyUci(counter.before.fen(), counter.uci);
  return witness?.move.captured === move.captured && exchangeGain(witness.after, witness.move.to) < PIECE_VAL[move.captured];
}

function capturePayments(line, ply, priorCaptures) {
  const node = line[ply];
  const target = moveVictim(node?.move);
  if (!target) return {};
  const previous = line[ply - 1];
  const earlier = line[ply - 2];
  const firstInHistory = priorCaptures[0];
  const next = line[ply + 1];
  const previousAlreadyPaid = earlier?.move.captured && earlier.move.to === moveVictim(previous?.move)
    || ply === 1 && priorCaptures.some((capture) => capture.to === moveVictim(previous?.move));
  const prior = ply === 0
    ? priorCaptures.find(({ to }) => to === target)
      ?? (reciprocalCapture(firstInHistory?.fenBefore, firstInHistory, node) ? firstInHistory : null)
    : previous.move.to === target || !previousAlreadyPaid && reciprocalCapture(previous.before, previous.move, node) ? previous.move : null;
  const reply = moveVictim(next?.move) === node.move.to
    || !prior?.captured && reciprocalCapture(node.before, node.move, next) ? next?.move : null;
  return { prior: prior?.captured, reply: reply?.captured, crossReply: reply && moveVictim(reply) !== node.move.to };
}

function witnessedCaptureCost(line, ply, priorCaptures = []) {
  const current = line[ply];
  if (!current?.move.captured) return null;
  const { move, after } = current;
  const { prior, reply } = capturePayments(line, ply, priorCaptures);
  const priorCost = PIECE_VAL[prior] ?? 0;
  const immediateCost = reply ? PIECE_VAL[move.promotion ? 'p' : reply] : 0;
  const see = exchangeGain(after, move.to);
  return priorCost + (move.promotion && reply ? immediateCost : Math.max(see, immediateCost));
}

function moveVictim(move) {
  if (!move?.captured) return null;
  return move.isEnPassant() ? move.to[0] + move.from[1] : move.to;
}

function pendingCounterGain(startBoard, endBoard) {
  const mover = endBoard.turn();
  const opp = mover === 'w' ? 'b' : 'w';
  let best = 0;
  for (const row of endBoard.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== opp || cell.type === 'k' || cell.type === 'p') continue;
      const now = endBoard.attackers(cell.square, mover).length ? exchangeGain(endBoard, cell.square) : 0;
      if (now <= best) continue;
      const before = startBoard.get(cell.square);
      const beforeGain = before?.color === opp && before.type === cell.type
        && startBoard.attackers(cell.square, mover).length
        ? exchangeGain(new Chess(fenForSide(startBoard, mover)), cell.square) : 0;
      if (now > beforeGain) best = now;
    }
  }
  return best;
}

function witnessedMaterial(line, color) {
  const end = line.at(-1);
  if (!end) return 0;
  const net = line.reduce((sum, { move }) => sum + (move.color === color ? 1 : -1)
    * ((PIECE_VAL[move.captured] ?? 0) + (move.promotion ? PIECE_VAL[move.promotion] - 1 : 0)), 0);
  const sameSq = end.move.captured || end.move.promotion ? exchangeGain(end.after, end.move.to) : 0;
  const crossSq = end.move.color === color && end.move.captured
    ? pendingCounterGain(line[0].before, end.after) : 0;
  const pending = Math.max(sameSq, crossSq);
  return net + (end.move.color === color ? -pending : pending);
}

function startingSquare(line, depth, square) {
  for (let i = depth - 1; i >= 0; i--) {
    const { move } = line[i];
    if (move.to === square) square = move.from;
    else if (move.isKingsideCastle() && square === 'f' + move.from[1]) square = 'h' + move.from[1];
    else if (move.isQueensideCastle() && square === 'd' + move.from[1]) square = 'a' + move.from[1];
  }
  return square;
}

function losesProtectedPiece(line, depth, target) {
  const attacker = line[depth].after.turn();
  let forcing = true;
  let stationary = true;
  for (let i = depth + 1; i < Math.min(line.length, depth + 6); i++) {
    const step = line[i];
    if (step.move.color !== attacker) {
      if (startingSquare(line, i, step.move.from) === target) stationary = false;
      continue;
    }
    const victim = moveVictim(step.move);
    if (victim && startingSquare(line, i, victim) === target) {
      return (forcing || stationary && i <= depth + 3) && witnessedMaterial(line.slice(depth + 1, i + 1), attacker)
        > Math.max(0, witnessedMaterial(line.slice(depth + 1, i), attacker));
    }
    forcing &&= step.before.inCheck() || step.after.inCheck() || victim === line[i - 1].move.to;
  }
  return false;
}

function fenForSide(board, color) {
  if (board.turn() === color) return board.fen();
  const fen = board.fen().split(' ');
  fen[1] = color;
  fen[3] = '-';
  return fen.join(' ');
}

function checkersOn(node) {
  const { before, move } = node;
  if (!before.inCheck()) return [];
  const kingSquare = before.findPiece({ type: 'k', color: move.color })[0];
  return before.attackers(kingSquare, move.color === 'w' ? 'b' : 'w');
}

function attackEvidence(node, square) {
  const { move, before, after } = node;
  const target = after.get(square);
  if (!target || target.color === move.color) return null;
  const prior = before.attackers(square, move.color);
  const current = after.attackers(square, move.color);
  const defenders = after.attackers(square, target.color).length;
  const block = move.piece !== 'k' && !move.captured && checkersOn(node).includes(square);
  const capture = applyUci(fenForSide(after, move.color), move.to + square);
  return { target, prior, current, defenders, block, capture,
    gain: capture?.move.captured ? PIECE_VAL[target.type] - exchangeGain(capture.after, square) : 0 };
}

function frontOfKing(board, color) {
  const [origin] = board.findPiece({ color, type: 'k' });
  const [f, r] = sqToCoords(origin);
  return [-1, 0, 1].map((df) => coordsToSq(f + df, r + (color === 'w' ? 1 : -1))).filter(Boolean);
}

function backRankConfined(board, color) {
  const [square] = board.findPiece({ color, type: 'k' });
  const enemy = color === 'w' ? 'b' : 'w';
  return square[1] === (color === 'w' ? '1' : '8') && frontOfKing(board, color)
    .every((sq) => board.get(sq)?.color === color || board.isAttacked(sq, enemy));
}

function auditMobility(board, from, color) {
  const enemy = color === 'w' ? 'b' : 'w';
  const probe = new Chess(fenForSide(board, color));
  let safe = 0;
  for (const move of probe.moves({ square: from, verbose: true })) {
    if (move.captured === 'k') continue;
    const after = new Chess(move.after);
    if (after.attackers(move.to, enemy).some((sq) => after.get(sq)?.type === 'p')) continue;
    if (exchangeGain(after, move.to) <= (PIECE_VAL[move.captured] ?? 0)) safe++;
  }
  return safe;
}

function auditSliderRay(board, ray, color) {
  const [rear, front] = ray ?? [];
  if (!rear || !front || rear === front) return false;
  const [f, r] = sqToCoords(rear);
  const [endF, endR] = sqToCoords(front);
  const df = Math.sign(endF - f), dr = Math.sign(endR - r);
  const diagonal = df && dr;
  if (diagonal && Math.abs(endF - f) !== Math.abs(endR - r)) return false;
  if ([rear, front].some((sq) => {
    const piece = board.get(sq);
    return piece?.color !== color || !(diagonal ? 'bq' : 'rq').includes(piece.type);
  })) return false;
  let reachedFront = false;
  let openBeyond = false;
  for (let step = 1; ; step++) {
    const sq = coordsToSq(f + df * step, r + dr * step);
    if (!sq) return openBeyond;
    if (sq === front) reachedFront = true;
    else if (board.get(sq)) return reachedFront && board.get(sq).color !== color;
    else if (reachedFront) openBeyond = true;
  }
}

function pawnWeakness(board, sq, color, kind) {
  if (board.get(sq)?.type !== 'p' || board.get(sq).color !== color) return false;
  const [f, r] = sqToCoords(sq);
  const pawns = piecesOf(board, color, 'p').filter((pawn) => pawn.square !== sq);
  const adjacent = pawns.filter((pawn) => Math.abs(sqToCoords(pawn.square)[0] - f) === 1);
  if (kind === 'doubled_pawns') return pawns.some((pawn) => pawn.square[0] === sq[0]);
  if (kind === 'isolated_pawn') return adjacent.length === 0;
  const advance = coordsToSq(f, r + (color === 'w' ? 1 : -1));
  const enemy = color === 'w' ? 'b' : 'w';
  return Boolean(advance && !board.get(advance) && adjacent.length
    && adjacent.every((pawn) => (sqToCoords(pawn.square)[1] - r) * (color === 'w' ? 1 : -1) > 0)
    && !board.attackers(sq, color).some((square) => board.get(square).type === 'p')
    && board.attackers(advance, enemy).some((square) => board.get(square).type === 'p'));
}

function positionsAfterReply(line) {
  if (!line.length) return [];
  const settled = line.findIndex(({ move }, ply) => ply >= 1 && !move.captured);
  const end = Math.min(line.length - 1, 4, settled === 1 ? 1 : settled > 1 ? settled - 1 : 4);
  return end === 4 && line[5]?.move.captured ? [] : line.slice(0, end + 1);
}

function hasRootCause(line, fact) {
  const { id, plyDepth: ply, meta: { rootCause: cause, setupPly } } = fact;
  const [root] = line;
  const node = line[ply];
  const { color } = root.move;
  if (cause === 'promotion') {
    const position = new Chess(fenForSide(root.after, color));
    return id === 'promotion_stoppage' && setupPly === 0 && ply === 2 && !root.after.inCheck()
      && position.moves({ square: node.move.from, verbose: true }).some((move) => move.promotion && !move.captured
        && PIECE_VAL[move.promotion] > exchangeGain(new Chess(move.after), move.to));
  }
  if (cause === 'forcing') {
    return Boolean(root.move.captured || root.after.inCheck()) && line.slice(1, ply).every((step) =>
      step.before.inCheck() || step.after.inCheck() || Boolean(step.move.captured))
      && (node.move.captured || node.after.inCheck() || node.before.inCheck());
  }
  if (cause !== 'movement' || ply !== 2 || root.before.inCheck() || root.after.inCheck()) return false;
  const from = node.move.from === root.move.to ? root.move.from : node.move.from;
  return Boolean(applyUci(fenForSide(root.after, color), node.uci))
    && !applyUci(root.before.fen(), from + node.uci.slice(2));
}

function stableSquare(board, square, color, reply) {
  const piece = board.get(square);
  return piece?.color === color && moveVictim(reply) !== square
    && (piece.type === 'k' || exchangeGain(board, square) < PIECE_VAL[piece.type]);
}

function isWitnessedPasser(board, square, color) {
  const piece = board.get(square);
  if (piece?.type !== 'p' || piece.color !== color) return false;
  const opponent = color === 'w' ? 'b' : 'w';
  const [file, rank] = sqToCoords(square);
  return !piecesOf(board, opponent, 'p').some((pawn) => {
    const [enemyFile, enemyRank] = sqToCoords(pawn.square);
    const ahead = color === 'w' ? enemyRank > rank : enemyRank < rank;
    return ahead && Math.abs(enemyFile - file) <= 1;
  });
}

function auditCoachFacts(args, debug, push) {
  const withHead = (head, pv = []) => !head ? pv : pv[0] === head ? pv : [head];
  const reply = args.replyUci || args.replyPv?.length ? withHead(args.replyUci, args.replyPv ?? [])
    : args.bestPv?.[0] === args.uci ? args.bestPv.slice(1) : [];
  const best = args.bestScore?.mate > 0 && args.bestPv?.length ? args.bestPv : withHead(args.bestUci, args.bestPv ?? []);
  const lines = {
    played: auditLine(args.fenBefore, [args.uci, ...reply]),
    best: auditLine(args.fenBefore, best),
    reply: auditLine(args.fenAfter, reply),
  };
  const priorCaptures = args.previousCaptures ?? [];
  const selected = [debug.primary, debug.secondary].filter(Boolean);
  const positive = ['good', 'excellent', 'best', 'great', 'brilliant'].includes(args.label);
  if (/\bby\b[^.]{1,35}\bby\b/i.test(debug.text)) {
    push('REPEATED_BY_PHRASE', 'a clause repeats “by” before the sentence ends');
  }
  const root = lines.played[0];
  const primary = debug.primary;
  if (/\bThis opens (?:the bishop’s diagonal|a line for the (?:rook|queen))\b/i.test(debug.text)
    && !selected.some((fact) => fact.id === 'opens_piece_lines' && fact.branch === 'played' && fact.meta.sliderFrom)) {
    push('LINE_OPENING_WITHOUT_WITNESS', 'line-opening copy has no played clearance fact');
  }
  const immediate = debug.candidates.some((fact) => fact.branch === 'played' && fact.plyDepth === 0);
  const plainAttack = debug.text.match(new RegExp(`^This attacks the (?:opposing )?${PIECE_RE}\\b`, 'i'));
  if (primary?.id === 'attacks_piece' && primary.branch === 'played' && primary.meta.target === 'pawn'
    && root?.after.inCheck() && debug.candidates.some((fact) =>
      fact.id === 'forcing_checks' && fact.branch === 'played' && fact.plyDepth === 0)) {
    push('CHECK_CONTEXT', 'a pawn attack displaces the played move’s check');
  }
  if (root && plainAttack) {
    const named = NAME_PIECE[plainAttack[1].toLowerCase()];
    const targets = directTargetsFrom(root.after, root.move.to, root.move.color).filter((target) => target.type === named);
    const square = primary?.meta.targetSquare ?? primary?.meta.targetId;
    const evidence = targets.filter((target) => !square || target.sq === square)
      .map((target) => attackEvidence(root, target.sq)).filter(Boolean);
    if (evidence.some((claim) => claim.block)) push('CHECK_BLOCK_AS_ATTACK', 'the move interposes on the named checker’s ray');
    if (evidence.some((claim) => claim.defenders && root.move.piece === named)) {
      push('DEFENDED_EQUAL_ATTACK', 'a defended same-piece confrontation is presented as an attack');
    }
    if (evidence.some((claim) => claim.defenders && claim.current.length === 1
      && PIECE_VAL[root.move.piece] > PIECE_VAL[named] && claim.gain <= 0)) {
      push('TOOTHLESS_ATTACK', 'the named defended target cannot be won by the sole attacker');
    }
  }
  if (positive && root && immediate && primary?.branch === 'played' && primary.plyDepth >= 2) {
    const attack = debug.text.split('.')[0].match(new RegExp(`\\battack(?:s|ing)? the (?:opposing )?${PIECE_RE}\\b`, 'i'));
    if (attack && !directTargetsFrom(root.after, root.move.to, root.move.color)
      .some((target) => target.type === NAME_PIECE[attack[1].toLowerCase()])) {
      push('FUTURE_MOVE_ATTACK', 'a later attack leads despite a valid explanation of the played move');
    } else if (primary.domain === 'positional') {
      push('FUTURE_POSITIONAL_LEAD', 'a later positional fact leads despite a valid explanation of the played move');
    }
  }
  const duplicateAttack = new RegExp(`\\buses the ${PIECE_RE} to attack the \\1\\b`, 'i');
  if (duplicateAttack.test(debug.text)) push('DUPLICATE_ATTACK_PIECE', 'the same mover and target are repeated');
  const exactRatio = new RegExp(`\\b${PIECE_RE}s? for (?:a|an|two|three) ${PIECE_RE}s?\\b`, 'i');
  if (exactRatio.test(debug.text) && selected.some(({ meta }) => meta.settledPly >= 5 && !meta.directExchange)
    && !selected.some(({ meta }) => meta.capture && (meta.settledPly < 5 || meta.directExchange))) {
    push('DEEP_MATERIAL_RATIO', 'an exact trade ratio has no short or direct exchange witness');
  }
  if (/\bpassed pawn\b/i.test(debug.text) && !selected.some((fact) =>
    ['creates_passer', 'advances_passer', 'blockades_passer'].includes(fact.id))) {
    push('PASSED_PAWN_WITHOUT_WITNESS', 'passed pawn copy has no persistent positional witness');
  }
  const chosenChecks = selected.find((fact) => fact.id === 'forcing_checks');
  if (/\ba series of checks\b/i.test(debug.text) && !(chosenChecks?.meta.checkCount >= 2)) {
    push('CHECK_QUANTIFIER', 'series of checks has no multiple-check witness');
  }
  if (/\bkeep(?:s|ing)? the king under attack\b/i.test(debug.text)
    && chosenChecks?.meta.transition !== 'continues') {
    push('KING_ATTACK_TRANSITION', 'continuation wording has no prior attack witness');
  }
  const followUp = debug.text.match(new RegExp(`A ${PIECE_RE} check can follow\\.`, 'i'));
  if (followUp && chosenChecks?.meta.checks[1]?.piece !== followUp[1].toLowerCase()) {
    push('CHECK_QUANTIFIER', 'named follow-up check is missing from the PV');
  }
  const freeClaims = new RegExp(`\\bfree ${PIECE_RE}\\b|\\b${PIECE_RE} for free\\b`, 'gi');
  for (const claim of debug.text.matchAll(freeClaims)) {
    const target = (claim[1] || claim[2]).toLowerCase();
    const witness = selected.some(({ meta }) => meta.target === target
      && witnessedCaptureCost(lines[meta.line], meta.capturePly, meta.line === 'reply' ? [] : priorCaptures) === 0);
    if (!witness) push('FREE_CAPTURE_HAS_COST', `no zero-cost witness for the ${target} capture`);
  }
  for (const fact of debug.candidates) {
    const { id, branch, domain, confidence, materialDelta, meta, pieces, squares, plyDepth } = fact;
    const fail = (reason) => push('FACT_INVARIANT', `${branch}/${id} at ply ${plyDepth}: ${reason}`);
    const line = lines[meta.line];
    const node = line?.[plyDepth];
    if (!node || !['played', 'allows', 'misses', 'prevents'].includes(branch)
      || !['mate', 'tactic', 'trade', 'king_safety', 'positional', 'opening'].includes(domain)
      || !pieces.every((piece) => AUDITED_PIECES.has(piece)) || !squares.every((sq) => /^[a-h][1-8]$/.test(sq))
      || !Number.isFinite(materialDelta) || !(confidence > 0 && confidence <= 1)) {
      fail('invalid schema or missing legal witness');
      continue;
    }
    const branchStart = branch === 'allows' && meta.line === 'played' ? 1 : 0;
    const actor = meta.afterExchange ? line[branchStart]?.move.color : node.move.color;
    if (meta.actor !== actor && id !== 'prevents_mate') fail('witness belongs to the other side');
    if (branch === 'misses' && meta.line !== 'best' || branch === 'allows' && actor === lines.played[0]?.move.color) {
      fail('fact assigned to the wrong branch');
    }
    if (id === 'central_pawn' && branch === 'misses' && root?.move.piece === 'p') {
      const control = ({ after, move }) => ['d4', 'e4', 'd5', 'e5'].filter((square) =>
        move.to === square || after.attackers(square, move.color).includes(move.to)).length;
      if (control(node) <= control(root)) fail('the better pawn does not control more central squares');
    }
    const bestReply = lines.best[1];
    if (branch === 'allows' && plyDepth === 1 && ['attacks_piece', 'adds_attacker'].includes(id)
      && bestReply?.uci === node.uci && args.bestUci !== args.uci) {
      const target = meta.targetSquare;
      const board = bestReply.after;
      const fen = board.fen().split(' ');
      fen[1] = actor;
      fen[3] = '-';
      if (PIECE_NAME[board.get(target)?.type] === meta.target
        && board.attackers(target, actor).length >= meta.count
        && applyUci(fen.join(' '), bestReply.move.to + target)?.move.captured) {
        fail('the same attack already exists after the better move');
      }
    }
    if (positive && branch === 'played' && plyDepth >= 2 && !meta.afterExchange
      && (!hasRootCause(line, fact) || domain === 'positional' && meta.rootCause !== 'movement')) {
      fail('the continuation has no causal witness from the played move');
    }
    const payoff = line[meta.capturePly];
    const square = payoff?.move.isEnPassant() ? payoff.move.to[0] + payoff.move.from[1] : payoff?.move.to;
    if (meta.capturePly != null && (!payoff?.move.captured || (meta.target && PIECE_NAME[payoff.move.captured] !== meta.target)
      || payoff.before.get(square)?.type !== payoff.move.captured)) fail('named victim was not actually captured');
    if (id === 'captures_piece' && (branch !== 'played' || plyDepth !== 0 || !node.move.captured
      || meta.capturePly !== 0)) fail('the capture must be the played move');
    if (branch === 'misses') {
      const actual = lines.played[0]?.move;
      const better = lines.best[0]?.move;
      const sameCapture = actual?.captured && better?.captured && moveVictim(actual) === moveVictim(better);
      if (sameCapture && meta.capturePly === 0 && (id === 'equal_trade' || MATERIAL_GAIN_CLAIMS.has(id))) {
        fail('the played move already took the same piece');
      }
      if (['equal_trade', 'simplifies'].includes(id) && actual?.captured
        && PIECE_NAME[actual.captured] === meta.capture?.capturedPiece && meta.capture.compensation.length === 1) {
        const { prior, reply } = capturePayments(lines.played, 0, priorCaptures);
        const payments = [prior, reply].filter(Boolean);
        if (payments.length === 1 && PIECE_NAME[payments[0]] === meta.capture.compensation[0]
          && witnessedCaptureCost(lines.played, 0, priorCaptures) === PIECE_VAL[actual.captured]) {
          fail('the played move already makes the same kind of trade');
        }
      }
      if (MATERIAL_GAIN_CLAIMS.has(id) && lines.played.length > 1 && lines.best.length > 1
        && witnessedMaterial(lines.best, actor) <= Math.max(0, witnessedMaterial(lines.played, actor))) {
        fail('the better line does not win more settled material');
      }
    }
    if (branch === 'misses' && payoff?.move.captured && (id === 'free_capture' || id === 'material_gain'
      && (meta.terms ? meta.terms.wins.length === 1 && !meta.terms.costs.length : meta.namedGain))) {
      const target = startingSquare(line, meta.capturePly, moveVictim(payoff.move));
      if (lines.played.some(({ move }, i) => move.color === payoff.move.color
        && move.captured && startingSquare(lines.played, i, moveVictim(move)) === target
        && (i <= meta.capturePly || witnessedCaptureCost(lines.played, i, priorCaptures) === 0))) {
        fail('the played line already captured the named piece');
      }
    }
    if (id === 'free_capture' && branch === 'allows' && meta.line === 'played' && meta.capturePly === 1
      && root?.move.captured && moveVictim(payoff?.move) !== root.move.to
      && !priorCaptures.some(({ to, captured }) => to === moveVictim(root.move) && captured === root.move.captured)) {
      fail('the first reply countercaptures after an off-square capture, without accounting for both sides');
    }
    if (payoff) {
      const priorInGame = meta.line === 'reply' ? [] : priorCaptures;
      const cost = witnessedCaptureCost(line, meta.capturePly, priorInGame);
      const value = PIECE_VAL[payoff.move.captured];
      const { prior, reply, crossReply } = capturePayments(line, meta.capturePly, priorInGame);
      const names = [
        PIECE_NAME[prior],
        reply && PIECE_NAME[payoff.move.promotion ? 'p' : reply],
      ].filter(Boolean);
      if (meta.capture?.cost !== cost || meta.capture?.netGain !== value - cost
        || meta.capture?.compensation.join(',') !== names.join(',')) {
        fail(`capture cost is ${cost}, net gain is ${value - cost}, compensation is ${names.join(', ')}`);
      }
      if (id === 'free_capture' && cost !== 0) fail('capture is not free');
      if ((meta.capture?.counterCapturedPiece ?? null) !== (crossReply ? PIECE_NAME[reply] : null)) {
        fail('the off-square reply capture does not match the replay');
      }
      const settlement = Math.max(meta.capturePly + (reply ? 1 : 0),
        meta.afterExchange ? meta.exchangeEnd : meta.terms !== undefined
          ? line.findLastIndex((step) => step.move.captured || step.move.promotion) : meta.capturePly);
      if (meta.settledPly !== settlement) fail('capture settlement does not match the replay');
      if (meta.tradeTerms) {
        const start = meta.materialStart ?? (prior && meta.capturePly > 0 ? meta.capturePly - 1 : meta.capturePly);
        const balance = new Map();
        if (meta.capturePly === 0 && prior) balance.set(prior, -1);
        for (const { move } of line.slice(start, meta.tradeEnd + 1)) {
          if (move.captured) balance.set(move.captured, (balance.get(move.captured) ?? 0) + (move.color === actor ? 1 : -1));
        }
        const count = (types, piece) => types.filter((type) => type === PIECE_NAME[piece]).length;
        const extension = line.slice(settlement + 1, meta.tradeEnd + 1);
        if (meta.tradeEnd < settlement || !line[meta.tradeEnd]?.move.captured
          || extension.length && (meta.tradeEnd > 4 || extension.some(({ move }) => !move.captured || move.promotion))
          || Object.keys(PIECE_VAL).some((piece) =>
            (balance.get(piece) ?? 0) !== count(meta.tradeTerms.wins, piece) - count(meta.tradeTerms.costs, piece))) {
          fail('the named exchange does not account for all captures through settlement');
        }
      }
      if (meta.directExchange) {
        const origin = branch === 'allows' && meta.line === 'played' ? 1 : 0;
        if (!['discovered_attack', 'fork', 'pin', 'skewer'].includes(id) || plyDepth > origin + 2
          || !names.length || line.slice(origin, settlement + 1).some((step) => !step.move.captured && !step.after.inCheck())) {
          fail('exact compensation has no direct forcing exchange witness');
        }
      }
    }
    if (payoff && materialDelta > 0 && !['pawn_promotion', 'promotion_stoppage', 'exchange_pawn'].includes(id)
      && !(line[meta.capturePly + 1] && moveVictim(line[meta.capturePly + 1].move) !== payoff.move.to)
      && PIECE_VAL[payoff.move.captured] <= exchangeGain(payoff.after, payoff.move.to)) fail('payoff loses its local exchange');
    if (payoff && ['material_gain', 'fork', 'skewer', 'pin', 'discovered_attack', 'discovered_check',
      'removes_defender', 'overloaded_defender', 'deflection', 'attraction', 'intermezzo', 'interference', 'x_ray', 'trapped_piece'].includes(id)) {
      const start = meta.materialStart ?? (branch === 'allows' && meta.line === 'played' ? 1 : 0);
      const [opener, response, recovery] = line;
      const recovered = branch !== 'allows' && start === 0 && recovery?.move.captured
        && opener.after.inCheck() && moveVictim(response?.move) === opener.move.to
        ? priorCaptures.find(({ to }) => to === startingSquare(line, 2, moveVictim(recovery.move)))?.captured : null;
      const previous = branch !== 'allows' && start === 0 ? capturePayments(line, 0, priorCaptures).prior ?? recovered : null;
      const initialCost = PIECE_VAL[previous] ?? 0;
      const net = witnessedMaterial(line.slice(start), node.move.color) - initialCost;
      if (id === 'fork' && meta.recovers) {
        if (branch !== 'allows' || plyDepth !== 1 || !opener.move.captured || net !== 0
          || meta.otherTarget !== 'king' || !node.after.inCheck() || meta.capturePly !== plyDepth + 2
          || payoff.move.from !== node.move.to || meta.capture.cost !== 0
          || PIECE_VAL[payoff.move.captured] !== materialDelta
          || witnessedMaterial(line.slice(0, meta.capturePly + 2), node.move.color) < 0) {
          fail('the checking fork does not recover the material taken by the preceding move');
        }
      } else if (net <= 0 || net !== materialDelta) fail(`settled line gain is ${net}, claimed ${materialDelta}`);
    }
    if (domain === 'tactic' && ['material_gain', 'exchange_win'].includes(id)
      && line.at(-1)?.move.color !== actor && hasPendingRecapture(line)) {
      fail('material payoff still has a profitable recapture');
    }
    if (id === 'promotion_stoppage') {
      const reply = line[plyDepth + 1]?.move;
      const stopped = node.move.promotion && moveVictim(reply) === node.move.to && reply.captured === node.move.promotion;
      const net = meta.capturePly === plyDepth ? meta.capture?.netGain
        : payoff && meta.capturePly === plyDepth + 2 && moveVictim(payoff.move) === reply?.to
        && exchangeGain(payoff.after, payoff.move.to) === 0
          ? witnessedMaterial(line.slice(plyDepth, meta.capturePly + 1), node.move.color) : 0;
      if (!stopped || net <= 0 || net !== materialDelta || PIECE_NAME[node.move.promotion] !== meta.promotedTo) {
        fail('promotion does not win material when stopped');
      }
    }
    if (id === 'checking_exchange') {
      const { materialStart, exchangeEnd, payoffPly, terms, previousCost, recovery } = meta;
      const first = line[branchStart];
      const end = line[exchangeEnd];
      const prize = line[payoffPly];
      const sequence = line.slice(materialStart, exchangeEnd + 1);
      const local = witnessedMaterial(sequence, actor);
      const window = line.slice(plyDepth + 2, exchangeEnd + 1);
      const { prior } = branchStart === 0 ? capturePayments(line, 0, priorCaptures) : {};
      const interrupted = branchStart === 0 && first.after.inCheck() && moveVictim(line[1]?.move) === first.move.to
        && line[2]?.move.captured && priorCaptures.find(({ to }) => to === startingSquare(line, 2, moveVictim(line[2].move)))?.captured;
      const net = local - (PIECE_VAL[previousCost] ?? 0);
      const balance = new Map();
      if (previousCost && !recovery) balance.set(previousCost, -1);
      for (const { move } of sequence) if (move.captured) {
        balance.set(move.captured, (balance.get(move.captured) ?? 0) + (move.color === actor ? 1 : -1));
      }
      const count = (types, piece) => types.filter((type) => type === PIECE_NAME[piece]).length;
      if (!node.after.inCheck() || plyDepth !== (first.after.inCheck() ? branchStart : branchStart + 2)
        || !end || exchangeEnd <= plyDepth || exchangeEnd > plyDepth + 4 || payoffPly < plyDepth || payoffPly > exchangeEnd
        || !prize?.move.captured || prize.move.color !== actor || terms.wins[0] !== PIECE_NAME[prize.move.captured]
        || meta.targetId !== startingSquare(line, payoffPly, moveVictim(prize.move))
        || window.some((step) => !step.move.captured && !step.before.inCheck() && !step.after.inCheck())
        || end.after.inCheck() || line[exchangeEnd + 1]?.move.captured
        || sequence.some(({ move }) => move.promotion) || exchangeGain(end.after, end.move.to) > 0
        || (previousCost ?? null) !== (prior ?? (interrupted || null))
        || local <= witnessedMaterial(line.slice(materialStart, plyDepth), actor)
        || witnessedMaterial(line.slice(materialStart), actor) < local
        || (recovery ? net !== 0 || local < 3 || materialDelta !== local || terms.wins.length !== 1
          || terms.wins[0] !== PIECE_NAME[previousCost] || terms.costs.length : net < 3 || materialDelta !== net)
        || Object.keys(PIECE_VAL).some((piece) => (balance.get(piece) ?? 0) !== count(terms.wins, piece) - count(terms.costs, piece))) {
        fail('the forcing check lacks a matching short, settled material gain');
      }
    }
    if (id === 'promotion_threat') {
      const fen = node.fenAfter.split(' ');
      fen[1] = node.move.color;
      fen[3] = '-';
      const promotion = applyUci(fen.join(' '), meta.threat);
      if (node.after.inCheck() || node.after.isStalemate() || !promotion?.move.promotion || promotion.move.captured
        || PIECE_VAL[promotion.move.promotion] <= exchangeGain(promotion.after, promotion.move.to)) {
        fail('no safe promotion on the next turn');
      }
    }
    const reply = line[plyDepth + 1];
    if (domain === 'positional' && id !== 'only_legal_move' && (!meta.positionSquares?.length
      || !meta.positionSquares.every((sq) => stableSquare(node.after, sq, actor, reply?.move)))) {
      fail('positional subject does not survive the immediate reply');
    }
    if (id === 'simplifies' && (!node.move.captured || moveVictim(reply?.move) !== node.move.to
      || PIECE_VAL[node.move.captured] !== PIECE_VAL[reply?.move.captured])) {
      fail('simplification has no equal trade in the replay');
    }
    if (meta.afterExchange) {
      const start = branchStart;
      const opening = line[start];
      const first = line[meta.exchangeStart];
      const second = line[meta.exchangeStart + 1];
      const exchange = line.slice(meta.exchangeStart, plyDepth + 1);
      if (actor !== opening?.move.color || meta.exchangeEnd !== plyDepth || meta.settledPly !== plyDepth
        || ![start, start + 1].includes(meta.exchangeStart)
        || meta.exchangeStart === start + 1 && (opening.move.captured || moveVictim(first?.move) !== opening.move.to)
        || !(exchange.length >= 2 && exchange.length <= 4) || exchange.some(({ move }) => !move.captured || move.promotion)
        || moveVictim(second?.move) !== first?.move.to || !reply || reply.move.captured
        || node.after.inCheck() || exchangeGain(node.after, node.move.to) > 0) {
        fail('board is not settled after the claimed 2–4 capture exchange');
      }
      if (id === 'exchange_pawn') {
        const victim = moveVictim(payoff?.move);
        const origin = startingSquare(line, meta.capturePly, victim);
        const exchangeCost = branchStart === 1 && line[0].move.captured
          ? PIECE_VAL[line[0].move.captured] - (line[0].move.promotion ? PIECE_VAL[line[0].move.promotion] - 1 : 0) : 0;
        const net = exchange.reduce((sum, step) => sum + (step.move.color === actor ? 1 : -1) * PIECE_VAL[step.move.captured], 0)
          - exchangeCost;
        const advanced = actor === 'w' ? Number(origin?.[1]) <= 3 : Number(origin?.[1]) >= 6;
        if (first?.move.captured !== second?.move.captured || PIECE_NAME[first?.move.captured] !== meta.traded
          || payoff?.move.color !== actor || payoff?.move.captured !== 'p' || meta.capturePly <= meta.exchangeStart + 1
          || !origin || origin[0] !== meta.pawnFile || net !== materialDelta || net < 0 || net === 0 && !advanced) {
          fail('exchange does not produce the claimed pawn gain or remove the advanced pawn');
        }
      }
    }
    if (['creates_passer', 'advances_passer'].includes(id)) {
      const color = actor;
      const origin = meta.pawnOrigin ?? node.move.from;
      const destination = meta.pawnSquare ?? node.move.to;
      const prior = isWitnessedPasser(meta.afterExchange ? line[branchStart].before : node.before, origin, color);
      const continues = id === 'advances_passer';
      if (prior !== continues || meta.transition !== (continues ? 'continues' : 'starts')
        || !isWitnessedPasser(node.after, destination, color)
        || (reply && !isWitnessedPasser(reply.after, destination, color))
        || (meta.afterExchange && reply?.move.color === color
          && !stableSquare(reply.after, destination, color, line[plyDepth + 2]?.move))) {
        fail('passed pawn or its claimed transition does not survive the reply');
      }
    }
    if ((id === 'develops_piece' || meta.develops) && line[plyDepth + 2]?.move.from === node.move.to
      && line[plyDepth + 2].move.to[1] === (node.move.color === 'w' ? '1' : '8')) {
      fail('developed piece immediately retreats to its home rank');
    }
    if (['pawn_break', 'challenges_pawn'].includes(id)) {
      const square = meta.targetSquare;
      const target = node.after.get(square);
      const file = square?.charCodeAt(0) - 97;
      const region = file === 3 || file === 4 ? 'central' : file < 3 ? 'queenside' : 'kingside';
      if (target?.type !== 'p' || target.color === node.move.color || meta.region !== region
        || !node.after.attackers(square, node.move.color).includes(node.move.to)) {
        fail('pawn break has no attacked pawn in the named region');
      }
    }
    if (id === 'pressure_on_pin' || id === 'builds_pressure' && !meta.attackUci) {
      const beforeCount = node.before.attackers(meta.targetSquare, node.move.color).length;
      const count = node.after.attackers(meta.targetSquare, node.move.color).length;
      if (count <= beforeCount || count !== meta.count || beforeCount !== meta.beforeCount
        || meta.transition !== (beforeCount ? 'worsens' : 'starts')) {
        fail('pressure count or transition is missing from the board');
      }
    }
    if (['attacks_piece', 'adds_attacker', 'challenges_piece', 'offers_trade', 'kicks_piece'].includes(id)) {
      const query = attackEvidence(node, meta.targetSquare);
      const { from, to, piece, color } = node.move;
      if (!query || PIECE_NAME[query.target.type] !== meta.target || query.prior.includes(from)
        || !query.current.includes(to) || query.prior.length !== meta.beforeCount
        || query.current.length !== meta.count || query.defenders !== meta.defenders
        || query.block !== meta.checker || exchangeGain(node.after, to) > 0) {
        fail('attack relationship has no safe and newly attacking piece');
      } else {
        const equal = PIECE_VAL[piece] === PIECE_VAL[query.target.type];
        const adds = query.current.length > query.prior.length && query.prior.some((sq) => query.current.includes(sq))
          && (query.gain > 0 || query.current.length > query.defenders);
        if (id === 'offers_trade') {
          const acceptance = applyUci(node.fenAfter, meta.acceptance);
          const recapture = acceptance && applyUci(acceptance.fenAfter, meta.recapture);
          if (!equal || node.move.captured || acceptance?.move.from !== meta.targetSquare || moveVictim(acceptance?.move) !== to
            || acceptance.move.promotion || !recapture?.move.captured || recapture.move.to !== to || recapture.move.promotion
            || !query.block && (!query.capture?.move.captured || adds)
            || witnessedMaterial([{ ...acceptance, before: node.after }, { ...recapture, before: acceptance.after }], color) !== 0
            || acceptance.after.moves({ verbose: true }).some((reply) => reply.to !== to && PIECE_VAL[reply.captured] > PIECE_VAL[piece]
              && PIECE_VAL[reply.captured] - exchangeGain(new Chess(reply.after), reply.to) > PIECE_VAL[piece])) {
            fail('equal trade cannot be accepted and recaptured safely');
          }
        } else if (query.block || !query.capture?.move.captured
          || (id === 'adds_attacker' ? !adds : id === 'challenges_piece' ? adds || !equal || !query.defenders
            : adds || equal && query.defenders || query.gain <= 0
            || query.gain <= exchangeGain(new Chess(fenForSide(node.before, color)), meta.targetSquare))) {
          fail('the threat is not credible in context');
        }
      }
    }
    if (id === 'check_evasion') {
      const checkers = checkersOn(node);
      const method = checkers.includes(moveVictim(node.move)) ? 'capture' : node.move.piece === 'k' ? 'evade' : 'block';
      if (!checkers.length || meta.method !== method || branch === 'allows') fail('check evasion is missing or framed as a concession');
      if (branch === 'misses' && (method !== 'capture' || meta.checker !== PIECE_NAME[node.move.captured]
        || checkers.includes(moveVictim(root?.move)))) fail('the better move does not uniquely capture the checking piece');
    }
    if (id === 'king_luft' || id === 'back_rank_weakness') {
      const victim = id === 'king_luft' ? node.move.color : meta.victimColor;
      const enemy = victim === 'w' ? 'b' : 'w';
      const confined = id === 'king_luft' ? node.before : node.after;
      const escape = node.move.from;
      if (!backRankConfined(confined, victim) || !piecesOf(node.after, enemy).some(({ type }) => type === 'q' || type === 'r')
        || (id === 'king_luft' && (!frontOfKing(node.before, victim).includes(escape)
          || node.after.get(escape) || node.after.isAttacked(escape, enemy)))) {
        fail('there is no confined back-rank king with an opposing major piece and matching escape context');
      }
    }
    if (id === 'weakens_king_shield') {
      const color = node.move.color;
      const enemy = color === 'w' ? 'b' : 'w';
      const attackers = piecesOf(node.after, enemy).filter(({ type }) => 'qrbn'.includes(type));
      if (node.move.piece !== 'p' || !frontOfKing(node.before, color).includes(node.move.from)
        || meta.king[1] !== (color === 'w' ? '1' : '8') || !['a', 'b', 'c', 'f', 'g', 'h'].includes(meta.king[0])
        || !(attackers.some(({ type }) => type === 'q') || attackers.length >= 2)) {
        fail('the sheltered king has no attack context for this pawn move');
      }
    }
    if (id === 'activates_king') {
      const units = node.before.board().flat().filter((p) => p && 'qrbn'.includes(p.type));
      if (node.move.piece !== 'k' || (units.length > 3 && units.some(({ type }) => type === 'q'))) {
        fail('king activation is presented with middlegame material');
      }
    }
    if (id === 'rook_seventh') {
      const { to, piece, color } = node.move;
      const enemy = color === 'w' ? 'b' : 'w';
      const target = node.after.get(meta.targetSquare);
      const onRank = target?.color === enemy && meta.targetSquare[1] === to[1]
        && node.after.attackers(meta.targetSquare, color).includes(to);
      const cutsOff = target?.type === 'k' && target.color === enemy && backRankConfined(node.after, enemy)
        && frontOfKing(node.after, enemy).some((sq) => node.after.attackers(sq, color).includes(to));
      if (piece !== 'r' || to[1] !== (color === 'w' ? '7' : '2') || (!onRank && !cutsOff)) {
        fail('the rook has neither a target on the seventh nor a confined enemy king');
      }
    }
    if (id === 'opens_piece_lines' && meta.sliderFrom) {
      const follow = line[2];
      const [sf, sr] = sqToCoords(meta.sliderFrom);
      const [tf, tr] = sqToCoords(meta.sliderTo);
      const [bf, br] = sqToCoords(node.move.from);
      const vertical = tf === sf;
      const fraction = vertical ? (br - sr) / (tr - sr) : (bf - sf) / (tf - sf);
      const clearsRay = fraction > 0 && fraction < 1
        && sf + (tf - sf) * fraction === bf && sr + (tr - sr) * fraction === br;
      if (branch !== 'played' || plyDepth !== 0 || !positive || !follow || !'brq'.includes(follow.move.piece)
        || follow.move.from !== meta.sliderFrom || follow.move.to !== meta.sliderTo
        || meta.piece !== PIECE_NAME[follow.move.piece] || meta.checks !== follow.after.inCheck()
        || !clearsRay || !hasRootCause(line, { id, plyDepth: 2, meta: { rootCause: 'movement' } })) {
        fail('the next slider move does not use a ray cleared by the played move');
      }
    } else if (id === 'improves_mobility' || id === 'more_active_piece' || id === 'opens_piece_lines') {
      const { from, to, color } = node.move;
      const destination = id === 'improves_mobility' ? to : meta.positionSquares.at(-1);
      const origin = id === 'improves_mobility' ? from : meta.targetId;
      const mobility = auditMobility(node.after, destination, color);
      const increase = mobility - auditMobility(node.before, origin, color);
      const requiredExtra = id === 'more_active_piece' && node.move.piece === 'n' ? 2 : 3;
      if (meta.increase !== increase || (id === 'improves_mobility' ? increase < 5
        : mobility - auditMobility(root.after, meta.actualSquare, color) !== meta.extra || meta.extra < requiredExtra)) {
        fail('safe destination counts do not support the mobility claim');
      }
    }
    if (id === 'coordinates_sliders' && !auditSliderRay(node.after, meta.ray, node.move.color)) {
      fail('the aligned sliders have no open ray or opposing target');
    }
    if (id === 'kicks_piece' && (node.move.piece !== 'p' || PIECE_VAL[NAME_PIECE[meta.target]] <= PIECE_VAL.p
      || exchangeGain(node.after, node.move.to) > 0)) fail('the pawn cannot safely drive away the more valuable target');
    if (['isolated_pawn', 'backward_pawn', 'doubled_pawns', 'preserves_pawn_structure'].includes(id)) {
      const played = id === 'preserves_pawn_structure' ? root : node;
      const kind = meta.weakness ?? id;
      const { from, to, color } = played.move;
      const observed = positionsAfterReply(lines.played);
      let bestSq = from;
      const alternative = positionsAfterReply(lines.best);
      const avoided = alternative.length && alternative.every(({ move, after }) => {
        if (moveVictim(move) === bestSq) return false;
        if (move.from === bestSq && move.color === color) bestSq = move.to;
        return after.get(bestSq)?.type === 'p' && after.get(bestSq).color === color && !pawnWeakness(after, bestSq, color, kind);
      });
      if (pawnWeakness(played.before, from, color, kind) || observed.length < 2
        || !observed.every(({ after }) => pawnWeakness(after, to, color, kind)) || !avoided
        || (id !== 'preserves_pawn_structure' && !meta.avoidedByBest)) {
        fail('the structural weakness does not persist through the reply or is also present in the better line');
      }
    }
    if (['defends_piece', 'blocks_attack', 'saves_piece', 'prevents_material_loss'].includes(id)) {
      if (losesProtectedPiece(line, plyDepth, meta.targetId)) fail('the claimed protected piece is lost in the short reply');
      const opponents = node.before.attackers(meta.targetId, actor === 'w' ? 'b' : 'w');
      const [square] = opponents;
      if (opponents.length === 1
        ? meta.threat?.square !== square || meta.threat?.piece !== PIECE_NAME[node.before.get(square)?.type]
        : meta.threat !== undefined) {
        fail('the protection claim must name exactly one verified attacker when present');
      }
      if (branch === 'misses') {
        const square = piecesOf(root.after, root.move.color).find(({ square }) =>
          startingSquare(lines.played, 1, square) === meta.targetId)?.square;
        if (!meta.playedRisk || !square || exchangeGain(root.after, square) <= 0 && !losesProtectedPiece(lines.played, 0, meta.targetId)) {
          fail('the played move also keeps the named piece safe');
        }
      }
    }
    if (['defends_piece', 'blocks_attack', 'saves_piece'].includes(id)) {
      const { from, to, color } = node.move;
      const attacker = color === 'w' ? 'b' : 'w';
      const origin = meta.targetId;
      const destination = id === 'saves_piece' ? to : origin;
      const prior = new Chess(fenForSide(node.before, attacker));
      if (node.before.get(origin)?.color !== color || (id === 'saves_piece') !== (origin === from)
        || exchangeGain(prior, origin) <= 0 || exchangeGain(prior, origin) !== meta.risk
        || exchangeGain(node.after, destination) !== 0
        || (moveVictim(reply?.move) === to
          && exchangeGain(reply.after, reply.move.to) === 0
          && exchangeGain(new Chess(fenForSide(reply.after, attacker)), destination) > 0)) {
        fail('the move does not remove a profitable threat to the claimed piece');
      }
    }
    if (id === 'builds_pressure' && meta.attackUci) {
      const { targetId, attackUci } = meta;
      const oldTake = applyUci(node.before.fen(), attackUci);
      const take = applyUci(fenForSide(node.after, actor), attackUci);
      if (branch !== 'played' || plyDepth !== 0 || !take?.move.captured || oldTake?.move.captured !== take.move.captured
        || PIECE_NAME[take.move.captured] !== meta.target || take.move.to !== targetId
        || PIECE_VAL[oldTake.move.captured] > exchangeGain(oldTake.after, targetId)
        || holdsCaptureThreat(oldTake.move) || !holdsCaptureThreat(take.move)) {
        fail('the move must make a previously unprofitable capture viable');
      }
    }
    if (id === 'pawn_offer_with_attack') {
      const { from, to, color, piece } = node.move;
      const target = node.after.get(meta.targetId);
      if (piece !== 'p' || node.move.captured || node.move.promotion || moveVictim(reply?.move) !== to
        || target?.color === color || !target || PIECE_NAME[target.type] !== meta.target
        || !node.after.attackers(meta.targetId, color).includes(to) || node.before.attackers(meta.targetId, color).includes(from)
        || exchangeGain(node.after, to) < 1 || exchangeGain(reply.after, reply.move.to) > 0
        || exchangeGain(new Chess(fenForSide(node.after, color)), meta.targetId) <= exchangeGain(node.before, meta.targetId)) {
        fail('the pawn offer does not create a new profitable attack and get accepted on the reply');
      }
    }
    if (id === 'castles' && meta.rookReady && !stableSquare(node.after, meta.rookSquare, node.move.color, reply?.move)) {
      fail('the castling rook does not survive the immediate reply');
    }
    if (id === 'breaches_king_shelter') {
      const king = piecesOf(node.before, meta.victimColor, 'k')[0];
      const [kf, kr] = sqToCoords(king.square);
      const [pf, pr] = sqToCoords(moveVictim(node.move));
      const prior = node.before.isAttacked(king.square, node.move.color);
      if (node.move.captured !== 'p' || king.square !== meta.king || !node.after.inCheck()
        || Math.abs(kf - pf) > 1 || pr - kr !== (meta.victimColor === 'w' ? 1 : -1)
        || meta.transition !== (prior ? 'worsens' : 'starts')) {
        fail('the captured pawn did not shelter the checked king');
      }
    }
    if (id === 'sound_sacrifice' && meta.offered && (exchangeGain(node.after, node.move.to)
      - (PIECE_VAL[node.move.captured] ?? 0) !== -materialDelta)) fail('offered piece cannot be won');
    if (id === 'sound_sacrifice' && !meta.offered && payoff) {
      const promotedValue = node.move.promotion ? PIECE_VAL[node.move.promotion] - PIECE_VAL.p : 0;
      const investment = PIECE_VAL[payoff.move.captured] - (PIECE_VAL[node.move.captured] ?? 0)
        - promotedValue - exchangeGain(payoff.after, payoff.move.to);
      if (investment <= 0 || investment !== -materialDelta) fail('the offered material costs less than claimed');
    }
    if (id === 'forcing_checks') {
      const priorKing = piecesOf(node.before, meta.victimColor, 'k')[0]?.square;
      const postKing = piecesOf(node.after, meta.victimColor, 'k')[0]?.square;
      const priorCount = node.before.attackers(priorKing, node.move.color).length;
      const postCount = node.after.attackers(postKing, node.move.color).length;
      const expected = [];
      for (let i = plyDepth; i < Math.min(line.length, plyDepth + 5); i += 2) {
        if (!line[i].after.inCheck()) break;
        expected.push(i);
      }
      const transition = !priorCount ? 'starts' : postCount > priorCount ? 'worsens' : 'continues';
      if (!expected.length || meta.transition !== transition || meta.checkCount !== expected.length
        || meta.checkPlies.join(',') !== expected.join(',') || meta.checks.length !== expected.length
        || meta.checks.some(({ ply, piece, square }, index) => ply !== expected[index]
          || PIECE_NAME[line[ply]?.after.get(square)?.type] !== piece
          || !line[ply].after.attackers(piecesOf(line[ply].after, meta.victimColor, 'k')[0].square, node.move.color).includes(square))) {
        fail('checking sequence, count, piece or attack transition is unsupported');
      }
    }
    if (id === 'pawn_promotion' && (PIECE_NAME[node.move.promotion] !== meta.promotedTo
      || node.after.get(node.move.to)?.type !== node.move.promotion
      || meta.givesCheck !== node.after.inCheck())) fail('promotion or check is missing from witness');
    if (id === 'discovered_attack' || id === 'discovered_check') {
      if (id === 'discovered_check' && !payoff && materialDelta !== 0) fail('a bare discovered check claims a material gain');
      const expected = id === 'discovered_check' ? 'king' : meta.target;
      const rays = findTrueDiscoveries(node.before.fen(), node.uci);
      if (!rays.some((ray) => ray.sliderSq === squares[0] && ray.opened.includes(squares[1]) && ray.targetSq === squares[2]
        && PIECE_NAME[ray.targetType] === expected)) fail('slider did not uncover a clear ray to claimed target');
      if (id === 'discovered_check' && (meta.enPassant !== node.move.isEnPassant()
        || meta.doubleCheck !== (node.after.attackers(squares[2], node.move.color).length > 1))) {
        fail('the discovered-check mechanism is missing from the replay');
      }
    }
    if (id === 'pin' || id === 'skewer') {
      const { pins, skewers } = findTruePinsAndSkewers(node.after, node.move.color);
      const rays = id === 'pin' ? pins : skewers;
      if (!rays.some((ray) => ray.sliderSq === squares[0]
        && (ray.pinnedSq ?? ray.frontSq) === squares[1] && ray.behindSq === squares[2])) fail('pin/skewer ray is absent');
      if (id === 'skewer' && payoff && node.after.get(squares[1])?.type !== 'k'
        && !cannotBlockSkewer(node.after, ...squares, PIECE_VAL[payoff.move.captured] - exchangeGain(payoff.after, square))) {
        fail('a legal reply saves the skewered piece without equivalent material loss');
      }
    }
    if (id === 'king_capture_skewer') {
      const accept = applyUci(node.fenAfter, meta.acceptance);
      const check = accept && applyUci(accept.fenAfter, meta.checkingMove);
      const [offered, slider, target] = squares;
      const victimColor = accept?.move.color;
      const investment = (PIECE_VAL[accept?.move.captured] ?? 0) - (PIECE_VAL[node.move.captured] ?? 0);
      const ray = check && findTruePinsAndSkewers(check.after, actor).skewers.some((entry) => entry.sliderSq === slider
        && entry.frontSq === offered && entry.frontType === 'k' && entry.behindSq === target);
      const responses = check?.after.moves({ verbose: true }) ?? [];
      if (branch !== 'allows' || accept?.move.piece !== 'k' || moveVictim(accept?.move) !== offered
        || PIECE_NAME[accept.move.captured] !== meta.piece || PIECE_NAME[check?.move.piece] !== meta.attacker
        || !check.after.inCheck() || check.after.turn() !== victimColor || !ray || investment <= 0
        || !responses.length || !responses.every((response) => {
          const payoff = applyUci(response.after, slider + target);
          return PIECE_NAME[payoff?.move.captured] === meta.target
            && PIECE_VAL[payoff.move.captured] - exchangeGain(payoff.after, target) > investment;
        })) fail('accepting the offer does not allow a profitable king skewer against all legal replies');
    }
    if (id === 'fork') {
      const targets = directTargetsFrom(node.after, node.move.to, node.move.color);
      if (!squares.slice(1).every((sq) => targets.some((target) => target.sq === sq))) fail('fork does not attack both targets');
      if (meta.legalReplyFork) {
        const cost = checkingForkCost(node.after, squares[0], squares[1]);
        const piece = node.after.get(squares[1])?.type;
        if (branch !== 'played' || plyDepth !== 0 || cost === null || PIECE_NAME[piece] !== meta.target
          || PIECE_VAL[piece] - cost !== materialDelta
          || (meta.tradeTerms?.costs[0] ?? null) !== (cost ? PIECE_NAME[node.move.piece] : null)) {
          fail('checking fork payoff or compensation does not survive all legal replies');
        }
      }
      if (meta.winsOnRecapture && (meta.otherTarget !== 'king' || !node.after.inCheck()
        || reply?.move.from !== squares[1] || moveVictim(reply?.move) !== node.move.to
        || meta.capturePly !== plyDepth + 2 || moveVictim(payoff?.move) !== reply?.move.to
        || !(meta.capture?.netGain > 0))) {
        fail('the forked piece did not take the attacker and get profitably recaptured');
      }
    }
    if (id === 'trapped_piece' && payoff) {
      const origin = meta.line === 'played' && branch === 'allows' ? 1 : 0;
      const start = origin === plyDepth ? node : { ...line[origin], ply: origin };
      const escape = line[meta.capturePly - 1].move;
      const victim = moveVictim(payoff.move);
      if (!verifiedTrap(start, origin === plyDepth ? node : { ...node, ply: plyDepth },
        escape.to === victim ? escape.from : victim)) fail('the trap can be avoided by a legal reply');
    }
    if (['forced_mate', 'back_rank_mate', 'smothered_mate'].includes(id)) {
      if (meta.score) {
        const score = branch === 'allows' ? args.replyScore : branch === 'misses' ? args.bestScore
          : args.bestUci === args.uci ? args.bestScore ?? args.playedScore : args.playedScore;
        if (score?.mate !== meta.mateIn) fail('mate count is missing from cached engine score');
      } else if (!line[meta.terminalPly]?.after.isCheckmate() || !(meta.mateIn > 0)) fail('mate line does not end in checkmate');
    }
    if (id === 'stalemate' && !node.after.isStalemate()) fail('stalemate has no terminal witness');
    if (id === 'insufficient_material' && !node.after.isInsufficientMaterial()) fail('insufficient material has no terminal witness');
    if (id === 'repetition_draw' && (branch !== 'played' || plyDepth !== 0 || !args.repeatedPosition)) {
      fail('a draw by repetition needs actual game history');
    }
    if (id === 'prevents_material_loss') {
      const start = node.before.get(meta.targetId);
      const destination = node.move.from === meta.targetId ? node.move.to : meta.targetId;
      const end = node.after.get(destination);
      if (start?.color !== node.move.color || end?.color !== node.move.color
        || PIECE_NAME[start?.type] !== meta.target || PIECE_NAME[end?.type] !== meta.target) {
        fail('the threatened piece does not belong to the defending side');
      }
    }
    if (id === 'prevents_mate') {
      const fen = node.before.fen().split(' ');
      fen[1] = meta.actor;
      fen[3] = '-';
      if (!applyUci(fen.join(' '), meta.threat)?.after.isCheckmate()
        || node.after.moves().some((san) => san.endsWith('#'))) fail('immediate mate not prevented');
    }
    if (id === 'mate_threat') {
      const fen = node.fenAfter.split(' ');
      fen[1] = node.move.color;
      fen[3] = '-';
      if (node.after.inCheck() || node.after.isStalemate() || !applyUci(fen.join(' '), meta.threat)?.after.isCheckmate()) {
        fail('hypothetical mate is illegal');
      }
    }
    if (id === 'shatters_king_shield') {
      const [played, capture, recapture] = line;
      if (!capture?.move.captured || !recapture?.move.captured || capture.move.color === played.move.color
        || capture.move.isEnPassant() !== meta.enPassant || recapture.move.piece !== 'p'
        || !meta.shield.includes(played.move.from) || !meta.shield.includes(recapture.move.from)) fail('pawn shield sequence incorrect');
    }
    if (id === 'opens_king_line') {
      const [attacker, target] = squares;
      if (!node.after.attackers(target, meta.victimColor === 'w' ? 'b' : 'w').includes(attacker)
        || PIECE_NAME[node.after.get(attacker)?.type] !== meta.attacker
        || moveVictim(line[plyDepth + 1]?.move) === attacker
        || branch !== (node.move.color !== meta.victimColor ? 'allows' : 'played')) {
        fail('the king attack is blocked, immediately traded away, or assigned to the wrong line');
      }
    }
  }
}

function auditVisuals(debug, before, after, played, args, push) {
  const fact = debug.primary?.id === 'opening' ? debug.secondary : debug.primary;
  const fail = (visual) => push('UNVERIFIED_COACH_VISUAL', JSON.stringify(visual));
  if (debug.visuals.length > 2) fail(debug.visuals);
  if (debug.bestPreview) {
    const hint = debug.bestPreview;
    const step = applyUci(before.fen(), hint.uci);
    if (hint.kind !== 'preview' || hint.at !== 'before' || !step
      || step.move.from !== hint.from || step.move.to !== hint.to
      || (args.bestUci !== hint.uci && args.bestPv?.[0] !== hint.uci)) fail(hint);
  }
  for (const v of debug.visuals) {
    if (!fact || !played || fact.id !== v.fact || !['before', 'after'].includes(v.at)) {
      fail(v);
      continue;
    }
    const board = v.at === 'before' ? before : after;
    let valid = false;
    if (v.kind === 'file') {
      const pawns = piecesOf(after, played.color, 'p').filter((p) => p.square[0] === v.file);
      const enemies = piecesOf(after, after.turn(), 'p').filter((p) => p.square[0] === v.file);
      valid = v.at === 'after' && fact.id === 'rook_file' && played.piece === 'r' && v.file === played.to[0]
        && pawns.length === 0 && fact.meta.open === (enemies.length === 0);
    } else if (v.kind === 'skewer') {
      const [slider, front, rear] = fact.squares;
      valid = v.at === 'after' && fact.id === 'skewer' && v.from === slider && v.through === front && v.to === rear
        && findTruePinsAndSkewers(after, played.color).skewers
          .some((ray) => ray.sliderSq === slider && ray.frontSq === front && ray.behindSq === rear);
    } else if (v.kind === 'square') {
      valid = v.at === 'after' && (played.isEnPassant() && v.square === moveVictim(played)
        || Boolean(after.get(v.square)) && (fact.id === 'pin' && fact.squares[2] === v.square
          || fact.id === 'rook_file' && after.get(v.square).type === 'p' && after.get(v.square).color === after.turn()
            && after.attackers(v.square, played.color).includes(played.to)));
    } else if (v.kind === 'preview') {
      const source = board.get(v.from);
      const uci = v.uci ?? v.from + v.to;
      const step = source && applyUci(fenForSide(board, source.color), uci);
      valid = Boolean(step && step.move.from === v.from && step.move.to === v.to
        && (fact.branch === 'misses' ? v.at === 'before' && (args.bestUci === uci || args.bestPv?.[0] === uci)
          : fact.branch === 'allows' ? v.at === 'after' && (args.replyUci === uci || args.replyPv?.[0] === uci)
            : v.at === 'after' && (fact.id === 'prepares_fianchetto' && step.move.piece === 'b'
              || fact.id === 'promotion_threat' && step.move.promotion
              || fact.id === 'mate_threat' && step.after.isCheckmate())));
    } else if (['attack', 'ray', 'link'].includes(v.kind)) {
      const target = after.get(v.to);
      valid = v.at === 'after' && v.from !== v.to && after.get(v.from)?.color === played.color
        && after.attackers(v.to, played.color).includes(v.from)
        && (v.kind === 'link' ? target?.color === played.color
          : target?.color !== played.color && (target?.type !== 'k' || after.inCheck()));
    }
    if (!valid) fail(v);
  }
}

function auditPly(gid, p, inp, debug) {
  const msg = p.explanation || '';
  if (!msg) return [];
  const findings = [];
  const push = (rule, detail) => findings.push({ rule, gid, ply: p.ply, moveNum: Math.ceil(p.ply / 2), color: p.color, san: p.san, label: p.label, msg, detail });

  const mover = p.color === 'white' ? 'w' : 'b';
  const opp = mover === 'w' ? 'b' : 'w';
  const before = new Chess(inp.fenBefore);
  const after = new Chess(inp.fenAfter);
  const played = applyUci(inp.fenBefore, p.uci)?.move || null;
  const replyPv = inp.replyPv || [];
  const bestPv = p.explainArgs.bestPv || [];
  const replyUci = inp.reply || replyPv[0] || null;
  const bestUci = p.best || inp.best?.move || bestPv[0] || null;
  const pvAfterTrace = tracePv(inp.fenAfter, replyPv, 8);
  const pvBeforeTrace = tracePv(inp.fenBefore, bestPv, 8);

  // Split into primary clause and secondary ("This misses..." / "This also...") clause
  const sentences = msg.split(/(?<=[.!?])\s+/);

  // 1. Surface invariants
  auditCoachFacts(p.explainArgs, debug, push);
  auditVisuals(debug, before, after, played, p.explainArgs, push);
  if (p.label === 'forced' && !after.isGameOver()
    && !['check_evasion', 'only_legal_move'].includes(debug.primary?.id)) {
    push('FORCED_MOVE_CONTEXT', 'an only move is explained without its compulsory context');
  }
  if (debug.primary?.id === 'favorable_trade' && debug.primary.meta.settledPly < 5
    && debug.primary.meta.capture?.netGain > 0 && /come(?:s)? out ahead in material/i.test(msg)) {
    push('VAGUE_IMMEDIATE_TRADE', 'an immediate positive exchange omitted the known capture');
  }
  if (after.isInsufficientMaterial() && p.label !== 'book' && debug.primary?.id !== 'insufficient_material') {
    push('TERMINAL_DRAW_CONTEXT', 'a move that leaves insufficient material is explained without the draw');
  }
  const branch = debug.primary?.branch;
  if (!['book', 'forced'].includes(p.label) && p.explainArgs.replyScore?.mate === 1
    && (branch !== 'allows' || debug.primary?.meta.mateIn !== 1)
    && applyUci(inp.fenAfter, p.explainArgs.replyUci)?.after.isCheckmate()) {
    push('OPPONENT_MATE_IN_ONE_PRIORITY', 'the legal mating reply must lead the explanation');
  }
  if (['blunder', 'mistake', 'miss', 'inaccuracy'].includes(p.label)
    && p.explainArgs.bestScore?.mate === 1 && p.explainArgs.playedScore?.mate > 1
    && (branch !== 'misses' || debug.primary?.meta.mateIn !== 1)) {
    push('FASTER_MATE_PRIORITY', 'the played line still mates, but the better move is immediate checkmate');
  }
  if (branch === 'allows' && ['forced_mate', 'back_rank_mate', 'smothered_mate'].includes(debug.primary?.id)
    && debug.secondary?.branch === 'misses' && debug.secondary.domain !== 'mate') {
    push('MATE_PRIORITY', 'an allowed forced mate is paired with a lesser missed material opportunity');
  }
  if (branch === 'allows' && ['hanging_piece', 'ignored_hanging_threat'].includes(debug.primary?.id)
    && debug.secondary?.branch === 'misses'
    && (['discovered_attack', 'fork', 'skewer'].includes(debug.secondary.id)
      || debug.secondary.id === 'free_capture' && debug.secondary.meta.capture?.cost === 0)
    && debug.primary.meta.target === debug.secondary.meta.target
    && debug.primary.meta.capture?.cost === 0 && !/\byour .*opponent’s\b/i.test(msg)) {
    push('AMBIGUOUS_OWNERSHIP', 'opposite outcomes name the same piece type without saying whose pieces they are');
  }
  if (['blunder', 'mistake', 'miss', 'inaccuracy'].includes(p.label) && ['allows', 'misses'].includes(branch)) {
    const arrow = arrowForPly({ ...p, explainBranch: branch });
    const expected = branch === 'allows' ? p.reply : p.best !== p.uci ? p.best : null;
    if ((arrow ? arrow.from + arrow.to : null) !== (expected?.slice(0, 4) ?? null)) {
      push('ARROW_BRANCH', 'the arrow does not point to the line used by the primary explanation');
    }
  }
  const primaryFact = debug.primary;
  if (primaryFact?.domain === 'tactic' && primaryFact.plyDepth >= 4
    && ['allows', 'misses'].includes(primaryFact.branch)
    && !/later in the|in the better line|in the continuation|in this line/i.test(sentences[0])) {
    push('DISTANT_TACTIC_ATTRIBUTION', 'a distant tactical payoff is described without its continuation context');
  }
  if (sentences.length > 2) push('FORMAT', 'more than two sentences');
  const normalized = sentences.map((sentence) => sentence.toLowerCase().replace(/[^a-z ]/g, '').trim());
  if (new Set(normalized).size !== normalized.length || /\b(\w+)\s+\1\b/i.test(msg)) {
    push('DUPLICATE_COPY', 'the explanation repeats a word or a full sentence');
  }
  if (debug.primary?.id === debug.secondary?.id && (debug.primary?.id === 'mate_threat'
    || debug.primary?.id === 'material_gain' && normalized.every((sentence) => sentence.includes('win material')))) {
    push('REDUNDANT_PAIR', 'the explanation pairs two unspecific versions of the same idea');
  }
  if (/\ba (?:open|opposing|escape|in-between)\b|\ban (?:pawn|rook|bishop|queen|knight|king|series|forcing)\b/i.test(msg)) {
    push('ARTICLE_AGREEMENT', 'the article does not agree with the next word');
  }
  if (!debug.primary && /ending is balanced/i.test(msg) && Math.abs(p.explainArgs.playedScore?.cp ?? 0) > 65) {
    push('FALLBACK_BALANCE', 'balance copy disagrees with the evaluation');
  }
  if (debug.primary?.id === 'fork' && debug.primary.meta.target === debug.primary.meta.otherTarget
    && !/\bboth\b/i.test(sentences[0])) push('AMBIGUOUS_FORK', 'two same-type fork targets are not distinguished');
  if (/\bthe engine\b|\bengine prefers\b/i.test(msg)) push('ENGINE_WORDING', 'mentions the engine');
  if (msg.includes('—')) push('EM_DASH', 'contains em-dash');
  let withoutAttackerSquares = msg;
  for (const fact of [debug.primary, debug.secondary]) {
    const threat = fact?.meta.threat;
    if (threat) withoutAttackerSquares = withoutAttackerSquares.replace(`the ${threat.piece} on ${threat.square}`, `the ${threat.piece}`);
    if (fact?.id === 'builds_pressure' && fact.meta.attackUci) {
      const { target, targetId } = fact.meta;
      const victim = target === 'pawn' ? `${targetId}-pawn` : `${target} on ${targetId}`;
      withoutAttackerSquares = withoutAttackerSquares.replace(`pressure on the ${victim}`, `pressure on the ${target}`);
    }
  }
  if (/(?<![a-zA-Z0-9])(?:[KQRBN][a-h1-8]{0,2}x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8](?:=[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?(?![a-zA-Z0-9])/.test(withoutAttackerSquares)) push('ALG_NOTATION', 'contains algebraic notation');
  if (/\s{2,}|::|\.{2,}|\b(?:undefined|null|NaN)\b/.test(msg)) push('FORMAT', 'formatting artifact');

  // The fact audit replays the exact discovery; bind the copy to the witness's branch.
  for (const sentence of sentences.filter((text) => /\bdiscovered (?:check|attack)\b/i.test(text))) {
    const branch = /opponent/i.test(sentence) ? 'allows' : /misses|better line/i.test(sentence) ? 'misses' : 'played';
    const id = /discovered check/i.test(sentence) ? 'discovered_check' : 'discovered_attack';
    if (![debug.primary, debug.secondary].some((fact) => fact?.id === id && fact.branch === branch)) {
      push('DISCOVERY_COPY_WITHOUT_WITNESS', 'discovery wording has no fact in the named branch');
    }
  }

  // Map each rendered fork to its own audited fact, including late continuations.
  for (const sentence of sentences.filter((text) => /\b(?:forks? )/i.test(text))) {
    const branch = /opponent/i.test(sentence) ? 'allows' : /misses|better line/i.test(sentence) ? 'misses' : 'played';
    const witness = [debug.primary, debug.secondary].find((fact) => fact?.id === 'fork' && fact.branch === branch);
    if (!witness) push('FORK_COPY_WITHOUT_WITNESS', 'fork wording has no fact in the named branch');
  }

  // 4. Pin / Skewer truth
  for (const s of sentences) {
    const mOwnPin = s.match(new RegExp(`(?:^This pins the ${PIECE_RE}|(?:This creates a|Great) pin on the ${PIECE_RE} and ${PIECE_RE})`, 'i'));
    if (mOwnPin) {
      const want = NAME_PIECE[(mOwnPin[1] || mOwnPin[2]).toLowerCase()];
      const { pins } = findTruePinsAndSkewers(after, mover);
      if (!pins.some((x) => x.pinnedType === want)) {
        push('FAKE_OWN_PIN', `claimed pin on ${PIECE_NAME[want]} but true pins=${pins.map((x) => PIECE_NAME[x.pinnedType]).join(',') || 'none'}`);
      }
    }
    const mAllowsPin = !/\b(?:stops|prevents|avoids)\b/i.test(s) && s.match(new RegExp(`(?:allows a pin on the ${PIECE_RE}|pinning a piece to the king)`, 'i'));
    if (mAllowsPin && replyUci) {
      const r = applyUci(inp.fenAfter, replyUci);
      const want = mAllowsPin[1] ? NAME_PIECE[mAllowsPin[1].toLowerCase()] : null;
      const { pins } = r ? findTruePinsAndSkewers(r.after, opp) : { pins: [] };
      const beforePins = findTruePinsAndSkewers(after, opp).pins;
      const allPins = [...pins, ...beforePins];
      if (want ? !allPins.some((x) => x.pinnedType === want) : !allPins.some((x) => x.behindType === 'k')) {
        push('FAKE_ALLOWS_PIN', `claimed pin${want ? ' on ' + PIECE_NAME[want] : ' to king'} but no true pin after ${replyUci}`);
      }
    }
    if (/\ballows a skewer\b/i.test(s) && replyUci) {
      const r = applyUci(inp.fenAfter, replyUci);
      const { skewers } = r ? findTruePinsAndSkewers(r.after, opp) : { skewers: [] };
      let sk2 = [];
      if (!skewers.length && r && replyPv[1] && replyPv[2]) {
        const rMid = applyUci(r.fenAfter, replyPv[1]);
        const r3 = rMid ? applyUci(rMid.fenAfter, replyPv[2]) : null;
        if (r3) sk2 = findTruePinsAndSkewers(r3.after, opp).skewers;
      }
      if (!skewers.length && !sk2.length) {
        push('FAKE_ALLOWS_SKEWER', `reply=${replyUci} creates no true skewer`);
      }
    }
    if (/(?:^This skewers |(?:This creates a|Great) skewer on )/i.test(s)) {
      const { skewers } = findTruePinsAndSkewers(after, mover);
      if (!skewers.length) {
        push('FAKE_OWN_SKEWER', `played=${p.uci} creates no true skewer`);
      }
    }
    const mMissSkewer = s.match(new RegExp(`misses a skewer on the ${PIECE_RE} and ${PIECE_RE}`, 'i'));
    if (mMissSkewer && bestUci) {
      const r = applyUci(inp.fenBefore, bestUci);
      const frontWant = NAME_PIECE[mMissSkewer[1].toLowerCase()];
      const backWant = NAME_PIECE[mMissSkewer[2].toLowerCase()];
      const { skewers } = r ? findTruePinsAndSkewers(r.after, mover) : { skewers: [] };
      const match = skewers.find((x) => x.frontType === frontWant && x.behindType === backWant);
      if (!match) {
        push('FAKE_MISSED_SKEWER', `best=${bestUci} does not skewer ${mMissSkewer[1]} and ${mMissSkewer[2]}`);
      } else {
        // Check if opponent's PV response simply blocks the skewer (e.g. f7-f6 against Bg5-Qe7-Rd8)
        // AND the back piece is never actually captured in bestPv!
        const backWonInPv = pvBeforeTrace.capturedBy[mover].includes(backWant);
        const oppReply = bestPv[1];
        if (!backWonInPv && oppReply && oppReply.slice(0, 2) !== match.frontSq) {
          push('BLOCKED_OR_UNREAL_SKEWER', `best=${bestUci} claims skewer on ${mMissSkewer[1]}/${mMissSkewer[2]}, but opp plays ${oppReply} (not moving ${match.frontSq}) and ${mMissSkewer[2]} is never won in bestPv=${bestPv.slice(0, 5).join(' ')}`);
        }
      }
    }
  }

  // 5. Captures / Free piece / Hanging piece truth
  const mFreeCap = msg.match(new RegExp(`This (?:captures|takes) a free ${PIECE_RE}`, 'i'));
  if (mFreeCap) {
    const want = NAME_PIECE[mFreeCap[1].toLowerCase()];
    if (!played?.captured) {
      push('FREE_NOT_CAPTURE', `not a capture`);
    } else if (played.captured !== want) {
      push('WRONG_CAPTURED_PIECE', `claimed free ${mFreeCap[1]}, actually captured ${PIECE_NAME[played.captured]}`);
    } else {
      // Check if opponent can immediately recapture on played.to with equal/lower material loss
      const oppRecaps = after.moves({ verbose: true }).filter((m) => m.to === played.to);
      if (oppRecaps.length && PIECE_VAL[played.captured] <= PIECE_VAL[played.piece]) {
        // Check if opponent's best reply actually recaptures on played.to
        if (replyUci && replyUci.slice(2, 4) === played.to) {
          push('FREE_CAPTURE_IS_RECAPTURED', `claimed free ${mFreeCap[1]} but opponent immediately recaptures with ${replyUci}`);
        }
      }
    }
  }

  const mMissFree = msg.match(new RegExp(`miss(?:es|ed) (?:an opportunity to (?:capture|win) a free|a free) ${PIECE_RE}`, 'i'));
  if (mMissFree && bestUci) {
    const want = NAME_PIECE[mMissFree[1].toLowerCase()];
    const bestRes = applyUci(inp.fenBefore, bestUci);
    const capInPv = pvBeforeTrace.capturedBy[mover];
    if (bestRes?.move?.captured !== want && !capInPv.includes(want)) {
      push('FAKE_MISSED_FREE_PIECE', `claimed free ${mMissFree[1]}, best=${bestUci} captures ${bestRes?.move?.captured ? PIECE_NAME[bestRes.move.captured] : 'nothing'} (bestPv=${bestPv.slice(0, 4).join(' ')})`);
    }
  }

  const mLeavesHang = msg.match(new RegExp(`(?:leaves (?:the|a) ${PIECE_RE} (?:hanging|undefended|unprotected|open to being captured)|ignores the threat on the ${PIECE_RE})`, 'i'));
  if (mLeavesHang) {
    const want = NAME_PIECE[(mLeavesHang[1] || mLeavesHang[2]).toLowerCase()];
    const oppCaps = after.moves({ verbose: true }).filter((m) => m.captured === want);
    if (!oppCaps.length) {
      push('FAKE_HANGING_PIECE', `claimed ${PIECE_NAME[want]} hanging/threatened, but opponent has NO legal capture of any ${PIECE_NAME[want]} in fenAfter`);
    }
  }

  const mUnsafeSq = msg.match(new RegExp(`moves the ${PIECE_RE} to an unsafe square`, 'i'));
  if (mUnsafeSq && played) {
    const want = NAME_PIECE[mUnsafeSq[1].toLowerCase()];
    if (played.piece !== want) {
      push('WRONG_MOVED_PIECE', `claimed moved ${mUnsafeSq[1]} to unsafe square, actually moved ${PIECE_NAME[played.piece]}`);
    } else {
      const oppCapsOnTo = after.moves({ verbose: true }).filter((m) => m.to === played.to);
      if (!oppCapsOnTo.length) {
        push('FAKE_UNSAFE_SQUARE', `claimed ${PIECE_NAME[want]} moved to unsafe square ${played.to}, but opponent cannot legally capture on ${played.to}`);
      }
    }
  }

  // 6. Named moved-piece sanity ("develops the X", "saves the X", "retreats the X", "activates the X", "centralizes the X")
  const mMovedPiece = msg.match(new RegExp(`^This (?:develops|activates|centralizes|retreats|saves|moves) the ${PIECE_RE}\\b`, 'i'));
  if (mMovedPiece && played) {
    const want = NAME_PIECE[mMovedPiece[1].toLowerCase()];
    if (played.piece !== want && !p.san.startsWith('O-O')) {
      push('WRONG_MOVED_PIECE', `claimed "${mMovedPiece[0]}", actually moved ${PIECE_NAME[played.piece]} (${p.san})`);
    }
  }

  // 7. "gives away / loses / leads to losing / allows opponent to win a <piece>" material consistency
  const mLoses = msg.match(new RegExp(`(?:gives away (?:a free |a |the )|loses (?:a |the )|leads to losing (?:a |the )|drops (?:a |the )|blunders (?:a |the )|(?:allows|permits) the opponent to win (?:a |the ))${PIECE_RE}\\b`, 'i'));
  if (mLoses && !/exchange|pawn/i.test(mLoses[0])) {
    const want = NAME_PIECE[mLoses[1].toLowerCase()];
    const moverPiecesAfter = piecesOf(after, mover, want);
    const lostInPv = pvAfterTrace.capturedBy[opp].includes(want);
    const wasCapturedImmediately = played?.piece === want && after.moves({ verbose: true }).some((m) => m.to === played.to);
    if (!moverPiecesAfter.length && played?.piece !== want) {
      push('GHOST_LOST_PIECE', `claimed loses ${mLoses[1]} but mover has no ${mLoses[1]} on board`);
    } else if (!lostInPv && !wasCapturedImmediately && !pvAfterTrace.deliveredMate) {
      const oppNetGain = mover === 'w' ? -pvAfterTrace.netW : pvAfterTrace.netW;
      if (oppNetGain < PIECE_VAL[want] - 1) {
        push('UNVERIFIED_PIECE_LOSS', `claimed loses ${mLoses[1]} (val ${PIECE_VAL[want]}), but replyPv=${replyPv.slice(0, 6).join(' ')} has oppNetGain=${oppNetGain}, oppCaps=[${pvAfterTrace.capturedBy[opp].map((t) => PIECE_NAME[t]).join(',')}]`);
      }
    }
  }

  // 7b. Own attack / kick claims: "This attacks the <piece>." / "This kicks the <piece>." / "Great move! Kicks the <piece>."
  const mAttacks = msg.match(new RegExp(`(?:^This (?:attacks|kicks) the ${PIECE_RE}|^Great move! Kicks the ${PIECE_RE})\\b`, 'i'));
  if (mAttacks && played) {
    const want = NAME_PIECE[(mAttacks[1] || mAttacks[2]).toLowerCase()];
    const direct = directTargetsFrom(after, played.to, mover);
    const disc = findTrueDiscoveries(inp.fenBefore, p.uci);
    if (!direct.some((t) => t.type === want) && !disc.some((d) => d.targetType === want)) {
      push('FAKE_ATTACK_OR_KICK', `claimed attacks/kicks ${PIECE_NAME[want]}, but ${p.san} attacks [${direct.map((t) => PIECE_NAME[t.type]).join(',')}]`);
    }
  }

  // 7c. Trapped piece claims: "This traps the <piece>" / "allows the <piece> to be trapped"
  const mOwnTrap = msg.match(new RegExp(`(?:^This traps the ${PIECE_RE}|^Great move! Traps the ${PIECE_RE})`, 'i'));
  if (mOwnTrap) {
    const want = NAME_PIECE[(mOwnTrap[1] || mOwnTrap[2]).toLowerCase()];
    if (!piecesOf(after, opp, want).length) {
      push('GHOST_TRAPPED_PIECE', `claimed traps ${PIECE_NAME[want]} but opponent has none`);
    }
  }
  const mAllowsTrap = msg.match(new RegExp(`allows the ${PIECE_RE} to be trapped`, 'i'));
  if (mAllowsTrap) {
    const want = NAME_PIECE[mAllowsTrap[1].toLowerCase()];
    if (!piecesOf(after, mover, want).length) {
      push('GHOST_TRAPPED_PIECE', `claimed allows ${PIECE_NAME[want]} to be trapped but mover has none`);
    }
  }

  // 8. Check / Escapes check / Checkmate / Castling / Promotion truth
  if (/^This (?:gives|delivers) check\b/i.test(msg) && !/[+#]$/.test(p.san)) {
    push('CHECK_NOT_CHECK', `san=${p.san} is not check`);
  }
  if (/^Checkmate\./i.test(msg) && !p.san.endsWith('#')) {
    push('MATE_NOT_MATE', `san=${p.san} is not checkmate`);
  }
  if (/\b(?:gets out of check|escapes check|blocks the check|answers the check)\b/i.test(msg) && !before.inCheck()) {
    push('FAKE_ESCAPE_CHECK', `claimed check evasion, but mover was NOT in check before ${p.san}`);
  }
  if (/^This castles\b/i.test(msg) && !p.san.startsWith('O-O')) {
    push('FAKE_CASTLING', `san=${p.san} is not castling`);
  }
  if (/\b(?:allows checkmate|leads to checkmate|allows forced checkmate)\b/i.test(msg)) {
    // inp.replyScore is from OPPONENT's perspective, so positive mate means opponent forces mate
    const oppMates = (inp.replyScore?.mate != null && inp.replyScore.mate > 0) || inp.allowsMate;
    if (!oppMates && !pvAfterTrace.deliveredMate) {
      push('FAKE_ALLOWS_MATE', `claimed allows checkmate, but replyScore=${JSON.stringify(inp.replyScore)} replyPv=${replyPv.slice(0, 4).join(' ')}`);
    }
  }
  if (/\bmiss(?:es|ed) (?:a )?(?:forced )?checkmate\b/i.test(msg) && !/checkmate threat/i.test(msg)) {
    // inp.best.score is from MOVER's perspective, so positive mate means mover had forced mate
    const moverHadMate = p.explainArgs.bestScore?.mate > 0;
    if (!moverHadMate && !pvBeforeTrace.deliveredMate) {
      push('FAKE_MISSED_MATE', `claimed missed checkmate, but bestScore=${JSON.stringify(inp.best?.score)} bestPv=${bestPv.slice(0, 4).join(' ')}`);
    }
  }
  if (/^This threatens checkmate\b/i.test(msg)) {
    const moverMates = inp.replyScore?.mate != null && inp.replyScore.mate < 0;
    if (!moverMates && !hasMateInOneIfTurn(inp.fenAfter, mover)) {
      push('FAKE_MATE_THREAT', `claimed threatens checkmate, but no mate-in-1 if turn passed and replyScore=${JSON.stringify(inp.replyScore)}`);
    }
  }

  // 9. Self-abandon check
  const mAbandon = msg.match(new RegExp(`Moving the ${PIECE_RE} leaves the ${PIECE_RE} undefended`, 'i'));
  if (mAbandon && mAbandon[1].toLowerCase() === mAbandon[2].toLowerCase()) {
    const cnt = piecesOf(after, mover, NAME_PIECE[mAbandon[1].toLowerCase()]).length;
    if (cnt < 2) push('SELF_ABANDON', `only ${cnt} ${mAbandon[1]} on board`);
  }

  // 10. Blamed "misses ..." when the position was NOT winning and the move actually ALLOWED a concrete tactic/material loss
  if (/^This misses\b/i.test(msg) && !/\b(?:lets|allows|permits|leaves|ignores|loses|gives away)\b/i.test(msg)) {
    const bestCp = inp.best?.score?.mate != null ? (inp.best.score.mate > 0 ? 10000 : -10000) : (inp.best?.score?.cp ?? 0);
    const oppNetGain = mover === 'w' ? -pvAfterTrace.netW : pvAfterTrace.netW;
    const oppMates = (inp.replyScore?.mate != null && inp.replyScore.mate > 0) || inp.allowsMate;
    const opposingEvidence = debug.candidates.some((fact) => fact.branch === 'allows'
      && (fact.domain === 'mate' || fact.materialDelta >= 2) && fact.score >= (debug.primary?.score ?? Infinity));
    if (bestCp < 150 && (oppNetGain >= 2 || oppMates) && opposingEvidence) {
      push('MISSED_INSTEAD_OF_ALLOWED', `bestScore=${bestCp}cp (not winning) but replyPv=${replyPv.slice(0, 6).join(' ')} wins net=${oppNetGain}${oppMates ? ' (MATE)' : ''}`);
    }
  }

  return findings;
}

// ---------- Worker / Main Runner ----------

if (!isMainThread) {
  const { games, book, evals } = workerData;
  let gamesAudited = 0;
  let pliesAudited = 0;
  let copyAudited = 0;
  const findings = [];
  for (const g of games) {
    const prepared = prepareCachedPlies(g, book, evals);
    if (!prepared) continue;
    const input = classificationInput(prepared, evals);
    const plies = labelPlies(input, undefined, { lazyExplanations: true });
    gamesAudited++;
    for (let i = 0; i < plies.length; i++) {
      pliesAudited++;
      const ply = plies[i];
      const debug = explainMoveDebug(ply.explainArgs, { includeVisuals: true, referenceCopy: true });
      const errs = auditPly(g.id, { ...ply, explanation: debug.text }, input[i], debug);
      for (const e of errs) findings.push(e);
      // The underlying claim has already been audited above. Exercise every surface form
      // in neutral review and from both player perspectives.
      for (const viewerSide of [null, 'w', 'b']) {
        const args = { ...ply.explainArgs, viewerSide };
        const variants = new Set(Array.from({ length: MAX_COPY_VARIANTS }, (_, variant) => renderCoach(debug, args, variant)));
        for (const msg of variants) {
          copyAudited++;
          const directAddress = /\b(?:you|your|yours)\b/i.test(msg);
          const wrongViewer = viewerSide !== (ply.color === 'white' ? 'w' : 'b');
          if (/\b(?:goes begging|gives up (?:some|a little) ground|makes it count)\b/i.test(msg)) {
            findings.push({ rule: 'COACH_IDIOM', gid: g.id, ply: ply.ply, moveNum: Math.ceil(ply.ply / 2),
              color: ply.color, san: ply.san, label: ply.label, msg, detail: 'replace the idiom with a direct description' });
          }
          if (wrongViewer && directAddress || !msg || /\s{2,}|\.{2,}|\b(?:undefined|null|NaN)\b/.test(msg)
            || msg.split(/(?<=[.!?])\s+/).length > 2 || !/[.!?]$/.test(msg)) {
            findings.push({ rule: 'COACH_COPY', gid: g.id, ply: ply.ply, moveNum: Math.ceil(ply.ply / 2),
              color: ply.color, san: ply.san, label: ply.label, msg, detail: 'invalid viewer address or sentence structure' });
          }
        }
      }
    }
  }
  parentPort.postMessage({ gamesAudited, pliesAudited, copyAudited, findings });
} else {
  const t0 = Date.now();
  const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
  const { evals, games } = loadCorpus(CORPUS_PATH);

  const workers = Math.max(1, Math.min(availableParallelism(), games.length, 8));
  const buckets = Array.from({ length: workers }, () => []);
  games.forEach((g, i) => buckets[i % workers].push(g));

  const thisFile = fileURLToPath(import.meta.url);
  const results = await Promise.all(
    buckets.filter((b) => b.length).map(
      (chunk) =>
        new Promise((resolve, reject) => {
          const w = new Worker(thisFile, { workerData: { games: chunk, book, evals } });
          w.on('message', resolve);
          w.on('error', reject);
        }),
    ),
  );

  let gamesAudited = 0;
  let pliesAudited = 0;
  let copyAudited = 0;
  const byRule = new Map();
  for (const r of results) {
    gamesAudited += r.gamesAudited;
    pliesAudited += r.pliesAudited;
    copyAudited += r.copyAudited;
    for (const e of r.findings) {
      if (RULE_FILTER && e.rule !== RULE_FILTER) continue;
      if (!byRule.has(e.rule)) byRule.set(e.rule, []);
      byRule.get(e.rule).push(e);
    }
  }

  const totalViolations = [...byRule.values()].reduce((s, a) => s + a.length, 0);
  const elapsedMs = Date.now() - t0;

  console.log(`=== Mechanical Truth Audit (config ${CONFIG_VERSION}) ===`);
  console.log(`Audited ${gamesAudited} games / ${pliesAudited} plies in ${(elapsedMs / 1000).toFixed(2)}s (${workers} workers)`);
  console.log(`Checked ${copyAudited} rendered variants across viewer perspectives`);
  console.log(`Total violations: ${totalViolations} (${((100 * totalViolations) / Math.max(1, pliesAudited)).toFixed(2)}% of plies)\n`);

  const sorted = [...byRule.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [rule, list] of sorted) {
    console.log(`[${String(list.length).padStart(3)}x] ${rule}`);
    for (const ex of list.slice(0, MAX_EXAMPLES)) {
      const side = ex.color === 'white' ? '.' : '...';
      console.log(`    ${ex.gid} ${ex.moveNum}${side}${ex.san} (${ex.label}): "${ex.msg}"`);
      console.log(`      -> ${ex.detail}`);
    }
    console.log('');
  }

  if (STRICT && totalViolations > 0) process.exit(1);
}
