// Analysis pipeline, independent of how the engine is run (browser workers or Node processes).
import { Chess } from '../vendor/chess.js';
import { classifyPlies } from './classify.js';
import { countLabels, popupCounters } from './counters.js';
import { gameAccuracy } from './accuracy.js';
import { markKeyMoments } from './keymoments.js';
import { blocksAttackOn, coordinatesBeforeEqualTrade, detectDiscoveredAttack, detectFork, detectPinOrSkewer, explainMoveDebug, pressuresPinnedPiece } from './explain.js';
import { detectFreeCapture, winsThroughDelayedDiscovery } from './explain/tactics.js';
import { exchangeGain } from './exchange.js';
import { positionKey } from './position.js';
import { negate } from './winprob.js';
import { BOOK_MAX_PLY, CONFIG_VERSION, ENGINE, MATERIAL, MATE_VERIFICATION, PRESSURE_VERIFICATION } from './config.js';

/** Material balance in pawns from `color`'s point of view ('w' or 'b'). */
export function materialBalance(fen, color) {
  let total = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = MATERIAL.values[ch.toLowerCase()];
    if (v === undefined) continue;
    total += (ch === ch.toUpperCase() ? 1 : -1) * v;
  }
  return color === 'w' ? total : -total;
}

/**
 * Follow an engine line from `fen` and return `color`'s material balance at the first quiet
 * point: after at least the first reply, where the next move in the line is not a capture
 * (so an exchange in progress is counted whole). Gives up at MATERIAL.plies half-moves and
 * uses the balance there; deeper parts of a fixed-node line are too unreliable.
 */
export function settledBalance(fen, pv, color) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, MATERIAL.plies);
  for (let k = 0; k < moves.length; k++) {
    try { chess.move({ from: moves[k].slice(0, 2), to: moves[k].slice(2, 4), promotion: moves[k][4] }); }
    catch { break; }
    const next = moves[k + 1];
    const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
    if (k >= 1 && !nextIsCapture) break;
  }
  return materialBalance(chess.fen(), color);
}

/**
 * Follow an engine line up to MATERIAL.plies half-moves and return `color`'s material balance
 * at the *last* quiet point (where the next move is not a capture). Unlike settledBalance,
 * this sees 2-move tactical forks/pins where the capture happens after a quiet reply.
 */
function deepQuietBalance(fen, pv, color) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, MATERIAL.plies);
  let lastQuiet = materialBalance(fen, color);
  for (let k = 0; k < moves.length; k++) {
    try { chess.move({ from: moves[k].slice(0, 2), to: moves[k].slice(2, 4), promotion: moves[k][4] }); }
    catch { break; }
    const next = moves[k + 1];
    const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
    if (!nextIsCapture) lastQuiet = materialBalance(chess.fen(), color);
  }
  return lastQuiet;
}

/**
 * True if the opponent's best reply creates a fork (the moved piece simultaneously attacks
 * >= 2 non-pawn pieces, or gives check while attacking a non-pawn piece). Catches tactical
 * refutations like 27.b3 -> 27...Bf5 even when Stockfish's PV is truncated by a hash hit.
 */
function isForkReply(fenAfter, replyUci) {
  if (!fenAfter || !replyUci) return false;
  try {
    const chess = new Chess(fenAfter);
    const m = chess.move({ from: replyUci.slice(0, 2), to: replyUci.slice(2, 4), promotion: replyUci[4] });
    if (!m) return false;
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const targets = probe.moves({ square: m.to, verbose: true }).filter((x) => x.captured && x.captured !== 'p');
    return targets.length + (chess.inCheck() ? 1 : 0) >= 2;
  } catch { return false; }
}

/** The most the opponent (to move in `chess`) can win by capturing one of `color`'s pieces (not pawns or king). */
function mostEnPrise(chess, color) {
  const targets = new Set();
  for (const m of chess.moves({ verbose: true })) {
    if (m.captured && m.captured !== 'p' && m.captured !== 'k') targets.add(m.to);
  }
  let most = 0;
  for (const sq of targets) {
    const piece = chess.get(sq);
    if (piece && piece.color === color) most = Math.max(most, exchangeGain(chess, sq));
  }
  return most;
}

/**
 * How much material (pawns) the mover has just offered: the most the opponent can win by
 * capturing any of the mover's pieces (not pawns or king), minus what the move itself captured.
 */
export function sacrificedMaterial(fenAfter, moverColor, capturedValue) {
  return mostEnPrise(new Chess(fenAfter), moverColor) - capturedValue;
}

/** A one-pawn remainder can come from a pawn recapturing after an equal piece swap. */
function onlyPawnAtRiskAfterEqualExchange(chess, color) {
  let pawnAtRisk = false;
  for (const take of chess.moves({ verbose: true })) {
    if (!take.captured || take.color === color || MATERIAL.values[take.captured] <= MATERIAL.values.p) continue;
    const after = new Chess(take.after);
    const gain = MATERIAL.values[take.captured] - exchangeGain(after, take.to);
    if (gain <= 0) continue;
    if (gain !== MATERIAL.values.p || MATERIAL.values[take.piece] !== MATERIAL.values[take.captured]) return false;
    if (!after.moves({ verbose: true }).some((reply) => reply.to === take.to && reply.piece === 'p' && reply.captured)) {
      return false;
    }
    pawnAtRisk = true;
  }
  return pawnAtRisk;
}

/**
 * The sacrifice the move itself makes. A piece that was already en prise before the move is not a
 * new offer, so only the increase counts, unless the piece en prise is the one that just moved
 * (it moved from one attacked square to another). In check, use unchanged attack and defense
 * relationships for pieces the evasion leaves in place.
 */
export function newSacrifice(fenBefore, fenAfter, move, capturedValue) {
  const promotionCredit = move.promotion ? MATERIAL.values[move.promotion] - MATERIAL.values.p : 0;
  const after = sacrificedMaterial(fenAfter, move.color, capturedValue);
  if (after <= promotionCredit) return 0;
  if (capturedValue === 0 && after === MATERIAL.values.p
    && onlyPawnAtRiskAfterEqualExchange(new Chess(fenAfter), move.color)) return 0;
  const before = new Chess(fenBefore);
  let already = 0;
  if (!before.inCheck()) {
    const f = fenBefore.split(' ');
    f[1] = f[1] === 'w' ? 'b' : 'w';
    f[3] = '-';
    already = mostEnPrise(new Chess(f.join(' ')), move.color);
  } else {
    const afterChess = new Chess(fenAfter);
    const opp = move.color === 'w' ? 'b' : 'w';
    for (const m of afterChess.moves({ verbose: true })) {
      if (!m.captured || m.captured === 'p' || m.captured === 'k' || m.to === move.to) continue;
      const sq = m.to;
      if (before.get(sq)?.color !== move.color) continue;
      const afterDefenders = afterChess.attackers(sq, move.color);
      const lostDefender = before.attackers(sq, move.color).some((d) => !afterDefenders.includes(d));
      const beforeAtt = before.attackers(sq, opp);
      const newAttacker = afterChess.attackers(sq, opp).some((a) => !beforeAtt.includes(a));
      if (!lostDefender && !newAttacker && beforeAtt.length) {
        already = Math.max(already, exchangeGain(afterChess, sq) - capturedValue);
      }
    }
  }
  if (after > already) return Math.max(0, after - already - promotionCredit);
  const chess = new Chess(fenAfter);
  const moved = exchangeGain(chess, move.to) - capturedValue;
  return moved >= after ? after - promotionCredit : 0;
}

function canProbeMissedMate(p) {
  if (p.book || p.terminal || p.legalMoves === 1 || !p.best?.uci || p.best.uci === p.uci) return false;
  const best = p.best.score?.cp;
  const played = p.played?.cp;
  if (!Number.isFinite(best) || !Number.isFinite(played)
    || best < MATE_VERIFICATION.minBestCp || played > MATE_VERIFICATION.maxPlayedCp
    || best - played < MATE_VERIFICATION.minDropCp) return false;
  try {
    const chess = new Chess(p.fenBefore);
    chess.move(p.best.uci);
    return chess.inCheck();
  } catch { return false; }
}

function lineEndsInMate(fen, line) {
  if (!(line?.score?.mate > 0) || line.pv?.[0] !== line.uci) return false;
  try {
    const chess = new Chess(fen);
    const attacker = chess.turn();
    for (const move of line.pv) chess.move(move);
    return chess.isCheckmate() && chess.turn() !== attacker;
  } catch { return false; }
}

/** Recheck severe drops when a promising check might have hidden a forced mate. */
export async function verifyMissedMates(input, evaluate) {
  const candidates = input.filter(canProbeMissedMate);
  if (!candidates.length) return input;
  const fens = [...new Set(candidates.flatMap((ply) => [ply.fenBefore, ply.fenAfter]))];
  const deeper = await evaluate(fens, () => {}, { nodes: MATE_VERIFICATION.nodes });
  const confirmed = new Map();
  for (const ply of candidates) {
    const reply = deeper.get(ply.fenAfter)?.[0];
    const mate = deeper.get(ply.fenBefore)?.find((line) => line.uci === ply.best.uci);
    if (!Number.isFinite(reply?.score?.cp) || reply.score.cp < -MATE_VERIFICATION.maxPlayedCp
      || !lineEndsInMate(ply.fenBefore, mate)) continue;
    confirmed.set(ply, mate);
  }
  return confirmed.size ? input.map((ply) => confirmed.has(ply)
    ? { ...ply, verifiedMissedMate: confirmed.get(ply) } : ply) : input;
}

/** Recheck close recommendations when the played move adds pressure to a pinned piece. */
export async function verifyPinnedPressure(input, evaluate) {
  const { nodes, maxShallowDropCp, maxShallowLeadCp, minDeepLeadCp } = PRESSURE_VERIFICATION;
  const candidates = input.filter((p) => {
    if (p.book || p.terminal || p.legalMoves === 1 || p.captured || p.best?.uci === p.uci) return false;
    const best = p.best?.score?.cp;
    const second = p.second?.score?.cp;
    const played = p.played?.cp;
    return Number.isFinite(best) && Number.isFinite(second) && Number.isFinite(played)
      && best - second <= maxShallowLeadCp && best > played && best - played <= maxShallowDropCp
      && pressuresPinnedPiece(p.fenBefore, p.uci);
  });
  if (!candidates.length) return input;
  const fens = [...new Set(candidates.flatMap((p) => [p.fenBefore, p.fenAfter]))];
  const deeper = await evaluate(fens, () => {}, { nodes });
  const confirmed = new Map();
  for (const p of candidates) {
    const before = deeper.get(p.fenBefore);
    const after = deeper.get(p.fenAfter);
    const reply = after?.[0];
    const alternative = before?.find((line) => line.uci !== p.uci);
    if (!Number.isFinite(reply?.score?.cp) || !Number.isFinite(alternative?.score?.cp)
      || -reply.score.cp < alternative.score.cp + minDeepLeadCp || reply.pv?.[0] !== reply.uci) continue;
    const played = { uci: p.uci, score: negate(reply.score), pv: [p.uci, ...reply.pv] };
    const resolved = new Map([[p.fenBefore, [played, alternative]], [p.fenAfter, after]]);
    confirmed.set(p, classificationInput([p], resolved)[0]);
  }
  return confirmed.size ? input.map((p) => confirmed.get(p) ?? p) : input;
}

/** Replay SAN moves; record what classification needs for each ply. */
export function preparePlies(sans, book) {
  const chess = new Chess();
  let currentOpening = null;
  return sans.map((san, i) => {
    const fenBefore = chess.fen();
    const legalMoves = chess.moves().length;
    const m = chess.move(san);
    const fenAfter = chess.fen();
    const key = positionKey(fenAfter);
    const isBook = Object.hasOwn(book, key);
    const rawOpening = isBook && typeof book[key] === 'string' ? book[key].trim() : '';
    if (rawOpening) currentOpening = rawOpening.replace(/^[A-E]\d{2}\s+/, '');
    return {
      ply: i + 1,
      color: m.color === 'w' ? 'white' : 'black',
      san: m.san,
      uci: m.from + m.to + (m.promotion || ''),
      to: m.to,
      captured: Boolean(m.captured),
      capturedPiece: m.captured ?? null,
      legalMoves,
      book: isBook,
      bookOpening: isBook ? currentOpening : null,
      fenBefore,
      fenAfter,
      repeatedPosition: chess.isThreefoldRepetition(),
      terminal: chess.isCheckmate() ? 'mate' : (chess.isStalemate() || chess.isInsufficientMaterial()) ? 'draw' : null,
      sacrifice: (chess.isGameOver() || (isBook && i < BOOK_MAX_PLY)) ? 0 : newSacrifice(fenBefore, fenAfter, m, m.captured ? MATERIAL.values[m.captured] : 0),
    };
  });
}

/**
 * Positions the engine must search: the position before every non-book, non-forced move
 * (best and 2nd-best) and the position after it (score of the played move). Book moves
 * need nothing for the counters.
 */
export function positionsToSearch(prepared) {
  const fens = new Set();
  prepared.forEach((p, i) => {
    if ((p.book && i < BOOK_MAX_PLY) || p.legalMoves === 1) return;
    fens.add(p.fenBefore);
    if (!p.terminal) fens.add(p.fenAfter);
  });
  return [...fens];
}

function savesPawnByOfferingEqualTrade(p, best, second, reply) {
  if (p.captured || p.sacrifice !== 0 || p.uci !== best?.uci || !second?.uci
    || reply?.slice(2, 4) !== p.to) return false;
  try {
    const block = blocksAttackOn(p.fenBefore, p.uci);
    if (block?.piece !== 'pawn') return false;
    const after = new Chess(p.fenAfter);
    if (exchangeGain(after, block.target) !== 0
      || !onlyPawnAtRiskAfterEqualExchange(after, p.color === 'white' ? 'w' : 'b')) return false;

    const alternative = new Chess(p.fenBefore);
    alternative.move(second.uci);
    return alternative.get(block.target)?.type === 'p' && exchangeGain(alternative, block.target) > 0;
  } catch { return false; }
}

/** Everything the classifier needs per ply. Independent of thresholds, so it can be reused. */
export function classificationInput(prepared, evals) {
  return prepared.map((p) => {
    const before = evals.get(p.fenBefore);
    const after = evals.get(p.fenAfter);
    const me = p.color === 'white' ? 'w' : 'b';
    const base = materialBalance(p.fenBefore, me);
    return {
      ...p,
      best: before?.[0],
      second: before?.[1],
      reply: after?.[0]?.uci ?? null,
      replyScore: after?.[0]?.score ?? null,
      replyPv: after?.[0]?.pv ?? null,
      allowsMate: Boolean(after?.[0]?.score && 'mate' in after[0].score && after[0].score.mate > 0),
      allowsFork: isForkReply(p.fenAfter, after?.[0]?.uci ?? null),
      savesPawnByTrade: savesPawnByOfferingEqualTrade(p, before?.[0], before?.[1], after?.[0]?.uci),
      coordinatesBeforeTrade: coordinatesBeforeEqualTrade(p.fenBefore, p.uci, before?.[0]?.pv),
      // material the mover ends up with vs. before the move, after the opponent's best reply line
      playedMaterial: after ? settledBalance(p.fenAfter, after[0].pv, me) - base
        : materialBalance(p.fenAfter, me) - base,
      deepMaterial: after ? deepQuietBalance(p.fenAfter, after[0].pv, me) - base
        : materialBalance(p.fenAfter, me) - base,
      played: p.terminal === 'mate' ? { mate: 1 }
        : p.terminal === 'draw' ? { cp: 0 }
        : after ? negate(after[0].score) : undefined,
    };
  });
}

function previousCaptures(input, index) {
  const captures = [];
  for (let i = index - 1; input[i]?.capturedPiece; i -= 2) {
    const capture = input[i];
    captures.push({ to: capture.to, captured: capture.capturedPiece,
      ...(i === index - 1 && { fenBefore: capture.fenBefore }) });
    // A checking capture that was itself recaptured can interrupt an exchange on another square.
    const interruption = input[i - 1];
    if (!interruption?.capturedPiece || !interruption.san.endsWith('+') || interruption.to !== capture.to) break;
  }
  return captures;
}

/** evals: Map fen -> [{uci, score, pv}, ...] (MultiPV lines, side-to-move POV). */
export function buildReview(prepared, evals, params) {
  return labelPlies(classificationInput(prepared, evals), params);
}

function uciToSan(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m ? m.san : null;
  } catch { return null; }
}

export function labelPlies(input, params, { openingName = null, lazyExplanations = false } = {}) {
  const labels = classifyPlies(input, params);
  const plies = input.map((p, i) => {
    const isTop = Boolean(p.best && p.uci === p.best.uci);
    const moverScore = isTop ? p.best.score : p.played;
    const evalAfter = moverScore ? (p.color === 'white' ? moverScore : negate(moverScore)) : null;
    const bestUci = p.best ? p.best.uci : null;
    const replyUci = p.reply ?? null;
    const material = p.deepMaterial ?? p.playedMaterial ?? 0;
    const tacticalError = labels[i].label === 'blunder'
      || (labels[i].label === 'mistake' && (material < -1 || Boolean(p.allowsMate)
        || Boolean(labels[i].losesQueenAfterEvasion) || Boolean(labels[i].exposesSkewer || labels[i].exposesQueen || labels[i].discoveredQueenLoss)
        || Boolean(replyUci && (detectFork(p.fenAfter, replyUci) || detectPinOrSkewer(p.fenAfter, replyUci) || detectDiscoveredAttack(p.fenAfter, replyUci)
          || (p.replyPv?.[0] === replyUci && winsThroughDelayedDiscovery(p.fenAfter, p.replyPv))
          || (material === -1 && detectFreeCapture(p.fenAfter, replyUci, { includePawns: true, allowTrade: false }))))));
    return {
      ply: p.ply, color: p.color, san: p.san, uci: p.uci,
      from: p.uci.slice(0, 2), to: p.to,
      best: bestUci,
      bestSan: bestUci ? (isTop ? p.san : uciToSan(p.fenBefore, bestUci)) : null,
      reply: replyUci,
      replySan: replyUci ? uciToSan(p.fenAfter, replyUci) : null,
      tacticalError,
      evalAfter,
      label: labels[i].label,
      loss: round(labels[i].loss),
      gap: round(labels[i].gap),
    };
  });
  const keys = markKeyMoments(plies, params);
  return plies.map((p, i) => {
    const bestPv = (input[i].verifiedMissedMate ?? input[i].best)?.pv ?? null;
    const replyPv = input[i].replyPv ?? null;
    // The two searches can return different lengths for the same forcing line.
    const matchingChecks = bestPv?.[0] === p.uci && p.replySan?.endsWith('+')
      && replyPv?.length > 0 && replyPv.length < 5 && bestPv.length > replyPv.length + 1
      && replyPv.every((move, ply) => move === bestPv[ply + 1]);
    const explainArgs = {
      ply: p.ply,
      label: p.label, san: p.san, uci: p.uci, color: p.color,
      keyMoment: keys[i], tacticalError: p.tacticalError, exposesSkewer: labels[i].exposesSkewer, exposesQueen: labels[i].exposesQueen,
      discoveredQueenLoss: labels[i].discoveredQueenLoss,
      fenBefore: input[i].fenBefore, fenAfter: input[i].fenAfter,
      repeatedPosition: input[i].repeatedPosition,
      bestUci: p.best, bestScore: (input[i].verifiedMissedMate ?? input[i].best)?.score ?? null,
      bestPv,
      playedScore: input[i].played ?? null,
      secondScore: input[i].second?.score ?? null,
      replyUci: p.reply, replyScore: input[i].replyScore ?? null,
      replyPv: matchingChecks ? bestPv.slice(1, 6) : replyPv,
      prevLabel: i > 0 ? plies[i - 1].label : null,
      prevUci: i > 0 ? plies[i - 1].uci : null,
      prevCaptured: i > 0 ? Boolean(input[i - 1].captured) : false,
      previousCaptures: previousCaptures(input, i),
      openingName: input[i].bookOpening ?? (input[i].book ? null : openingName),
    };
    if (lazyExplanations) return { ...p, keyMoment: keys[i], explanation: null, explainBranch: null, explainArgs };
    const explained = explainMoveDebug(explainArgs, { includeVisuals: true });
    return { ...p, keyMoment: keys[i], explanation: explained.text, explainBranch: explained.primary?.branch ?? null,
      coachVisuals: explained.visuals, coachHint: explained.bestPreview };
  });
}

function round(x) { return Math.round(x * 1e4) / 1e4; }

/**
 * @param {{sans:string[], book:object, evaluate:(fens:string[], onDone:(n:number)=>void)=>Promise<Map>,
 *          onProgress?:(done:number,total:number)=>void}} args
 */
/**
 * @param ratings  {white, black} on chess.com's scale (see chessComRating); missing means refRating.
 */
export async function analyzeGame({
  sans, book, evaluate, ratings = {}, openingName = null, onProgress = () => {},
  lazyExplanations = false, verifyDeep = true,
}) {
  const prepared = preparePlies(sans, book);
  const fens = positionsToSearch(prepared);
  onProgress(0, fens.length);
  const evals = await evaluate(fens, (done) => onProgress(done, fens.length));
  const input = classificationInput(prepared, evals).map((p) => ({ ...p, rating: ratings[p.color] }));
  // Optional deeper verification passes (skipped in live browser UI so 100% finishes immediately).
  const checked = verifyDeep
    ? await verifyMissedMates(await verifyPinnedPressure(input, evaluate).catch(() => input), evaluate).catch(() => input)
    : input;
  const plies = labelPlies(checked, undefined, { openingName, lazyExplanations });
  const accuracy = gameAccuracy(plies);
  const summary = {};
  for (const color of ['white', 'black']) {
    const counts = countLabels(plies.filter((p) => p.color === color).map((p) => p.label));
    summary[color] = { counts, popup: popupCounters(counts), accuracy: accuracy[color] };
  }
  return { configVersion: CONFIG_VERSION, engine: { ...ENGINE }, positions: fens.length, plies, summary };
}

/**
 * Evaluate and classify a single live variation move (the last move in `sans`).
 * Only searches the last move's before/after positions (~100-200 ms when `fenBefore` is cached).
 */
export async function evaluateVariationMove({ sans, book, evaluate, ratings = {}, lazyExplanations = false }) {
  if (!Array.isArray(sans) || !sans.length) return null;
  const prepared = preparePlies(sans, book);
  if (!prepared.length) return null;
  const last = prepared[prepared.length - 1];
  const fens = last.terminal ? [last.fenBefore] : [last.fenBefore, last.fenAfter];
  const evals = await evaluate(fens, () => {});
  const input = classificationInput([last], evals).map((p) => ({ ...p, rating: ratings[p.color] }));
  const [ply] = labelPlies(input, undefined, { lazyExplanations });
  return ply || null;
}
