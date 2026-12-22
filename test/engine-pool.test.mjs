import test from 'node:test';
import assert from 'node:assert/strict';
import { EnginePool } from '../extension/engine/pool.js';

function mockWorkers(t, { failStartup, failSearch, stall } = {}) {
  const instances = [];
  class MockWorker {
    constructor() {
      this.id = instances.length;
      instances.push(this);
    }
    postMessage(command) {
      if (command.startsWith('position fen ')) this.fen = command.slice(13);
      queueMicrotask(() => {
        if (this.terminated) return;
        if (command === 'uci') {
          if (failStartup?.(this.id)) this.crash();
          else if (!stall) this.onmessage({ data: 'uciok' });
        } else if (command === 'isready') {
          this.onmessage({ data: 'readyok' });
        } else if (command.startsWith('go ')) {
          if (failSearch?.(this.id, this.fen)) this.crash();
          else {
            this.onmessage({ data: 'info depth 4 multipv 1 score cp 12 pv e2e4' });
            this.onmessage({ data: 'bestmove e2e4' });
          }
        }
      });
    }
    crash() { this.onerror({ message: 'simulated worker crash', preventDefault() {} }); }
    terminate() { this.terminated = true; }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { value: MockWorker, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'Worker', original);
    else delete globalThis.Worker;
  });
  return instances;
}

test('pool size respects reported memory and CPU capacity', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => Object.defineProperty(globalThis, 'navigator', original));
  for (const [cores, memory, expected] of [[16, 2, 1], [16, 4, 2], [16, 8, 4], [2, 8, 1], [16, undefined, 2]]) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { hardwareConcurrency: cores, deviceMemory: memory }, configurable: true,
    });
    assert.equal(EnginePool.defaultSize(), expected);
  }
});

test('partially initialized pool is released before retrying with one worker', async (t) => {
  const workers = mockWorkers(t, { failStartup: (id) => id === 1 });
  const pool = new EnginePool(3);
  t.after(() => pool.terminate());
  const result = await pool.evaluate(['first', 'second']);
  assert.equal(result.size, 2);
  assert.equal(pool.size, 1);
  assert.equal(workers.length, 3);
  assert.ok(workers[0].terminated && workers[1].terminated);
  assert.equal(workers[2].terminated, undefined);
});

test('mid-review crash retries unfinished positions and preserves progress', async (t) => {
  const workers = mockWorkers(t, { failSearch: (id) => id === 1 });
  const pool = new EnginePool(2);
  t.after(() => pool.terminate());
  const progress = [];
  const result = await pool.evaluate(['first', 'second', 'third'], (done) => progress.push(done));
  assert.equal(pool.size, 1);
  assert.equal(result.size, 3);
  assert.deepEqual(progress, [1, 2, 3]);
  for (const lines of result.values()) assert.equal(lines[0].uci, 'e2e4');
  assert.ok(workers[0].terminated && workers[1].terminated);
});

test('single-worker failure rejects and a subsequent review can start a fresh worker', async (t) => {
  const workers = mockWorkers(t, { failStartup: (id) => id === 0 });
  const pool = new EnginePool(1);
  t.after(() => pool.terminate());
  await assert.rejects(pool.evaluate(['first']), /simulated worker crash/);
  assert.ok(workers[0].terminated);
  assert.equal((await pool.evaluate(['first'])).size, 1);
});

test('a nonresponsive worker times out and is released', async (t) => {
  const workers = mockWorkers(t, { stall: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pool = new EnginePool(1);
  const evaluation = pool.evaluate(['first']);
  t.mock.timers.tick(60_000);
  await assert.rejects(evaluation, /timed out waiting for/);
  assert.ok(workers[0].terminated);
});
