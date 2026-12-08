import { parentPort, workerData } from 'node:worker_threads';
import { classificationInput, labelPlies, preparePlies, verifyMissedMates, verifyPinnedPressure } from '../extension/core/analyze.js';

export async function replayGame(sans, book, evals, verificationEvals) {
  if (!sans?.length) return null;
  const prepared = preparePlies(sans, book);
  if (prepared.some((ply) => !ply.book && !evals.has(ply.fenBefore))) return null;
  const input = classificationInput(prepared, evals);
  const pressureChecked = await verifyPinnedPressure(input, verificationEvals);
  const checked = await verifyMissedMates(pressureChecked, verificationEvals);
  return { input: checked, plies: labelPlies(checked) };
}

if (parentPort) {
  const { games, book, evals, verification } = workerData;
  const replayed = [];
  for (const { index, sans } of games) {
    const result = await replayGame(sans, book, evals, (_, __, options) => verification.get(options.nodes));
    replayed.push({ index, result });
  }
  parentPort.postMessage(replayed);
}
