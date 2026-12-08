import fs from 'node:fs';
import path from 'node:path';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { Chess } from '../extension/vendor/chess.js';
import { classificationInput, labelPlies } from '../extension/core/analyze.js';
import { ERROR_LABELS } from '../extension/core/coach/contrast.js';
import { explainMoveDebug } from '../extension/core/explain.js';
import { coachRegressions, refinementRegressions, nuanceRegressions } from '../test/fixtures/coach-regressions.mjs';
import { loadCorpus, prepareCachedPlies } from './coach-corpus.mjs';

const strata = [
  ['rated error', 14],
  ['other blunder', 7],
  ['other mistake', 6],
  ['other miss', 5],
  ['other inaccuracy', 5],
  ['brilliant', 3],
  ['great', 3],
  ['best', 3],
  ['high-rated error', 4],
];
const regressions = { ...coachRegressions, ...refinementRegressions, ...nuanceRegressions };
const fixedCount = Object.keys(regressions).length;
const limit = fixedCount + strata.reduce((sum, [, count]) => sum + count, 0);
const negative = (row) => ERROR_LABELS.has(row.args.label);
const rated = (row) => row.ratings.length === 2 && row.ratings.every((rating) => rating >= 1800 && rating <= 2100);
const highRated = (row) => row.ratings.length === 2 && row.ratings.every((rating) => rating >= 2300);
function shuffleKey(row) {
  let hash = 2166136261;
  for (const letter of keyOf(row)) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  return hash >>> 0;
}
const keyOf = (row) => `${row.id}/${row.args.ply}`;

const pct = (n, d) => d ? `${(n * 100 / d).toFixed(1)}% (${n}/${d})` : 'n/a';

function sample(rows) {
  const selected = [];
  const gameCounts = new Map();
  const keyed = new Set();
  function pick(bucket, count, predicate) {
    const choices = rows.filter(predicate).sort((a, b) => shuffleKey(a) - shuffleKey(b));
    for (let maxPerGame = 1; maxPerGame <= limit; maxPerGame++) {
      for (const row of choices) {
        if (keyed.has(keyOf(row)) || (gameCounts.get(row.id) ?? 0) >= maxPerGame) continue;
        selected.push({ ...row, bucket });
        gameCounts.set(row.id, (gameCounts.get(row.id) ?? 0) + 1);
        keyed.add(keyOf(row));
        if (--count === 0) return;
      }
      if (choices.every((row) => keyed.has(keyOf(row)))) return;
    }
  }
  for (const [bucket, count] of strata) {
    pick(bucket, count, (row) => row.args.bestUci
      && (bucket === 'rated error' ? rated(row) && negative(row)
        : bucket === 'high-rated error' ? highRated(row) && negative(row)
        : bucket.startsWith('other ') ? row.args.label === bucket.slice(6)
          : row.args.label === bucket && row.args.ply > 22));
  }
  // A local corpus can lack one of the rating or label strata. Keep the sample size stable.
  if (selected.length < limit - fixedCount) pick('additional error', limit - fixedCount - selected.length, negative);
  return [...Object.entries(regressions).map(([id, args]) => ({ id, args, ratings: [], bucket: 'regression' })), ...selected];
}

function scoreString(score) {
  if (score?.mate != null) return `M${score.mate > 0 ? '+' : ''}${score.mate}`;
  if (score?.cp == null) return 'unavailable';
  return (score.cp >= 0 ? '+' : '') + (score.cp / 100).toFixed(2);
}

function sanLine(fen, pv) {
  if (!fen || !pv?.length) return '';
  const board = new Chess(fen);
  const line = [];
  for (const uci of pv) {
    try { line.push(board.move(uci).san); } catch { break; }
  }
  return line.join(' ');
}

function prepareRow(row) {
  const { args } = row;
  const { text, primary, secondary, candidates } = explainMoveDebug(args);
  const best = args.bestPv ?? (args.bestUci ? [args.bestUci] : []);
  const reply = args.replyPv ?? (args.replyUci ? [args.replyUci] : []);
  const actual = new Chess(args.fenBefore).move(args.uci);
  const move = `${Math.ceil(args.ply / 2)}${actual.color === 'w' ? '.' : '...'}${args.san}`;
  const cp = args.bestScore?.cp - args.playedScore?.cp;
  return { ...row, move, text, primary: primary?.id, secondary: secondary?.id,
    candidates: candidates.slice(0, 5),
    best: { san: sanLine(args.fenBefore, best), uci: best.join(' ') },
    reply: { san: sanLine(actual.after, reply), uci: reply.join(' ') },
    evaluation: `${scoreString(args.bestScore)} → ${scoreString(args.playedScore)}${Number.isFinite(cp) ? ` (drop ${(cp / 100).toFixed(2)})` : ''}` };
}

function md(text) {
  return String(text).replaceAll('|', '\\|').replace(/[<>]/g, (c) => c === '<' ? '&lt;' : '&gt;');
}

function rubricScore(entry) {
  return entry?.v2.join(' / ') ?? 'Unscored';
}

function average(grades) {
  if (!grades.length) return 'Unscored';
  return [0, 1, 2].map((axis) =>
    (grades.reduce((n, entry) => n + entry.v2[axis], 0) / grades.length).toFixed(2)).join(' / ');
}

function makeReport(rows, counts, games, gradebook, historicReport, reviewedCopy) {
  const withGrade = rows.filter((row) => {
    const grade = gradebook[keyOf(row)];
    return reviewedCopy.get(keyOf(row)) === md(row.text) && grade?.v2?.length === 3 && grade.v2.every((score) =>
      Number.isInteger(score) && score >= 1 && score <= 5);
  });
  const grades = withGrade.map((row) => gradebook[keyOf(row)]);
  const active = new Set(withGrade.map(keyOf));
  const sampledErrors = rows.filter(negative);
  const ratedGames = new Set(rows.filter(rated).map((row) => row.id)).size;
  const findings = [
    '# Coach quality review',
    '',
    `The corpus contains ${games} cached games. The sample contains ${rows.length} moves, including ${rows.filter(rated).length} from ${ratedGames} games with both players rated 1800–2100 and ${fixedCount} fixed regressions. Both players are rated at least 2300 on ${rows.filter(highRated).length} sampled moves.`,
    'The sample is stratified by rating, label and game, independently of the coach’s output.',
    '',
    '| Check | Result |',
    '| --- | ---: |',
    `| Generic copy on all cached errors | ${pct(counts.generic, counts.errors)} |`,
    `| Generic copy on sampled errors | ${pct(sampledErrors.filter((r) => !r.primary).length, sampledErrors.length)} |`,
    `| Subjective mean (point / depth / tone, ${grades.length} reviews) | ${average(grades)} |`,
    '',
    `Rubric scores are shown for matching wording from the AI-reviewed [original v1 and v2 comparison](${historicReport}). This run regenerates the explanations and candidate facts from cached games.`,
    '',
    '- **Point** · 1 gives the wrong reason, 3 names a relevant feature, 5 identifies the decisive chess point.',
    '- **Depth** · 1 is generic, 3 gives one concrete reason, 5 connects cause and consequence or explains both sides of a major contrast.',
    '- **Tone** · 1 is awkward or misleading, 3 is serviceable, 5 is concise and natural coaching English.',
    '- **Vagueness** is the share of errors where no concrete fact was selected. This metric applies to Blunder, Mistake, Miss and Inaccuracy.',
    '',
    '## Move review',
    '',
    '| Move | Evaluation (mover POV) | Coach | Point / depth / tone |',
    '| --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    const key = keyOf(row);
    const grade = active.has(key) ? gradebook[key] : null;
    findings.push(`| [${row.move}](#${key.replace('/', '-')}) · ${row.args.label} | ${row.evaluation} | ${md(row.text)} | ${rubricScore(grade)} |`);
  }
  findings.push('', '## Lines and candidate facts', '');
  for (const row of rows) {
    const key = keyOf(row);
    const grade = active.has(key) ? gradebook[key] : null;
    findings.push(`<a id="${key.replace('/', '-')}"></a>`, '', `### ${row.move} · ${row.id}`, '',
      `- ${row.bucket}${row.ratings.length ? ` · Ratings ${row.ratings.join(' / ')}` : ''} · ${row.evaluation}`,
      `- Best PV · ${row.best.san || 'unavailable'}${row.best.uci ? ` (\`${row.best.uci}\`)` : ''}`,
      `- Reply PV · ${row.reply.san || 'unavailable'}${row.reply.uci ? ` (\`${row.reply.uci}\`)` : ''}`,
      `- FEN · \`${row.args.fenBefore}\``);
    if (grade?.note) findings.push(`- Review · ${grade.note}`);
    if (row.candidates.length) {
      findings.push('', '| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |', '| ---: | --- | --- | --- | --- | ---: | ---: | ---: |');
      row.candidates.forEach((fact, i) => {
        const selected = fact.id === row.primary ? ' (primary)' : fact.id === row.secondary ? ' (secondary)' : '';
        findings.push(`| ${i + 1} | ${fact.id}${selected} | ${fact.branch} | ${fact.pieces.join(', ')} | ${fact.squares.join(', ')} | ${fact.materialDelta} | ${fact.plyDepth} | ${fact.score} |`);
      });
    } else {
      findings.push('- The coach used fallback copy.');
    }
    findings.push('');
  }
  return findings.join('\n');
}

function scan({ games, book, evals, countAll, recordFallbacks }) {
  const rows = [];
  const fallbacks = [];
  const counts = { errors: 0, generic: 0 };
  let covered = 0;
  for (const game of games) {
    const prepared = prepareCachedPlies(game, book, evals);
    if (!prepared) continue;
    covered++;
    const plies = labelPlies(classificationInput(prepared, evals), undefined, { lazyExplanations: true });
    for (const { explainArgs: args } of plies) {
      if (!['brilliant', 'great', 'best'].includes(args.label) && !ERROR_LABELS.has(args.label)) continue;
      const row = { id: game.id, ratings: game.ratings, args };
      rows.push(row);
      if (countAll && negative(row)) {
        counts.errors++;
        const { text, primary } = explainMoveDebug(args);
        if (!primary) {
          counts.generic++;
          if (recordFallbacks) fallbacks.push({ id: game.id, label: args.label, san: args.san, text });
        }
      }
    }
  }
  return { rows, counts, covered, fallbacks };
}

if (!isMainThread) {
  parentPort.postMessage(scan(workerData));
} else {
  const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
  const { evals, games } = loadCorpus();
  const reviewOnly = process.argv.includes('--sample');
  const fallbackPath = process.argv.find((arg) => arg.startsWith('--fallbacks='))?.slice(12);
  const workers = Math.min(availableParallelism(), 8, Math.max(1, games.length));
  const buckets = Array.from({ length: workers }, (_, i) =>
    games.slice(Math.floor(i * games.length / workers), Math.floor((i + 1) * games.length / workers)));
  const results = await Promise.all(buckets.map((batch) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { games: batch, book, evals, countAll: !reviewOnly, recordFallbacks: Boolean(fallbackPath) } });
    worker.once('message', resolve);
    worker.once('error', reject);
  })));
  const rows = sample(results.flatMap((result) => result.rows)).map(prepareRow);
  const counts = { errors: 0, generic: 0 };
  for (const result of results) for (const key of Object.keys(counts)) counts[key] += result.counts[key];
  if (!reviewOnly && !counts.errors) throw new Error('No cached errors found. Populate the local corpus before running the full quality audit.');
  const covered = results.reduce((sum, result) => sum + result.covered, 0);
  const gradePath = 'calibration/coach-v2-grades.json';
  const review = fs.existsSync(gradePath) ? JSON.parse(fs.readFileSync(gradePath, 'utf8')) : {};
  const output = process.argv.find((arg) => arg.startsWith('--output='))?.slice(9)
    ?? 'calibration/coach-review.md';
  const historicalPath = 'calibration/coach-v2-review.md';
  const historicReport = path.relative(path.dirname(output), historicalPath);
  const historical = fs.readFileSync(historicalPath, 'utf8');
  const reviewedCopy = new Map(historical.split('\n').flatMap((row) => {
    const match = row.match(/^\| \[[^\]]+\]\(#(.+)\) · /);
    if (!match) return [];
    const key = match[1].replace(/-(\d+)$/, '/$1');
    return [[key, row.split(' | ')[3]]];
  }));
  fs.writeFileSync(output, makeReport(rows, counts, covered, review.moves ?? review, historicReport, reviewedCopy));
  if (fallbackPath) fs.writeFileSync(fallbackPath, JSON.stringify(results.flatMap((result) => result.fallbacks), null, 2) + '\n');
  console.log(`Reviewed ${rows.length} sample moves from ${covered} cached games. Generic errors: ${pct(counts.generic, counts.errors)}.`);
  console.log(`Wrote ${output}`);
}
