import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chessComRating } from '../extension/core/rating.js';

test('lichess -> chess.com ratings follow the ChessGoals table', () => {
  assert.equal(chessComRating(1755, 'blitz'), 1500);       // table row: chess.com blitz 1500 = lichess blitz 1755
  assert.equal(chessComRating(1735, 'bullet'), 1385);      // lichess bullet 1735 -> blitz 1500 -> chess.com bullet 1385
  assert.equal(chessComRating(1905, 'rapid'), 1655);       // lichess rapid 1905 -> blitz 1500 -> chess.com rapid 1655
  assert.equal(chessComRating(1900, 'classical'), 1655);   // classical maps to chess.com rapid
  assert.equal(chessComRating(1770, 'blitz'), 1525);       // halfway between rows
  assert.equal(chessComRating(undefined, 'blitz'), chessComRating(1500, 'blitz'));
  assert.ok(chessComRating(600, 'blitz') >= 100);           // below the table: extended, floored
  for (let r = 800; r < 3000; r += 50) assert.ok(chessComRating(r + 50, 'blitz') > chessComRating(r, 'blitz'));
});
