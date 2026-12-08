// Repeatable coach benchmark, baseline diff engine, and side-by-side HTML viewer vs. Chess.com.
// Usage:
//   npm run bench:coach                     # Full scorecard (20 dev / 10 held-out) + invariants
//   npm run bench:coach -- --save-baseline  # Snapshot current explanations to calibration/coach-baseline.json
//   npm run bench:coach -- --diff           # Show every changed ply side-by-side with Chess.com
//   npm run bench:coach -- --html           # Generate filterable calibration/coach-report.html
//   npm run bench:coach -- --export-judge   # Export error/tactical batches for LLM nuance grading
//   npm run bench:coach -- --cache-missing  # Auto-evaluate any uncached brand-new games with local Stockfish
//   npm run bench:coach -- --dev-only --focus=<game-id> --diff  # Inspect one development or extra game
//   npm run bench:coach -- --score-judge    # Summarize calibration/judge-log.jsonl by version & split
//   npm run bench:coach -- --scorecard      # Four measures with held-out coverage, aggregate only
//   npm run bench:coach -- --triage-scorecard # Review development and extra arrow/label mismatches
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { Chess } from '../extension/vendor/chess.js';
import { preparePlies, positionsToSearch } from '../extension/core/analyze.js';
import { CONFIG_VERSION, MATE_VERIFICATION, PRESSURE_VERIFICATION } from '../extension/core/config.js';
import { createNodePool } from '../test/node-engine.mjs';
import { CRITICAL, ERRORS, gradeLookup, hasSpecificReason, judgeContext, localArrow, referenceArrow, scoreCoach } from './coach-scorecard.mjs';
import { replayGame } from './coach-replay-worker.mjs';

const args = new Set(process.argv.slice(2));
const SAVE_BASELINE = args.has('--save-baseline');
const SHOW_DIFF = args.has('--diff');
const WRITE_HTML = args.has('--html');
const EXPORT_JUDGE = args.has('--export-judge');
const CACHE_MISSING = args.has('--cache-missing');
const SCORE_JUDGE = args.has('--score-judge');
const SCORECARD = args.has('--scorecard');
const TRIAGE_SCORECARD = args.has('--triage-scorecard');
const changedJudgePath = process.argv.slice(2).find((arg) => arg.startsWith('--export-judge-changed='))?.slice('--export-judge-changed='.length);
const arrowsPath = process.argv.slice(2).find((arg) => arg.startsWith('--reference-arrows='))?.slice('--reference-arrows='.length);
const focus = process.argv.slice(2).filter((arg) => arg.startsWith('--focus=')).map((arg) => arg.slice('--focus='.length));
const DEV_ONLY = args.has('--dev-only') || focus.length > 0;
const visible = (row) => row.split !== 'held-out';
const gameId = (game) => (game.url || 'unknown').split('/').at(-1);

if (DEV_ONLY && (SAVE_BASELINE || EXPORT_JUDGE)) {
  throw new Error('Use the full corpus to save a baseline or export judge batches');
}
const BASELINE_PATH = process.argv.slice(2).find((arg) => arg.startsWith('--baseline='))?.slice('--baseline='.length) || 'calibration/coach-baseline.json';
const HTML_PATH = DEV_ONLY ? 'calibration/coach-report-dev.html' : 'calibration/coach-report.html';
const JUDGE_LOG_PATH = 'calibration/judge-log.jsonl';
const JUDGE_BATCH_DIR = 'calibration/judge-batches';
const EXTRA_PATH = 'calibration/chesscom-coach-extra.jsonl';
const EXTRA_CACHE_PATH = 'calibration/cache/evals-extra.jsonl';

function loadJsonl(path) {
  if (!fs.existsSync(path)) return [];
  return fs.readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

if (SCORE_JUDGE) {
  const entries = loadJsonl(JUDGE_LOG_PATH);
  if (!entries.length) {
    console.log(`No judge entries found at ${JUDGE_LOG_PATH}.`);
    process.exit(0);
  }
  const byVer = new Map();
  for (const e of entries) {
    const v = String(e.version ?? 'unknown');
    if (!byVer.has(v)) byVer.set(v, []);
    byVer.get(v).push(e);
  }
  for (const [ver, list] of byVer) {
    console.log(`\n=== LLM Nuance Scorecard (v${ver}) — ${list.length} graded plies ===`);
    for (const split of ['dev', 'extra', 'held-out']) {
      const sub = list.filter((x) => x.split === split);
      if (!sub.length) continue;
      const c = { ours_better: 0, tie: 0, cc_better: 0, ours_wrong: 0 };
      for (const x of sub) if (x.verdict in c) c[x.verdict]++;
      const n = sub.length;
      const parity = ((100 * (c.ours_better + c.tie)) / n).toFixed(1);
      const wrong = ((100 * c.ours_wrong) / n).toFixed(1);
      console.log(`  ${split.padEnd(8)} (n=${String(n).padStart(3)}): parity ${parity}% (ours_better:${c.ours_better} tie:${c.tie}) | cc_better:${c.cc_better} | ours_wrong:${c.ours_wrong} (${wrong}%)`);
    }
    const causes = new Map();
    for (const x of list) {
      if ((x.split === 'dev' || x.split === 'extra') && (x.verdict === 'ours_wrong' || x.verdict === 'cc_better') && x.root_cause) {
        if (!causes.has(x.root_cause)) causes.set(x.root_cause, []);
        causes.get(x.root_cause).push(x);
      }
    }
    const top = [...causes.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
    if (top.length) {
      console.log('  Top Dev+Extra root_causes (ours_wrong + cc_better; held-out stays blind):');
      for (const [tag, arr] of top) {
        const ex = arr[0];
        console.log(`    ${String(arr.length).padStart(3)}x ${tag.padEnd(26)} e.g. [${ex.key} ${ex.san}] "${ex.ours}" vs CC "${ex.theirs}"`);
      }
    }
  }
  process.exit(0);
}

const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));
const evals = new Map();
for (const p of ['calibration/cache/evals-sf30.jsonl', 'calibration/cache/evals-bril120.jsonl', EXTRA_CACHE_PATH]) {
  for (const r of loadJsonl(p)) {
    if (r.fen && r.lines && !evals.has(r.fen)) evals.set(r.fen, r.lines);
  }
}

const ccGames = loadJsonl('calibration/chesscom-coach-lines.jsonl');
const extraGames = loadJsonl(EXTRA_PATH);
const baseline = fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) : null;
if (changedJudgePath && !baseline) throw new Error('A pre-cycle baseline is required for changed-only grading');
const arrowObservations = new Map();
if (SCORECARD || TRIAGE_SCORECARD || changedJudgePath) {
  if (arrowsPath && !fs.existsSync(arrowsPath)) throw new Error(`Reference arrow file is missing: ${arrowsPath}`);
  const sources = ['calibration/chesscom-arrows.jsonl', ...(arrowsPath ? [arrowsPath] : [])];
  for (const game of sources.flatMap(loadJsonl)) {
    for (const move of game.moves) arrowObservations.set(`${gameId(game)}#${move.ply}`, move);
  }
}

const fallbackSources = [
  'calibration/chesscom-reviews.jsonl',
  'calibration/chesscom-reviews-2.jsonl',
  'chesscom-reviews-brilliant-balanced.jsonl',
];
let fallbackGames;
const fallbackSans = new Map();

const MOTIFS = [
  ['fork', /\bfork/i],
  ['pin', /\bpin(?:s|ned|ning)?\b/i],
  ['skewer', /\b(?:skewer|x-ray)\b/i],
  ['discovered', /\bdiscover(?:ed|y)\b/i],
  ['trapped', /\btrap(?:s|ped)?\b/i],
  ['hanging', /\b(?:undefended|hanging|free|unprotected|leaves.*open|ignores the threat|abandoned|unsafe square)\b/i],
  ['givesAway', /\b(?:gives? away|loses?|drops?|blunders?|losing|gives up)\b/i],
  ['saves', /\b(?:saves?|escapes?|out of danger|to safety|safer square|retreats?|removes.*threat)\b/i],
  ['defends', /\b(?:defends?|protects?|guards?|supports?|reinforces?)\b/i],
  ['kicks', /\b(?:kicks?|drives?.*away|chases?|pushes?.*back|forces.*move)\b/i],
  ['attacker', /\b(?:adds? an attacker|new attacker|pressure on)\b/i],
  ['counterthreat', /\b(?:counterthreat|in-between|delays answering|rather than taking back)\b/i],
  ['mateThreat', /\bcheckmate|mate\b/i],
];

function checkInvariants(gid, p, inp) {
  const msg = p.explanation || '';
  const errs = [];
  if (msg.includes('—')) errs.push('EM_DASH');
  if (/\b([KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8][+#]|O-O(?:-O)?)\b/.test(msg)) errs.push('ALG_NOTATION');
  if (/\s{2,}|::|\.{2,}|undefined|null|NaN/.test(msg)) errs.push('FORMAT');
  if (/This (?:captures|takes) a free/.test(msg) && !p.san.includes('x')) errs.push('FREE_NOT_CAPTURE');
  if (/clean recapture/.test(msg) && !p.san.includes('x')) errs.push('RECAP_NOT_CAPTURE');
  if (/This (?:gives|delivers) check/.test(msg) && !/[+#]$/.test(p.san)) errs.push('CHECK_NOT_CHECK');
  if (/Checkmate\./.test(msg) && !p.san.endsWith('#')) errs.push('MATE_NOT_MATE');
  if (/Moving the (\w+) leaves the (\w+) undefended/.test(msg)) {
    const m = msg.match(/Moving the (\w+) leaves the (\w+) undefended/);
    if (m[1] === m[2]) {
      const ch = new Chess(inp.fenAfter);
      const side = p.color === 'white' ? 'w' : 'b';
      const tm = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
      let cnt = 0;
      for (const r of ch.board()) for (const sq of r) if (sq && sq.color === side && sq.type === tm[m[1]]) cnt++;
      if (cnt < 2) errs.push('SELF_ABANDON');
    }
  }
  return errs.map((e) => ({ type: e, gid, ply: p.ply, san: p.san, msg }));
}

const rows = [];
const snapshot = {};
const violations = [];
const motifStats = Object.fromEntries(MOTIFS.map(([k]) => [k, { ours: 0, agree: 0 }]));

let devErr = 0, devErrSpec = 0, devPos = 0, devPosNote = 0;
let holdErr = 0, holdErrSpec = 0, holdPos = 0, holdPosNote = 0;

const t0 = performance.now();
const allGames = [
  ...ccGames.map((g, gi) => ({ ...g, _split: gi < 20 ? 'dev' : 'held-out' })),
  ...extraGames.map((g) => ({ ...g, _split: 'extra' })),
].filter((game) => (!DEV_ONLY || game._split !== 'held-out') && (!focus.length || focus.includes(gameId(game))));
for (const id of focus) {
  if (!allGames.some((game) => gameId(game) === id)) throw new Error('Focus must identify a development or extra game');
}

function extractSans(cc) {
  if (cc.sans?.length) return cc.sans;
  if (cc.pgn) {
    try { const ch = new Chess(); ch.loadPgn(cc.pgn); const h = ch.history(); if (h.length) return h; } catch {}
  }
  if (cc.moves?.length) return cc.moves.map((m) => m.san);
  if (!cc.url) return null;
  if (fallbackSans.has(cc.url)) return fallbackSans.get(cc.url);
  fallbackGames ??= fallbackSources.flatMap(loadJsonl);
  for (const game of fallbackGames) {
    if (game.url !== cc.url) continue;
    let sans = game.sans || game.moves?.map((move) => typeof move === 'string' ? move : move.san);
    if (!sans && game.pgn) {
      try {
        const chess = new Chess();
        chess.loadPgn(game.pgn);
        sans = chess.history();
      } catch {}
    }
    if (sans?.length) {
      fallbackSans.set(cc.url, sans);
      return sans;
    }
  }
  fallbackSans.set(cc.url, null);
  return null;
}

if (CACHE_MISSING) {
  const missingSet = new Set();
  for (const cc of allGames) {
    const fullSans = extractSans(cc);
    if (!fullSans?.length) continue;
    for (const fen of positionsToSearch(preparePlies(fullSans, book))) {
      if (!evals.has(fen)) missingSet.add(fen);
    }
  }
  const missing = [...missingSet];
  if (missing.length) {
    console.log(`Evaluating ${missing.length} uncached positions with local Stockfish (4 workers)...`);
    const pool = await createNodePool(4);
    const fresh = await pool.evaluate(missing);
    pool.terminate();
    const linesOut = [];
    for (const [fen, lines] of fresh) {
      evals.set(fen, lines);
      linesOut.push(JSON.stringify({ fen, lines }));
    }
    fs.mkdirSync('calibration/cache', { recursive: true });
    fs.appendFileSync(EXTRA_CACHE_PATH, linesOut.join('\n') + '\n');
    console.log(`Cached ${linesOut.length} new FEN evaluations to ${EXTRA_CACHE_PATH}`);
  }
}

const verificationCaches = new Map([
  [MATE_VERIFICATION.nodes, 'mate-checks'],
  [PRESSURE_VERIFICATION.nodes, 'pressure-checks'],
].map(([nodes, name]) => {
  const path = `calibration/cache/${name}-${nodes}.jsonl`;
  return [nodes, { path, evals: new Map(loadJsonl(path).map(({ fen, lines }) => [fen, lines])) }];
}));

async function verificationEvals(fens, onDone, options) {
  const { path, evals: cached } = verificationCaches.get(options.nodes);
  const missing = fens.filter((fen) => !cached.has(fen));
  if (CACHE_MISSING && missing.length) {
    const pool = await createNodePool(Math.min(4, missing.length));
    try {
      const found = await pool.evaluate(missing, onDone, options);
      const entries = [...found].map(([fen, lines]) => ({ fen, lines }));
      for (const { fen, lines } of entries) cached.set(fen, lines);
      fs.mkdirSync('calibration/cache', { recursive: true });
      fs.appendFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
    } finally {
      pool.terminate();
    }
  }
  return cached;
}

let gamesProcessed = 0;
let extraProcessed = 0;
let heldProcessed = 0;

async function parallelReplays(games) {
  const size = Math.min(games.length, availableParallelism(), 6);
  if (CACHE_MISSING || size < 2) return null;
  const chunks = Array.from({ length: size }, () => []);
  for (const [index, game] of games.entries()) chunks[index % size].push({ index, sans: extractSans(game) });
  const verification = new Map([...verificationCaches].map(([nodes, { evals }]) => [nodes, evals]));
  const results = await Promise.all(chunks.map((chunk) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./coach-replay-worker.mjs', import.meta.url), {
      workerData: { games: chunk, book, evals, verification },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Coach benchmark worker exited with code ${code}`));
    });
  })));
  return new Map(results.flat().map(({ index, result }) => [index, result]));
}

const replayed = await parallelReplays(allGames);
for (const [index, cc] of allGames.entries()) {
  const gid = gameId(cc);
  const split = cc._split;
  const replay = replayed ? replayed.get(index) : await replayGame(extractSans(cc), book, evals, verificationEvals);
  if (!replay) continue;
  gamesProcessed++;
  if (split === 'extra') extraProcessed++;
  if (split === 'held-out') heldProcessed++;
  const { input: inp, plies } = replay;

  // Map ply (1-based) -> Chess.com record (supports both full `moves` and sparse `keyMoments`)
  const ccByPly = new Map();
  for (const m of (cc.moves || cc.keyMoments || [])) {
    if (m && m.ply && m.coachText) ccByPly.set(m.ply, m);
  }

  for (let i = 0; i < plies.length; i++) {
    const p = plies[i];
    violations.push(...checkInvariants(gid, p, inp[i]).map((violation) => ({ ...violation, split })));
    const m = ccByPly.get(p.ply);
    if (!m || !m.coachText) continue;

    const key = `${gid}#${p.ply}`;
    const ours = p.explanation || '';
    const theirs = m.coachText || '';
    const ourArrow = localArrow(p);

    const isErr = ERRORS.has(p.label);
    const specific = hasSpecificReason(ours);
    const isPos = ['best', 'excellent', 'good'].includes(p.label);
    if (isErr) {
      if (split === 'held-out') { holdErr++; if (specific) holdErrSpec++; }
      else { devErr++; if (specific) devErrSpec++; }
    }
    if (isPos) {
      if (split === 'held-out') { holdPos++; if (ours) holdPosNote++; }
      else { devPos++; if (ours) devPosNote++; }
    }

    for (const [name, re] of MOTIFS) {
      if (re.test(ours)) {
        motifStats[name].ours++;
        if (re.test(theirs)) motifStats[name].agree++;
      }
    }

    const before = baseline?.[key];
    const prev = before?.explanation ?? null;
    const observed = arrowObservations.get(key);
    const observedSan = observed?.move?.replace(/^\d+\.+\s*/, '');
    const ccArrow = observed?.label === m.label && observedSan === m.san
      ? referenceArrow(observed.arrows, inp[i].fenBefore, inp[i].fenAfter) : null;
    const row = {
      key, gid, split, ply: p.ply, san: p.san,
      ourLabel: p.label, ccLabel: m.label,
      fenBefore: inp[i].fenBefore, fenAfter: inp[i].fenAfter,
      bestSan: p.bestSan, replySan: p.replySan,
      bestPv: ((inp[i].verifiedMissedMate ?? inp[i].best)?.pv || []).slice(0, 4).join(' '),
      replyPv: (inp[i].replyPv || []).slice(0, 4).join(' '),
      ours, prev, theirs, ourArrow, ccArrow,
      generic: isErr && !specific,
    };
    const context = judgeContext(row);
    row.changed = prev !== null && (prev !== ours || before.label !== p.label
      || (before.context != null && before.context !== context)
      || (Object.hasOwn(before, 'ourArrow') && JSON.stringify(before.ourArrow) !== JSON.stringify(ourArrow)));
    snapshot[key] = { san: p.san, label: p.label, explanation: ours, ourArrow, context };
    rows.push(row);
  }
}
const elapsedMs = performance.now() - t0;

const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : 'N/A');
console.log(`Coach Benchmark (CONFIG_VERSION=${CONFIG_VERSION}) — ${gamesProcessed} games (${extraProcessed} extra), ${rows.length} plies in ${(elapsedMs / 1000).toFixed(1)}s`);
console.log(`Invariant violations: ${violations.length}`);
if (violations.length) console.log(violations.filter(visible).slice(0, 10));
console.log(`Dev and extra: Error specificity ${devErrSpec}/${devErr} (${pct(devErrSpec, devErr)}) | Positive notes ${devPosNote}/${devPos} (${pct(devPosNote, devPos)})`);
if (!DEV_ONLY) {
  console.log(`Held-out (${heldProcessed}/10 games): Error specificity ${holdErrSpec}/${holdErr} (${pct(holdErrSpec, holdErr)}) | Positive notes ${holdPosNote}/${holdPos} (${pct(holdPosNote, holdPos)})`);
}
console.log('\nSynonym-aware motif agreement (when WE claim motif, Chess.com mentions same concept):');
for (const [name] of MOTIFS) {
  const s = motifStats[name];
  console.log(`  ${name.padEnd(14)}: ${String(s.agree).padStart(3)}/${String(s.ours).padEnd(3)} (${pct(s.agree, s.ours)})`);
}

if (SHOW_DIFF) {
  if (!baseline) {
    console.log(`\nNo baseline found at ${BASELINE_PATH}. Run with --save-baseline first.`);
  } else {
    const changed = rows.filter((r) => r.changed);
    const reviewable = changed.filter(visible);
    console.log(`\n=== DIFF vs baseline: ${changed.length} changed plies (${changed.length - reviewable.length} held-out) ===`);
    for (const r of reviewable.slice(0, 60)) {
      console.log(`  [${r.key} ${r.san} (${r.ourLabel}/${r.ccLabel}) best:${r.bestSan || '-'} reply:${r.replySan || '-'}]`);
      console.log(`    OLD:       ${r.prev || '(empty)'}`);
      console.log(`    NEW:       ${r.ours || '(empty)'}`);
      console.log(`    CHESS.COM: ${r.theirs}`);
    }
    if (reviewable.length > 60) console.log(`  ... and ${reviewable.length - 60} more (use --html to inspect all).`);
  }
}

if (SCORECARD || changedJudgePath) {
  const inputs = fs.existsSync(JUDGE_BATCH_DIR) ? fs.readdirSync(JUDGE_BATCH_DIR)
    .filter((name) => /^v\d+-batch-\d+\.jsonl$/.test(name))
    .flatMap((name) => loadJsonl(`${JUDGE_BATCH_DIR}/${name}`)) : [];
  const lookup = gradeLookup(loadJsonl(JUDGE_LOG_PATH), inputs);
  if (SCORECARD) {
    console.log('\nFour-metric scorecard (matched / eligible with evidence)');
    for (const split of ['dev', 'extra', 'held-out']) {
      const selected = rows.filter((row) => row.split === split);
      if (!selected.length) continue;
      const score = scoreCoach(selected, lookup);
      const format = ([n, d]) => `${pct(n, d)} (${n}/${d})`;
      console.log(`  ${split} | Arrow ${format(score.arrows)} | Wrong ${format(score.wrong)} | Same-line ${format(score.concepts)} | Specificity ${format(score.specificity)}`);
      console.log(`    Critical labels ${format(score.labels)} | All labels ${format(score.allLabels)} | Arrow evidence ${score.arrows[1]}/${score.arrowEligible} | Grade coverage ${score.wrong[1]}/${score.judgeEligible} | Same-line grades ${score.concepts[1]}/${score.sameLine}`);
    }
  }
  if (changedJudgePath) {
    const targets = rows.filter((row) => row.changed && (CRITICAL.has(row.ourLabel) || ERRORS.has(row.ourLabel)) && !lookup(row));
    const payload = targets.map(({ prev, changed, generic, gid, ply, ...row }) => ({ version: CONFIG_VERSION, ...row }));
    fs.writeFileSync(changedJudgePath, payload.map((row) => JSON.stringify(row)).join('\n') + (payload.length ? '\n' : ''));
    console.log(`Exported ${payload.length} changed plies without reusable grades (${payload.filter((row) => !visible(row)).length} held-out)`);
  }
}

if (TRIAGE_SCORECARD) {
  const counts = new Map();
  for (const row of rows.filter(visible)) {
    const labelGap = CRITICAL.has(row.ccLabel) && row.ourLabel !== row.ccLabel;
    const arrowGap = row.ccArrow && row.ourArrow?.mode !== row.ccArrow.mode;
    if (!labelGap && !arrowGap) continue;
    const gap = `${row.ccLabel} → ${row.ourLabel}${arrowGap ? ` (${row.ccArrow.mode} → ${row.ourArrow?.mode ?? 'none'})` : ''}`;
    if (!counts.has(gap)) counts.set(gap, new Set());
    counts.get(gap).add(row.gid);
    console.log(JSON.stringify({ gap, key: row.key, san: row.san, best: row.bestSan, reply: row.replySan, ours: row.ours, theirs: row.theirs }));
  }
  console.log('Mismatch families by unique dev/extra games', [...counts].sort((a, b) => b[1].size - a[1].size).map(([gap, games]) => [gap, games.size]));
}

if (SAVE_BASELINE) {
  fs.writeFileSync(BASELINE_PATH, JSON.stringify(snapshot, null, 2));
  console.log(`\nSaved baseline snapshot (${Object.keys(snapshot).length} plies) to ${BASELINE_PATH}`);
}

if (EXPORT_JUDGE) {
  fs.mkdirSync(JUDGE_BATCH_DIR, { recursive: true });
  // Export all error plies (blunder/mistake/miss/inaccuracy) + brilliant/great moves for nuance grading
  const targets = rows.filter((r) =>
    ['blunder', 'mistake', 'miss', 'inaccuracy', 'brilliant', 'great'].includes(r.ourLabel)
    && r.theirs
  );
  const batchSize = 80;
  let bIdx = 0;
  for (let i = 0; i < targets.length; i += batchSize) {
    const chunk = targets.slice(i, i + batchSize).map((r) => ({
      version: CONFIG_VERSION,
      key: r.key, split: r.split, san: r.san,
      ourLabel: r.ourLabel, ccLabel: r.ccLabel,
      fenBefore: r.fenBefore, bestSan: r.bestSan, replySan: r.replySan,
      bestPv: r.bestPv, replyPv: r.replyPv,
      ours: r.ours, theirs: r.theirs,
    }));
    const outPath = `${JUDGE_BATCH_DIR}/v${CONFIG_VERSION}-batch-${String(++bIdx).padStart(2, '0')}.jsonl`;
    fs.writeFileSync(outPath, chunk.map((x) => JSON.stringify(x)).join('\n') + '\n');
  }
  console.log(`\nExported ${targets.length} high-signal plies into ${bIdx} batches in ${JUDGE_BATCH_DIR}/`);
}

if (WRITE_HTML) {
  const visibleRows = rows.filter(visible);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Coach Benchmark Report (v${CONFIG_VERSION})</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #161512; color: #e6e3dd; margin: 20px; }
  h1 { font-size: 18px; margin-bottom: 10px; }
  .bar { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; align-items: center; }
  select, input, button { background: #262421; color: #e6e3dd; border: 1px solid #3c3934; padding: 6px 10px; border-radius: 6px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border-bottom: 1px solid #2b2926; padding: 7px 10px; text-align: left; vertical-align: top; }
  th { position: sticky; top: 0; background: #201e1b; }
  .chg { background: rgba(129, 182, 76, 0.12); }
  .old { color: #8c877d; text-decoration: line-through; font-size: 12px; display: block; }
  .tag { font-size: 11px; padding: 2px 6px; border-radius: 4px; background: #302e2b; }
</style></head><body>
<h1>Coach Benchmark Report (v${CONFIG_VERSION}) — ${visibleRows.length} plies</h1>
<div class="bar">
  <select id="flt">
    <option value="all">All plies (${visibleRows.length})</option>
    <option value="changed">Changed since baseline (${visibleRows.filter((r) => r.changed).length})</option>
    <option value="generic">Generic error fallbacks (${visibleRows.filter((r) => r.generic).length})</option>
  </select>
  <select id="lbl">
    <option value="">All labels</option>
    ${['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder', 'book'].map((l) => `<option value="${l}">${l}</option>`).join('')}
  </select>
  <input id="q" placeholder="Search text or SAN..." />
  <span id="cnt"></span>
</div>
<table><thead><tr><th>Ply</th><th>Move</th><th>Label</th><th>Ours (v${CONFIG_VERSION})</th><th>Chess.com</th></tr></thead><tbody id="tb"></tbody></table>
<script>
const ROWS = ${JSON.stringify(visibleRows)};
const tb = document.getElementById('tb'), flt = document.getElementById('flt'), lbl = document.getElementById('lbl'), q = document.getElementById('q'), cnt = document.getElementById('cnt');
function esc(s){return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function render(){
  const fv = flt.value, lv = lbl.value, qv = q.value.toLowerCase();
  const list = ROWS.filter(r => {
    if (fv === 'changed' && !r.changed) return false;
    if (fv === 'generic' && !r.generic) return false;
    if (lv && r.ourLabel !== lv) return false;
    if (qv && !(r.san.toLowerCase().includes(qv) || r.ours.toLowerCase().includes(qv) || r.theirs.toLowerCase().includes(qv))) return false;
    return true;
  });
  cnt.textContent = list.length + ' shown';
  tb.innerHTML = list.slice(0, 500).map(r => '<tr class="'+(r.changed?'chg':'')+'"><td>'+esc(r.key)+'</td><td><b>'+esc(r.san)+'</b></td><td><span class="tag">'+esc(r.ourLabel)+' / '+esc(r.ccLabel)+'</span></td><td>'+(r.changed?'<span class="old">'+esc(r.prev||'(empty)')+'</span>':'')+esc(r.ours||'(empty)')+'</td><td>'+esc(r.theirs)+'</td></tr>').join('');
}
[flt, lbl, q].forEach(el => el.addEventListener('input', render));
render();
</script></body></html>`;
  fs.writeFileSync(HTML_PATH, html);
  console.log(`Wrote filterable HTML report to ${HTML_PATH}`);
}
