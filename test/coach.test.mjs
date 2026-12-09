import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../extension/vendor/chess.js';
import { buildReview, preparePlies } from '../extension/core/analyze.js';
import { arrowForPly } from '../extension/core/keymoments.js';
import { explainMove, explainMoveDebug } from '../extension/core/explain.js';
import { extractFacts, safeMobility, settledMaterial, survivesImmediateReply, traceLine } from '../extension/core/coach/facts.js';
import { branchPreference, contrastFacts } from '../extension/core/coach/contrast.js';
import { rankFacts } from '../extension/core/coach/rank.js';
import { renderCoach } from '../extension/core/coach/render.js';
import { coachRegressions, refinementRegressions, nuanceRegressions, polishRegressions,
  attributionRegressions } from './fixtures/coach-regressions.mjs';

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
  assert.equal(quiet.text, 'This advances the passed pawn.');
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

test('a concrete defense or trade still leads when the move also opens a line', () => {
  const positions = [
    { label: 'best', fenBefore: 'r3k2r/pp3ppb/2p1p2p/4P2P/2B2P2/2P1b1N1/PP4PK/R2R4 w kq - 0 18',
      uci: 'd1f1', replyPv: ['a8d8', 'a1e1'], text: 'This protects the threatened pawn.' },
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

test('h3 allows a discovered attack to win the queen for a rook', () => {
  const text = explainMove(coachRegressions.R16rkCEB);
  assert.match(text, /discovered attack/);
  assert.match(text, /queen for a rook/);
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
  assert.match(move.explanation, /recaptures the queen/);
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

test('a new attack on a defended piece of the same type is a challenge', () => {
  const { text, primary } = explainMoveDebug({
    label: 'best', fenBefore: '5rk1/5b2/8/8/B7/8/2P5/6K1 w - - 0 1', uci: 'a4b3',
  });
  assert.equal(primary.id, 'challenges_piece');
  assert.equal(text, 'This challenges the opposing bishop.');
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
  assert.match(fork, /fork both rooks and win one of them/);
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
