// Pick a deterministic, rating- and speed-stratified blind cohort from a public Lichess PGN stream.
// Usage: zstd -dc archive.pgn.zst | node scripts/sample-coach-games.mjs - cohort.pgn seed [gamesPerStratum]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';

const [input, output, seed, quota = '2'] = process.argv.slice(2);
const count = Number(quota);
if (!input || !output || !seed || !Number.isInteger(count) || count < 1) {
  throw new Error('Pass an input path (or -), an output PGN, a seed, and an optional positive quota');
}
const buckets = new Map();

function sample(pgn) {
  // A ranged archive download can end in the middle of one game.
  if (!/\s(?:1-0|0-1|1\/2-1\/2)\s*$/.test(pgn) || !/\b8\./.test(pgn)) return;
  const headers = new Map([...pgn.matchAll(/^\[(\w+) "([^"]*)"\]/gm)].map(([, key, value]) => [key, value]));
  if (headers.get('SetUp') === '1' || (headers.has('Variant') && headers.get('Variant') !== 'Standard')) return;
  const speed = headers.get('Event')?.match(/\b(blitz|rapid|classical)\b/i)?.[1]?.toLowerCase();
  const site = headers.get('Site');
  const ratings = [Number(headers.get('WhiteElo')), Number(headers.get('BlackElo'))];
  if (!speed || !site?.startsWith('https://lichess.org/') || ratings.some((rating) => !Number.isFinite(rating) || rating < 500)) return;
  const mean = (ratings[0] + ratings[1]) / 2;
  const stratum = `${speed}/${mean < 1450 ? 'under1450' : mean < 1900 ? '1450–1899' : '1900plus'}`;
  const bucket = buckets.get(stratum) ?? [];
  if (bucket.some((row) => row.site === site)) return;
  const hash = createHash('sha256').update(seed + '\0' + site).digest('hex');
  bucket.push({ site, hash, pgn });
  bucket.sort((a, b) => a.hash.localeCompare(b.hash));
  if (bucket.length > count) bucket.pop();
  buckets.set(stratum, bucket);
}

let game = [];
const records = createInterface({ input: input === '-' ? process.stdin : fs.createReadStream(input), crlfDelay: Infinity });
for await (const line of records) {
  if (line.startsWith('[Event ') && game.length) {
    sample(game.join('\n'));
    game = [];
  }
  game.push(line);
}
sample(game.join('\n'));
const selected = [...buckets].sort(([left], [right]) => left.localeCompare(right))
  .flatMap(([, bucket]) => bucket.map(({ pgn }) => pgn.trim()));
if (!selected.length) throw new Error('No complete standard Lichess games matched the strata');
fs.writeFileSync(output, selected.join('\n\n') + '\n');
console.log(`Selected ${selected.length} games across ${buckets.size} strata.`);
