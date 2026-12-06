import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPlies as classifyWith } from '../extension/core/classify.js';
import { CLASSIFY } from '../extension/core/config.js';
import { expectedPoints } from '../extension/core/winprob.js';
import { popupCounters, countLabels } from '../extension/core/counters.js';

// These tests check the classifier's logic, so they pin the thresholds instead of using the tuned
// values in config.js (which change whenever calibration does).
const P = {
  ...CLASSIFY, winK: 0.00368208, winKPerKRating: 0, bestTolerance: 0.005, bookMaxPly: 30, blunderLoss: 2,
  great: { onlyMoveGap: 0.15, punishGap: 0.05, alreadyWonEp: 0.97 }, bucket: { equal: 0.30, winning: 0.70 },
};
const classifyPlies = (plies) => classifyWith(plies, P);

const base = { to: 'e4', captured: false, legalMoves: 20, book: false };
const ply = (o) => ({ ...base, uci: 'a2a3', best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: 0 } }, ...o });

test('expected points: curve and mate', () => {
  assert.equal(expectedPoints({ cp: 0 }), 0.5);
  assert.ok(expectedPoints({ cp: 300 }) > 0.74 && expectedPoints({ cp: 300 }) < 0.76);
  assert.equal(expectedPoints({ mate: 3 }), 1);
  assert.equal(expectedPoints({ mate: -2 }), 0);
  assert.equal(expectedPoints({ cp: 5000 }), expectedPoints({ cp: 1000 }));
});

test('loss thresholds', () => {
  const lab = (cpPlayed) => classifyPlies([ply({ uci: 'b2b3', played: { cp: cpPlayed }, playedMaterial: -3 })])[0].label;
  assert.equal(lab(0), 'best');          // within noise of the top move
  assert.equal(lab(-8), 'excellent');
  assert.equal(lab(-25), 'good');
  assert.equal(lab(-60), 'inaccuracy');
  assert.equal(lab(-150), 'mistake');
  assert.equal(lab(-300), 'blunder');
});

test('book and forced take priority', () => {
  assert.equal(classifyPlies([ply({ book: true, uci: 'b2b3', played: { cp: -300 } })])[0].label, 'book');
  assert.equal(classifyPlies([ply({ legalMoves: 1 })])[0].label, 'forced');
});

test('miss: failing to punish an error, including a missed mate', () => {
  const blunder = ply({ uci: 'b2b3', played: { cp: -300 }, playedMaterial: -3 });
  const r = classifyPlies([blunder, ply({ uci: 'b7b6', best: { uci: 'd8h4', score: { cp: 300 } }, played: { cp: 0 } })]);
  assert.deepEqual(r.map((x) => x.label), ['blunder', 'miss']);
  const mate = classifyPlies([blunder, ply({ uci: 'b7b6', best: { uci: 'd1h5', score: { mate: 1 } }, played: { cp: 0 } })]);
  assert.equal(mate[1].label, 'miss');
});

test('great: punishing an error, but never a trivial recapture', () => {
  const err = ply({ uci: 'b2b3', played: { cp: -300 }, playedMaterial: -3 }); // a blunder
  const punish = ply({ best: { uci: 'a2a3', score: { cp: 100 } }, second: { uci: 'h2h3', score: { cp: 0 } } });
  assert.equal(classifyPlies([err, punish])[1].label, 'great');
  const capture = { ...err, to: 'd5', captured: true };
  const recapture = { ...punish, to: 'd5', captured: true };
  assert.equal(classifyPlies([capture, recapture])[1].label, 'best');
});

test('great: only move that keeps the outcome', () => {
  const only = ply({ best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: -400 } } });
  assert.equal(classifyPlies([only])[0].label, 'great');
});

test('popup shows first three non-zero positive categories', () => {
  const counts = countLabels(['best', 'best', 'great', 'excellent', 'book', 'blunder']);
  assert.deepEqual(popupCounters(counts), [
    { label: 'great', count: 1 }, { label: 'best', count: 2 }, { label: 'excellent', count: 1 },
  ]);
  assert.deepEqual(popupCounters(countLabels(['blunder'])), []);
});
