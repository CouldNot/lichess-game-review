import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFork, detectPinOrSkewer, detectDiscoveredAttack, detectFreeCapture, explainMove,
} from '../extension/core/explain.js';

test('detectFork identifies piece forks and piece+undefended-pawn forks', () => {
  // White knight e5 -> g6 forks Black queen on e7 and rook on f8
  const fen = 'r4rk1/3bq1pp/p2npp2/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
  assert.deepEqual(detectFork(fen, 'e5g6'), { pieces: ['queen', 'rook'] });

  // White knight c3 -> d5 forks Black bishop on e7 and undefended pawn on c7
  const pawnForkFen = '4k3/2p1b3/8/8/8/2N5/8/4K3 w - - 0 1';
  assert.deepEqual(detectFork(pawnForkFen, 'c3d5'), { pieces: ['bishop', 'pawn'] });
});

test('detectPinOrSkewer distinguishes pins and skewers', () => {
  const pinFen = '4k3/8/2n5/8/2B5/8/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(pinFen, 'c4b5'), { kind: 'pin', front: 'knight', back: 'king' });

  const skewerFen = '5r2/4k3/8/8/8/4B3/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(skewerFen, 'e3c5'), { kind: 'skewer', front: 'king', back: 'rook' });
});

test('detectDiscoveredAttack detects discovered checks and attacks', () => {
  // White rook e1 behind White bishop e4; moving bishop e4->b7 uncovers check on Black king e8
  const discCheck = '4k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1';
  assert.deepEqual(detectDiscoveredAttack(discCheck, 'e4b7'), { kind: 'check' });
});

test('detectFreeCapture catches undefended piece captures', () => {
  const fen = '4k3/8/8/8/8/1n6/P7/4K3 w - - 0 1';
  assert.equal(detectFreeCapture(fen, 'a2b3'), 'knight');
});

test('explainMove produces notation-free, motif-specific coach messages', () => {
  const forkFen = 'r4rk1/3bq1pp/p2npp2/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
  assert.equal(
    explainMove({ label: 'blunder', san: 'f6', color: 'black', tacticalError: true, fenAfter: forkFen, replyUci: 'e5g6' }),
    'This allows a fork on the queen and rook.',
  );
  const skewerFen = '5r2/4k3/8/8/8/4B3/8/4K3 w - - 0 1';
  assert.equal(
    explainMove({ label: 'blunder', san: 'Ke7', color: 'black', tacticalError: true, fenAfter: skewerFen, replyUci: 'e3c5' }),
    'This allows a skewer on the king and rook.',
  );
  assert.equal(
    explainMove({ label: 'blunder', san: 'Kh1', color: 'white', tacticalError: true, replyScore: { mate: 2 } }),
    'This allows checkmate in 2.',
  );
  assert.equal(
    explainMove({ label: 'miss', san: 'Bxg6', color: 'black', bestScore: { mate: 1 } }),
    'This misses forced checkmate.',
  );
  const pawnForkFen = '4k3/2p1b3/8/8/8/2N5/8/4K3 w - - 0 1';
  assert.equal(
    explainMove({ label: 'miss', san: 'Nb1', color: 'white', fenBefore: pawnForkFen, bestUci: 'c3d5' }),
    'This misses a fork on the bishop and pawn.',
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

test('explainMove does not report equal piece trades or quiet voluntary sacrifices as losing material', () => {
  // Equal bishop trade: Bb4+ Bd2 Bxd2+ Qxd2 (net material = 0)
  const fenBefore = 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P4/4P3/PPP2PPP/RNBQKBNR w KQkq - 0 4';
  const fenAfter = 'rnbqkb1r/ppp2ppp/4pn2/3p4/3P1P2/4P3/PPP3PP/RNBQKBNR b KQkq - 0 4';
  assert.equal(
    explainMove({
      label: 'mistake', san: 'f4', uci: 'f2f4', color: 'white', tacticalError: true,
      fenBefore, fenAfter, replyUci: 'f8b4',
      replyPv: ['f8b4', 'c1d2', 'b4d2', 'd1d2'],
    }),
    'This allows a strong reply.',
  );
  // 24...a4 in LC4zNBOG: 25.Na5 is quiet; Black voluntarily plays 25...Bf8 26.Bxb8 in the 200k-node PV
  const a4Before = '1nr3k1/3qbpp1/5np1/pp6/3P1B2/1NP2B1P/P2Q1PP1/1R2R1K1 b - - 1 24';
  const a4After = '1nr3k1/3qbpp1/5np1/1p6/p2P1B2/1NP2B1P/P2Q1PP1/1R2R1K1 w - - 0 25';
  assert.equal(
    explainMove({
      label: 'mistake', san: 'a4', uci: 'a5a4', color: 'black', tacticalError: true,
      fenBefore: a4Before, fenAfter: a4After, bestUci: 'b8c6', replyUci: 'b3a5',
      replyPv: ['b3a5', 'e7f8', 'f4b8', 'f6d5', 'f3d5', 'd7d5'],
    }),
    'This allows a strong reply.',
  );
});
