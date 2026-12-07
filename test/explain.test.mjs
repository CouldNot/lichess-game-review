import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFork, detectPinOrSkewer, detectDiscoveredAttack, detectFreeCapture, detectTrappedPiece, explainMove,
} from '../extension/core/explain.js';

test('detectFork identifies safe piece forks and piece+undefended-pawn forks', () => {
  // White knight e5 -> g6 forks Black queen on e7 and rook on f8 (no pawn on f7/h7)
  const fen = 'r4rk1/3bq1p1/p2npp1p/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
  assert.deepEqual(detectFork(fen, 'e5g6'), { pieces: ['queen', 'rook'] });

  // White knight c3 -> d5 forks Black bishop on e7 and undefended pawn on c7
  const pawnForkFen = '4k3/2p1b3/8/8/8/2N5/8/4K3 w - - 0 1';
  assert.deepEqual(detectFork(pawnForkFen, 'c3d5'), { pieces: ['bishop', 'pawn'] });

  // 22...Qc6? -> 23.Qd5! attacks Qc6 (queen trade) + pawn-defended Be5: must NOT be called a fork!
  const qd5Fen = '5rk1/r3pp1p/2qp2p1/2p1b3/8/1Q1RBP1P/PPP2P2/1K5R w - - 2 23';
  assert.equal(detectFork(qd5Fen, 'b3d5'), null);
});

test('detectPinOrSkewer distinguishes valid new pins and skewers and rejects pawn pins / trades', () => {
  const pinFen = '4k3/8/2n5/8/2B5/8/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(pinFen, 'c4b5'), { kind: 'pin', front: 'knight', back: 'king' });

  const skewerFen = '5r2/4k3/8/8/8/4B3/8/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(skewerFen, 'e3c5'), { kind: 'skewer', front: 'king', back: 'rook' });

  // Routine Qe2 lining up with a pawn in front of the king must NOT be called a pin
  const pawnPinFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.equal(detectPinOrSkewer(pawnPinFen, 'd1e2'), null);

  // Equal queen trade (Qxg4 where Black's queen on f5 can take g4) must NOT be called a pin
  const qTradeFen = '4k3/8/8/5q2/6p1/6QP/8/4K3 w - - 0 1';
  assert.equal(detectPinOrSkewer(qTradeFen, 'g3g4'), null);
});

test('detectDiscoveredAttack detects discovered checks and meaningful attacks', () => {
  const discCheck = '4k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1';
  assert.deepEqual(detectDiscoveredAttack(discCheck, 'e4b7'), { kind: 'check' });
});

test('detectFreeCapture catches undefended piece captures', () => {
  const fen = '4k3/8/8/8/8/1n6/P7/4K3 w - - 0 1';
  assert.equal(detectFreeCapture(fen, 'a2b3'), 'knight');
});

test('explainMove produces notation-free, arrow-aligned coach messages across all 4 tiers', () => {
  const forkFen = 'r4rk1/3bq1p1/p2npp1p/1p1pN3/3P4/1QP2N2/PP3PPP/R3R1K1 w - - 0 19';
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
  // Tier 2: Castling
  const castleFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  assert.equal(
    explainMove({ ply: 9, label: 'inaccuracy', san: 'h3', color: 'white', fenBefore: castleFen, bestUci: 'e1g1' }),
    'Castling was better.',
  );
  // Tier 3: Opening development
  const devFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.equal(
    explainMove({ ply: 3, label: 'inaccuracy', san: 'a3', color: 'white', fenBefore: devFen, bestUci: 'g1f3' }),
    'Developing the knight was better.',
  );
  // Tier 3: Endgame king activation
  const egFen = '8/5pk1/6p1/8/8/8/5PP1/6K1 w - - 0 40';
  assert.equal(
    explainMove({ ply: 79, label: 'mistake', san: 'g3', color: 'white', fenBefore: egFen, bestUci: 'g1f1' }),
    'Activating the king was better.',
  );
  assert.equal(
    explainMove({ label: 'brilliant', san: 'Bxf7+', color: 'white' }),
    'Brilliant bishop sacrifice!',
  );
  assert.equal(
    explainMove({
      label: 'book', san: 'Nf6', uci: 'g8f6', color: 'black', keyMoment: true,
      fenBefore: 'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
      openingName: 'Sicilian Defense',
    }),
    'Develops the knight toward the center in the Sicilian Defense.',
  );
  assert.equal(
    explainMove({ label: 'best', san: 'Nf3', color: 'white', keyMoment: false }),
    '',
  );
});

test('explainMove avoids false material or ply-3 pin claims on real regression positions', () => {
  // 18...Qb7?? in LC4zNBOG: blue arrow is 19.Nxc4 (captures pawn), must NOT say ply-3 Bf3 pin!
  const qb7Before = 'rn1r2k1/4bpp1/pq3np1/1p6/2pP1B2/2P4P/P2NBPP1/1R1Q1RK1 b - - 1 18';
  const qb7After = 'rn1r2k1/1q2bpp1/p4np1/1p6/2pP1B2/2P4P/P2NBPP1/1R1Q1RK1 w - - 2 19';
  assert.equal(
    explainMove({
      ply: 36, label: 'blunder', san: 'Qb7', uci: 'b6b7', color: 'black', tacticalError: true,
      fenBefore: qb7Before, fenAfter: qb7After, replyUci: 'd2c4',
      replyPv: ['d2c4', 'f6d5', 'e2f3'],
    }),
    'This gives away a pawn.',
  );
  // 24...a4 in LC4zNBOG: 25.Na5 is quiet; Black voluntarily plays 25...Bf8 26.Bxb8 in the 200k-node PV
  const a4Before = '1nr3k1/3qbpp1/5np1/pp6/3P1B2/1NP2B1P/P2Q1PP1/1R2R1K1 b - - 1 24';
  const a4After = '1nr3k1/3qbpp1/5np1/1p6/p2P1B2/1NP2B1P/P2Q1PP1/1R2R1K1 w - - 0 25';
  assert.equal(
    explainMove({
      ply: 48, label: 'mistake', san: 'a4', uci: 'a5a4', color: 'black', tacticalError: true,
      fenBefore: a4Before, fenAfter: a4After, bestUci: 'b8c6', replyUci: 'b3a5',
      replyPv: ['b3a5', 'e7f8', 'f4b8', 'f6d5', 'f3d5', 'd7d5'],
    }),
    "This lets the opponent's knight invade.",
  );
});

test('explainMove detects back-rank mate, trapped pieces, and abandoned defenders', () => {
  // Back-rank checkmate: White king on g1 boxed by f2/g2/h2, Black rook plays Re1#
  const brFen = '6k1/5ppp/8/8/8/8/5PPP/4r1K1 b - - 0 1';
  const brBefore = '4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1';
  assert.equal(
    explainMove({
      label: 'blunder', san: 'h3', color: 'white', tacticalError: true,
      fenAfter: brBefore, replyUci: 'e8e1', replyScore: { mate: 1 },
    }),
    'This allows a back-rank checkmate.',
  );

  // Trapped bishop: Black bishop on a4 blocked by own pawn on b5; White b2-b3 attacks a4 (b3 defended by c2)
  const trapFen = '4k3/8/8/1p6/b7/8/1PP5/4K3 w - - 0 1';
  assert.equal(detectTrappedPiece(trapFen, 'b2b3'), 'bishop');

  // 7...Bd7? in Pirc Defense: 7...Bxf3 can be recaptured by Qxf3, must NOT claim doubled pawns!
  const pircBefore = 'rn1q1rk1/ppp1ppbp/3p1np1/6B1/3PP1b1/2NB1N1P/PPP2PP1/R2QK2R b KQ - 0 7';
  const pircAfter = 'rn1q1rk1/pppbppbp/3p1np1/6B1/3PP3/2NB1N1P/PPP2PP1/R2QK2R w KQ - 1 8';
  assert.notEqual(
    explainMove({
      ply: 14, label: 'mistake', san: 'Bd7', uci: 'g4d7', color: 'black',
      fenBefore: pircBefore, fenAfter: pircAfter, bestUci: 'g4f3',
    }),
    "Damaging the opponent's pawn structure was better.",
  );

  // Recapturing on the same square with a different piece must NOT say "misses a free bishop"
  const recapFen = '4k3/8/8/8/8/5b2/2P3P1/3QK3 w - - 0 1';
  assert.equal(
    explainMove({
      ply: 20, label: 'mistake', san: 'Qxf3', uci: 'd1f3', color: 'white',
      fenBefore: recapFen, bestUci: 'g2f3',
    }),
    'Capturing with the pawn was better.',
  );

  // Mate on 2nd rank (Qxh2#) must NOT say "back-rank checkmate"
  const h2MateFen = '6k1/5ppp/8/7q/8/8/5PPP/4R1K1 b - - 0 1';
  assert.equal(
    explainMove({
      label: 'blunder', san: 'Rae1', color: 'white', tacticalError: true,
      fenAfter: h2MateFen, replyUci: 'h5h2', replyScore: { mate: 1 },
    }),
    'This allows checkmate in 1.',
  );

  // 12.Nxb5? (captures pawn) vs 12.Bxf6 Bxf6 13.Nxb5 must NOT say "misses a chance to win a pawn"
  const nxb5Before = 'r2q1rk1/p1pbppbp/3p1np1/1p4B1/3PP3/2NQ1N1P/PPP2PP1/1K1R3R w - - 0 12';
  assert.equal(
    explainMove({
      ply: 23, label: 'mistake', san: 'Nxb5', uci: 'c3b5', color: 'white',
      fenBefore: nxb5Before, bestUci: 'g5f6',
      bestPv: ['g5f6', 'g7f6', 'c3b5'],
    }),
    'Trading the knight was better.',
  );

  // 13.Nxc8? -> 13...Qe5+ faces White's Qc5: must say queen trade, NOT "attack on the queen"!
  const qe5After = 'r1N3nr/pp1k2pp/2n5/2Q5/1pB5/P7/2PP1PPP/qNB1K2R b K - 0 13';
  assert.equal(
    explainMove({
      ply: 25, label: 'mistake', san: 'Nxc8', uci: 'd6c8', color: 'white', tacticalError: true,
      fenAfter: qe5After, replyUci: 'a1e5',
    }),
    'This allows a queen trade.',
  );
});
