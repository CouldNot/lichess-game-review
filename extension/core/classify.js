import { Chess } from '../vendor/chess.js';
// Deterministic move classification. Pure function of the game's moves and engine output.
import { CLASSIFY } from './config.js';
import { detectFork, exposesPieceToWinningSkewer, exposesQueenToDiscoveredAttack, exposesQueenToFreeCapture } from './explain.js';
import { moveOnBoard } from './explain/board.js';
import { detectFreeCapture } from './explain/tactics.js';
import { ladderMateInLine } from './ladder.js';
import { queenLossAfterEvasion } from './evasion.js';
import { expectedPoints as epOf, negate, mapScore } from './winprob.js';

const ERRORS = new Set(['mistake', 'blunder', 'miss']);

function bucketOf(ep, b) {
  return ep >= b.winning ? 2 : ep >= b.equal ? 1 : 0;
}

/** Expected points can hide a concrete material loss when the position is already lost. */
export function exposedSkewerMistake(p, label) {
  return (label === 'excellent' || label === 'good') && p.best?.score?.cp < 0 && p.played?.cp < p.best.score.cp
    && exposesPieceToWinningSkewer({
      fenBefore: p.fenBefore, fenAfter: p.fenAfter, uci: p.uci,
      bestUci: p.best.uci, bestPv: p.best.pv, replyUci: p.reply, replyPv: p.replyPv,
    });
}

export function freeQueenMistake(p, label) {
  return ['excellent', 'good', 'inaccuracy'].includes(label) && p.best?.score?.cp < 0
    && (p.played?.mate < 0 || p.played?.cp < p.best.score.cp)
    && exposesQueenToFreeCapture({
      fenBefore: p.fenBefore, fenAfter: p.fenAfter, uci: p.uci, bestUci: p.best.uci, replyUci: p.reply,
    });
}

export function discoveredQueenMistake(p, label) {
  return ['excellent', 'good', 'inaccuracy'].includes(label) && p.best?.score?.cp < 0
    && p.played?.cp < p.best.score.cp
    && exposesQueenToDiscoveredAttack({
      fenBefore: p.fenBefore, fenAfter: p.fenAfter, uci: p.uci,
      bestUci: p.best.uci, bestPv: p.best.pv, replyUci: p.reply, replyPv: p.replyPv,
    });
}

function freePieceMistake(p, label) {
  if (!['excellent', 'good', 'inaccuracy'].includes(label) || !(p.deepMaterial <= -3)) return false;
  const drops = (p.played?.mate < 0 && !(p.best?.score?.mate < 0))
    || (Number.isFinite(p.best?.score?.cp) && Number.isFinite(p.played?.cp) && p.played.cp <= p.best.score.cp - 150);
  if (!drops) return false;
  const options = { allowTrade: false };
  if (!detectFreeCapture(p.fenAfter, p.reply, options)) return false;
  const alternative = moveOnBoard(p.fenBefore, p.best.uci);
  return Boolean(alternative && !detectFreeCapture(alternative.after, p.reply, options)
    && !detectFreeCapture(alternative.after, p.best.pv?.[1], options));
}

function moveOn(chess, uci) {
  return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

function forcesMateInTwo(fen, uci, requireCheck = false) {
  try {
    const board = new Chess(fen);
    moveOn(board, uci);
    if (requireCheck && !board.inCheck()) return false;
    const defenses = board.moves({ verbose: true });
    return defenses.length > 0 && defenses.every(({ after }) =>
      new Chess(after).moves({ verbose: true }).some(({ san }) => san.endsWith('#')));
  } catch { return false; }
}

function hasDefenseAgainstMateInTwo(fenAfter, reply) {
  if (!fenAfter || !reply) return false;
  try {
    const board = new Chess(fenAfter);
    moveOn(board, reply);
    return !board.moves({ verbose: true }).some(({ san }) => san.endsWith('#'));
  } catch { return false; }
}

function verifiesShortMate(fen, reply, pv, distance) {
  if (!fen || !reply) return false;
  try {
    const board = new Chess(fen);
    if (distance === 1) return moveOn(board, reply).san.endsWith('#');
    if (pv?.[0] !== reply || pv.length < 3) return false;
    for (const uci of pv.slice(0, 3)) moveOn(board, uci);
    return board.isCheckmate() && forcesMateInTwo(fen, reply);
  } catch { return false; }
}

export function missedForcingMateInTwo(p, label) {
  return ['best', 'excellent', 'good', 'inaccuracy'].includes(label)
    && p.best?.score?.mate === 2 && p.best.uci !== p.uci && Number.isFinite(p.played?.cp)
    && forcesMateInTwo(p.fenBefore, p.best.uci, true)
    && hasDefenseAgainstMateInTwo(p.fenAfter, p.reply);
}

/**
 * @param {Array<{
 *   uci: string, to: string, captured: boolean, legalMoves: number, book: boolean,
 *   best?: {uci:string, score:object}, second?: {uci:string, score:object},
 *   played?: object,  // score of the played move, mover's POV
 *   playedMaterial?: number,  // mover's material change (pawns) after the played move + best reply line
 *   sacrifice?: number,       // material the move newly leaves en prise (static exchange), pawns
 *   verifiedMissedMate?: object,  // stronger search confirmed the shallow recommendation mates
 *   rating?: number,          // the mover's rating (chess.com scale); refRating if unknown
 * }>} plies
 * @param {typeof CLASSIFY} [P] thresholds (defaults from config.js; the calibration harness passes others)
 * @returns {Array<{label:string, loss:number, gap:number}>}
 */
export function classifyPlies(plies, P = CLASSIFY) {
  const { ep: EP, great: GREAT, brilliant: BRILLIANT } = P;
  const bucket = (ep) => bucketOf(ep, P.bucket);
  const out = [];
  // chess.com carries the evaluation forward: after the engine's top move it keeps the previous
  // evaluation instead of re-searching, so search noise between positions isn't counted as loss.
  // `carried` is the evaluation after the previous move, from the previous mover's point of view.
  let carried = null;
  plies.forEach((p, i) => {
    // chess.com: expected points depend on the mover's rating. A stronger player converts the same
    // advantage more surely, so the curve is steeper: k grows exponentially with rating (clamped
    // to [400, 2400] so 3000+ GM ratings don't blow up k and turn 50cp inaccuracies into Mistakes).
    const rating = Math.max(400, Math.min(2400, p.rating ?? P.refRating));
    const k = P.winK * Math.exp((P.winKPerKRating ?? 0) * (rating - P.refRating) / 1000);
    const expectedPoints = (score) => epOf(mapScore(score, P.evalMap), k);
    const prev = i > 0 ? plies[i - 1] : null;
    const prevLabel = i > 0 ? out[i - 1].label : null;

    const ref = P.carry && carried ? negate(carried) : p.best?.score ?? null;
    if (p.legalMoves === 1) { carried = ref; return out.push({ label: 'forced', loss: 0, gap: 0 }); }
    if (p.book && i < P.bookMaxPly) { carried = null; return out.push({ label: 'book', loss: 0, gap: 0 }); }

    const epBest = expectedPoints(ref);
    const epSecond = p.second ? expectedPoints(p.second.score) : 0;
    const isTop = p.uci === p.best.uci;
    const epPlayed = isTop ? epBest : expectedPoints(p.played);
    carried = isTop ? ref : p.played;
    const loss = Math.max(0, epBest - epPlayed);
    const isBest = isTop || loss <= P.bestTolerance;
    // gap between the engine's two best moves, both from the same search
    const gap = expectedPoints(p.best.score) - epSecond;

    let label = isBest ? 'best'
      : loss <= EP.excellent ? 'excellent'
      : loss <= EP.good ? 'good'
      : loss <= EP.inaccuracy ? 'inaccuracy'
      : loss <= EP.mistake ? 'mistake'
      : 'blunder';

    // Expected points compress changes in already losing positions. Giving the
    // opponent a forced mate still warrants a Mistake when the best move avoids it.
    const mateAgainst = -p.played?.mate;
    const betterAvoidsShortMate = mateAgainst === 1 ? p.best.score?.mate !== -1
      : mateAgainst === 2 && !(p.best.score?.mate < 0);
    if (!isTop && !ERRORS.has(label) && betterAvoidsShortMate
      && verifiesShortMate(p.fenAfter, p.reply, p.replyPv, mateAgainst)) {
      return out.push({ label: 'mistake', loss, gap });
    }
    if (label === 'inaccuracy' && p.best.score?.cp < 0 && mateAgainst > 2 && p.reply) {
      return out.push({ label: 'mistake', loss, gap });
    }

    // A sound coordination move can reach the same setup before a neutral trade.
    if (label === 'inaccuracy' && p.coordinatesBeforeTrade && bucket(epPlayed) === 2 && (p.playedMaterial ?? 0) >= 0) {
      return out.push({ label: 'good', loss, gap });
    }

    if (!isTop && p.best.score?.mate === 1 && p.played?.mate !== 1
      && ladderMateInLine(p.fenBefore, [p.best.uci])) {
      return out.push({ label: 'miss', loss, gap });
    }

    if (!isTop && !ERRORS.has(label) && p.san?.startsWith('K') && !p.allowsMate && !(p.best.score?.mate > 0)
      && queenLossAfterEvasion({ fenBefore: p.fenBefore, uci: p.uci, bestUci: p.best.uci, bestPv: p.best.pv,
        replyUci: p.reply, replyPv: p.replyPv, bestScore: p.best.score, playedScore: p.played })) {
      return out.push({ label: 'mistake', loss, gap, losesQueenAfterEvasion: true });
    }

    if (missedForcingMateInTwo(p, label)) return out.push({ label: 'miss', loss, gap });
    if (freeQueenMistake(p, label)) return out.push({ label: 'mistake', loss, gap, exposesQueen: true });

    if (discoveredQueenMistake(p, label)) return out.push({ label: 'mistake', loss, gap, discoveredQueenLoss: true });

    if (freePieceMistake(p, label)) return out.push({ label: 'mistake', loss, gap });

    // Brilliant: a good piece sacrifice. Best or nearly best, not in a bad position after,
    // and not already completely winning without it.
    const cpGap = (p.best.score?.cp ?? Infinity) - (p.second?.score?.cp ?? 0);
    const similarWinningAlternative = epSecond >= (BRILLIANT.strongAlternativeEp ?? 1)
      && gap < (BRILLIANT.minGapOverStrongAlternative ?? 0)
      && cpGap < (BRILLIANT.minCpGapOverStrongAlternative ?? 0);
    const brilliant = !p.verifiedMissedMate && loss <= BRILLIANT.maxLoss
      && (isTop || gap >= (BRILLIANT.nonTopMinGap ?? 0))
      && !(BRILLIANT.noKingMoves && /^K/.test(p.san ?? ''))  // castling still counts
      && (p.sacrifice ?? 0) >= BRILLIANT.minSacrifice
      && epPlayed >= BRILLIANT.minEpAfter
      && (!p.second || epSecond < BRILLIANT.maxEpWithout && !similarWinningAlternative);
    if (brilliant) return out.push({ label: 'brilliant', loss, gap });

    // Great: the engine's move, and either the only move that keeps the outcome,
    // or the move that punishes the opponent's error. Trivial recaptures and
    // plain non-checking captures of hanging material don't count as Great.
    // A sound interposition also qualifies if the runner-up gives up that pawn.
    if (label === 'best' && isTop) {
      const recapture = prev && prev.captured && p.captured && prev.to === p.to;
      const isCheck = /[+#]$/.test(p.san ?? '');
      const freeCapture = p.captured && !isCheck && (p.playedMaterial ?? 0) >= 2;
      const onlyMove = gap >= GREAT.onlyMoveGap && bucket(epBest) !== bucket(epSecond);
      const punish = ERRORS.has(prevLabel) && gap >= GREAT.punishGap;
      const onlyPawnDefense = p.savesPawnByTrade && gap > EP.good;
      if (!recapture && !freeCapture && epBest < GREAT.alreadyWonEp && (onlyMove || punish || onlyPawnDefense)) label = 'great';
    }

    if (exposedSkewerMistake(p, label)) {
      return out.push({ label: 'mistake', loss, gap, exposesSkewer: true });
    }

    // Blunder must be concrete: immediate material loss, a 2-move piece loss (deepMaterial <= -3), forced mate, or a safe fork/skewer.
    const playedMaterial = p.playedMaterial ?? 0;
    const deepMaterial = p.deepMaterial ?? 0;
    const allowsMate = !isTop && 'mate' in p.played && p.played.mate < 0;
    const allowsTactic = Boolean(p.reply && detectFork(p.fenAfter, p.reply)) || exposesPieceToWinningSkewer({
      fenBefore: p.fenBefore, fenAfter: p.fenAfter, uci: p.uci,
      bestUci: p.best?.uci, bestPv: p.best?.pv, replyUci: p.reply, replyPv: p.replyPv,
    });
    const losesMaterial = playedMaterial <= -P.blunderLoss || deepMaterial <= -3;
    const concrete = allowsMate || losesMaterial || allowsTactic;

    if (p.verifiedMissedMate && !allowsMate && !(label === 'blunder' && concrete)) {
      return out.push({ label: 'miss', loss, gap });
    }

    // Miss (chess.com): failing to capitalize on an opponent's error when the best move
    // at least equalized (epBest >= bucket.equal), or missing a forced checkmate. A Blunder
    // that loses material or allows mate stays a Blunder; any other Blunder drops to Mistake.
    if ((label === 'mistake' || label === 'blunder') && !(label === 'blunder' && concrete)) {
      const missedMate = 'mate' in p.best.score && p.best.score.mate > 0 && !('mate' in p.played && p.played.mate > 0);
      if ((ERRORS.has(prevLabel) && bucket(epBest) >= 1) || missedMate) label = 'miss';
      else if (label === 'blunder') label = 'mistake';
    }

    out.push({ label, loss, gap });
  });
  return out;
}
