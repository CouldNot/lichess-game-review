import { POPUP_ORDER } from './config.js';

export const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book',
  'inaccuracy', 'mistake', 'miss', 'blunder', 'forced'];

export function countLabels(labels) {
  const counts = Object.fromEntries(LABELS.map((l) => [l, 0]));
  for (const l of labels) counts[l]++;
  return counts;
}

/** The popup's counters: first three non-zero categories in POPUP_ORDER. */
export function popupCounters(counts) {
  return POPUP_ORDER.filter((l) => counts[l] > 0).slice(0, 3).map((l) => ({ label: l, count: counts[l] }));
}
