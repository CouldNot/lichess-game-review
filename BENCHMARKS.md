# Calibration & Accuracy Benchmarks

This document summarizes how the local Stockfish classifier in Game Review for Lichess was calibrated against real chess.com Game Reviews, what chess.com's own internal consistency ceiling is, and how closely our extension matches it.

---

## Headline Results

Adjusted for chess.com's own internal variation (`Stockfish Fast` vs. `Stockfish Maximum`):

- **Within 1 move-quality tier (plain moves `best..blunder`):** **91.6%** held-out (**93.0%** across all 30 Stockfish games) — **~96–98% of chess.com's own consistency** *(95.3%)*.
- **Exact move-for-move match:** **61.3%** held-out (**64.0%** across all 30 games) — **~86–89% of chess.com's own consistency** *(71.6%)*.
- **Brilliant detection:** **91.7% precision / 78.6% recall / 84.6% F1** across 30 Stockfish games (only 2 false positives in 2,228 moves; 100% precision / 85.7% recall on held-out) — **~93% of chess.com's own Brilliant consistency** *(90.9%)*.
- **Key moments (`Next` button stops):** **91.6% F1** (91.4% precision / 91.8% recall) against chess.com's own **Next** stops across 10 games (196 key moments).
- **Summary counts:** Every key-moment category (`Brilliant`, `Blunder`, `Book`, `Great`, `Miss`) averages within **< 0.75 moves per side** of chess.com.

---

## Calibration Dataset

In total, calibration drew on **402 unique chess.com games** (**27,331 moves**, spanning **195–2839 Elo**):

| Dataset | File | Games | Moves | Purpose |
|---|---|---:|---:|---|
| Stockfish Fast (full per-move eval + label) | `calibration/chesscom-evals-stockfish.jsonl` | 30 | 2,228 | Stratified **20 train (1,389 moves) / 10 held-out test (839 moves)** across 4 rating bands (`<1000`, `1000–1500`, `1500–2000`, `2000+`), 28 Brilliants |
| Stockfish Maximum (depth ceiling) | `calibration/chesscom-evals-stockfish-max.jsonl` | 6 | 504 | Measures chess.com's own internal depth-consistency ceiling (`SF Fast` vs. `SF Max`) |
| Torch Human (full per-move eval + label) | `calibration/chesscom-evals.jsonl` | 15 | 845 | Paired 1-to-1 with `SF Fast` to measure cross-engine consistency |
| Board arrows & Key Moments | `calibration/chesscom-arrows.jsonl` | 10 | 755 | Default board arrows (colors + squares), coach text, and 196 `Next`-button key moments |
| General Torch Reviews (counts + marked moves) | `calibration/chesscom-reviews.jsonl` & `chesscom-reviews-2.jsonl` | 282 | 18,494 | Earlier Torch calibration (155 train / 127 held-out) |
| Brilliant-balanced Torch Reviews | `chesscom-reviews-brilliant-balanced.jsonl` *(untracked)* | 120 | 8,837 | Large-sample Brilliant precision/recall tuning (145 Brilliants) |

The arrow archive also includes 363 later, SAN-and-label-verified observations across 15 archived coach games. Those records contain arrow coordinates and colors. The frozen coach games and their original labels are unchanged.

---

## Chess.com's Own Consistency Ceilings

Because chess.com's own reviews shift with engine choice (`Torch Human` vs. `Stockfish`) and search depth (`Fast` vs. `Maximum`), 100% exact agreement is theoretically impossible even for chess.com itself:

| Internal Chess.com Comparison | Games / Moves | Median Eval Diff | Exact Match | Within 1 Tier (All) | Within 1 Tier (Plain) |
|---|---:|---:|---:|---:|---:|
| **chess.com SF Fast vs. SF Max** | 6 / 504 | 19 cp (18% >100 cp) | **71.6%** | **92.9%** | **95.3%** |
| **chess.com Torch vs. SF Fast** | 15 / 845 | 29 cp (36% >100 cp) | **71.5%** | **92.0%** | **94.4%** |

Per-category self-consistency (`SF Fast` vs. `SF Max`):
- **Book / Forced:** 100.0%
- **Blunder:** 93.8% (15/16)
- **Brilliant:** 90.9% (10/11)
- **Great:** 82.1% (23/28)
- **Miss:** 78.3% (18/23)
- **Best:** 77.2% (112/145)
- **Middle tiers (`excellent`, `good`, `inaccuracy`, `mistake`):** 58–62%

---

## Extension Accuracy vs. Chess.com

### Overall Move-by-Move Accuracy

| Evaluation Set | Exact Match (Raw) | % of Ceiling *(÷ 71.6%)* | Within 1 Tier — All *(÷ 92.9%)* | Within 1 Tier — Plain *(÷ 95.3%)* |
|---|---:|---:|---:|---:|
| **Held-Out 10 Stockfish Games (839 moves)** | **61.3%** | **85.5%** | **84.7%** *(91.3%)* | **91.6%** *(96.2%)* |
| **All 30 Stockfish Games (2,228 moves)** | **64.0%** | **89.3%** | **86.4%** *(93.0%)* | **93.0%** *(97.6%)* |
| **15 Paired Torch Human Games (845 moves)** | **61.3%** | **85.7%** *(÷ 71.5%)* | **82.5%** *(89.7%)* | **91.0%** *(96.4%)* |
| **Consensus Moves (`SF Fast == SF Max`, 361 moves)** | **71.7%** | — | **89.2%** | **96.2%** |

*(On the 6-game `Fast` + `Max` set, our label matches **either** chess.com's `Fast` or `Max` review **74.6%** of the time.)*

### Brilliant Detection

| Dataset | Precision | Recall | F1 | % of Ceiling *(÷ 90.9%)* |
|---|---:|---:|---:|---:|
| **All 30 Stockfish Games (28 Brilliants)** | **91.7%** | **78.6%** | **84.6%** | **93.1%** |
| **Held-Out 10 Stockfish Games (7 Brilliants)** | **100.0%** | **85.7%** | **92.3%** | **~100%** |
| **120 Torch Brilliant Games (145 Brilliants)** | **82.7%** | **62.8%** | **71.4%** | — |

### Key Moments & Board Arrows (10 games, 755 moves)

- **Key Moments (`Next` stops):** **91.4% precision / 91.8% recall / 91.6% F1** (180/196 chess.com stops).
- **4-Color Board Arrows** (`red` = punishment against you, `blue` = punishment opportunity for you, `green` = best alternative move, `orange` = Brilliant sacrifice capture):
  - **Blunder:** 81% arrow-type match / **78% exact `from → to` square match**
  - **Miss:** 86% arrow-type match / **69% exact `from → to` square match**
  - **Mistake punishment-vs-best split:** 60% F1 with 6-ply `deepQuietBalance` + static `isForkReply` detection (covering ~83% of chess.com's punishment motifs).

---

## Methodology & Model Summary

- **Engine:** `stockfish-19-lite-single.wasm` (1.8 MB single-threaded NNUE), `MultiPV=2`, `Hash=16 MB`, `ucinewgame` per position, fixed `200,000`-node budget across a parallel Web Worker pool (`~2–3 s` per 60-ply game, 100% deterministic across machines and worker counts).
- **Rating-Dependent Expected Points (`extension/core/classify.js`, `config.js`):**
  $$EP(\text{cp}, r) = \frac{1}{1 + e^{-k(r)\cdot \text{clamp}(\text{cp}, -1000, 1000)}}, \quad k(r) = 0.0042 \cdot e^{0.50 \cdot \frac{\text{clamp}(r, 400, 2400) - 1500}{1000}}$$
  Lichess ratings are converted to chess.com's scale per time control via ChessGoals tables (`extension/core/rating.js`) before classification.
- **Accuracy %:** Exact port of Lichess's open-source `AccuracyPercent.scala` (`extension/core/accuracy.js`).
- **Ablations Tested & Rejected:** 600k-node Brilliant candidate re-search (hurt F1 vs. 200k), eval carry-forward, `bestTolerance > 0`, ignored-hanging-piece sacrifices, explicit rating-dependent `maxEpWithout`, and shipping `stockfish-19-single.wasm` (95 MB WASM, 1.7× slower for only ~2–3% exact gain).
