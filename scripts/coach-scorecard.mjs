import { Chess } from '../extension/vendor/chess.js';
import { arrowForPly } from '../extension/core/keymoments.js';

export const CRITICAL = new Set(['blunder', 'miss', 'mistake', 'great', 'brilliant']);
export const ERRORS = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);
const GRADED = new Set([...CRITICAL, 'inaccuracy']);
const VERDICTS = new Set(['ours_better', 'tie', 'cc_better', 'ours_wrong']);
const EVAL_ONLY = [
  /^A (?:slightly more accurate|more accurate|more active) move was available\.$/,
  /^This (?:allows a strong reply|misses a strong continuation|lets a winning advantage slip|gives away the advantage|gives the opponent a winning edge)\.$/,
  /^The game was close to equal, but now (?:White|Black) (?:is in a losing position|has the advantage)\.$/,
  /^The game is still close to equal, but (?:White|Black) lost their advantage\.$/,
  /^The advantage has moved from (?:White|Black) to (?:White|Black)\.$/,
  /^(?:White|Black) (?:was worse off, but now they are in a losing position|lost their winning advantage and now the game is close to equal)\.$/,
  /^This was a tough spot\. There was only one good move, and it was easy to miss\.$/,
];

export const hasSpecificReason = (text) => Boolean(text?.trim() && !EVAL_ONLY.some((pattern) => pattern.test(text.trim())));

const modeOf = (color) => color === 'green' ? 'better' : color === 'blue' || color === 'red' ? 'punish' : null;

export function referenceArrow(arrows, fenBefore, fenAfter) {
  if (!Array.isArray(arrows)) return null;
  const choices = arrows.flatMap((arrow) => {
    const mode = modeOf(arrow.color);
    if (!mode) return [];
    try {
      const fen = mode === 'punish' ? fenAfter : fenBefore;
      const moves = new Chess(fen).moves({ verbose: true, square: arrow.from });
      return moves.filter((move) => move.to === arrow.to).map((move) => ({ mode, uci: move.lan }));
    } catch { return []; }
  });
  const unique = new Map(choices.map((choice) => [`${choice.mode}:${choice.uci}`, choice]));
  return unique.size === 1 ? unique.values().next().value : null;
}

export function localArrow(ply) {
  const mode = modeOf(arrowForPly(ply)?.color);
  return mode ? { mode, uci: mode === 'punish' ? ply.reply : ply.best } : null;
}

const gradeFields = ['key', 'split', 'san', 'ourLabel', 'ccLabel', 'fenBefore', 'bestSan', 'replySan', 'bestPv', 'replyPv', 'ours', 'theirs'];
const fingerprint = (row) => JSON.stringify(gradeFields.map((field) => row[field] ?? null));
export const judgeContext = (row) => JSON.stringify([fingerprint(row), row.ourArrow]);
const gradeKey = (row) => `${row.version}:${row.key}`;

export function gradeLookup(log, exports) {
  const original = new Map(exports.map((row) => [gradeKey(row), row]));
  const known = new Map();
  for (const row of log) {
    if (!VERDICTS.has(row.verdict)) continue;
    const input = row.fenBefore ? row : original.get(gradeKey(row));
    if (!input || ['split', 'san', 'ourLabel', 'ccLabel', 'ours', 'theirs'].some((field) => row[field] !== input[field])) continue;
    const key = fingerprint(input);
    if (Object.hasOwn(input, 'ourArrow')) known.set(`${key}:${input.ourArrow?.mode ?? null}`, row);
    else if (input.ourLabel !== 'mistake') known.set(key, row);
  }
  return (row) => {
    const key = fingerprint(row);
    return known.get(`${key}:${row.ourArrow?.mode ?? null}`) ?? known.get(key);
  };
}

export function scoreCoach(rows, lookup) {
  const score = {
    labels: [0, 0], arrows: [0, 0], wrong: [0, 0], concepts: [0, 0], specificity: [0, 0],
    allLabels: [0, 0], arrowEligible: 0, judgeEligible: 0, sameLine: 0,
  };
  for (const row of rows) {
    const labelMatch = row.ourLabel === row.ccLabel;
    score.allLabels[0] += Number(labelMatch);
    score.allLabels[1]++;
    const arrowMatch = row.ccArrow && row.ourArrow?.mode === row.ccArrow.mode;
    if (CRITICAL.has(row.ccLabel) || CRITICAL.has(row.ourLabel)) {
      score.labels[0] += Number(labelMatch);
      score.labels[1]++;
    }
    if (CRITICAL.has(row.ccLabel) && ERRORS.has(row.ccLabel)) {
      score.arrowEligible++;
      if (row.ccArrow) {
        score.arrows[0] += Number(arrowMatch);
        score.arrows[1]++;
      }
    }
    if (ERRORS.has(row.ourLabel)) {
      score.specificity[0] += Number(hasSpecificReason(row.ours));
      score.specificity[1]++;
    }
    if (!GRADED.has(row.ourLabel)) continue;
    score.judgeEligible++;
    const sameLine = labelMatch && arrowMatch && row.ourArrow.uci === row.ccArrow.uci;
    if (sameLine) score.sameLine++;
    const verdict = lookup(row)?.verdict;
    if (!verdict) continue;
    score.wrong[0] += Number(verdict === 'ours_wrong');
    score.wrong[1]++;
    if (sameLine) {
      score.concepts[0] += Number(verdict === 'tie' || verdict === 'ours_better');
      score.concepts[1]++;
    }
  }
  return score;
}
