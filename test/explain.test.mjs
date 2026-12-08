import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFork, detectPinOrSkewer, detectDiscoveredAttack, detectFreeCapture,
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

test('a discovered attack remains when the valuable target cannot capture the blocker safely', () => {
  const after = 'rnb1k2r/pp1p1ppp/2pbpn2/q7/2PP4/P1N2N2/1P1BPPPP/R2QKB1R w KQkq - 3 7';
  assert.deepEqual(detectDiscoveredAttack(after, 'c3b5'), { kind: 'attack', target: 'queen' });
  assert.equal(detectDiscoveredAttack(after.replace('/2PP4/', '/3P4/'), 'c3b5'), null);
});

test('a discovered check is not part of a fork by the moved piece', () => {
  const fen = '4k3/8/8/3r4/4N3/8/8/4R1K1 w - - 0 1';
  assert.equal(detectFork(fen, 'e4c3'), null);
  assert.deepEqual(detectDiscoveredAttack(fen, 'e4c3'), { kind: 'check' });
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
  assert.match(review.explanation, /lines up the queen.*build pressure/);
  assert.equal(arrowForPly(review), null);
});

test('a skewer with a safe interposition is rejected', () => {
  const fen = '2kr2nr/1pp1qppp/p1nb4/8/4P1b1/2N2N2/PPP1BPPP/R1BQ1RK1 w - - 2 9';
  assert.equal(detectPinOrSkewer(fen, 'c1g5'), null, 'f6 safely blocks Bg5-Qe7-Rd8');
});
