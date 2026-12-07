// Port of Lichess's open-source AccuracyPercent.scala (deterministic, matches Lichess server analysis).

function winPercentWhite(score) {
  if (!score) return null;
  if ('mate' in score) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, score.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function moveAccuracy(winBefore, winAfter) {
  if (winAfter >= winBefore) return 100;
  const diff = winBefore - winAfter;
  // Lichess formula with +1 uncertainty bonus, clamped to [0, 100]
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * diff) - 3.1669 + 1));
}

function stdDev(xs) {
  if (xs.length < 2) return 0.5;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const variance = xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length;
  return Math.sqrt(variance);
}

/**
 * Compute White and Black game accuracy percentages (0.0 .. 100.0) from reviewed plies.
 * @param {Array<{color:'white'|'black', evalAfter?:{cp:number}|{mate:number}|null}>} plies
 * @returns {{ white: number|null, black: number|null }}
 */
export function gameAccuracy(plies) {
  if (!plies.length) return { white: null, black: null };

  // Build White win% array for ply 0..N, carrying forward across unevaluated book/forced plies
  const wins = [winPercentWhite({ cp: 20 })];
  for (const p of plies) {
    const w = winPercentWhite(p.evalAfter);
    wins.push(w != null ? w : wins[wins.length - 1]);
  }

  const winSize = Math.max(2, Math.min(8, Math.floor(plies.length / 10)));
  const weights = [];
  for (let i = 0; i < plies.length; i++) {
    const start = Math.max(0, i - Math.floor(winSize / 2));
    const end = Math.min(wins.length, start + winSize);
    weights.push(Math.max(0.5, Math.min(12, stdDev(wins.slice(start, end)))));
  }

  const perSide = { white: [], black: [] };
  for (let i = 0; i < plies.length; i++) {
    const color = plies[i].color;
    const before = color === 'white' ? wins[i] : 100 - wins[i];
    const after = color === 'white' ? wins[i + 1] : 100 - wins[i + 1];
    perSide[color].push({ acc: moveAccuracy(before, after), weight: weights[i] });
  }

  const combine = (items) => {
    if (!items.length) return null;
    const wSum = items.reduce((a, x) => a + x.weight, 0);
    const weightedMean = items.reduce((a, x) => a + x.acc * x.weight, 0) / wSum;
    const harmonicMean = items.length / items.reduce((a, x) => a + 1 / Math.max(1, x.acc), 0);
    return Math.round(((weightedMean + harmonicMean) / 2) * 10) / 10;
  };

  return { white: combine(perSide.white), black: combine(perSide.black) };
}
