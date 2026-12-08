import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../extension/vendor/chess.js';
import { gradeLookup, hasSpecificReason, referenceArrow, scoreCoach } from '../scripts/coach-scorecard.mjs';

test('reference arrows use the correct board and require one unambiguous move', () => {
  const chess = new Chess();
  const before = chess.fen();
  chess.move('d4');
  const after = chess.fen();
  const green = { from: 'e2', to: 'e4', color: 'green' };
  const red = { from: 'e7', to: 'e5', color: 'red' };
  assert.deepEqual(referenceArrow([green], before, after), { mode: 'better', uci: 'e2e4' });
  assert.deepEqual(referenceArrow([red], before, after), { mode: 'punish', uci: 'e7e5' });
  assert.equal(referenceArrow([green, red], before, after), null);
  assert.equal(referenceArrow([{ ...green, color: 'red' }], before, after), null);
});

test('scorecard separates missing evidence, arrow mode and exact branch', () => {
  const better = { mode: 'better', uci: 'e2e4' };
  const row = { key: 'one', ourLabel: 'mistake', ccLabel: 'mistake', ourArrow: better, ccArrow: better, ours: 'This leaves the knight undefended.' };
  const rows = [row, { ...row, key: 'two', ourArrow: { ...better, uci: 'c2c4' }, ours: '' },
    { ...row, key: 'three', ccArrow: null, ourLabel: 'miss', ours: 'This allows a strong reply.' }];
  const grades = { one: 'tie', two: 'ours_wrong' };
  assert.deepEqual(scoreCoach(rows, ({ key }) => grades[key] && { verdict: grades[key] }), {
    labels: [2, 3], arrows: [2, 2], wrong: [1, 2], concepts: [1, 1], specificity: [1, 3],
    allLabels: [2, 3], arrowEligible: 3, judgeEligible: 3, sameLine: 1,
  });
});

test('deterministic specificity excludes outcome-only text and keeps concrete follow-ups', () => {
  assert.equal(hasSpecificReason('The game was close to equal, but now White has the advantage.'), false);
  assert.equal(hasSpecificReason('This allows a strong reply. The opponent can win a rook.'), true);
});

test('a spurious critical label contributes to the critical label denominator', () => {
  const score = scoreCoach([{ ccLabel: 'best', ourLabel: 'great' }], () => null);
  assert.deepEqual(score.labels, [0, 1]);
  assert.deepEqual(score.arrows, [0, 0]);
});

test('reused mistake judgments require a known and matching arrow route', () => {
  const row = { version: '1', key: 'game#2', ourLabel: 'mistake', fenBefore: 'board', bestPv: 'e2e4', ours: 'a reason' };
  const better = { mode: 'better', uci: 'e2e4' };
  assert.equal(gradeLookup([{ ...row, verdict: 'tie' }], [])({ ...row, ourArrow: better }), undefined);
  const lookup = gradeLookup([{ ...row, ourArrow: better, verdict: 'tie' }], []);
  assert.equal(lookup({ ...row, ourArrow: better }).verdict, 'tie');
  assert.equal(lookup({ ...row, ourArrow: { mode: 'punish', uci: 'e7e5' } }), undefined);
  assert.equal(lookup({ ...row, ourArrow: better, bestPv: 'd2d4' }), undefined);
});
