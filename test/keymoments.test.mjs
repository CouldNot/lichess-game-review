import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markKeyMoments, arrowForPly, formatEval, explainPly } from '../extension/core/keymoments.js';

test('markKeyMoments picks opening exit, critical moves, turning points, and final ply', () => {
  const plies = [
    { ply: 1, color: 'white', san: 'e4', label: 'book', loss: 0, evalAfter: { cp: 30 } },
    { ply: 2, color: 'black', san: 'c5', label: 'book', loss: 0, evalAfter: { cp: 25 } },         // last book -> key
    { ply: 3, color: 'white', san: 'Nf3', label: 'best', loss: 0, evalAfter: { cp: 30 } },        // plain best -> not key
    { ply: 4, color: 'black', san: 'g5', label: 'blunder', loss: 0.35, evalAfter: { cp: 280 } },  // blunder -> key
    { ply: 5, color: 'white', san: 'd4', label: 'best', loss: 0, evalAfter: { cp: 290 } },        // best after blunder, same bucket -> not key
    { ply: 6, color: 'black', san: 'h6', label: 'mistake', loss: 0.05, evalAfter: { cp: 360 } },  // mistake -> key
    { ply: 7, color: 'white', san: 'Bxg5', label: 'brilliant', loss: 0, evalAfter: { cp: 500 } }, // brilliant -> key
    { ply: 8, color: 'black', san: 'hxg5', label: 'good', loss: 0.03, evalAfter: { cp: 520 } },   // final ply -> key
  ];
  assert.deepEqual(markKeyMoments(plies), [false, true, false, true, false, true, true, true]);
});

test('arrowForPly matches chess.com 4-color convention', () => {
  // Own blunder -> red punishment reply
  assert.deepEqual(arrowForPly({ color: 'white', label: 'blunder', reply: 'e5g6', best: 'a7a5', uci: 'f7f6' }, 'white'),
    { from: 'e5', to: 'g6', color: 'red' });
  // Opponent tactical mistake (e.g. 18...f6 allowing Ng6 fork) -> blue opportunity arrow for viewer
  assert.deepEqual(arrowForPly({ color: 'black', label: 'mistake', tacticalError: true, reply: 'e5g6', best: 'a7a5', uci: 'f7f6' }, 'white'),
    { from: 'e5', to: 'g6', color: 'blue' });
  // Positional mistake / miss / inaccuracy -> green best move
  assert.deepEqual(arrowForPly({ color: 'white', label: 'miss', best: 'b3d5', uci: 'c2c3' }, 'white'),
    { from: 'b3', to: 'd5', color: 'green' });
  assert.deepEqual(arrowForPly({ color: 'white', label: 'mistake', tacticalError: false, best: 'b2b3', uci: 'a1b1' }, 'white'),
    { from: 'b2', to: 'b3', color: 'green' });
  // Brilliant -> orange arrow showing opponent capturing the sacrificed piece
  assert.deepEqual(arrowForPly({ color: 'white', label: 'brilliant', to: 'f7', reply: 'e8f7', uci: 'c4f7' }, 'white'),
    { from: 'e8', to: 'f7', color: 'orange' });
  // Plain best -> no arrow
  assert.equal(arrowForPly({ color: 'white', label: 'best', uci: 'e2e4', best: 'e2e4' }, 'white'), null);
  // Coach branch alignment: mistake/inaccuracy with explainBranch === 'allows' shows reply arrow (red/blue); 'misses' shows green
  assert.deepEqual(arrowForPly({ color: 'white', label: 'mistake', tacticalError: false, explainBranch: 'allows', reply: 'd5c3', best: 'h1h4', uci: 'b2b3' }, 'white'),
    { from: 'd5', to: 'c3', color: 'red' });
  assert.deepEqual(arrowForPly({ color: 'black', label: 'inaccuracy', explainBranch: 'allows', reply: 'd5c3', best: 'h1h4', uci: 'b2b3' }, 'white'),
    { from: 'd5', to: 'c3', color: 'blue' });
  assert.deepEqual(arrowForPly({ color: 'white', label: 'mistake', tacticalError: true, explainBranch: 'misses', reply: 'd5c3', best: 'h1h4', uci: 'b2b3' }, 'white'),
    { from: 'h1', to: 'h4', color: 'green' });
});

test('formatEval formats centipawns and mates from White POV', () => {
  assert.equal(formatEval({ cp: 37 }), '+0.37');
  assert.equal(formatEval({ cp: -142 }), '-1.42');
  assert.equal(formatEval({ cp: 0 }), '0.00');
  assert.equal(formatEval({ mate: 3 }), 'M3');
  assert.equal(formatEval({ mate: -2 }), '-M2');
});

test('explainPly includes reply hint on tactical errors and best hint on misses', () => {
  assert.match(explainPly({ san: 'Nxe5', label: 'brilliant' }), /Brilliant/);
  assert.match(explainPly({ san: 'Bxg7', label: 'great' }, { label: 'miss' }), /punishes/);
  assert.match(explainPly({ san: 'Bxg6', label: 'miss', bestSan: 'Qxd2#' }), /Qxd2# was best/);
  assert.match(explainPly({ san: 'f6', label: 'mistake', tacticalError: true, replySan: 'Ng6' }), /Allows Ng6/);
  assert.match(explainPly({ san: 'Bh6', label: 'blunder', replySan: 'Bxh6' }), /Allows Bxh6/);
});
