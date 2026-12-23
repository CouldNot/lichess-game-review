// Engine host. Accepts work only from the service worker, and refuses unfinished games
// even if asked (fair-play gate, enforced here as well as in the service worker).
import { analyzeGame, evaluateVariationMove } from './core/analyze.js';
import { FINISHED_STATUSES } from './core/config.js';
import { chessComRating } from './core/rating.js';
import { EnginePool } from './engine/pool.js';

const IDLE_MS = 60_000;
const MAX_FEN_CACHE = 1500;
let pool = null;
let idleTimer = null;
let bookPromise = null;
let queue = Promise.resolve();
const fenCache = new Map();

function cachedEvaluate(fens, onDone, options) {
  const missing = fens.filter((f) => !fenCache.has(f));
  const cachedCount = fens.length - missing.length;
  if (!missing.length) {
    onDone?.(fens.length);
    const out = new Map();
    for (const f of fens) out.set(f, fenCache.get(f));
    return Promise.resolve(out);
  }
  return getPool().evaluate(missing, (n) => onDone?.(cachedCount + n), options).then((fresh) => {
    for (const [f, lines] of fresh) {
      if (fenCache.size >= MAX_FEN_CACHE) fenCache.delete(fenCache.keys().next().value);
      fenCache.set(f, lines);
    }
    const out = new Map();
    for (const f of fens) out.set(f, fenCache.get(f) ?? fresh.get(f));
    return out;
  });
}

const loadBook = () => (bookPromise ??= fetch('data/book.json').then((r) => r.json()));

function getPool() {
  clearTimeout(idleTimer);
  pool ??= new EnginePool(EnginePool.defaultSize());
  return pool;
}
function scheduleIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { pool?.terminate(); pool = null; }, IDLE_MS);
}
const send = (msg) => chrome.runtime.sendMessage({ target: 'background', ...msg });

async function run({ jobId, game }) {
  if (!FINISHED_STATUSES.has(game.status)) return send({ type: 'error', jobId, reason: 'in-progress' });
  try {
    const started = performance.now();
    const review = await analyzeGame({
      sans: game.moves.split(' '),
      book: await loadBook(),
      ratings: { white: chessComRating(game.ratings?.white, game.speed), black: chessComRating(game.ratings?.black, game.speed) },
      openingName: game.opening ?? null,
      evaluate: (fens, onDone, options) => cachedEvaluate(fens, onDone, options),
      onProgress: (done, total) => send({ type: 'progress', jobId, done, total }),
      lazyExplanations: true,
      verifyDeep: false,
    });
    review.ms = Math.round(performance.now() - started);
    review.workers = pool?.size;
    send({ type: 'result', jobId, review });
  } catch (e) {
    send({ type: 'error', jobId, reason: 'engine', detail: String(e) });
  } finally {
    scheduleIdle();
  }
}

async function runVariation({ reqId, sans, ratings }) {
  try {
    const ply = await evaluateVariationMove({
      sans,
      book: await loadBook(),
      ratings: ratings || {},
      lazyExplanations: true,
      evaluate: (fens, onDone, options) => cachedEvaluate(fens, onDone, options),
    });
    send({ type: 'variation-result', reqId, ply });
  } catch (e) {
    send({ type: 'variation-result', reqId, ply: null, detail: String(e) });
  } finally {
    scheduleIdle();
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.target !== 'offscreen' || sender.url !== chrome.runtime.getURL('background.js')) return;
  if (msg.type === 'warm') { getPool().warm(); scheduleIdle(); }
  if (msg.type === 'analyze') queue = queue.then(() => run(msg));
  if (msg.type === 'variation') queue = queue.then(() => runVariation(msg));
});
