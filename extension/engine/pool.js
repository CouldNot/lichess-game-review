// Browser engine pool: N single-threaded Stockfish workers, one position per worker at a time.
// Each search starts from a cleared hash, so the result for a position never depends on
// which worker ran it or in what order: more workers change the speed, not the output.
import { searchCommands, setupCommands, createCollector } from './uci.js';

const ENGINE_URL = new URL('../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url).href;
const COMMAND_TIMEOUT_MS = 60_000;

class EngineError extends Error {}

class EngineWorker {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.pending = null;
    this.failure = null;
    this.worker.onmessage = (e) => this.pending?.onLine(String(e.data));
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.terminate(new EngineError(e.message || 'Stockfish worker crashed'));
    };
    this.worker.onmessageerror = () => this.terminate(new EngineError('Stockfish message could not be read'));
  }

  request(commands, expected, collect) {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer);
        this.pending = null;
      };
      const timer = setTimeout(() => {
        this.terminate(new EngineError(`Stockfish timed out waiting for ${expected}`));
      }, COMMAND_TIMEOUT_MS);
      this.pending = {
        onLine: (line) => {
          collect?.(line);
          if (expected.test(line)) {
            finish();
            resolve(line);
          }
        },
        reject: (error) => { finish(); reject(error); },
      };
      try {
        for (const cmd of commands) this.worker.postMessage(cmd);
      } catch (error) {
        this.terminate(new EngineError(`Could not send command to Stockfish: ${error}`));
      }
    });
  }

  async init() {
    await this.request(['uci'], /^uciok/);
    await this.request([...setupCommands(), 'isready'], /^readyok/);
  }

  async search(fen, nodes) {
    const [newGame, ...rest] = searchCommands(fen, nodes);
    await this.request([newGame, 'isready'], /^readyok/);
    const collector = createCollector();
    await this.request(rest, /^bestmove/, (line) => collector.feed(line));
    return collector.finish();
  }

  terminate(error = new EngineError('Stockfish worker terminated')) {
    if (this.failure) return;
    this.failure = error;
    this.worker.terminate();
    this.pending?.reject(error);
  }
}

export class EnginePool {
  constructor(size) { this.size = size; this.workers = []; }

  static defaultSize() {
    const cores = navigator.hardwareConcurrency || 2;
    const memory = navigator.deviceMemory;
    // deviceMemory is an approximate RAM bucket in GB. Keep room for Chrome and Lichess.
    const memoryLimit = memory ? Math.max(1, Math.floor(memory / 2)) : 2;
    return Math.max(1, Math.min(cores - 1, memoryLimit, 4));
  }

  async warm() {
    while (this.workers.length < this.size) {
      let worker;
      try {
        worker = new EngineWorker();
      } catch (error) {
        throw new EngineError(`Could not create Stockfish worker: ${error}`);
      }
      this.workers.push(worker);
      await worker.init();
    }
  }

  async evaluate(fens, onDone = () => {}, { nodes } = {}) {
    const results = new Map();
    const completed = new Set();

    // Retain finished positions if a worker fails, then retry the rest with one worker.
    for (;;) {
      const remaining = fens.map((fen, index) => ({ fen, index })).filter(({ index }) => !completed.has(index));
      if (!remaining.length) return results;

      let next = 0;
      let tasks = [];
      try {
        await this.warm();
        tasks = this.workers.map(async (worker) => {
          while (next < remaining.length) {
            const { fen, index } = remaining[next++];
            results.set(fen, await worker.search(fen, nodes));
            completed.add(index);
            onDone(completed.size);
          }
        });
        await Promise.all(tasks);
        return results;
      } catch (error) {
        this.terminate();
        await Promise.allSettled(tasks);
        if (!(error instanceof EngineError) || this.size === 1) throw error;
        this.size = 1;
      }
    }
  }

  terminate() {
    this.workers.forEach((worker) => worker.terminate());
    this.workers = [];
  }
}
