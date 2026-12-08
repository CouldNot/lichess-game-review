# Lichess Game Review

A Chrome extension that adds Chess.com-style post-game Game Review directly to `lichess.org`: a summary card, accuracy %, interactive eval graph, 4-color board arrows, move-quality badges, live variation analysis, and natural-language coaching.

Everything runs 100% locally in your browser with Stockfish 19 lite WASM and deterministic JavaScript. No external servers, API keys, or cloud LLMs.

![Popup card](docs/popup.png)

## Install (Developer Mode)

```bash
npm install
npm run build
```

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extension/`.
2. Play a finished standard game on `lichess.org` while logged in. The summary card appears automatically, and **★ Game summary** (bottom-right) opens the full review overlay.

**Fair play:** Analysis never runs on games in progress. Both the background worker and offscreen engine refuse unfinished games.

## How It Works

- **Local Engine:** `stockfish-19-lite-single.wasm` (1.8 MB NNUE, `MultiPV=2`, fixed `200,000` nodes per position, cleared hash) running across a parallel Web Worker pool (`~2-3 s` per 60-ply game). Fixed node budgets make results 100% deterministic across machines.
- **Move Classification:** Centipawn scores are converted to rating-dependent expected-points win probabilities (mapping Lichess ratings to Chess.com's scale per time control). Moves are labeled `Book`, `Forced`, `Brilliant`, `Great`, `Best`, `Excellent`, `Good`, `Inaccuracy`, `Mistake`, `Miss`, or `Blunder` using expected-points loss, MultiPV gap, SEE-verified sacrifices, and tactical consequences. Opening names come from 7,982 CC0 positions in [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), and Accuracy % uses Lichess's open-source formula.
- **Contrastive Chess Coach (`extension/core/coach/`):** Instead of hardcoded `if/else` commentary rules or an LLM guessing from FENs, the coach uses a 4-stage pipeline:
  1. `facts.js`: symmetrically extracts SEE/PV-verified facts (mates, free captures vs. exchanges, forks, pins, skewers, discoveries, deflections, king safety, pawn structure, piece activity) across the played move, best move, and opponent reply.
  2. `contrast.js`: diffs the played branch against the best branch and discards shared facts that do not explain the eval change.
  3. `rank.js`: ranks surviving facts by verified consequence, ply-depth decay, and eval direction so decisive earlier events outrank minor late motifs.
  4. `render.js`: turns the top facts into 1-2 concise, notation-free sentences.

## Accuracy vs. Chess.com

Evaluated on held-out Stockfish Game Reviews relative to Chess.com's own internal depth consistency (`Stockfish Fast` vs. `Stockfish Maximum`):

| Metric | Held-Out | All 30 SF Games | % of Chess.com Ceiling |
|---|---:|---:|---:|
| **Within 1 tier (plain moves)** | **91.6%** | **93.0%** | **96-98%** *(ceiling: 95.3%)* |
| **Exact move match** | **61.3%** | **64.0%** | **86-89%** *(ceiling: 71.6%)* |
| **Brilliant detection (F1)** | **92.3%** | **84.6%** | **93-100%** *(ceiling: 90.9%)* |
| **Key Moments (`Next` stops, F1)** | N/A | **91.6%** | N/A |

Every summary counter (`Brilliant`, `Blunder`, `Book`, `Great`, `Miss`) averages within `< 0.75` moves per side of Chess.com. See [BENCHMARKS.md](BENCHMARKS.md) for details.

## Tests & License

```bash
npm test              # unit + real-engine regression suite
npm run build:book    # rebuild extension/data/book.json from CC0 ECO data
```

GPL-3.0-or-later. Stockfish is GPL-3.0. `chess.js` is BSD-2-Clause.
