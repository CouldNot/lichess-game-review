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
  // a chess.com game: its ratings are on chess.com's scale already
  const ratings = { white: game.players.white.rating, black: game.players.black.rating };
  try { return await analyzeGame({ sans: game.moves.split(' '), book, evaluate: pool.evaluate, ratings }); }
  finally { pool.terminate(); }
}

test('reference game: labels, popup, and determinism across worker counts', async () => {
  const a = await review(4);
  const b = await review(2);
  assert.deepEqual(a, b, 'same output regardless of worker count');

  // chess.com's labels for this game (fixture `chessCom`, by ply). Calibration moves individual
  // labels around, so the test checks the overall match instead of each label.
  const ref = Object.entries(game.chessCom);
  const matched = ref.filter(([ply, label]) => a.plies[Number(ply) - 1].label === label).length;
  assert.ok(matched >= 10, `${matched} of ${ref.length} chess.com labels matched`);
  assert.equal(a.plies[0].label, 'book');
  assert.equal(a.plies[16].label, 'great');   // 9.Bxg7
  assert.equal(a.plies[17].label, 'best');    // 9...Kxg7 recapture is not Great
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
