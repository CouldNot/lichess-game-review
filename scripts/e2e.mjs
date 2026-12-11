// End-to-end test: real extension in Chromium against a stand-in lichess.org (page + API),
// since the test environment cannot reach lichess. Scenarios:
//   1. your game ends -> card appears, counters match the reference
//   2. same game reopened later -> "Game summary" pill -> cached result
//   3. someone else's game -> no card, no analysis
//   4. API still says "started" -> engine never runs
//   5. hypothetical moves after a timeout use live variation analysis
// Usage: node scripts/e2e.mjs [--screenshot out.png]
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Playwright is not a dependency: use a global install (npm i -g playwright && npx playwright install chromium).
const { chromium } = createRequire(import.meta.url)('playwright');

const root = new URL('..', import.meta.url).pathname;
const extPath = join(root, 'extension');
const fixture = JSON.parse(readFileSync(join(root, 'test/fixtures/reference-game.json'), 'utf8'));

// The tiles the card should show for the reference game (you are Black): the same analysis run in
// Node, with the same lichess-to-chess.com rating conversion the extension applies.
const { analyzeGame } = await import('../extension/core/analyze.js');
const { chessComRating } = await import('../extension/core/rating.js');
const { createNodePool } = await import('../test/node-engine.mjs');
const GLYPH = { brilliant: '!!', great: '!', best: '★', excellent: '✓', good: '✓', book: '≡' };
const NAME = (l) => l[0].toUpperCase() + l.slice(1);
const expectedTiles = await (async () => {
  const pool = await createNodePool(4);
  try {
    const book = JSON.parse(readFileSync(join(root, 'extension/data/book.json'), 'utf8'));
    const ratings = { white: chessComRating(fixture.players.white.rating, fixture.speed), black: chessComRating(fixture.players.black.rating, fixture.speed) };
    const r = await analyzeGame({ sans: fixture.moves.split(' '), book, evaluate: pool.evaluate, ratings });
    return r.summary.black.popup.map((c) => `${GLYPH[c.label]} ${c.count} ${NAME(c.label)}`);
  } finally { pool.terminate(); }
})();
const shotArg = process.argv.indexOf('--screenshot');
const shotPath = shotArg > 0 ? process.argv[shotArg + 1] : null;

const games = {
  refgame1: { ...fixture },                                  // finished, yours (black)
  othergm1: { ...fixture, id: 'othergm1', players: { white: { user: { id: 'alice', name: 'alice' }, rating: 1500 }, black: { user: { id: 'bob', name: 'bob' }, rating: 1500 } } },
  livegam1: { ...fixture, id: 'livegam1', status: 'started', winner: undefined },
  postgame: { ...fixture, id: 'postgame', moves: 'e4 e5' },
  // an imported game: players have names but no lichess accounts
  legalmat: { id: 'legalmat', status: 'mate', variant: 'standard', rated: false, winner: 'white', source: 'import',
    players: { white: { name: 'Legal' }, black: { name: 'Saint Brie' } },
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#' },
};
const apiCalls = [];

function page(user, { endsAfterMs, finished, analysis, reviewMoves }) {
  return `<!DOCTYPE html><html><head><title>stand-in lichess</title></head>
  <body data-user="${user}" class="${endsAfterMs != null ? 'playing' : ''}" style="margin:0;background:#161512;font-family:sans-serif">
  <main style="display:flex;gap:24px;padding:24px">
    <div class="round__app__board"><cg-wrap class="cg-wrap" style="display:block;width:560px;height:560px;
      background:repeating-conic-gradient(#b58863 0 25%,#f0d9b5 0 50%) 0 0/140px 140px">
      <cg-board style="display:block;width:100%;height:100%"></cg-board></cg-wrap></div>
    <div class="round__app" style="color:#bababa;width:280px">
      <a href="/@/mhdkh121">mhdkh121</a> vs <a href="/@/woozywazit">woozywazit</a>
      <div class="moves"></div>
      ${finished ? '<div class="result-wrap"><p class="result">0-1</p></div>' : ''}
    </div>
    ${reviewMoves ? '<aside class="analyse__tools"><div class="tview2"><move>e4</move><move>e5</move></div></aside>' : ''}
  </main>
  <script>
    ${reviewMoves ? `const tree = document.querySelector('.tview2');
    tree.addEventListener('click', (event) => {
      const move = event.target.closest('move');
      if (!move) return;
      tree.querySelector('.active')?.classList.remove('active');
      move.classList.add('active');
    });` : ''}
    ${analysis ? `setTimeout(() => {
      // lichess's analysis page renders its result line by script after load
      document.querySelector('.round__app').insertAdjacentHTML('beforeend',
        '<div class="result">1-0</div><div class="status">Checkmate • White is victorious</div>');
    }, 400);` : ''}
    ${endsAfterMs != null ? `setTimeout(() => {
      const r = document.createElement('div'); r.className = 'result-wrap'; r.innerHTML = '<p class="result">0-1</p>';
      document.querySelector('.round__app').append(r);
      const c = document.createElement('div'); c.className = 'rcontrols'; document.querySelector('.round__app').append(c);
    }, ${endsAfterMs});` : ''}
  </script></body></html>`;
}

let pageMode = {};
const userDataDir = mkdtempSync(join(tmpdir(), 'lgr-e2e-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1000, height: 640 },
  deviceScaleFactor: shotPath ? 2 : 1,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
await context.route('https://lichess.org/**', (route) => {
  const url = new URL(route.request().url());
  const api = url.pathname.match(/^\/game\/export\/(\w{8})$/);
  if (api) {
    apiCalls.push(api[1]);
    const g = games[api[1]];
    return g ? route.fulfill({ json: g }) : route.fulfill({ status: 404, body: 'not found' });
  }
  return route.fulfill({ contentType: 'text/html', body: page(pageMode.user, pageMode) });
});

let sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const engineMessages = [];
sw.on('console', (m) => engineMessages.push(m.text()));

const results = [];
async function scenario(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); }
  catch (e) { results.push(`FAIL ${name}\n     ${e.message.split('\n')[0]}`); }
}

const tab = await context.newPage();
const tileText = () => tab.locator('#lgr-card-host .tile').allInnerTexts();

await scenario('your game ends -> card with counters', async () => {
  pageMode = { user: 'woozywazit', endsAfterMs: 1000 };
  await tab.goto('https://lichess.org/game/refgame1abcd');
  await tab.locator('#lgr-card-host .title').waitFor({ timeout: 10000 });
  const ended = Date.now();
  await tab.locator('#lgr-card-host .tile').first().waitFor({ timeout: 60000 });
  const secs = ((Date.now() - ended) / 1000).toFixed(1);
  assert.equal(await tab.locator('#lgr-card-host .title').innerText(), 'You won!');
  assert.equal(await tab.locator('#lgr-card-host .subtitle').innerText(), 'On time');
  assert.equal((await tab.locator('#lgr-card-host .rating .value').innerText()), '1560');
  const tiles = (await tileText()).map((t) => t.replace(/\s+/g, ' ').trim());
  assert.deepEqual(tiles, expectedTiles);
  results.push(`     counters appeared ${secs}s after the card (analysis incl. engine start)`);
  if (shotPath) await tab.screenshot({ path: shotPath });
});

await scenario('finished game reopened -> pill -> cached result', async () => {
  pageMode = { user: 'woozywazit', finished: true };
  await tab.goto('https://lichess.org/game/refgame1/black');
  await tab.getByRole('button', { name: /Game summary/ }).click();
  await tab.locator('#lgr-card-host .tile').first().waitFor({ timeout: 3000 });
  assert.equal((await tileText()).length, 3);
});

await scenario("someone else's game -> nothing", async () => {
  pageMode = { user: 'woozywazit', endsAfterMs: 500 };
  const before = apiCalls.length;
  await tab.goto('https://lichess.org/game/othergm1');
  await tab.waitForTimeout(3000);
  assert.equal(await tab.locator('#lgr-card-host .card:not([hidden])').count(), 0);
  assert.ok(apiCalls.length - before <= 1, 'at most one API check');
});

await scenario('API still reports "started" -> engine never runs', async () => {
  pageMode = { user: 'woozywazit', endsAfterMs: 500 };
  await tab.goto('https://lichess.org/game/livegam1abcd');
  await tab.waitForTimeout(7000);
  assert.equal(await tab.locator('#lgr-card-host .card:not([hidden])').count(), 0);
  const calls = apiCalls.filter((c) => c === 'livegam1').length;
  assert.equal(calls, 5, `expected 5 retries, got ${calls}`);
});

await scenario('continuations and branches after a timeout get classifications', async () => {
  pageMode = { user: 'woozywazit', finished: true, reviewMoves: true };
  await tab.goto('https://lichess.org/game/postgame/black');
  await tab.getByRole('button', { name: 'Game Review' }).click();
  await tab.locator('[data-tab="review"]').click();
  const coachMove = tab.locator('#lgr-review-bar-host .coach-move');
  const returnToGame = tab.getByRole('button', { name: 'Return to game' });
  const mainMoves = tab.locator('.tview2 > move');
  await mainMoves.nth(1).click();
  const waitForLabel = (expected) => tab.waitForFunction((labels) => labels.includes(document
    .querySelector('#lgr-review-bar-host').shadowRoot.querySelector('.coach-move').textContent), expected);
  await waitForLabel(['Book']);
  const annotations = tab.locator('#lgr-board-overlay-host .coach-visuals line');
  assert.equal(await annotations.count(), 0);

  await tab.locator('.tview2').evaluate((tree) => {
    tree.insertAdjacentHTML('beforeend',
      '<move>Nf3</move><move>Ke7</move><lines><line><index>2...</index><move>Nc6</move><index>3.</index><move>g3</move></line></lines>');
  });
  await mainMoves.nth(2).click();
  await returnToGame.waitFor({ timeout: 5000 });
  await waitForLabel(['Book']);
  assert.equal(await annotations.count(), 0);
  await mainMoves.nth(3).click();
  await waitForLabel(['Inaccuracy', 'Mistake', 'Miss', 'Blunder']);
  await tab.locator('.tview2 line move').nth(0).click();
  await waitForLabel(['Book']);
  await tab.locator('.tview2 line move').nth(1).click();
  await annotations.first().waitFor({ timeout: 5000 });
  assert.equal(await annotations.first().getAttribute('data-kind'), 'preview');
  assert.equal(await annotations.first().getAttribute('stroke-width'), '2.1');
  assert.equal(await annotations.first().getAttribute('stroke-dasharray'), null);
  const whiteX = Number(await annotations.first().getAttribute('x1'));
  await tab.locator('.cg-wrap').evaluate((board) => board.classList.add('orientation-black'));
  await tab.waitForFunction((x) => Number(document.querySelector('#lgr-board-overlay-host').shadowRoot
    .querySelector('.coach-visuals line')?.getAttribute('x1')) === 100 - x, whiteX);
  await returnToGame.click();
  assert.equal(await tab.locator('.tview2 move.active').innerText(), 'e5');
  assert.equal(await coachMove.innerText(), 'Book');
  assert.equal(await returnToGame.isVisible(), false);
});

await scenario('test mode: imported game -> summary with a Brilliant', async () => {
  await sw.evaluate(() => chrome.storage.local.set({ testMode: true }));
  pageMode = { user: 'woozywazit', analysis: true };
  await tab.goto('https://lichess.org/game/legalmat/white');
  await tab.getByRole('button', { name: /Game summary/ }).click();
  await tab.locator('#lgr-card-host .tile').first().waitFor({ timeout: 30000 });
  assert.equal(await tab.locator('#lgr-card-host .title').innerText(), 'White won');
  const tiles = (await tileText()).map((t) => t.replace(/\s+/g, ' ').trim());
  assert.ok(tiles[0].endsWith('Brilliant'), tiles.join(' | '));
  results.push(`     tiles: ${tiles.join(' | ')}`);
  if (shotPath) await tab.screenshot({ path: shotPath.replace(/\.png$/, '-brilliant.png') });
  await sw.evaluate(() => chrome.storage.local.remove('testMode'));
});

console.log(results.join('\n'));
await context.close();
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
