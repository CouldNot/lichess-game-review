import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPlies as classifyWith } from '../extension/core/classify.js';
import { labelPlies } from '../extension/core/analyze.js';
import { arrowForPly } from '../extension/core/keymoments.js';
import { CLASSIFY } from '../extension/core/config.js';
import { expectedPoints } from '../extension/core/winprob.js';
import { popupCounters, countLabels } from '../extension/core/counters.js';

// These tests check the classifier's logic, so they pin the thresholds instead of using the tuned
// values in config.js (which change whenever calibration does).
const P = {
  ...CLASSIFY, winK: 0.00368208, winKPerKRating: 0, bestTolerance: 0.005, bookMaxPly: 30, blunderLoss: 2,
  great: { onlyMoveGap: 0.15, punishGap: 0.05, alreadyWonEp: 0.97 }, bucket: { equal: 0.30, winning: 0.70 },
};
const classifyPlies = (plies) => classifyWith(plies, P);

const base = { to: 'e4', captured: false, legalMoves: 20, book: false };
const ply = (o) => ({ ...base, uci: 'a2a3', best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: 0 } }, ...o });

test('expected points: curve and mate', () => {
  assert.equal(expectedPoints({ cp: 0 }), 0.5);
  assert.ok(expectedPoints({ cp: 300 }) > 0.74 && expectedPoints({ cp: 300 }) < 0.76);
  assert.equal(expectedPoints({ mate: 3 }), 1);
  assert.equal(expectedPoints({ mate: -2 }), 0);
  assert.equal(expectedPoints({ cp: 5000 }), expectedPoints({ cp: 1000 }));
});

test('loss thresholds', () => {
  const lab = (cpPlayed) => classifyPlies([ply({ uci: 'b2b3', played: { cp: cpPlayed }, playedMaterial: -3 })])[0].label;
  assert.equal(lab(0), 'best');          // within noise of the top move
  assert.equal(lab(-8), 'excellent');
  assert.equal(lab(-25), 'good');
  assert.equal(lab(-60), 'inaccuracy');
  assert.equal(lab(-150), 'mistake');
  assert.equal(lab(-300), 'blunder');
});

test('book and forced take priority', () => {
  assert.equal(classifyPlies([ply({ book: true, uci: 'b2b3', played: { cp: -300 } })])[0].label, 'book');
  assert.equal(classifyPlies([ply({ legalMoves: 1 })])[0].label, 'forced');
});

test('miss: failing to punish an error, including a missed mate', () => {
  const blunder = ply({ uci: 'b2b3', played: { cp: -300 }, playedMaterial: -3 });
  const r = classifyPlies([blunder, ply({ uci: 'b7b6', best: { uci: 'd8h4', score: { cp: 300 } }, played: { cp: 0 } })]);
  assert.deepEqual(r.map((x) => x.label), ['blunder', 'miss']);
  const mate = classifyPlies([blunder, ply({ uci: 'b7b6', best: { uci: 'd1h5', score: { mate: 1 } }, played: { cp: 0 } })]);
  assert.equal(mate[1].label, 'miss');
});

test('great: punishing an error, but never a trivial recapture', () => {
  const err = ply({ uci: 'b2b3', played: { cp: -300 }, playedMaterial: -3 }); // a blunder
  const punish = ply({ best: { uci: 'a2a3', score: { cp: 100 } }, second: { uci: 'h2h3', score: { cp: 0 } } });
  assert.equal(classifyPlies([err, punish])[1].label, 'great');
  const capture = { ...err, to: 'd5', captured: true };
  const recapture = { ...punish, to: 'd5', captured: true };
  assert.equal(classifyPlies([capture, recapture])[1].label, 'best');
});

test('great: only move that keeps the outcome', () => {
  const only = ply({ best: { uci: 'a2a3', score: { cp: 0 } }, second: { uci: 'h2h3', score: { cp: -400 } } });
  assert.equal(classifyPlies([only])[0].label, 'great');
});

test('allowing a new forced mate can be a Mistake despite a saturated evaluation', () => {
  const mistake = ply({
    uci: 'h7f6', best: { uci: 'c3e3', score: { cp: -650 } },
    fenAfter: '8/ppk3p1/5np1/1PPR4/P2N2PP/2r2PK1/8/8 w - - 2 38',
    played: { mate: -2 }, reply: 'd4e6', replyPv: ['d4e6', 'c7c8', 'd5d8'],
  });
  const unaffected = { ...mistake, played: { cp: -1500 } };
  assert.equal(classifyPlies([mistake])[0].label, 'mistake');
  const quietMate = { ...mistake, fenAfter: '7k/8/5K2/8/8/8/5Q2/8 w - - 0 1',
    reply: 'f6f7', replyPv: ['f6f7', 'h8h7', 'f2h4'] };
  assert.equal(classifyPlies([quietMate])[0].label, 'mistake');
  assert.equal(classifyPlies([unaffected])[0].label, 'inaccuracy');
});

test('a severe evaluation can mask giving away an entire piece', () => {
  const position = ply({
    ply: 70, color: 'black', uci: 'g6g7', san: 'Qg7', to: 'g7',
    fenBefore: '4r3/1k6/1p4q1/2pP4/2P5/2Pnp1BP/4Q1PK/5R2 b - - 3 35',
    fenAfter: '4r3/1k4q1/1p6/2pP4/2P5/2Pnp1BP/4Q1PK/5R2 w - - 4 36',
    best: { uci: 'd3e5', score: { cp: -580 }, pv: ['d3e5', 'f1a1'] },
    played: { cp: -836 }, playedMaterial: -3, deepMaterial: -3,
    reply: 'e2d3', replyPv: ['e2d3', 'b7c8'],
  });
  const [result] = labelPlies([position]);
  assert.equal(result.label, 'mistake');
  assert.deepEqual(arrowForPly(result), { from: 'e2', to: 'd3', color: 'blue' });
  const [stillHanging] = labelPlies([{ ...position, best: { ...position.best, uci: 'g6f6', pv: ['g6f6', 'e2d3'] } }]);
  assert.equal(stillHanging.label, 'inaccuracy');
});

test('a net pawn loss through a defended capture can still use the better-move arrow', () => {
  const [result] = labelPlies([ply({
    ply: 11, color: 'white', uci: 'b1a3', san: 'Na3', to: 'a3',
    fenBefore: 'r1b1k1nr/pp1pppbp/1qn3p1/1Bp5/3PP3/2P2N2/PP3PPP/RNBQK2R w KQkq - 1 6',
    fenAfter: 'r1b1k1nr/pp1pppbp/1qn3p1/1Bp5/3PP3/N1P2N2/PP3PPP/R1BQK2R b KQkq - 2 6',
    best: { uci: 'b5a4', score: { cp: 67 }, pv: ['b5a4', 'c5d4'] },
    played: { cp: -55 }, playedMaterial: -1, deepMaterial: -1,
    reply: 'c5d4', replyPv: ['c5d4', 'c3d4', 'c6d4'],
  })]);
  assert.equal(result.label, 'mistake');
  assert.deepEqual(arrowForPly(result), { from: 'b5', to: 'a4', color: 'green' });
});

test('popup shows first three non-zero positive categories', () => {
  const counts = countLabels(['best', 'best', 'great', 'excellent', 'book', 'blunder']);
  assert.deepEqual(popupCounters(counts), [
    { label: 'great', count: 1 }, { label: 'best', count: 2 }, { label: 'excellent', count: 1 },
  ]);
  assert.deepEqual(popupCounters(countLabels(['blunder'])), []);
});

test('popup supports highlights and mistakes display modes', () => {
  const wild = countLabels(['brilliant', 'best', 'best', 'blunder', 'blunder', 'mistake', 'mistake', 'mistake']);
  assert.deepEqual(popupCounters(wild, 'highlights'), [
    { label: 'brilliant', count: 1 }, { label: 'blunder', count: 2 }, { label: 'mistake', count: 3 },
  ]);
  const clean = countLabels(['great', 'best', 'best', 'excellent']);
  assert.deepEqual(popupCounters(clean, 'highlights'), [
    { label: 'great', count: 1 }, { label: 'best', count: 2 }, { label: 'excellent', count: 1 },
  ]);
  assert.deepEqual(popupCounters(wild, 'mistakes'), [
    { label: 'blunder', count: 2 }, { label: 'mistake', count: 3 },
  ]);
  assert.deepEqual(popupCounters(clean, 'mistakes'), []);
});

test('2-move rook skewer after opponent error stays Blunder (not Miss) and explains skewer', () => {
  const fenBefore = '2k4r/pRp2pp1/3r1p2/8/2P2n2/8/P3P1BP/1R5K b - - 0 27';
  const fenAfter = '2k4r/pRp2pp1/3r1p2/8/2P5/8/P3n1BP/1R5K w - - 0 28';
  const res = labelPlies([
    {
      ply: 53, color: 'white', san: 'Rgb1', uci: 'g1b1', to: 'b1', captured: false, legalMoves: 20, book: false,
      best: { uci: 'b7b8', score: { cp: 490 }, pv: ['b7b8'] },
      played: { cp: 0 }, playedMaterial: 0, deepMaterial: 0,
    },
    {
      ply: 54, color: 'black', san: 'Nxe2', uci: 'f4e2', to: 'e2', captured: true, legalMoves: 20, book: false,
      fenBefore, fenAfter,
      best: { uci: 'd6b6', score: { cp: 0 }, pv: ['d6b6'] },
      played: { cp: -780 }, playedMaterial: 0, deepMaterial: -4,
      reply: 'b7b8', replyScore: { cp: 780 }, replyPv: ['b7b8', 'c8d7', 'b8h8'],
    },
  ]);
  assert.equal(res[1].label, 'blunder');
  assert.equal(res[1].tacticalError, true);
  assert.match(res[1].explanation, /skewer/i);
});
