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

/** Flip a score to the other side's point of view. */
export function negate(score) {
  return 'mate' in score ? { mate: -score.mate } : { cp: -score.cp };
}
