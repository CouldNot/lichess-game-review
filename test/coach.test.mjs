import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../extension/vendor/chess.js';
import { buildReview, labelPlies, preparePlies } from '../extension/core/analyze.js';
import { arrowForPly } from '../extension/core/keymoments.js';
import { explainMove as displayedCoach, explainMoveDebug as explainCoach } from '../extension/core/explain.js';
import { extractFacts, safeMobility, settledMaterial, survivesImmediateReply, traceLine } from '../extension/core/coach/facts.js';
import { branchPreference, contrastFacts } from '../extension/core/coach/contrast.js';
import { rankFacts } from '../extension/core/coach/rank.js';
import { renderCoach as renderDisplayedCoach, renderReferenceCoach as renderCoach } from '../extension/core/coach/render.js';
import { styleCoachCopy } from '../extension/core/coach/copy.js';
import { newCaptureThreat } from '../extension/core/explain/positional.js';
import { blindAuditRegressions } from './fixtures/coach-blind-audit.mjs';
import { discovery, interruptedTrade, promotion, deepFork } from './fixtures/coach-trade-settlement.mjs';
import { coachRegressions, refinementRegressions, nuanceRegressions, polishRegressions,
  attributionRegressions } from './fixtures/coach-regressions.mjs';

const explainMoveDebug = (args, options) => explainCoach(args, { ...options, referenceCopy: true });
const explainMove = (args) => explainMoveDebug(args).text;

test('coach visuals mark the full rook file and only mark a pawn the rook reaches', () => {
  const args = { label: 'best', ply: 45, uci: 'a1e1', fenBefore: '7k/pp6/8/8/8/8/PP6/R5K1 w - - 0 23' };
  const visuals = (fenBefore) => explainMoveDebug({ ...args, fenBefore }, { includeVisuals: true }).visuals;
  const file = { kind: 'file', file: 'e', at: 'after', fact: 'rook_file' };
  assert.deepEqual(visuals(args.fenBefore), [file]);
  assert.deepEqual(visuals(args.fenBefore.replace('pp6', 'pp2p3')), [
    file, { kind: 'square', square: 'e7', at: 'after', fact: 'rook_file' },
  ]);
  const blocked = args.fenBefore.replace('pp6/8', 'pp2p3/4B3');
  assert.deepEqual(visuals(blocked).filter(({ kind }) => kind === 'square'), []);
});

test('control and fianchetto visuals survive while castling uses the board highlights', () => {
  const visualize = (fenBefore, uci) => explainMoveDebug({ label: 'best', fenBefore, uci, ply: 3 }, { includeVisuals: true }).visuals;
  assert.deepEqual(visualize(new Chess().fen(), 'e2e4'), []);
  assert.deepEqual(visualize(new Chess().fen(), 'g1f3').map(({ kind, from, to }) => [kind, from, to]), [
    ['attack', 'f3', 'd4'], ['attack', 'f3', 'e5'],
  ]);
  const occupiedCenter = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2';
  assert.deepEqual(visualize(occupiedCenter, 'g1f3').map(({ to }) => to), ['e5']);
  const fianchetto = 'rnbqkbnr/ppp1pppp/8/3p4/8/6P1/PPPPPP1P/RNBQKBNR w KQkq - 0 2';
  assert.deepEqual(visualize(fianchetto, 'f1g2').map(({ kind, from, to }) => [kind, from, to]), [['ray', 'g2', 'd5']]);
  const blocked = 'rnbqkbnr/ppp1pppp/8/3p4/8/5NP1/PPPPPP1P/RNBQKB1R w KQkq - 0 3';
  assert.deepEqual(visualize(blocked, 'f1g2'), []);
  assert.deepEqual(visualize('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 9', 'e1g1'), []);
  assert.deepEqual(visualize('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 9', 'e1c1'), []);
});

test('checking forks draw both present targets and missed moves name their before board', () => {
  const fenBefore = 'r1q2rk1/1bpn1p1p/p3p1p1/1p1N2N1/8/1B1Q4/PPP2PPP/3RR1K1 w - - 0 16';
  const args = { label: 'best', ply: 31, fenBefore, uci: 'd5e7', bestUci: 'd5e7',
    replyUci: 'g8g7', replyPv: ['g8g7', 'b3e6', 'd7f6', 'e6c8', 'b7c8'] };
  assert.deepEqual(explainMoveDebug(args, { includeVisuals: true }).visuals
    .map(({ kind, from, to }) => [kind, from, to]), [['attack', 'e7', 'c8'], ['attack', 'e7', 'g8']]);
  const missed = {
    label: 'inaccuracy', ply: 17, fenBefore: 'rn1qkb1r/1bp2ppp/p3pn2/1p6/3P4/1BN2N2/PPP2PPP/R1BQ1RK1 w kq - 2 9',
    uci: 'c1g5', bestUci: 'd1e2', bestPv: ['d1e2', 'f8e7'], bestScore: { cp: 40 }, playedScore: { cp: -5 },
  };
  assert.deepEqual(explainMoveDebug(missed, { includeVisuals: true }).visuals.map(({ kind, at }) => [kind, at]),
    [['preview', 'before']]);
});

test('capture visuals keep the en passant victim marker and omit the recorded move', () => {
  const visualize = (fenBefore, uci) => explainMoveDebug({ label: 'best', fenBefore, uci, ply: 39 }, { includeVisuals: true }).visuals;
  assert.deepEqual(visualize('7k/8/3p4/4P3/8/8/8/K7 w - - 0 20', 'e5d6'), []);
  assert.deepEqual(visualize('7k/8/8/3pP3/8/8/8/K7 w - d6 0 20', 'e5d6'), [
    { kind: 'square', square: 'd5', at: 'after', fact: 'free_capture' },
  ]);
});

test('a pawn capture before an available recapture does not settle the knight exchange', () => {
  const args = {
    label: 'miss', ply: 32, fenBefore: '2rr2k1/p3ppbp/b1pq1np1/2p5/4pPNQ/2NPB2R/PPP3PP/R5K1 b - - 5 16',
    uci: 'h7h5', bestUci: 'f6g4', bestPv: ['f6g4', 'c3e4'], bestScore: { cp: 176 },
    playedScore: { cp: 0 }, replyPv: ['g4f6', 'd6f6'],
  };
  const result = explainMoveDebug(args);
  assert.doesNotMatch(result.text, /win a knight for a pawn/);
  assert.ok(!result.candidates.some(({ id, branch }) => id === 'material_gain' && branch === 'misses'));
});

test('a countercheck that loses the skewered rook does not refute the skewer', () => {
  const args = {
    label: 'best', ply: 42, fenBefore: '2rr2k1/p3ppb1/2pq2p1/2p5/5PQ1/2NbB2R/PP5P/R5K1 b - - 0 21',
    uci: 'd3f5', replyPv: ['g4h4', 'f5h3', 'h4h3'],
  };
  const { primary, text, visuals } = explainMoveDebug(args, { includeVisuals: true });
  assert.equal(primary.id, 'skewer');
  assert.match(text, /skewers the queen and wins the rook for a bishop/);
  assert.deepEqual(visuals, [
    { kind: 'skewer', from: 'f5', through: 'g4', to: 'h3', at: 'after', fact: 'skewer' },
  ]);
  const saved = explainMoveDebug({ ...args, fenBefore: args.fenBefore.replace('p3ppb1', 'p3ppB1') });
  assert.ok(!saved.candidates.some(({ id }) => id === 'skewer'));
});

test('a positive capture leads with the verified move before an off-square reply', () => {
  const args = {
    label: 'great', ply: 52, uci: 'd4d3', bestUci: 'd4d3',
    fenBefore: '2k2br1/p3pR2/1qp1N1p1/4P1Qp/3r4/2nB3P/P5PK/R7 b - - 0 26',
    previousCaptures: [{ to: 'e6', captured: 'p', fenBefore: '2k2br1/p3pR2/1qp1p1p1/2N1P1Qp/3r4/2nB3P/P5PK/R7 w - - 0 26' }],
    replyPv: ['e6f8', 'c3d5', 'a1c1', 'c8b7'],
  };
  assert.equal(explainMove(args), 'This captures a bishop.');
});

test('a different way to take the same piece does not miss the exchange', () => {
  const result = explainMoveDebug({
    label: 'mistake', ply: 53, uci: 'f7f8', bestUci: 'e6f8',
    fenBefore: '2k2br1/p3pR2/1qp1N1p1/4P1Qp/8/2nr3P/P5PK/R7 w - - 0 27',
    previousCaptures: [{ to: 'd3', captured: 'b', fenBefore: '2k2br1/p3pR2/1qp1N1p1/4P1Qp/3r4/2nB3P/P5PK/R7 b - - 0 26' }],
    bestPv: ['e6f8', 'c3d5', 'a1c1', 'c8b7'], replyPv: ['g8f8', 'e6f8', 'b6e3'],
    bestScore: { cp: 81 }, playedScore: { cp: 0 },
  });
  assert.equal(result.text, 'The better move would take the bishop with the knight.');
  assert.ok(!result.candidates.some(({ id, branch }) => branch === 'misses' && id === 'equal_trade'));
});

test('an equal settled material gain does not become a missed gain', () => {
  const args = {
    label: 'mistake', ply: 77, uci: 'h2f4', bestUci: 'd5f4',
    fenBefore: '8/5k1p/p5pb/1p1N4/3P1p2/2P5/1r3P1B/5BK1 w - - 0 39',
    bestPv: ['d5f4', 'a6a5', 'c3c4', 'a5a4', 'c4b5', 'f7e8', 'f4d5', 'a4a3', 'f1c4', 'h6g7'],
    replyPv: ['h6f4', 'd5f4', 'a6a5', 'f4d5', 'a5a4', 'd5b4', 'a4a3', 'f1b5', 'f7f6'],
    bestScore: { cp: -62 }, playedScore: { cp: -209 },
  };
  const result = explainMoveDebug(args);
  assert.equal(result.text, 'The better move would take the pawn with the knight.');
  assert.ok(!result.candidates.some(({ id, branch }) => branch === 'misses' && id === 'material_gain'));
});

test('trading pawns on a different square is a shared trade', () => {
  const args = {
    label: 'miss', ply: 21, uci: 'd4e5', bestUci: 'c5d6',
    fenBefore: 'r1bqk2r/4bppp/n1pp1n2/p1P1p1B1/Np1PP3/1P1B1P2/P5PP/R2QK1NR w KQkq - 2 11',
    bestPv: ['c5d6', 'd8d6', 'a4b6', 'd6d4', 'b6a8', 'd4a7', 'd3c4', 'e8g8', 'd1c2', 'a7a8'],
    replyPv: ['d6e5', 'g5e3', 'f6d7', 'd1c2', 'a6c5', 'a4c5', 'd7c5', 'e3c5', 'e7c5', 'c2c5'],
    bestScore: { cp: 165 }, playedScore: { cp: 12 },
  };
  const tradeIds = ['equal_trade', 'simplifies'];
  const missedTrade = ({ id, branch }) => branch === 'misses' && tradeIds.includes(id);
  assert.ok(extractFacts(args).facts.some(missedTrade));
  assert.ok(!explainMoveDebug(args).candidates.some(missedTrade));
  assert.ok(explainMoveDebug({ ...args, replyPv: ['f6d7'] }).candidates.some(missedTrade));
});

test('a line that traps the bishop after White cooperates does not prove a trap', () => {
  const result = explainMoveDebug({
    label: 'inaccuracy', ply: 17, fenBefore: 'rn1qkb1r/1bp2ppp/p3pn2/1p6/3P4/1BN2N2/PPP2PPP/R1BQ1RK1 w kq - 2 9',
    uci: 'c1g5', bestUci: 'd1e2', bestPv: ['d1e2', 'f8e7'], bestScore: { cp: 40 }, playedScore: { cp: -5 },
    replyUci: 'c7c5', replyPv: ['c7c5', 'd1e2', 'c5c4', 'd4d5', 'c4b3', 'd5e6', 'd8b6', 'g5f6', 'g7f6'],
  });
  assert.ok(!result.candidates.some(({ id }) => id === 'trapped_piece'));

  const genuineTrap = explainMoveDebug({
    label: 'mistake', fenBefore: '7k/8/p7/1p6/2P5/N7/1PP5/1R5K w - - 0 20',
    uci: 'h1g1', replyPv: ['b5b4', 'g1f1', 'b4a3'],
  });
  assert.equal(genuineTrap.primary.id, 'trapped_piece');
});

test('a checking fork is credited even when the PV wins the queen with a different piece', () => {
  const args = {
    label: 'best', ply: 31, fenBefore: 'r1q2rk1/1bpn1p1p/p3p1p1/1p1N2N1/8/1B1Q4/PPP2PPP/3RR1K1 w - - 0 16',
    uci: 'd5e7', bestUci: 'd5e7', replyUci: 'g8g7',
    replyPv: ['g8g7', 'b3e6', 'd7f6', 'e6c8', 'b7c8'],
  };
  const result = explainMoveDebug(args);
  assert.equal(result.primary.id, 'fork');
  assert.equal(result.text, 'This forks the king and queen, winning the queen for a knight.');

  const defended = explainMoveDebug({ ...args, fenBefore: args.fenBefore.replace('1p1N2N1', '1p1N1nN1') });
  assert.ok(!defended.candidates.some(({ id }) => id === 'fork'));
});

test('a move that clears the bishop’s next check explains the opening of the diagonal', () => {
  const args = {
    label: 'great', ply: 31, fenBefore: '2r3nr/pp4pp/1kn5/8/1pB2Q2/P7/2PP1PPP/qNB1K2R w K - 11 16',
    uci: 'd2d3', playedScore: { cp: 317 },
  };
  for (const replyPv of [['c8e8', 'c1e3', 'e8e3', 'f4e3'], ['a1f6', 'c1e3', 'b6a5']]) {
    const { text, primary } = explainMoveDebug({ ...args, replyPv });
    assert.equal(text, 'This opens the bishop’s diagonal.');
    assert.equal(primary.plyDepth, 0);
  }
  const quiet = explainMoveDebug({ ...args, replyPv: ['a1f6', 'c1d2'] });
  assert.equal(quiet.text, 'This uses the pawn to control the center.');
  assert.ok(!quiet.candidates.some(({ id }) => id === 'opens_piece_lines'));
});

test('a passed pawn nearing promotion leads over a line it also opens', () => {
  const positions = [
    { fenBefore: '3r3n/3k4/8/3P4/2B5/8/3R4/6K1 w - - 0 35', uci: 'd5d6', replyPv: ['h8f7', 'c4e6'] },
    { fenBefore: '1r5n/8/1PB5/B3k3/8/8/8/6K1 w - - 0 35', uci: 'b6b7', replyPv: ['h8f7', 'a5c7'] },
  ];
  for (const position of positions) {
    const result = explainMoveDebug({ ...position, label: 'best', ply: 69 });
    assert.equal(result.text, 'This advances the passed pawn.');
    assert.ok(result.candidates.some(({ id }) => id === 'opens_piece_lines'));
  }
});

test('a verified new threat can lead when recapturing loses material on another square', () => {
  const args = {
    label: 'best', ply: 27, uci: 'f4g5', replyPv: ['h7h6', 'g5h4'],
    fenBefore: 'r2qr1k1/pp3ppp/2nb1n2/3p3b/P2P1B2/2N2N1P/1P2BPP1/R2Q1RK1 w - - 3 14',
  };
  const result = explainMoveDebug(args);
  assert.equal(result.text, 'This puts pressure on the d5-pawn.');
  assert.equal(result.primary.id, 'builds_pressure');
  assert.equal(result.primary.meta.attackUci, 'c3d5');
  assert.ok(result.candidates.some(({ id }) => id === 'saves_piece'));
  const fallback = { ...args, fenBefore: args.fenBefore.replace('r2qr1k1', 'r3rqk1') };
  assert.equal(explainMove(fallback), 'This saves the bishop from capture by the bishop on d6.');
  const extraDefender = explainMoveDebug({ ...args, fenBefore: args.fenBefore.replace('2nb1n2', '2pb1n2') });
  assert.ok(!extraDefender.candidates.some(({ id, meta }) => id === 'builds_pressure' && meta.attackUci));
  assert.equal(explainMove({ ...fallback, fenBefore: fallback.fenBefore.replace('2nb1n2', '3bnn2') }),
    'This moves the threatened bishop to safety.');
  const evenTrade = explainMoveDebug({ ...args, fenBefore: args.fenBefore.replace('2N2N1P/1P2BPP1', '2N2NPP/1P2BP2') });
  assert.ok(!evenTrade.candidates.some(({ id }) => ['saves_piece', 'prevents_material_loss'].includes(id)));
});

test('the same capture-threat check recognizes support added by a knight', () => {
  const position = 'r6k/8/8/p7/8/8/3N4/R6K w - - 0 1';
  const threat = (fen) => {
    const before = new Chess(fen);
    const after = new Chess(fen);
    return newCaptureThreat(before, after, after.move('Nc4'));
  };
  assert.deepEqual(threat(position), { target: 'pawn', targetId: 'a5', attackUci: 'a1a5' });
  assert.equal(threat(position.replace('r6k', '7k')), null);
});

test('a concrete defense or trade still leads when the move also opens a line', () => {
  const positions = [
    { label: 'best', fenBefore: 'r3k2r/pp3ppb/2p1p2p/4P2P/2B2P2/2P1b1N1/PP4PK/R2R4 w kq - 0 18',
      uci: 'd1f1', replyPv: ['a8d8', 'a1e1'], text: 'This protects the pawn from the bishop on e3.' },
    { label: 'great', fenBefore: 'r4rk1/bppnq3/p2p3p/3PP1pn/PP3p2/1QP2NB1/3N1PPP/R3R1K1 w - - 0 19',
      uci: 'e5d6', replyPv: ['e7d6', 'e1e6'], text: 'This trades pawns.' },
  ];
  for (const { text, ...position } of positions) {
    const result = explainMoveDebug({ ...position, ply: 35 });
    assert.equal(result.text, text);
    assert.ok(result.candidates.some(({ id }) => id === 'opens_piece_lines'));
  }
});

test('Qd7 ignores the threatened bishop and misses the free queen', () => {
  const text = explainMove(coachRegressions.q4m0Mof9);
  assert.match(text, /threat on the bishop/);
  assert.match(text, /free queen/);
  assert.doesNotMatch(text, /discovered/);
});

test('h3 allows a discovered attack to win the queen for a bishop and rook', () => {
  const text = explainMove(coachRegressions.R16rkCEB);
  assert.match(text, /discovered attack/);
  assert.match(text, /queen for a bishop and a rook/);
  assert.doesNotMatch(text, /skewer/);
});

test('f4 lets en passant break up the king’s pawn shield', () => {
  const text = explainMove(coachRegressions['king-shield']);
  assert.match(text, /pawn shield/);
  assert.match(text, /en passant/);
  assert.doesNotMatch(text, /discover/);
});

test('Kd4 allows a pawn promotion without losing a queen that never existed', () => {
  const text = explainMove(coachRegressions['188337882948']);
  assert.match(text, /promote.*queen/);
  assert.doesNotMatch(text, /loses a queen/);
});

const quiet = { label: 'best', bestScore: { cp: 0 }, playedScore: { cp: 0 } };
const capture = (id, branch, other = {}) => ({
  id, domain: 'tactic', branch, pieces: ['rook'], squares: ['a8'], materialDelta: 5, plyDepth: 1,
  confidence: 1, meta: { target: 'rook', targetId: 'a8' }, ...other,
});

test('legal replay keeps an en passant victim and recapture identities distinct', () => {
  const args = coachRegressions['king-shield'];
  const { lines } = extractFacts(args);
  const [push, ep, recapture] = lines.played;
  assert.equal(ep.victim, 'f4');
  assert.equal(ep.victimId, push.mover);
  assert.equal(recapture.victimId, ep.mover);
  assert.equal(settledMaterial(lines.played.slice(0, 3), 'w'), 0);
  assert.equal(traceLine(args.fenBefore, [args.uci, 'a1a8', ...args.replyPv]).length, 1);
});

test('material settles a recapture and preserves the promoted pawn identity', () => {
  const fen = '1r5k/P7/8/8/8/8/8/7K w - - 0 1';
  const nodes = traceLine(fen, ['a7a8q', 'b8a8']);
  assert.equal(nodes[0].mover, 'a7');
  assert.equal(nodes[1].victimId, 'a7');
  assert.equal(settledMaterial(nodes, 'w'), -1);
  assert.equal(settledMaterial(nodes.slice(0, 1), 'w'), -1);
  const debug = explainMoveDebug({ ...quiet, fenBefore: fen, uci: 'a7a8q', replyPv: ['b8a8'] });
  assert.ok(!debug.candidates.some((f) => f.id === 'pawn_promotion'));
});

test('immediate mate and underpromotion are based on the legal pieces and moves', () => {
  const mate = explainMoveDebug({ ...quiet, fenBefore: '7k/5K2/6Q1/8/8/8/8/8 w - - 0 1', uci: 'g6g7' });
  assert.equal(mate.text, 'Checkmate.');
  assert.equal(mate.primary.meta.mateIn, 1);
  const under = explainMoveDebug({ ...quiet, fenBefore: '7k/P7/8/8/8/8/8/7K w - - 0 1', uci: 'a7a8n' });
  assert.match(under.text, /promotes the pawn to a knight/);
});

test('a blocked non-king skewer never becomes a fact even with a large evaluation swing', () => {
  const data = extractFacts(coachRegressions.R16rkCEB);
  assert.ok(!data.facts.some((f) => f.id === 'skewer' && f.branch === 'misses'));
  const discovery = data.facts.find((f) => f.id === 'discovered_attack' && f.branch === 'allows');
  assert.deepEqual(discovery.squares, ['d8', 'd6', 'd1']);
  assert.equal(discovery.meta.capturePly, 5);
  assert.equal(discovery.materialDelta, 1);
  const short = explainMoveDebug({ ...coachRegressions.R16rkCEB, replyPv: ['g4f3', 'e2f3', 'd6h2'] });
  assert.ok(!short.candidates.some((f) => f.id === 'discovered_attack'));
});

test('verified same-target outcomes are shared across branches, different pieces stay distinct', () => {
  const allows = capture('discovered_attack', 'allows');
  const misses = capture('free_capture', 'misses');
  const played = capture('material_gain', 'played');
  const comparison = [capture('material_gain', 'allows')];
  const lines = { best: [{}] };
  assert.deepEqual(contrastFacts({ facts: [allows, misses, played], comparison, lines },
    { label: 'mistake' }), []);
  const different = { ...allows, meta: { target: 'rook', targetId: 'h8' } };
  assert.deepEqual(contrastFacts({ facts: [different, played], comparison, lines },
    { label: 'mistake' }), [different]);
});

test('a best move keeps a verified prevention fact and ignores a hypothetical missed capture', () => {
  const prevented = capture('prevents_material_loss', 'prevents');
  const missed = capture('free_capture', 'misses');
  assert.deepEqual(contrastFacts({ facts: [prevented, missed], comparison: [], lines: { best: [{}] } },
    { label: 'great' }), [prevented]);
});

test('eval direction shifts priority between comparably serious consequences', () => {
  const facts = [capture('material_gain', 'allows'), capture('material_gain', 'misses')];
  const conceded = { label: 'mistake', bestScore: { cp: 0 }, playedScore: { cp: -250 } };
  const missed = { label: 'mistake', bestScore: { cp: 490 }, playedScore: { cp: 0 } };
  assert.ok(branchPreference(conceded).allows > 0);
  assert.equal(rankFacts(facts, conceded).primary.branch, 'allows');
  assert.ok(branchPreference(missed).misses > 0);
  assert.equal(rankFacts(facts, missed).primary.branch, 'misses');
  assert.equal(rankFacts(facts, missed).secondary.branch, 'allows');
});

test('rank ties are deterministic and similar material facts are never paired', () => {
  const facts = [capture('free_capture', 'allows'), capture('material_gain', 'allows')];
  const ranked = rankFacts(facts, { label: 'blunder' });
  assert.equal(ranked.primary.id, 'free_capture');
  assert.equal(ranked.secondary, null);
  assert.deepEqual(rankFacts(facts, { label: 'blunder' }), ranked);
});

test('render combines a breached shield and its consequence in at most two sentences', () => {
  const { primary, secondary, text } = explainMoveDebug(coachRegressions['king-shield']);
  assert.equal(primary.id, 'shatters_king_shield');
  assert.equal(secondary.id, 'opens_king_line');
  assert.equal(renderCoach({ primary, secondary }, coachRegressions['king-shield']), text);
  assert.equal(text.split('. ').length, 2);
});

test('king attack explanations require a surviving attacker and point to the opponent’s reply', () => {
  const traded = explainMoveDebug({
    label: 'mistake', fenBefore: 'r4qk1/2p1bp1p/p2p2p1/1p1Bp2n/3nP1Q1/P2P4/1PP2PPP/R3NRK1 b - - 0 16',
    uci: 'f8c8', bestUci: 'h5f6', bestPv: ['h5f6', 'g4d1'], replyPv: ['g4c8', 'a8c8', 'g2g3'],
  });
  assert.ok(!traded.candidates.some(({ id }) => id === 'opens_king_line'));
  const args = {
    label: 'mistake', color: 'black', fenBefore: 'r2q2k1/pp4p1/3P1npp/2p5/2P5/2N4P/P2Q1PP1/4R1K1 b - - 0 22',
    uci: 'f6d7', bestUci: 'd8f8', bestPv: ['d8f8', 'c3d5'], replyPv: ['d2d5', 'g8h8', 'e1e7', 'd7f6', 'd5c5'],
    bestScore: { cp: -270 }, playedScore: { cp: -447 },
  };
  const attack = explainMoveDebug(args);
  assert.equal(attack.primary.id, 'opens_king_line');
  assert.equal(attack.primary.branch, 'allows');
  assert.deepEqual(arrowForPly({ ...args, reply: 'd2d5', best: args.bestUci, explainBranch: attack.primary.branch }),
    { from: 'd2', to: 'd5', color: 'blue' });
});

test('opening metadata is sanitized while progressive names remain readable', () => {
  const board = new Chess();
  const first = board.move('e4');
  const next = board.move('c5');
  const text = explainMoveDebug({
    label: 'book', ply: 2, uci: next.lan, fenBefore: first.after, openingName: 'Sicilian Defense: Nf3 — e4+ Variation',
  }).text;
  assert.match(text, /Sicilian Defense/);
  assert.doesNotMatch(text, /Nf3|e4|—|\s{2,}|\bundefined\b/);
});

test('quiet comparison identifies the extra mobility of the same knight', () => {
  const args = {
    label: 'inaccuracy', fenBefore: '6k1/7p/8/8/4N3/8/P7/6K1 w - - 0 35',
    uci: 'e4g5', bestUci: 'e4d6', bestScore: { cp: 108 }, playedScore: { cp: 25 },
  };
  const fact = extractFacts(args).facts.find((f) => f.id === 'more_active_piece');
  assert.equal(fact?.meta.piece, 'knight');
  assert.equal(fact?.branch, 'misses');
  assert.ok(fact.meta.extra >= 2);
});

test('a declined brilliant offer still names the pawn or piece proved en prise by SEE', () => {
  const args = {
    label: 'brilliant', fenBefore: 'r1q2rk1/3bp1bp/ppn3p1/3p3n/3P1p2/1NPB1N1P/PP1QRPPB/4R1K1 b - - 5 16',
    uci: 'd7h3', playedScore: { cp: 203 },
    replyPv: ['f3e5', 'g7e5', 'e2e5', 'c6e5', 'd4e5', 'h3f5'],
  };
  const { candidates } = explainMoveDebug(args);
  assert.ok(candidates.some((f) => f.id === 'sound_sacrifice' && f.meta.offered && f.meta.piece === 'bishop'));
});

test('a rook recaptured after taking a bishop costs the exchange', () => {
  const { text, primary } = explainMoveDebug(refinementRegressions['exchange-loss']);
  assert.doesNotMatch(text, /\bfree\b/i);
  assert.match(text, /exchange|rook for a bishop/);
  assert.equal(primary.meta.capture.cost, 3);
  assert.equal(primary.meta.capture.netGain, 2);

  const queenForRook = explainMoveDebug({
    ...refinementRegressions['exchange-loss'],
    fenBefore: '6k1/8/8/3p4/4r3/8/4Q3/6K1 w - - 0 1',
  });
  assert.match(queenForRook.text, /queen for a rook/);
  assert.equal(queenForRook.primary.meta.capture.cost, 5);
  assert.equal(queenForRook.primary.meta.capture.netGain, 4);
});

test('Re8 and Kd3 explain the price of stopping promotion before the later pawn fork', () => {
  const args = refinementRegressions['j53KZga5-promotion'];
  const { text, candidates } = explainMoveDebug(args);
  assert.match(text, /rook.*promot|promot.*rook/i);
  assert.doesNotMatch(text, /fork/);
  assert.ok(candidates.some((f) => f.id === 'promotion_threat'));
  const longMate = explainMove({ ...args, playedScore: { mate: -22 }, replyScore: { mate: 22 } });
  assert.match(longMate, /rook.*promot|promot.*rook/i);
  assert.doesNotMatch(longMate, /fork/);
  const fenBefore = new Chess(args.fenBefore).move(args.uci).after;
  const punish = explainMoveDebug({
    fenBefore, uci: args.replyUci, bestUci: args.replyUci, bestPv: args.replyPv,
    bestScore: args.replyScore, label: 'best',
  });
  assert.match(punish.text, /rook.*promot|promot.*rook/i);
  assert.doesNotMatch(punish.text, /fork/);
});

test('h4 allows a new mate in one threat from the same extractor as a missed Qg6', () => {
  const args = refinementRegressions['j53KZga5-mate-threat'];
  for (const label of ['mistake', 'inaccuracy']) {
    const result = explainMoveDebug({ ...args, label, tacticalError: false });
    assert.equal(result.primary?.id, 'mate_threat');
    assert.equal(result.primary?.branch, 'allows');
    assert.equal(result.primary?.meta.threat, 'e1e8');
    assert.match(result.text, /threaten.*mate in one/);
  }
  const fenBefore = new Chess(args.fenBefore).move(args.uci).after;
  const sharedThreat = explainMoveDebug({
    ...args, bestUci: 'a7a6', bestPv: ['a7a6', 'g2g6'], bestScore: { cp: -480 },
  });
  assert.ok(!sharedThreat.candidates.some((f) => f.id === 'mate_threat' && f.branch === 'allows'));
  const missed = explainMoveDebug({
    fenBefore, label: 'miss', uci: 'e1e8', bestUci: args.replyUci, bestPv: args.replyPv,
    bestScore: args.replyScore, playedScore: { cp: 15 },
  });
  assert.ok(missed.candidates.some((f) => f.id === 'mate_threat' && f.branch === 'misses' && f.meta.threat === 'e1e8'));
});

test('fallback coaching varies with evaluation and phase without mentioning the engine', () => {
  const fallback = (args) => renderCoach({ primary: null }, args);
  const opening = fallback({ label: 'best', ply: 6, playedScore: { cp: 20 } });
  const ending = fallback({ label: 'good', ply: 80, playedScore: { cp: 270 } });
  const error = fallback({ label: 'inaccuracy', ply: 37, bestScore: { cp: 32 }, playedScore: { cp: -78 } });
  assert.doesNotMatch([opening, ending, error].join(' '), /the engine|engine prefers|stronger move available|—/i);
  assert.match(ending, /advantage/);
  assert.notEqual(opening, ending);
});

test('a profitable capture that is immediately recaptured names the compensation', () => {
  const exchange = explainMoveDebug({
    label: 'mistake', fenBefore: '6k1/8/8/5b2/R7/3P4/8/6K1 w - - 0 1', uci: 'a4e4',
    bestUci: 'a4a8', bestScore: { cp: 100 }, playedScore: { cp: -150 },
    replyPv: ['f5e4', 'd3e4'],
  });
  assert.match(exchange.text, /rook for a bishop/);
  assert.doesNotMatch(exchange.text, /\bfree\b/i);
  assert.equal(exchange.primary.meta.capture.recapturedPiece, 'bishop');
  assert.equal(exchange.primary.meta.capture.cost, 3);
});

test('an immediate recapture accounts for the piece lost on the previous move', () => {
  const args = {
    label: 'best', fenBefore: 'r2qkbnr/pppb1ppp/2Bpp3/8/3PP3/5N2/PPP2PPP/RNBQK2R b KQkq - 0 5',
    uci: 'd7c6', bestUci: 'd7c6', bestScore: { cp: -21 }, replyPv: ['d4d5'],
    previousCaptures: [{ to: 'c6', captured: 'n' }],
  };
  const even = explainMoveDebug(args);
  assert.ok(even.candidates.some(({ id }) => id === 'clean_recapture'));
  assert.doesNotMatch(even.text, /free bishop|wins a bishop/);
  const favorable = explainMoveDebug({ ...args, previousCaptures: [{ to: 'c6', captured: 'p' }] });
  assert.match(favorable.text, /bishop for a pawn/);
  assert.doesNotMatch(favorable.text, /\bfree\b/);
});

test('a checking capture and its recapture can interrupt an ongoing trade on another square', () => {
  const sans = 'e4 Nf6 Nc3 g6 Nf3 Bg7 d4 d6 Bf4 Nc6 Bb5 e5 dxe5 dxe5 O-O Qxd1 Bxc6+ bxc6 Raxd1'.split(' ');
  const prepared = preparePlies(sans, {});
  const last = prepared.at(-1);
  const evals = new Map(prepared.map(({ fenBefore, uci }) => [fenBefore, [{ uci, score: { cp: 0 }, pv: [uci] }]]));
  evals.set(last.fenBefore, [{ uci: last.uci, score: { cp: -520 }, pv: [last.uci, 'e5f4'] }]);
  evals.set(last.fenAfter, [{ uci: 'e5f4', score: { cp: 520 }, pv: ['e5f4'] }]);
  const move = buildReview(prepared, evals).at(-1);
  assert.match(move.explanation, /recaptures, taking the queen|the queen is recaptured/i);
});

test('promotion and recapture account for the pawn invested, not the nominal queen value', () => {
  const result = explainMoveDebug({
    label: 'brilliant', fenBefore: '1r2kb1r/3p2pp/2p1b2n/p3p1pP/P3P1P1/2PR1PK1/1p1Q4/3R4 b k - 1 30',
    uci: 'b2b1q', bestUci: 'b2b1r', playedScore: { cp: 742 },
    replyPv: ['d1b1', 'b8b1', 'c3c4'],
  });
  assert.ok(!result.candidates.some(({ id }) => id === 'sound_sacrifice'));
  assert.doesNotMatch(result.text, /queen as a sound sacrifice/);
  assert.match(result.text, /promotes the pawn.*rook takes the new queen.*take it in return/);
});

test('positive tactical labels do not credit later quiet moves to the played move', () => {
  const args = {
    fenBefore: 'r1b3k1/1ppp2p1/p1n4p/8/1b6/4P3/PqPN1PPP/R2QKB1R w KQ - 4 13',
    uci: 'f1c4', bestUci: 'f1c4', bestScore: { cp: 342 }, playedScore: { cp: 336 },
    ply: 25, replyPv: ['g8h8', 'e1g1', 'd7d6', 'c4d5', 'c6e7'],
  };
  for (const label of ['great', 'brilliant']) {
    const result = explainMoveDebug({ ...args, label });
    assert.equal(result.primary.plyDepth, 0);
    assert.doesNotMatch(result.text, /castl/);
  }
});

test('a missed mate in one leads even when the played move still forces mate', () => {
  const result = explainMoveDebug({
    label: 'miss', fenBefore: '8/pk6/4p1p1/1p4np/8/2p5/rr6/6K1 b - - 1 50',
    uci: 'c3c2', bestUci: 'a2a1', bestPv: ['a2a1'], bestScore: { mate: 1 },
    playedScore: { mate: 2 }, replyPv: ['g1h2', 'b2b3', 'h2g2', 'c2c1q'],
  });
  assert.equal(result.primary.branch, 'misses');
  assert.equal(result.primary.meta.mateIn, 1);
  assert.match(result.text, /mate in one/);
});

test('a delayed capture of the same piece cannot be described as a missed free capture', () => {
  const result = explainMoveDebug({
    label: 'inaccuracy', fenBefore: 'q4rk1/pbppnppp/1p2pn2/4N3/1bPPPB2/1PN3P1/P4P1P/R2Q1RK1 b - - 0 12',
    uci: 'd7d6', bestUci: 'b4c3', bestScore: { cp: 382 }, playedScore: { cp: 277 },
    bestPv: ['b4c3', 'f4g5', 'c7c5', 'g5f6', 'g7f6'],
    replyPv: ['e5g4', 'b4c3', 'g4f6', 'g7f6', 'a1c1', 'c3d4'],
  });
  assert.doesNotMatch(result.text, /misses a chance to capture a free knight/);
  assert.ok(!result.candidates.some(({ id, branch }) => id === 'free_capture' && branch === 'misses'));
});

test('a post-exchange pawn gain charges the pawn already taken by the played move', () => {
  const { facts } = extractFacts({
    label: 'miss', fenBefore: 'r2q1b1r/2p2ppp/1pQ1pk2/p7/3p3P/BPPP3P/P3PP2/RN2K1N1 w Q - 2 12',
    uci: 'c3d4', replyPv: ['f8a3', 'b1a3', 'd8d4', 'a1c1'],
  });
  assert.ok(!facts.some(({ id, branch }) => id === 'exchange_pawn' && branch === 'allows'));
});


test('an earlier queen loss outranks a late pawn fork even when the line is already winning', () => {
  const queen = capture('material_gain', 'allows', {
    materialDelta: 9, plyDepth: 2,
    meta: { capturePly: 2, namedGain: true, target: 'queen' },
  });
  const fork = capture('fork', 'allows', {
    materialDelta: 10, plyDepth: 5,
    meta: { capturePly: 7, capture: { netGain: 1 }, target: 'pawn' },
  });
  const { primary, candidates } = rankFacts([fork, queen], { label: 'blunder' });
  assert.equal(primary, candidates.find((fact) => fact.id === 'material_gain'));
  assert.ok(primary.score > candidates.find((fact) => fact.id === 'fork').score);
});

test('symmetric extraction keeps reply-side defenses out of the played move’s prevention facts', () => {
  const args = {
    label: 'best', fenBefore: '2r1q1k1/3n1pp1/p4n1p/2pP4/1pP5/1P1B1N2/P3QPPP/4R1K1 b - - 2 21',
    uci: 'e8e2', bestUci: 'e8e2', bestScore: { cp: -234 },
    replyPv: ['e1e2', 'g7g6', 'f3e1', 'a6a5', 'd3c2', 'c8e8'],
  };
  const { text, candidates } = explainMoveDebug(args);
  assert.equal(text, 'This trades queens.');
  assert.ok(!candidates.some((f) => f.id === 'prevents_material_loss' && f.meta.targetId === 'd3'));
});

test('equal trades name the pieces without repeating the material balance', () => {
  const primary = {
    id: 'equal_trade', domain: 'trade', branch: 'misses',
    meta: { target: 'knight', capture: { compensation: ['knight'] } },
  };
  assert.equal(renderCoach({ primary }, {}), 'The better move would trade knights.');
  const mixed = { ...primary, meta: { target: 'knight', capture: { compensation: ['bishop'] } } };
  assert.equal(renderCoach({ primary: mixed }, {}), 'The better move would trade a bishop for a knight.');
});

test('Kb1 allows a shelter breach and follow-up checks that start an attack', () => {
  const args = nuanceRegressions['jnlGhUHM-king-shelter'];
  const { text, primary, secondary } = explainMoveDebug(args);
  assert.match(text, /takes? a pawn.*king’s shelter|strips a pawn.*king’s shelter/i);
  assert.match(text, /queen.*check/i);
  assert.doesNotMatch(text, /keep.*king under attack/i);
  assert.equal(primary.id, 'breaches_king_shelter');
  assert.deepEqual(secondary.meta.checkPlies, [1, 3]);
  assert.equal(secondary.meta.checkCount, 2);
  assert.equal(secondary.meta.transition, 'starts');
});

test('check wording is driven by the witnessed count and prior attack', () => {
  const primary = { id: 'forcing_checks', domain: 'king_safety', branch: 'allows',
    meta: { transition: 'starts', checkCount: 1 } };
  assert.match(renderCoach({ primary }, {}), /a forcing check/);
  assert.doesNotMatch(renderCoach({ primary }, {}), /series|keep/);
  const sequence = { ...primary, meta: { transition: 'continues', checkCount: 2 } };
  assert.match(renderCoach({ primary: sequence }, {}), /keep.*series of checks/);
});

test('a passed pawn disappears from positional facts when immediately recaptured, even at a cost', () => {
  const args = { label: 'best', uci: 'd5e6', fenBefore: '4r2k/8/4p3/3P4/8/1B6/8/7K w - - 0 1' };
  const [push] = traceLine(args.fenBefore, [args.uci]);
  assert.equal(survivesImmediateReply(push.after.fen(), 'e6'), true);
  assert.equal(survivesImmediateReply(push.after.fen(), 'e6', ['e8e6']), false);
  assert.equal(survivesImmediateReply(push.after.fen().replace('/1B6/', '/8/'), 'e6', ['h8g8']), false);
  assert.ok(extractFacts(args).facts.some((f) => f.id === 'creates_passer'));
  assert.ok(!extractFacts({ ...args, replyPv: ['e8e6', 'b3e6'] }).facts.some((f) => f.id === 'creates_passer'));
});

test('development is not credited when the developed piece immediately returns home', () => {
  const args = { label: 'best', ply: 9, uci: 'b1c3', fenBefore: '6k1/8/8/1p6/8/8/8/1N4K1 w - - 0 1' };
  assert.ok(extractFacts(args).facts.some((f) => f.id === 'develops_piece'));
  assert.ok(!extractFacts({ ...args, replyPv: ['b5b4', 'c3b1'] }).facts.some((f) => f.id === 'develops_piece'));
});

test('a pawn break names the verified target instead of generic pawn structure', () => {
  const { text, primary } = explainMoveDebug(nuanceRegressions['188833007120-pawn-break']);
  assert.match(text, /queenside pawn/);
  assert.equal(primary.meta.targetSquare, 'c6');
});

test('a material-winning pin includes the price paid in the continuation', () => {
  const { text, primary } = explainMoveDebug(nuanceRegressions['188707428812-paid-pin']);
  assert.equal(primary.id, 'pin');
  assert.match(text, /pin the queen to the king and win it for a bishop/);
});


test('a tactic that occurs later is attributed to the continuation', () => {
  const primary = { id: 'pin', domain: 'tactic', branch: 'played', plyDepth: 2,
    meta: { target: 'pawn', anchor: 'bishop' } };
  assert.equal(renderCoach({ primary }, {}), 'The continuation can win the pawn by pinning it to the bishop.');
});

test('a deep king hunt highlights the checks instead of reading the final trade ratio', () => {
  const { text, candidates } = explainMoveDebug(polishRegressions['BJAZEaut-king-hunt']);
  assert.match(text, /king.*(?:check|attack)/i);
  assert.doesNotMatch(text, /for (?:a|an) (?:pawn|knight|bishop|rook|queen)/i);
  const gain = candidates.find((fact) => fact.id === 'material_gain' && fact.branch === 'allows');
  assert.equal(gain.meta.settledPly, 9);

  const short = capture('material_gain', 'allows', {
    meta: { settledPly: 4, terms: { wins: ['rook'], costs: ['pawn'] } },
  });
  assert.match(renderCoach({ primary: short }, {}), /rook for a pawn/);
  const deep = { ...short, meta: { ...short.meta, settledPly: 5 } };
  assert.match(renderCoach({ primary: deep }, {}), /win material in the continuation/);
  assert.doesNotMatch(renderCoach({ primary: deep }, {}), /rook for a pawn/);
});

test('a bishop joining an existing attack adds an attacker, even on the same type of piece', () => {
  const { text, primary } = explainMoveDebug(polishRegressions['BJAZEaut-added-attacker']);
  assert.equal(text, 'This adds an attacker to the bishop.');
  assert.equal(primary.id, 'adds_attacker');
  assert.equal(primary.meta.beforeCount, 1);
  assert.equal(primary.meta.count, 2);
});

test('a defended equal-value piece without a mutual capture is a challenge', () => {
  const { text, primary } = explainMoveDebug({
    label: 'best', fenBefore: '5rk1/5n2/8/8/B7/8/2P5/6K1 w - - 0 1', uci: 'a4b3',
  });
  assert.equal(primary.id, 'challenges_piece');
  assert.equal(text, 'This challenges the opposing knight.');
});

test('a capture sequence can leave a passed pawn after the trades', () => {
  const args = polishRegressions['185892319584-exchange-passer'];
  const { text, primary } = explainMoveDebug(args);
  assert.match(text, /leaves the opponent with a passed pawn after the trades/);
  assert.equal(primary.meta.afterExchange, true);
  assert.equal(primary.meta.pawnSquare, 'c6');
  assert.equal(primary.meta.settledPly, 3);

  const { facts } = extractFacts({ ...args, replyPv: args.replyPv.slice(0, 3) });
  assert.ok(!facts.some((fact) => fact.meta.afterExchange && fact.meta.pawnSquare === 'c6'));
});

test('the settled queen exchange removes an advanced pawn at the cost of another pawn', () => {
  const { text, primary } = explainMoveDebug(polishRegressions['1017485798-exchange-pawn']);
  assert.match(text, /trade queens and remove the advanced e-pawn/);
  assert.equal(primary.meta.afterExchange, true);
  assert.equal(primary.materialDelta, 0);
});

test('a net pawn gain after an equal exchange is named as a gain', () => {
  const args = {
    label: 'best', fenBefore: '3r2k1/3q4/8/8/Q7/5p2/4B3/6K1 w - - 0 1', uci: 'a4d7',
    replyPv: ['d8d7', 'e2f3', 'g8f8'],
  };
  const { text, primary } = explainMoveDebug(args);
  assert.equal(primary.id, 'exchange_pawn');
  assert.equal(primary.materialDelta, 1);
  assert.match(text, /trades queens and wins a pawn/);
});

test('an immediate recapture still invalidates a temporary doubled pawn', () => {
  const { facts } = extractFacts(polishRegressions['187969039324-ephemeral-doubled-pawns']);
  assert.ok(!facts.some((fact) => fact.id === 'doubled_pawns' && fact.branch === 'played'));
});

test('Be6 gets credit for the bishop move ahead of the knight attack in the PV', () => {
  const args = attributionRegressions['BJAZEaut-bishop-development'];
  const { text, primary, candidates } = explainMoveDebug(args);
  assert.equal(primary.plyDepth, 0);
  assert.match(text, /bishop.*center|develops the bishop/);
  assert.doesNotMatch(text, /queen/);
  assert.ok(!candidates.some(({ id }) => id === 'opens_piece_lines'));
  assert.ok(!candidates.some((fact) => fact.branch === 'played' && fact.plyDepth >= 2));
});

test('b4 explains the pawn attack on the knight even when the queen takes the pawn', () => {
  const args = attributionRegressions['BJAZEaut-pawn-attack'];
  const { text, primary, candidates } = explainMoveDebug(args);
  assert.equal(primary.plyDepth, 0);
  assert.match(text, /attacks the knight/);
  assert.doesNotMatch(text, /attack(?:s|ing) the queen/);
  assert.ok(!candidates.some((fact) => fact.id === 'gains_tempo' && fact.plyDepth >= 2));
});

test('clearing the way for castling enables a follow-up, with the immediate move ranked first', () => {
  const { primary, candidates } = explainMoveDebug({
    label: 'best', fenBefore: '4k3/7p/8/8/8/8/8/4KB1R w K - 0 1', uci: 'f1c4',
    replyPv: ['h7h6', 'e1g1', 'h6h5'],
  });
  const castle = candidates.find((fact) => fact.id === 'castles');
  assert.equal(castle.plyDepth, 2);
  assert.equal(castle.meta.rootCause, 'movement');
  assert.equal(primary.id, 'develops_piece');
  assert.ok(primary.score > castle.score);
});

test('an independent fork four plies later does not get credit for a quiet move', () => {
  const args = {
    ply: 21, fenBefore: 'r3k3/7p/8/1N6/8/8/3P2P1/6K1 w - - 0 11', uci: 'd2d4',
    replyPv: ['h7h6', 'g2g3', 'h6h5', 'b5c7', 'e8d7', 'c7a8', 'd7c6'],
  };
  for (const label of ['good', 'excellent', 'best']) {
    const { primary, candidates } = explainMoveDebug({ ...args, label });
    assert.equal(primary.plyDepth, 0);
    assert.ok(!candidates.some((fact) => fact.id === 'fork'));
  }
});

test('tempo follow-up copy names the piece that acts later', () => {
  const primary = { id: 'gains_tempo', domain: 'positional', branch: 'played', plyDepth: 2,
    meta: { piece: 'knight', target: 'queen', effect: 'tempo_attack' } };
  assert.equal(renderCoach({ primary }, {}), 'The knight can then attack the queen with tempo.');
  assert.match(renderCoach({ primary: { ...primary, branch: 'allows' } }, {}), /opponent’s knight can then attack/);
});

test('Qg1 blocks the check and offers a verified queen trade', () => {
  const { text, primary, secondary, candidates } = explainMoveDebug({
    label: 'best', ply: 71, uci: 'g2g1',
    fenBefore: '8/pp4p1/2p2k2/8/P4b1R/7P/1P4Q1/3q3K w - - 2 36',
    replyPv: ['d1d5', 'g1g2', 'g7g5', 'g2d5', 'c6d5'],
  });
  assert.equal(primary.id, 'check_evasion');
  assert.equal(secondary.id, 'offers_trade');
  assert.equal(text, 'This blocks the check and offers a queen trade.');
  assert.ok(!candidates.some((fact) => fact.id === 'attacks_piece' && fact.meta.targetId === 'd1'));
});

test('a mutual attack offers a trade only with a safe acceptance', () => {
  const args = {
    label: 'best', ply: 26, uci: 'e7d6', replyPv: ['f4g5', 'h7h6'],
    fenBefore: 'r2qr1k1/pp2bppp/2n2n2/3p3b/P2P1B2/2N2N1P/1P2BPP1/R2Q1RK1 b - - 2 13',
  };
  const { text, primary } = explainMoveDebug(args);
  assert.equal(text, 'This offers a bishop trade.');
  assert.equal(primary.meta.acceptance, 'f4d6');
  assert.equal(primary.meta.recapture, 'd8d6');
  const noRecapture = args.fenBefore.replace('r2qr1k1', 'r3r1kq');
  const countercapture = 'r2qr1rk/pp2bp1p/2n2n2/3p3b/P2P1B2/2N2NQP/1P2BPP1/R4RK1 b - - 2 13';
  for (const fenBefore of [noRecapture, countercapture]) {
    assert.ok(!explainMoveDebug({ ...args, fenBefore }).candidates.some(({ id }) => id === 'offers_trade'));
  }
});

test('defended queens and rooks face a trade or challenge', () => {
  for (const [piece, name] of [['q', 'queen'], ['r', 'rook']]) {
    const { candidates } = explainMoveDebug({
      label: 'best', ply: 31, uci: 'b4d4',
      fenBefore: `4k3/3${piece}4/8/8/1${piece.toUpperCase()}6/2P5/8/6K1 w - - 0 16`,
    });
    const confrontation = candidates.find((fact) => fact.meta.target === name && fact.meta.targetId === 'd7');
    assert.ok(['offers_trade', 'challenges_piece'].includes(confrontation?.id));
    assert.match(renderCoach({ primary: confrontation }, {}), new RegExp(`trade|challenge.*${name}`));
    assert.ok(!candidates.some((fact) => fact.id === 'attacks_piece' && fact.meta.targetId === 'd7'));
  }
});

test('a queen has no credible attack on a defended pawn, and can threaten an undefended pawn', () => {
  const run = (kingSquare) => {
    const fen = kingSquare === 'e8' ? '4k3/3p4/8/Q7/8/8/8/6K1 w - - 0 16' : '7k/3p4/8/Q7/8/8/8/6K1 w - - 0 16';
    return explainMoveDebug({ label: 'best', ply: 31, uci: 'a5b5', fenBefore: fen }).candidates;
  };
  assert.ok(!run('e8').some((fact) => fact.id === 'attacks_piece' && fact.meta.targetId === 'd7'));
  assert.ok(run('h8').some((fact) => fact.id === 'attacks_piece' && fact.meta.targetId === 'd7'));
});

test('defense and retreat credit require a profitable capture in the starting position', () => {
  const facts = (uci, alreadyDefended = false) => explainMoveDebug({
    label: 'best', ply: 31, uci,
    fenBefore: `6k1/8/2b5/8/4N3/${alreadyDefended ? '3P4' : '8'}/R7/6K1 w - - 0 16`,
  }).candidates;
  assert.ok(facts('a2e2').some((fact) => fact.id === 'defends_piece' && fact.meta.targetId === 'e4'));
  assert.ok(facts('e4f2').some((fact) => fact.id === 'saves_piece' && fact.meta.targetId === 'e4'));
  assert.ok(!facts('a2e2', true).some((fact) => fact.id === 'defends_piece' && fact.meta.targetId === 'e4'));
  assert.ok(!facts('e4f2', true).some((fact) => fact.id === 'saves_piece' && fact.meta.targetId === 'e4'));
});

test('luft requires a confined back-rank king and an opposing queen or rook', () => {
  const ids = (fenBefore) => extractFacts({ label: 'best', fenBefore, uci: 'h2h3' }).facts.map(({ id }) => id);
  assert.ok(ids('r6k/8/8/8/8/8/5PPP/6K1 w - - 0 25').includes('king_luft'));
  assert.ok(!ids('7k/8/8/8/8/8/5PPP/6K1 w - - 0 25').includes('king_luft'));
  assert.ok(!ids('r6k/8/8/8/8/8/6PP/6K1 w - - 0 25').includes('king_luft'));
});

test('a pawn advance weakens a sheltered king only against enough attacking material', () => {
  const exposes = (fenBefore) => extractFacts({ label: 'mistake', fenBefore, uci: 'h2h4' }).facts
    .some(({ id }) => id === 'weakens_king_shield');
  assert.equal(exposes('q6k/8/8/8/8/8/5PPP/6K1 w - - 0 25'), true);
  assert.equal(exposes('r6k/8/8/8/8/8/5PPP/6K1 w - - 0 25'), false);
});

test('king activity is credited in the endgame and gated with middlegame material', () => {
  const active = (fenBefore) => extractFacts({ label: 'best', fenBefore, uci: 'g1f2' }).facts
    .some(({ id }) => id === 'activates_king');
  assert.equal(active('r6k/8/8/8/8/8/8/R5K1 w - - 0 25'), true);
  assert.equal(active('r1q4k/8/8/8/8/8/8/R1Q3K1 w - - 0 25'), false);
});

test('a seventh-rank rook needs a target or a king confined to the back rank', () => {
  const reaches = (fenBefore) => extractFacts({ label: 'best', fenBefore, uci: 'c1c7' }).facts
    .find(({ id }) => id === 'rook_seventh');
  assert.equal(reaches('7k/p7/8/8/8/8/8/2R3K1 w - - 0 25').meta.targetSquare, 'a7');
  assert.equal(reaches('7k/8/8/8/8/8/8/2R3K1 w - - 0 25').meta.targetSquare, 'h8');
  assert.equal(reaches('8/8/8/4k3/8/8/8/2R3K1 w - - 0 25'), undefined);
});

test('safe mobility excludes destinations controlled by a pawn or losing by exchange', () => {
  const baseline = new Chess('7k/8/8/8/8/8/8/R5K1 w - - 0 25');
  const pawn = new Chess('7k/8/8/8/1p6/8/8/R5K1 w - - 0 25');
  const knight = new Chess('7k/8/8/8/2n5/8/8/R5K1 w - - 0 25');
  assert.equal(safeMobility(pawn, 'a1', 'w'), safeMobility(baseline, 'a1', 'w') - 1);
  assert.ok(safeMobility(knight, 'a1', 'w') < safeMobility(baseline, 'a1', 'w'));
});

test('aligned sliders do not get coordination credit behind a friendly pawn', () => {
  const { facts } = extractFacts({
    label: 'best', uci: 'c2d3', fenBefore: '7k/8/8/8/4P3/8/2B5/1Q4K1 w - - 0 25',
  });
  assert.ok(!facts.some(({ id }) => id === 'coordinates_sliders'));
});

test('a pawn only gets credit for kicking a knight when the push is safe', () => {
  const kick = (fenBefore) => extractFacts({
    label: 'best', fenBefore, uci: 'a2a3', replyPv: ['b4c6'],
  }).facts.some(({ id }) => id === 'kicks_piece');
  assert.equal(kick('7k/8/8/8/1n6/8/P7/4K3 w - - 0 25'), true);
  assert.equal(kick('7k/8/8/8/1n6/7q/P7/4K3 w - - 0 25'), false);
});

test('doubled and isolated pawn claims require persistence and a better line that avoids them', () => {
  for (const [id, fourth, pawns] of [['doubled_pawns', '2P5', 'PP6'], ['isolated_pawn', '2PP4', '8']]) {
    const args = {
      label: 'mistake', uci: 'c4b5', bestUci: 'g1f2', bestPv: ['g1f2', 'h8g8'],
      fenBefore: `7k/8/8/1p6/${fourth}/8/${pawns}/6K1 w - - 0 25`,
      replyPv: ['h8g8'],
    };
    assert.ok(explainMoveDebug(args).candidates.some((fact) => fact.id === id && fact.meta.avoidedByBest));
    assert.ok(!explainMoveDebug({ ...args, bestUci: null, bestPv: [] }).candidates.some((fact) => fact.id === id));
    assert.ok(!explainMoveDebug({
      ...args, fenBefore: args.fenBefore.replace('7k/8/8/', '7k/8/p7/'), replyPv: ['a6b5'],
    }).candidates.some((fact) => fact.id === id));
  }
});

test('a pawn weakness ranks below concrete tactical and king-safety facts', () => {
  const weakness = capture('isolated_pawn', 'played', { domain: 'positional', plyDepth: 0, materialDelta: 0 });
  const tactic = capture('free_capture', 'misses', { plyDepth: 1 });
  const check = capture('forcing_checks', 'allows', { domain: 'king_safety', plyDepth: 1, materialDelta: 0,
    meta: { checkCount: 1 } });
  const { candidates } = rankFacts([weakness, tactic, check], { label: 'mistake' });
  assert.equal(candidates.at(-1).id, 'isolated_pawn');
  assert.ok(candidates.at(-1).score < candidates.at(-2).score);
});

test('a pawn push hitting a knight and pawn is a pawn kick, not a fork (14...b4 in iEMVpkNS)', () => {
  const fenBefore = 'r2q1rk1/1b1nbp1p/2p1p1pP/pp4B1/3P4/PBNQ1N2/1PP2PP1/2KR3R b - - 1 14';
  const fenAfter = 'r2q1rk1/1b1nbp1p/2p1p1pP/p5B1/1p1P4/PBNQ1N2/1PP2PP1/2KR3R w - - 0 15';
  const res = explainMoveDebug({
    ply: 28, label: 'best', san: 'b4', uci: 'b5b4', color: 'black',
    fenBefore, fenAfter, bestUci: 'b5b4', bestScore: { cp: 100 }, bestPv: ['b5b4', 'c3a4', 'b4a3'],
    playedScore: { cp: 100 }, replyUci: 'c3a4', replyScore: { cp: -100 }, replyPv: ['c3a4', 'b4a3'],
  });
  assert.doesNotMatch(res.text, /fork/i);
  assert.match(res.text, /drives the knight away/i);
});

test('allows tempo attack names the acting piece and sets allows branch for arrow alignment (23. b3 in iEMVpkNS)', () => {
  const fenBefore = '5rk1/5p1p/r1p1p1pP/3nP3/1p6/8/1PP2PP1/1NKR3R w - - 0 23';
  const fenAfter = '5rk1/5p1p/r1p1p1pP/3nP3/1p6/1P6/2P2PP1/1NKR3R b - - 0 23';
  const res = explainMoveDebug({
    ply: 45, label: 'mistake', san: 'b3', uci: 'b2b3', color: 'white',
    fenBefore, fenAfter, bestUci: 'h1h4', bestScore: { cp: -30 }, bestPv: ['h1h4', 'a6a1', 'h4c4'],
    playedScore: { cp: -105 }, replyUci: 'd5c3', replyScore: { cp: 105 }, replyPv: ['d5c3', 'd1e1', 'c6c5'],
  });
  assert.equal(res.primary?.branch, 'allows');
  assert.match(res.text, /knight.*attacking the rook/i);
});

test('1. b3 in Nimzo-Larsen Attack explains fianchetto instead of pawn chain', () => {
  const fenBefore = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const fenAfter = 'rnbqkbnr/pppppppp/8/8/8/1P6/P1PPPPPP/RNBQKBNR b KQkq - 0 1';
  const res = explainMoveDebug({
    ply: 1, label: 'book', san: 'b3', uci: 'b2b3', color: 'white',
    openingName: 'Nimzo-Larsen Attack',
    fenBefore, fenAfter, bestUci: 'b2b3',
  });
  assert.match(res.text, /fianchetto/i);
  assert.doesNotMatch(res.text, /pawn chain/i);
});

test('a piece is not called trapped when another piece can safely interpose (14. Bb6 vs Bc7)', () => {
  const res = explainMoveDebug({
    ply: 27, label: 'best', san: 'Bb6', uci: 'e3b6', color: 'white',
    fenBefore: '2rqk2r/1b1p1ppp/p1nbpn2/1p1N4/4P3/1B2BN1P/PP3PP1/2RQR1K1 w k - 5 14',
    fenAfter: '2rqk2r/1b1p1ppp/pBnbpn2/1p1N4/4P3/1B3N1P/PP3PP1/2RQR1K1 b k - 6 14',
    bestUci: 'e3b6', bestScore: { cp: 650 }, bestPv: ['e3b6', 'e6d5', 'b6d8', 'c8d8', 'e4d5'],
    playedScore: { cp: 650 }, replyUci: 'e6d5', replyScore: { cp: -650 }, replyPv: ['e6d5', 'b6d8', 'c8d8', 'e4d5'],
  });
  assert.doesNotMatch(res.text, /trap/i);
  assert.match(res.text, /win.*queen/i);
});

test('same-square capture with the wrong piece suggests taking with the better piece (18. Rxf7? vs Nxf7!)', () => {
  const res = explainMoveDebug({
    ply: 35, label: 'mistake', san: 'Rxf7', uci: 'h7f7', color: 'white',
    fenBefore: '2k2r2/1p1nnp1R/p3p1p1/q1ppP1N1/3P2P1/2NQ4/PPP2P2/1K6 w - - 2 18',
    fenAfter: '2k2r2/1p1nnR2/p3p1p1/q1ppP1N1/3P2P1/2NQ4/PPP2P2/1K6 b - - 0 18',
    bestUci: 'g5f7', bestScore: { cp: 190 }, bestPv: ['g5f7', 'c5d4', 'd3d4'],
    playedScore: { cp: 20 }, replyUci: 'f8f7', replyScore: { cp: -20 }, replyPv: ['f8f7', 'g5f7', 'c5d4', 'd3d4'],
  });
  assert.doesNotMatch(res.text, /misses a chance to capture a free pawn/i);
  assert.match(res.text, /take the pawn with the knight/i);
});

test('developing the same piece to a different square does not say the better move was to develop it', () => {
  const res = explainMoveDebug({
    ply: 5, label: 'inaccuracy', san: 'Na3', uci: 'b1a3', color: 'white',
    fenBefore: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    fenAfter: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/N7/PPPP1PPP/R1BQKBNR b KQkq - 1 2',
    bestUci: 'b1c3', bestScore: { cp: 30 }, bestPv: ['b1c3', 'd5e4'],
    playedScore: { cp: -40 }, replyUci: 'd5e4', replyScore: { cp: 40 }, replyPv: ['d5e4', 'f1c4'],
  });
  assert.doesNotMatch(res.text, /better move was to develop the knight/i);
});

test('stalemate blunders explicitly name stalemate instead of a generic check', () => {
  const res = explainMoveDebug({
    ply: 99, label: 'blunder', san: 'Qg6', uci: 'e8g6', color: 'white',
    fenBefore: '4Q2k/8/5K2/8/8/8/8/8 w - - 0 50',
    fenAfter: '7k/8/5KQ1/8/8/8/8/8 b - - 1 50',
    bestUci: 'e8a8', bestScore: { cp: 900 }, bestPv: ['e8a8', 'h8h7'],
    playedScore: { cp: 0 }, replyUci: null, replyScore: { cp: 0 }, replyPv: [],
  });
  assert.match(res.text, /causes a stalemate/i);
});

test('capturing a lone passed pawn in an endgame does not claim breaching the king shelter', () => {
  const res = explainMoveDebug({
    ply: 99, label: 'blunder', san: 'Kf6', uci: 'e6f6', color: 'white',
    fenBefore: '8/8/4K3/8/8/5k2/5p2/5R2 w - - 0 50',
    fenAfter: '8/8/5K2/8/8/5k2/5p2/5R2 b - - 1 50',
    bestUci: 'f1f2', bestScore: { cp: 0 }, bestPv: ['f1f2', 'f3f2'],
    playedScore: { cp: -600 }, replyUci: 'f3e2', replyScore: { cp: 600 }, replyPv: ['f3e2', 'f1f2', 'e2f2'],
  });
  assert.doesNotMatch(res.text, /shelter/i);
});

test('discoveries account for en passant and name double check', () => {
  const enPassant = { label: 'best', uci: 'e5d6', fenBefore: '8/8/8/R2pP2k/8/8/8/7K w - d6 0 1' };
  const ep = explainMoveDebug(enPassant);
  assert.match(ep.text, /discovered check with en passant/);
  assert.deepEqual(ep.primary.squares, ['a5', 'e5', 'h5']);
  const double = explainMoveDebug({ label: 'best', uci: 'e2b5', fenBefore: '4k3/8/8/8/8/8/4B3/4R2K w - - 0 1' });
  assert.equal(double.text, 'This gives double check.');
  const pinned = extractFacts({ ...enPassant, fenBefore: '4r2k/8/8/3pP3/8/8/8/4K3 w - d6 0 1' });
  assert.equal(pinned.lines.played.length, 0);
});

test('dead positions lead with the draw and retain legal underpromotion context', () => {
  const drawn = { label: 'best', uci: 'c2d3', fenBefore: '7k/8/8/8/8/3n4/2B5/6K1 w - - 0 1' };
  assert.equal(explainMove(drawn), 'This draws by insufficient material.');
  const check = { label: 'best', uci: 'e7e8n', fenBefore: '8/4P1k1/8/8/8/8/8/6K1 w - - 0 1' };
  assert.match(explainMove(check), /knight with check, leaving insufficient material/);
  const rook = explainMove({ ...check, uci: 'e7e8r' });
  assert.match(rook, /promotes the pawn to a rook/);
  assert.doesNotMatch(rook, /insufficient material/);
});

test('draw claims by repetition rely on actual game history', () => {
  const prepared = preparePlies(['Nf3','Nf6','Ng1','Ng8','Nf3','Nf6','Ng1','Ng8'], {});
  assert.equal(prepared.at(-2).repeatedPosition, false);
  assert.equal(prepared.at(-1).repeatedPosition, true);
  const evals = new Map(prepared.map((p) => [p.fenBefore, [{ uci: p.uci, score: { cp: 0 }, pv: [p.uci] }]]));
  evals.set(prepared.at(-1).fenAfter, [{ uci: 'g1f3', score: { cp: 0 }, pv: ['g1f3'] }]);
  const reviewed = buildReview(prepared, evals).at(-1);
  assert.match(reviewed.explanation, /repeats the position.*draw can be claimed/);
  assert.doesNotMatch(explainMove({ label: 'best', fenBefore: prepared.at(-1).fenBefore, uci: 'f6g8' }), /repeats the position/);
});

test('arrows follow the coached line for both a missed chance and an allowed reply', () => {
  const ply = { color: 'white', uci: 'e1g1', best: 'd4e5', reply: 'e5d4' };
  assert.deepEqual(arrowForPly({ ...ply, label: 'blunder', explainBranch: 'misses' }), { from: 'd4', to: 'e5', color: 'green' });
  assert.deepEqual(arrowForPly({ ...ply, label: 'miss', explainBranch: 'allows' }), { from: 'e5', to: 'd4', color: 'red' });
  assert.equal(arrowForPly({ ...ply, label: 'miss', explainBranch: 'allows', reply: null }), null);
});

test('check evasion is not presented as a concession, and a same-type fork names both targets', () => {
  const evade = explainMoveDebug({
    label: 'miss', uci: 'f6g6', fenBefore: '6k1/p2rr3/1p3Q2/3Pp1pp/2P5/2P1q3/PKR4P/8 w - - 3 32',
    bestUci: 'c2f2', bestPv: ['c2f2', 'e3d3', 'f2f5'],
    replyPv: ['g8f8', 'g6h6', 'e7g7', 'h6h8', 'f8f7', 'h8h5'],
  });
  assert.ok(!evade.candidates.some((fact) => fact.id === 'check_evasion' && fact.branch === 'allows'));
  const fork = explainMove({
    label: 'mistake', uci: 'b7b6', fenBefore: '1rbr2k1/pp3ppp/3n4/3N4/8/3B4/PPP2PPP/R4RK1 b - - 1 16',
    replyPv: ['d5e7','g8f8','e7c6','c8f5','c6b8','f5d3','c2d3','d8b8','a1c1'],
  });
  assert.match(fork, /fork both rooks and win material/);
});

test('duplicated generic comparisons do not occupy both sentences', () => {
  const mate = (branch) => ({ id: 'mate_threat', domain: 'mate', branch, pieces: [],
    squares: [], plyDepth: 0, confidence: 1, materialDelta: 0, meta: {} });
  const { secondary } = rankFacts([mate('allows'), mate('misses')], { label: 'mistake' });
  assert.equal(secondary, null);
  const result = renderCoach({
    primary: { id: 'forced_mate', domain: 'mate', branch: 'misses', meta: { mateIn: 7 } },
    secondary: { id: 'pawn_promotion', branch: 'misses', plyDepth: 0, meta: { promotedTo: 'queen' } },
  }, {});
  assert.equal(result, 'Promoting to a queen would force mate in 7.');
});

test('a direct check takes priority over an incidental pawn attack and fallback copy stays calibrated', () => {
  const attack = { id: 'attacks_piece', domain: 'positional', branch: 'played', plyDepth: 0,
    pieces: ['knight', 'pawn'], squares: [], materialDelta: 0, confidence: 1, meta: { target: 'pawn' } };
  const check = { ...attack, id: 'forcing_checks', domain: 'king_safety', meta: { checkCount: 1 } };
  assert.equal(rankFacts([attack, check], { label: 'best' }).primary.id, 'forcing_checks');
  const fallback = (played) => renderCoach({ primary: null }, { label: 'good', ply: 79, playedScore: { cp: played } });
  assert.match(fallback(30), /balanced/);
  assert.doesNotMatch(fallback(85), /balanced/);
  assert.match(fallback(-180), /difficult to hold/);
});

test('an immediate verified threat can lead over safety while incidental attacks do not', () => {
  const safety = { id: 'saves_piece', domain: 'positional', branch: 'played', plyDepth: 0,
    pieces: ['rook'], squares: [], materialDelta: 0, confidence: 1, meta: { target: 'rook' } };
  const attack = { ...safety, id: 'attacks_piece', pieces: ['rook', 'bishop'],
    meta: { target: 'bishop', targetSquare: 'd5' } };
  const args = { label: 'best', san: 'Rd1', replyUci: 'd5e4' };
  assert.equal(rankFacts([safety, attack], args).primary.id, 'attacks_piece');
  assert.equal(rankFacts([safety, { ...attack, id: 'gains_tempo', meta: { target: 'queen' } }], args).primary.id, 'gains_tempo');
  assert.equal(rankFacts([safety, attack], { ...args, replyUci: 'e8g8' }).primary.id, 'saves_piece');
  assert.equal(rankFacts([safety, attack], { ...args, san: 'Rd1+' }).primary.id, 'saves_piece');
  assert.equal(rankFacts([safety, { ...attack, plyDepth: 2 }], args).primary.id, 'saves_piece');
});

test('rare templates retain readable, role-specific copy outside the cached coverage', () => {
  const samples = [
    ['backs_piece_with_pawn', 'misses', 'positional', { target: 'knight' }, /give the knight pawn support/],
    ['preserves_pawn_structure', 'misses', 'positional', { piece: 'rook', target: 'bishop', weakness: 'doubled_pawns' }, /avoid doubling the pawns/],
    ['smothered_mate', 'played', 'mate', { mateIn: 1 }, /smothered mate/],
    ['stalemate', 'played', 'mate', {}, /stalemate/],
    ['promotion_stoppage', 'allows', 'tactic', { target: 'rook' }, /promotion costs the rook/],
    ['attraction', 'played', 'tactic', { piece: 'king' }, /draws the king out/],
    ['interference', 'played', 'tactic', { target: 'rook' }, /cuts off the defense of the rook/],
    ['x_ray', 'allows', 'tactic', { target: 'bishop' }, /an X-ray/],
    ['back_rank_weakness', 'played', 'king_safety', {}, /vulnerable on the back rank/],
    ['clean_recapture', 'played', 'trade', { target: 'bishop' }, /recaptures the bishop/],
    ['pawn_offer_with_attack', 'played', 'tactic', { target: 'knight' }, /attacks the knight and offers the pawn/],
    ['isolated_pawn', 'played', 'positional', {}, /neighboring file/],
    ['doubled_pawns', 'played', 'positional', {}, /doubles your pawns/],
  ];
  for (const [id, branch, domain, meta, expected] of samples) {
    const text = renderCoach({ primary: { id, branch, domain, meta, plyDepth: 0 } }, { label: 'mistake' });
    assert.match(text, expected, id);
    assert.doesNotMatch(text, /undefined|null|\.\./, id);
  }
});

test('castling respects lost rights and transit-square attacks while a legal castle can give check', () => {
  const castle = { label: 'best', uci: 'e1g1', fenBefore: '5k2/8/8/8/8/8/8/4K2R w K - 0 1' };
  assert.match(explainMove(castle), /castles kingside/);
  assert.equal(traceLine(castle.fenBefore, [castle.uci])[0].after.inCheck(), true);
  assert.equal(traceLine(castle.fenBefore.replace(' w K ', ' w - '), [castle.uci]).length, 0);
  assert.equal(traceLine('k4r2/8/8/8/8/8/8/4K2R w K - 0 1', [castle.uci]).length, 0);
});

test('an only move leads with its compulsory context ahead of an independent later capture', () => {
  const text = explainMove({
    label: 'forced', uci: 'g8h7', fenBefore: '4R1k1/p5p1/2K3Nr/2P5/8/8/Pr6/5R2 b - - 5 35',
    replyPv: ['e8e6', 'h6g6'],
  });
  assert.match(text, /moves the king out of check|Only legal move/);
});

test('an immediate favorable trade names its target when the compensation is not known', () => {
  const { text } = explainMoveDebug({
    label: 'best', uci: 'd4c5', fenBefore: 'r4rk1/p3qpp1/Qp3n1p/1Nnp4/2pP4/4P1B1/PP3PPP/2RR2K1 w - - 0 21',
    replyPv: ['f8c8', 'c5c6', 'c8c6', 'a6a3'],
  });
  assert.match(text, /wins material by taking the knight/);
});

test('an allowed forced mate stands alone when the other line merely wins material', () => {
  const mate = capture('forced_mate', 'allows', { domain: 'mate', plyDepth: 1, meta: { mateIn: 4 } });
  const pawn = capture('free_capture', 'misses', { materialDelta: 3, plyDepth: 0 });
  const { primary, secondary } = rankFacts([mate, pawn], { label: 'mistake' });
  assert.equal(primary.id, 'forced_mate');
  assert.equal(secondary, null);
});

test('opposite lines name who owns each piece when both captures involve rooks', () => {
  const fact = (id, branch) => ({ id, branch, domain: 'tactic', plyDepth: 1,
    meta: { target: 'rook', capture: { cost: 0 } } });
  assert.equal(renderCoach({ primary: fact('hanging_piece', 'allows'), secondary: fact('free_capture', 'misses') }, {}),
    'This gives away your rook. You could have taken the opponent’s rook for free.');
});

test('a checking fork can win the forked piece when it takes the attacker', () => {
  const args = {
    label: 'best', ply: 78, uci: 'f7f5', fenBefore: '8/p4p1p/1p1bk1p1/4p3/P3B1KP/5P2/8/8 b - - 0 39',
    replyPv: ['e4f5', 'g6f5', 'g4g3', 'e5e4', 'g3f2', 'h7h5', 'f2g1'],
  };
  const accepted = explainMoveDebug(args);
  assert.equal(accepted.primary.id, 'fork');
  assert.deepEqual(accepted.primary.squares, ['f5', 'e4', 'g4']);
  assert.match(accepted.text, /forks the king and bishop, winning the bishop for a pawn/);
  const declined = explainMoveDebug({ ...args, replyPv: ['g4h3', 'f5e4', 'f3e4', 'h7h5'] });
  assert.equal(declined.primary.id, 'fork');
  assert.equal(declined.text, accepted.text);
  const unproved = explainMoveDebug({ ...args, replyPv: ['e4f5'] });
  assert.ok(!unproved.candidates.some(({ id }) => id === 'fork'));
});

test('two recaptures of the same knight are distinguished by the real tactical consequence', () => {
  const args = {
    label: 'mistake', ply: 41, uci: 'c2d3', fenBefore: '4r1k1/ppp1qppp/4r3/7b/2NpP3/PP1n1PP1/2P2K1P/R3RQ2 w - - 0 21',
    bestUci: 'f1d3', bestPv: ['f1d3', 'f7f5', 'd3d4', 'e8d8', 'd4c3', 'f5e4', 'f3f4', 'e6c6', 'a3a4', 'd8d5'],
    bestScore: { cp: -101 }, replyUci: 'h5f3', replyPv: ['h5f3', 'f2g1', 'f3g4', 'h2h3', 'e6f6', 'f1g2'],
    replyScore: { cp: 312 }, playedScore: { cp: -312 },
  };
  const review = explainMoveDebug(args);
  assert.equal(review.primary.id, 'king_capture_skewer');
  assert.equal(review.primary.branch, 'allows');
  assert.match(review.text, /bishop sacrifice.*rook skewer on the king and queen/);
  assert.ok(!review.candidates.some((fact) => fact.id === 'free_capture' && fact.meta.targetId === 'd3'));
  assert.ok(explainMoveDebug({ ...args, replyUci: null, replyPv: [] }).candidates
    .some((fact) => fact.id === 'changes_capturer'));
});

test('a pawn taken with check now is not a missed pawn capture later in the better line', () => {
  const review = explainMoveDebug({
    label: 'inaccuracy', ply: 61, uci: 'd4e4', fenBefore: '4k1r1/pr6/6q1/2B3p1/1P1Qp1p1/3P1PP1/8/2R2RK1 w - - 0 31',
    bestUci: 'd4e5', bestPv: ['d4e5','e8d8','e5d5','d8e8','f3e4','g8h8','d5e5','e8d7'],
    bestScore: { cp: 1527 }, playedScore: { cp: 602 },
    replyPv: ['g6e4','f3e4','g8h8','c5d6','e8d8','f1f8','h8f8','d6f8'],
  });
  assert.doesNotMatch(review.text, /misses a chance to (?:win|capture) (?:a|the) (?:free )?pawn/);
});

test('off-square countercaptures count both pieces before claiming a free capture', () => {
  const review = explainMoveDebug({
    label: 'inaccuracy', ply: 50, uci: 'a5b4', fenBefore: 'r5k1/2q3pp/4p3/p1Pp1r2/QR1P4/4P3/3N1P1P/4K2R b K - 0 25',
    bestUci: 'a8f8', bestPv: ['a8f8','b4b3','f5f2','e1d1','h7h5','d1c1','f2h2','h1h2','c7h2','a4d7'],
    bestScore: { cp: -304 }, playedScore: { cp: -434 },
    replyPv: ['a4a8','f5f8','a8a4','e6e5','a4b4','e5e4','b4b3','c7f7','h1f1','g8h8'],
  });
  assert.doesNotMatch(review.text, /take the rook for free/);
  assert.ok(!review.candidates.some((fact) => fact.id === 'free_capture' && fact.branch === 'allows' && fact.meta.capturePly === 1));
});

test('a fork several moves into the reply does not bury an immediate missed fork', () => {
  const args = {
    label: 'miss', ply: 41, uci: 'e1e7', fenBefore: 'r4r2/5ppk/1p1Q4/p7/5P2/P5Pq/1Pn2K1P/4R2R w - - 1 21',
    bestUci: 'd6d3', bestPv: ['d6d3','g7g6','d3c2','a8d8','e1e2','f8e8','e2e8','d8e8','c2c4','h7g8'],
    bestScore: { cp: -37 }, playedScore: { cp: -696 },
    replyPv: ['a8d8','d6c7','d8d2','e7e2','d2e2','f2e2','h3g2','e2d3','g2h1','c7c2'],
  };
  const { primary, secondary, text } = explainMoveDebug(args);
  assert.equal(primary.id, 'fork');
  assert.equal(primary.branch, 'misses');
  assert.match(text, /win the knight with a fork on the king and knight/);
  assert.equal(secondary, null);
  const late = { ...primary, branch: 'allows', plyDepth: 7 };
  assert.match(renderCoach({ primary: late }, args), /^Later in the line, the opponent can/);
});

test('coach explains the difference between the moves in comparable lines', () => {
  const [sharedAttack, , , , , , center] = blindAuditRegressions;
  assert.match(explainMove(sharedAttack), /forcing check/i);
  assert.doesNotMatch(explainMove(sharedAttack), /attack the pawn/i);
  assert.doesNotMatch(explainMove(center), /control more of the center/i);
});

test('coach prioritizes a concrete fork with an early material payoff', () => {
  for (const args of blindAuditRegressions.slice(1, 3)) {
    assert.equal(explainMoveDebug(args).primary.id, 'fork');
  }
});

test('coach identifies when a gain comes later and whose pieces are at stake', () => {
  const [, , , delayedPawn, oppositeRooks] = blindAuditRegressions;
  assert.match(explainMove(delayedPawn), /^The continuation can win a pawn/);
  assert.match(explainMove(oppositeRooks), /your rook.*opponent’s rook/i);
});

test('a verified short mate outranks saturated expected points', () => {
  const { san, fenBefore, fenAfter, uci, bestUci, bestPv, bestScore, playedScore, replyUci, replyPv, replyScore }
    = blindAuditRegressions[5];
  const input = {
    ply: 74, color: 'black', san, fenBefore, fenAfter, uci, to: 'f6', legalMoves: 20,
    best: { uci: bestUci, pv: bestPv, score: bestScore }, played: playedScore,
    reply: replyUci, replyPv, replyScore, allowsMate: true,
  };
  const review = (ply) => labelPlies([ply], undefined, { lazyExplanations: true })[0];
  const result = review(input);
  assert.equal(result.label, 'mistake');
  assert.match(explainMove(result.explainArgs), /allows (?:forced )?mate in 2/i);
  assert.notEqual(review({ ...input, replyPv: replyPv.slice(0, 2) }).label, 'mistake');
  assert.notEqual(review({ ...input, best: { ...input.best, score: { mate: -2 } } }).label, 'mistake');
});

test('mutually exposed queens are traded when each side captures on a different square', () => {
  const fenBefore = 'r3kbnr/ppp2qpp/3p4/4n3/4P1Q1/3P2P1/PPP4P/RNB2RK1 w kq - 0 12';
  const uci = 'f1f7';
  const reply = 'e5g4';
  const board = new Chess(fenBefore);
  const { after } = board.move('Rxf7');
  const exchangeOpener = { label: 'great', fenBefore, uci,
    replyPv: [reply, 'f7c7', 'a8b8', 'b1c3'] };
  const exchangeCloser = { label: 'best', fenBefore: after, uci: reply,
    previousCaptures: [{ to: 'f7', captured: 'q', fenBefore }],
    replyPv: ['f7c7', 'a8b8', 'b1c3', 'e8d8'] };
  assert.equal(explainMove(exchangeOpener), 'This captures a queen.');
  assert.equal(explainMove(exchangeCloser), 'This trades queens.');
  assert.match(explainMove({ ...exchangeCloser, previousCaptures: [] }), /free queen/);
});

test('moving an attacked piece does not save it when the reply forces its loss', () => {
  const args = {
    label: 'excellent', uci: 'b6a5', ply: 30,
    fenBefore: 'rnb2rk1/ppn3bp/1qp1p1p1/2P1Pp2/3P4/P2B1N2/1P2N1PP/R1BQ1RK1 b - - 0 15',
    playedScore: { cp: -861 }, replyScore: { cp: 861 },
    replyPv: ['b2b4', 'a5a6', 'd3a6', 'b8a6', 'a1b1', 'a6c5'],
  };
  assert.doesNotMatch(explainMove(args), /queen to safety|saves the queen/);
  assert.match(explainMove({ ...args, replyPv: [] }), /saves the queen from capture by the pawn on c5/);
});

test('material claims account for an opponent capture made before the payoff', () => {
  const fork = {
    label: 'good', uci: 'b7b5',
    fenBefore: 'rn3rk1/ppp2ppp/2q1bn2/8/NPB5/2PP4/P5PP/R2QR2K b - - 0 15',
    replyPv: ['c4e6', 'b5a4', 'b4b5', 'c6b5', 'd1f3'],
  };
  const recovery = {
    label: 'great', uci: 'b5d7',
    fenBefore: 'r2qkb1r/pppb1ppp/8/1B1pP3/3nn3/8/PPP2PPP/RNBQ1RK1 w kq - 0 9',
    previousCaptures: [{ to: 'd4', captured: 'n' }],
    replyPv: ['d8d7', 'd1d4', 'f8c5', 'd4d3', 'e8c8', 'c1e3', 'c5e3', 'd3e3'],
  };
  assert.doesNotMatch(explainMove(fork), /winning the knight/);
  assert.equal(explainMove(recovery), 'This recovers a knight with a forcing check.');
});

test('a free-capture claim accounts for a more valuable piece just lost on another square', () => {
  const args = {
    label: 'best', uci: 'f6e4', playedScore: { cp: -662 },
    fenBefore: 'rn2kb1r/pp2pp1p/2p2np1/B2p1b2/3PN3/4PN2/PPP2PPP/R2QKB1R b KQkq - 0 7',
    previousCaptures: [{ to: 'a5', captured: 'q',
      fenBefore: 'rn2kb1r/pp2pp1p/2p2np1/q2p1b2/3PN3/4PN2/PPPB1PPP/R2QKB1R w KQkq - 0 7' }],
    replyPv: ['f3d2', 'e7e5', 'f2f3', 'e4d2', 'a5d2'],
  };
  assert.doesNotMatch(explainMove(args), /free knight|wins a knight/);
});

test('consecutive forcing checks can invalidate safety even with a different primary prize', () => {
  const args = {
    label: 'excellent', uci: 'f4f3', playedScore: { cp: -723 },
    fenBefore: '2b3k1/1p5R/r2p1qp1/1N2p3/p3Pr2/2P1QPP1/P1P5/2K4R b - - 0 23',
    replyPv: ['h7h8', 'f6h8', 'h1h8', 'g8h8', 'e3f3', 'h8g7', 'b5c7'],
  };
  assert.doesNotMatch(explainMove(args), /rook to safety/);
});

test('safety claims use the longer matching line when the checking reply is cut short', () => {
  const fenBefore = '8/4r2k/2Q3pp/8/3q4/2p1p2P/4r1P1/4R2K w - - 0 45';
  const uci = 'e1e2';
  const { after: fenAfter } = new Chess(fenBefore).move('Rxe2');
  const replyPv = ['d4d1', 'h1h2'];
  const best = { uci, score: { cp: -960 }, pv: [uci, ...replyPv, 'd1e2', 'c6c3', 'e2b5'] };
  const prior = {
    ply: 88, color: 'black', san: 'Rxe2', uci: 'd2e2', to: 'e2', legalMoves: 20, captured: true, capturedPiece: 'r',
    fenBefore: '8/4r2k/2Q3pp/8/3q4/2p1p2P/3rR1P1/4R2K b - - 3 44', fenAfter: fenBefore,
    best: { uci: 'd2e2', score: { cp: 946 } }, played: { cp: 960 },
  };
  const [, result] = labelPlies([prior, {
    ply: 89, color: 'white', san: 'Rxe2', fenBefore, fenAfter, uci, to: 'e2', legalMoves: 20,
    best, played: { cp: -878 }, reply: replyPv[0], replyPv, replyScore: { cp: 878 },
  }], undefined, { lazyExplanations: true });
  assert.equal(explainMove(result.explainArgs), 'This recaptures the rook.');
});

test('a legal mate in one leads even when the better move also loses', () => {
  const fenBefore = '8/5p2/2p5/4p3/6P1/3pkN2/6r1/4K3 w - - 6 51';
  const { after: fenAfter } = new Chess(fenBefore).move('Nxe5');
  const input = {
    ply: 101, color: 'white', san: 'Nxe5', fenBefore, fenAfter, uci: 'f3e5', to: 'e5', legalMoves: 12,
    best: { uci: 'e1d1', score: { mate: -7 } }, played: { mate: -1 },
    reply: 'g2g1', replyPv: ['g2g1'], replyScore: { mate: 1 }, allowsMate: true,
  };
  const review = (position) => labelPlies([position], undefined, { lazyExplanations: true })[0];
  const result = review(input);
  assert.equal(result.label, 'mistake');
  assert.match(explainMove(result.explainArgs), /allows .*mate in one/i);

  const alreadyMated = review({ ...input, best: { ...input.best, score: { mate: -1 } } });
  assert.notEqual(alreadyMated.label, 'mistake');
  assert.equal(explainMove(alreadyMated.explainArgs), 'The opponent has mate in one.');
});

test('short tactical prices include the material paid before and after the named capture', () => {
  assert.match(explainMove(discovery), /queen and a pawn for a rook and a bishop with a discovered attack/);
  assert.match(explainMove(interruptedTrade), /queen for a rook and a knight/);
});

test('a promotion stopped by giving up the capturing rook is explained as a cost', () => {
  assert.equal(explainMove(promotion), 'This takes the promoted queen and gives up a rook.');
});

test('a deep paid fork describes the tactic without implying a free queen', () => {
  assert.match(explainMove(deepFork), /win material with a fork on the bishop and queen/);
});

test('a profitable countercapture can complete an exchange even when its capturer is lost', () => {
  const args = {
    label: 'best', uci: 'e6d5',
    fenBefore: 'r1b1kbnr/p2q1p1p/3pp1p1/2pQN3/4P3/2P5/PP3PPP/RNB1K2R b KQkq - 1 10',
    replyPv: ['e5d7', 'e8d7', 'e4d5', 'f8g7', 'e1d1'],
  };
  assert.equal(explainMove(args), 'The continuation can win a knight for a pawn.');
});

test('consecutive captures can change which piece ultimately pays for a trade', () => {
  const args = {
    label: 'good', uci: 'd6f8',
    fenBefore: '1r1q1rk1/p2p1p2/np1B3p/2p4n/4P1p1/3P1N1P/PPP2PP1/R2Q1RK1 w - - 0 16',
    replyPv: ['g4f3', 'd1f3', 'd8f8', 'f3h5', 'a6b4', 'h5d1'],
  };
  assert.match(explainMove(args), /a rook and a pawn for a bishop/);
});

test('settled exchange terms lead when the first capture has a local cost', () => {
  const args = {
    label: 'great', uci: 'd4f3', playedScore: { cp: 512 },
    fenBefore: '2R2rk1/1p2bppp/pq4n1/3pP3/3n2P1/PN1B1RBP/1P5K/3Q4 b - - 0 23',
    previousCaptures: [{ to: 'c8', captured: 'r',
      fenBefore: '2r2rk1/1p2bppp/pq4n1/3pP3/3n2P1/PN1B1RBP/1P5K/2RQ4 w - - 0 23' }],
    replyPv: ['d1f3', 'f8c8', 'd3f5', 'c8f8', 'h2g2'],
  };
  assert.equal(explainMove(args), 'The continuation can win a rook for a knight.');
});

test('a capture pays for a forced checking reply even on another square', () => {
  const args = {
    label: 'best', uci: 'e6h6', playedScore: { cp: 990 },
    fenBefore: 'rn1q1k2/pp2nP2/2ppQ2r/4p2p/6p1/2N5/PPP1BPPP/2R1K2R w K - 1 15',
    replyPv: ['f8f7', 'c1d1', 'e7g8', 'h6h5', 'f7f8'],
  };
  assert.equal(explainMove({ ...args, replyPv: args.replyPv.slice(0, 1) }), 'This wins a rook for a pawn.');
  assert.equal(explainMove(args), 'The continuation can win a rook.');
});

test('an immediate checking fork explains a safe recovery on another square', () => {
  const args = {
    label: 'mistake', uci: 'c2a1', bestUci: 'c2e3', bestPv: ['c2e3', 'f2e3'],
    fenBefore: 'r4b1r/1p1kp2p/p4pp1/3N4/2P5/3PB3/PPnK1PPP/R6R b - - 4 16',
    playedScore: { cp: -484 }, bestScore: { cp: -218 }, replyScore: { cp: 484 },
    replyPv: ['d5b6', 'd7c6', 'b6a8', 'e7e6', 'a8b6'],
  };
  assert.equal(explainMove(args), 'This lets the opponent fork the king and rook and recover a rook.');
  assert.doesNotMatch(explainMove({ ...args, replyPv: args.replyPv.slice(0, 2) }), /recover a rook/);
});

test('a check and intervening recapture do not make the eventual victim safe', () => {
  const args = {
    label: 'best', uci: 'e4f3',
    fenBefore: 'r3k2r/pp2pp1p/3p2p1/8/4qP2/2B2RP1/P1P2K1n/R2Q4 b kq - 1 18',
    playedScore: { cp: 351 }, replyPv: ['d1f3', 'h2f3', 'c3h8', 'f3h2'],
  };
  assert.match(explainMove({ ...args, replyPv: args.replyPv.slice(0, 2) }), /protects the rook from the bishop on c3/);
  assert.doesNotMatch(explainMove(args), /protects the (?:threatened )?rook/);
  const exchange = {
    label: 'best', uci: 'a4c6',
    fenBefore: 'r4rk1/5pp1/1qpbp1p1/3p4/Qp1Nn3/2P1P2P/PB3PP1/3RK2R w K - 0 19',
    replyPv: ['b6c6', 'd4c6', 'b4c3', 'b2c3', 'e4c3'],
  };
  assert.doesNotMatch(explainMove(exchange), /protects the (?:threatened )?pawn/);
  const tempo = {
    label: 'best', uci: 'f5d7',
    fenBefore: '1r2kb1r/p1qNpppp/1pB2n2/3P1b2/2p5/2N3P1/PP2PP1P/R1BQ1RK1 b k - 0 13',
    replyPv: ['c1f4', 'c7c8', 'f4b8', 'c8b8'],
  };
  assert.doesNotMatch(explainMove(tempo), /protects the (?:threatened )?rook/);
});

test('a decisive capture takes priority over a quiet benefit or a check alone', () => {
  const knight = {
    label: 'miss', uci: 'b8a8', bestUci: 'd8d7', bestPv: ['d8d7', 'f3g3'],
    fenBefore: '1k1r3r/pp1N4/2p1B2p/8/8/3P1Q1P/PqP2PP1/R5K1 b - - 3 21',
    bestScore: { cp: -24 }, playedScore: { cp: -591 },
  };
  const bishop = {
    label: 'mistake', uci: 'd7d5', bestUci: 'e7d6',
    fenBefore: 'r4rk1/p2qbpp1/2p4p/n2N4/B4Qb1/3P4/PPP2PPP/R1B2RK1 b - - 0 16',
    bestPv: ['e7d6', 'f4d4', 'a8e8', 'c1d2', 'd6e5', 'd4b4', 'g4f3', 'd5e3', 'e8e6', 'g2f3'],
    replyPv: ['f4g4', 'h6h5', 'g4e4', 'd5e4', 'd3e4', 'e7f6'],
    previousCaptures: [{ to: 'd5', captured: 'n' }],
  };
  const queen = {
    label: 'blunder', uci: 'd4c4', bestUci: 'g8h8', bestPv: ['g8h8', 'g6h7', 'd4c4'],
    fenBefore: 'rn3rk1/7p/6B1/pp6/3q4/PQ2p3/K7/R5R1 b - - 0 27',
    replyPv: ['g6d3', 'g8h8', 'd3c4', 'f8f2', 'a2b1', 'b8d7'],
  };
  assert.equal(explainMove(knight), 'The better move would capture the checking knight.');
  assert.match(explainMove(bishop), /take the bishop for free/);
  assert.doesNotMatch(explainMove({ ...bishop, previousCaptures: [] }), /take the bishop for free/);
  assert.match(explainMove(queen), /win a queen/);
  const fork = {
    label: 'miss', uci: 'd2a2', bestUci: 'c5d3', bestScore: { cp: 370 }, playedScore: { cp: 39 },
    fenBefore: '3r2k1/8/1p2p1q1/p1n1P1pp/5p2/1P3Q1P/P2r1PPN/2R1R1K1 b - - 6 36',
    bestPv: ['c5d3', 'f3c6', 'd3e1', 'c1e1', 'd2d1', 'e1f1', 'g8g7', 'c6b7', 'g7h6', 'b7b6'],
    replyPv: ['e1d1', 'd8f8', 'f3c6', 'c5b3', 'c1c4', 'a2d2', 'd1d2', 'b3d2', 'c4c2'],
  };
  assert.match(explainMove(fork), /fork both rooks and win one of them for a knight/);
});

test('the better move gets protection credit only if the played move leaves that piece at risk', () => {
  const args = {
    label: 'mistake', uci: 'd6c5', bestUci: 'b6c5', bestScore: { cp: -16 }, playedScore: { cp: -147 },
    fenBefore: '2r3k1/4b1pp/pp1pp3/2Q1r3/2P5/1P2BP2/P5PP/2RR2K1 b - - 0 23',
    bestPv: ['b6c5', 'g1f2', 'd6d5', 'c4d5', 'e6d5'], replyPv: ['g1f2', 'c8f8'],
  };
  assert.doesNotMatch(explainMove(args), /threatened pawn/);
});

test('a checking exchange names the net prize and distinguishes recovering lost material', () => {
  const args = {
    label: 'miss', uci: 'h2h3', bestUci: 'd6b8', bestScore: { cp: 628 }, playedScore: { cp: -142 },
    fenBefore: '1r4k1/5pb1/3Q2pp/p3B3/8/8/5PPP/1q3RK1 w - - 0 33',
    bestPv: ['d6b8', 'b1b8', 'e5b8', 'g6g5'], replyPv: ['g7e5', 'd6e5'],
  };
  assert.match(explainMove(args), /win a rook with a forcing check/);
  const prior = { to: 'b1', captured: 'r', fenBefore: '1r4k1/1q3pb1/3Q2pp/p3B3/8/8/5PPP/1R3RK1 b - - 0 32' };
  assert.match(explainMove({ ...args, previousCaptures: [prior] }), /recover a rook with a forcing check/);

  const setup = {
    label: 'inaccuracy', uci: 'e7h4', bestUci: 'g4h4', bestScore: { cp: 806 }, playedScore: { cp: 616 },
    fenBefore: '8/p3bk2/2p5/1p1p1p1q/1P1P1PrP/P1P1P1R1/6KQ/8 b - - 1 36',
    bestPv: ['g4h4', 'g3h3', 'h5g4', 'h2g3', 'h4h3', 'g3g4', 'f5g4', 'g2f2'],
    replyPv: ['g3g4', 'h5g4', 'g2f1'],
  };
  assert.match(explainMove(setup), /win a rook and a pawn with a forcing check/);
  assert.doesNotMatch(explainMove({ ...setup, bestPv: setup.bestPv.slice(0, 4) }), /win a rook/);

  const costly = {
    label: 'great', uci: 'e4c3', fenBefore: '5r1k/R6P/6p1/8/4n3/4PP2/4K1P1/1R6 b - - 6 40',
    replyPv: ['e2d3', 'c3b1', 'd3c2', 'f8b8', 'a7a1', 'b1d2', 'c2d2', 'b8b2', 'd2d3'],
  };
  assert.match(explainMove(costly), /forks the king and rook/);
});

test('a cross-square capture uncovered by vacating a square is a trade, not a free piece', () => {
  const first = {
    label: 'good', uci: 'b3c4', bestUci: 'b3b7',
    fenBefore: '8/5p1k/6pp/8/2R2P2/rq2Q2P/5PK1/8 b - - 4 42',
    replyPv: ['e3a3', 'c4f4'], bestPv: ['b3b7', 'e3e4', 'b7d7'],
  };
  const second = {
    label: 'best', uci: 'e3a3', bestUci: 'e3a3',
    fenBefore: '8/5p1k/6pp/8/2q2P2/r3Q2P/5PK1/8 w - - 0 43',
    previousCaptures: [{ to: 'c4', captured: 'r', fenBefore: first.fenBefore }],
    replyPv: ['c4f4', 'a3b2'], bestPv: ['e3a3', 'c4f4'],
  };
  assert.equal(explainMove(first), 'This captures a rook.');
  assert.equal(explainMove(second), 'This trades rooks.');
});

test('a pending cross-square countercapture at the end of a PV prevents a false piece-win claim', () => {
  const args = {
    label: 'best', uci: 'g6g5', bestUci: 'g6g5',
    fenBefore: 'r1bq1rk1/pppnppb1/3p2pp/7n/3P3B/4PN2/PPPNBPPP/R2Q1RK1 b - - 1 9',
    replyPv: ['f3e1', 'g5h4'], bestPv: ['g6g5', 'h4g3'],
  };
  assert.doesNotMatch(explainMove(args), /win a bishop/);
});

test('a decisive material payoff outranks zero-material double check and line-opening motifs', () => {
  const allows = {
    label: 'inaccuracy', uci: 'h2h4', bestUci: 'a8a4',
    fenBefore: 'Q2r3r/1ppk1ppp/3b2b1/3p2q1/3PpnP1/5P2/PPP2B1P/2KR1B1R w - - 2 18',
    replyPv: ['f4d3', 'c1b1', 'd8a8', 'h4g5', 'd3f2', 'f3e4'],
    bestPv: ['a8a4', 'd7e7', 'h2h4', 'g5h6', 'c1b1', 'd8a8'],
    playedScore: { cp: -300 }, bestScore: { cp: -50 }, replyScore: { cp: 300 },
  };
  const misses = {
    label: 'inaccuracy', uci: 'g5h6', bestUci: 'f4d3',
    fenBefore: 'Q2r3r/1ppk1ppp/3b2b1/3p2q1/3PpnPP/5P2/PPP2B2/2KR1B1R b - - 0 18',
    replyPv: ['a8a4', 'd7e7'],
    bestPv: ['f4d3', 'c1b1', 'd8a8', 'h4g5', 'd3f2', 'f3e4'],
    playedScore: { cp: 50 }, bestScore: { cp: 300 }, replyScore: { cp: -50 },
  };
  assert.match(explainMove(allows), /win material/);
  assert.doesNotMatch(explainMove(allows), /double check|direct line/);
  assert.match(explainMove(misses), /win material/);
  assert.doesNotMatch(explainMove(misses), /double check/);
});

test('unrecaptured captures and forcing check sequences lead with their material payoff', () => {
  const unrecaptured = {
    label: 'blunder', uci: 'f3e5', bestUci: 'd3c4',
    fenBefore: 'r1bqr1k1/pp3ppp/1bn5/4p3/1P1P4/P1NBPN2/6PP/2RQ1RK1 w - - 0 15',
    replyPv: ['c6e5', 'd3b5', 'c8g4', 'd1e1', 'e5c6', 'c3a4'],
    bestPv: ['d3c4', 'e8f8', 'c3e4', 'e5d4'],
    playedScore: { cp: -400 }, bestScore: { cp: 0 }, replyScore: { cp: 400 },
  };
  assert.match(explainMove(unrecaptured), /win a knight for a pawn/);

  const forcingCheck = {
    label: 'great', uci: 'h4f2', bestUci: 'h4f2',
    fenBefore: 'r7/5pkp/1R4p1/8/P4PPb/2P5/1P1Br2P/3R2K1 b - - 4 27',
    replyPv: ['g1f1', 'e2d2', 'b6g6', 'h7g6', 'd1d2', 'f2e3'],
    bestPv: ['h4f2', 'g1f1', 'e2d2', 'd1d2', 'f2b6', 'b2b3'],
    playedScore: { cp: 500 }, bestScore: { cp: 500 },
  };
  assert.match(explainMove(forcingCheck), /win material/);
});

test('capturing an attacker does not claim to protect the previously threatened piece', () => {
  const args = {
    label: 'best', uci: 'h5g4', bestUci: 'h5g4',
    fenBefore: 'r2q1rk1/pp2bppp/2n1pn2/2pp1b1p/3P2P1/1PN1PN2/PBQ1BP1P/R4RK1 b - - 0 15',
    replyPv: ['f3e5', 'c5d4'], bestPv: ['h5g4', 'f3e5'],
  };
  assert.doesNotMatch(explainMove(args), /protects the (?:threatened )?bishop/);
});

test('shared castling on the same wing is contrasted even when the better line castles later', () => {
  const args = {
    label: 'inaccuracy', uci: 'e8g8', bestUci: 'b8d7',
    fenBefore: 'rnbqk2r/pp2bppp/4pn2/2pp4/2P5/5NP1/PP1PPPBP/RNBQ1RK1 b kq - 1 8',
    replyPv: ['c4d5', 'e6d5'], bestPv: ['b8d7', 'd2d4', 'e8g8'],
    playedScore: { cp: -60 }, bestScore: { cp: 0 },
  };
  assert.doesNotMatch(explainMove(args), /castling/);
});

test('decisive error swings fall back cleanly instead of bluffing with zero-material minor motifs', () => {
  const args = {
    label: 'miss', uci: 'd4c5', bestUci: 'd4e3',
    fenBefore: 'r2qkb1r/pp1n1ppp/2p1pn2/1p6/3B4/2Q5/PPP2PPP/2KR1B1R w kq - 0 17',
    replyPv: ['a7a5', 'c3b5'], bestPv: ['d4e3', 'a7a5'],
    playedScore: { cp: -484 }, bestScore: { cp: -36 },
  };
  assert.doesNotMatch(explainMove(args), /attack the queen/);
});

test('delayed minor-piece development from its home square leads over a hypothetical ply-2 tempo attack', () => {
  const args = {
    label: 'best', ply: 37, uci: 'c1f4', bestUci: 'c1f4',
    fenBefore: 'r1b2rk1/pp3pnp/2p5/2q5/3pP3/6P1/PP4BP/R1BQ1R1K w - - 0 19',
    replyPv: ['f8d8', 'f4c7', 'd8d7', 'c7f4'],
    bestPv: ['c1f4', 'f8d8', 'f4c7', 'd8d7'],
    playedScore: { cp: 64 }, bestScore: { cp: 64 },
  };
  assert.equal(explainMove(args), 'This develops the bishop.');
});

test('a queen offering a trade in front of a passive sixth-rank pawn is not described as blockading a passed pawn', () => {
  const args = {
    label: 'best', ply: 55, uci: 'a4a5', bestUci: 'a4a5',
    fenBefore: '2kr1r2/1pq4p/p7/3p1p2/Q2Pp2b/1NP4P/6n1/RR4K1 w - - 0 28',
    replyPv: ['c7g3', 'a5c5', 'c8b8'], bestPv: ['a4a5', 'c7g3', 'a5c5'],
    playedScore: { cp: -712 }, bestScore: { cp: -712 },
  };
  assert.doesNotMatch(explainMove(args), /blockades the passed pawn/);
});

test('a relative pin on a pawn in front of a minor piece is never emitted as a pin', () => {
  const args = {
    label: 'great', ply: 16, uci: 'd8b6', bestUci: 'd8b6',
    fenBefore: 'rnbq1rk1/pp2pp1p/2pp1npQ/8/3PP3/3B1P2/PPP3PP/RN2K1NR b KQ - 0 8',
    replyPv: ['d4d5', 'b6b2', 'd5c6', 'b7c6'],
    bestPv: ['d8b6', 'd4d5', 'b6b2'],
    playedScore: { cp: 111 }, bestScore: { cp: 111 },
  };
  assert.doesNotMatch(explainMove(args), /pins the pawn/);
});

test('a single checking trade that is immediately recaptured is not described as a forcing check', () => {
  const args = {
    label: 'inaccuracy', ply: 43, uci: 'b1b7', bestUci: 'f3e2',
    fenBefore: 'r2q1r2/3n1pk1/p2p2p1/2pPp1np/P1P1P3/2N2B1P/3Q1PP1/1R3RK1 w - - 4 22',
    replyPv: ['g5f3', 'g2f3', 'd7b6'],
    bestPv: ['f3e2', 'd8e7', 'b1b7'],
    playedScore: { cp: -64 }, bestScore: { cp: -10 },
  };
  assert.doesNotMatch(explainMove(args), /forcing check/);
});

test('recapturing the sole attacker of a piece is described as a recapture, not moving to safety', () => {
  const args = {
    label: 'best', ply: 44, uci: 'e7f6', bestUci: 'e7f6',
    fenBefore: 'r2q1rk1/3pb1p1/2n1pP1p/p1Pn4/Pp2N3/1P1R2B1/2QN1PPP/4R1K1 b - - 0 22',
    previousCaptures: [{ to: 'f6', captured: 'p',
      fenBefore: 'r2q1rk1/3pb1p1/2n1p2p/p1PnPp2/Pp2N3/1P1R2B1/2QN1PPP/4R1K1 w - f6 0 22' }],
    replyPv: ['d2c4', 'f6c3'], bestPv: ['e7f6', 'd2c4', 'f6c3'],
    playedScore: { cp: -173 }, bestScore: { cp: -173 },
  };
  assert.equal(explainMove(args), 'This recaptures the pawn.');
});

test('displayed coach copy keeps the claim, varies the wording and uses the viewer’s side', () => {
  const args = {
    label: 'best', ply: 26, uci: 'e7d6', replyPv: ['f4g5', 'h7h6'],
    fenBefore: 'r2qr1k1/pp2bppp/2n2n2/3p3b/P2P1B2/2N2N1P/1P2BPP1/R2Q1RK1 b - - 2 13',
  };
  const ranked = explainCoach(args);
  const variants = Array.from({ length: 4 }, (_, i) => renderDisplayedCoach(ranked, args, i));
  assert.equal(new Set(variants).size, 4);
  assert.ok(variants.every((text) => /bishop.*exchang|exchang.*bishop|trade (?:of )?bishops/i.test(text)));
  assert.ok(variants.includes(displayedCoach(args)));
  assert.equal(displayedCoach(args), displayedCoach(args));
  assert.doesNotMatch(renderDisplayedCoach(ranked, { ...args, viewerSide: 'w' }, 2), /\byour\b/i);
  assert.match(renderDisplayedCoach(ranked, { ...args, viewerSide: 'b' }, 2), /^Your move/);
});

test('fallback wording has six alternatives without adopting the viewer’s color', () => {
  const args = { label: 'good', color: 'black', ply: 37, playedScore: { cp: 150 } };
  const ranked = { primary: null, secondary: null };
  const variants = Array.from({ length: 6 }, (_, i) => renderDisplayedCoach(ranked, args, i));
  assert.equal(new Set(variants).size, 6);
  assert.ok(variants.every((text) => /black/i.test(text) && !/\b(?:you|your|white)\b/i.test(text)));
  const consecutive = Array.from({ length: 6 }, (_, i) => renderDisplayedCoach(ranked, { ...args, ply: args.ply + i }));
  assert.equal(new Set(consecutive).size, 6);
});

test('missed fork wording keeps the targets, the prize and the missed opportunity', () => {
  const claim = 'This misses a chance to win the bishop with a fork on the king and bishop.';
  const variants = Array.from({ length: 4 }, (_, i) => styleCoachCopy(claim, { color: 'white' }, i));
  assert.equal(new Set(variants).size, 4);
  assert.equal(variants[0], 'A fork on the king and bishop could have won the bishop.');
  for (const wording of variants) {
    assert.match(wording, /(?:could have|chance to)/);
    assert.match(wording, /(?:win|won) the bishop/);
    assert.match(wording, /fork (?:on )?the king and bishop/);
  }
});
