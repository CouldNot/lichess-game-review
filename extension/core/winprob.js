// Lichess's win-probability curve (lila AccuracyPercent / WinPercent), as expected points 0..1
// from the point of view of the side the score belongs to.

/** @typedef {{cp:number}|{mate:number}} Score  from the side to move's point of view */

export const WIN_K = 0.00368208;

export function expectedPoints(score, k = WIN_K) {
  if ('mate' in score) {
    // mate > 0: side to move mates. mate <= 0: side to move is (being) mated.
    return score.mate > 0 ? 1 : 0;
  }
  const cp = Math.max(-1000, Math.min(1000, score.cp));
  const winChances = 2 / (1 + Math.exp(-k * cp)) - 1;
  return (winChances + 1) / 2;
}

/**
 * Maps one engine's centipawns onto another's scale with a monotone piecewise-linear curve
 * (knots: [[from, to], ...] for from >= 0, symmetric for negative values). Mate scores pass through.
 */
export function mapScore(score, knots) {
  if (!knots || 'mate' in score) return score;
  const a = Math.abs(score.cp);
  let i = 1;
  while (i < knots.length - 1 && a > knots[i][0]) i++;
  const [x0, y0] = knots[i - 1], [x1, y1] = knots[i];
  const y = a >= x1 && i === knots.length - 1 ? y1 + (a - x1) : y0 + (y1 - y0) * (a - x0) / (x1 - x0);
  return { cp: Math.sign(score.cp) * Math.round(y) };
}

/** Flip a score to the other side's point of view. */
export function negate(score) {
  return 'mate' in score ? { mate: -score.mate } : { cp: -score.cp };
}
