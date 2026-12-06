import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materialBalance, settledBalance } from '../extension/core/analyze.js';
import { classifyPlies } from '../extension/core/classify.js';

test('material balance from each side', () => {
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  assert.equal(materialBalance(fen, 'w'), -2);
  assert.equal(materialBalance(fen, 'b'), 2);
});

test('a knight fork is counted once the rook falls', () => {
  // Nc7+ forks king and rook: Kd7, Nxa8. Black ends 5 pawns worse off than it started.
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  assert.equal(settledBalance(fen, ['b5c7', 'e8d7', 'c7a8'], 'b') - materialBalance(fen, 'b'), -5);
});

test('an exchange in progress is counted whole', () => {
  // exd5 has just won a knight and black has no recapture: White is 3 up once the line goes quiet.
  const fen = '4k3/8/8/3n4/4P3/8/8/3QK3 w - - 0 1';
  const fenAfter = '4k3/8/8/3P4/8/8/8/3QK3 b - - 0 1'; // after exd5
  assert.equal(settledBalance(fenAfter, ['e8d7', 'd1g4'], 'w') - materialBalance(fen, 'w'), 3);
});

const base = { to: 'e4', captured: false, legalMoves: 20, book: false, uci: 'b2b3',
  best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: -10 } } };

test('a big drop that loses material is a Blunder', () => {
  const [r] = classifyPlies([{ ...base, played: { cp: -300 }, playedMaterial: -3, bestMaterial: 0 }]);
  assert.equal(r.label, 'blunder');
});

test('a big drop that allows mate is a Blunder', () => {
  const [r] = classifyPlies([{ ...base, played: { mate: -2 }, playedMaterial: 0, bestMaterial: 0 }]);
  assert.equal(r.label, 'blunder');
});

test('a big drop with no material lost is only a Mistake', () => {
  const [r] = classifyPlies([{ ...base, played: { cp: -300 }, playedMaterial: 0, bestMaterial: 0 }]);
  assert.equal(r.label, 'mistake');
});

test('missing a material win is a Miss', () => {
  const [r] = classifyPlies([{ ...base, best: { uci: 'a2a3', score: { cp: 300 } }, played: { cp: 0 }, playedMaterial: 0, bestMaterial: 3 }]);
  assert.equal(r.label, 'miss');
});
