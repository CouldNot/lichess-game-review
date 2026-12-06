// Checks calibration/chesscom-reviews.jsonl: JSON, PGN replays, marked moves match the PGN,
// marked moves fit the counts, and the counts add up to each side's moves
// (chess.com's table leaves out forced moves, where only one move was legal).
// Usage: node scripts/validate-reviews.mjs [file]
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const LABELS = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const file = process.argv[2] || 'calibration/chesscom-reviews.jsonl';
const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
const strip = (s) => s.replace(/[+#?!]+$/, '');

export function parsePgnMoves(pgn) {
  return pgn.replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, ' ')
    .split(/\s+/).filter(Boolean);
}

const problems = [];
const seen = new Set();
const stats = { games: 0, plies: 0, marked: 0, bySource: {}, byLabel: {}, ratings: [], tc: {}, sumMismatch: 0 };
lines.forEach((line, i) => {
  const where = `line ${i + 1}`;
  let g;
  try { g = JSON.parse(line); } catch (e) { problems.push(`${where}: bad JSON`); return; }
  const id = g.url;
  if (seen.has(id)) problems.push(`${where}: duplicate ${id}`);
  seen.add(id);
  stats.games++;
  stats.bySource[g.source] = (stats.bySource[g.source] || 0) + 1;
  stats.tc[g.time_control] = (stats.tc[g.time_control] || 0) + 1;
  for (const c of ['white', 'black']) if (typeof g[c]?.rating === 'number') stats.ratings.push(g[c].rating); else problems.push(`${where}: ${c} rating missing`);
  if (g.collector_notes) problems.push(`${where}: note: ${g.collector_notes}`);
  const sans = parsePgnMoves(g.pgn || '');
  const chess = new Chess();
  const played = [];
  const forced = { white: 0, black: 0 };
  for (const s of sans) {
    if (chess.moves().length === 1) forced[chess.turn() === 'w' ? 'white' : 'black']++;
    try { played.push(chess.move(s).san); } catch { problems.push(`${where}: illegal move "${s}" at ply ${played.length + 1} (${id})`); return; }
  }
  stats.plies += played.length;
  const marked = { white: {}, black: {} };
  for (const m of g.marked_moves || []) {
    const mm = /^(\d+)(\.\.\.|\.)\s*(\S+)$/.exec(m.move.trim());
    if (!mm) { problems.push(`${where}: can't parse marked move "${m.move}"`); continue; }
    const ply = 2 * Number(mm[1]) - (mm[2] === '.' ? 1 : 0);
    const side = mm[2] === '.' ? 'white' : 'black';
    if (!LABELS.includes(m.label)) problems.push(`${where}: unknown label "${m.label}"`);
    if (strip(played[ply - 1] ?? '') !== strip(mm[3])) problems.push(`${where}: marked ${m.move} but ply ${ply} is ${played[ply - 1]} (${id})`);
    marked[side][m.label] = (marked[side][m.label] || 0) + 1;
    stats.marked++;
    stats.byLabel[m.label] = (stats.byLabel[m.label] || 0) + 1;
  }
  for (const side of ['white', 'black']) {
    const counts = g.counts?.[side];
    if (!counts) { problems.push(`${where}: counts.${side} missing`); continue; }
    for (const l of LABELS) if ((marked[side][l] || 0) > (counts[l] ?? 0)) problems.push(`${where}: ${side} has ${marked[side][l]} marked ${l} but table says ${counts[l]} (${id})`);
    const sum = LABELS.reduce((a, l) => a + (counts[l] || 0), 0);
    const moves = (side === 'white' ? Math.ceil(played.length / 2) : Math.floor(played.length / 2)) - forced[side];
    if (sum !== moves) { stats.sumMismatch++; problems.push(`${where}: ${side} counts sum ${sum} but side made ${moves} unforced moves (${id})`); }
  }
});
stats.ratings.sort((a, b) => a - b);
const r = stats.ratings, q = (p) => r[Math.floor(p * (r.length - 1))];
console.log(JSON.stringify({ ...stats, ratings: { min: r[0], p25: q(0.25), median: q(0.5), p75: q(0.75), max: r.at(-1) } }, null, 1));
console.log(`\n${problems.length} problems`);
for (const p of problems) console.log(' -', p);
