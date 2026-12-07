import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFork, detectPinOrSkewer, detectFreeCapture, explainMove, personalizeExplanation } from '../extension/core/explain.js';
import { pvToSanLine, pvToLineMoves } from '../extension/core/analyze.js';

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
    'Book move: Sicilian Defense.',
  );
  assert.equal(
    explainMove({ label: 'best', san: 'Nf3', color: 'white', keyMoment: false }),
    '',
  );
});

test('explainMove does not report equal piece trades as losing a piece', () => {
  // Equal bishop trade: Bb4+ Bd2 Bxd2+ Qxd2 (net material = 0)
  const fenBefore = 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P4/4P3/PPP2PPP/RNBQKBNR w KQkq - 0 4';
  const fenAfter = 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P1P2/4P3/PPP3PP/RNBQKBNR b KQkq - 0 4';
  assert.equal(
    explainMove({
      label: 'mistake', san: 'f4', uci: 'f2f4', color: 'white', tacticalError: true,
      fenBefore, fenAfter, replyUci: 'f8b4', replySan: 'Bb4+',
      replyPv: ['f8b4', 'c1d2', 'b4d2', 'd1d2'],
    }),
    'Allows Bb4+.',
  );
  // Also when PV is truncated mid-exchange right before the recapture Qxd2
  assert.equal(
    explainMove({
      label: 'mistake', san: 'f4', uci: 'f2f4', color: 'white', tacticalError: true,
      fenBefore, fenAfter, replyUci: 'f8b4', replySan: 'Bb4+',
      replyPv: ['f8b4', 'c1d2', 'b4d2'],
    }),
    'Allows Bb4+.',
  );
});

test('pvToSanLine and pvToLineMoves format numbered SAN continuation lines', () => {
  const afterF4 = 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P1P2/4P3/PPP3PP/RNBQKBNR b KQkq - 0 4';
  assert.equal(
    pvToSanLine(afterF4, ['f8b4', 'c1d2', 'b4d2', 'd1d2'], 5),
    '4... Bb4+ 5. Bd2 Bxd2+ 6. Qxd2',
  );
  assert.deepEqual(
    pvToLineMoves(afterF4, ['f8b4', 'c1d2'], 5),
    [
      { uci: 'f8b4', san: 'Bb4+', num: '4...' },
      { uci: 'c1d2', san: 'Bd2', num: '5.' },
    ],
  );
  assert.equal(pvToSanLine(afterF4, ['f8b4'], 5), null);
});

test('personalizeExplanation addresses the user as You and opponent as They', () => {
  assert.equal(
    personalizeExplanation('Loses a knight after Na5.', 'black', 'white', false),
    'They lose a knight after Na5.',
  );
  assert.equal(
    personalizeExplanation('Loses a knight after Na5.', 'white', 'white', false),
    'You lose a knight after Na5.',
  );
  assert.equal(
    personalizeExplanation('Leaves the bishop hanging to Rxc4.', 'white', 'white', false),
    'You leave your bishop hanging to Rxc4.',
  );
  assert.equal(
    personalizeExplanation('Allows Ng6, forking the queen and rook.', 'black', 'white', false),
    'They allow Ng6, forking their queen and rook.',
  );
  assert.equal(
    personalizeExplanation('Great fork on the queen and rook!', 'white', 'white', false),
    'Great fork on their queen and rook!',
  );
  assert.equal(
    personalizeExplanation('Loses a knight after Na5.', 'black', 'white', true),
    'Black loses a knight after Na5.',
  );
});
