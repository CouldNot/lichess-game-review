import { extractFacts } from './facts.js';
import { contrastFacts } from './contrast.js';
import { rankFacts } from './rank.js';
import { renderCoach } from './render.js';

export function explainMoveDebug(args) {
  const surviving = contrastFacts(extractFacts(args), args);
  const ranked = rankFacts(surviving, args);
  return { text: renderCoach(ranked, args), ...ranked };
}

export function explainMoveV2(args) {
  return explainMoveDebug(args).text;
}
