// Browser engine pool: N single-threaded Stockfish workers, one position per worker at a time.
// Each search starts from a cleared hash, so the result for a position never depends on
// which worker ran it or in what order: more workers change the speed, not the output.
import { searchCommands, setupCommands, createCollector } from './uci.js';

const ENGINE_URL = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url).href;

class EngineWorker {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.listeners = new Set();
    this.worker.onmessage = (e) => { for (const l of [...this.listeners]) l(String(e.data)); };
  }
  send(cmd) { this.worker.postMessage(cmd); }
  waitFor(re, onLine) {
    return new Promise((resolve) => {
      const l = (line) => {
        onLine?.(line);
        if (re.test(line)) { this.listeners.delete(l); resolve(line); }
      };
      this.listeners.add(l);
    });
  }
  async init() {
    const ok = this.waitFor(/^uciok/); this.send('uci'); await ok;
    for (const c of setupCommands()) this.send(c);
    const ready = this.waitFor(/^readyok/); this.send('isready'); await ready;
  }
  async search(fen, nodes) {
    const [newGame, ...rest] = searchCommands(fen, nodes);
    this.send(newGame);
    const ready = this.waitFor(/^readyok/); this.send('isready'); await ready;
    const c = createCollector();
    const done = this.waitFor(/^bestmove/, (line) => c.feed(line));
    for (const cmd of rest) this.send(cmd);
    await done;
    return c.finish();
  }
  terminate() { this.worker.terminate(); }
}

export class EnginePool {
  constructor(size) { this.size = size; this.workers = []; this.ready = null; }

  static defaultSize() {
    const cores = navigator.hardwareConcurrency || 2;
    return Math.max(1, Math.min(cores - 1, 8));
  }

  /** Load the WASM ahead of time. Sends no game position. */
  warm() {
    if (!this.ready) {
      this.workers = Array.from({ length: this.size }, () => new EngineWorker());
      this.ready = Promise.all(this.workers.map((w) => w.init()));
    }
    return this.ready;
  }

  async evaluate(fens, onDone = () => {}, { nodes } = {}) {
    await this.warm();
    const results = new Map();
    let next = 0, done = 0;
    await Promise.all(this.workers.map(async (w) => {
      while (next < fens.length) {
        const fen = fens[next++];
        results.set(fen, await w.search(fen, nodes));
        onDone(++done);
      }
    }));
    return results;
  }

  terminate() {
    this.workers.forEach((w) => w.terminate());
    this.workers = []; this.ready = null;
  }
}
