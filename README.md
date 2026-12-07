# Lichess Game Review

A Chrome extension that shows a chess.com-style summary card after your lichess games: the result, your new rating, and three move-quality counters (e.g. **Great 1 · Best 5 · Excellent 1**). All analysis runs on your computer with Stockfish. No server is involved.

![Popup card](docs/popup.png)

This extension adds a post-game summary popup and an in-page Game Review (Summary tab with Accuracy % & count table, interactive eval graph, 4-color board arrows, move-quality icons, and Key Moment fast-forward) directly over Lichess's Analysis Board. See [BENCHMARKS.md](BENCHMARKS.md) for calibration methodology and accuracy vs. chess.com, and [PLAN.md](PLAN.md) for architecture notes.

## Install (developer mode)

```bash
npm install
npm run build        # copies Stockfish and chess.js into extension/vendor
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the `extension/` folder.

Play a game on lichess while logged in. When it ends, the card appears over the board. On a page for one of your finished games, a **★ Game summary** button in the bottom-right corner opens the same card.

## How it works

1. **content.js** runs on lichess.org. On your game page it watches for the result to appear. It reads your username from `<body data-user>`.
2. **background.js** (service worker) fetches the game from `https://lichess.org/game/export/{id}`. It only continues if the game is **finished**, **yours** and **standard chess**. It also caches results.
3. **offscreen.js** hosts a pool of Stockfish 19 lite WASM workers (one per core, minus one). It refuses unfinished games too.
4. **core/** holds the pure, deterministic logic: win-probability curve, move classification, book lookup and popup counters. Every tunable number is in `core/config.js`.

Each position is searched single-threaded from a cleared hash with a fixed node budget. The same game therefore always gets the same counters, however many cores the machine has.

**Fair play:** the engine never runs while a game is in progress. While you play, the extension only loads the engine (no position is sent), so analysis can start the moment the game ends.

## Debugging

Logging is off by default. To turn it on:
1. Open `chrome://extensions` and click **service worker** under Lichess Game Review.
2. In that console, run `chrome.storage.local.set({ debug: true })`.
3. Reload the lichess tab. Each step is logged as `[lichess-game-review] …` in the tab's console and the service-worker console.

Turn it off again with `chrome.storage.local.set({ debug: false })`.

## Test mode

Brilliant moves are rare, so test mode lets the **★ Game summary** button work on *any* finished standard lichess game, including imported ones. Games in progress are still refused.

1. Turn it on in the extension's service-worker console (`chrome://extensions`, then **service worker**):
   `chrome.storage.local.set({ testMode: true })`
2. Import a game at <https://lichess.org/paste>, for example Legal's Trap, where 5.Nxe5!! is Brilliant:
   `1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0`
3. Open the imported game and click **★ Game summary**. Add `/black` to the URL to see Black's moves.

Turn it off with `chrome.storage.local.remove('testMode')`.

## Tests

```bash
npm test                      # unit tests + real-engine test on the reference game (a few seconds)
node scripts/review-game.mjs test/fixtures/reference-game.json   # per-move labels vs chess.com
npm run e2e                   # extension in real Chromium vs a stand-in lichess (needs Playwright installed globally)
```

`npm run build:book` regenerates `extension/data/book.json` from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).

## Before publishing

The extension icon (`extension/icons/icon.svg` and the PNGs made from it) appears to be chess.com's "Best move" artwork. It's fine for personal use, but replace it with original art before publishing to the Chrome Web Store. The earlier original icon is kept as `extension/icons/icon-bars.svg`.

## License

GPL-3.0-or-later. Stockfish is GPL-3.0. chess.js is BSD-2-Clause.
