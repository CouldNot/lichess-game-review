// Node equivalent of extension/engine/pool.js, running the same Stockfish build as child processes.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { searchCommands, setupCommands, createCollector } from '../extension/engine/uci.js';

const require = createRequire(import.meta.url);
function startEngine(enginePath) {
  const proc = spawn(process.execPath, [enginePath], { stdio: 'pipe' });
  let buf = '';
  const listeners = new Set();
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      for (const l of [...listeners]) l(line);
    }
  });
  const send = (c) => proc.stdin.write(c + '\n');
  const waitFor = (re, onLine) => new Promise((resolve) => {
    const l = (line) => { onLine?.(line); if (re.test(line)) { listeners.delete(l); resolve(line); } };
    listeners.add(l);
  });
  return { proc, send, waitFor };
}

// Defaults match the extension; the calibration scripts can try other engines and search lengths.
export async function createNodePool(size, { flavor = 'lite-single', nodes, hashMb } = {}) {
  const enginePath = require('stockfish').findEngine(flavor);
  const engines = Array.from({ length: size }, () => startEngine(enginePath));
  await Promise.all(engines.map(async (e) => {
    const ok = e.waitFor(/^uciok/); e.send('uci'); await ok;
    setupCommands(hashMb).forEach(e.send);
    const r = e.waitFor(/^readyok/); e.send('isready'); await r;
  }));
  return {
    async evaluate(fens, onDone = () => {}, { nodes: searchNodes = nodes } = {}) {
      const results = new Map();
      let next = 0, done = 0;
      await Promise.all(engines.map(async (e) => {
        while (next < fens.length) {
          const fen = fens[next++];
          const [newGame, ...rest] = searchCommands(fen, searchNodes);
          e.send(newGame);
          const r = e.waitFor(/^readyok/); e.send('isready'); await r;
          const c = createCollector();
          const done$ = e.waitFor(/^bestmove/, (l) => c.feed(l));
          rest.forEach(e.send);
          await done$;
          results.set(fen, c.finish());
          onDone(++done);
        }
      }));
      return results;
    },
    terminate() { engines.forEach((e) => e.proc.kill()); },
  };
}
