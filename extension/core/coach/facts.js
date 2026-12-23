import { Chess } from '../../vendor/chess.js';
import { MATERIAL } from '../config.js';
import { exchangeGain } from '../exchange.js';
import { NAMES, RAYS, netCaptureValue, toMoveObj } from '../explain/board.js';
import {
  createsPassedPawn, isPassedPawn, isOpenOrSemiOpenFile, isCompletelyOpenFile, passedPawnBlockade, overloadAtCapture, coordinatesSliders, detectAddedPressure, tempoAttack, preparesCastling, connectsRooks, newCaptureThreat,
} from '../explain/positional.js';
import { isKnightOutpost, firstPieceAlongRay } from '../explain/tactics.js';
import { inspectCoachMotifs } from '../explain/puzzler.js';
import { ERROR_LABELS, IMMEDIATE_MOVE_LABELS, PAWN_WEAKNESSES } from './contrast.js';

const VALUES = MATERIAL.values;
const MAX_PLIES = 10;
const CENTER = ['d4', 'e4', 'd5', 'e5'];
const other = (color) => color === 'w' ? 'b' : 'w';
const file = (sq) => sq.charCodeAt(0) - 97;
const rank = (sq) => 8 - Number(sq[1]);
const square = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (8 - r) : null;
const king = (board, color) => board.findPiece({ type: 'k', color })[0];
const capturedSquare = (m) => m.isEnPassant() ? m.to[0] + m.from[1] : m.to;

function legalMove(board, uci) {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci ?? '')) return null;
  try { return board.move(toMoveObj(uci)); } catch { return null; }
}

function lineWith(first, pv) {
  if (!first) return pv ?? [];
  return pv?.[0] === first ? pv : [first];
}

/** Replay a bounded PV while preserving the identity of each starting piece, including promoted pawns. */
export function traceLine(fen, pv) {
  const board = new Chess(fen);
  const identities = new Map(board.board().flat().filter(Boolean).map((p) => [p.square, p.square]));
  const nodes = [];
  let before = board;
  for (const uci of pv.slice(0, MAX_PLIES)) {
    const after = new Chess(before.fen());
    const move = legalMove(after, uci);
    if (!move) break;
    const victim = move.captured ? capturedSquare(move) : null;
    const mover = identities.get(move.from);
    nodes.push({ uci, move, before, after, mover, victim, victimId: identities.get(victim), ply: nodes.length });
    identities.delete(move.from);
    if (victim) identities.delete(victim);
    identities.set(move.to, mover);
    if (move.isKingsideCastle() || move.isQueensideCastle()) {
      const kingside = move.isKingsideCastle();
      const rookHome = (kingside ? 'h' : 'a') + move.from[1];
      identities.set((kingside ? 'f' : 'd') + move.from[1], identities.get(rookHome));
      identities.delete(rookHome);
    }
    before = after;
  }
  return nodes;
}

function promotionGain(move) {
  return move.promotion ? VALUES[move.promotion] - VALUES.p : 0;
}

function exchangeAfter(node) {
  return node.after.attackers(node.move.to, node.after.turn()).length ? exchangeGain(node.after, node.move.to) : 0;
}

/** Account for the price paid on either side of a capture, independently of the line's net result. */
const captureOutcomes = new WeakMap();

// A reciprocal capture on another square can be payment for the trade,
// whether it was already available before `opener` or newly uncovered by `opener` (e.g. Qxc4 vacating b3 for Qxa3).
function crossSquareTrade(before, opener, counter) {
  const victim = counter?.move.captured;
  if (!before || !victim || counter.move.promotion || opener.to === counter.victim
    || !opener.captured || opener.captured === 'p') return false;
  if (counter.before.inCheck() && counter.before.moves().length === 1) return true;
  if (victim === 'p') return false;
  const { color, from } = counter.move;
  const target = counter.before.get(counter.victim);
  if (target?.type !== victim || target.color !== other(color)
    || !counter.before.attackers(counter.victim, color).includes(from)) return false;
  return VALUES[victim] > exchangeAfter(counter);
}

function captureOutcome(nodes, node) {
  if (!node?.victim) return null;
  if (captureOutcomes.has(node)) return captureOutcomes.get(node);
  const { move, ply, mover, victim, victimId } = node;
  const earlier = nodes[ply - 2];
  const previous = nodes[ply - 1];
  const next = nodes[ply + 1];
  const precedingTrade = previous?.victim && previous.mover === victimId && previous.move.to === victim;
  const recaptured = next?.victimId === mover && next.victim === move.to;
  const prior = node.previousCaptures?.[0];
  const historicRecapture = node.previousCaptures?.find((capture) => capture.to === victim)?.captured;
  const previousRecaptured = earlier?.victim && previous?.victimId === earlier.mover
    || previous?.previousCaptures?.some((capture) => capture.to === previous.victim);
  const crossBefore = !precedingTrade && !previousRecaptured && previous?.victim
    && crossSquareTrade(previous.before, previous.move, node);
  const crossHistory = !historicRecapture && prior?.fenBefore && prior.to !== victim
    && crossSquareTrade(new Chess(prior.fenBefore), prior, node);
  const seeCost = exchangeAfter(node);
  const priorCost = precedingTrade || crossBefore ? VALUES[previous.move.captured] : 0;
  const rootCapture = historicRecapture ?? (crossHistory ? prior.captured : undefined);
  const rootCost = VALUES[rootCapture] ?? 0;
  const crossReply = !recaptured && !priorCost && !rootCost && crossSquareTrade(node.before, move, next);
  const replyCost = recaptured || crossReply ? VALUES[move.promotion ? 'p' : next.move.captured] : 0;
  const cost = priorCost + rootCost + (move.promotion && recaptured ? replyCost : Math.max(seeCost, replyCost));
  const capturedValue = VALUES[move.captured];
  const outcome = {
    capturedPiece: NAMES[move.captured], capturedValue,
    recapturedPiece: recaptured ? NAMES[next.move.captured] : null,
    compensation: [
      priorCost && NAMES[previous.move.captured],
      rootCost && NAMES[rootCapture],
      replyCost && NAMES[move.promotion ? 'p' : next.move.captured],
    ].filter(Boolean),
    cost, netGain: capturedValue - cost, seeCost, startPly: priorCost ? previous.ply : ply,
    ...((crossBefore || crossHistory || crossReply) && { crossSquare: true }),
    ...(crossReply && { counterCapturedPiece: NAMES[next.move.captured] }),
    ...(rootCost && { rootCapture, rootCost }),
  };
  captureOutcomes.set(node, outcome);
  return outcome;
}

function pendingCounterCapture(startBoard, endBoard) {
  const mover = endBoard.turn();
  const opp = other(mover);
  let best = 0;
  for (const row of endBoard.board()) {
    for (const cell of row) {
      if (!cell || cell.color !== opp || cell.type === 'k' || cell.type === 'p') continue;
      const now = canCapture(endBoard, cell.square);
      if (now <= best) continue;
      const before = startBoard.get(cell.square);
      const beforeGain = before?.color === opp && before.type === cell.type
        ? canCapture(startBoard, cell.square) : 0;
      if (now > beforeGain) best = now;
    }
  }
  return best;
}

export function settledMaterial(nodes, color) {
  const last = nodes.at(-1);
  if (!last) return 0;
  const balance = nodes.reduce((sum, { move }) => sum + (move.color === color ? 1 : -1)
    * ((VALUES[move.captured] ?? 0) + promotionGain(move)), 0);
  const sameSq = last.move.captured || last.move.promotion ? exchangeAfter(last) : 0;
  const crossSq = last.move.color === color && last.move.captured
    ? pendingCounterCapture(nodes[0].before, last.after) : 0;
  const pending = Math.max(sameSq, crossSq);
  return balance + (last.move.color === color ? -pending : pending);
}

function asTurn(board, color) {
  if (board.turn() === color) return board;
  const fen = board.fen().split(' ');
  fen[1] = color;
  fen[3] = '-';
  return new Chess(fen.join(' '));
}

function mateInOne(board) {
  const san = board.moves().find((move) => move.endsWith('#'));
  if (!san) return null;
  const move = board.move(san);
  board.undo();
  return move.lan;
}

function canCapture(board, victim) {
  const p = board.get(victim);
  if (!p || p.type === 'k') return 0;
  const attacker = other(p.color);
  if (!board.attackers(victim, attacker).length) return 0;
  return exchangeGain(asTurn(board, attacker), victim);
}

// An off-square capture can interrupt an exchange without removing the recapture.
export function hasPendingRecapture(nodes) {
  const capture = nodes.at(-2);
  const reply = nodes.at(-1);
  return Boolean(capture?.move.captured && reply.move.captured && capturedSquare(reply.move) !== capture.move.to
    && canCapture(capture.after, capture.move.to) && canCapture(reply.after, capture.move.to));
}

function everyLegalReply(board, holds) {
  const replies = board.moves({ verbose: true });
  return replies.length > 0 && replies.every((reply) => holds(new Chess(reply.after), reply));
}

// Verify a direct, profitable capture regardless of how the defender answers check.
export function checkingForkCost(board, from, target) {
  const attacker = board.get(from);
  const victim = board.get(target);
  if (!board.inCheck() || !attacker || !victim || victim.color === attacker.color
    || ['p', 'k'].includes(victim.type) || VALUES[victim.type] <= VALUES[attacker.type]
    || !board.attackers(target, attacker.color).includes(from)
    || !board.attackers(king(board, victim.color), attacker.color).includes(from)) return null;
  let cost = 0;
  const proved = everyLegalReply(board, (afterReply, reply) => {
    if (reply.captured || reply.promotion || reply.from === target
      || !legalMove(afterReply, from + target)) return false;
    const recapture = canCapture(afterReply, target);
    if (recapture !== 0 && recapture !== VALUES[attacker.type]
      || pendingCounterCapture(board, afterReply) > recapture) return false;
    cost = Math.max(cost, recapture);
    return true;
  });
  return proved ? cost : null;
}

// The closing move must still work after every reply to the setup.
export function verifiedTrap(start, closure, target) {
  const holds = (board, square) => board.get(square)?.color === board.turn() && canCapture(board, square) > 0
    && everyLegalReply(board, (afterReply, reply) =>
      canCapture(afterReply, reply.from === square ? reply.to : square) > (VALUES[reply.captured] ?? 0));
  if (start === closure) return holds(closure.after, target);
  if (closure.ply !== start.ply + 2) return false;
  return everyLegalReply(start.after, (board, reply) => {
    const square = reply.from === target ? reply.to : target;
    return legalMove(board, closure.move.lan) && holds(board, square);
  });
}

function witnessedCheckingFork(node, add) {
  const { move, after } = node;
  if (move.captured || move.promotion || !after.inCheck()) return;
  const checkedKing = king(after, after.turn());
  for (const victim of after.board().flat()) {
    if (!victim) continue;
    const cost = checkingForkCost(after, move.to, victim.square);
    if (cost === null) continue;
    const target = NAMES[victim.type];
    add('fork', 'tactic', node, [NAMES[move.piece], target, 'king'], [move.to, victim.square, checkedKing], {
      target, targetId: victim.square, otherTarget: 'king', legalReplyFork: true,
      ...(cost && { tradeTerms: { wins: [target], costs: [NAMES[move.piece]] } }),
    }, VALUES[victim.type] - cost);
  }
}

function opponentAttackingMaterial(board, color) {
  const enemy = other(color);
  const count = (type) => board.findPiece({ type, color: enemy }).length;
  const queens = count('q');
  const rooks = count('r');
  return { major: queens + rooks, shieldThreat: queens > 0 || rooks + count('b') + count('n') >= 2 };
}

function gamePhase(board) {
  const pieces = board.board().flat().filter((piece) => piece && 'qrbn'.includes(piece.type));
  return pieces.length <= 3 || !pieces.some(({ type }) => type === 'q') ? 'endgame' : 'middlegame';
}

export function safeMobility(board, from, color) {
  const enemy = other(color);
  return asTurn(board, color).moves({ square: from, verbose: true }).filter((move) => {
    // The turn can be hypothetical while the enemy king is in check.
    if (move.captured === 'k') return false;
    const after = new Chess(move.after);
    const attackers = after.attackers(move.to, enemy);
    return !attackers.some((sq) => after.get(sq)?.type === 'p')
      && (!attackers.length || exchangeGain(after, move.to) <= (VALUES[move.captured] ?? 0));
  }).length;
}

function rayReachesTarget(board, origin, df, dr, color) {
  const next = square(file(origin) + df, rank(origin) + dr);
  const hit = firstPieceAlongRay(board, file(origin), rank(origin), df, dr);
  return Boolean(next && (!hit || hit.piece.color !== color));
}

function sliderLine(board, to, type, color) {
  const aligned = (piece, df, dr) => piece?.piece.color === color
    && RAYS[piece.piece.type]?.some(([f, r]) => f === df && r === dr);
  for (const [df, dr] of RAYS[type]) {
    const ahead = firstPieceAlongRay(board, file(to), rank(to), df, dr);
    const behind = firstPieceAlongRay(board, file(to), rank(to), -df, -dr);
    if (aligned(ahead, df, dr) && rayReachesTarget(board, ahead.square, df, dr, color)) return [to, ahead.square];
    if (aligned(behind, df, dr) && rayReachesTarget(board, to, df, dr, color)) return [behind.square, to];
  }
  return null;
}

/** A positional benefit needs its piece on the board after the immediate reply. */
export function survivesImmediateReply(fenAfter, sq, replyPv = []) {
  const board = typeof fenAfter === 'string' ? new Chess(fenAfter) : fenAfter;
  const piece = board.get(sq);
  if (!piece) return false;
  const first = replyPv[0];
  if (typeof first === 'string' && (first.slice(2, 4) === sq || piece.type === 'p'
    && first[2] === sq[0] && first[1] === sq[1])) {
    const reply = legalMove(new Chess(board.fen()), first);
    if (reply?.captured && capturedSquare(reply) === sq) return false;
  } else if (first?.captured && capturedSquare(first) === sq) return false;
  if (piece.type === 'k' || !board.attackers(sq, board.turn()).length) return true;
  return exchangeGain(board, sq) < VALUES[piece.type];
}

const PROTECTION_FACTS = new Set(['saves_piece', 'defends_piece', 'blocks_attack']);

function lostInReply(nodes, node, targetId) {
  const reply = nodes[node.ply + 1];
  const forcing = nodes.slice(node.ply + 1, node.ply + 6);
  const payoff = forcing.find((step) => step.victimId === targetId);
  if (!payoff) return false;
  const attacker = reply.move.color;
  const setup = forcing.slice(0, payoff.ply - reply.ply);
  const stillOnSquare = payoff.ply <= reply.ply + 2 && !setup.some((step) => step.mover === targetId);
  const forcingSetup = setup.every((step) => step.move.color !== attacker
    || step.before.inCheck() || step.after.inCheck() || step.victimId && step.victimId === nodes[step.ply - 1]?.mover);
  return (stillOnSquare || forcingSetup) && settledMaterial(nodes.slice(reply.ply, payoff.ply + 1), attacker)
    > Math.max(0, settledMaterial(setup, attacker));
}

function leavesPieceAtRisk(nodes, targetId) {
  const root = nodes[0];
  if (!root) return false;
  const { move } = root;
  let square = targetId === root.mover ? move.to : targetId;
  if (move.isKingsideCastle() && targetId === 'h' + move.from[1]) square = 'f' + move.from[1];
  if (move.isQueensideCastle() && targetId === 'a' + move.from[1]) square = 'd' + move.from[1];
  return canCapture(root.after, square) > 0 || lostInReply(nodes, root, targetId);
}

function positionalWitness(id, nodes, node, meta) {
  const reply = nodes[node.ply + 1];
  const anchors = [...new Set(meta.positionSquares ?? [node.move.to])];
  if (!anchors.every((sq) => survivesImmediateReply(node.after, sq, [reply?.move]))) return null;
  if (PROTECTION_FACTS.has(id) && lostInReply(nodes, node, meta.targetId)) return null;
  if (['creates_passer', 'advances_passer'].includes(id) && reply
    && !isPassedPawn(reply.after.board(), file(node.move.to), rank(node.move.to), node.move.color)) return null;
  const nextOwn = nodes[node.ply + 2];
  const returnsHome = nextOwn?.mover === node.mover
    && nextOwn.move.to[1] === (node.move.color === 'w' ? '1' : '8');
  if (id === 'develops_piece' && returnsHome) return null;
  return { ...meta, positionSquares: anchors, ...(meta.develops && returnsHome && { develops: false }) };
}

function createFact(id, domain, branch, pieces, squares, materialDelta, plyDepth, confidence, meta) {
  return { id, domain, branch, pieces, squares: [...new Set(squares.filter(Boolean))], materialDelta, plyDepth, confidence, meta };
}

function rootMoveCause(nodes, node) {
  const root = nodes[0];
  if (node.ply === 2 && !root.before.inCheck() && !root.after.inCheck()) {
    const previous = node.mover === root.mover ? root.move.from + node.uci.slice(2) : node.uci;
    const afterRoot = asTurn(root.after, root.move.color);
    if (legalMove(afterRoot, node.uci) && !legalMove(new Chess(root.before.fen()), previous)) return 'movement';
  }
  if ((root.victim || root.after.inCheck()) && nodes.slice(1, node.ply).every((step) =>
    step.before.inCheck() || step.after.inCheck() || step.victim)
    && (node.victim || node.after.inCheck() || node.before.inCheck())) return 'forcing';
  return null;
}

function collector(facts, line, branch, nodes, prioritizeRoot = false) {
  const causes = prioritizeRoot ? new Map() : null;
  return (id, domain, node, pieces, squares, meta = {}, gain = 0, confidence = 1) => {
    if (causes && node.ply >= 2 && !meta.afterExchange) {
      if (!causes.has(node.ply)) causes.set(node.ply, rootMoveCause(nodes, node));
      const rootCause = id === 'promotion_stoppage' && meta.setupPly === 0 ? 'promotion' : causes.get(node.ply);
      if (!rootCause || (domain === 'positional' && rootCause !== 'movement')) return;
      meta = { ...meta, rootCause };
    }
    if (domain === 'positional' && id !== 'only_legal_move') {
      meta = positionalWitness(id, nodes, node, meta);
      if (!meta) return;
    }
    const capture = captureOutcome(nodes, nodes[meta.capturePly]);
    if (domain === 'tactic' && gain > 0 && !['material_gain', 'exchange_win'].includes(id)
      && capture?.crossSquare && capture.netGain <= 0) return;
    const settledPly = capture && Math.max(meta.settledPly ?? meta.capturePly,
      capture.recapturedPiece || capture.counterCapturedPiece ? meta.capturePly + 1 : meta.capturePly);
    const payoffAfterReply = id === 'fork' && nodes[settledPly + 1]
      ? settledMaterial(nodes.slice(meta.materialStart, settledPly + 2), node.move.color) : undefined;
    const origin = branch === 'allows' && line === 'played' ? 1 : 0;
    const directExchange = ['discovered_attack', 'fork', 'pin', 'skewer'].includes(id) && node.ply <= origin + 2
      && capture?.compensation.length
      && nodes.slice(origin, settledPly + 1).every((step) => step.victim || step.after.inCheck());
    const payoff = nodes[meta.capturePly];
    let tradeEnd = settledPly;
    if (domain === 'trade' && gain > 0 && capture?.compensation.length) {
      while (tradeEnd < 4 && nodes[tradeEnd + 1]?.victim && !nodes[tradeEnd + 1].move.promotion) tradeEnd++;
    }
    const trade = gain > 0 && (directExchange || tradeEnd > settledPly)
      ? nodes.slice(meta.materialStart ?? capture.startPly, tradeEnd + 1) : [];
    const tradeTerms = settledMaterial(trade, node.move.color) > (capture?.rootCost ?? 0)
      ? materialTerms(trade, node.move.color, capture.rootCapture) : null;
    const promotedVictim = capture?.recapturedPiece && payoff.victim === payoff.previousPromotion;
    const exactTrade = tradeTerms?.wins.includes(capture.capturedPiece)
      && (capture.netGain > gain || tradeTerms.wins.length > 1 || tradeEnd > settledPly)
      && tradeTerms.wins.length <= 2
      && tradeTerms.costs.length && tradeTerms.costs.length <= 2;
    facts.push(createFact(id, domain, branch, pieces, squares, gain, node.ply, confidence,
      { line, actor: node.move.color, ...meta, ...(capture && { capture, settledPly }),
        ...(exactTrade && { tradeTerms, tradeEnd }),
        ...(promotedVictim && { promotedVictim: true }),
        ...(payoffAfterReply !== undefined && { payoffAfterReply }), ...(directExchange && { directExchange: true }) }));
  };
}

function terminalMate(nodes, color, score, start, add) {
  const first = nodes[start];
  if (!first) return;
  if (first.after.isStalemate() || first.after.isInsufficientMaterial()) {
    const id = first.after.isStalemate() ? 'stalemate' : 'insufficient_material';
    add(id, 'mate', first, [], [first.move.to]);
    return;
  }
  const terminal = nodes.at(-1);
  if (terminal.move.color === color && terminal.after.isCheckmate()) {
    const motifs = inspectCoachMotifs(nodes, color, start);
    const id = motifs.some((m) => m.tag === 'smotheredMate') ? 'smothered_mate'
      : motifs.some((m) => m.tag === 'backRankMate') ? 'back_rank_mate' : 'forced_mate';
    add(id, 'mate', first, [], [terminal.move.to],
      { mateIn: (terminal.ply - start) / 2 + 1, terminalPly: terminal.ply });
  } else if (Number.isInteger(score?.mate) && score.mate > 1 && nodes.length > start) {
    add('forced_mate', 'mate', first, [], [first.move.to], { mateIn: score.mate, score: true }, 0, 0.98);
  }
}

function captureFacts(nodes, start, add) {
  const node = nodes[start];
  if (!node?.victim || node.move.promotion) return;
  const { move, victim, victimId } = node;
  const capture = captureOutcome(nodes, node);
  // The two sides may exchange material on different squares. The whole-line fact accounts for both captures.
  if (start === 1 && nodes[0].victim && capture.startPly === start) {
    const root = nodes[0];
    const completedTrade = root.previousCaptures?.some(({ to, captured }) =>
      to === root.victim && captured === root.move.captured);
    if (!completedTrade || capture.cost !== 0) return;
  }
  const target = capture.capturedPiece;
  const meta = { target, targetId: victimId, capturePly: start, attacker: NAMES[move.piece] };
  const lineGain = settledMaterial(nodes.slice(capture.startPly), move.color) - (capture.rootCost ?? 0);
  if (capture.netGain > 0 && lineGain > 0) {
    const exchange = target === 'rook' && capture.compensation.length === 1
      && ['bishop', 'knight'].includes(capture.compensation[0]);
    const id = capture.cost === 0 ? 'free_capture' : exchange ? 'exchange_win' : 'favorable_trade';
    add(id, 'trade', node, [target, NAMES[move.piece]], [move.from, victim], meta,
      Math.min(capture.netGain, lineGain));
  } else if (capture.netGain === 0) {
    const id = !capture.crossSquare && (capture.startPly < start || capture.rootCost) && !capture.recapturedPiece
      ? 'clean_recapture' : 'equal_trade';
    if (id === 'clean_recapture' || capture.recapturedPiece || capture.crossSquare) {
      add(id, 'trade', node, [target], [move.from, victim], meta);
    }
  }
}

function materialWindowStart(nodes, start) {
  return start === 1 && nodes[0].victim ? 0 : captureOutcome(nodes, nodes[start])?.startPly ?? start;
}

function recoveryCost(nodes, start) {
  const [first, reply, recovery] = nodes;
  if (start !== 0 || !recovery?.victim || !first.after.inCheck() || reply?.victimId !== first.mover) return undefined;
  return first.previousCaptures?.find(({ to }) => to === recovery.victimId)?.captured;
}

function discoveredRays(nodes, node, color, gain, add) {
  const { before, after, move } = node;
  if (move.isKingsideCastle() || move.isQueensideCastle()) return;
  const enemy = other(color);
  const board = after.board();
  const seen = new Set();
  const unblocked = move.isEnPassant() ? [move.from, node.victim] : [move.from];
  for (const origin of unblocked) for (const [df, dr] of RAYS.q) {
    const rear = firstPieceAlongRay(board, file(origin), rank(origin), -df, -dr);
    if (!rear || rear.piece.color !== color || !RAYS[rear.piece.type]?.some(([f, r]) => f === df && r === dr)) continue;
    const target = firstPieceAlongRay(board, file(origin), rank(origin), df, dr);
    if (!target || target.piece.color !== enemy) continue;
    const oldTarget = before.get(target.square);
    const slider = rear.square;
    const ray = slider + target.square;
    if (!oldTarget || oldTarget.color !== enemy || oldTarget.type !== target.piece.type || slider === move.to
      || before.attackers(target.square, color).includes(slider) || seen.has(ray)) continue;
    seen.add(ray);
    const deliveredCheck = target.piece.type === 'k' && after.inCheck();
    const doubleCheck = deliveredCheck && after.attackers(target.square, color).length > 1;
    let next;
    for (const future of nodes.slice(node.ply + 1, node.ply + 5)) {
      if (future.move.color === color && future.move.from === slider
        && future.victim === target.square && !future.move.promotion
        && VALUES[future.move.captured] > exchangeAfter(future)) {
        next = future;
        break;
      }
      if (future.move.from === target.square || future.victim === target.square || future.move.from === slider
        || !future.after.attackers(target.square, color).includes(slider)) break;
    }
    const winsTarget = Boolean(next);
    if (!winsTarget && !deliveredCheck) continue;
    if (gain <= 0 && (!deliveredCheck || node.ply > 1) && !after.isCheckmate()) continue;
    add(deliveredCheck ? 'discovered_check' : 'discovered_attack', 'tactic', node,
      [NAMES[rear.piece.type], NAMES[target.piece.type]], [slider, origin, target.square],
      { target: NAMES[target.piece.type], targetId: next?.victimId, capturePly: winsTarget ? next.ply : undefined,
        enPassant: move.isEnPassant(), doubleCheck }, winsTarget ? gain : 0);
  }
}

export function cannotBlockSkewer(board, slider, front, rear, payoff) {
  // A queen in front of a rook is a skewer only if no legal move of another piece
  // can block/capture the slider or make the queen capture unprofitable (including checks).
  const type = board.get(front).type;
  const directCapture = new Chess(asTurn(board, other(board.turn())).fen());
  const take = legalMove(directCapture, slider + front);
  if (!take || VALUES[type] <= exchangeGain(directCapture, front)) return false;
  return board.moves({ verbose: true }).filter((m) => m.from !== front).every((m) => {
    const answer = new Chess(m.after);
    // The rear piece may move with check and still be lost in the forced reply.
    if (m.from === rear && answer.inCheck()) {
      return canCapture(answer, m.to) - (VALUES[m.captured] ?? 0) >= payoff;
    }
    if (!answer.attackers(front, answer.turn()).includes(slider)) return false;
    const capture = legalMove(answer, slider + front);
    return capture?.captured === type && VALUES[type] > exchangeGain(answer, front);
  });
}

function rayAndForkFacts(nodes, node, next, gain, add) {
  if (!next?.victim || next.move.promotion || VALUES[next.move.captured] <= exchangeAfter(next)) return;
  const { move, before, after } = node;
  const { color, to } = move;
  // The first reply can win back material taken by the preceding move even when the full line nets nothing.
  const recovers = gain === 0 && node.ply === 1 && nodes[0].victim && after.inCheck()
    && next.move.from === to && captureOutcome(nodes, next)?.cost === 0
    && settledMaterial(nodes.slice(0, next.ply + 2), color) >= 0 && settledMaterial(nodes, color) === 0;
  if (gain <= 0 && !recovers) return;
  const target = NAMES[next.move.captured];
  const meta = { target, targetId: next.victimId, capturePly: next.ply };
  const response = nodes[node.ply + 1];
  // A forked piece may answer check by taking the forker and then be lost to a recapture.
  const winsOnRecapture = after.inCheck() && response?.victimId === node.mover
    && next.victimId === response.mover && captureOutcome(nodes, next)?.netGain > 0;
  const forkTarget = winsOnRecapture ? response.move.from : next.victim;
  const attacks = after.board().flat().filter((p) => p && p.color !== color
    && after.attackers(p.square, color).includes(to));
  const otherTarget = attacks.find((p) => p.square !== forkTarget && p.type === 'k')
    ?? (!winsOnRecapture && attacks.find((p) => p.square !== forkTarget && p.type !== 'p'
      && canCapture(after, p.square) > 0));
  if ((!recovers || otherTarget?.type === 'k') && (winsOnRecapture || next.move.from === to && !canCapture(after, to))
    && next.move.captured !== 'p' && attacks.some((p) => p.square === forkTarget) && otherTarget) {
    add('fork', 'tactic', node, [NAMES[move.piece], target, NAMES[otherTarget.type]],
      [to, forkTarget, otherTarget.square], { ...meta, otherTarget: NAMES[otherTarget.type], winsOnRecapture,
        ...(recovers && { recovers: true }) }, recovers ? VALUES[next.move.captured] : gain);
  }

  if (gain <= 0) return;
  const board = after.board();
  for (const [df, dr] of RAYS[move.promotion ?? move.piece] ?? []) {
    const front = firstPieceAlongRay(board, file(to), rank(to), df, dr);
    if (!front || front.piece.color === color) continue;
    const back = firstPieceAlongRay(board, file(front.square), rank(front.square), df, dr);
    if (!back || back.piece.color === color) continue;
    const reply = nodes[node.ply + 1]?.move;
    const skewerPayoff = reply?.from === front.square && next.move.from === to && next.victim === back.square;
    if (skewerPayoff && !canCapture(after, to) && (front.piece.type === 'k'
      || (VALUES[front.piece.type] > VALUES[back.piece.type]
        && cannotBlockSkewer(after, to, front.square, back.square, VALUES[next.move.captured] - exchangeAfter(next))))) {
      add('skewer', 'tactic', node, [NAMES[front.piece.type], target], [to, front.square, back.square],
        { ...meta, front: NAMES[front.piece.type] }, gain);
      continue;
    }
    const absolute = back.piece.type === 'k';
    if (!absolute && (front.piece.type === 'p' || VALUES[back.piece.type] <= VALUES[front.piece.type])) continue;
    const pinned = asTurn(after, other(color)).moves({ square: front.square, verbose: true });
    if (!absolute && (reply?.from === front.square || !pinned.some((m) => m.to !== to))) continue;
    if (next.move.from !== to || next.victim !== front.square || !canCapture(after, front.square)
      || before.attackers(front.square, color).includes(move.from)) continue;
    add('pin', 'tactic', node, [target, NAMES[back.piece.type]], [to, front.square, back.square],
      { ...meta, anchor: NAMES[back.piece.type], absolute }, gain, absolute ? 1 : 0.85);
  }
}

const MOTIFS = {
  capturingDefender: 'removes_defender', deflection: 'deflection', attraction: 'attraction',
  intermezzo: 'intermezzo', interference: 'interference', xRay: 'x_ray', trappedPiece: 'trapped_piece',
};

function materialTerms(nodes, color, previousCost) {
  const counts = new Map(Object.keys(VALUES).map((type) => [type, 0]));
  if (previousCost) counts.set(previousCost, -1);
  for (const { move } of nodes) {
    if (move.captured) counts.set(move.captured, counts.get(move.captured) + (move.color === color ? 1 : -1));
  }
  const names = (sign) => [...counts].sort(([a], [b]) => VALUES[b] - VALUES[a])
    .flatMap(([type, count]) => Array.from({ length: Math.max(0, sign * count) }, () => NAMES[type]));
  return { wins: names(1), costs: names(-1) };
}

function checkingExchange(nodes, start, materialStart, previousCost, add) {
  const check = nodes[start].after.inCheck() ? nodes[start] : nodes[start + 2];
  if (!check?.after.inCheck() || !nodes[check.ply + 1]) return;
  const color = check.move.color;
  let end = check.ply + 1;
  while (end < check.ply + 4 && nodes[end + 1]
    && (nodes[end + 1].victim || nodes[end + 1].before.inCheck() || nodes[end + 1].after.inCheck())) end++;
  const line = nodes.slice(materialStart, end + 1);
  if (nodes[end].after.inCheck() || nodes[end + 1]?.victim
    || line.some(({ move }) => move.promotion) || exchangeAfter(nodes[end]) > 0) return;
  const local = settledMaterial(line, color);
  if (settledMaterial(nodes.slice(materialStart), color) < local) return;
  const net = local - (VALUES[previousCost] ?? 0);
  const recovery = net === 0 && local >= 3;
  if (net < 3 && !recovery) return;
  if (!recovery && (captureOutcome(nodes, check)?.netGain ?? 0) >= net) return;
  const terms = materialTerms(line, color, recovery ? undefined : previousCost);
  if (terms.wins.length < 1 || terms.wins.length > 2 || terms.costs.length > 2) return;
  if (recovery && (terms.wins.length !== 1 || terms.wins[0] !== NAMES[previousCost] || terms.costs.length)) return;
  const prize = line.find((node) => node.ply >= check.ply && node.move.color === color
    && node.victim && NAMES[node.move.captured] === terms.wins[0]);
  if (!prize || local <= settledMaterial(nodes.slice(materialStart, check.ply), color)) return;
  add('checking_exchange', 'tactic', check, terms.wins, [check.move.to, prize.victim],
    { targetId: prize.victimId, terms, payoffPly: prize.ply, exchangeEnd: end, previousCost, recovery }, net || local);
}

function safePromotion(board, from, color) {
  return asTurn(board, color).moves({ square: from, verbose: true })
    .find((move) => move.promotion && !move.captured
      && VALUES[move.promotion] > exchangeGain(new Chess(move.after), move.to));
}

function promotionThreat(node, add) {
  const { before, after, move } = node;
  if (after.inCheck()) return;
  const { color } = move;
  const penultimate = color === 'w' ? '7' : '2';
  for (const from of after.findPiece({ type: 'p', color })) {
    if (from[1] !== penultimate) continue;
    const threat = safePromotion(after, from, color);
    if (!threat || after.isStalemate()) continue;
    const origin = move.to === from ? move.from : from;
    if (!before.inCheck() && origin[1] === penultimate && safePromotion(before, origin, color)) continue;
    const pawnId = move.to === from ? node.mover : from;
    add('promotion_threat', 'tactic', node, ['pawn'], [from, threat.to], { targetId: pawnId, pawnId, threat: threat.lan });
  }
}

function promotionFacts(nodes, node, start, add) {
  const { move, ply, mover } = node;
  if (!move.promotion) return;
  const recapture = nodes[ply + 1];
  const stopped = recapture?.victimId === mover;
  if (!stopped && (node.after.isCheckmate() || exchangeAfter(node) < VALUES[move.promotion]
    && !nodes.slice(ply + 1).some((n) => n.victimId === mover))) {
    add('pawn_promotion', 'tactic', node, ['pawn', NAMES[move.promotion]], [move.from, move.to],
      { promotedTo: NAMES[move.promotion], targetId: mover, givesCheck: node.after.inCheck() },
      promotionGain(move) - exchangeAfter(node));
  }
  // A pawn that is immediately recaptured can still win the piece used to stop it.
  if (!stopped) return;
  const answer = nodes[ply + 2];
  const recapturesStopper = !node.victim && answer?.victimId === recapture.mover
    && !answer.move.promotion && exchangeAfter(answer) === 0;
  const payoff = recapturesStopper ? answer : node;
  const capture = captureOutcome(nodes, payoff);
  const net = recapturesStopper ? settledMaterial(nodes.slice(ply, ply + 3), move.color) : capture?.netGain ?? 0;
  if (net <= 0) return;
  const setup = nodes[ply - 2];
  const threat = setup && setup.ply >= start && !setup.after.inCheck()
    ? safePromotion(setup.after, move.from, move.color)
    : null;
  const details = { target: capture.capturedPiece, targetId: payoff.victimId, pawnId: mover,
    capturePly: payoff.ply, setupPly: threat ? setup.ply : undefined, promotedTo: NAMES[move.promotion] };
  add('promotion_stoppage', 'tactic', node, ['pawn', capture.capturedPiece], [move.from, payoff.victim], details, net);
}

function tactics(nodes, start, score, add) {
  const first = nodes[start];
  if (!first) return;
  const color = first.move.color;
  const openingCapture = captureOutcome(nodes, first);
  const materialStart = materialWindowStart(nodes, start);
  const previousCost = openingCapture?.rootCapture ?? recoveryCost(nodes, start);
  const gain = settledMaterial(nodes.slice(materialStart), color) - (VALUES[previousCost] ?? 0);
  const addPayoff = (id, domain, node, pieces, squares, meta, delta, confidence) =>
    add(id, domain, node, pieces, squares, { ...meta, materialStart }, delta, confidence);
  terminalMate(nodes, color, score, start, add);
  captureFacts(nodes, start, add);

  checkSequence(nodes, start, add);
  checkingExchange(nodes, start, materialStart, previousCost, addPayoff);
  shelterBreach(first, add);
  const last = nodes.at(-1);
  const unsettled = last.move.color !== color && (last.after.inCheck() || hasPendingRecapture(nodes));
  const materialGain = unsettled ? 0 : gain;
  let largestCapture;
  for (let i = start; i < nodes.length; i += 2) {
    const node = nodes[i];
    const next = nodes[i + 2];
    const { move } = node;
    promotionFacts(nodes, node, start, add);
    discoveredRays(nodes, node, color, materialGain, addPayoff);
    rayAndForkFacts(nodes, node, next, materialGain, addPayoff);
    const kept = (nodes[i + 1] && nodes[i + 1].victimId !== node.mover) || VALUES[move.captured] > exchangeAfter(node);
    if (move.captured && VALUES[move.captured] > (VALUES[largestCapture?.move.captured] ?? 0)
      && !next?.move.promotion && kept) largestCapture = node;
  }
  if (materialGain > 0 && largestCapture && !nodes.slice(start).some((n) => n.move.promotion)) {
    const { move, victim, victimId, ply } = largestCapture;
    const target = NAMES[move.captured];
    const terms = !last.move.captured || exchangeAfter(last) === 0
      ? materialTerms(nodes.slice(materialStart), color, previousCost) : null;
    const exchange = terms?.wins[0] === 'rook' && terms.wins.length === 1 && terms.costs.length === 1
      && ['bishop', 'knight'].includes(terms.costs[0]);
    const lastMaterial = nodes.findLast((node) => node.move.captured || node.move.promotion);
    addPayoff(exchange ? 'exchange_win' : 'material_gain', 'tactic', largestCapture, [target], [move.from, victim],
      { target, targetId: victimId, capturePly: ply, settledPly: lastMaterial.ply, terms,
        namedGain: materialGain >= VALUES[move.captured] }, materialGain);
  }
  if (materialGain >= 2) {
    for (let i = start; i + 2 < nodes.length; i += 2) {
      const [bait, recapture, payoff] = nodes.slice(i, i + 3);
      if (!bait.victim || recapture.victimId !== bait.mover || !payoff.victim || payoff.move.promotion
        || !bait.before.attackers(payoff.victim, recapture.move.color).includes(recapture.move.from)
        || VALUES[payoff.move.captured] <= exchangeAfter(payoff)
        || !overloadAtCapture(bait.before.fen(), bait.uci)) continue;
      const target = NAMES[payoff.move.captured];
      addPayoff('overloaded_defender', 'tactic', bait, [NAMES[recapture.move.piece], target],
        [bait.move.to, recapture.move.from, payoff.victim], {
          defender: NAMES[recapture.move.piece], target, targetId: payoff.victimId, capturePly: payoff.ply,
        }, materialGain, 0.9);
    }
    for (const motif of inspectCoachMotifs(nodes, color, start)) {
      const id = MOTIFS[motif.tag];
      if (!id) continue;
      const node = nodes[motif.ply];
      const payoff = nodes[motif.capturePly];
      if (!payoff?.victim || payoff.move.promotion || VALUES[payoff.move.captured] <= exchangeAfter(payoff)) continue;
      if (id === 'trapped_piece') {
        const escape = nodes[payoff.ply - 1].move;
        const target = escape.to === payoff.victim ? escape.from : payoff.victim;
        if (!verifiedTrap(first, node, target)) continue;
      }
      const target = NAMES[payoff.move.captured];
      addPayoff(id, 'tactic', node, [target], [node.move.from, node.move.to, payoff.victim],
        { ...motif, target, targetId: payoff.victimId }, materialGain, 0.86);
    }
  }
}

function kingZone(board, color) {
  const k = king(board, color);
  if (!k) return [];
  const next = rank(k) + (color === 'w' ? -1 : 1);
  return [-1, 0, 1].map((df) => square(file(k) + df, next)).filter(Boolean);
}

function confinedToBackRank(board, color) {
  const k = king(board, color);
  return k[1] === (color === 'w' ? '1' : '8') && kingZone(board, color)
    .every((sq) => board.get(sq)?.color === color || board.isAttacked(sq, other(color)));
}

function rookSeventhTarget(board, to, color) {
  const enemy = other(color);
  const enemyKing = king(board, enemy);
  const targets = board.board().flat().filter((p) => p?.color === enemy && p.square[1] === to[1]);
  return targets.find((p) => board.attackers(p.square, color).includes(to))?.square
    ?? (confinedToBackRank(board, enemy) && kingZone(board, enemy).some((sq) => board.attackers(sq, color).includes(to))
      ? enemyKing : null);
}

function checkSequence(nodes, start, add) {
  const first = nodes[start];
  if (!first.after.inCheck() || first.after.isCheckmate()) return;
  const { color } = first.move;
  const victimColor = other(color);
  const victimKing = king(first.before, victimColor);
  const beforeCount = first.before.attackers(victimKing, color).length;
  const checks = [];
  for (let i = start; i < Math.min(nodes.length, start + 5); i += 2) {
    const node = nodes[i];
    if (!node.after.inCheck()) break;
    const target = king(node.after, victimColor);
    const attackers = node.after.attackers(target, color);
    const checkingSquare = attackers.includes(node.move.to) ? node.move.to : attackers[0];
    checks.push({ ply: i, square: checkingSquare, piece: NAMES[node.after.get(checkingSquare).type] });
  }
  const next = nodes[start + 1];
  if (checks.length === 1 && first.victim && next?.victimId === first.mover && next.victim === first.move.to) return;
  const checkedKing = king(first.after, victimColor);
  const afterCount = first.after.attackers(checkedKing, color).length;
  const transition = !beforeCount ? 'starts' : afterCount > beforeCount ? 'worsens' : 'continues';
  add('forcing_checks', 'king_safety', first, ['king', ...new Set(checks.map((check) => check.piece))],
    checks.map((check) => check.square), {
      checkPlies: checks.map((check) => check.ply), checkCount: checks.length, checks, transition, victimColor,
    }, 0, 0.95);
}

function shelterBreach(node, add) {
  const { move, before, after, victim } = node;
  const victimColor = other(move.color);
  if (move.captured !== 'p' || !after.inCheck() || !kingZone(before, victimColor).includes(victim)) return;
  const square = king(before, victimColor);
  const home = victimColor === 'w' ? '1' : '8';
  if (square[1] !== home || !opponentAttackingMaterial(before, victimColor).shieldThreat) return;
  add('breaches_king_shelter', 'king_safety', node, [NAMES[move.piece], 'pawn', 'king'], [move.to, victim, square],
    { victimColor, king: square, target: 'pawn', targetId: node.victimId, attacker: NAMES[move.piece],
      transition: before.attackers(square, move.color).length ? 'worsens' : 'starts', capturePly: node.ply });
}

function pawnTarget(targetSquare) {
  const index = file(targetSquare);
  return { targetId: targetSquare, targetSquare,
    region: index === 3 || index === 4 ? 'central' : index < 3 ? 'queenside' : 'kingside' };
}

function blocksChecker(node, square) {
  const { before, move, victim } = node;
  return !victim && move.piece !== 'k' && before.inCheck()
    && before.attackers(king(before, move.color), other(move.color)).includes(square);
}

function attackRelationship(node, target) {
  const { before, after, move } = node;
  const { color, from, to, piece } = move;
  const previous = before.attackers(target.square, color);
  const current = after.attackers(target.square, color);
  if (!current.includes(to) || previous.includes(from)) return null;
  const defenders = after.attackers(target.square, target.color).length;
  const checker = blocksChecker(node, target.square);
  const equal = VALUES[piece] === VALUES[target.type];
  const evidence = { target: NAMES[target.type], targetId: target.square, targetSquare: target.square,
    beforeCount: previous.length, count: current.length, defenders, checker };
  const probe = asTurn(after, color);
  if (!checker && !legalMove(probe, to + target.square)?.captured) return null;
  const gain = checker ? 0 : VALUES[target.type] - exchangeGain(probe, target.square);
  const adds = current.length > previous.length && previous.some((sq) => current.includes(sq));
  if (!checker && adds && (gain > 0 || current.length > defenders)) return { id: 'adds_attacker', meta: evidence };
  if (equal && !move.captured && after.attackers(to, target.color).includes(target.square)) {
    const accepts = legalMove(new Chess(after.fen()), target.square + to);
    if (accepts?.captured === piece && !accepts.promotion) {
      const accepted = new Chess(accepts.after);
      const replies = accepted.moves({ verbose: true }).filter((reply) => reply.captured);
      const recapture = replies.find((reply) => reply.to === to && !reply.promotion
        && settledMaterial(traceLine(after.fen(), [accepts.lan, reply.lan]), color) === 0);
      const punishment = replies.some((reply) => reply.to !== to && VALUES[reply.captured] > VALUES[piece]
        && netCaptureValue(reply) > VALUES[piece]);
      if (recapture && !punishment) {
        return { id: 'offers_trade', meta: { ...evidence, acceptance: accepts.lan, recapture: recapture.lan } };
      }
    }
  }
  if (checker) return null;
  if (equal && defenders) return { id: 'challenges_piece', meta: evidence };
  if (gain <= 0 || gain <= canCapture(before, target.square)) return null;
  return { id: 'attacks_piece', meta: evidence };
}

function shieldFacts(nodes, add, allows) {
  const first = nodes[0];
  const { before, after, move } = first;
  const color = move.color;
  const enemy = other(color);
  const k = king(before, color);
  const cover = kingZone(before, color);
  const home = color === 'w' ? '1' : '8';
  const wing = file(k) >= 5 ? 'kingside' : file(k) <= 2 ? 'queenside' : null;
  if (k[1] !== home || !wing || king(after, color) !== k) return;
  const { major, shieldThreat } = opponentAttackingMaterial(after, color);
  const shield = cover.filter((sq) => before.get(sq)?.type === 'p' && before.get(sq).color === color);
  const remaining = (board) => shield.filter((sq) => board.get(sq)?.type === 'p' && board.get(sq).color === color);
  const recapture = nodes[2];
  const reply = nodes[1];
  if (shieldThreat && shield.includes(move.from) && reply?.victimId === first.mover && recapture?.move.piece === 'p'
    && shield.includes(recapture.move.from) && recapture.victimId === reply.mover && remaining(recapture.after).length <= shield.length - 2) {
    add('shatters_king_shield', 'king_safety', recapture, ['pawn', 'king'],
      [k, move.from, recapture.move.from, recapture.move.to],
      { wing, king: k, enPassant: reply.move.isEnPassant(), shield, attacker: NAMES[reply.move.piece] });
  } else if (shieldThreat && move.piece === 'p' && shield.includes(move.from) && remaining(after).length < shield.length
    && (Math.abs(Number(move.to[1]) - Number(move.from[1])) > 1
      || after.attackers(move.from, enemy).some((sq) => ['q', 'r', 'b'].includes(after.get(sq).type))
      || (reply?.victimId === first.mover && reply.move.color === enemy))) {
    add('weakens_king_shield', 'king_safety', first, ['pawn', 'king'], [k, move.from, move.to], { wing, king: k, shield });
  }
  const backRankCheck = major && nodes.find((n) => n.move.color === enemy && king(n.after, color) === k
    && ['r', 'q'].includes(n.move.piece) && n.move.to[1] === k[1] && n.after.inCheck()
    && n.after.attackers(k, enemy).includes(n.move.to) && confinedToBackRank(n.after, color));
  if (backRankCheck && !confinedToBackRank(before, color)) {
    allows('back_rank_weakness', 'king_safety', backRankCheck, ['king', NAMES[backRankCheck.move.piece]],
      [k, backRankCheck.move.to], { king: k, wing, victimColor: color });
  }
  if (major && confinedToBackRank(before, color) && shield.includes(move.from)
    && !after.isAttacked(move.from, enemy) && !after.get(move.from)
    && Math.abs(file(move.from) - file(k)) <= 1 && !before.inCheck()) {
    add('king_luft', 'king_safety', first, ['king'], [k, move.from], { king: k });
  }

  for (const node of nodes.slice(0, 6)) {
    if (king(node.after, color) !== k) break;
    const targets = [k, ...cover];
    const newlyExposed = targets.flatMap((sq) => node.after.attackers(sq, enemy)
      .filter((origin) => RAYS[node.after.get(origin)?.type] && !before.attackers(sq, enemy).includes(origin)
        && (sq === k || (remaining(node.after).length < shield.length && !remaining(node.after).includes(sq))))
      .map((origin) => ({ origin, sq })));
    if (!newlyExposed.length) continue;
    const { origin, sq } = newlyExposed[0];
    if (nodes[node.ply + 1]?.victim === origin) continue;
    const attacker = NAMES[node.after.get(origin).type];
    const direction = origin[0] === sq[0] ? 'file' : origin[1] === sq[1] ? 'rank' : 'diagonal';
    const report = node.move.color === enemy ? allows : add;
    report('opens_king_line', 'king_safety', node, [attacker, 'king'], [origin, sq, k],
      { attacker, direction, king: k, wing, victimColor: color, checks: sq === k });
    break;
  }
}

function pawnStructure(board, sq, color) {
  const pawns = board.board().flat().filter((p) => p?.type === 'p' && p.color === color);
  const neighbors = pawns.filter((p) => Math.abs(file(p.square) - file(sq)) === 1);
  const support = board.attackers(sq, color).filter((s) => board.get(s).type === 'p');
  const advance = square(file(sq), rank(sq) + (color === 'w' ? -1 : 1));
  return {
    isolated_pawn: !neighbors.length,
    doubled_pawns: pawns.some((p) => p.square !== sq && p.square[0] === sq[0]),
    pawn_chain: support.length > 0,
    backward_pawn: neighbors.length > 0 && !support.length && advance && !board.get(advance)
      && neighbors.every((p) => (rank(p.square) - rank(sq)) * (color === 'w' ? 1 : -1) < 0)
      && board.attackers(advance, other(color)).some((s) => board.get(s).type === 'p'),
  };
}

function replyPositions(line, node) {
  const start = line.indexOf(node);
  const reply = line[start + 1];
  if (!reply) return [node];
  let end = start + 1;
  while (line[end].victim && line[end + 1]?.victim && end < start + 4) end++;
  if (end === start + 4 && line[end + 1]?.victim) return [];
  return line.slice(start, end + 1);
}

function persistsAfterReply(line, node, weakness) {
  const positions = replyPositions(line, node);
  const { to, color } = node.move;
  return positions.length > 1 && positions.every(({ after, victimId }) =>
    victimId !== node.mover && after.get(to)?.type === 'p' && after.get(to)?.color === color
    && pawnStructure(after, to, color)[weakness]);
}

function avoidsPawnWeakness(line, pawn, weakness) {
  const positions = replyPositions(line, line[0]);
  let sq = pawn;
  return positions.length > 0 && positions.every((node) => {
    if (node.victimId === pawn) return false;
    if (node.mover === pawn) sq = node.move.to;
    return node.after.get(sq)?.type === 'p' && node.after.get(sq).color === line[0].move.color
      && !pawnStructure(node.after, sq, line[0].move.color)[weakness];
  });
}

function compareQuietMoves(played, best, add) {
  const actual = played[0];
  const better = best[0];
  const { before, after, move } = better;
  const { piece, color, from, to } = move;
  const enemy = other(color);
  const name = NAMES[piece];
  const place = (id, details, squares = [from, to], pieces = [name], certainty = 0.9) =>
    add(id, 'positional', better, pieces, squares, { piece: name, targetId: better.mover, ...details }, 0, certainty);

  if (move.captured) {
    const next = best[1];
    const defender = next?.victimId === better.mover && next.move.to === to ? next : null;
    const startsABalance = defender && VALUES[move.captured] === VALUES[defender.move.captured];
    if (startsABalance && (actual.move.captured !== move.captured || actual.move.to !== to)
      && settledMaterial(best, color) >= settledMaterial(played, color)) {
      const target = NAMES[move.captured];
      add('simplifies', 'trade', better, [name, target], [from, to],
        { piece: name, target, targetId: better.victimId, capturePly: better.ply });
    }
  }

  const oldKing = king(before, color);
  const newKing = king(after, color);
  if (before.inCheck() && oldKing !== newKing && actual.move.piece === 'k') {
    const kingZonePressure = (board, sq) => {
      let pressure = 0;
      for (const df of [-1, 0, 1]) {
        for (const dr of [-1, 0, 1]) {
          const neighbor = square(file(sq) + df, rank(sq) + dr);
          if (neighbor) pressure += board.attackers(neighbor, enemy).length;
        }
      }
      return pressure;
    };
    if (kingZonePressure(actual.after, actual.move.to) >= kingZonePressure(after, newKing) + 2) {
      place('safer_king_evasion', {}, [oldKing, newKing, actual.move.to], ['king']);
    }
  }
  if (oldKing !== newKing && actual.move.piece === 'k') {
    const escapes = (board) => {
      const kingSquare = king(board, color);
      return [-1, 0, 1].flatMap((df) => [-1, 0, 1].map((dr) => df || dr
        ? square(file(kingSquare) + df, rank(kingSquare) + dr) : null))
        .filter((sq) => sq && board.get(sq)?.color !== color && !board.isAttacked(sq, enemy)).length;
    };
    if (escapes(after) >= escapes(actual.after) + 2) place('king_has_room', {}, [oldKing, newKing, actual.move.to], ['king']);
  }

  const betterBoard = after.board().flat().filter(Boolean);
  const beforeBoard = before.board().flat().filter(Boolean);
  const actualBoard = actual.after.board().flat().filter(Boolean);
  for (const p of betterBoard.filter((cell) => cell.color === color && RAYS[cell.type])) {
    const moved = p.square === to && p.type === piece;
    const origin = moved ? from : p.square;
    const actualSquare = actual.move.from === origin ? actual.move.to : origin;
    const beforePiece = beforeBoard.find((cell) => cell.square === origin && cell.type === p.type);
    const actualPiece = actualBoard.find((cell) => cell.square === actualSquare && cell.type === p.type && cell.color === color);
    if (!beforePiece || !actualPiece || canCapture(after, p.square) >= VALUES[p.type]) continue;
    const bestActivity = safeMobility(after, p.square, color);
    const extra = bestActivity - safeMobility(actual.after, actualPiece.square, color);
    const increase = bestActivity - safeMobility(before, beforePiece.square, color);
    if (extra >= 3 && (increase >= 2 || (moved && actual.move.from === origin))) {
      place(moved ? 'more_active_piece' : 'opens_piece_lines',
        { piece: NAMES[p.type], targetId: origin, extra, increase, actualSquare, positionSquares: [to, p.square] },
        [from, to, p.square], [NAMES[p.type]], 0.88);
    }
  }

  if (['n', 'b', 'q'].includes(piece) && !move.captured && !after.inCheck() && !canCapture(after, to)) {
    const controlled = (board, sq) => CENTER.filter((center) => center === sq || board.attackers(center, color).includes(sq));
    const bestCenter = controlled(after, to);
    const playedCenter = actual.mover === better.mover ? controlled(actual.after, actual.move.to) : controlled(actual.after, from);
    if (bestCenter.length > playedCenter.length && bestCenter.length >= 2
      && (actual.mover === better.mover || !CENTER.some((sq) => actual.after.attackers(sq, color).includes(actual.move.to)))) {
      place('centralizes_piece', { controls: bestCenter.length }, [from, to, ...bestCenter]);
    }
  }

  if (!move.captured && !after.inCheck()) {
    if (preparesCastling(before.fen(), after.fen(), color)
      && !preparesCastling(before.fen(), actual.after.fen(), color)) {
      place('prepares_castling', {}, [from, to, oldKing]);
    }
    if (connectsRooks(before.fen(), after.fen(), color)
      && !connectsRooks(before.fen(), actual.after.fen(), color)) {
      place('connects_rooks', {}, [from, to], ['rook']);
    }
  }

  if (move.captured && actual.move.captured && better.victimId === actual.victimId && actual.move.piece === 'p'
    && move.piece !== 'p' && actual.move.from[0] !== actual.move.to[0]) {
    const prior = pawnStructure(before, actual.move.from, color);
    const result = pawnStructure(actual.after, actual.move.to, color);
    const weakness = ['doubled_pawns', 'isolated_pawn'].find((id) => result[id] && !prior[id]
      && persistsAfterReply(played, actual, id) && avoidsPawnWeakness(best, actual.mover, id));
    if (weakness) place('preserves_pawn_structure', { target: NAMES[move.captured], weakness }, [from, to, actual.move.from]);
  }

  const replies = [played[1], best[1]];
  if (!after.inCheck() && replies[0] && replies[1]
    && replies[0].move.piece === 'p' && replies[0].move.captured && replies[0].victimId
    && replies[0].victimId !== replies[1].victimId
    && VALUES[replies[0].move.captured] > exchangeAfter(replies[0])
    && settledMaterial(best, color) > settledMaterial(played, color)) {
    const victimId = replies[0].victimId;
    const squareAfterBest = better.mover === victimId ? to : victimId;
    const stillThreatened = after.moves({ verbose: true }).some((reply) => reply.piece === 'p'
      && reply.captured && capturedSquare(reply) === squareAfterBest
      && VALUES[reply.captured] > exchangeGain(new Chess(reply.after), reply.to));
    if (!stillThreatened) {
      const lost = NAMES[replies[0].move.captured];
      place('avoids_pawn_capture', { target: lost, targetId: victimId, squareAfterBest },
        [from, to, replies[0].victim], [name, lost]);
    }
  }

  if (piece === 'n' && actual.mover === better.mover && !canCapture(after, to)) {
    const actualSquare = actual.move.to;
    const bestMoves = safeMobility(after, to, color);
    const extra = bestMoves - safeMobility(actual.after, actualSquare, color);
    if (extra >= 2) {
      place('more_active_piece', { extra, increase: bestMoves - safeMobility(before, from, color), actualSquare });
    }
  }

  if (piece === 'p' && !move.captured && !move.promotion && !canCapture(after, to)) {
    const enemyPawns = betterBoard.filter((cell) => cell.color === enemy && cell.type === 'p');
    const challenged = enemyPawns.find((cell) => after.attackers(cell.square, color).includes(to)
      && !actual.after.attackers(cell.square, color).some((origin) => actual.after.get(origin)?.type === 'p'));
    if (challenged) place('challenges_pawn', pawnTarget(challenged.square), [from, to, challenged.square], ['pawn']);
    const defender = betterBoard.find((cell) => cell.color === color && ['n', 'b'].includes(cell.type)
      && after.attackers(cell.square, color).includes(to)
      && !actual.after.attackers(cell.square, color).some((origin) => actual.after.get(origin)?.type === 'p'));
    if (defender) place('backs_piece_with_pawn', { target: NAMES[defender.type], targetId: defender.square, positionSquares: [to, defender.square] },
      [from, to, defender.square], ['pawn', NAMES[defender.type]]);
  }

  if (piece === 'p' && !move.captured && !move.promotion && canCapture(after, to) <= 1) {
    const alliedAttacks = (board, sq) => CENTER.filter((center) =>
      center === sq || board.attackers(center, color).includes(sq));
    const controls = alliedAttacks(after, to);
    const prev = alliedAttacks(before, from);
    const playedSquares = actual.move.piece === 'p' ? alliedAttacks(actual.after, actual.move.to) : [];
    if (controls.length > prev.length && controls.length > playedSquares.length) {
      place('central_pawn', { occupies: CENTER.includes(to) }, [from, to, ...controls], ['pawn']);
    }
  }

  if (!move.captured && !after.inCheck() && !canCapture(after, to)) {
    // Distinguish a genuine new threat of profitable capture from simple geometric contact.
    const targets = betterBoard.filter((cell) => cell.color === enemy && cell.type !== 'k'
      && (cell.type !== 'p' || piece !== 'p'));
    for (const target of targets) {
      const attack = attackRelationship(better, target);
      if (!attack || attack.id === 'offers_trade' || actual.after.attackers(target.square, color).length >= attack.meta.count) continue;
      place(attack.id, attack.meta, [from, to, target.square], [name, NAMES[target.type]]);
    }
  }
}

function positionalFacts(nodes, ply, add) {
  const node = nodes[0];
  const { move, before, after, mover } = node;
  const { from, to, color, piece } = move;
  const name = NAMES[piece];
  const opposing = other(color);
  const ready = (id, meta = {}, squares = [from, to], pieces = [name], certainty = 1) =>
    add(id, 'positional', node, pieces, squares, { piece: name, targetId: mover, ...meta }, 0, certainty);
  const oldBoard = before.board();
  const newBoard = after.board();
  const oldTargets = new Map(oldBoard.flat().filter((p) => p && p.color !== color).map((p) => [p.square, p]));
  const safe = !canCapture(after, to);
  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    const kingside = move.isKingsideCastle();
    const rookSquare = (kingside ? 'f' : 'd') + to[1];
    add('castles', 'king_safety', node, ['king', 'rook'], [from, to],
      { wing: kingside ? 'kingside' : 'queenside', rookSquare,
        rookReady: survivesImmediateReply(after, rookSquare, [nodes[1]?.move]) });
  }
  if (before.inCheck()) {
    const checker = before.attackers(king(before, color), opposing);
    const method = checker.includes(node.victim) ? 'capture' : piece === 'k' ? 'evade' : 'block';
    add('check_evasion', 'king_safety', node, [name], [from, to, ...checker],
      { method, piece: name, checker: method === 'capture' ? NAMES[move.captured] : undefined });
  }
  const homeRank = from[1] === (color === 'w' ? '1' : '8');
  const homeSquare = homeRank && ((piece === 'n' && ['b', 'g'].includes(from[0]))
    || (piece === 'b' && ['c', 'f'].includes(from[0])));
  if (['n', 'b'].includes(piece) && (ply <= 20 ? homeRank : homeSquare) && safe) {
    const sideFile = { c: 'b', f: 'g' }[from[0]];
    const [second, third] = color === 'w' ? ['2', '3'] : ['7', '6'];
    const fianchetto = piece === 'b' && homeRank && ply <= 20 && to === sideFile + second
      && after.get(sideFile + third)?.type === 'p' && after.get(sideFile + third)?.color === color;
    ready('develops_piece', fianchetto ? { fianchetto } : {});
  }
  if (safe && (ply <= 28 || piece === 'p') && CENTER.some((sq) => sq === to
    || (after.attackers(sq, color).includes(to) && !before.attackers(sq, color).includes(from)))) {
    ready('center_control', { occupies: CENTER.includes(to) });
  }
  if (piece === 'p' && !move.promotion) {
    const fianchettoMap = color === 'w'
      ? { b2: ['b3', 'c1'], g2: ['g3', 'f1'] }
      : { b7: ['b6', 'c8'], g7: ['g6', 'f8'] };
    const fian = fianchettoMap[from];
    if (fian && to === fian[0] && before.get(fian[1])?.type === 'b' && before.get(fian[1])?.color === color) {
      ready('prepares_fianchetto', { positionSquares: [to, fian[1]] });
    }
    const structureBefore = pawnStructure(before, from, color);
    const structureAfter = pawnStructure(after, to, color);
    for (const id of Object.keys(structureAfter)) {
      if (structureAfter[id] && !structureBefore[id]
        && (!PAWN_WEAKNESSES.has(id) || persistsAfterReply(nodes, node, id))) {
        const support = id === 'pawn_chain' && after.attackers(to, color).find((sq) => after.get(sq)?.type === 'p');
        ready(id, support ? { positionSquares: [to, support] } : {});
      }
    }
    const advanced = color === 'w' ? Number(to[1]) >= 5 : Number(to[1]) <= 4;
    const endgame = gamePhase(before) === 'endgame';
    if (createsPassedPawn(oldBoard, newBoard, move)) ready('creates_passer', { transition: 'starts', advanced, endgame });
    else if (isPassedPawn(oldBoard, file(from), rank(from), color)) ready('advances_passer', { transition: 'continues', advanced, endgame });
    const challenged = [...oldTargets.values()].find((p) => p.type === 'p'
      && after.attackers(p.square, color).includes(to) && !before.attackers(p.square, color).includes(from)
      && (CENTER.includes(p.square) || before.attackers(p.square, opposing).some((sq) => before.get(sq).type === 'p')));
    if (challenged && !move.captured) ready('pawn_break', pawnTarget(challenged.square), [from, to, challenged.square]);
  }
  if (piece === 'r' && safe && isOpenOrSemiOpenFile(newBoard, file(to), color)
    && (file(to) !== file(from) || !isOpenOrSemiOpenFile(oldBoard, file(from), color))) {
    ready('rook_file', { open: isCompletelyOpenFile(newBoard, file(to)) });
  }
  if (piece === 'r' && safe && to[1] === (color === 'w' ? '7' : '2') && from[1] !== to[1]) {
    const targetSquare = rookSeventhTarget(after, to, color);
    if (targetSquare) ready('rook_seventh', { targetSquare }, [from, to, targetSquare]);
  }
  if (piece === 'n' && safe && isKnightOutpost(newBoard, move)) ready('knight_outpost');
  const blockade = passedPawnBlockade(move, after);
  if (blockade) {
    const pRank = Number(blockade.pawn[1]);
    const enemyAdvanced = opposing === 'w' ? pRank >= 4 : pRank <= 5;
    const enemyNearPromo = opposing === 'w' ? pRank >= 6 : pRank <= 3;
    const endgame = gamePhase(before) === 'endgame';
    if ((enemyAdvanced || endgame) && (piece !== 'q' || enemyNearPromo)) {
      ready('blockades_passer', { targetId: blockade.pawn }, [to, blockade.pawn]);
    }
  }
  if (piece === 'k' && !before.inCheck() && !move.isKingsideCastle() && !move.isQueensideCastle()
    && gamePhase(before) === 'endgame') {
    const distance = (sq) => Math.abs(file(sq) - 3.5) + Math.abs(rank(sq) - 3.5);
    if (distance(to) < distance(from)) ready('activates_king');
  }

  const reply = nodes[1];
  const tempo = tempoAttack(before.fen(), node.uci, reply?.uci);
  if (tempo) {
    ready('gains_tempo', { target: tempo.piece, targetId: tempo.square, develops: tempo.develops },
      [from, to, tempo.square, reply.move.to], [name, tempo.piece]);
  }
  if (safe && !move.captured && !after.inCheck() && RAYS[piece]) {
    const line = sliderLine(newBoard, to, piece, color);
    if (line && coordinatesSliders(before.fen(), node.uci)) {
      ready('coordinates_sliders', { ray: line, positionSquares: line }, line);
    }
  }
  if (safe && !move.captured && !after.inCheck()) {
    const pressure = detectAddedPressure(before.fen(), node.uci);
    if (pressure && !blocksChecker(node, pressure.targetSq)) {
      const atRisk = canCapture(after, pressure.targetSq);
      const targetSquare = pressure.targetSq;
      const beforeCount = before.attackers(targetSquare, color).length;
      const count = after.attackers(targetSquare, color).length;
      const evidence = { target: pressure.piece, targetId: targetSquare, targetSquare, beforeCount, count,
        transition: beforeCount ? 'worsens' : 'starts' };
      if (pressure.pinned && atRisk > 0) {
        ready('pressure_on_pin', evidence,
          [from, to, pressure.targetSq], [name, pressure.piece]);
      } else if (atRisk > 0 && atRisk > canCapture(before, pressure.targetSq)) {
        ready('builds_pressure', evidence,
          [from, to, pressure.targetSq], [name, pressure.piece], 0.9);
      }
    }
  }
  const pawnOffer = !safe && piece === 'p' && !move.captured && !move.promotion && reply?.victimId === mover
    && exchangeAfter(reply) === 0 && tempoAttack(reply.after.fen(), nodes[2]?.uci, nodes[3]?.uci)?.square === reply.move.to;
  for (const p of oldTargets.values()) {
    if (p.type === 'k' || p.square === node.victim || p.type === 'p' && piece === 'p') continue;
    if (!safe) {
      // A pawn can create an immediate threat even when the reply accepts the offer.
      const threat = pawnOffer && attackRelationship(node, p);
      if (threat && ['attacks_piece', 'adds_attacker'].includes(threat.id)) {
        add('pawn_offer_with_attack', 'tactic', node, ['pawn', NAMES[p.type]], [from, to, p.square],
          { target: NAMES[p.type], targetId: p.square });
      }
      continue;
    }
    const attack = attackRelationship(node, p);
    if (attack) {
      const kicks = piece === 'p' && reply?.mover === p.square && !reply.move.captured;
      if (attack.id === 'offers_trade') {
        add(attack.id, 'trade', node, [name, NAMES[p.type]], [from, to, p.square], { ...attack.meta, piece: name });
      } else ready(kicks && attack.id === 'attacks_piece' ? 'kicks_piece' : attack.id, attack.meta,
        [from, to, p.square], [name, NAMES[p.type]]);
    }
  }
  const neighbors = new Set(before.attackers(from, color));
  if (safe && !move.captured && !before.inCheck() && ['n', 'b', 'r'].includes(piece) && ply > 18) {
    const increase = safeMobility(after, to, color) - safeMobility(before, from, color);
    if (increase >= 5) ready('improves_mobility', { increase }, [from, to], [name], 0.9);
  }
  if (piece !== 'p' && piece !== 'k' && safe && !move.captured && !before.inCheck() && ply > 12
    && (rank(to) - rank(from)) * (color === 'w' ? 1 : -1) > 0 && canCapture(before, from) === 0) {
    const drop = safeMobility(before, from, color) - safeMobility(after, to, color);
    if (drop >= 3) ready('passive_retreat', { drop }, [from, to], [name], 0.82);
  }
  // Look only at pieces touched by the move's actual attacks/defences or at the mover itself.
  for (const p of oldBoard.flat()) {
    if (!p || p.color !== color || p.type === 'k') continue;
    const destination = p.square === from ? to : p.square;
    const defends = after.attackers(destination, color).includes(to);
    const beforeAttackers = before.attackers(p.square, opposing);
    const removedAttacker = move.captured && beforeAttackers.includes(node.victim);
    const cutsAttack = beforeAttackers.some((sq) => !after.attackers(destination, opposing).includes(sq));
    if (destination !== to && removedAttacker && !defends) continue;
    if (destination === to && removedAttacker && beforeAttackers.every((sq) => sq === node.victim)) continue;
    if (destination !== to && !defends && !cutsAttack && !neighbors.has(p.square) && !move.captured) continue;
    const risk = canCapture(before, p.square);
    if (risk > 0 && canCapture(after, destination) === 0
      && (reply?.victimId !== mover || exchangeAfter(reply) > 0 || !canCapture(reply.after, destination))) {
      const id = destination === to ? 'saves_piece' : cutsAttack && !move.captured ? 'blocks_attack' : 'defends_piece';
      const [attackerSquare] = beforeAttackers;
      const threat = beforeAttackers.length === 1 ? { piece: NAMES[before.get(attackerSquare).type], square: attackerSquare } : undefined;
      ready(id, { target: NAMES[p.type], targetId: p.square, risk, threat, positionSquares: [destination] },
        [from, to, p.square], [NAMES[p.type]]);
    }
  }
}

function immediateThreats(nodes, add) {
  const [node, reply] = nodes;
  if (!reply?.victim || reply.move.promotion || reply.victim === node.move.to && node.move.captured
    || VALUES[reply.move.captured] <= exchangeAfter(reply)) return;
  const { move, before, after } = node;
  const target = NAMES[reply.move.captured];
  const previous = before.get(reply.victim);
  const hanging = previous?.color === move.color && previous.type === reply.move.captured ? canCapture(before, reply.victim) : 0;
  const gain = settledMaterial(nodes.slice(materialWindowStart(nodes, 1)), reply.move.color);
  if (gain <= 0) return;
  const meta = { target, targetId: reply.victimId, capturePly: 1 };
  const delta = Math.min(gain, captureOutcome(nodes, reply).netGain);
  if (delta <= 0) return;
  if (hanging && reply.victim !== move.to && previous.type !== 'p') {
    add('ignored_hanging_threat', 'tactic', reply, [target], [reply.victim, reply.move.from], meta, delta);
  } else if (reply.victim === move.to && !move.captured) {
    add('hanging_piece', 'tactic', reply, [target], [reply.victim, reply.move.from], meta, delta);
  } else if (!hanging && reply.victim !== move.to
    && before.attackers(reply.victim, move.color).includes(move.from)
    && !after.attackers(reply.victim, move.color).includes(move.to)) {
    add('abandoned_defender', 'tactic', reply, [NAMES[move.piece], target], [move.from, reply.victim],
      { ...meta, defender: NAMES[move.piece] }, delta);
  }
}

function kingCaptureSkewer(node, add) {
  if (!node?.victim || node.move.promotion || node.move.piece === 'p') return;
  const { move, after } = node;
  const defender = after.turn();
  const from = king(after, defender);
  if (!after.attackers(move.to, defender).includes(from)) return;
  const acceptance = legalMove(new Chess(after.fen()), from + move.to);
  if (!acceptance?.captured) return;
  const accepted = new Chess(acceptance.after);
  const investment = VALUES[acceptance.captured] - VALUES[move.captured];
  if (investment <= 0) return;
  for (const check of accepted.moves({ verbose: true })) {
    if (!RAYS[check.piece] || check.captured || !check.san.endsWith('+')) continue;
    const checked = new Chess(check.after);
    const ray = checked.board();
    for (const [df, dr] of RAYS[check.piece]) {
      const front = firstPieceAlongRay(ray, file(check.to), rank(check.to), df, dr);
      if (front?.square !== acceptance.to) continue;
      const back = firstPieceAlongRay(ray, file(front.square), rank(front.square), df, dr);
      if (back?.piece.color !== defender || !(VALUES[back.piece.type] > investment)) continue;
      const replies = checked.moves({ verbose: true });
      if (!replies.length || !replies.every((reply) => {
        const board = new Chess(reply.after);
        const take = legalMove(board, check.to + back.square);
        return take?.captured === back.piece.type
          && VALUES[take.captured] - exchangeGain(board, take.to) > investment;
      })) continue;
      add('king_capture_skewer', 'tactic', node, [NAMES[move.piece], NAMES[check.piece], NAMES[back.piece.type]],
        [move.to, check.to, back.square], {
          piece: NAMES[move.piece], attacker: NAMES[check.piece], target: NAMES[back.piece.type],
          targetId: back.square, acceptance: acceptance.lan, checkingMove: check.lan,
        });
      return;
    }
  }
}

function followUpFacts(line, add) {
  const first = line[0];
  const node = line[2];
  if (!node || first.move.color !== node.move.color || node.before.inCheck()) return;
  const { before, after, move } = node;
  const { color, from, to, piece } = move;
  const name = NAMES[piece];
  const follow = (id, effect, squares, details = {}) => add(id, 'positional', node, [name], squares,
    { piece: name, effect, targetId: node.mover, ...details }, 0, 0.9);
  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    follow('castles', 'castle', [from, to], { wing: move.isKingsideCastle() ? 'kingside' : 'queenside' });
  }
  if (move.captured || move.promotion || canCapture(after, to)) return;
  if (piece === 'p' && createsPassedPawn(before.board(), after.board(), move)) {
    follow('creates_passer', 'create_passer', [from, to], { transition: 'starts' });
  } else if (piece === 'p' && isPassedPawn(before.board(), file(from), rank(from), color)) {
    follow('advances_passer', 'advance_passer', [from, to], { transition: 'continues' });
  }
  if (piece === 'r' && file(from) !== file(to) && isCompletelyOpenFile(after.board(), file(to))) {
    follow('rook_file', 'rook_open_file', [from, to]);
  }
  if (['n', 'b'].includes(piece) && from[1] === (color === 'w' ? '1' : '8')
    && CENTER.some((sq) => after.attackers(sq, color).includes(to))) {
    follow('develops_piece', 'develop_to_center', [from, to]);
  }
  if (after.inCheck()) return;
  if (piece === 'p' && !move.captured) {
    const enemyPawn = after.board().flat().find((p) => p?.type === 'p' && p.color !== color
      && after.attackers(p.square, color).includes(to) && !before.attackers(p.square, color).includes(from));
    if (enemyPawn) follow('pawn_break', 'challenge_pawn', [from, to, enemyPawn.square], pawnTarget(enemyPawn.square));
  }
  const tempo = tempoAttack(before.fen(), node.uci, line[3]?.uci);
  const targetOnBoard = tempo && first.after.get(tempo.square);
  if (tempo && targetOnBoard?.color === other(color) && NAMES[targetOnBoard.type] === tempo.piece) {
    add('gains_tempo', 'positional', node, [name, tempo.piece], [from, to, tempo.square],
      { piece: name, target: tempo.piece, targetId: tempo.square, effect: 'tempo_attack' }, 0, 0.9);
  }
}

function witnessedLineOpening(nodes, facts, add) {
  const [played, , slider] = nodes;
  if (!slider || slider.mover === played.mover || !RAYS[slider.move.piece]) return;
  const { from, to, piece, color } = slider.move;
  const cleared = played.move.from;
  const df = Math.sign(file(to) - file(from));
  const dr = Math.sign(rank(to) - rank(from));
  const distance = Math.max(Math.abs(file(to) - file(from)), Math.abs(rank(to) - rank(from)));
  const step = Math.max(Math.abs(file(cleared) - file(from)), Math.abs(rank(cleared) - rank(from)));
  if (step === 0 || step >= distance || square(file(from) + step * df, rank(from) + step * dr) !== cleared
    || rootMoveCause(nodes, slider) !== 'movement') return;

  const checks = slider.after.inCheck();
  const blocks = slider.before.inCheck() && !slider.victim && !canCapture(slider.after, to);
  const winsCapture = captureOutcome(nodes, slider)?.netGain > 0;
  const tactics = facts.some((fact) => fact.branch === 'played' && fact.plyDepth === 2
    && ['pin', 'fork', 'skewer'].includes(fact.id));
  if (!checks && !blocks && !winsCapture && !tactics) {
    if (canCapture(slider.after, to)) return;
    const attacks = slider.after.board().flat().some((target) => target && target.color !== color && target.type !== 'k'
      && attackRelationship(slider, target)?.id === 'attacks_piece');
    if (!attacks && !mateInOne(asTurn(slider.after, color))?.startsWith(to)) return;
  }

  if (!facts.some((fact) => fact.id === 'sound_sacrifice') && played.after.board().flat().some((p) => {
    if (!p || p.color !== color || p.type === 'k' || canCapture(played.after, p.square) < VALUES[p.type]) return false;
    const origin = p.square === played.move.to ? cleared : p.square;
    return canCapture(played.before, origin) < VALUES[p.type];
  })) return;

  const name = NAMES[piece];
  add('opens_piece_lines', 'positional', played, [name], [cleared, from, to],
    { piece: name, sliderFrom: from, sliderTo: to, checks, positionSquares: [from] });
}

function settledExchange(nodes, start, add) {
  const opener = nodes[start];
  const color = opener.move.color;
  const first = opener.victim ? start : start + 1;
  const capture = nodes[first];
  const recapture = nodes[first + 1];
  if (!capture?.victim || recapture?.victimId !== capture.mover
    || (first !== start && capture.victimId !== opener.mover)) return;
  let end = first + 1;
  while (nodes[end + 1]?.victim) end++;
  const final = nodes[end];
  const reply = nodes[end + 1];
  if (end - first >= 4 || !reply || final.after.inCheck() || exchangeAfter(final) > 0) return;
  const exchange = nodes.slice(first, end + 1);
  if (exchange.some(({ move }) => move.promotion)) return;
  const evidence = { afterExchange: true, exchangeStart: first, exchangeEnd: end, settledPly: end, actor: color };
  const beforeBoard = opener.before.board();
  const settled = final.after.board();
  const replied = reply.after.board();
  for (const sq of final.after.findPiece({ type: 'p', color })) {
    const origin = nodes.slice(start, end + 1).findLast((n) => n.move.to === sq)?.mover ?? sq;
    if (opener.before.get(origin)?.type !== 'p' || reply.after.get(sq)?.color !== color
      || isPassedPawn(beforeBoard, file(origin), rank(origin), color)
      || !isPassedPawn(settled, file(sq), rank(sq), color)
      || !isPassedPawn(replied, file(sq), rank(sq), color)
      || (reply.move.color === color && !survivesImmediateReply(reply.after, sq, [nodes[end + 2]?.move]))) continue;
    add('creates_passer', 'positional', final, ['pawn'], [sq], { ...evidence, pawnSquare: sq, pawnOrigin: origin,
      targetId: origin, transition: 'starts', positionSquares: [sq] });
  }
  if (capture.move.captured !== recapture.move.captured || exchange.length < 3) return;
  const materialStart = Math.min(first, materialWindowStart(nodes, start));
  const net = settledMaterial(nodes.slice(materialStart, end + 1), color);
  if (net < 0 || settledMaterial(nodes.slice(materialStart, end + 2), color) < net) return;
  const pawn = exchange.slice(2).find((node) => node.move.color === color && node.move.captured === 'p'
    && (net > 0 || (color === 'w' ? Number(node.victimId[1]) <= 3 : Number(node.victimId[1]) >= 6)));
  if (!pawn) return;
  add('exchange_pawn', 'trade', final, [NAMES[capture.move.captured], 'pawn'], [capture.move.to, pawn.victim],
    { ...evidence, traded: NAMES[capture.move.captured], pawnFile: pawn.victimId[0],
      target: 'pawn', targetId: pawn.victimId, capturePly: pawn.ply }, net);
}

function mateThreat(nodes, add) {
  const node = nodes[0];
  const { before, after, move } = node;
  if (!after.inCheck() && !after.isInsufficientMaterial()) {
    // A threat is a legal mate if the opponent could pass. It is not a forced mate.
    const threat = mateInOne(asTurn(after, move.color));
    if (threat && !after.isStalemate() && !mateInOne(before)) add('mate_threat', 'mate', node, ['king'], [move.to], { threat });
  }
}

function preventsMate(nodes, add) {
  const node = nodes[0];
  if (node.before.inCheck()) return;
  const enemy = other(node.move.color);
  const threat = mateInOne(asTurn(node.before, enemy));
  if (threat && !mateInOne(node.after)) {
    add('prevents_mate', 'mate', node, ['king'], [node.move.to, threat.slice(2, 4)], { threat, actor: enemy });
  }
}

function soundSacrifice(nodes, args, add) {
  const [node, reply] = nodes;
  if (args.label !== 'brilliant' || (args.playedScore?.mate ?? 0) < 0 || (args.playedScore?.cp ?? 0) < -75) return;
  if (reply?.victim && !reply.move.promotion && (reply.victimId === node.mover || !canCapture(node.before, reply.victim))) {
    const spent = VALUES[reply.move.captured] - (VALUES[node.move.captured] ?? 0)
      - promotionGain(node.move) - exchangeAfter(reply);
    if (spent > 0) {
      const piece = NAMES[reply.move.captured];
      add('sound_sacrifice', 'trade', node, [piece], [node.move.from, node.move.to, reply.victim],
        { piece, capturePly: 1, targetId: reply.victimId }, -spent, 0.95);
      return;
    }
  }
  const offered = canCapture(node.after, node.move.to) - (VALUES[node.move.captured] ?? 0);
  if (offered >= 1 && !node.move.promotion && !canCapture(node.before, node.move.from)) {
    const piece = NAMES[node.move.piece];
    add('sound_sacrifice', 'trade', node, [piece], [node.move.from, node.move.to],
      { piece, targetId: node.mover, offered: true }, -offered, 0.9);
  }
}

/**
 * @typedef {Object} ChessFact
 * @property {string} id
 * @property {'mate'|'tactic'|'trade'|'king_safety'|'positional'|'opening'} domain
 * @property {'played'|'allows'|'misses'|'prevents'} branch
 * @property {string[]} pieces
 * @property {string[]} squares
 * @property {number} materialDelta Settled gain for the fact's beneficiary, in pawns.
 * @property {number} plyDepth Zero-based index in the witness line.
 * @property {number} confidence
 * @property {Object} meta Structured witness, including line and actor.
 *   Capture facts include meta.capture with captured value, compensation cost and net capture gain.
 */
function extractMoveConcepts(nodes, start, ply, score, add) {
  if (!nodes[start]) return;
  const line = nodes.slice(start);
  positionalFacts(line, ply, add);
  tactics(nodes, start, score, add);
  settledExchange(nodes, start, add);
  mateThreat(line, add);
  promotionThreat(nodes[start], add);
  followUpFacts(line, add);
}

export function extractFacts(args) {
  const { fenBefore, fenAfter, uci, bestUci, bestPv, replyUci, replyPv, label, openingName } = args;
  const facts = [];
  const comparison = [];
  const lines = { played: [], best: [] };
  let materialComparison;
  if (!fenBefore && !fenAfter) return { facts, comparison, lines };
  const ply = args.ply ?? 20;
  const responseLine = replyUci || replyPv?.length ? lineWith(replyUci, replyPv)
    : bestPv?.[0] === uci ? bestPv.slice(1) : [];
  const played = fenBefore && uci ? traceLine(fenBefore, [uci, ...responseLine]) : [];
  lines.played = played;
  const bestLine = args.bestScore?.mate > 0 && bestPv?.length ? bestPv : lineWith(bestUci, bestPv);
  const comparable = Boolean(fenBefore && bestLine[0] && bestLine[0] !== uci);
  const best = comparable ? traceLine(fenBefore, bestLine) : [];
  lines.best = best;
  if (args.previousCaptures?.length) {
    for (const [root] of [played, best]) if (root) root.previousCaptures = args.previousCaptures;
  }
  if (args.prevUci?.length === 5) {
    for (const root of [played[0], best[0]]) {
      if (root?.move.captured === args.prevUci[4]) root.previousPromotion = args.prevUci.slice(2, 4);
    }
  }
  if (played.length) {
    const own = collector(facts, 'played', 'played', played, IMMEDIATE_MOVE_LABELS.has(label));
    const allowed = collector(facts, 'played', 'allows', played);
    if (label === 'book') {
      positionalFacts(played, ply, own);
      own('opening', 'opening', played[0], [], [played[0].move.to], { openingName: openingName || null });
      return { facts, comparison, lines };
    }
    if (label === 'forced') {
      own('only_legal_move', 'positional', played[0], [], [played[0].move.to]);
    }
    extractMoveConcepts(played, 0, ply, bestUci === uci ? args.bestScore ?? args.playedScore : args.playedScore, own);
    const [root] = played;
    if (IMMEDIATE_MOVE_LABELS.has(label) && facts.some((fact) => fact.plyDepth === 0 && PROTECTION_FACTS.has(fact.id))) {
      const threat = newCaptureThreat(root.before, root.after, root.move);
      if (threat) own('builds_pressure', 'positional', root, [threat.target],
        [root.move.to, threat.targetId], threat);
    }
    if (IMMEDIATE_MOVE_LABELS.has(label) && root.victim && !root.move.promotion) {
      own('captures_piece', 'trade', root, [NAMES[root.move.captured]], [root.move.from, root.victim],
        { target: NAMES[root.move.captured], targetId: root.victimId, capturePly: 0 });
    }
    if (IMMEDIATE_MOVE_LABELS.has(label) && !facts.some(({ id, plyDepth }) => id === 'fork' && plyDepth === 0)) {
      witnessedCheckingFork(played[0], own);
    }
    if (args.repeatedPosition && !played[0].after.isGameOver()) {
      own('repetition_draw', 'mate', played[0], [], [played[0].move.to]);
    }
    extractMoveConcepts(played, 1, ply + 1, args.replyScore, allowed);
    immediateThreats(played, allowed);
    if (ERROR_LABELS.has(label)) kingCaptureSkewer(played[1], allowed);
    shieldFacts(played, own, allowed);
    if (['best', 'great', 'brilliant'].includes(label)) {
      const prevented = collector(facts, 'played', 'prevents', played);
      preventsMate(played, prevented);
      for (const fact of facts.filter((f) => f.branch === 'played'
        && ['saves_piece', 'defends_piece', 'blocks_attack'].includes(f.id) && f.meta.risk >= 3)) {
        prevented('prevents_material_loss', 'tactic', played[0], fact.pieces, fact.squares,
          { target: fact.meta.target, targetId: fact.meta.targetId, threat: fact.meta.threat, action: fact.id }, fact.meta.risk);
      }
    }
    soundSacrifice(played, args, own);
    if (IMMEDIATE_MOVE_LABELS.has(label)) witnessedLineOpening(played, facts, own);
  } else if (fenAfter && !fenBefore) {
    lines.reply = traceLine(fenAfter, lineWith(replyUci, replyPv));
    extractMoveConcepts(lines.reply, 0, ply + 1, args.replyScore, collector(facts, 'reply', 'allows', lines.reply));
  }
  if (best.length) {
    for (const fact of facts) {
      if (fact.branch === 'played' && PAWN_WEAKNESSES.has(fact.id)) {
        fact.meta.avoidedByBest = avoidsPawnWeakness(best, fact.meta.targetId, fact.id);
      }
    }
    const missed = collector(facts, 'best', 'misses', best);
    extractMoveConcepts(best, 0, ply, args.bestScore, missed);
    for (const fact of facts) {
      if (fact.branch === 'misses' && PROTECTION_FACTS.has(fact.id)) {
        fact.meta.playedRisk = leavesPieceAtRisk(played, fact.meta.targetId);
      }
    }
    if (played.length && ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(label)) {
      compareQuietMoves(played, best, missed);
    }
    if (ERROR_LABELS.has(label) && played[0]) {
      const { color } = played[0].move;
      materialComparison = { played: settledMaterial(played, color), best: settledMaterial(best, color) };
    }
    if (ERROR_LABELS.has(label) && played[0]?.victimId && played[0].victimId === best[0].victimId
      && played[0].move.piece !== best[0].move.piece) {
      const { move } = best[0];
      missed('changes_capturer', 'positional', best[0], [NAMES[move.piece], NAMES[move.captured]], [move.from, move.to],
        { piece: NAMES[move.piece], target: NAMES[move.captured], targetId: best[0].victimId });
    }
    const shared = collector(comparison, 'best', 'allows', best);
    extractMoveConcepts(best, 1, ply + 1, args.bestScore?.mate < 0 ? { mate: -args.bestScore.mate } : null, shared);
    immediateThreats(best, shared);
    // Compare the immediate attack independently of how each continuation resolves.
    const bestReply = best[1];
    if (bestReply && bestReply.uci === played[1]?.uci) {
      for (const fact of facts) {
        if (fact.branch !== 'allows' || fact.plyDepth !== 1 || !['attacks_piece', 'adds_attacker'].includes(fact.id)) continue;
        const square = fact.meta.targetSquare;
        const target = bestReply.after.get(square);
        const { color, to } = bestReply.move;
        if (target?.color !== other(color) || NAMES[target.type] !== fact.meta.target
          || bestReply.after.attackers(square, color).length < fact.meta.count) continue;
        if (legalMove(asTurn(bestReply.after, color), to + square)?.captured) fact.meta.sharedReplyAttack = true;
      }
    }
    if (ERROR_LABELS.has(label)) kingCaptureSkewer(best[1], shared);
    shieldFacts(best, collector(comparison, 'best', 'played', best), shared);
  }
  if (ERROR_LABELS.has(label) && best.length) {
    for (const node of played) {
      if (node.victim && node.move.color === played[0].move.color) {
        node.captureCost = captureOutcome(played, node).cost;
      }
    }
  }
  return { facts, comparison, lines, materialComparison };
}
