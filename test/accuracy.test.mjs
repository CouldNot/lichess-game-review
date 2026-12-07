import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameAccuracy } from '../extension/core/accuracy.js';

test('gameAccuracy returns 100 for perfect play and lower for blunders', () => {
  const perfect = [
    { color: 'white', evalAfter: { cp: 20 } },
    { color: 'black', evalAfter: { cp: 20 } },
    { color: 'white', evalAfter: { cp: 25 } },
    { color: 'black', evalAfter: { cp: 20 } },
  ];
  assert.deepEqual(gameAccuracy(perfect), { white: 100, black: 100 });

  const blundered = [
    { color: 'white', evalAfter: { cp: 20 } },
    { color: 'black', evalAfter: { cp: 20 } },
    { color: 'white', evalAfter: { cp: -400 } }, // huge White blunder
    { color: 'black', evalAfter: { cp: -400 } },
  ];
  const acc = gameAccuracy(blundered);
  assert.equal(acc.black, 100);
  assert.ok(acc.white < 50 && acc.white >= 0, `expected White accuracy < 50, got ${acc.white}`);
});

test('gameAccuracy handles book moves with null evalAfter and forced mates', () => {
  const plies = [
    { color: 'white', evalAfter: null },
    { color: 'black', evalAfter: null },
    { color: 'white', evalAfter: { mate: 3 } },
    { color: 'black', evalAfter: { mate: 2 } },
  ];
  const acc = gameAccuracy(plies);
  assert.equal(acc.white, 100);
  assert.ok(acc.black >= 0 && acc.black <= 100);
});
