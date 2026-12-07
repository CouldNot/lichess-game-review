import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markKeyMoments, formatEval, explainPly } from '../extension/core/keymoments.js';

test('markKeyMoments picks opening exit, critical moves, turning points, and final ply', () => {
  const plies = [
    { ply: 1, color: 'white', san: 'e4', label: 'book', loss: 0, evalAfter: { cp: 30 } },
    { ply: 2, color: 'black', san: 'c5', label: 'book', loss: 0, evalAfter: { cp: 25 } },         // last book -> key
    { ply: 3, color: 'white', san: 'Nf3', label: 'best', loss: 0, evalAfter: { cp: 30 } },        // plain best -> not key
    { ply: 4, color: 'black', san: 'g5', label: 'blunder', loss: 0.35, evalAfter: { cp: 280 } },  // blunder -> key
    { ply: 5, color: 'white', san: 'd4', label: 'best', loss: 0, evalAfter: { cp: 290 } },        // best after blunder, same bucket -> not key
    { ply: 6, color: 'black', san: 'h6', label: 'mistake', loss: 0.05, evalAfter: { cp: 360 } },  // tiny mistake (<0.08) -> not key
    { ply: 7, color: 'white', san: 'Bxg5', label: 'brilliant', loss: 0, evalAfter: { cp: 500 } }, // brilliant -> key
    { ply: 8, color: 'black', san: 'hxg5', label: 'good', loss: 0.03, evalAfter: { cp: 520 } },   // final ply -> key
  ];
  assert.deepEqual(markKeyMoments(plies), [false, true, false, true, false, false, true, true]);
});

test('formatEval formats centipawns and mates from White POV', () => {
  assert.equal(formatEval({ cp: 37 }), '+0.37');
  assert.equal(formatEval({ cp: -142 }), '-1.42');
  assert.equal(formatEval({ cp: 0 }), '0.00');
  assert.equal(formatEval({ mate: 3 }), 'M3');
  assert.equal(formatEval({ mate: -2 }), '-M2');
});

test('explainPly includes best move hint on errors and clear text on key moves', () => {
  assert.match(explainPly({ san: 'Nxe5', label: 'brilliant' }), /Brilliant/);
  assert.match(explainPly({ san: 'Bxg7', label: 'great' }, { label: 'miss' }), /punishes/);
  assert.match(explainPly({ san: 'Bxg6', label: 'miss', bestSan: 'Qxd2#' }), /Qxd2# was best/);
  assert.match(explainPly({ san: 'Bh6', label: 'blunder', bestSan: 'Be2' }), /Be2 was best/);
});
