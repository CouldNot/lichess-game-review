import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../extension/vendor/chess.js';
import { explainMove, explainMoveDebug } from '../extension/core/explain.js';
import { extractFacts, settledMaterial, traceLine } from '../extension/core/coach/facts.js';
import { branchPreference, contrastFacts } from '../extension/core/coach/contrast.js';
import { rankFacts } from '../extension/core/coach/rank.js';
import { renderCoach } from '../extension/core/coach/render.js';
import { coachRegressions } from './fixtures/coach-regressions.mjs';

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

test('opening metadata is sanitized while progressive names remain readable', () => {
  const board = new Chess();
  const first = board.move('e4');
  const next = board.move('c5');
  const text = explainMoveDebug({
    label: 'book', ply: 2, uci: next.lan, fenBefore: first.after, openingName: 'Sicilian Defense: Nf3 — e4+ Variation',
  }).text;
  assert.match(text, /Sicilian Defense/);
  assert.doesNotMatch(text, /Nf3|e4|—|\s{2,}|\bundefined\b/);
  assert.equal(renderCoach({ primary: null }, { label: 'miss' }), 'There was a stronger move available.');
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
