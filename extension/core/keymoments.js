// Deterministic key-moment selection and short move explanations for the in-page Game Review.
import { CLASSIFY } from './config.js';
import { expectedPoints } from './winprob.js';

const ERRORS = new Set(['mistake', 'miss', 'blunder']);
const ALWAYS_KEY = new Set(['brilliant', 'great', 'miss', 'blunder']);
const KEY_MIN_MISTAKE_LOSS = 0.08;

function bucketOf(ep, b = CLASSIFY.bucket) {
  return ep >= b.winning ? 2 : ep >= b.equal ? 1 : 0;
}

/**
 * Mark key moments on a classified ply array (both players, in ply order):
 * 1. Opening exit: last Book ply.
 * 2. Critical moves: Brilliant, Great, Miss, Blunder, or Mistake with loss >= 0.08.
 * 3. Turning points: Best or Excellent right after an opponent error that improves outcome bucket.
 * 4. Final position: the last ply.
 */
export function markKeyMoments(plies, P = CLASSIFY) {
  let lastBookIdx = -1;
  plies.forEach((p, i) => { if (p.label === 'book') lastBookIdx = i; });

  return plies.map((p, i) => {
    if (i === lastBookIdx) return true;
    if (i === plies.length - 1) return true;
    if (ALWAYS_KEY.has(p.label)) return true;
    if (p.label === 'mistake' && (p.loss ?? 0) >= KEY_MIN_MISTAKE_LOSS) return true;
    if ((p.label === 'best' || p.label === 'excellent') && i > 0 && ERRORS.has(plies[i - 1].label)) {
      if (p.evalAfter && plies[i - 1].evalAfter) {
        const k = P.winK;
        const pov = (score, color) => {
          if ('mate' in score) return { mate: color === 'white' ? score.mate : -score.mate };
          return { cp: color === 'white' ? score.cp : -score.cp };
        };
        const epBefore = expectedPoints(pov(plies[i - 1].evalAfter, p.color), k);
        const epAfter = expectedPoints(pov(p.evalAfter, p.color), k);
        if (bucketOf(epAfter, P.bucket) > bucketOf(epBefore, P.bucket)) return true;
      }
    }
    return false;
  });
}

/** Format a White-POV score ({cp} or {mate}) as "+0.37", "-1.42", "0.00", "M3", "-M2". */
export function formatEval(score) {
  if (!score) return '';
  if ('mate' in score) return score.mate > 0 ? `M${score.mate}` : `-M${Math.abs(score.mate)}`;
  const pawns = score.cp / 100;
  return pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

/** Deterministic one-sentence explanation for a reviewed ply. */
export function explainPly(p, prev) {
  const bestHint = p.bestSan && p.bestSan !== p.san ? ` ${p.bestSan} was best.` : '';
  switch (p.label) {
    case 'brilliant': return `${p.san} is a Brilliant sacrifice!`;
    case 'great':
      return prev && ERRORS.has(prev.label)
        ? `${p.san} is a Great move that punishes your opponent's error.`
        : `${p.san} is the only move that holds the position.`;
    case 'best': return `${p.san} is the best move.`;
    case 'excellent': return `${p.san} is an excellent move.`;
    case 'good': return `${p.san} is a good move.${bestHint}`;
    case 'book': return `${p.san} is a book move.`;
    case 'forced': return `${p.san} is the only legal move.`;
    case 'inaccuracy': return `${p.san} is an inaccuracy.${bestHint}`;
    case 'mistake': return `${p.san} is a mistake.${bestHint}`;
    case 'miss': return `${p.san} misses a key opportunity.${bestHint}`;
    case 'blunder': return `${p.san} is a blunder.${bestHint}`;
    default: return `${p.san}.`;
  }
}
