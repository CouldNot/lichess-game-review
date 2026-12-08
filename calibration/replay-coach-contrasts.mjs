// Compare observed Chess.com choices with the local extension on controlled positions.
// Usage: node calibration/replay-coach-contrasts.mjs <cases.jsonl> [candidate-directory] [--aligned]
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Chess } from '../extension/vendor/chess.js';
import { negate } from '../extension/core/winprob.js';
import { createNodePool } from '../test/node-engine.mjs';

const args = process.argv.slice(2);
const [file, directory = '.'] = args.filter((arg) => arg !== '--aligned');
const align = args.includes('--aligned');
if (!file) throw new Error('Pass a JSONL file containing fenBefore, san, and the observed review');
const root = path.resolve(directory);
const load = (file) => import(pathToFileURL(path.join(root, file)));
const { labelPlies, classificationInput, newSacrifice, verifyMissedMates } = await load('extension/core/analyze.js');
const { CONFIG_VERSION, MATERIAL } = await load('extension/core/config.js');
const { explainMove } = await load('extension/core/explain.js');

function follow(fen, san) {
  if (!san) return null;
  const chess = new Chess(fen);
  const move = chess.move(san);
  return { uci: move.lan, fen: chess.fen(), mate: chess.isCheckmate(), draw: chess.isDraw() };
}

function observedLine(fen, sans, first) {
  if (!sans?.length) return null;
  const chess = new Chess(fen);
  const line = sans.map((san) => chess.move(san).lan);
  if (line[0] !== first) throw new Error('Observed continuation starts with a different move');
  return line;
}

const cases = (await fs.readFile(file, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
if (!cases.length) throw new Error('The input must contain at least one position');
const positions = cases.map(({ fenBefore, san, ply = 1, label }) => {
  const chess = new Chess(fenBefore);
  const legalMoves = chess.moves().length;
  const move = chess.move(san);
  const fenAfter = chess.fen();
  return {
    ply, color: move.color === 'w' ? 'white' : 'black', san: move.san, uci: move.lan,
    to: move.to, captured: Boolean(move.captured), legalMoves, book: label === 'book',
    fenBefore, fenAfter,
    terminal: chess.isCheckmate() ? 'mate' : chess.isStalemate() || chess.isInsufficientMaterial() ? 'draw' : null,
    sacrifice: chess.isGameOver() ? 0 : newSacrifice(fenBefore, fenAfter, move, MATERIAL.values[move.captured] ?? 0),
  };
});
const branches = align ? cases.map(({ bestMove, bestLine, replySan, replyLine }, i) => ({
  best: follow(positions[i].fenBefore, bestMove ?? bestLine?.[0]),
  reply: follow(positions[i].fenAfter, replySan ?? replyLine?.[0]),
})) : [];
const searchable = (branch) => branch && !branch.mate && !branch.draw ? branch.fen : null;
const fens = [...new Set(positions.flatMap((p, i) => p.book ? [] : [
  p.fenBefore, p.terminal ? null : p.fenAfter, searchable(branches[i]?.best), searchable(branches[i]?.reply),
]).filter(Boolean))];
const engine = fens.length ? await createNodePool(Math.min(fens.length, 4)) : null;
try {
  const evals = engine ? await engine.evaluate(fens) : new Map();
  const continuation = (branch, fallback) => {
    if (!branch || branch.uci === fallback?.uci) return fallback;
    const line = evals.get(branch.fen)?.[0];
    const score = branch.mate ? { mate: 1 } : branch.draw ? { cp: 0 } : line ? negate(line.score) : null;
    return { uci: branch.uci, score, pv: [branch.uci, ...(line?.pv ?? [])] };
  };
  for (const [i, position] of positions.entries()) {
    const { fenBefore, san, ...reference } = cases[i];
    if (position.book) {
      const { openingName, prevUci, prevCaptured } = reference;
      const label = 'book';
      const explanation = explainMove({ ...position, label, openingName, prevUci, prevCaptured });
      console.log(JSON.stringify({ fenBefore, san, reference, local: { version: CONFIG_VERSION, label, explanation } }));
      continue;
    }
    const [input] = await verifyMissedMates(classificationInput([position], evals), engine.evaluate);
    const { bestSan, replySan, label, explanation, tacticalError } = labelPlies([input])[0];
    const local = { version: CONFIG_VERSION, bestSan, replySan, label, explanation };
    const branch = branches[i];
    const output = { fenBefore, san, reference, local };
    if (branch && (branch.best || branch.reply)) {
      const best = continuation(branch.best, input.verifiedMissedMate ?? input.best);
      const reply = continuation(branch.reply, { uci: input.reply, score: input.replyScore, pv: input.replyPv });
      const alignedInput = { ...position, label: reference.label, keyMoment: true,
        tacticalError: Boolean(branch.reply) || (!branch.best && tacticalError),
        bestUci: best?.uci, bestScore: best?.score, bestPv: best?.pv,
        playedScore: input.played, secondScore: best?.uci === input.best?.uci ? input.second?.score : undefined,
        replyUci: reply.uci, replyScore: reply.score, replyPv: reply.pv };
      output.aligned = {
        bestSan: reference.bestMove ?? reference.bestLine?.[0] ?? bestSan,
        bestSource: branch.best ? 'chess.com' : 'local',
        replySan: reference.replySan ?? reference.replyLine?.[0] ?? replySan,
        replySource: branch.reply ? 'chess.com' : 'local',
        label: reference.label,
        explanation: explainMove(alignedInput),
      };
      const bestPv = observedLine(position.fenBefore, reference.bestLine, best?.uci);
      const replyPv = observedLine(position.fenAfter, reference.replyLine, reply.uci);
      if (bestPv || replyPv) {
        const explanation = explainMove({ ...alignedInput, bestPv: bestPv ?? best?.pv, replyPv: replyPv ?? reply.pv });
        if (bestPv) output.observedLineExplanation = explanation;
        else output.observedReplyExplanation = explanation;
      }
    }
    console.log(JSON.stringify(output));
  }
} finally {
  engine?.terminate();
}
