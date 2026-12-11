// Service worker: talks to lichess's API, enforces "own finished games only", caches results,
// and relays work to the offscreen document that hosts the engine.
import { FINISHED_STATUSES, CONFIG_VERSION } from './core/config.js';
import { explainMoveDebug } from './core/explain.js';

const OFFSCREEN_URL = 'offscreen.html';
// Step-by-step logging, off by default: chrome.storage.local.set({ debug: true }) in this console.
let debug = false;
chrome.storage.local.get('debug').then((r) => { debug = Boolean(r.debug); });
chrome.storage.onChanged.addListener((c) => { if ('debug' in c) debug = Boolean(c.debug.newValue); });
const log = (...a) => { if (debug) console.info('[lichess-game-review]', ...a); };
const jobs = new Map(); // jobId -> port
const varReqs = new Map(); // reqId -> sendResponse
let creatingOffscreen = null;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts.length) return;
  creatingOffscreen ??= chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['WORKERS'],
    justification: 'Runs the Stockfish chess engine to review finished games.',
  }).finally(() => { creatingOffscreen = null; });
  await creatingOffscreen;
}

class ReviewError extends Error {}

async function fetchGame(gameId) {
  const res = await fetch(`https://lichess.org/game/export/${gameId}?moves=true&clocks=false&evals=false&opening=true`, {
    headers: { Accept: 'application/json' },
  });
  if (res.status === 429) throw new ReviewError('rate-limited');
  if (res.status === 404) throw new ReviewError('not-found');
  if (!res.ok) throw new ReviewError('lichess-error');
  return res.json();
}

/**
 * Own, finished, standard games only. In test mode (chrome.storage.local.testMode) any
 * finished standard game is allowed, seen from `colorHint` (the URL's /white or /black).
 * Games in progress are refused either way.
 */
function eligibility(game, user, { testMode = false, colorHint = null } = {}) {
  const id = (c) => game.players?.[c]?.user?.id;
  let color = id('white') === user ? 'white' : id('black') === user ? 'black' : null;
  const spectating = !color && testMode;
  if (spectating) color = colorHint || 'white';
  if (!color) return { ok: false, reason: 'not-your-game' };
  if (game.status === 'aborted') return { ok: false, reason: 'aborted' };
  if (!FINISHED_STATUSES.has(game.status)) return { ok: false, reason: 'in-progress' };
  if (game.variant !== 'standard' || game.initialFen) return { ok: false, reason: 'not-standard' };
  if (!game.moves) return { ok: false, reason: 'no-moves' };
  return { ok: true, color, spectating };
}

function meta(game, color, spectating) {
  const p = (c) => ({ name: game.players[c].user?.name ?? game.players[c].name, rating: game.players[c].rating, ratingDiff: game.players[c].ratingDiff });
  return { gameId: game.id, color, spectating, status: game.status, winner: game.winner ?? null, rated: game.rated, white: p('white'), black: p('black') };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function handleReview(port, { gameId, user, justEnded, colorHint }) {
  const { testMode } = await chrome.storage.local.get('testMode');
  // Right after the board shows a result, the API can briefly still report the game as started.
  let game, el;
  for (let attempt = 0; attempt < (justEnded ? 5 : 1); attempt++) {
    if (attempt) await sleep(1000);
    game = await fetchGame(gameId);
    el = eligibility(game, user, { testMode: Boolean(testMode), colorHint });
    log('game', gameId, 'status', game.status, 'players', game.players?.white?.user?.id, game.players?.black?.user?.id, '->', el);
    if (el.ok || el.reason !== 'in-progress') break;
  }
  if (!el.ok) return port.postMessage({ type: 'ineligible', reason: el.reason });
  port.postMessage({ type: 'meta', meta: meta(game, el.color, el.spectating) });

  const key = `review:${gameId}:${CONFIG_VERSION}`;
  const cached = (await chrome.storage.local.get(key))[key];
  if (cached) return port.postMessage({ type: 'result', review: cached });

  await ensureOffscreen();
  const jobId = crypto.randomUUID();
  jobs.set(jobId, { port, key });
  port.onDisconnect.addListener(() => { const j = jobs.get(jobId); if (j) j.port = null; });
  chrome.runtime.sendMessage({ target: 'offscreen', type: 'analyze', jobId, game: { id: game.id, status: game.status, moves: game.moves, speed: game.speed, opening: game.opening?.name ?? null, ratings: { white: game.players.white?.rating, black: game.players.black?.rating } } });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'review' || !port.sender?.tab) return;
  port.onMessage.addListener(async (msg) => {
    try {
      if (msg.type === 'warm') {
        await ensureOffscreen();
        chrome.runtime.sendMessage({ target: 'offscreen', type: 'warm' });
      } else if (msg.type === 'review') {
        await handleReview(port, msg);
      }
    } catch (e) {
      console.warn('[lichess-game-review] error handling', msg.type, e);
      try { port.postMessage({ type: 'error', reason: e instanceof ReviewError ? e.message : 'unexpected', detail: String(e) }); } catch {}
    }
  });
});

// Messages from content scripts (on-demand coach explanation / live variation) and offscreen document.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'explain' && sender.tab && msg.args) {
    try {
      const res = explainMoveDebug(msg.args, { includeVisuals: true });
      sendResponse({ text: res.text, branch: res.primary?.branch ?? null, visuals: res.visuals, bestPreview: res.bestPreview });
    } catch { sendResponse({ text: '', branch: null }); }
    return;
  }
  if (msg.type === 'variation' && sender.tab && Array.isArray(msg.sans) && msg.sans.length) {
    const reqId = crypto.randomUUID();
    varReqs.set(reqId, sendResponse);
    ensureOffscreen().then(() => {
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'variation', reqId, sans: msg.sans, ratings: msg.ratings || {} });
    }).catch(() => {
      varReqs.delete(reqId);
      try { sendResponse({ ply: null }); } catch {}
    });
    return true;
  }
  if (msg.target !== 'background' || sender.url !== chrome.runtime.getURL(OFFSCREEN_URL)) return;
  if (msg.type === 'variation-result') {
    const respond = varReqs.get(msg.reqId);
    varReqs.delete(msg.reqId);
    if (respond) { try { respond({ ply: msg.ply || null }); } catch {} }
    return;
  }
  const job = jobs.get(msg.jobId);
  if (msg.type !== 'progress') log('offscreen ->', msg.type, msg.reason ?? '', msg.detail ?? '');
  if (!job) return;
  if (msg.type === 'result') {
    chrome.storage.local.set({ [job.key]: msg.review });
    jobs.delete(msg.jobId);
  } else if (msg.type === 'error') {
    jobs.delete(msg.jobId);
  }
  try { job.port?.postMessage(msg); } catch {}
});
