import { test } from 'node:test';
import assert from 'node:assert/strict';
import { materialBalance, settledBalance } from '../extension/core/analyze.js';
import { classifyPlies } from '../extension/core/classify.js';

test('material balance from each side', () => {
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  assert.equal(materialBalance(fen, 'w'), -2);
  assert.equal(materialBalance(fen, 'b'), 2);
});

test('a knight fork is counted once the rook falls', () => {
  // Nc7+ forks king and rook: Kd7, Nxa8. Black ends 5 pawns worse off than it started.
  const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  assert.equal(settledBalance(fen, ['b5c7', 'e8d7', 'c7a8'], 'b') - materialBalance(fen, 'b'), -5);
});

test('an exchange in progress is counted whole', () => {
  // exd5 has just won a knight and black has no recapture: White is 3 up once the line goes quiet.
  const fen = '4k3/8/8/3n4/4P3/8/8/3QK3 w - - 0 1';
  const fenAfter = '4k3/8/8/3P4/8/8/8/3QK3 b - - 0 1'; // after exd5
  assert.equal(settledBalance(fenAfter, ['e8d7', 'd1g4'], 'w') - materialBalance(fen, 'w'), 3);
});

const base = { to: 'e4', captured: false, legalMoves: 20, book: false, uci: 'b2b3',
  best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: -10 } } };

test('a big drop that loses material is a Blunder', () => {
  const [r] = classifyPlies([{ ...base, played: { cp: -300 }, playedMaterial: -3, bestMaterial: 0 }]);
  assert.equal(r.label, 'blunder');
});

test('a big drop that allows mate is a Blunder', () => {
  const [r] = classifyPlies([{ ...base, played: { mate: -2 }, playedMaterial: 0, bestMaterial: 0 }]);
  assert.equal(r.label, 'blunder');
});

test('a big drop with no material lost is only a Mistake', () => {
  const [r] = classifyPlies([{ ...base, played: { cp: -300 }, playedMaterial: 0, bestMaterial: 0 }]);
  assert.equal(r.label, 'mistake');
});

test('Miss needs an opponent error and a missed winning position', () => {
  const err = { ...base, played: { cp: -300 }, playedMaterial: -3 }; // opponent's blunder
  const missed = { ...base, best: { uci: 'a2a3', score: { cp: 400 } }, played: { cp: 0 }, playedMaterial: 0 };
  assert.deepEqual(classifyPlies([err, missed]).map((r) => r.label), ['blunder', 'miss']);
  // same move without the opponent's error before it: just a Mistake
  assert.equal(classifyPlies([missed])[0].label, 'mistake');
});

import { sacrificedMaterial } from '../extension/core/analyze.js';

test('sacrifice: leaving the queen to a bishop after Nxe5 (Legal\'s trap)', () => {
  // after 5.Nxe5: the queen on d1 hangs to Bg4, and the knight captured a pawn
  const fen = 'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R b KQkq - 0 5';
  assert.equal(sacrificedMaterial(fen, 'w', 1), 5); // Bxd1 Kxd1: queen for bishop (9 - 3), minus the pawn Nxe5 took
});

test('sacrifice: an even trade is not a sacrifice', () => {
  // white knight takes a knight on c6, recaptured by the b-pawn
  const fen = 'r1bqkbnr/pppp1ppp/2N5/4p3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 3';
  assert.equal(sacrificedMaterial(fen, 'w', 3), 0);
});

const brill = { to: 'e5', captured: true, legalMoves: 30, book: false, uci: 'f3e5',
  best: { uci: 'f3e5', score: { cp: 250 } }, second: { uci: 'h2h3', score: { cp: 30 } }, played: { cp: 250 } };

test('Brilliant: a sound sacrifice that is the best move', () => {
  assert.equal(classifyPlies([{ ...brill, sacrifice: 8 }])[0].label, 'brilliant');
});

test('not Brilliant: no sacrifice, already completely winning, or bad position after', () => {
  assert.notEqual(classifyPlies([{ ...brill, sacrifice: 0 }])[0].label, 'brilliant');
  assert.notEqual(classifyPlies([{ ...brill, sacrifice: 8, second: { uci: 'h2h3', score: { cp: 900 } } }])[0].label, 'brilliant');
  assert.notEqual(classifyPlies([{ ...brill, sacrifice: 8, best: { uci: 'f3e5', score: { cp: -200 } }, second: { uci: 'h2h3', score: { cp: -250 } } }])[0].label, 'brilliant');
});

test('Brilliant requires a practical edge over another clearly winning move', () => {
  const winning = { ...brill, best: { uci: brill.uci, score: { cp: 608 } }, played: { cp: 613 }, sacrifice: 4 };
  assert.notEqual(classifyPlies([{ ...winning, second: { uci: 'h2h3', score: { cp: 551 } } }])[0].label, 'brilliant');
  assert.equal(classifyPlies([{ ...winning, second: { uci: 'h2h3', score: { cp: 480 } } }])[0].label, 'brilliant');
  const saturated = { ...winning, best: { uci: brill.uci, score: { cp: 1100 } }, played: { cp: 1100 } };
  assert.equal(classifyPlies([{ ...saturated, second: { uci: 'h2h3', score: { cp: 810 } } }])[0].label, 'brilliant');
});

test('sacrifice: only what the move newly offers counts', async () => {
  const { newSacrifice } = await import('../extension/core/analyze.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const play = (fen, san) => { const c = new Chess(fen); const m = c.move(san); return newSacrifice(fen, c.fen(), m, 0); };
  const hanging = '4k3/8/3p4/4N3/8/8/8/4K3 w - - 0 1'; // the knight on e5 is already attacked by the d6 pawn
  assert.equal(play(hanging, 'Kd1'), 0);  // leaving it there offers nothing new
  assert.equal(play(hanging, 'Nc4'), 0);  // moving it to safety offers nothing
  assert.equal(play(hanging, 'Nc6'), 0);
  assert.equal(play('4k3/8/3p4/8/2N5/8/8/4K3 w - - 0 1', 'Ne5'), 3);  // a safe knight moved where the pawn takes it
  assert.equal(play('4r1k1/8/8/8/8/3N4/8/4K3 w - - 0 1', 'Ne5'), 3); // blocking check really offers the knight
  assert.equal(play('r2r2k1/3n1pp1/2R2n1p/4pN2/1B2P3/5N1P/p4PP1/4R1K1 b - - 0 25', 'a1=Q'), 0);
});

test('25.Nh2 blocks check without sacrificing the bishop already hanging on f6', async () => {
  const { buildReview, preparePlies } = await import('../extension/core/analyze.js');
  const sans = ('e4 c6 d4 d5 e5 Bf5 Nf3 e6 a3 Ne7 Nc3 Nd7 Bd3 c5 dxc5 Nxc5 Bxf5 Nxf5 O-O Be7 '
    + 'b4 Nd7 Bb2 O-O Rc1 a6 Ne2 Bg5 Nxg5 Qxg5 Nd4 Nh4 g3 Nxe5 f4 Qg6 fxe5 f5 exf6 Rxf6 Nf3 Nf5 '
    + 'Bxf6 Nxg3 hxg3 Qxg3+ Kh1 Qh3+ Nh2').split(' ');
  const ply = preparePlies(sans, {}).at(-1);
  assert.equal(ply.legalMoves, 2);
  assert.equal(ply.sacrifice, 0);
  const evals = new Map([
    [ply.fenBefore, [{ uci: 'f3h2', score: { cp: 706 } }, { uci: 'h1g1', score: { cp: 552 } }]],
    [ply.fenAfter, [{ uci: 'g7f6', score: { cp: -692 }, pv: ['g7f6', 'd1d4', 'h3h6'] }]],
  ]);
  assert.equal(buildReview([ply], evals)[0].label, 'best');
});

test('a pawn at risk after an equal piece exchange does not make the move a sacrifice', async () => {
  const { buildReview, newSacrifice } = await import('../extension/core/analyze.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const fen = 'r4rk1/2q1bppp/p1n1pn2/2p5/Np3N2/1P2Q1P1/PBP2P1P/3R1RK1 b - - 7 17';
  const board = new Chess(fen);
  const legalMoves = board.moves().length;
  const move = board.move('Nd4');
  const sacrifice = newSacrifice(move.before, move.after, move, 0);

  assert.equal(sacrifice, 0);
  const evals = new Map([
    [move.before, [{ uci: move.lan, score: { cp: 167 }, pv: [move.lan, 'c2c3'] }, { uci: 'a8d8', score: { cp: 105 } }]],
    [move.after, [{ uci: 'b2d4', score: { cp: -175 }, pv: ['b2d4', 'c5d4'] }]],
  ]);
  const ply = {
    ply: 34, uci: move.lan, san: move.san, color: 'black', to: move.to,
    fenBefore: move.before, fenAfter: move.after, captured: false, book: false, legalMoves, sacrifice,
  };
  const [review] = buildReview([ply], evals);
  assert.equal(review.label, 'great');
  assert.equal(review.keyMoment, true);
  assert.match(review.explanation, /attack on the pawn|protects the threatened pawn/);

  const [best] = evals.get(move.before);
  evals.set(move.before, [best, { uci: 'c6e5', score: { cp: 105 } }]);
  assert.equal(buildReview([ply], evals)[0].label, 'best');

  const withoutRecapture = new Chess(fen.replace('/p1n1pn2/2p5/', '/ppn1pn2/8/')).move('Nd4');
  assert.equal(newSacrifice(withoutRecapture.before, withoutRecapture.after, withoutRecapture, 0), 3);
});

test('deeper verification can find a missed mate while the played line drops a rook', async () => {
  const { labelPlies, verifyMissedMates } = await import('../extension/core/analyze.js');
  const { MATE_VERIFICATION } = await import('../extension/core/config.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const fen = 'r6r/p1kB4/2p5/6pp/1Q6/2P2b2/PP3PPP/3R2K1 w - - 1 28';
  const board = new Chess(fen);
  const legalMoves = board.moves().length;
  const move = board.move('Bf5');
  const input = [{
    ply: 55, color: 'white', san: move.san, uci: move.lan, to: move.to,
    fenBefore: fen, fenAfter: move.after, legalMoves, captured: false, book: false,
    best: { uci: 'b4d6', score: { cp: 2635 } }, played: { cp: 569 },
    playedMaterial: -5, reply: 'f3d1', replyPv: ['f3d1', 'b4a5'],
  }];
  const proof = new Chess(fen);
  const pv = ['Qd6+', 'Kb7', 'gxf3', 'Rac8', 'Bxc8+', 'Rxc8', 'Qb4+', 'Ka6',
    'Rd7', 'Rd8', 'Qb7+', 'Ka5', 'b4+', 'Ka4', 'Qa6#'].map((san) => proof.move(san).lan);
  const deeper = new Map([
    [fen, [{ uci: 'b4d6', score: { mate: 8 }, pv }]],
    [move.after, [{ uci: 'f3d1', score: { cp: -589 } }]],
  ]);
  const evaluate = async (fens, onDone, options) => {
    assert.deepEqual(fens, [fen, move.after]);
    assert.equal(options.nodes, MATE_VERIFICATION.nodes);
    return deeper;
  };
  const [review] = labelPlies(await verifyMissedMates(input, evaluate));
  assert.equal(review.label, 'miss');
  assert.equal(review.bestSan, 'Qd6+');
  assert.match(review.explanation, /threat on the rook.*misses mate in 8/);

  deeper.set(move.after, [{ uci: 'f3d1', score: { mate: -8 } }]);
  assert.equal(await verifyMissedMates(input, evaluate), input);
  deeper.set(move.after, [{ uci: 'f3d1', score: { cp: -589 } }]);
  deeper.set(fen, [{ uci: 'b4d6', score: { mate: 8 }, pv: pv.slice(0, 3) }]);
  assert.equal(await verifyMissedMates(input, evaluate), input);
});

test('a deeper search can prefer the played move when it adds pressure to a pinned piece', async () => {
  const { labelPlies, verifyPinnedPressure } = await import('../extension/core/analyze.js');
  const { PRESSURE_VERIFICATION } = await import('../extension/core/config.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const fen = '8/p1r5/Qn1kb2p/3pb1pB/P1p5/2P3PP/3N1rPK/4R3 w - - 1 29';
  const move = new Chess(fen).move('a5');
  const rookCapture = { uci: 'e1e5', score: { cp: 414 }, pv: ['e1e5', 'd6e5'] };
  const queenMove = { uci: 'a6a5', score: { cp: 410 }, pv: ['a6a5', 'b6d7'] };
  const input = [{
    ply: 57, color: 'white', san: move.san, uci: move.lan, to: move.to,
    fenBefore: fen, fenAfter: move.after, legalMoves: 25, captured: false, book: false,
    best: rookCapture, second: queenMove, played: { cp: 329 },
  }];
  const deepReply = { uci: 'e6c8', score: { cp: -492 }, pv: ['e6c8', 'a6b5', 'b6d7'] };
  const deeper = new Map([
    [fen, [{ ...queenMove, score: { cp: 474 } }, { ...rookCapture, score: { cp: 452 } }]],
    [move.after, [deepReply]],
  ]);
  const evaluate = async (fens, onDone, options) => {
    assert.deepEqual(fens, [fen, move.after]);
    assert.equal(options.nodes, PRESSURE_VERIFICATION.nodes);
    return deeper;
  };
  const [review] = labelPlies(await verifyPinnedPressure(input, evaluate));
  assert.equal(review.label, 'best');
  assert.equal(review.best, move.lan);
  assert.equal(review.reply, deepReply.uci);
  assert.equal(review.explanation, 'This adds pressure to the pinned knight.');

  deeper.set(move.after, [{ ...deepReply, score: { cp: -476 } }]);
  assert.equal(await verifyPinnedPressure(input, evaluate), input);

  const unpinned = new Chess(fen.replace('p1r5/Qn1k', 'p1r1k3/Qn2')).move('a5');
  const control = [{ ...input[0], fenBefore: unpinned.before, fenAfter: unpinned.after }];
  assert.equal(await verifyPinnedPressure(control, evaluate), control);
});

test('an avoidable skewer remains a key tactical mistake in an already lost position', async () => {
  const { labelPlies } = await import('../extension/core/analyze.js');
  const { arrowForPly } = await import('../extension/core/keymoments.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const input = (fenBefore) => {
    const board = new Chess(fenBefore);
    const legalMoves = board.moves().length;
    const played = board.move('Rf6');
    return {
      ply: 34, color: 'black', san: played.san, uci: played.lan, to: played.to,
      fenBefore, fenAfter: played.after, legalMoves, captured: false, book: false,
      best: { uci: 'a8d8', score: { cp: -637 }, pv: ['a8d8', 'a1d1', 'a6c7'] },
      second: { uci: 'a6c5', score: { cp: -647 } }, played: { cp: -726 },
      reply: 'e3d4', replyScore: { cp: 726 }, replyPv: ['e3d4', 'e5e7', 'd4f6', 'g7f6'],
    };
  };
  const fen = 'r4r1k/pp4pp/n1p5/4q3/4p3/2P1B2B/PP2QPPP/R4RK1 b - - 2 17';
  const reviewRookMove = (position) => {
    const reply = new Chess(position.fenAfter).move('Bd4');
    const [review] = labelPlies([position, {
      ply: 35, color: 'white', san: reply.san, uci: reply.lan, to: reply.to,
      book: false, captured: false, legalMoves: 20, best: { uci: reply.lan, score: { cp: 726 } },
      fenBefore: reply.before, fenAfter: reply.after,
    }]);
    return review;
  };
  const original = input(fen);
  const review = reviewRookMove(original);
  assert.equal(review.label, 'mistake');
  assert.equal(review.keyMoment, true);
  assert.equal(review.tacticalError, true);
  assert.match(review.explanation, /skewer|win a rook for a minor piece/);
  assert.deepEqual(arrowForPly(review, 'black'), { from: 'e3', to: 'd4', color: 'red' });

  const withDefender = reviewRookMove(input(fen.replace('n1p5/4q3', 'n7/2p1q3')));
  assert.equal(withDefender.label, 'excellent');
  assert.equal(withDefender.keyMoment, false);
  assert.doesNotMatch(withDefender.explanation, /skewer/);
  const incomplete = reviewRookMove({ ...original, replyPv: original.replyPv.slice(0, 2) });
  assert.equal(incomplete.label, 'excellent');
});

test('an immediate free queen and a verified missed mate remain significant in lopsided positions', async () => {
  const { labelPlies } = await import('../extension/core/analyze.js');
  const { arrowForPly } = await import('../extension/core/keymoments.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const position = (fenBefore, san, extra) => {
    const chess = new Chess(fenBefore);
    const legalMoves = chess.moves().length;
    const m = chess.move(san, { strict: true });
    return { ply: 59, color: m.color === 'w' ? 'white' : 'black', san: m.san, uci: m.lan, to: m.to,
      fenBefore, fenAfter: m.after, legalMoves, book: false, captured: false, ...extra };
  };
  const queenFen = '7r/pp4k1/1np1p1p1/4p3/4P3/2N3P1/PPP1QPK1/2q5 w - - 0 30';
  const queenInputs = { best: { uci: 'e2d1', score: { cp: -591 } }, played: { cp: -1758 } };
  const [queen] = labelPlies([position(queenFen, 'Qh5', { ...queenInputs, reply: 'h8h5' })]);
  assert.equal(queen.label, 'mistake');
  assert.equal(queen.explanation, 'This gives away a free queen.');
  assert.deepEqual(arrowForPly(queen), { from: 'h8', to: 'h5', color: 'red' });

  const [pawnCapture] = labelPlies([position(queenFen.replace('7r', 'r7'), 'Qh5',
    { ...queenInputs, reply: 'g6h5' })]);
  assert.equal(pawnCapture.explanation, 'This gives away a free queen.');
  const [safeQueen] = labelPlies([position(queenFen.replace('1np1p1p1', '1np1p2p'), 'Qh5',
    { ...queenInputs, reply: 'c1g5' })]);
  assert.doesNotMatch(safeQueen.explanation, /free queen/);

  const mateFen = '8/pp4k1/1np1p1p1/4p2r/4P1P1/2N5/PPP2PK1/2q5 b - - 0 31';
  const mateInputs = {
    best: { uci: 'c1h1', score: { mate: 2 }, pv: ['c1h1', 'g2g3', 'h5h3'] },
    played: { cp: 1615 }, reply: 'f2f3',
  };
  const [miss] = labelPlies([position(mateFen, 'Rg5', mateInputs)]);
  assert.equal(miss.label, 'miss');
  assert.match(miss.explanation, /misses mate in 2/);
  assert.deepEqual(arrowForPly(miss), { from: 'c1', to: 'h1', color: 'green' });

  // A defending rook can take the queen after the checking move.
  const [unverified] = labelPlies([position(mateFen.replace('2q5', '1Rq5'), 'Rg5', mateInputs)]);
  assert.notEqual(unverified.label, 'miss');
});

test('a verified discovered queen loss stays a tactical mistake when expected points saturate', async () => {
  const { labelPlies } = await import('../extension/core/analyze.js');
  const { arrowForPly } = await import('../extension/core/keymoments.js');
  const { Chess } = await import('../extension/vendor/chess.js');
  const fenBefore = '5bnr/pQ3ppp/n3pk2/qp6/2pP4/1BN4P/PPPB1PP1/R3K2R b KQ - 4 14';
  const chess = new Chess(fenBefore);
  const move = chess.move('cxb3');
  const args = {
    ply: 28, color: 'black', uci: move.lan, san: move.san, to: move.to, captured: true, legalMoves: 30, book: false,
    fenBefore, fenAfter: move.after,
    best: { uci: 'f8b4', score: { cp: -717 }, pv: ['f8b4', 'c3e4', 'f6g6', 'c2c3'] },
    second: { uci: 'a5c7', score: { cp: -730 } }, played: { cp: -1372 },
    reply: 'c3d5', replyScore: { cp: 1372 }, replyPv: ['c3d5', 'e6d5', 'b7c6', 'f6e7', 'd2a5', 'f7f5'],
  };
  const [review] = labelPlies([args]);
  assert.equal(review.label, 'mistake');
  assert.match(review.explanation, /win material with a discovered attack on the queen/);
  assert.deepEqual(arrowForPly(review, 'black'), { from: 'c3', to: 'd5', color: 'red' });
  const [short] = labelPlies([{ ...args, replyPv: args.replyPv.slice(0, 4) }]);
  assert.equal(short.label, 'good');
});
