import { extractFacts } from './facts.js';
import { contrastFacts, ERROR_LABELS } from './contrast.js';
import { rankFacts } from './rank.js';
import { renderCoach, renderReferenceCoach } from './render.js';
import { coachVisuals } from './visuals.js';

export function explainMoveDebug(args, { includeVisuals = false, referenceCopy = false } = {}) {
  const extracted = extractFacts(args);
  const surviving = contrastFacts(extracted, args);
  const ranked = rankFacts(surviving, args);
  const result = { text: (referenceCopy ? renderReferenceCoach : renderCoach)(ranked, args), ...ranked };
  if (!includeVisuals) return result;
  const best = ERROR_LABELS.has(args.label) ? extracted.lines.best[0] : null;
  return { ...result, visuals: coachVisuals(ranked, extracted.lines),
    bestPreview: best ? { kind: 'preview', at: 'before', from: best.move.from, to: best.move.to, uci: best.uci } : null };
}

export function explainMove(args) {
  return explainMoveDebug(args).text;
}
