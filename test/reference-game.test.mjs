// Runs the real engine on the reference game. Slow-ish (a few seconds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeGame } from '../extension/core/analyze.js';
import { createNodePool } from './node-engine.mjs';

const game = JSON.parse(readFileSync(new URL('./fixtures/reference-game.json', import.meta.url)));
const book = JSON.parse(readFileSync(new URL('../extension/data/book.json', import.meta.url)));

async function review(workers) {
  const pool = await createNodePool(workers);
  try { return await analyzeGame({ sans: game.moves.split(' '), book, evaluate: pool.evaluate }); }
  finally { pool.terminate(); }
}

test('reference game: labels, popup, and determinism across worker counts', async () => {
  const a = await review(4);
  const b = await review(2);
  assert.deepEqual(a, b, 'same output regardless of worker count');

  const label = (ply) => a.plies[ply - 1].label;
  assert.equal(label(1), 'book');
  assert.equal(label(4), 'mistake');   // 2...Nc6
  assert.equal(label(12), 'book');     // 6...Nf6, by transposition
  assert.equal(label(15), 'blunder');  // 8.Bh6
  assert.equal(label(16), 'miss');     // 8...d5
  assert.equal(label(17), 'great');    // 9.Bxg7
  assert.equal(label(18), 'best');     // 9...Kxg7 recapture is not Great
  assert.equal(label(24), 'great');    // 12...Nxd4
  assert.equal(label(32), 'miss');     // 16...Bxg6 missed Qxd2#

  // chess.com's popup for Black showed Great 1, Best 5, Excellent 1.
  assert.deepEqual(a.summary.black.popup.map((c) => [c.label, c.count]), game.chessComPopupBlack);
});

test("Legal's trap: 5.Nxe5! is Brilliant", async () => {
  const legal = JSON.parse(readFileSync(new URL('./fixtures/legal-trap.json', import.meta.url)));
  const pool = await createNodePool(4);
  try {
    const r = await analyzeGame({ sans: legal.moves.split(' '), book, evaluate: pool.evaluate });
    assert.equal(r.plies[8].san, 'Nxe5');
    assert.equal(r.plies[8].label, 'brilliant');
    assert.equal(r.plies.filter((p) => p.label === 'brilliant').length, 1);
  } finally { pool.terminate(); }
});
