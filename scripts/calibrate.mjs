// Compares our labels with chess.com's Game Reviews and tunes the classification thresholds.
// Needs the engine cache from scripts/calib-eval.mjs.
//
//   node scripts/calibrate.mjs [file]                 score the current settings (config.js)
//   node scripts/calibrate.mjs [file] --sweep         tune the settings, then score the result
//   node scripts/calibrate.mjs [file] --params p.json score settings saved by a sweep
//
// The default file is the training set, calibration/chesscom-reviews.jsonl. The second set,
// calibration/chesscom-reviews-2.jsonl, is held out: score it only once tuning is finished.
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { CLASSIFY, POPUP_ORDER } from '../extension/core/config.js';
import { preparePlies, classificationInput, labelPlies } from '../extension/core/analyze.js';
import { parsePgn, readJsonl } from './calib-lib.mjs';

const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
// chess.com marks every move with these labels in the move list, so per-move truth is complete.
const FULLY_MARKED = ['brilliant', 'great', 'mistake', 'blunder'];

const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 1) && true : false; };
const opt = (f) => { const i = args.indexOf(f); return i >= 0 ? args.splice(i, 2)[1] : null; };
const sweep = flag('--sweep');
// chess.com publishes its expected-points cut-offs; tune them only when asked.
const freeCutoffs = flag('--free-cutoffs');
const paramsFile = opt('--params');
const outFile = opt('--out') || 'calibration/tuned-params.json';
const file = args[0] || 'calibration/chesscom-reviews.jsonl';

// ---- load games and engine results once ---------------------------------------------------
const evals = new Map();
for (const l of fs.readFileSync(process.env.CACHE || 'calibration/cache/evals.jsonl', 'utf8').split('\n')) if (l) { const r = JSON.parse(l); evals.set(r.fen, r.lines); }
const book = JSON.parse(fs.readFileSync('extension/data/book.json', 'utf8'));

const games = readJsonl(file, fs).map((g) => {
  const sans = parsePgn(g.pgn);
  const prepared = preparePlies(sans, book);
  const missing = prepared.filter((p) => !evals.has(p.fenBefore) || (!p.terminal && !evals.has(p.fenAfter)));
  if (missing.length) throw new Error(`${g.url}: ${missing.length} positions not in the engine cache; run calib-eval.mjs`);
  const input = classificationInput(prepared, evals).map((p) => ({ ...p, rating: g[p.color].rating }));
  const truth = new Map(); // ply -> chess.com label, for marked moves
  for (const m of g.marked_moves) {
    const mm = /^(\d+)(\.\.\.|\.)/.exec(m.move);
    truth.set(2 * Number(mm[1]) - (mm[2] === '.' ? 1 : 0), m.label);
  }
  return { url: g.url, ratings: { white: g.white.rating, black: g.black.rating }, counts: g.counts, input, truth };
});

// ---- scoring ------------------------------------------------------------------------------
const popupOf = (counts) => POPUP_ORDER.filter((l) => counts[l] > 0).slice(0, 3).map((l) => `${l}:${counts[l]}`).join(' ');

function score(P, { detail = false } = {}) {
  const tot = { ours: {}, theirs: {} };
  for (const l of LABELS) { tot.ours[l] = 0; tot.theirs[l] = 0; }
  const full = Object.fromEntries(FULLY_MARKED.map((l) => [l, { tp: 0, fp: 0, fn: 0 }]));
  const miss = { marked: 0, ours: 0 };
  const confusion = {};
  let countL1 = 0, sides = 0, popupExact = 0, popupWithin1 = 0, markedAgree = 0, marked = 0;
  for (const g of games) {
    const labels = labelPlies(g.input, P);
    for (const side of ['white', 'black']) {
      const ours = Object.fromEntries(LABELS.map((l) => [l, 0]));
      for (const p of labels) if (p.color === side && p.label in ours) ours[p.label]++;
      const theirs = g.counts[side];
      let within1 = true;
      for (const l of LABELS) {
        const d = Math.abs(ours[l] - theirs[l]);
        countL1 += d; tot.ours[l] += ours[l]; tot.theirs[l] += theirs[l];
        if (POPUP_ORDER.includes(l) && d > 1) within1 = false;
      }
      sides++;
      if (popupOf(ours) === popupOf(theirs)) popupExact++;
      if (within1 && POPUP_ORDER.filter((l) => ours[l] > 0).slice(0, 3).join() === POPUP_ORDER.filter((l) => theirs[l] > 0).slice(0, 3).join()) popupWithin1++;
    }
    for (const p of labels) {
      const t = g.truth.get(p.ply);
      for (const l of FULLY_MARKED) {
        if (p.label === l && t === l) full[l].tp++;
        else if (p.label === l) full[l].fp++;
        else if (t === l) full[l].fn++;
      }
      if (t === 'miss') { miss.marked++; if (p.label === 'miss') miss.ours++; }
      if (t) {
        marked++; if (p.label === t) markedAgree++;
        if (detail) { const k = `${t} -> ${p.label}`; confusion[k] = (confusion[k] || 0) + 1; }
      }
    }
  }
  const plyErrors = Object.values(full).reduce((a, x) => a + x.fp + x.fn, 0) + (miss.marked - miss.ours);
  return {
    objective: countL1 + 2 * plyErrors,
    countL1, perSide: countL1 / sides, plyErrors,
    markedAgree: markedAgree / marked, marked,
    popupExact: popupExact / sides, popupWithin1: popupWithin1 / sides,
    full, miss, tot, confusion,
  };
}

function report(name, s) {
  const pct = (x) => (100 * x).toFixed(1) + '%';
  console.log(`\n== ${name} (${games.length} games, ${file})`);
  console.log(`marked moves matching: ${pct(s.markedAgree)} of ${s.marked}`);
  console.log(`popup exactly right: ${pct(s.popupExact)} of sides; same three labels, each within 1: ${pct(s.popupWithin1)}`);
  console.log(`table difference: ${s.perSide.toFixed(2)} moves per side (sum of |ours - theirs| over all labels)`);
  console.log('label        ours  theirs   per-move precision / recall (fully marked labels)');
  for (const l of LABELS) {
    const f = s.full[l];
    const pr = f ? `   ${pct(f.tp / (f.tp + f.fp || 1)).padStart(6)} / ${pct(f.tp / (f.tp + f.fn || 1)).padStart(6)}` : l === 'miss' ? `   marked misses we call miss: ${s.miss.ours}/${s.miss.marked}` : '';
    console.log(`${l.padEnd(11)} ${String(s.tot.ours[l]).padStart(5)} ${String(s.tot.theirs[l]).padStart(7)}${pr}`);
  }
  if (Object.keys(s.confusion).length) {
    console.log('most common disagreements on marked moves (chess.com -> ours):');
    Object.entries(s.confusion).filter(([k]) => { const [a, b] = k.split(' -> '); return a !== b; })
      .sort((a, b) => b[1] - a[1]).slice(0, 12).forEach(([k, v]) => console.log(`  ${String(v).padStart(4)}  ${k}`));
  }
}

// ---- tuning: coordinate descent over a grid per parameter ----------------------------------
const clone = (x) => JSON.parse(JSON.stringify(x));
const get = (o, path) => path.split('.').reduce((a, k) => a[k], o);
const set = (o, path, v) => { const ks = path.split('.'); ks.slice(0, -1).reduce((a, k) => a[k], o)[ks.at(-1)] = v; };
const range = (a, b, step) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => +(a + i * step).toFixed(6));

const GRID = {
  'winK': range(0.0025, 0.0070, 0.0002),
  'winKPerKRating': range(0, 0.8, 0.05),
  'carry': [false, true],
  'bestTolerance': range(0, 0.02, 0.0025),
  'ep.excellent': range(0.01, 0.05, 0.005),
  'ep.good': range(0.03, 0.10, 0.005),
  'ep.inaccuracy': range(0.05, 0.16, 0.01),
  'ep.mistake': range(0.10, 0.35, 0.01),
  'bookMaxPly': range(10, 40, 2),
  'blunderLoss': [0, 1, 2, 3],
  'great.onlyMoveGap': range(0.05, 0.30, 0.01),
  'great.punishGap': range(0, 0.20, 0.01),
  'great.alreadyWonEp': range(0.85, 1.0, 0.01),
  'brilliant.minSacrifice': [1, 2, 3],
  'brilliant.maxLoss': range(0, 0.06, 0.005),
  'brilliant.minEpAfter': range(0.2, 0.7, 0.05),
  'brilliant.maxEpWithout': range(0.6, 1.0, 0.05),
  'bucket.equal': range(0.15, 0.45, 0.025),
  'bucket.winning': range(0.55, 0.85, 0.025),
};

function tune(start) {
  let best = clone(start), bestScore = score(best).objective;
  console.log(`start objective ${bestScore}`);
  for (let round = 1; round <= 4; round++) {
    let improved = false;
    for (const [path, values] of Object.entries(GRID)) {
      if (path.startsWith('ep.') && !freeCutoffs) continue;
      let pick = get(best, path);
      for (const v of values) {
        const trial = clone(best); set(trial, path, v);
        const o = score(trial).objective;
        if (o < bestScore) { bestScore = o; pick = v; improved = true; }
      }
      set(best, path, pick);
    }
    console.log(`round ${round}: objective ${bestScore}`);
    if (!improved) break;
  }
  return best;
}

let P = paramsFile ? JSON.parse(fs.readFileSync(paramsFile, 'utf8')) : clone(CLASSIFY);
report(paramsFile ? `settings from ${paramsFile}` : 'current settings (config.js)', score(P, { detail: true }));
if (sweep) {
  P = tune(P);
  fs.writeFileSync(outFile, JSON.stringify(P, null, 2) + '\n');
  report(`tuned settings (saved to ${outFile})`, score(P, { detail: true }));
}
