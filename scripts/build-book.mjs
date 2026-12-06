// Builds extension/data/book.json: every position reached by a prefix of any line in
// lichess-org/chess-openings (CC0). Keys are the first four FEN fields (no move counters),
// so transpositions count as book.
import { writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { positionKey } from '../extension/core/position.js';

const COMMIT = process.env.OPENINGS_REF || 'master';
const base = `https://raw.githubusercontent.com/lichess-org/chess-openings/${COMMIT}/`;
const positions = new Map(); // key -> shortest-line opening name

for (const file of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(base + file + '.tsv');
  if (!res.ok) throw new Error(`${file}.tsv: HTTP ${res.status}`);
  const lines = (await res.text()).trim().split('\n').slice(1);
  for (const line of lines) {
    const [eco, name, pgn] = line.split('\t');
    const chess = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    sans.forEach((san, i) => {
      chess.move(san);
      const key = positionKey(chess.fen());
      const isLast = i === sans.length - 1;
      // Prefer the name of the line that ends exactly here; otherwise keep the first seen.
      if (isLast) positions.set(key, `${eco} ${name}`);
      else if (!positions.has(key)) positions.set(key, '');
    });
  }
}
const out = Object.fromEntries([...positions.entries()].sort());
writeFileSync(new URL('../extension/data/book.json', import.meta.url), JSON.stringify(out));
console.log(`book.json: ${positions.size} positions (chess-openings@${COMMIT})`);
