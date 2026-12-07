import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFork, detectPinOrSkewer, detectFreeCapture, explainMove } from '../extension/core/explain.js';

test('detectFork identifies piece forks and royal forks', () => {
  // White knight e5 -> g6 forks Black queen on e7 and rook on f8
  const fen = 'r4rk1/3bq1pp/p2npp2/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
  assert.deepEqual(detectFork(fen, 'e5g6'), { pieces: ['queen', 'rook'] });
});

test('detectPinOrSkewer distinguishes pins and skewers', () => {
  // White bishop c4 -> b5 pins Black knight on c6 to Black king on e8
  const pinFen = '4k3/8/2n5/8/2B5/8/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(pinFen, 'c4b5'), { kind: 'pin', front: 'knight', back: 'king' });

  // White bishop e3 -> c5 skewers Black king on e7 and Black rook on f8
  const skewerFen = '5r2/4k3/8/8/8/4B3/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(skewerFen, 'e3c5'), { kind: 'skewer', front: 'king', back: 'rook' });
});

test('detectFreeCapture catches undefended piece captures', () => {
  // Black knight on b3 is undefended, White pawn on a2 captures it
  const fen = '4k3/8/8/8/8/1n6/P7/4K3 w - - 0 1';
  assert.equal(detectFreeCapture(fen, 'a2b3'), 'knight');
});

test('explainMove produces insightful motif-specific coach messages', () => {
  const forkFen = 'r4rk1/3bq1pp/p2npp2/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
  assert.equal(
    explainMove({ label: 'blunder', san: 'f6', color: 'black', tacticalError: true, fenAfter: forkFen, replyUci: 'e5g6', replySan: 'Ng6' }),
    'Allows Ng6, forking the queen and rook.',
  );
  const skewerFen = '5r2/4k3/8/8/8/4B3/8/4K3 w - - 0 1';
  assert.equal(
    explainMove({ label: 'blunder', san: 'Ke7', color: 'black', tacticalError: true, fenAfter: skewerFen, replyUci: 'e3c5', replySan: 'Bc5+' }),
    'Allows a skewer with Bc5+ (king and rook).',
  );
  assert.equal(
    explainMove({ label: 'blunder', san: 'Kh1', color: 'white', tacticalError: true, replyScore: { mate: 2 } }),
    'Allows checkmate in 2.',
  );
  assert.equal(
    explainMove({ label: 'miss', san: 'Bxg6', color: 'black', bestSan: 'Qxd2#', bestScore: { mate: 1 } }),
    'Missed forced checkmate (Qxd2#).',
  );
  assert.equal(
    explainMove({ label: 'brilliant', san: 'Bxf7+', color: 'white' }),
    'Brilliant bishop sacrifice!',
  );
  assert.equal(
    explainMove({ label: 'book', san: 'Nf6', color: 'black', keyMoment: true, openingName: 'Sicilian Defense' }),
    'Book move — Sicilian Defense.',
  );
  assert.equal(
    explainMove({ label: 'best', san: 'Nf3', color: 'white', keyMoment: false }),
    '',
  );
});
