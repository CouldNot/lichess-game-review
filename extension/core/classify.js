// Deterministic move classification. Pure function of the game's moves and engine output.
import { EP, BEST_TOLERANCE, BOOK_MAX_PLY, GREAT, BUCKET, MATERIAL } from './config.js';
import { expectedPoints } from './winprob.js';

const ERRORS = new Set(['mistake', 'blunder', 'miss']);

function bucket(ep) {
  return ep >= BUCKET.winning ? 2 : ep >= BUCKET.equal ? 1 : 0;
}

/**
 * @param {Array<{
 *   uci: string, to: string, captured: boolean, legalMoves: number, book: boolean,
 *   best?: {uci:string, score:object}, second?: {uci:string, score:object},
 *   played?: object,  // score of the played move, mover's POV
 *   playedMaterial?: number,  // mover's material change (pawns) after the played move + best reply line
 *   bestMaterial?: number,    // mover's material change along the engine's best line
 * }>} plies
 * @returns {Array<{label:string, loss:number, gap:number}>}
 */
export function classifyPlies(plies) {
  const out = [];
  plies.forEach((p, i) => {
    const prev = i > 0 ? plies[i - 1] : null;
    const prevLabel = i > 0 ? out[i - 1].label : null;

    if (p.legalMoves === 1) return out.push({ label: 'forced', loss: 0, gap: 0 });
    if (p.book && i < BOOK_MAX_PLY) return out.push({ label: 'book', loss: 0, gap: 0 });

    const epBest = expectedPoints(p.best.score);
    const epSecond = p.second ? expectedPoints(p.second.score) : 0;
    const isTop = p.uci === p.best.uci;
    const epPlayed = isTop ? epBest : expectedPoints(p.played);
    const loss = Math.max(0, epBest - epPlayed);
    const isBest = isTop || loss <= BEST_TOLERANCE;
    const gap = epBest - epSecond;

    let label = isBest ? 'best'
      : loss <= EP.excellent ? 'excellent'
      : loss <= EP.good ? 'good'
      : loss <= EP.inaccuracy ? 'inaccuracy'
      : loss <= EP.mistake ? 'mistake'
      : 'blunder';

    // Great: the engine's move, and either the only move that keeps the outcome,
    // or the move that punishes the opponent's error. Trivial recaptures never count.
    if (label === 'best' && isTop) {
      const recapture = prev && prev.captured && p.captured && prev.to === p.to;
      const onlyMove = gap >= GREAT.onlyMoveGap && bucket(epBest) !== bucket(epSecond);
      const punish = ERRORS.has(prevLabel) && gap >= GREAT.punishGap;
      if (!recapture && epBest < GREAT.alreadyWonEp && (onlyMove || punish)) label = 'great';
    }

    // Blunder must be concrete: it loses material or allows a forced mate (chess.com's rule).
    const playedMaterial = p.playedMaterial ?? 0;
    const allowsMate = !isTop && 'mate' in p.played && p.played.mate < 0;
    const losesMaterial = playedMaterial <= -MATERIAL.blunderLoss;
    const concrete = allowsMate || losesMaterial;

    // Miss: a mistake-sized loss that comes from a missed chance rather than a concrete
    // loss: failing to punish the opponent's error, missing a forced mate, or missing a
    // material win.
    if ((label === 'mistake' || label === 'blunder') && !(label === 'blunder' && concrete)) {
      const missedMate = 'mate' in p.best.score && p.best.score.mate > 0
        && !('mate' in p.played && p.played.mate > 0);
      const bestMaterial = p.bestMaterial ?? 0;
      const missedGain = bestMaterial >= MATERIAL.missedGain
        && bestMaterial - playedMaterial >= MATERIAL.missedGain;
      if (ERRORS.has(prevLabel) || missedMate || missedGain) label = 'miss';
      else if (label === 'blunder') label = 'mistake';
    }

    out.push({ label, loss, gap });
  });
  return out;
}
