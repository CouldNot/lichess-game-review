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
  const pawnForkFen = '6k1/2p1b3/8/8/8/2N5/8/4K3 w - - 0 1';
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
  const pawnForkFen = '6k1/2p1b3/8/8/8/2N5/8/4K3 w - - 0 1';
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
  // 19.Nxc4 exploits the pin on b5 to the queen. The later Bf3 motif is unrelated to the arrow.
  const qb7Before = 'rn1r2k1/4bpp1/pq3np1/1p6/2pP1B2/2P4P/P2NBPP1/1R1Q1RK1 b - - 1 18';
  const qb7After = 'rn1r2k1/1q2bpp1/p4np1/1p6/2pP1B2/2P4P/P2NBPP1/1R1Q1RK1 w - - 2 19';
  assert.equal(
    explainMove({
      ply: 36, label: 'blunder', san: 'Qb7', uci: 'b6b7', color: 'black', tacticalError: true,
      fenBefore: qb7Before, fenAfter: qb7After, replyUci: 'd2c4',
      replyPv: ['d2c4', 'f6d5', 'e2f3'],
    }),
    'This allows the opponent to win material because the pawn is pinned.',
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

test('explainMove semantic-audit precision regressions (v36)', () => {
  // Re8+ uncovers Qf5 -> Rd7, but Rd7 is defended by Qc7 (must not be masked by check!)
  const re8Fen = '3r2k1/2qr2pp/p3Rb2/5Q2/1pNp4/1Pn3P1/P1P2P1P/4R1K1 w - - 6 28';
  assert.equal(detectDiscoveredAttack(re8Fen, 'e6e8'), null);

  // Skewer on king + defended knight (by pawn on b6) with a rook must be rejected
  const defendedSkewerFen = '4k3/2n5/1p6/8/8/8/7R/4K3 w - - 0 1';
  assert.equal(detectPinOrSkewer(defendedSkewerFen, 'h2h7'), null);

  // Skewer on king + undefended bishop with a rook must be detected
  const undefendedSkewerFen = '2b1k3/8/8/8/8/8/7R/4K3 w - - 0 1';
  assert.deepEqual(detectPinOrSkewer(undefendedSkewerFen, 'h2h8'), {
    kind: 'skewer', front: 'king', back: 'bishop',
  });

  // Ignoring an already-hanging rook says "This ignores the threat on the rook." (not abandoned defender)
  const ignoredBefore = 'r3k3/8/8/8/8/1b6/8/3R2K1 w - - 0 1';
  const ignoredAfter = 'r3k3/8/8/8/8/1b6/7K/3R4 b - - 1 1';
  assert.equal(
    explainMove({
      ply: 30, label: 'blunder', san: 'Kh2', uci: 'g1h2', color: 'white', tacticalError: true,
      fenBefore: ignoredBefore, fenAfter: ignoredAfter, replyUci: 'b3d1',
    }),
    'This ignores the threat on the rook.',
  );

  // Forced checkmate on Best / Great moves is surfaced cleanly
  const mateFen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
  assert.equal(
    explainMove({
      ply: 40, label: 'best', san: 'Re8#', uci: 'e1e8', color: 'white',
      fenBefore: mateFen, playedScore: { mate: 2 },
    }),
    'Checkmate.',
  );
  assert.equal(
    explainMove({
      ply: 40, label: 'best', san: 'Re7', uci: 'e1e7', color: 'white',
      fenBefore: mateFen, playedScore: { mate: 2 },
    }),
    'This forces checkmate in 2.',
  );
  assert.equal(
    explainMove({
      ply: 40, label: 'great', san: 'Re7', uci: 'e1e7', color: 'white',
      fenBefore: mateFen, playedScore: { mate: 2 },
    }),
    'Great move forcing checkmate!',
  );
});

test('explainMove v37 deep-audit regressions (saves, fork, traps, king defender)', () => {
  // Defended rook attacked only by an equal rook must NOT say "moves the rook to safety"
  const defRookBefore = '4r1k1/8/8/8/8/8/8/4RK2 w - - 0 1';
  const defRookAfter = '4r1k1/8/8/8/8/8/8/3R1K2 b - - 1 1';
  assert.notEqual(
    explainMove({
      ply: 40, label: 'best', san: 'Rd1', uci: 'e1d1', color: 'white',
      fenBefore: defRookBefore, fenAfter: defRookAfter,
    }),
    'This moves the rook to safety.',
  );

  // Bxf7+ checking king + attacking pawn-defended knight is NOT a fork
  const bxf7Fen = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  assert.equal(detectFork(bxf7Fen, 'c4f7'), null);

  // Trapped bishop on Best / Great moves is surfaced cleanly
  const trapBestFen = 'r4rk1/bppnq3/p2p3p/3PPppn/PP6/1QP2NB1/3N1PPP/R3R1K1 b - - 0 18';
  assert.equal(
    explainMove({
      ply: 36, label: 'best', san: 'f4', uci: 'f5f4', color: 'black',
      fenBefore: trapBestFen,
    }),
    'This traps the bishop.',
  );
  const trapGreatFen = 'r2q1rk1/bppbnppp/3p1n2/1B2p3/P1P1P3/3P1N2/1B3PPP/RN1Q1RK1 b - - 0 12';
  assert.equal(
    explainMove({
      ply: 24, label: 'great', san: 'c6', uci: 'c7c6', color: 'black',
      fenBefore: trapGreatFen,
    }),
    'Great move! Traps the bishop!',
  );

  // Moving the king away from defending a pawn reports abandoned defender
  const kingAbandonBefore = '8/7p/6k1/8/8/8/7Q/6K1 b - - 0 1';
  const kingAbandonAfter = '8/7p/8/6k1/8/8/7Q/6K1 w - - 1 2';
  assert.equal(
    explainMove({
      ply: 68, label: 'blunder', san: 'Kg5', uci: 'g6g5', color: 'black', tacticalError: true,
      fenBefore: kingAbandonBefore, fenAfter: kingAbandonAfter, replyUci: 'h2h7',
    }),
    'Moving the king leaves a pawn undefended.',
  );
});

test('explainBookMove avoids pawn-chain, queen-retreat, and non-trade capture edge cases (v38)', () => {
  // Englund Gambit 1. d4 e5 2. dxe5 d6: e5 is a single pawn, NOT a pawn chain
  const englundFen = 'rnbqkbnr/pppp1ppp/8/4P3/8/8/PPP1PPPP/RNBQKBNR b KQkq - 0 2';
  assert.equal(
    explainMove({
      ply: 4, label: 'book', san: 'd6', uci: 'd7d6', color: 'black', keyMoment: true,
      fenBefore: englundFen, openingName: 'Englund Gambit: Hartlaub-Charlick Gambit',
    }),
    'Challenges the center in the Englund Gambit: Hartlaub-Charlick Gambit.',
  );

  // Scandinavian 3...Qd8 retreats the queen, must NOT say "Brings the queen into play"
  const scandFen = 'rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 3';
  assert.equal(
    explainMove({
      ply: 6, label: 'book', san: 'Qd8', uci: 'd5d8', color: 'black', keyMoment: true,
      fenBefore: scandFen, openingName: 'Scandinavian Defense',
    }),
    'Retreats the queen in the Scandinavian Defense.',
  );
  assert.equal(
    explainMove({
      ply: 6, label: 'book', san: 'Qa5', uci: 'd5a5', color: 'black', keyMoment: true,
      fenBefore: scandFen, openingName: 'Scandinavian Defense',
    }),
    'Repositions the queen in the Scandinavian Defense.',
  );

  // Fried Liver Kxf7 captures the knight, must NOT say "Trades the knight"
  const friedLiverFen = 'r1bqkb1r/ppp2Npp/2n5/3np3/2B5/8/PPPP1PPP/RNBQK2R b KQkq - 0 6';
  assert.equal(
    explainMove({
      ply: 12, label: 'book', san: 'Kxf7', uci: 'e8f7', color: 'black', keyMoment: true,
      fenBefore: friedLiverFen, openingName: 'Italian Game: Fried Liver Attack',
    }),
    'Captures the knight in the Italian Game: Fried Liver Attack.',
  );
});

test('explainMove v39 nuances (adds attacker, counterthreat, check block, semi-open file, brilliant capture)', () => {
  // Open file vs semi-open file for rook on positive move
  assert.equal(
    explainMove({
      ply: 25, label: 'best', san: 'Rd1', uci: 'a1d1', color: 'white',
      fenBefore: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
    }),
    'This brings the rook to an open file.',
  );
  assert.equal(
    explainMove({
      ply: 25, label: 'best', san: 'Rd1', uci: 'a1d1', color: 'white',
      fenBefore: '4k3/3p4/8/8/8/8/8/R3K3 w - - 0 1',
    }),
    'This brings the rook to a semi-open file.',
  );

  // Adding a 2nd attacker on an already-attacked defended knight (Bf4 already attacks Nd6; Qb3->d5 adds 2nd attacker)
  const addAttFen = '4k3/3pp3/3n4/8/5B2/1Q6/8/4K3 w - - 0 1';
  assert.equal(
    explainMove({
      ply: 25, label: 'best', san: 'Qd5', uci: 'b3d5', color: 'white',
      fenBefore: addAttFen,
    }),
    'This adds an attacker on the knight.',
  );

  // Zwischenzug: opponent just captured on d4, we had a recapture, yet play Re1+ instead
  const zwischFen = '4k3/8/8/8/3n4/8/3Q4/5RK1 w - - 0 1';
  assert.equal(
    explainMove({
      ply: 33, label: 'best', san: 'Re1+', uci: 'f1e1', color: 'white',
      fenBefore: zwischFen, prevCaptured: true, prevUci: 'c6d4',
    }),
    'This plays an in-between move instead of recapturing.',
  );

  // Better check-block square when both played and best block the check
  assert.equal(
    explainMove({
      ply: 20, label: 'mistake', san: 'Ne2', uci: 'c3e2', color: 'white',
      fenBefore: '4r1k1/8/8/8/8/2N5/2B5/4K3 w - - 0 1', bestUci: 'c2e4',
    }),
    'Blocking the check a different way was better.',
  );

  // Brilliant sacrifice that captures a piece
  assert.equal(
    explainMove({
      ply: 15, label: 'brilliant', san: 'Bxh7+', uci: 'd3h7', color: 'white',
      fenBefore: 'r1bq1rk1/ppp2ppp/2n2n2/3p4/1b1P4/2NBPN2/PP3PPP/R1BQK2R w KQ - 0 7',
    }),
    'Brilliant bishop sacrifice!',
  );
  assert.equal(
    explainMove({
      ply: 15, label: 'brilliant', san: 'Bxf6', uci: 'g5f6', color: 'white',
      fenBefore: 'r1bq1rk1/ppp2ppp/2n2n2/3p2B1/1b1P4/2N1PN2/PP3PPP/R2QKB1R w KQ - 0 7',
    }),
    'Brilliant sacrifice capturing the knight!',
  );
});

test('explainMove v40 LLM-loop regressions (quiet-attack PV loss, passed-pawn capture, great check-defense)', () => {
  // 15. Qa4?? -> 15...b5 16. Nxb5 axb5 17. Qxb5 loses a knight (quiet ply-0 pawn attack on queen)
  const qa4Before = 'r2qkb1r/1p3pp1/p1n1p2p/3pP3/3Q1PPP/2N1B3/PPP5/2KR3R w kq - 1 15';
  const qa4After = 'r2qkb1r/1p3pp1/p1n1p2p/3pP3/Q4PPP/2N1B3/PPP5/2KR3R b kq - 2 15';
  assert.equal(
    explainMove({
      ply: 29, label: 'blunder', san: 'Qa4', uci: 'd4a4', color: 'white', tacticalError: true,
      fenBefore: qa4Before, fenAfter: qa4After,
      replyUci: 'b7b5', replyPv: ['b7b5', 'c3b5', 'a6b5', 'a4b5'],
    }),
    'This loses a knight.',
  );

  // Pawn capture (cxd4) must NOT say "This pushes the passed pawn."
  const capPawnFen = '4k3/8/8/2p5/3P4/8/8/4K3 b - - 0 1';
  assert.notEqual(
    explainMove({
      ply: 30, label: 'best', san: 'cxd4', uci: 'c5d4', color: 'black',
      fenBefore: capPawnFen,
    }),
    'This pushes the passed pawn.',
  );

  // Great move capturing a free pawn says "This captures a free pawn."
  const freePawnGreat = 'rnbqkbnr/ppppp1pp/8/5p2/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
  assert.equal(
    explainMove({
      ply: 3, label: 'great', san: 'exf5', uci: 'e4f5', color: 'white',
      fenBefore: freePawnGreat,
    }),
    'This captures a free pawn.',
  );

  // Moving a slider along a ray (21.Qxh1 along a8-h1) must NOT call the moved piece itself a discovered slider!
  const qd7Before = 'r2k2nr/p3q1bp/6P1/2pQ4/1p1P2P1/3B4/PP2N3/RNB1K2b b Q - 2 20';
  const qd7After = 'r2k2nr/p2q2bp/6P1/2pQ4/1p1P2P1/3B4/PP2N3/RNB1K2b w Q - 3 21';
  assert.equal(detectDiscoveredAttack(qd7After, 'd5h1'), null);
  assert.equal(
    explainMove({
      ply: 40, label: 'blunder', san: 'Qd7', uci: 'e7d7', color: 'black', tacticalError: true,
      fenBefore: qd7Before, fenAfter: qd7After, bestUci: 'h1d5', replyUci: 'd5h1',
    }),
    'This ignores the threat on the bishop. This misses an opportunity to capture a free queen.',
  );
});


test('a discovered attack remains when the valuable target cannot capture the blocker safely', () => {
  const before = 'rnb1k2r/pp1p1ppp/2p1pn2/q7/1bPP4/P1N2N2/1P1BPPPP/R2QKB1R b KQkq - 2 6';
  const after = 'rnb1k2r/pp1p1ppp/2pbpn2/q7/2PP4/P1N2N2/1P1BPPPP/R2QKB1R w KQkq - 3 7';
  assert.deepEqual(detectDiscoveredAttack(after, 'c3b5'), { kind: 'attack', target: 'queen' });
  assert.equal(detectDiscoveredAttack(after.replace('/2PP4/', '/3P4/'), 'c3b5'), null);
  const move = {
    label: 'blunder', san: 'Bd6', uci: 'b4d6', color: 'black',
    fenBefore: before, fenAfter: after, replyUci: 'c3b5',
  };
  assert.equal(explainMove({ ...move, replyPv: ['c3b5', 'c6b5', 'd2a5', 'b8c6'] }),
    'This allows the opponent to win a queen through a discovered attack.');
  assert.equal(explainMove({ ...move, replyPv: ['c3b5'] }),
    'This allows a discovered attack on the queen.');
  assert.equal(explainMove({ ...move, replyPv: ['c3a4'] }),
    'This allows a discovered attack on the queen.');
  const miss = {
    label: 'miss', san: 'Ne4', uci: 'c3e4', color: 'white',
    fenBefore: after, bestUci: 'c3b5', bestPv: ['c3b5', 'c6b5', 'd2a5', 'b8c6'],
    fenAfter: 'rnb1k2r/pp1p1ppp/2pbpn2/q7/2PPN3/P4N2/1P1BPPPP/R2QKB1R b KQkq - 4 7',
    replyUci: 'a5c7', replyPv: ['a5c7', 'e4f6', 'g7f6', 'e2e4'],
  };
  assert.equal(explainMove(miss),
    'This misses an opportunity to win a queen through a discovered attack.');
  assert.doesNotMatch(explainMove({ ...miss, bestPv: ['c3b5', 'a5b5', 'c4b5'] }),
    /misses? .*discovered attack/);
});


test('an inaccuracy does not miss a discovery already made by the played move', () => {
  const move = {
    label: 'inaccuracy', san: 'Nh5', uci: 'f6h5', color: 'black',
    fenBefore: '5r1r/pppq2k1/2nb1np1/6B1/8/2PB1Q2/PP3PPP/RN2K2R b KQ - 4 16',
    bestUci: 'f6g4', bestPv: ['f6g4', 'f3d5', 'f8e8', 'd3e4'],
  };
  assert.deepEqual(detectDiscoveredAttack(move.fenBefore, move.uci), { kind: 'attack', target: 'queen' });
  assert.deepEqual(detectDiscoveredAttack(move.fenBefore, move.bestUci), { kind: 'attack', target: 'queen' });
  assert.doesNotMatch(explainMove(move), /misses? .*discovered attack/);
});


test('coaching distinguishes taking a free piece from a favorable trade', () => {
  const args = { label: 'miss', color: 'white', bestUci: 'a2b3' };
  const free = '4k3/8/8/8/8/1q6/P1P5/4K3 w - - 0 1';
  const defended = '4k3/8/8/8/2p5/1q6/P1P5/4K3 w - - 0 1';
  assert.equal(explainMove({ ...args, fenBefore: free }), 'This misses a free queen.');
  assert.doesNotMatch(explainMove({ ...args, fenBefore: defended }), /free queen/);
});


test('the arrow consequence leads when a blunder also misses a free capture', () => {
  const fenBefore = '6k1/8/8/8/4r3/8/4Pp2/4R1K1 w - - 0 1';
  const fenAfter = '6k1/8/8/8/4r3/8/4Pp1K/4R3 b - - 1 1';
  const move = { label: 'blunder', san: 'Kh2', uci: 'g1h2', color: 'white', fenBefore, fenAfter,
    bestUci: 'g1f2', replyUci: 'e4e2', replyScore: { mate: 2 } };
  assert.equal(explainMove(move),
    'This allows checkmate in 2. This misses an opportunity to capture a free pawn.');
  assert.equal(explainMove({ ...move, bestUci: 'g1h2' }), 'This allows checkmate in 2.');
});

test('a great capture describes the resulting material only when the line settles the exchange', () => {
  const fenBefore = 'r1b1k1nr/pp1pppbp/1qn3p1/1Bp5/3PP3/N1P2N2/PP3PPP/R1BQK2R b KQkq - 2 6';
  const move = {
    label: 'great', color: 'black', san: 'cxd4', uci: 'c5d4', fenBefore, bestUci: 'c5d4', prevLabel: 'mistake',
  };
  assert.equal(explainMove({ ...move, bestPv: ['c5d4', 'c3d4', 'c6d4', 'c1e3', 'd4f3'] }),
    'Capturing that pawn wins material after the follow-up trades.');
  assert.equal(explainMove({ ...move, bestPv: ['c5d4', 'c3d4'] }), 'This punishes the mistake.');
});

test('a safe interposition blocks the attack ray, but a hanging blocker does not', () => {
  const move = { label: 'great', san: 'Ba5', uci: 'c7a5', color: 'white' };
  assert.equal(explainMove({ ...move, fenBefore: 'r6k/2B5/8/8/1P6/8/P7/6K1 w - - 0 1' }),
    'This blocks an attack on a pawn.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: 'r6k/2B5/8/8/8/8/P7/6K1 w - - 0 1' }),
    /blocks an attack/);
});

test('a better pawn retreat is explained by safety even when a geometric defender is pinned', () => {
  const common = { label: 'mistake', san: 'cxd5', uci: 'c4d5', bestUci: 'c4c5', color: 'white' };
  for (const king of ['4k3', '5k2']) {
    assert.equal(explainMove({ ...common, fenBefore: king + '/4n3/8/3p4/2P5/8/8/4R1K1 w - - 0 1' }),
      'The best option was to move a pawn out of danger.');
  }
});

test('a pinned versus mobile defender changes a free piece into an equal trade', () => {
  const common = { label: 'best', san: 'Bxd5', uci: 'g2d5', color: 'white', replyUci: 'e6d5', replyPv: ['e6d5'] };
  const rest = '/ppp2ppp/q3p3/3n4/3P4/2P3P1/PP3PBP/3QR1K1 w - - 0 21';
  assert.equal(explainMove({ ...common, fenBefore: '4k2r' + rest }),
    'This wins material, taking advantage of the pinned defender.');
  assert.equal(explainMove({ ...common, fenBefore: '5k1r' + rest }), 'This trades a bishop for a knight.');
});

test('a king can evade check by taking a piece that was not giving check', () => {
  const fenBefore = '4r2k/8/8/8/8/8/5n2/4K3 w - - 0 1';
  const move = { label: 'best', san: 'Kxf2', uci: 'e1f2', color: 'white', fenBefore };
  assert.equal(explainMove(move), 'This evades the check.');
});

test('a checking rook move can offer a supported trade without forcing the capture', () => {
  const move = { label: 'best', san: 'Rd1+', uci: 'd7d1', color: 'black' };
  const fen = '3r2k1/3r1p1p/pb2p1p1/1p2B3/1Pp1P3/P1P2R1P/6P1/1R5K b - - 8 29';
  assert.equal(explainMove({ ...move, fenBefore: fen }), 'This offers to exchange pieces of equal value.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: fen.replace('3r2k1/', '6k1/') }),
    /offers to exchange/);
});

test('a free capture can also create a passed pawn', () => {
  const move = { label: 'best', san: 'dxc6', uci: 'd5c6', color: 'white' };
  const passed = 'r1bqk2r/5ppp/p1np4/3Pp1b1/1p2P3/8/PPN2PPP/R2QKB1R w KQkq - 0 14';
  const blocked = 'r1bqk2r/2p2ppp/p1np4/3Pp1b1/4P3/8/PPN2PPP/R2QKB1R w KQkq - 0 14';
  assert.equal(explainMove({ ...move, fenBefore: passed }),
    'This captures a free knight. This makes a passed pawn.');
  assert.equal(explainMove({ ...move, fenBefore: blocked }), 'This captures a free knight.');
});

test('a drawn line that repeats the position with checks has a repetition explanation', () => {
  const move = {
    label: 'great', san: 'Qe8+', uci: 'g6e8', color: 'white',
    fenBefore: '6k1/p2r2r1/1p4Q1/3Pp1p1/2P5/2P1q3/PKR4P/8 w - - 5 33',
    fenAfter: '4Q1k1/p2r2r1/1p6/3Pp1p1/2P5/2P1q3/PKR4P/8 b - - 6 33',
    replyUci: 'g8h7', replyPv: ['g8h7', 'e8h5', 'h7g8', 'h5e8'], replyScore: { cp: 0 },
  };
  assert.equal(explainMove(move), 'This can draw by repetition.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: move.replyPv.slice(0, 3) }), /repetition/);
  assert.doesNotMatch(explainMove({ ...move, replyScore: { cp: 220 } }), /repetition/);
});

test('a quiet reply can win a pawn when its threat is present before the defense', () => {
  const move = {
    label: 'blunder', san: 'f4', uci: 'f2f4', color: 'white',
    fenBefore: 'r1b1k2r/ppp5/5np1/Q2pq3/4P3/2PP4/PP3PPP/RNB2RK1 w - - 2 13',
    fenAfter: 'r1b1k2r/ppp5/5np1/Q2pq3/4PP2/2PP4/PP4PP/RNB2RK1 b - - 0 13',
    replyUci: 'e5h5', replyPv: ['e5h5', 'g1f2', 'h5h2'],
  };
  assert.equal(explainMove(move), 'This leads to losing a pawn.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: move.replyPv.slice(0, 2) }), /leads to losing a pawn/);
});

test('the safer rook square matters more than activation when the played rook is lost', () => {
  const move = { label: 'inaccuracy', san: 'Re3', uci: 'e1e3', bestUci: 'e1e4', replyUci: 'g5e3', color: 'white' };
  assert.equal(explainMove({ ...move, fenBefore: 'r5k1/pp3ppp/2p5/6b1/8/P1PP1P2/1P4PP/4R1K1 w - - 0 1' }),
    'Moving the rook to a safer square was better.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: 'r5k1/pp3ppp/2p5/6b1/8/P1P2P2/1P1P2PP/4R1K1 w - - 0 1' }),
    /safer square/);
});

test('a discovered check is not part of a fork by the moved piece', () => {
  const fen = '4k3/8/8/3r4/4N3/8/8/4R1K1 w - - 0 1';
  assert.equal(detectFork(fen, 'e4c3'), null);
  assert.deepEqual(detectDiscoveredAttack(fen, 'e4c3'), { kind: 'check' });
});

test('a green alternative can explain the danger on a different played piece', () => {
  const move = { label: 'mistake', san: 'Re3', uci: 'e1e3', bestUci: 'd3d4',
    replyUci: 'g5e3', color: 'white',
    fenBefore: 'r5k1/pp3ppp/2p5/6b1/8/P1PP1P2/1P4PP/4R1K1 w - - 0 1',
    fenAfter: 'r5k1/pp3ppp/2p5/6b1/8/P1PPRP2/1P4PP/6K1 b - - 1 1',
  };
  assert.match(explainMove(move), /^This move places the rook on an unsafe square\./);
  assert.doesNotMatch(explainMove({ ...move, bestUci: 'd2d4',
    fenBefore: 'r5k1/pp3ppp/2p5/6b1/8/P1P2P2/1P1P2PP/4R1K1 w - - 0 1',
    fenAfter: 'r5k1/pp3ppp/2p5/6b1/8/P1P1RP2/1P1P2PP/6K1 b - - 1 1',
  }), /unsafe square/);
});

test('a rook taken for a bishop gives up the exchange', () => {
  const move = { label: 'mistake', tacticalError: true, san: 'Re3', uci: 'e1e3',
    replyUci: 'g5e3', replyPv: ['g5e3', 'd2e3'], color: 'white',
    fenBefore: 'r5k1/pp3ppp/2p5/6b1/8/P1P2P2/1P1P2PP/4R1K1 w - - 0 1',
    fenAfter: 'r5k1/pp3ppp/2p5/6b1/8/P1P1RP2/1P1P2PP/6K1 b - - 1 1',
  };
  assert.equal(explainMove(move), 'This moves the rook to an unsafe square and loses the exchange.');
});

test('the coach credits an open file when the king defends the back piece', () => {
  const fenBefore = '8/8/kPr1p1p1/P4p1p/2PKpP1P/8/3B2P1/8 b - - 2 41';
  const uci = 'c6d6';
  assert.equal(detectPinOrSkewer(fenBefore, uci)?.back, 'bishop');
  assert.equal(detectPinOrSkewer(fenBefore, uci, 'd4e3'), null);
  assert.equal(explainMove({ label: 'great', san: 'Rd6+', uci, color: 'black', fenBefore, replyUci: 'd4e3' }),
    'This brings the rook to an open file.');
});

test('a great pawn move can advance a pawn that was already passed', () => {
  const fenBefore = '8/3rk2p/4p1p1/P4p2/1P2pP2/2B4P/2P2KP1/8 w - - 1 33';
  assert.equal(explainMove({ label: 'great', san: 'b5', uci: 'b4b5', color: 'white', fenBefore }),
    'This pushes the passed pawn.');
});

test('a bishop recaptured after taking a rook wins the exchange', () => {
  const fenBefore = 'r4rk1/p5pp/bq2p3/5p2/4pP2/2B5/PPP2QPP/R4R1K b - - 5 19';
  const move = { label: 'best', san: 'Bxf1', uci: 'a6f1', color: 'black', fenBefore, replyUci: 'f2f1', replyPv: ['f2f1'] };
  assert.equal(explainMove(move), 'This wins the exchange.');
});

test('a pawn break can attack a connected pawn rather than an isolated pawn', () => {
  const move = { ply: 82, label: 'mistake', san: 'Nf4', uci: 'g6f4', bestUci: 'c5c4', color: 'black' };
  const connected = '8/1p6/5kn1/p1pPp1p1/P3P1Pp/1P2K2P/8/5B2 b - - 9 41';
  const isolated = '8/1p6/5kn1/p1pPp1p1/4P1Pp/PP2K2P/8/5B2 b - - 9 41';

  assert.equal(explainMove({ ...move, fenBefore: connected }),
    'The better move was to attack a pawn chain.');
  assert.equal(explainMove({ ...move, fenBefore: isolated }), 'Pushing a pawn break was better.');
});

test('the better pawn push creates a chain when it joins a developed unlinked pawn', () => {
  const move = { ply: 32, label: 'mistake', san: 'f6', uci: 'f7f6', bestUci: 'g6g5', color: 'black' };
  const unlinked = 'r1bq4/1p2npk1/1n1p2pr/p1pPp3/P3P1Pp/2N1N2P/1PPQ1PB1/R4RK1 b - - 1 16';
  const noLink = 'r1bq4/1p2npkp/1n1p2pr/p1pPp3/P3P1P1/2N1N2P/1PPQ1PB1/R4RK1 b - - 1 16';
  const existingChain = 'r1bq4/1p2npk1/1n1p2pr/p2Pp3/P3P1Pp/2N1N1pP/1PPQ1PB1/R4RK1 b - - 1 16';

  assert.equal(explainMove({ ...move, fenBefore: unlinked }), 'The best option was to create a pawn chain.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: noLink }), /pawn chain/);
  assert.doesNotMatch(explainMove({ ...move, fenBefore: existingChain }), /pawn chain/);
});

test('a positive pawn push identifies the new chain that supports the center', () => {
  const move = { ply: 11, label: 'excellent', san: 'c3', uci: 'c2c3', color: 'white' };
  const unlinked = 'rnbqk1nr/pp2ppbp/6p1/3p4/3P4/5N2/PPP1BPPP/RNBQK2R w KQkq - 0 6';
  const existingChain = 'rnbqk1nr/pp2ppbp/6p1/3p4/3P4/4PN2/PPP1B1PP/RNBQK2R w KQkq - 0 6';

  assert.equal(explainMove({ ...move, fenBefore: unlinked }),
    'This creates a pawn chain, linked pawns that form a strong structure.');
  assert.equal(explainMove({ ...move, fenBefore: existingChain }), 'This supports the center.');
});

test('rescuing an attacked pawn can take priority over creating a chain', () => {
  const fenBefore = '8/5p2/1k2p1p1/1p2P2p/1K3PPP/8/P7/8 w - - 0 33';
  assert.equal(explainMove({ ply: 65, label: 'great', san: 'g5', uci: 'g4g5', color: 'white', fenBefore }),
    'This moves the pawn out of danger.');
});

test('opening a back-rank bishop takes priority on a recommended chain-creating push', () => {
  const fenBefore = 'rnbqk1nr/pp1p3p/6p1/2pPp3/2P1p3/2P2P2/P1Q3PP/R1B1KBNR b KQkq - 1 8';
  assert.equal(explainMove({ ply: 16, label: 'mistake', san: 'exf3', uci: 'e4f3', bestUci: 'd7d6',
    color: 'black', fenBefore }), 'The better move was to prepare a bishop for development.');
});

test('an off-target pawn pinned to its king cannot recapture', () => {
  const move = { ply: 19, label: 'miss', san: 'c3', uci: 'c2c3', color: 'white', bestUci: 'b3d5' };
  const pinned = 'r2qkbnr/3b1ppp/p3p3/np1p4/3P4/1B3N2/PPP2PPP/RNBQR1K1 w kq - 2 10';
  const unpinned = 'r1kq1bnr/3b1ppp/p3p3/np1p4/3P4/1B3N2/PPP2PPP/RNBQR1K1 w - - 2 10';
  const otherDefender = 'r2qkbnr/3b1ppp/p1p1p3/np1p4/3P4/1B3N2/PPP2PPP/RNBQR1K1 w kq - 2 10';

  assert.equal(explainMove({ ...move, fenBefore: pinned }),
    'This misses an opportunity to win material because the pawn is pinned.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: unpinned }), /because the pawn is pinned/);
  assert.doesNotMatch(explainMove({ ...move, fenBefore: otherDefender }), /because the pawn is pinned/);
});

test('a relative pin counts only when the material gained outweighs the recapture', () => {
  const move = { ply: 49, label: 'brilliant', san: 'Rxb4', uci: 'b1b4', color: 'white' };
  const freeRook = 'r5k1/2q3pp/4p3/p1Pp1r2/Qn1P4/4P3/3N1P1P/1R2K2R w K - 2 25';
  const defendedRook = 'r1q3k1/6pp/4p3/p1Pp1r2/Qn1P4/4P3/3N1P1P/1R2K2R w K - 2 25';

  assert.equal(explainMove({ ...move, fenBefore: freeRook }),
    'This wins material, taking advantage of the pinned defender.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: defendedRook }), /pinned defender/);
});

test('capturing an already undefended pinned pawn does not credit the pin', () => {
  const move = { label: 'excellent', san: 'Bxe6', uci: 'b3e6', color: 'white' };
  const fenBefore = '4k3/8/4p3/8/8/1B6/8/4RK2 w - - 0 1';
  assert.equal(explainMove({ ...move, fenBefore }), 'This captures a free pawn.');
});

test('an error can give the opponent a pawn win by uncovering a relative pin', () => {
  const fenBefore = '2r2rk1/pp1qppbp/2n2np1/3p4/3P4/1QP2B1P/PP1N1PP1/R1BR2K1 w - - 7 13';
  const fenAfter = '2r2rk1/pp1qppbp/2n2np1/3p4/3P4/2P2B1P/PPQN1PP1/R1BR2K1 b - - 8 13';
  assert.equal(explainMove({ label: 'blunder', san: 'Qc2', uci: 'b3c2', color: 'white',
    fenBefore, fenAfter, replyUci: 'c6d4' }), 'This allows the opponent to win material because the pawn is pinned.');
});

test('added pressure on a pinned piece can win material in the continuation', () => {
  const fenBefore = 'r1bqkb1r/pp3ppp/2n2p2/1Bp5/3P4/2P5/PP3PPP/R1BQK1NR w KQkq - 2 8';
  const replyPv = ['a7a6', 'b5a4', 'b7b5', 'd5c6', 'b5a4', 'd1a4'];
  const move = { ply: 15, label: 'best', san: 'd5', uci: 'd4d5', color: 'white', fenBefore };
  assert.equal(explainMove({ ...move, replyPv }), 'Threatening that pinned piece is going to win material.');
  assert.equal(explainMove({ ...move, replyPv: replyPv.slice(0, 3) }),
    'This adds pressure to the pinned knight.');
  assert.doesNotMatch(explainMove({ ...move, replyPv,
    fenBefore: 'r1bq1b1r/ppk2ppp/2n2p2/1Bp5/3P4/2P5/PP3PPP/R1BQK1NR w KQ - 2 8' }), /pinned/);

  const error = {
    ply: 14, label: 'mistake', san: 'Nc6', uci: 'b8c6', color: 'black', bestUci: 'c8d7', replyUci: 'd4d5',
    fenBefore: 'rnbqkb1r/pp3ppp/5p2/1Bp5/3P4/2P5/PP3PPP/R1BQK1NR b KQkq - 1 7',
    fenAfter: fenBefore, replyPv: ['d4d5', ...replyPv],
  };
  assert.equal(explainMove(error),
    'Blocking the check a different way was better. This permits the opponent to win material by adding pressure to a pinned piece.');
  assert.doesNotMatch(explainMove({ ...error, replyPv: error.replyPv.slice(0, 4) }), /win material/);
});

test('a recommended move can pressure a pinned pawn without forcing a material win', () => {
  const pinned = 'r1b2kr1/ppp1qp2/2np3p/2bBp1p1/4P3/P2P2BP/1PP2PPN/R2Q1RK1 b - - 4 14';
  const unpinned = pinned.replace('R2Q1RK1', 'R2Q1R1K');
  const move = { ply: 28, label: 'best', san: 'Qf6', uci: 'e7f6', color: 'black', replyPv: ['g1h1'] };
  assert.equal(explainMove({ ...move, fenBefore: pinned }), 'The pawn comes under even more pressure now.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: unpinned }), /pinned|even more pressure/);
  assert.equal(explainMove({ ...move, fenBefore: pinned, label: 'inaccuracy', san: 'Be6', uci: 'c8e6',
    bestUci: 'e7f6' }), 'The better move was to add pressure to a pinned pawn.');
});

test('a settled exchange explains both allowing and missing the same rook capture', () => {
  const position = '2k5/p1pr2bp/1p1pQ1P1/1q1P1B2/6p1/nP6/P4P2/2K4R w - - 2 32';
  const bestPv = ['e6d7', 'b5d7', 'f5d7', 'c8d7'];
  const miss = { label: 'miss', san: 'Qe8+', uci: 'e6e8', color: 'white', fenBefore: position,
    bestUci: 'e6d7', bestPv };
  assert.equal(explainMove(miss),
    'This misses an opportunity to capture a rook and win material after the follow-up trades.');
  assert.doesNotMatch(explainMove({ ...miss, bestPv: bestPv.slice(0, 3) }), /follow-up trades/);
  assert.doesNotMatch(explainMove({ ...miss, fenBefore: position.replace('p1pr2bp', 'p1pb2bp') }),
    /follow-up trades/);

  const blunder = { label: 'blunder', san: 'Na3', uci: 'c2a3', color: 'black',
    fenBefore: '2k5/p1pr2bp/1p1pQ1P1/1q1P1B2/6p1/1P6/P1n2P2/2K4R b - - 1 31',
    fenAfter: position, replyUci: 'e6d7', replyPv: bestPv };
  assert.equal(explainMove(blunder),
    'This allows the opponent to capture a rook and win material after the follow-up trades.');
});

test('promotion names the new piece', () => {
  const fenBefore = '8/P6k/8/8/8/8/8/7K w - - 0 1';
  assert.equal(explainMove({ label: 'best', san: 'a8=Q', uci: 'a7a8q', color: 'white', fenBefore }),
    'This promotes a pawn to a queen.');
  assert.equal(explainMove({ label: 'excellent', san: 'a8=N', uci: 'a7a8n', color: 'white', fenBefore }),
    'This promotes a pawn to a knight.');
});

test('a great king evasion can take priority over a resulting mate threat', () => {
  const fenBefore = '4Q3/pkpB2bp/1p1p2P1/3q4/6p1/nP6/P4PK1/7R w - - 0 39';
  assert.equal(explainMove({ label: 'great', san: 'Kg1', uci: 'g2g1', color: 'white', fenBefore }),
    'Only move! Evades the check.');
});

test('a pawn capture does not headline an exchange that actually wins a queen', () => {
  const fenBefore = '2r4k/4Q2p/p2p2p1/3BP3/3b1q2/2p5/P5PP/1R5K w - - 0 33';
  const fenAfter = '2r4k/4Q2p/p2p2p1/4P3/3b1q2/1Bp5/P5PP/1R5K b - - 1 33';
  const replyPv = ['d4e5', 'e7e5', 'd6e5', 'h2h4', 'c3c2', 'b3c2'];
  const explanation = explainMove({ label: 'blunder', san: 'Bb3', uci: 'd5b3', color: 'white',
    fenBefore, fenAfter, replyUci: 'd4e5', replyPv });
  assert.doesNotMatch(explanation, /capture a pawn and win material after the follow-up trades/);
});

test('a material gain survives a delayed recapture only after the trades settle', () => {
  const fenBefore = 'r5k1/2p1qppp/3bn3/2n1p3/1pN1P2P/1P4PB/1BP1QP2/3R2K1 w - - 2 27';
  const replyPv = ['e6g5', 'h4g5', 'd6e5', 'b2e5', 'e7e5'];
  const move = { label: 'best', san: 'Nxe5', uci: 'c4e5', color: 'white', fenBefore, replyPv };
  assert.equal(explainMove(move), 'Capturing that pawn wins material after the follow-up trades.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: replyPv.slice(0, 4) }), /follow-up trades/);
  assert.doesNotMatch(explainMove({ ...move, fenBefore: fenBefore.replace('2p1qppp', '2p1qp1p')
    .replace('2n1p3', '2n1p1p1') }), /follow-up trades/);
  assert.doesNotMatch(explainMove({ ...move, fenBefore: fenBefore.replace('r5k1', 'r4nk1')
    .replace('3bn3', '3b4') }), /follow-up trades/);
  assert.doesNotMatch(explainMove({ ...move, fenBefore: fenBefore.replace('2n1p3/1pN1P2P/1P4PB',
    '2n1p1P1/1pN1P2P/1P5B') }), /follow-up trades/);
});

test('a direct check can set up a material-winning discovered check', () => {
  const fenBefore = '2kr3r/1p1b1ppp/pqn1pn2/1N1p4/8/P2B1NQ1/1PP3PP/R4R1K w - - 0 16';
  const replyPv = ['c8b8', 'd6f7', 'b8a7', 'f7h8', 'd8h8'];
  const move = { label: 'great', san: 'Nd6+', uci: 'b5d6', color: 'white', fenBefore, replyPv };
  assert.equal(explainMove(move), 'This will win material through a discovered check.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: replyPv.slice(0, 1) }), /through a discovered check/);
  assert.equal(explainMove({ ...move,
    fenBefore: fenBefore.replace('/8/P2B1NQ1/1PP3PP', '/5P2/P2B1NQ1/1P4PP') }),
    'This will win material through a fork.');
  const error = { label: 'blunder', san: 'a6', uci: 'a7a6', color: 'black',
    fenAfter: fenBefore, replyUci: move.uci, replyPv: [move.uci, ...replyPv] };
  assert.equal(explainMove(error), 'This permits the opponent to win material through a discovered check.');
});

test('only one of two discovered checks may win material', () => {
  const fenBefore = '1k1r3r/1p1b1ppp/pqnNpn2/3p4/8/P2B1NQ1/1PP3PP/R4R1K w - - 2 17';
  const bestPv = ['d6f7', 'b8a8', 'g3g7', 'b6b2', 'f7h8', 'd8g8'];
  const miss = { label: 'miss', san: 'Nc4+', uci: 'd6c4', color: 'white', fenBefore,
    bestUci: 'd6f7', bestPv, replyUci: 'b6c7', replyPv: ['b6c7', 'c4e5'] };
  assert.equal(explainMove(miss), 'This misses an opportunity to win material through a discovered check.');
});

test('a missed checking continuation identifies the rook won by the follow-up fork', () => {
  const fenBefore = '4Q3/pkpB2bp/1p1p2P1/2qP4/6p1/nP6/P4P2/3K3R b - - 2 34';
  const bestPv = ['c5d5', 'd1e2', 'd5f3', 'e2f1', 'f3h1', 'f1e2'];
  assert.equal(explainMove({ label: 'mistake', san: 'Qc2+', uci: 'c5c2', color: 'black',
    fenBefore, bestUci: 'c5d5', bestPv }), 'This misses an opportunity to win a rook through a fork.');
});

test('a pawn guard prevents an otherwise winning pin on the queen', () => {
  const fenBefore = '2kr1b1r/pbpq2pp/1pnp4/5p2/4N2P/3P1QPB/PPP1NP2/R3K2R b KQ - 1 12';
  const move = { label: 'best', san: 'g6', uci: 'g7g6', color: 'black', fenBefore };
  assert.equal(explainMove(move),
    'This stops the opponent from being able to win a queen by pinning a piece to the king.');
  assert.doesNotMatch(explainMove({ ...move, fenBefore: fenBefore.replace('2kr1b1r', '1k1r1b1r') }),
    /pinning a piece to the king/);
  const fenAfter = '2kr1b1r/pbpq2p1/1pnp3p/5p2/4N2P/3P1QPB/PPP1NP2/R3K2R w KQ - 0 13';
  assert.equal(explainMove({ ...move, label: 'blunder', san: 'h6', uci: 'h7h6', fenAfter, replyUci: 'h3f5' }),
    'This allows the opponent to win a queen by pinning a piece to the king.');
});

test('a bishop can stop a fork that otherwise wins one of two pawns', () => {
  const fenBefore = '6k1/2pn1ppp/8/4bPP1/1p2P3/1P1P2PB/6K1/2B5 w - - 1 40';
  const move = { label: 'great', san: 'Be3', uci: 'c1e3', color: 'white', fenBefore };
  assert.equal(explainMove(move), 'This stops the opponent from being able to win a pawn through a fork.');
  assert.doesNotMatch(explainMove({ ...move,
    fenBefore: fenBefore.replace('1P1P2PB/6K1', '3P2PB/1P4K1') }), /win a pawn through a fork/);
  const fenAfter = '6k1/2pn1ppp/8/4bPP1/1p2P3/1P1P2PB/7K/2B5 b - - 2 40';
  assert.equal(explainMove({ ...move, label: 'blunder', san: 'Kh2', uci: 'g2h2', fenAfter, replyUci: 'd7c5' }),
    'This allows the opponent to win a pawn through a fork.');
});

test('a pawn capture is free when the only recapture loses the queen', () => {
  const fenBefore = '2kr4/p1p3bp/1p1p2p1/n2Prp2/3q2PP/3P1Q2/PPR2PB1/2K4R b - - 0 23';
  const move = { label: 'excellent', san: 'fxg4', uci: 'f5g4', color: 'black',
    fenBefore, replyUci: 'f3f7' };
  assert.equal(explainMove(move), 'This captures a free pawn.');
  assert.doesNotMatch(explainMove({ ...move, replyUci: 'f3g4',
    fenBefore: fenBefore.replace('2kr4/', '1qkr4/').replace('/3q2PP/', '/6PP/') }), /free pawn/);
  assert.equal(explainMove({ ...move, replyUci: 'h3g4',
    fenBefore: fenBefore.replace('3q2PP/3P1Q2', '3q2P1/3P1Q1P') }), 'This is an equal trade.');
});

test('capturing a free pawn takes priority over generic praise', () => {
  const fenBefore = '8/p1p3bp/1k1p2P1/1p1q4/6B1/nP6/P3QP2/6KR w - - 1 42';
  const move = { label: 'best', san: 'gxh7', uci: 'g6h7', color: 'white', prevLabel: 'blunder', fenBefore };
  assert.equal(explainMove(move), 'This captures a free pawn.');
  assert.equal(explainMove({ ...move, fenBefore: fenBefore.replace(/^8\//, '5n2/').replace('/nP6/', '/1P6/') }),
    'This captures a free pawn.');
});

test('a pawn can trade up for a knight that threatens to win material', () => {
  const fenBefore = 'r5k1/2p1qppp/3b4/2n1N1n1/1p2P2P/1P4PB/1BP1QP2/3R2K1 w - - 1 28';
  const move = { label: 'best', san: 'hxg5', uci: 'h4g5', color: 'white', fenBefore };
  assert.equal(explainMove(move), 'This captures a knight and eliminates a threat.');
  assert.equal(explainMove({ ...move, fenBefore: fenBefore.replace('2p1qppp', '2pq1ppp') }),
    'This captures a free knight.');
});

test('a completed pawn exchange takes priority over an incidental fork', () => {
  const fenBefore = 'r4rk1/2p1qppp/b2b1n2/p1n1p3/1p2P3/PP1N2P1/1BPNQP1P/R2R1BK1 w - - 0 17';
  const move = { label: 'best', san: 'axb4', uci: 'a3b4', color: 'white', fenBefore, replyUci: 'a5b4' };
  assert.equal(explainMove({ ...move, replyPv: ['a5b4', 'e2e1'] }), 'This is an equal trade.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: ['a5b4'] }), /equal trade/);
});

test('a checking offer can draw a queen away from a bishop it defends', () => {
  const fenBefore = '2kr1r2/pp1q2b1/n1p2p1p/4p1pn/2NpP3/PP1P1PPb/1BPQNKBP/R6R w - - 2 17';
  const miss = { label: 'miss', san: 'Bxh3', uci: 'g2h3', color: 'white', fenBefore,
    bestUci: 'c4d6', bestPv: ['c4d6', 'd7d6', 'g2h3'] };
  assert.equal(explainMove(miss), 'This misses an opportunity to decoy a piece away from its post.');
  assert.doesNotMatch(explainMove({ ...miss,
    fenBefore: fenBefore.replace('pp1q2b1', 'pp2q1b1'), bestPv: ['c4d6', 'e7d6', 'g2h3'] }), /decoy/);
});

test('an evaluation change can explain the error when there is no concrete material loss', () => {
  const move = {
    label: 'mistake', san: 'Nxc5', uci: 'd7c5', color: 'black',
    fenBefore: '2rr1bk1/1b1n1ppp/1q2pn2/1pNp4/1P1P4/6P1/1BPNQPBP/2R1R1K1 b - - 2 19',
    fenAfter: '2rr1bk1/1b3ppp/1q2pn2/1pnp4/1P1P4/6P1/1BPNQPBP/2R1R1K1 w - - 0 20',
    bestUci: 'b7c6', replyUci: 'd4c5', replyPv: ['d4c5', 'b6c6'], bestScore: { cp: -31 },
  };
  assert.equal(explainMove({ ...move, playedScore: { cp: -286 } }),
    'The game was close to equal, but now Black is in a losing position.');
  assert.equal(explainMove({ ...move, playedScore: { cp: -156 } }),
    'The game was close to equal, but now White has the advantage.');
  assert.doesNotMatch(explainMove({ ...move, playedScore: { cp: -72 } }), /close to equal|losing position/);
  assert.doesNotMatch(explainMove({ ...move, playedScore: { cp: -286 }, bestScore: null }),
    /close to equal|losing position/);
});

test('losing an advantage uses the mover color and leaves concrete mate language in place', () => {
  const move = { label: 'mistake', color: 'white', bestScore: { cp: 198 }, playedScore: { cp: 42 } };
  assert.equal(explainMove(move), 'The game is still close to equal, but White lost their advantage.');
  assert.equal(explainMove({ ...move, color: 'black', bestScore: { cp: 260 } }),
    'Black lost their winning advantage and now the game is close to equal.');
  assert.equal(explainMove({ ...move, color: 'black', bestScore: { cp: 104 }, playedScore: { cp: -147 } }),
    'The advantage has moved from Black to White.');
  assert.equal(explainMove({ ...move, playedScore: { mate: -2 }, replyScore: { mate: 2 } }),
    'This allows checkmate in 2.');
});

test('an equal capture does not hide a safer queen move behind an evaluation summary', () => {
  assert.equal(explainMove({
    label: 'mistake', san: 'Qxg5+', uci: 'e7g5', color: 'white',
    fenBefore: '5r2/4QBk1/p2p3p/2pPb1q1/2P5/5RPP/5P1K/8 w - - 1 34',
    fenAfter: '5r2/5Bk1/p2p3p/2pPb1Q1/2P5/5RPP/5P1K/8 b - - 0 34',
    bestUci: 'e7b7', bestScore: { cp: 414 }, playedScore: { cp: 0 },
    replyUci: 'h6g5', replyPv: ['h6g5', 'f7h5', 'f8f3'],
  }), 'Moving the queen to a safer square was better.');
});

test('a ladder mate requires two sliders and a legal mate on the board edge', () => {
  const fenBefore = '5k2/1pR4p/p3p3/4p2p/8/2P1P3/PP4r1/2KR4 w - - 0 28';
  const removed = fenBefore.replace('1pR4p', '1p5p');
  const relocated = removed.replace('/p3p3/', '/p1R1p3/');
  assert.equal(explainMove({ label: 'best', san: 'Rd8#', uci: 'd1d8', color: 'white', fenBefore }),
    'This delivers a ladder mate.');
  for (const position of [removed, relocated]) {
    assert.doesNotMatch(explainMove({ label: 'best', san: 'Rd8+', uci: 'd1d8',
      color: 'white', fenBefore: position }), /ladder mate/);
  }
  const move = { label: 'best', san: 'Rdd7', uci: 'd1d7', color: 'white', fenBefore,
    bestUci: 'd1d8', bestPv: ['d1d8'], bestScore: { mate: 1 }, playedScore: { mate: 8 } };
  assert.equal(explainMove(move), 'This misses an opportunity to deliver a ladder mate.');
  assert.doesNotMatch(explainMove({ ...move, playedScore: { mate: 1 } }), /misses.*ladder mate/);
});

test('a rook capture can threaten a ladder mate before the opponent allows it', () => {
  const before = '5k2/1pr3Rp/p3p3/4p2p/8/2P1P3/PP3rP1/2KR4 w - - 2 27';
  const after = '5k2/1pR4p/p3p3/4p2p/8/2P1P3/PP3rP1/2KR4 b - - 0 27';
  for (const label of ['best', 'great']) {
    assert.equal(explainMove({ label, san: 'Rxc7', uci: 'g7c7', color: 'white', fenBefore: before, fenAfter: after }),
      'This captures a free rook. This threatens to deliver a ladder mate.');
  }
  const rookCapture = { label: 'good', san: 'Rxg2', uci: 'f2g2', color: 'black',
    fenBefore: after, fenAfter: '5k2/1pR4p/p3p3/4p2p/8/2P1P3/PP4r1/2KR4 w - - 0 28',
    replyUci: 'd1d8', replyPv: ['d1d8'], replyScore: { mate: 1 } };
  assert.equal(explainMove(rookCapture), 'This allows the opponent to deliver a ladder mate.');
  assert.doesNotMatch(explainMove({ ...rookCapture, bestScore: { mate: -1 } }), /allows.*ladder mate/);
});

test('which king evasion loses the queen depends on the compensation', () => {
  const fenBefore = '2k2r2/pp6/n1p4p/6p1/2nq4/PP1P1PPN/2PQ1K1P/7R w - - 6 30';
  const move = { label: 'best', san: 'Kg2', uci: 'f2g2', color: 'white', fenBefore,
    bestUci: 'f2e1', bestPv: ['f2e1', 'f8e8', 'e1d1', 'c4d2', 'd1d2'],
    replyUci: 'c4d2', replyPv: ['c4d2', 'h3f2'] };
  assert.equal(explainMove(move), 'This gives away a free queen.');
  assert.equal(explainMove({ ...move, bestPv: ['f2e1'] }), 'This evades the check.');
  assert.equal(explainMove({ ...move,
    fenBefore: '2k2r2/pp6/2p4p/6pR/2nq4/PP1P1PPN/2PQ1K1P/1n6 w - - 6 30',
    bestPv: ['f2e1', 'c4d2', 'e1e2'] }), 'This evades the check.');
});

test('a king evasion can expose a discovered check that wins the queen', () => {
  const fenBefore = '2k2r2/pp6/n1p4p/6p1/3q4/PP1PnPPN/2PQ2KP/7R w - - 4 29';
  const move = { label: 'excellent', san: 'Kf2', uci: 'g2f2', color: 'white', fenBefore,
    bestUci: 'd2e3', bestPv: ['d2e3', 'd4e3', 'h1f1'], bestScore: { cp: -956 },
    playedScore: { cp: -1268 }, replyUci: 'e3c4',
    replyPv: ['e3c4', 'f2e2', 'f8e8', 'e2d1', 'c4d2', 'd1d2'] };
  assert.equal(explainMove(move), 'This allows the opponent to win a queen through a discovered check.');
  assert.equal(explainMove({ ...move, playedScore: { cp: -987 } }), 'This evades the check.');
});

test('distinguishes a better check with the same piece from a missed check', () => {
  const position = {
    label: 'mistake', color: 'black', ply: 70,
    fenBefore: '2k5/pp2RQ2/8/7p/7P/1KPq4/1P4P1/3r4 b - - 8 35',
    bestUci: 'd3b5', bestScore: { cp: 0 }, secondScore: { cp: -142 },
    playedScore: { cp: -206 },
  };

  assert.equal(explainMove({
    ...position, san: 'Qd5+', uci: 'd3d5', replyUci: 'f7d5',
    fenAfter: '2k5/pp2RQ2/8/3q3p/7P/1KP5/1P4P1/3r4 w - - 9 36',
  }), 'This misses a better way to check the king with a queen.');
  assert.equal(explainMove({
    ...position, san: 'Qd7', uci: 'd3d7',
    fenAfter: '2k5/pp1qRQ2/8/7p/7P/1KP5/1P4P1/3r4 w - - 9 36',
  }), 'Giving check was better.');
  assert.equal(explainMove({
    ...position, label: 'blunder', san: 'Qc2+', uci: 'd3c2', replyUci: 'b3c2',
    playedScore: { mate: -4 }, replyScore: { mate: 4 },
    fenAfter: '2k5/pp2RQ2/8/7p/7P/1KP5/1Pq3P1/3r4 w - - 9 36',
  }), 'This allows checkmate in 4.');
});

test('a missed decisive move can take priority over a generic endgame principle', () => {
  const move = {
    label: 'mistake', color: 'white', san: 'a4', uci: 'a2a4', ply: 67,
    fenBefore: '8/5p2/k3p1p1/1p2P1Pp/1K3P1P/8/P7/8 w - - 1 34',
    fenAfter: '8/5p2/k3p1p1/1p2P1Pp/PK3P1P/8/8/8 b - - 0 34',
    bestUci: 'b4c5', bestScore: { cp: 515 }, bestPv: ['b4c5', 'a6a5'],
    playedScore: { cp: 0 }, secondScore: { cp: 0 },
    replyUci: 'b5a4', replyScore: { cp: 0 },
    replyPv: ['b5a4', 'b4a4', 'a6b6', 'a4b4', 'b6c6', 'b4c4', 'c6b6', 'c4b4'],
  };

  assert.equal(explainMove(move), 'This was a tough spot. There was only one good move, and it was easy to miss.');
  assert.equal(explainMove({ ...move, secondScore: { cp: 340 } }), 'Activating the king was better.');
  assert.equal(explainMove({ ...move, secondScore: undefined }), 'Activating the king was better.');
});

test('the recommended move can leave the moved piece en prise', () => {
  assert.equal(explainMove({
    label: 'mistake', color: 'black', ply: 34, san: 'Bxf3', uci: 'b7f3',
    fenBefore: 'r3k1r1/1bqp1p2/p3p3/2p2n1p/2P3nP/1PB2NP1/P2QPPB1/R4RK1 b q - 4 17',
    fenAfter: 'r3k1r1/2qp1p2/p3p3/2p2n1p/2P3nP/1PB2bP1/P2QPPB1/R4RK1 w q - 0 18',
    bestUci: 'g4e3', bestScore: { cp: -50 }, bestPv: ['g4e3', 'f2e3', 'c7g3', 'f1f2'],
    playedScore: { cp: -300 }, replyUci: 'e2f3', replyPv: ['e2f3', 'g4f2'],
  }), 'This misses an opportunity to deflect a key defender.');

  const rook = {
    label: 'mistake', color: 'white', ply: 65, san: 'Qg4+', uci: 'e6g4',
    fenBefore: '4R3/2qr2pp/p3Qbk1/8/1pNp4/1Pn3P1/P1P2P1P/6K1 w - - 7 33',
    fenAfter: '4R3/2qr2pp/p4bk1/8/1pNp2Q1/1Pn3P1/P1P2P1P/6K1 b - - 8 33',
    bestUci: 'e8c8', bestScore: { cp: 453 }, bestPv: ['e8c8', 'c3e2'],
    playedScore: { cp: 0 }, replyUci: 'g6h6', replyPv: ['g6h6', 'g4h3'],
  };
  assert.equal(explainMove(rook), 'The better move was to leave a rook en prise.');
  assert.equal(explainMove({ ...rook, tacticalError: true }),
    'White lost their winning advantage and now the game is close to equal. The better move was to leave a rook en prise.');
});

test('a knight offer requires a legal capture that wins the whole piece', () => {
  const position = {
    label: 'mistake', color: 'white', ply: 1, san: 'Na4', uci: 'c3a4',
    bestUci: 'c3e4', bestScore: { cp: 0 }, playedScore: { cp: -197 },
  };

  for (const [fenBefore, fenAfter] of [
    ['4k3/8/3p4/8/8/2N5/8/4K3 w - - 0 1', '4k3/8/3p4/8/N7/8/8/4K3 b - - 1 1'],
    ['4k3/8/8/3p4/8/2N2P2/8/4K3 w - - 0 1', '4k3/8/8/3p4/N7/5P2/8/4K3 b - - 1 1'],
  ]) {
    assert.doesNotMatch(explainMove({ ...position, fenBefore, fenAfter }), /en prise/);
  }
});

test('a recommended capture can sacrifice the piece that takes', () => {
  const move = {
    label: 'miss', color: 'white', ply: 35, san: 'Na4', uci: 'c3a4',
    fenBefore: 'r1b1rbk1/1pqn1ppp/p1p2n2/2p1N3/3PPP2/1PN1B1P1/P3Q1BP/2RR2K1 w - - 3 18',
    fenAfter: 'r1b1rbk1/1pqn1ppp/p1p2n2/2p1N3/N2PPP2/1P2B1P1/P3Q1BP/2RR2K1 b - - 4 18',
    bestUci: 'e5f7', bestScore: { cp: 348 }, bestPv: ['e5f7', 'c5d4'],
    playedScore: { cp: 13 }, replyUci: 'c5d4',
  };
  assert.equal(explainMove(move), 'The better move was to sacrifice a knight with a capture.');
  assert.doesNotMatch(explainMove({ ...move, bestScore: { cp: -350 }, playedScore: { cp: -610 } }), /sacrifice/);
  assert.doesNotMatch(explainMove({ ...move, playedScore: { cp: 325 } }), /sacrifice/);

  assert.doesNotMatch(explainMove({
    label: 'mistake', color: 'white', ply: 1, san: 'Nc4', uci: 'e5c4',
    fenBefore: '4k3/5b2/8/4N3/8/8/8/4K3 w - - 0 1',
    fenAfter: '4k3/5b2/8/8/2N5/8/8/4K3 b - - 1 1',
    bestUci: 'e5f7', bestScore: { cp: 0 }, bestPv: ['e5f7', 'e8f7'], playedScore: { cp: -180 },
  }), /sacrifice/);
});

test('a setup move can allow a later skewer that wins the exchange', () => {
  const move = {
    san: 'h6', uci: 'h7h6', color: 'black', label: 'miss', ply: 40,
    fenBefore: '2rr4/pp1q1pkp/5np1/3pb1B1/8/2P2B1P/PPQR1PP1/R5K1 b - - 5 20',
    fenAfter: '2rr4/pp1q1pk1/5npp/3pb1B1/8/2P2B1P/PPQR1PP1/R5K1 w - - 0 21',
    bestUci: 'd7c7', bestPv: ['d7c7', 'c2a4'], bestScore: { cp: -58 }, playedScore: { cp: -462 },
    replyUci: 'g5f6', replyPv: ['g5f6', 'e5f6', 'f3g4', 'd7b5', 'g4c8', 'd8c8'],
  };
  assert.equal(explainMove(move), 'This allows the opponent to win material through an eventual skewer.');
  assert.doesNotMatch(explainMove({
    ...move,
    fenBefore: move.fenBefore.replace('2rr4', '1r1r4'),
    fenAfter: move.fenAfter.replace('2rr4', '1r1r4'),
    replyPv: move.replyPv.slice(0, 5),
  }), /skewer/);
  assert.doesNotMatch(explainMove({ ...move, replyPv: move.replyPv.slice(0, 4) }), /skewer/);
});

test('a delayed skewer can be proved off the engine line and must survive every defense', () => {
  const move = {
    san: 'Ke8', uci: 'f8e8', color: 'black', label: 'inaccuracy', ply: 64,
    fenBefore: 'r4k2/1pPR4/pb1P3p/3n4/PP4p1/2P3P1/3N1PP1/6K1 b - - 4 32',
    fenAfter: 'r3k3/1pPR4/pb1P3p/3n4/PP4p1/2P3P1/3N1PP1/6K1 w - - 5 33',
    bestUci: 'd5f6', bestPv: ['d5f6', 'd7e7'], bestScore: { cp: -414 }, playedScore: { cp: -551 },
    replyUci: 'd7h7', replyPv: ['d7h7', 'b6c7', 'h7h8', 'e8d7', 'h8a8'],
  };
  const skewer = 'This allows the opponent to win a rook through an eventual skewer.';
  const alternate = { ...move, replyPv: ['d7h7', 'b6c7', 'd6c7', 'a8c8', 'd2e4'] };
  assert.equal(explainMove(move), skewer);
  assert.equal(explainMove(alternate), skewer);
  assert.doesNotMatch(explainMove({ ...alternate, replyPv: ['d7h7'] }), /skewer/);

  // The king can now retreat toward the rook and recapture it on that square.
  assert.doesNotMatch(explainMove({
    ...alternate,
    fenBefore: move.fenBefore.replace('r4k2', '2r2k2'),
    fenAfter: move.fenAfter.replace('r3k3', '2r1k3'),
    replyPv: alternate.replyPv.slice(0, 3),
  }), /skewer/);
});

test('a forcing check can set up a later fork with a verified rook capture', () => {
  const move = {
    label: 'inaccuracy', color: 'white', ply: 61, san: 'Qxe4+', uci: 'd4e4',
    fenBefore: '4k1r1/pr6/6q1/2B3p1/1P1Qp1p1/3P1PP1/8/2R2RK1 w - - 0 31',
    fenAfter: '4k1r1/pr6/6q1/2B3p1/1P2Q1p1/3P1PP1/8/2R2RK1 b - - 0 31',
    bestUci: 'd4e5', bestPv: ['d4e5', 'e8d8', 'e5d5', 'd8e8', 'f3e4'],
    bestScore: { cp: 1527 }, playedScore: { cp: 602 }, replyUci: 'g6e4', replyPv: ['g6e4', 'f3e4', 'g8h8'],
  };
  assert.equal(explainMove(move), 'This misses an opportunity to win a rook through an eventual fork.');
  assert.doesNotMatch(explainMove({
    ...move,
    fenBefore: move.fenBefore.replace('pr6/6q1', 'p7/1r4q1'),
    fenAfter: move.fenAfter.replace('pr6/6q1', 'p7/1r4q1'),
    bestPv: [...move.bestPv.slice(0, 4), 'd5g8', 'g6g8'],
  }), /fork/);
});

test('a fork can win a pawn protected by the piece driven away', () => {
  const move = {
    label: 'miss', color: 'black', ply: 76, san: 'Rf6', uci: 'd6f6',
    fenBefore: '6k1/5p1p/3r2p1/p7/Pp6/4NB1P/1P2QPPK/2q5 b - - 14 38',
    fenAfter: '6k1/5p1p/5rp1/p7/Pp6/4NB1P/1P2QPPK/2q5 w - - 15 39',
    bestUci: 'd6d2', bestPv: ['d6d2', 'e2b5', 'c1c7', 'h2g1', 'd2b2'],
    bestScore: { cp: 0 }, playedScore: { cp: -358 }, replyUci: 'b2b3', replyPv: ['b2b3', 'h7h5'],
  };
  assert.equal(explainMove(move), 'This misses an opportunity to win a pawn through a fork.');
  assert.doesNotMatch(explainMove({
    ...move,
    fenBefore: move.fenBefore.replace('4NB1P/1P2QPPK', '1P2NB1P/4QPPK'),
    fenAfter: move.fenAfter.replace('4NB1P/1P2QPPK', '1P2NB1P/4QPPK'),
    replyUci: undefined, replyPv: undefined,
  }), /fork/);
});

test('a check can fork a pawn whose capture opens an attack on a second piece', () => {
  const move = {
    label: 'miss', color: 'white', ply: 21, san: 'Qb3', uci: 'd1b3',
    fenBefore: 'r1b1kbr1/pppp2pp/2n5/q5B1/3PP3/2P5/PP3PPP/RN1Q1RK1 w - - 3 11',
    fenAfter: 'r1b1kbr1/pppp2pp/2n5/q5B1/3PP3/1QP5/PP3PPP/RN3RK1 b - - 4 11',
    bestUci: 'd1h5', bestPv: ['d1h5', 'g7g6', 'h5h7', 'a5g5', 'h7g8', 'c6e7'],
    bestScore: { cp: 216 }, playedScore: { cp: 0 },
  };
  const opportunity = 'This misses an opportunity to win material through a fork.';
  assert.equal(explainMove(move), opportunity);

  for (const backRank of ['rrb1kb2', '2b1kbrr']) {
    assert.doesNotMatch(explainMove({
      ...move,
      fenBefore: move.fenBefore.replace('r1b1kbr1', backRank),
      fenAfter: move.fenAfter.replace('r1b1kbr1', backRank),
    }), /through a fork/);
  }
  assert.doesNotMatch(explainMove({ ...move, bestPv: move.bestPv.slice(0, 4) }), /through a fork/);
});

test('a missed capture and the allowed fork can both be explained', () => {
  const move = {
    color: 'black', ply: 20, san: 'Ke8', uci: 'e7e8',
    fenBefore: 'r1b2br1/ppppk1pp/2n5/q5B1/3PP3/2P5/PP3PPP/RN1Q1RK1 b - - 2 10',
    fenAfter: 'r1b1kbr1/pppp2pp/2n5/q5B1/3PP3/2P5/PP3PPP/RN1Q1RK1 w - - 3 11',
    bestUci: 'a5g5', bestScore: { cp: 486 }, playedScore: { cp: -216 },
    replyUci: 'd1h5', replyPv: ['d1h5', 'g7g6', 'h5h7', 'a5g5', 'h7g8'],
  };
  const explanation = 'This allows the opponent to win material through a fork. This misses an opportunity to capture a free bishop.';
  assert.equal(explainMove({ ...move, label: 'miss' }), explanation);
  assert.equal(explainMove({ ...move, label: 'blunder' }), explanation);
});

test('an attack gains a tempo when the target retreats, with separate development wording', () => {
  const move = {
    color: 'black', label: 'best', ply: 22, san: 'Nc6', uci: 'b8c6', replyUci: 'd4a4',
    fenBefore: 'rnbq3r/ppp3k1/3b1np1/8/3Q4/2P5/PP3PPP/RNB1KBNR b KQ - 2 11',
    fenAfter: 'r1bq3r/ppp3k1/2nb1np1/8/3Q4/2P5/PP3PPP/RNB1KBNR w KQ - 3 12',
  };
  assert.equal(explainMove(move), 'This develops a piece while also winning a tempo on a queen.');
  assert.equal(explainMove({
    ...move, uci: 'a5c6',
    fenBefore: 'r1bq3r/ppp3k1/3b1np1/n7/3Q4/2P5/PP3PPP/RNB1KBNR b KQ - 2 11',
  }), 'This wins a tempo by threatening a queen.');
  assert.doesNotMatch(explainMove({ ...move, replyUci: 'h2h3' }), /tempo/);
});

test('a missed move can threaten the same rook from a better square', () => {
  const move = {
    color: 'black', label: 'mistake', ply: 52, san: 'Qd7', uci: 'g7d7',
    fenBefore: '1r6/2k3q1/1p1p3p/2pPpR2/2P3n1/2P5/1Q4PP/2B3K1 b - - 0 26',
    fenAfter: '1r6/2kq4/1p1p3p/2pPpR2/2P3n1/2P5/1Q4PP/2B3K1 w - - 1 27',
    bestUci: 'g7g6', bestPv: ['g7g6', 'f5f1', 'b8g8'], bestScore: { cp: -31 },
    playedScore: { cp: -242 }, replyUci: 'f5f1',
  };
  assert.equal(explainMove(move), 'This misses a better way to win a tempo by threatening a rook.');
  assert.doesNotMatch(explainMove({ ...move, bestPv: ['g7g6', 'h2h3'] }), /tempo/);
});

test('an equal pawn swap does not obscure a bishop and queen coordinating', async () => {
  const move = {
    label: 'inaccuracy', color: 'black', ply: 24, san: 'Qb6', uci: 'd8b6',
    fenBefore: 'r2qk1nr/pp1n1pp1/4p2p/2bpP1P1/5B1P/3Q1N2/PPP2P2/RN2K2R b KQkq - 2 12',
    fenAfter: 'r3k1nr/pp1n1pp1/1q2p2p/2bpP1P1/5B1P/3Q1N2/PPP2P2/RN2K2R w KQkq - 3 13',
    bestUci: 'h6g5', bestPv: ['h6g5', 'f4g5', 'd8b6', 'b1c3', 'c5f2', 'e1d1'],
    bestScore: { cp: 265 }, playedScore: { cp: 186 }, replyUci: 'e1g1',
  };
  const { buildReview } = await import('../extension/core/analyze.js');
  const { arrowForPly } = await import('../extension/core/keymoments.js');
  const evals = new Map([
    [move.fenBefore, [{ uci: move.bestUci, score: move.bestScore, pv: move.bestPv }]],
    [move.fenAfter, [{ uci: move.replyUci, score: { cp: -186 }, pv: ['e1g1'] }]],
  ]);
  const [review] = buildReview([{ ...move, legalMoves: 20, book: false, captured: false, to: 'b6' }], evals);
  assert.equal(review.label, 'good');
  assert.equal(review.explanation, 'By stacking pieces, Black improves coordination.');
  assert.equal(arrowForPly(review), null);
  assert.equal(explainMove({ ...move, label: 'excellent' }), 'By stacking pieces, Black improves coordination.');

  assert.doesNotMatch(explainMove({
    ...move, label: 'good',
    fenBefore: move.fenBefore.replace('pp1n1pp1/4p2p/2bpP1P1', 'pp1nbpp1/4p2p/3pP1P1'),
    fenAfter: move.fenAfter.replace('pp1n1pp1/1q2p2p/2bpP1P1', 'pp1nbpp1/1q2p2p/3pP1P1'),
  }), /stacking/);
});

test('the front slider can improve coordination by moving onto the supported diagonal', () => {
  const move = {
    label: 'best', color: 'white', ply: 71, san: 'Be5', uci: 'g3e5',
    fenBefore: '6k1/p2b1pp1/3P3p/r7/n2QP3/5NBP/p1q2PPK/R7 w - - 3 36',
    fenAfter: '6k1/p2b1pp1/3P3p/r3B3/n2QP3/5N1P/p1q2PPK/R7 b - - 4 36',
  };
  assert.equal(explainMove(move), 'By stacking pieces, White improves coordination.');
  assert.doesNotMatch(explainMove({
    ...move,
    fenBefore: move.fenBefore.replace('n2QP3/5NBP', 'n3P3/4QNBP'),
    fenAfter: move.fenAfter.replace('n2QP3/5N1P', 'n3P3/4QN1P'),
  }), /stacking/);
});

test('a quiet pawn move can prepare a supported push in the center', () => {
  const move = {
    label: 'mistake', color: 'white', ply: 19, san: 'd4', uci: 'd2d4',
    fenBefore: 'r1b1kb1r/2qp1pp1/ppn1p3/2p4p/2P3nP/1PN2NP1/PB1PPPB1/R2Q1RK1 w kq - 0 10',
    fenAfter: 'r1b1kb1r/2qp1pp1/ppn1p3/2p4p/2PP2nP/1PN2NP1/PB2PPB1/R2Q1RK1 b kq - 0 10',
    bestUci: 'e2e3', bestPv: ['e2e3', 'a8b8', 'd2d4'], bestScore: { cp: 185 },
    playedScore: { cp: 58 }, replyUci: 'c5d4', replyPv: ['c5d4', 'f3d4'],
  };
  assert.equal(explainMove(move), 'The better move was to prepare a central pawn push.');
  assert.doesNotMatch(explainMove({ ...move, bestPv: ['e2e3', 'a8b8', 'd2d3'] }), /central pawn push/);
  assert.equal(explainMove({
    ...move, label: 'best', san: 'e3', uci: 'e2e3', replyUci: 'a8b8', replyPv: ['a8b8', 'd2d4'],
    fenAfter: 'r1b1kb1r/2qp1pp1/ppn1p3/2p4p/2P3nP/1PN1PNP1/PB1P1PB1/R2Q1RK1 b kq - 0 10',
  }), 'This move strengthens the base for a future center push.');
});

test('a safe retreat alone does not establish why the alternative is better', () => {
  const move = {
    label: 'mistake', color: 'black', ply: 68, san: 'Nd3', uci: 'c5d3',
    fenBefore: '4r1k1/5ppp/1R2b3/1pn1P3/8/1P4PP/1R4BK/8 b - - 2 34',
    fenAfter: '4r1k1/5ppp/1R2b3/1p2P3/8/1P1n2PP/1R4BK/8 w - - 3 35',
    bestUci: 'b5b4', bestPv: ['b5b4', 'g2f1', 'c5b3', 'b6b4'],
    bestScore: { cp: -241 }, playedScore: { cp: -421 }, replyUci: 'b2d2',
  };
  assert.equal(explainMove({ ...move, replyPv: ['b2d2', 'd3c1', 'b3b4'] }), 'A more accurate move was available.');
  assert.equal(explainMove({ ...move, replyPv: ['b2d2', 'd3e5', 'b6b5'] }), 'A more accurate move was available.');
});

test('a challenge to a pawn chain takes priority over adding an attacker', () => {
  assert.equal(explainMove({
    label: 'mistake', color: 'white', ply: 51, san: 'Ne5', uci: 'f3e5',
    fenBefore: '1r1r2k1/pp3pp1/2p1q2p/P2n4/1PQP4/4PN1P/5PP1/2R2RK1 w - - 1 26',
    bestUci: 'b4b5', bestPv: ['b4b5', 'd8c8', 'b5c6'],
    bestScore: { cp: 220 }, playedScore: { cp: 142 },
  }), 'The better move was to attack a pawn chain.');

  const move = {
    label: 'best', color: 'white', ply: 57, san: 'a6', uci: 'a5a6',
    fenBefore: '1r1r2k1/pp4p1/2p1np1p/P7/1P1P4/3NP2P/5PP1/2R2RK1 w - - 0 29',
    fenAfter: '1r1r2k1/pp4p1/P1p1np1p/8/1P1P4/3NP2P/5PP1/2R2RK1 b - - 0 29',
    replyUci: 'd8c8', replyPv: ['d8c8', 'a6b7', 'b8b7'],
  };
  assert.equal(explainMove(move), 'This attacks a pawn chain.');
  assert.doesNotMatch(explainMove({ ...move, replyPv: ['d8c8', 'h3h4'] }), /attacks a pawn chain/);
});

test('a capture sacrifice that draws the pinning piece names the sacrificed piece', () => {
  const args = {
    label: 'brilliant', san: 'Qxc7', color: 'black', uci: 'b6c7',
    fenBefore: 'rnRbk2r/2B2ppp/1q2pn2/p2p4/3P4/P4N2/1P3PPP/3QKb1R b Kkq - 1 15',
    replyUci: 'c8c7', replyPv: ['c8c7', 'd8c7'],
  };
  const sacrifice = 'The queen was sacrificed. A stunning move!';
  assert.equal(explainMove(args), sacrifice);
  assert.notEqual(explainMove({...args, replyPv: ['c8c7']}), sacrifice);

  const unpinned = args.fenBefore.replace('rnRbk2r/2B2ppp', 'rnRb3r/2B1kppp').replace('Kkq', 'K');
  assert.notEqual(explainMove({...args, fenBefore: unpinned}), sacrifice);
});

test('explain the exposed pinned piece when the better move answers with a stronger threat', () => {
  const args = {
    label: 'mistake', san: 'Rxd2', color: 'black', uci: 'f2d2',
    fenBefore: '8/p1r5/Qn1kb2p/P2pb1pB/2p5/2P3PP/3N1rPK/4R3 b - - 0 29',
    fenAfter: '8/p1r5/Qn1kb2p/P2pb1pB/2p5/2P3PP/3r2PK/4R3 w - - 0 30',
    bestUci: 'e6c8', bestScore: {cp: -329}, playedScore: {cp: -793},
    replyUci: 'a5b6', replyPv: ['a5b6', 'a7b6', 'a6b6'],
  };
  const exposure = 'That leaves a knight open to being captured.';
  assert.equal(explainMove(args), exposure);
  assert.notEqual(explainMove({...args, bestUci: 'e6d7'}), exposure);
  assert.notEqual(explainMove({...args,
    fenBefore: args.fenBefore.replace('Qn1k', '1n1k'),
    fenAfter: args.fenAfter.replace('Qn1k', '1n1k'),
  }), exposure);
});

test('a fork can target a defended piece when recapturing would lose material', () => {
  const fen = 'rnRbk2r/5ppp/1q2pn2/p2p4/3P1B2/P4N2/1P3PPP/3QKb1R w Kkq - 0 15';
  const uci = 'f4c7';
  assert.deepEqual(detectFork(fen, uci), { pieces: ['queen', 'bishop'] });
  assert.equal(explainMove({label: 'best', san: 'Bc7', color: 'white', fenBefore: fen, uci}),
    'This forks the queen and bishop.');

  // Swap each minor piece out for an opposing knight to keep the rook lines blocked.
  const withoutKnight = fen.replace('rnRbk2r', 'rNRbk2r').replace('P4N2', 'P7');
  const withoutBishop = fen.replace('rnRbk2r', 'rnRNk2r').replace('P4N2', 'P7');
  assert.deepEqual(detectFork(withoutKnight, uci), { pieces: ['queen', 'bishop'] });
  assert.equal(detectFork(withoutBishop, uci), null);

  const queenMoved = fen.replace('5ppp/1q2pn2', 'q4ppp/4pn2');
  assert.equal(detectFork(queenMoved, uci), null);

  const pinRemoved = fen.replace('rnRbk2r/5ppp', 'rnRb3r/4kppp').replace('Kkq', 'K');
  assert.equal(detectFork(pinRemoved, uci), null);
});

test('finish an ongoing exchange before naming the queen lost for a rook', () => {
  const args = {
    label: 'mistake', san: 'Rd1', color: 'white', uci: 'e1d1', tacticalError: true,
    fenBefore: '2kr3r/pp2RpQ1/8/7p/7P/2P5/1P3qP1/2K1R3 w - - 3 25',
    fenAfter: '2kr3r/pp2RpQ1/8/7p/7P/2P5/1P3qP1/2KR4 b - - 4 25',
    bestUci: 'g7g5', bestScore: {cp: 42}, playedScore: {cp: -778},
    replyUci: 'd8d1', replyPv: ['d8d1', 'c1d1', 'h8d8', 'g7d4', 'd8d4', 'c3d4', 'f2d4', 'd1e2'],
  };
  assert.equal(explainMove(args), 'This loses a queen.');
  assert.equal(explainMove({...args, replyPv: args.replyPv.slice(0, 6)}), 'This allows the opponent to lure a piece onto a vulnerable square.');
});

test('a delayed fork can cost the queen even when it wins back two minor pieces', () => {
  const args = {
    label: 'mistake', san: 'f5', color: 'black', uci: 'f7f5', tacticalError: true,
    fenBefore: '2kr3r/p2qnpb1/2n1b2p/3p2p1/2pP4/2P2NB1/P2N1PPP/1R1QRBK1 b - - 1 16',
    fenAfter: '2kr3r/p2qn1b1/2n1b2p/3p1pp1/2pP4/2P2NB1/P2N1PPP/1R1QRBK1 w - - 0 17',
    bestUci: 'd8g8', bestScore: {cp: -382}, playedScore: {cp: -676},
    replyUci: 'd2b3', replyPv: ['d2b3', 'f5f4', 'b3c5', 'f4g3', 'c5d7', 'g3f2', 'g1f2', 'c8d7'],
  };
  assert.equal(explainMove(args), 'This leads to losing a queen.');
  assert.notEqual(explainMove({...args, replyPv: args.replyPv.slice(0, 4)}), 'This leads to losing a queen.');
});

test('a newly pinned rook can be the main reason even when the move is an inaccuracy', () => {
  const args = {
    label: 'inaccuracy', san: 'Re5', color: 'black', uci: 'e8e5',
    fenBefore: '4r3/2kr4/6R1/p1pP2B1/4p3/1P3pP1/P2R1P2/6K1 b - - 1 36',
    fenAfter: '8/2kr4/6R1/p1pPr1B1/4p3/1P3pP1/P2R1P2/6K1 w - - 2 37',
    bestUci: 'e8h8', bestScore: {cp: -569}, playedScore: {cp: -938},
    bestPv: ['e8h8', 'd5d6', 'c7c6', 'g5e7'],
    replyUci: 'g5f4', replyPv: ['g5f4', 'd7f7', 'g6g7', 'f7g7', 'f4e5', 'c7d7', 'e5g7'],
  };
  const win = 'This permits the opponent to win a rook by pinning a piece to the king.';
  assert.equal(explainMove(args), win);
  assert.notEqual(explainMove({...args, replyPv: args.replyPv.slice(0, 4)}), win);
});

test('compare safe queen retreats while naming the available rook challenge', () => {
  const args = {
    label: 'inaccuracy', san: 'Qf3', color: 'white', uci: 'e3f3',
    fenBefore: 'r4rk1/2q1bppp/p3pn2/2p2n2/Np3N2/1P2Q1P1/PBPR1P1P/5RK1 w - - 10 19',
    bestUci: 'e3e2', bestPv: ['e3e2', 'c7c6'],
    bestScore: { cp: -129 }, playedScore: { cp: -213 }, replyUci: 'a8d8',
  };
  const retreat = 'The best option was to move a queen to safety.';
  assert.equal(explainMove(args),
    retreat + ' This allows the opponent to challenge the opposing rook for the open file.');
  assert.equal(explainMove({ ...args, bestPv: ['e3e2', 'a8d8'] }), retreat);
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('p3pn2/2p2n2', 'p3pn1n/2p5'),
  }), /queen to safety/);
});

test('a safe rook retreat can be passive when the same attacker gets a fork', () => {
  const args = {
    label: 'inaccuracy', san: 'Re2', color: 'white', uci: 'b2e2',
    fenBefore: '4r1k1/5ppp/1R2b3/1p2P3/8/1P1n2PP/1R4BK/8 w - - 3 35',
    bestUci: 'b2d2', bestPv: ['b2d2', 'd3c1'],
    bestScore: { cp: 421 }, playedScore: { cp: 270 }, replyUci: 'd3c1',
  };
  assert.equal(explainMove(args),
    'This places the rook in a passive position. This misses a better way to move a rook out of danger.');
  assert.equal(explainMove({ ...args, replyUci: 'b5b4' }), 'The best option was to move a rook to safety.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('1p2P3/8/1P1n2PP', '1pn1P3/8/1P4PP'),
    replyUci: 'b5b4',
  }), /out of danger|to safety/);
});

test('a losing capture does not make a recommended knight retreat unsafe', () => {
  const args = {
    label: 'blunder', san: 'Be2', color: 'white', uci: 'b5e2', tacticalError: true,
    fenBefore: '3r2k1/5p1p/1qP3p1/pB2p3/Pp5Q/8/1P3PPP/3N2K1 w - - 1 27',
    fenAfter: '3r2k1/5p1p/1qP3p1/p3p3/Pp5Q/8/1P2BPPP/3N2K1 b - - 2 27',
    bestUci: 'd1e3', bestScore: { cp: 533 }, playedScore: { cp: 161 },
    replyUci: 'd8d6', replyPv: ['d8d6', 'd1e3', 'b6c6', 'b2b3'],
  };
  assert.equal(explainMove(args), 'The better move was to move a knight out of danger.');
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('1P3PPP', '1P4PP'),
    fenAfter: args.fenAfter.replace('1P2BPPP', '1P2B1PP'),
  }), /knight out of danger/);
});

test('a quiet bishop move can threaten a pawn capture even if the pawn is saved', () => {
  const args = {
    label: 'inaccuracy', san: 'Rhd8', color: 'black', uci: 'h8d8', ply: 44,
    fenBefore: 'r6r/4kppb/1bp1p2p/pp2PP1P/P7/1BP2RN1/1P4PK/R7 b - - 0 22',
    fenAfter: 'r2r4/4kppb/1bp1p2p/pp2PP1P/P7/1BP2RN1/1P4PK/R7 w - - 1 23',
    bestUci: 'b6c7', bestPv: ['b6c7', 'a1e1'], bestScore: { cp: 40 }, playedScore: { cp: -23 },
    replyUci: 'b3c2', replyPv: ['b3c2', 'h7g8'],
  };
  const threat = 'The better move was to threaten a capture with a bishop.';
  assert.equal(explainMove(args),
    threat + ' This allows the opponent to move a bishop to a more active position.');
  assert.equal(explainMove({ ...args, replyUci: 'b3a2', replyPv: ['b3a2'] }), threat);
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('/R7 b', '/4R3 b'),
    fenAfter: args.fenAfter.replace('/R7 w', '/4R3 w'),
    bestPv: ['b6c7'],
  }), /threaten a capture/);
});

test('two destinations can threaten to capture the same loose pawn', () => {
  const args = {
    label: 'mistake', san: 'Nd7', color: 'white', uci: 'e5d7', ply: 67,
    fenBefore: '8/5pk1/6p1/p1pPN1Pp/1pP4P/1P6/n4PK1/8 w - - 0 34',
    fenAfter: '8/3N1pk1/6p1/p1pP2Pp/1pP4P/1P6/n4PK1/8 b - - 1 34',
    bestUci: 'e5d3', bestPv: ['e5d3', 'f7f6'], bestScore: { cp: 282 }, playedScore: { cp: 121 },
    replyUci: 'a5a4', replyPv: ['a5a4', 'd7c5'],
  };
  assert.equal(explainMove(args), 'This misses a better way to threaten to capture a pawn.');
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('6p1/p1pPN1Pp', '2p3p1/p2PN1Pp'),
    fenAfter: args.fenAfter.replace('6p1/p1pP2Pp', '2p3p1/p2P2Pp'),
    replyPv: ['a5a4'],
  }), /threaten to capture a pawn/);
});

test('piece activity accounts for destinations where the piece can move safely', () => {
  assert.equal(explainMove({
    label: 'mistake', san: 'f6+', color: 'white', uci: 'f5f6',
    fenBefore: 'r2r4/4kppb/1bp1p2p/pp2PP1P/P7/1BP2RN1/1P4PK/R7 w - - 1 23',
    fenAfter: 'r2r4/4kppb/1bp1pP1p/pp2P2P/P7/1BP2RN1/1P4PK/R7 b - - 0 23',
    bestUci: 'b3c2', bestPv: ['b3c2', 'h7g8'], bestScore: { cp: 23 },
    playedScore: { cp: -181 }, replyUci: 'g7f6', replyPv: ['g7f6', 'f3f6'],
  }), 'The best option was to move a bishop to a more active position.');

  assert.equal(explainMove({
    label: 'great', san: 'Nf3', color: 'white', uci: 'd2f3', bestUci: 'd2f3',
    fenBefore: '6k1/p2b1pp1/3P3p/2r5/n2QP3/6BP/p1qN1PPK/R7 w - - 1 35',
    fenAfter: '6k1/p2b1pp1/3P3p/2r5/n2QP3/5NBP/p1q2PPK/R7 b - - 2 35',
    bestPv: ['d2f3', 'c2b1', 'g3e5', 'c5c1'],
    replyUci: 'c5a5', replyPv: ['c5a5', 'g3e5'], prevLabel: 'mistake',
  }), 'This allows the knight to control more squares.');
});

test('controlling an immediate promotion takes priority over a mobility gain', () => {
  const args = {
    label: 'great', san: 'Ne6', color: 'black', uci: 'f4e6', bestUci: 'f4e6',
    fenBefore: '8/3P4/1p6/p1k1p1p1/P1P1PnPp/7P/3K4/5B2 b - - 0 49',
    fenAfter: '8/3P4/1p2n3/p1k1p1p1/P1P1P1Pp/7P/3K4/5B2 w - - 1 50',
    bestPv: ['f4e6', 'd2c3'], replyUci: 'd2c3', replyPv: ['d2c3', 'c5c6'],
  };
  assert.equal(explainMove(args), 'This gains control of the opposing pawn’s promotion square.');
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('/3P4/1p6/', '/8/1p1P4/'),
    fenAfter: args.fenAfter.replace('/3P4/1p2n3/', '/8/1p1Pn3/'),
  }), /promotion square/);
});

test('a relative pin makes the capture of a new pawn attacker lose the queen', () => {
  const args = {
    label: 'best', san: 'Bf6', color: 'black', uci: 'h4f6', bestUci: 'h4f6',
    fenBefore: '3r2k1/1pq2ppp/p7/3pPB2/5QPb/PN5P/1P5K/8 b - - 0 29',
    fenAfter: '3r2k1/1pq2ppp/p4b2/3pPB2/5QP1/PN5P/1P5K/8 w - - 1 30',
    replyUci: 'h2g2', replyPv: ['h2g2', 'f6e5', 'f4f2'],
  };
  assert.equal(explainMove(args), 'The pawn comes under even more pressure now.');
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('1pq2ppp', '1p2qppp'),
    fenAfter: args.fenAfter.replace('1pq2ppp', '1p2qppp'),
    replyUci: 'e5f6', replyPv: ['e5f6', 'e7f6'],
  }), /more pressure/);

  const capture = {
    label: 'mistake', tacticalError: true, san: 'exf6', color: 'white', uci: 'e5f6',
    fenBefore: args.fenAfter,
    fenAfter: '3r2k1/1pq2ppp/p4P2/3p1B2/5QP1/PN5P/1P5K/8 b - - 0 30',
    bestUci: 'h2g2', replyUci: 'c7f4', replyPv: ['c7f4', 'h2g2'],
  };
  assert.equal(explainMove(capture), 'The pin is ignored here, leaving a bigger target exposed.');
  assert.doesNotMatch(explainMove({
    ...capture,
    fenBefore: capture.fenBefore.replace('1pq2ppp', '1p2qppp'),
    fenAfter: capture.fenAfter.replace('1pq2ppp', '1p2qppp'),
    replyUci: 'e7f6', replyPv: ['e7f6'],
  }), /pin is ignored/);
});

test('a quiet move can ignore a relative pin on a rook', () => {
  const args = {
    label: 'inaccuracy', san: 'b6', color: 'black', uci: 'b7b6',
    fenBefore: 'r1bk3r/ppqp1p1p/4np2/8/8/P3BB2/4QPPP/1R1R2K1 b - - 3 23',
    fenAfter: 'r1bk3r/p1qp1p1p/1p2np2/8/8/P3BB2/4QPPP/1R1R2K1 w - - 0 24',
    bestUci: 'd7d6', bestPv: ['d7d6', 'b1c1'], bestScore: { cp: -486 }, playedScore: { cp: -763 },
    replyUci: 'f3a8', replyPv: ['f3a8', 'c8b7', 'a8b7', 'c7b7'],
  };
  assert.equal(explainMove(args), 'The pin is ignored here, leaving a bigger target exposed.');
  assert.doesNotMatch(explainMove({ ...args, replyUci: 'b1b6' }), /pin is ignored/);
});

test('moving the only viable defender can leave a pawn free or make the recapture lose material', () => {
  const pawn = {
    label: 'blunder', tacticalError: true, san: 'Be7', color: 'black', uci: 'f8e7',
    fenBefore: 'r3kb1r/pp3pp1/1q2p3/3RQ1Bp/7P/2P5/1P3PP1/2K1R3 b kq - 0 19',
    bestUci: 'b6c6', replyUci: 'e5g7',
  };
  assert.equal(explainMove(pawn), 'This removes protection from the pawn, allowing White a free capture.');
  assert.doesNotMatch(explainMove({
    ...pawn, fenBefore: pawn.fenBefore.replace('r3kb1r/pp3pp1', 'r3kb2/pp3ppr').replace('b kq', 'b q'),
  }), /removes protection/);

  const defendedPawn = {
    label: 'mistake', tacticalError: true, san: 'Rc1', color: 'white', uci: 'a1c1',
    fenBefore: 'r2r1bk1/2qn1pp1/2p2n1p/1p2pN2/PP2P3/5N1P/2QBRPP1/R5K1 w - - 0 20',
    bestUci: 'a4a5', replyUci: 'b5a4',
  };
  assert.equal(explainMove(defendedPawn), 'This removes a key defender and leaves a pawn hanging.');
  assert.doesNotMatch(explainMove({
    ...defendedPawn, fenBefore: defendedPawn.fenBefore.replace('PP2P3/5N1P', 'P3P3/1P3N1P'),
  }), /key defender/);
});

test('the omitted defender can matter after an intervening equal exchange', () => {
  const args = {
    label: 'inaccuracy', san: 'Rbe1', color: 'white', uci: 'b1e1',
    fenBefore: '4rrk1/1p3pb1/p2p1qpp/2pP4/2P3Q1/3BR2P/PP3PP1/1R4K1 w - - 6 24',
    bestUci: 'e3f3', bestPv: ['e3f3', 'f6e7'], replyUci: 'e8e3',
  };
  const loss = 'This removes protection from the pawn, allowing Black a free capture.';
  assert.equal(explainMove({ ...args, replyPv: ['e8e3', 'e1e3'] }), loss);
  assert.equal(explainMove({ ...args, replyPv: ['e8e3', 'e1e3', 'f6b2'] }), loss);
  assert.doesNotMatch(explainMove({ ...args, replyPv: ['e8e3'] }), /removes protection/);
  assert.doesNotMatch(explainMove({ ...args, replyPv: ['e8e3', 'e1e3', 'f6f5'] }), /removes protection/);
});

test('moving a queen can leave the knight it defended free for the taking', () => {
  assert.equal(explainMove({
    label: 'inaccuracy', san: 'Qg7', color: 'black', uci: 'g6g7',
    fenBefore: '4r3/1k6/1p4q1/2pP4/2P5/2Pnp1BP/4Q1PK/5R2 b - - 3 35',
    bestUci: 'd3e5', replyUci: 'e2d3',
  }), 'This removes protection from the knight, allowing White a free capture.');
});

test('a pawn-shield warning can accompany an active alternative', () => {
  const args = {
    label: 'inaccuracy', color: 'black', ply: 34, san: 'f5', uci: 'f7f5',
    fenBefore: 'r4rk1/bppnqp2/p2p3p/3Pp1pn/PP1P4/1QP2NB1/3N1PPP/R3R1K1 b - - 0 17',
    fenAfter: 'r4rk1/bppnq3/p2p3p/3Ppppn/PP1P4/1QP2NB1/3N1PPP/R3R1K1 w - - 0 18',
    bestUci: 'g5g4', bestPv: ['g5g4', 'f3h4'],
    bestScore: { cp: 27 }, playedScore: { cp: -49 },
    replyUci: 'd4e5', replyPv: ['d4e5', 'f5f4'],
  };
  const shield = 'Advancing the pawns in front of the king can compromise the king’s safety.';
  assert.equal(explainMove(args), shield + ' The best option was to attack the knight with a pawn.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('r4rk1', 'r4r1k'),
    fenAfter: args.fenAfter.replace('r4rk1', 'r4r1k'),
  }), /compromise the king/);
  assert.doesNotMatch(explainMove({
    ...args, san: 'g4', uci: 'g5g4', label: 'best', bestUci: 'g5g4', replyUci: 'f3h4',
  }), /compromise the king/);
});

test('one-step king luft can weaken the shield when the attacking queen contests the pawn', () => {
  const args = {
    label: 'blunder', tacticalError: true, color: 'black', ply: 44, san: 'g6', uci: 'g7g6',
    fenBefore: 'r2r2k1/5ppp/1qP5/pB1bpQ2/Pp5b/4N3/1P3PPP/R2R2K1 b - - 3 22',
    fenAfter: 'r2r2k1/5p1p/1qP3p1/pB1bpQ2/Pp5b/4N3/1P3PPP/R2R2K1 w - - 0 23',
    bestUci: 'd5c6', bestPv: ['d5c6', 'e3c4'],
    bestScore: { cp: 33 }, playedScore: { cp: -308 },
    replyUci: 'f5h3', replyPv: ['f5h3', 'h4f2', 'g1f2', 'd5c6', 'b5c6', 'b6c6'],
  };
  assert.equal(explainMove(args),
    'Advancing the pawns in front of the king can compromise the king’s safety. The best option was to add an attacker against a bishop.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('pB1bpQ2', 'pB1bp3').replace('/4N3/', '/4NQ2/'),
    fenAfter: args.fenAfter.replace('pB1bpQ2', 'pB1bp3').replace('/4N3/', '/4NQ2/'),
    replyUci: 'f3h3', replyPv: ['f3h3'],
  }), /compromise the king/);
});

test('castling can walk into an absolute pin that the alternative avoids', () => {
  const args = {
    label: 'mistake', color: 'black', ply: 40, san: 'O-O-O', uci: 'e8c8',
    fenBefore: 'r3k2r/1p2qpp1/p1p1nn2/3pR3/3P4/2NBP1QP/PP4P1/2R3K1 b kq - 4 20',
    fenAfter: '2kr3r/1p2qpp1/p1p1nn2/3pR3/3P4/2NBP1QP/PP4P1/2R3K1 w - - 5 21',
    bestUci: 'f6d7', bestPv: ['f6d7', 'e5f5', 'e7h4'],
    bestScore: { cp: 0 }, playedScore: { cp: -144 },
    replyUci: 'd3f5', replyPv: ['d3f5', 'g7g6', 'f5e6'],
  };
  assert.match(explainMove(args), /^This castles into an attack/);
  assert.doesNotMatch(explainMove({ ...args, replyUci: 'd3e2', replyPv: ['d3e2'] }), /castles into an attack/);
});

test('a safe piece can blockade the advance or promotion of an enemy passed pawn', () => {
  const promotion = {
    label: 'inaccuracy', san: 'Qc8', color: 'black', uci: 'd8c8',
    fenBefore: 'r2q2k1/4n1pp/1bP1p3/p2pBr2/Q1PP4/4P3/3N1P1P/R3K2R b KQ - 0 19',
    bestUci: 'a8c8', bestPv: ['a8c8', 'c4d5'], replyUci: 'c4d5',
  };
  const blockade = 'The better move was to blockade a passed pawn.';
  assert.equal(explainMove(promotion), blockade);
  assert.doesNotMatch(explainMove({
    ...promotion, fenBefore: promotion.fenBefore.replace('/4n1pp/', '/1p2n1pp/'),
  }), /blockade/);

  const advance = {
    label: 'miss', san: 'Bb5', color: 'white', uci: 'f1b5',
    fenBefore: '8/3P4/3kn3/p1p1p1p1/P3P1Pp/2K4P/8/5B2 w - - 0 52',
    bestUci: 'f1c4', bestPv: ['f1c4', 'd6d7'], replyUci: 'd6c7',
  };
  assert.equal(explainMove(advance), blockade);
  assert.doesNotMatch(explainMove({
    ...advance, fenBefore: advance.fenBefore.replace('/8/5B2 w', '/1P6/5B2 w'),
  }), /blockade/);
  assert.doesNotMatch(explainMove({
    ...advance, fenBefore: advance.fenBefore.replace('/p1p1p1p1/', '/ppp1p1p1/'),
  }), /blockade/);
  assert.equal(explainMove({
    ...advance, label: 'best', san: 'Bc4', uci: 'f1c4', replyUci: 'd6d7',
  }), 'This blockades a passed pawn.');
});

test('occupying the promotion square is distinct from a more distant blockade', () => {
  const afterPush = 'r2r1bk1/3n1pp1/2R2n1p/4pN2/1P2P3/5N1P/p2B1PP1/4R1K1';
  const block = {
    label: 'miss', san: 'Bc3', color: 'white', uci: 'd2c3',
    fenBefore: afterPush + ' w - - 0 24',
    bestUci: 'e1a1', bestPv: ['e1a1', 'f6e4'], replyUci: 'g7g6',
  };
  assert.equal(explainMove(block), 'The better move was to occupy the promotion square.');

  const push = {
    label: 'mistake', san: 'a2', color: 'black', uci: 'a3a2',
    fenBefore: 'r2r1bk1/3n1pp1/2R2n1p/4pN2/1P2P3/p4N1P/3B1PP1/4R1K1 b - - 1 23',
    fenAfter: afterPush + ' w - - 0 24',
    bestUci: 'd8b8', bestPv: ['d8b8', 'c6c4'], replyUci: 'e1a1',
  };
  assert.equal(explainMove(push),
    'The better move was to add an attacker against a pawn. This permits the opponent to occupy the promotion square.');
  assert.doesNotMatch(explainMove({ ...push, replyUci: 'd2c3' }), /promotion square/);
  assert.doesNotMatch(explainMove({
    label: 'miss', san: 'h7+', color: 'white', uci: 'h6h7',
    fenBefore: '3r1rk1/1R1n1p2/p3p2P/q2nP2p/8/3QBN2/PP2K3/2R5 w - - 0 27',
    bestUci: 'c1g1', bestPv: ['c1g1', 'g8h8'], replyUci: 'g8h8',
  }), /permits.*promotion square/);
});

test('the recommendation does not explain a blockade if the played move removes the same passer', () => {
  assert.doesNotMatch(explainMove({
    label: 'inaccuracy', san: 'N5xf6', color: 'black', uci: 'd5f6',
    fenBefore: '3r1r1k/1R1n3P/p3pP2/q2n2Bp/8/3Q1N2/PP2K3/2R5 b - - 0 29',
    bestUci: 'f8f7', replyUci: 'c1c7',
  }), /blockade/);
});

test('a pawn cannot recapture safely when it also guards a bishop', () => {
  const args = {
    label: 'mistake', san: 'c5', color: 'white', uci: 'c4c5',
    fenBefore: 'r1q3k1/4n1pp/1bP1p3/p2pBr2/Q1PP4/4P3/3N1P1P/R3K2R w KQ - 1 20',
    fenAfter: 'r1q3k1/4n1pp/1bP1p3/p1PpBr2/Q2P4/4P3/3N1P1P/R3K2R b KQ - 0 20',
    bestUci: 'c4d5', bestPv: ['c4d5', 'e6d5'], replyUci: 'b6c5', replyPv: ['b6c5', 'h1g1'],
  };
  assert.equal(explainMove(args), 'This allows the opponent to win a pawn by overloading a defender.');
  assert.doesNotMatch(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('p2pBr2', 'p2p1r2').replace('/4P3/', '/4P1B1/'),
    fenAfter: args.fenAfter.replace('p1PpBr2', 'p1Pp1r2').replace('/4P3/', '/4P1B1/'),
  }), /overloading/);
});

test('a forcing check can set up an overloaded king', () => {
  const args = {
    label: 'mistake', tacticalError: true, san: 'a4', color: 'white', uci: 'a2a4',
    fenBefore: '5r2/p1r5/Qn1kb2p/3pb1pB/2p5/2P3PP/P2N2PK/4R3 w - - 0 28',
    fenAfter: '5r2/p1r5/Qn1kb2p/3pb1pB/P1p5/2P3PP/3N2PK/4R3 b - - 0 28',
    bestUci: 'a6a3', bestPv: ['a6a3', 'c7c5', 'e1e5', 'e6f5'],
    replyUci: 'e5c3', replyPv: ['e5c3', 'e1e6', 'd6e6'],
  };
  assert.equal(explainMove(args),
    'This gives away a free pawn. This misses an opportunity to exploit an overloaded defender.');

  const played = {
    ...args, label: 'best', san: 'Qa3+', uci: 'a6a3', replyUci: 'c7c5',
    replyPv: ['c7c5', 'e1e5', 'd6e5', 'a3c5'],
  };
  assert.equal(explainMove(played), 'This will win material by overloading a defender.');
  assert.doesNotMatch(explainMove({
    ...played, fenBefore: args.fenBefore.replace('Qn1kb2p', 'Qn1kbp1p'),
    replyPv: ['c7c5', 'e1e5', 'f6e5', 'a3c5'],
  }), /overloading/);
});

test('a pawn-and-piece fork can threaten to drive away a key defender', () => {
  const args = {
    label: 'great', san: 'Qc6', color: 'black', uci: 'd6c6', bestUci: 'd6c6',
    fenBefore: 'r1b1kb1r/ppp2Npp/3q1n2/4p3/2Bn4/8/PPPP1PPP/RNBQK2R b KQkq - 0 7',
    fenAfter: 'r1b1kb1r/ppp2Npp/2q2n2/4p3/2Bn4/8/PPPP1PPP/RNBQK2R w KQkq - 1 8',
    replyUci: 'e1g1', replyPv: ['e1g1', 'c6c4', 'f7h8', 'c4c2'],
  };
  assert.equal(explainMove(args), 'This threatens to win a knight by eventually kicking a key defender.');
  assert.equal(explainMove({
    ...args,
    fenBefore: args.fenBefore.replace('/3q1n2/', '/3q1nP1/'),
    fenAfter: args.fenAfter.replace('/2q2n2/', '/2q2nP1/'),
  }), 'Great fork on the bishop and pawn!');
});

test('a pawn fork can win the piece that captures the forking pawn', () => {
  const fenBefore = 'r3k2r/pppqn1bp/2npb1p1/6N1/3P4/2P1P1P1/PP4BP/RNBQ1RK1 b kq - 2 13';
  const fenAfter = '2kr3r/pppqn1bp/2npb1p1/6N1/3P4/2P1P1P1/PP4BP/RNBQ1RK1 w - - 3 14';
  const pv = ['g5e6', 'd7e6', 'd4d5', 'e7d5', 'g2d5', 'e6e7'];
  const error = {
    label: 'mistake', tacticalError: true, color: 'black', san: 'O-O-O', uci: 'e8c8',
    fenBefore, fenAfter, bestUci: 'e6g4', replyUci: pv[0], replyPv: pv,
  };
  assert.equal(explainMove(error), 'This allows the opponent to win a knight through an eventual fork.');
  const success = {
    label: 'best', color: 'white', san: 'Nxe6', uci: pv[0],
    fenBefore: fenAfter,
    fenAfter: '2kr3r/pppqn1bp/2npN1p1/8/3P4/2P1P1P1/PP4BP/RNBQ1RK1 b - - 0 14',
    replyUci: pv[1], replyPv: pv.slice(1),
  };
  assert.equal(explainMove(success), 'This will win a knight through an eventual fork.');

  // Moving the second fork target preserves the exchange on the pawn's square.
  const removeFork = (fen) => fen.replace('/2np', '/3p').replace('2kr3r', '1nkr3r');
  assert.doesNotMatch(explainMove({
    ...success, fenBefore: removeFork(success.fenBefore), fenAfter: removeFork(success.fenAfter),
  }), /fork/);
  assert.doesNotMatch(explainMove({ ...success, replyPv: success.replyPv.slice(0, 3) }), /fork/);

  const miss = {
    label: 'mistake', tacticalError: true, color: 'white', san: 'Nd2', uci: 'b1d2',
    fenBefore: '2kr3r/ppp1n1bp/2npq1p1/8/3P4/2P1P1P1/PP4BP/RNBQ1RK1 w - - 0 15',
    fenAfter: '2kr3r/ppp1n1bp/2npq1p1/8/3P4/2P1P1P1/PP1N2BP/R1BQ1RK1 b - - 1 15',
    bestUci: 'd4d5', bestPv: ['d4d5', 'e7d5', 'd1d5', 'e6d5', 'g2d5'],
    replyUci: 'e6e3', replyPv: ['e6e3', 'g1h1', 'e3e6', 'd2b3'],
  };
  assert.equal(explainMove(miss), 'This loses a pawn. This misses an opportunity to win a knight through a fork.');
});

test('a queen escape is passive when the better escape threatens the attacker', () => {
  const args = {
    label: 'inaccuracy', san: 'Qc7', color: 'black', uci: 'b6c7',
    fenBefore: 'r3k1nr/pp1n1pp1/1q2p2p/2bpP1P1/N4B1P/3Q1N2/PPP1K3/R6R b kq - 3 15',
    bestUci: 'b6c6', bestPv: ['b6c6', 'a4c5', 'd7c5'],
    bestScore: { cp: 231 }, playedScore: { cp: 163 }, replyUci: 'a1f1',
  };
  const passive = 'This move escapes the attack, but the piece lands on a passive square. This misses a better way to move a queen out of danger.';
  assert.equal(explainMove(args), passive);
  assert.equal(explainMove({ ...args, bestUci: 'b6b4', bestPv: ['b6b4', 'a4c5', 'd7c5'] }), passive);
  // The same queen move no longer escapes a threat when the knight is on b3.
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('N4B1P/3Q1N2', '5B1P/1N1Q1N2'),
  }), /passive/);
  // A newly blocked diagonal removes the counterattack without removing the threat to the queen.
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('2bpP1P1', '1pbpP1P1'),
  }), /passive/);
});

test('a bishop can gain safe mobility on its back rank', () => {
  const args = {
    label: 'inaccuracy', san: 'Ba6', color: 'black', uci: 'b7a6',
    fenBefore: 'q4rk1/1b3pp1/1p1N1b1p/3P4/1PP5/5BQ1/r5PP/1R3RK1 b - - 0 27',
    bestUci: 'b7c8', bestPv: ['b7c8', 'f3e4'], replyUci: 'g1h1',
    bestScore: { cp: -221 }, playedScore: { cp: -300 },
  };
  assert.equal(explainMove(args), 'The better move was to move a bishop to a more active position.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('1b3pp1', '1b1p1pp1'),
  }), /more active/);
});

test('a pawn kick forces a passive bishop retreat when trading pawns does not relieve pressure', () => {
  const args = {
    label: 'inaccuracy', san: 'b5', color: 'black', uci: 'b7b5',
    fenBefore: 'r1bq1rk1/1ppp1ppp/p1n2n2/2b1p3/4P3/1BPP1N2/PP3PPP/RNBQ1RK1 b - - 1 7',
    fenAfter: 'r1bq1rk1/2pp1ppp/p1n2n2/1pb1p3/4P3/1BPP1N2/PP3PPP/RNBQ1RK1 w - - 0 8',
    bestUci: 'd7d6', bestPv: ['d7d6', 'f1e1'], replyUci: 'd3d4', replyPv: ['d3d4', 'c5a7'],
  };
  assert.equal(explainMove(args), 'This permits the opponent to force moving the bishop to a passive square.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('1BPP1N2', '1B1P1N2'),
    fenAfter: args.fenAfter.replace('1BPP1N2', '1B1P1N2'),
  }), /passive/);
  assert.doesNotMatch(explainMove({ ...args, bestPv: ['d7d6', 'd3d4'] }), /passive/);
  const activeChoice = {
    label: 'inaccuracy', san: 'Re8', color: 'black', uci: 'a8e8',
    fenBefore: 'r7/1p1k4/pb1Pn2R/8/PPP3p1/6P1/3N1PP1/6K1 b - - 0 36',
    fenAfter: '4r3/1p1k4/pb1Pn2R/8/PPP3p1/6P1/3N1PP1/6K1 w - - 1 37',
    bestUci: 'b6d4', bestPv: ['b6d4', 'h6h7'], replyUci: 'c4c5', replyPv: ['c4c5', 'b6d8'],
  };
  assert.equal(explainMove(activeChoice), 'Activating the bishop was better.');
});

test('a sound knight exchange can drive a bishop back and miss a chance to isolate doubled pawns', () => {
  const args = {
    label: 'miss', san: 'Nf5', color: 'black', uci: 'e7f5',
    fenBefore: '2kr3r/ppp1np1p/2b1p1p1/8/8/2PB1N2/P1P2PPP/1R1R2K1 b - - 6 16',
    fenAfter: '2kr3r/ppp2p1p/2b1p1p1/5n2/8/2PB1N2/P1P2PPP/1R1R2K1 w - - 7 17',
    bestUci: 'c6f3', bestPv: ['c6f3', 'g2f3', 'd8d5'],
    replyUci: 'f3e5', replyPv: ['f3e5', 'c6e8'],
    bestScore: { cp: 454 }, playedScore: { cp: 190 },
  };
  const retreat = 'This permits the opponent to force moving the bishop to a passive square.';
  const structure = 'The better move was to force isolated doubled pawns.';
  assert.equal(explainMove(args), retreat + ' ' + structure);
  assert.equal(explainMove({ ...args, replyPv: args.replyPv.slice(0, 1) }), structure);
  // The same recapture doubles the f-pawns, but an e-pawn leaves them connected.
  assert.equal(explainMove({
    ...args, fenBefore: args.fenBefore.replace('P1P2PPP', 'P1P1PPPP'),
    fenAfter: args.fenAfter.replace('P1P2PPP', 'P1P1PPPP'),
  }), retreat);
  const defendingRook = (fen) => fen.replace('2kr3r', '2kr1r2');
  assert.equal(explainMove({
    ...args, fenBefore: defendingRook(args.fenBefore), fenAfter: defendingRook(args.fenAfter),
  }), structure);
  const attack = {
    label: 'best', san: 'Ne5', color: 'white', uci: 'f3e5',
    fenBefore: args.fenAfter,
    fenAfter: '2kr3r/ppp2p1p/2b1p1p1/4Nn2/8/2PB4/P1P2PPP/1R1R2K1 b - - 8 17',
    replyUci: 'c6e8', replyPv: ['c6e8'],
  };
  assert.equal(explainMove(attack), 'This forces the opponent to move a bishop to a passive square.');
  assert.doesNotMatch(explainMove({
    ...attack, fenBefore: defendingRook(attack.fenBefore), fenAfter: defendingRook(attack.fenAfter),
  }), /passive/);
  const trade = {
    label: 'best', san: 'Bxf3', color: 'black', uci: 'c6f3', fenBefore: args.fenBefore,
    replyUci: 'g2f3', replyPv: ['g2f3'],
  };
  assert.equal(explainMove(trade), 'This forces the opponent to have isolated doubled pawns.');
  assert.equal(explainMove({
    ...trade, fenBefore: trade.fenBefore.replace('2PB1N2', '2PBPN2'),
  }), 'This forces the opponent to double castle pawns.');
  assert.equal(explainMove({
    ...trade, fenBefore: trade.fenBefore.replace('P1P2PPP', 'P1P1PPPP'),
  }), 'This forces the opponent to double pawns.');
  assert.doesNotMatch(explainMove({ ...args, replyPv: ['f3e5', 'c6d5'] }), /passive/);
});

test('a verified next-turn pawn capture can explain the only good move and threaten a fork', () => {
  const fenBefore = 'r1bnk1nr/ppp2pbp/4p1p1/4P3/8/2N2N2/PPP2PPP/R1B1KB1R w KQkq - 0 8';
  const bestPv = ['c3b5', 'a8b8', 'b5c7', 'e8f8'];
  const args = {
    label: 'miss', san: 'Bd3', color: 'white', uci: 'f1d3', ply: 15, fenBefore,
    fenAfter: 'r1bnk1nr/ppp2pbp/4p1p1/4P3/8/2NB1N2/PPP2PPP/R1B1K2R b KQkq - 1 8',
    bestUci: bestPv[0], bestPv, bestScore: { cp: 388 }, playedScore: { cp: 49 }, secondScore: { cp: 98 },
    replyUci: 'a7a6', replyPv: ['a7a6', 'c1f4'],
  };
  assert.equal(explainMove(args), 'The better move was to threaten to capture a pawn.');
  assert.match(explainMove({ ...args, bestPv: bestPv.slice(0, 2) }), /only one good move/);

  const played = {
    label: 'great', san: 'Nb5', color: 'white', uci: 'c3b5', fenBefore,
    fenAfter: 'r1bnk1nr/ppp2pbp/4p1p1/1N2P3/8/5N2/PPP2PPP/R1B1KB1R b KQkq - 1 8',
    replyUci: 'e8f8', replyPv: ['e8f8', 'b5c7', 'a8b8'],
  };
  assert.equal(explainMove(played), 'This threatens to win a rook through a fork.');
  assert.equal(explainMove({ ...played, label: 'best' }), 'This threatens to win a rook through a fork.');
  const guardedPawn = (fen) => fen.replace('r1bnk1nr/ppp2pbp/4p1p1', 'r1b1k1nr/ppp2pbp/n3p1p1');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: guardedPawn(fenBefore), fenAfter: guardedPawn(args.fenAfter), bestPv: [bestPv[0], ...played.replyPv],
  }), /threaten to capture a pawn/);
  assert.doesNotMatch(explainMove({
    ...played, fenBefore: guardedPawn(fenBefore), fenAfter: guardedPawn(played.fenAfter),
  }), /win a rook through a fork/);
  const rookAlreadySafe = (fen) => fen.replace('r1bnk1nr', '1rbnk1nr').replace('KQkq', 'KQk');
  assert.doesNotMatch(explainMove({
    ...played, fenBefore: rookAlreadySafe(fenBefore), fenAfter: rookAlreadySafe(played.fenAfter),
    replyPv: played.replyPv.slice(0, 2),
  }), /win a rook through a fork/);
});

test('a verified skewer reclassification explains the material consequence', () => {
  const args = {
    label: 'mistake', tacticalError: true, color: 'black', san: 'Rf6', uci: 'f8f6',
    fenBefore: 'r4r1k/pp4pp/n1p5/4q3/4p3/2P1B2B/PP2QPPP/R4RK1 b - - 2 17',
    fenAfter: 'r6k/pp4pp/n1p2r2/4q3/4p3/2P1B2B/PP2QPPP/R4RK1 w - - 3 18',
    bestUci: 'a8d8', bestPv: ['a8d8', 'a1d1'],
    replyUci: 'e3d4', replyPv: ['e3d4', 'e5e7', 'd4f6', 'g7f6'],
  };
  assert.equal(explainMove(args), 'This allows a skewer on the queen and rook.');
  assert.equal(explainMove({ ...args, exposesSkewer: true }), 'This allows the opponent to win material through a skewer.');
});

test('opening notes explain central development and gambits before the last book move', async () => {
  const { Chess } = await import('../extension/vendor/chess.js');
  function openingNote(sans) {
    const chess = new Chess();
    let previous;
    let move;
    for (const san of sans) {
      previous = move;
      move = chess.move(san, { strict: true });
    }
    return explainMove({
      label: 'book', keyMoment: false, ply: sans.length, san: move.san, uci: move.lan,
      fenBefore: move.before, fenAfter: move.after,
      prevUci: previous?.lan, prevCaptured: Boolean(previous?.captured),
    });
  }
  assert.equal(openingNote(['d4']), 'Controls the center and opens a diagonal for the bishop.');
  assert.equal(openingNote(['e4']), 'Controls the center and opens a diagonal for the bishop.');
  assert.equal(openingNote(['e3']), 'Prepares the bishop for development with a modest claim to the center.');
  assert.equal(openingNote(['f4']), 'Fights for the center.');
  assert.equal(openingNote(['d4', 'd5', 'e4']), 'Offers a pawn to challenge the center.');
  assert.equal(openingNote(['d4', 'e5', 'dxe5']),
    "Accepts the gambit and takes control of squares in the opponent's half.");
  assert.equal(openingNote(['e4', 'd5', 'exd5']), 'Captures in the center.');
  assert.doesNotMatch(openingNote(['d4', 'd5', 'c4', 'e6']), /accepts|declines the gambit/i);
});

test('taking a free rook can also create a verified checkmate threat', () => {
  const args = {
    label: 'best', color: 'black', san: 'Qxc1', uci: 'g5c1',
    fenBefore: '7r/pp4k1/1np1p1p1/4p1q1/4P3/2N3P1/PPP1QPK1/2R5 b - - 1 29',
    fenAfter: '7r/pp4k1/1np1p1p1/4p3/4P3/2N3P1/PPP1QPK1/2q5 w - - 0 30',
    replyUci: 'e2d1',
  };
  assert.equal(explainMove(args), 'This captures a free rook. This threatens checkmate.');
  const withoutRook = (fen) => fen.replace(/^7r/, '8');
  assert.equal(explainMove({
    ...args, fenBefore: withoutRook(args.fenBefore), fenAfter: withoutRook(args.fenAfter),
  }), 'This captures a free rook.');
});

test('a pawn gain can survive a trade on a different square after a short variation', () => {
  const fenBefore = '7r/pp3pk1/1np1bqp1/4p3/2p1P1p1/2NP2P1/PPP1BPK1/R2Q4 w - - 0 25';
  const bestLine = ['e2g4', 'c4d3'];
  const missed = {
    label: 'miss', color: 'white', san: 'dxc4', uci: 'd3c4', fenBefore,
    fenAfter: '7r/pp3pk1/1np1bqp1/4p3/2P1P1p1/2N3P1/PPP1BPK1/R2Q4 b - - 0 25',
    bestUci: bestLine[0], bestPv: bestLine, replyUci: 'b6c4', replyPv: ['b6c4', 'e2g4'],
  };
  const missedWin = 'This misses an opportunity to capture a pawn and win material after the follow-up trades.';
  assert.equal(explainMove(missed), missedWin);
  assert.equal(explainMove({ ...missed, bestPv: [...bestLine, 'c2d3'] }), missedWin);
  // A queen recapture on the second square would leave the bishop hanging.
  assert.doesNotMatch(explainMove({ ...missed, bestPv: [...bestLine, 'd1d3'] }), /win material after the follow-up trades/);

  const capture = { label: 'best', color: 'white', san: 'Bxg4', uci: bestLine[0], fenBefore,
    replyUci: bestLine[1], replyPv: bestLine.slice(1) };
  assert.equal(explainMove(capture), 'Capturing that pawn wins material after the follow-up trades.');
  const blockRecaptures = (fen) => fen.replace('PPP1BPK1', 'PP1PBPK1');
  assert.equal(explainMove({ ...capture, fenBefore: blockRecaptures(fenBefore) }), 'This is an equal trade.');
  assert.doesNotMatch(explainMove({
    ...missed, fenBefore: blockRecaptures(fenBefore), fenAfter: blockRecaptures(missed.fenAfter),
  }), /win material after the follow-up trades/);
});

test('a quiet rook move prevents mate when the rook can now take on the mating square', () => {
  const args = {
    label: 'great', color: 'black', san: 'Rh8', uci: 'f8h8',
    fenBefore: 'r4r2/pp1n1pk1/2p1bqp1/2p1p1p1/4P3/2NP1BP1/PPP2PKQ/R6R b - - 7 19',
    fenAfter: 'r6r/pp1n1pk1/2p1bqp1/2p1p1p1/4P3/2NP1BP1/PPP2PKQ/R6R w - - 8 20',
    bestUci: 'f8h8', replyUci: 'h2g1', replyPv: ['h2g1', 'g5g4'],
  };
  assert.equal(explainMove(args), 'This prevents checkmate.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('R6R b', 'R7 b'), fenAfter: args.fenAfter.replace('R6R w', 'R7 w'),
  }), /prevents checkmate/);
  assert.doesNotMatch(explainMove({
    ...args, san: 'Re8', uci: 'f8e8', fenAfter: args.fenAfter.replace('r6r/', 'r3r3/'),
    replyUci: 'h2h7', replyPv: ['h2h7'],
  }), /prevents checkmate/);
});

test('an exchange of two active pieces for a rook requires both minor pieces to be lost', () => {
  const args = {
    label: 'mistake', color: 'black', san: 'Bxf2+', uci: 'a7f2',
    fenBefore: 'r2q1rk1/bbpp1ppp/p1n5/1p2p3/4P1n1/2PP1N2/PPBNRPPP/R1BQ2K1 b - - 7 11',
    fenAfter: 'r2q1rk1/1bpp1ppp/p1n5/1p2p3/4P1n1/2PP1N2/PPBNRbPP/R1BQ2K1 w - - 0 12',
    bestUci: 'd7d6', bestPv: ['d7d6', 'd2f1'],
    replyUci: 'e2f2', replyPv: ['e2f2', 'g4f2', 'g1f2'],
  };
  assert.equal(explainMove(args), 'This exchange gives up two active pieces for a single rook.');
  assert.equal(explainMove({ ...args, tacticalError: true }), explainMove(args));
  const addDefense = (fen) => fen.replace('bpp1ppp/', '1pp1ppp/').replace('1p2p3/', '1pb1p3/');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: addDefense(args.fenBefore), fenAfter: addDefense(args.fenAfter),
  }), /two active pieces/);
  assert.doesNotMatch(explainMove({ ...args, replyPv: args.replyPv.slice(0, 2) }), /two active pieces/);
});

test('an eventual discovered double attack needs a newly uncovered threat and a verified payoff', () => {
  const args = {
    label: 'blunder', color: 'black', san: 'Ke8', uci: 'f7e8',
    fenBefore: 'r1bq2nr/pppp1kpp/8/n1b1N3/4P3/2P5/PP1P1PPP/RNBQK2R b KQ - 0 6',
    fenAfter: 'r1bqk1nr/pppp2pp/8/n1b1N3/4P3/2P5/PP1P1PPP/RNBQK2R w KQ - 1 7',
    bestUci: 'f7f8', bestPv: ['f7f8', 'd2d4'],
    replyUci: 'd1h5', replyPv: ['d1h5', 'g7g6', 'e5g6', 'g8f6', 'h5e5', 'c5e7', 'g6h8'],
  };
  assert.equal(explainMove(args), 'This allows the opponent to win material through an eventual discovered attack.');
  const alreadyOpen = (fen) => fen.replace('n1b1N3/4P3', 'n1b5/4PN2');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: alreadyOpen(args.fenBefore), fenAfter: alreadyOpen(args.fenAfter),
    replyPv: args.replyPv.map(uci => uci === 'e5g6' ? 'f4g6' : uci),
  }), /eventual discovered attack/);
  assert.doesNotMatch(explainMove({ ...args, replyPv: args.replyPv.slice(0, -1) }), /eventual discovered attack/);
});

test('an equal exchange can delay a retreat with a verified counterthreat', () => {
  const args = {
    label: 'great', color: 'black', san: 'Nxd4', uci: 'f5d4',
    fenBefore: 'r3kb1r/pp3pp1/1q2p3/3pnnBp/3N3P/1NP5/PP2QPP1/2KR3R b kq - 1 15',
    replyUci: 'b3d4', replyPv: ['b3d4', 'e5g4'],
  };
  assert.equal(explainMove(args), 'This delays answering the threat by creating an immediate threat first.');
  assert.equal(explainMove({
    ...args, fenBefore: args.fenBefore.replace('PP2QPP1/2KR3R', 'PP3PP1/2KRQ2R'),
  }), 'This is an equal trade.');
});

test('a knight check can uncover a free pawn without attributing later material to that pawn', () => {
  const args = {
    label: 'great', color: 'black', san: 'Nxb3+', uci: 'd4b3',
    fenBefore: 'r3kb1r/pp3pp1/1q2p3/3pQ1Bp/3n3P/1NP5/PP3PP1/2KR3R b kq - 0 16',
    replyUci: 'a2b3', replyPv: ['a2b3', 'f7f6', 'e5e2', 'f6g5', 'd1d5', 'f8e7'],
  };
  assert.equal(explainMove(args), 'This uncovers an attack on a pawn. The continuation wins material.');
  assert.equal(explainMove({ ...args, label: 'best' }), explainMove(args));
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('1q2p3', 'q3p3'),
  }), /uncovers an attack/);
  assert.doesNotMatch(explainMove({ ...args, replyPv: args.replyPv.slice(0, 2) }), /wins material/);
});

test('a recommended move can defend an already threatened pawn outside the played reply', () => {
  const args = {
    label: 'inaccuracy', color: 'black', san: 'Nxb6', uci: 'd7b6',
    fenBefore: '1r2k2r/1pqnp1bp/pNnpp1p1/8/2B1P3/2P1B3/P4PPP/1R1Q1RK1 b k - 3 16',
    fenAfter: '1r2k2r/1pq1p1bp/pnnpp1p1/8/2B1P3/2P1B3/P4PPP/1R1Q1RK1 w k - 0 17',
    bestUci: 'c6d8', bestPv: ['c6d8', 'b6d7'], replyUci: 'e3b6', replyPv: ['e3b6', 'c7c8'],
    bestScore: { cp: -88 }, playedScore: { cp: -179 },
  };
  assert.equal(explainMove(args), 'The better move was to defend a pawn that was under attack.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('1pqnp1bp', '1pqnppbp'),
    fenAfter: args.fenAfter.replace('1pq1p1bp', '1pq1ppbp'),
  }), /defend a pawn that was under attack/);
});

test('a free pawn capture can also defend against mate on the next move', () => {
  const args = {
    label: 'great', color: 'black', san: 'Qxf4', uci: 'd2f4',
    fenBefore: '2r4k/4Q2p/p2p2p1/3BP3/3b1P2/2p5/P2q2PP/1R5K b - - 0 32',
    fenAfter: '2r4k/4Q2p/p2p2p1/3BP3/3b1q2/2p5/P5PP/1R5K w - - 0 33',
    replyUci: 'e7b7',
  };
  assert.equal(explainMove(args), 'This captures a free pawn. This prevents checkmate.');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: args.fenBefore.replace('4Q2p', 'Q6p'),
    fenAfter: args.fenAfter.replace('4Q2p', 'Q6p'),
  }), /prevents checkmate/);
});

test('a missed checking fork names the piece won on the next turn', () => {
  const args = {
    label: 'miss', color: 'white', san: 'Qe2', uci: 'f3e2',
    fenBefore: 'r3kbnr/p4ppp/n1p1p3/qp6/3P4/1BN2Q1P/PPP2PP1/R1B1K2R w KQkq - 2 10',
    fenAfter: 'r3kbnr/p4ppp/n1p1p3/qp6/3P4/1BN4P/PPP1QPP1/R1B1K2R b KQkq - 3 10',
    bestUci: 'f3c6', bestPv: ['f3c6', 'e8e7', 'c6a8'], replyUci: 'g8f6', replyPv: ['g8f6', 'c1d2'],
  };
  assert.equal(explainMove(args), 'This misses an opportunity to win a rook through a fork.');
  assert.doesNotMatch(explainMove({ ...args, bestPv: args.bestPv.slice(0, 2) }), /win a rook/);
  const moveRook = (fen) => fen.replace('r3kbnr', '1r2kbnr').replace('KQkq', 'KQk');
  assert.doesNotMatch(explainMove({
    ...args, fenBefore: moveRook(args.fenBefore), fenAfter: moveRook(args.fenAfter),
  }), /win a rook/);
});

test('delayed capture-setup discovered attack and blockable skewer (R16rkCEB 9. h3?)', () => {
  const fenBefore = '2kr2nr/1pp1qppp/p1nb4/8/4P1b1/2N2N2/PPP1BPPP/R1BQ1RK1 w - - 2 9';
  const fenAfter = '2kr2nr/1pp1qppp/p1nb4/8/4P1b1/2N2N1P/PPP1BPP1/R1BQ1RK1 b - - 0 9';
  assert.equal(detectPinOrSkewer(fenBefore, 'c1g5'), null, 'f6 safely blocks Bg5-Qe7-Rd8');
  assert.equal(explainMove({
    ply: 17, label: 'mistake', san: 'h3', uci: 'h2h3', color: 'white',
    keyMoment: true, tacticalError: true,
    fenBefore, fenAfter, bestUci: 'c1g5', bestScore: { cp: 0 }, bestPv: ['c1g5', 'f7f6', 'g5e3'],
    playedScore: { cp: -130 }, replyUci: 'g4f3', replyScore: { cp: 130 },
    replyPv: ['g4f3', 'e2f3', 'd6h2', 'g1h2', 'd8d1', 'f1d1'],
  }), 'This allows the opponent to win material through an eventual discovered attack.');
});

test('opponent pawn promotion never claims mover loses a ghost queen', () => {
  const msg = explainMove({
    ply: 102, label: 'blunder', san: 'Kd4', uci: 'e3d4', color: 'black',
    keyMoment: true, tacticalError: true,
    fenBefore: '8/P7/8/3b1R1p/2p3p1/4kpP1/1PP1r3/3K4 b - - 2 51',
    fenAfter: '8/P7/8/3b1R1p/2pk2p1/5pP1/1PP1r3/3K4 w - - 3 52',
    bestUci: 'e2e8', bestScore: { cp: -200 }, bestPv: ['e2e8', 'f5h5', 'e8a8'],
    playedScore: { cp: -900 }, replyUci: 'f5d5', replyScore: { cp: 900 },
    replyPv: ['f5d5', 'd4d5', 'a7a8q', 'd5c5', 'a8a5', 'c5d6'],
  });
  assert.doesNotMatch(msg, /loses a queen/i);
});

test('hardened puzzler rejects equal-trade and blocked-ray false discoveries (20. f4??)', () => {
  const fBefore = 'r3r1k1/ppq2pp1/2p5/4b2p/P3p3/2P1B2P/1P1Q1PP1/R3R1K1 w - - 0 20';
  const fAfter = 'r3r1k1/ppq2pp1/2p5/4b2p/P3pP2/2P1B2P/1P1Q2P1/R3R1K1 b - f3 0 20';
  const msg = explainMove({
    ply: 39, label: 'blunder', san: 'f4', uci: 'f2f4', color: 'white',
    keyMoment: true, tacticalError: true,
    fenBefore: fBefore, fenAfter: fAfter, bestUci: 'd2e2', bestScore: { cp: -50 }, bestPv: ['d2e2'],
    playedScore: { cp: -520 }, replyUci: 'e4f3', replyScore: { cp: 520 },
    replyPv: ['e4f3', 'g2f3', 'a8d8', 'd2c2', 'e5g3', 'e3f2', 'e8e1', 'a1e1'],
  });
  assert.doesNotMatch(msg, /discovered attack|win a rook/i);
});
