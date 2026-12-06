# Lichess Game Review: Project Plan

A Chrome extension that adds a post-game review to lichess.org, modeled on the chess.com flow:

1. **Post-game popup**: after a game ends, a card shows three move-quality counters for you (e.g. `Great 1 · Best 5 · Excellent 1`) and a **Game Review** button.
2. **Review summary**: accuracy for both players, a per-category count table and an evaluation graph.
3. **Move-by-move review**: a board with a move list, a classification icon on each move, an explanation bubble, a best-move arrow, and **Next** that jumps between key moments.

Out of scope for now: the free-text coach message ("A great win! Let's review it together"), trophies and leaderboard rank, and chess.com's locked "Advanced Stats".

---

## 1. Local or server?

**It can run entirely in the browser, and it should.** No server is needed for anything in scope.

| Need | Where it runs | Why |
|---|---|---|
| Game data (PGN, players, result, clocks) | Lichess public API, fetched from the content script | `GET https://lichess.org/game/export/{id}` is public and needs no auth. The content script runs on lichess.org, so the request is same-origin with no CORS issues. |
| Engine evaluation | **Stockfish WASM on the user's machine** | Lichess already runs Stockfish WASM in the browser for its own local analysis. A 1-minute game is about 60–90 positions, and with a fixed node budget that takes roughly 10–40 s on a normal laptop, less when spread across workers (§4.3). |
| Opening "Book" detection | Bundled data file | The lichess `chess-openings` dataset (CC0, a few thousand lines) is small enough to ship with the extension. |
| Classification, accuracy, key moments, explanation templates | Plain TypeScript | Pure functions over the engine output. |
| Cache | `chrome.storage.local` / IndexedDB | Reopening a review is instant and gives identical results. |

**Why lichess's own server analysis isn't enough on its own.** The export with `evals=true` only has evals if someone already clicked "Request computer analysis", there is no public API to trigger that, and it gives a single eval per move, with no multi-PV and no best move for most moves. We need the **best move and the second-best move at every position** to detect *Best* and *Great*, so a local engine is required anyway. (Optional later: use lichess evals or `/api/cloud-eval` as a cache to skip engine work. Not needed for v1.)

**A server only becomes necessary for:** the LLM coach message, if it's ever built (it needs an API key that can't ship inside an extension), or syncing reviews across devices. Neither is in scope.

**Fair-play rule (hard requirement).** The extension must **never** run the engine or show any eval while a game is in progress. Lichess bans players who use engine assistance, and an extension that analyses live games would get its users banned and the extension reported. Before analysing, check the API's `status` field: refuse when it is `created` or `started`, and allow only terminal states (`mate`, `resign`, `outoftime`, `draw`, `stalemate`, `timeout`, `aborted`, …). Enforce this in the engine host, not only in the UI.

---

## 2. What the screenshots tell us (reference game)

PGN from the brief: Sicilian Accelerated Dragon, 0-1 on time. Labels read off the chess.com review:

| Ply | Move | chess.com label | Note |
|---|---|---|---|
| 1 | 1.e4 | Book | eval shown +0.37 (White's POV) |
| 4 | 2...Nc6 | Mistake | Not book, yet a later move *is* book, so Book is decided **per position**, transpositions included, not "all moves so far were theory" |
| 12 | 6...Nf6 | Book | reached by transposition |
| 15 | 8.Bh6 | Blunder | |
| 16 | 8...d5 | **Miss** | failed to punish the blunder |
| 17 | 9.Bxg7 | **Great** | punished the Miss |
| 21 | 11.Nxd5 | Mistake | |
| 23 | 12.c3 | Mistake | |
| 24 | 12...Nxd4 | **Great** | punished the Mistake |
| 25 | 13.cxd4 | Mistake | |
| 31 | 16.hxg6 | Mistake | |
| 32 | 16...Bxg6 | **Miss** | "You had an opportunity to checkmate the king": 16...Qxd2# (d2 is covered by the Rd8 down the open d-file, and the White king has no flight square). Eval after the move: −2.17. |

Summary table (White / Black): Great 1/1, Best 3/6, Excellent 1/1, Mistake 4/1, Miss 1/2, Blunder 1/0. Accuracy 51.7 / 67.6. Game Rating 850 / 1300.

Observations that shape the design:

- **The popup said Best 5, the full review said Best 6.** chess.com runs a quick, shallow pass for the popup and a deeper pass for the review, and the two disagree. We avoid this by running **one analysis** and using it for both views (§4.3).
- **The popup shows only positive categories**: three counters, in the order Great, Best, Excellent. Brilliant was 0 and was skipped.
- **Great and Miss come in pairs.** A Miss is usually a failure to punish the opponent's error. A Great is often the move that *does* punish one. Both depend on the previous move's classification, so the classifier must look at ply *i−1*, not just ply *i*.
- **Next** goes through key moments, not every move. Arrow keys / ◀ ▶ step through every move.
- The bubble shows the **label + eval from White's POV + one sentence**. On a Miss or mistake it also draws the **best-move arrow** and marks the moved piece with the icon.

---

## 3. The deterministic classification system

All of this is pure functions in `src/core/`. Given the same PGN and the same engine output, it always returns the same labels. Every threshold is a named constant in one config file so it can be calibrated (§6).

### 3.1 Inputs per ply *i* (one move by the "mover")

Engine data for position `P_i` (before the move), with MultiPV = 2:
- `best` = top engine move, `E_best` = its score
- `E_second` = score of the 2nd-best move (absent if only one legal move)
- `E_played` = score after the played move. If `played == best`, reuse `E_best`. Otherwise take the engine score of `P_{i+1}`, negated to the mover's POV.

All scores are converted to the **mover's point of view** before use.

### 3.2 Expected points (EP)

Convert centipawns to a 0–1 "expected points" value using lichess's published win-probability curve, the same one lichess uses for its own accuracy:

```
winChances(cp) = 2 / (1 + exp(-0.00368208 * cp)) - 1     // −1..1, cp clamped to ±1000
EP(cp)         = (winChances(cp) + 1) / 2                 // 0..1
mate for mover → EP = 1 ; mate against mover → EP = 0
```

Then:

```
loss_i = max(0, EP(E_best) - EP(E_played))
gap_i  = EP(E_best) - EP(E_second)        // how "only" the best move is
```

### 3.3 Base classification by EP loss

These thresholds are the ones chess.com publishes for its Expected Points model:

| Label | Rule |
|---|---|
| **Best** | `played == best` (engine top move) |
| **Excellent** | `0 < loss ≤ 0.02` |
| **Good** | `0.02 < loss ≤ 0.05` |
| **Inaccuracy** | `0.05 < loss ≤ 0.10` |
| **Mistake** | `0.10 < loss ≤ 0.20` |
| **Blunder** | `loss > 0.20` |

### 3.4 Overrides, applied in this order (first match wins)

1. **Forced**: the position has exactly one legal move. Not counted in any counter.
2. **Book**: the position *after* the move (FEN without the move counters) is in the opening set, and the ply is ≤ `BOOK_MAX_PLY` (e.g. 30). The opening set is every position reached by a prefix of any line in the bundled lichess `chess-openings` TSV, so transpositions count, which matches 6...Nf6 above.
3. **Brilliant** (milestone 4): base label is Best or Excellent, **and** the move sacrifices material (static exchange evaluation of the moved piece on its destination square, or of a piece it leaves hanging, is ≤ −`SAC_MIN`, about a minor piece), **and** after the move the mover is not worse (`EP(E_played) ≥ 0.5`), **and** they were not already completely winning (`EP(E_best) ≤ 0.95`). Needs a small SEE routine (§5).
4. **Great**: `played == best`, **and** one of:
   - *only move*: `gap ≥ GREAT_GAP` (start at 0.15), **and** the second-best move would change the outcome bucket (win / draw / loss buckets on EP: ≥0.70 / 0.30–0.70 / <0.30);
   - *punish*: the opponent's previous move was Mistake, Miss or Blunder **and** `gap ≥ GREAT_PUNISH_GAP` (start at 0.10).

   Exclusions: a recapture on the square the opponent just captured on (trivial), or when the mover is already completely winning both before and after (`EP ≥ 0.97`).
5. **Miss**: base label is Mistake or Blunder (`loss > 0.10`), **and** one of:
   - the opponent's previous move was Mistake, Blunder or Miss (you failed to punish it), as with 8...d5;
   - `E_best` is a forced mate for the mover and `E_played` is not, as with 16...Bxg6.
6. Otherwise: the base label from §3.3.

The final label set is Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder, Forced.

### 3.5 Accuracy

Port lila's `AccuracyPercent.scala` (lichess's own formula, open source, deterministic) verbatim:
- Per-move accuracy from the drop in win% (`≈ 103.17·e^(−0.0435·Δwin%) − 3.17`, clamped 0–100).
- Game accuracy = mean of (volatility-weighted mean, harmonic mean) over that player's moves.

chess.com's CAPS2 is proprietary, so the numbers won't match chess.com exactly. Using lichess's formula means our accuracy agrees with what lichess itself shows when a game has server analysis, and that agreement is a free correctness check.

### 3.6 Popup counters (the three numbers)

For the user's colour:

```
ORDER = [Brilliant, Great, Best, Excellent, Good, Book]
shown = first 3 categories in ORDER whose count > 0
```

If fewer than three are non-zero, show fewer. Never show negative categories in the popup, as chess.com does. "The user" = the logged-in lichess username (`body[data-user]`, to be verified in the spike). If they weren't a player, show White.

### 3.7 Key moments (what **Next** visits)

Plies, for **both** players, whose label is in `KEY = {Brilliant, Great, Miss, Mistake, Blunder}`, plus the final ply. Configurable. Add `Best` if, after trying it, the review feels too sparse; you mentioned seeing best moves while pressing Next, so this needs checking against a few more chess.com reviews.

### 3.8 Explanations (deterministic templates, no LLM)

One sentence per label, picked by features the engine output already gives us:

| Label | Feature | Template |
|---|---|---|
| Book | opening name from TSV | "This is a book move ({opening})." |
| Miss | `E_best` is mate | "You had an opportunity to checkmate the king." |
| Miss | material gain in best PV | "You missed a chance to win a {piece}." |
| Blunder | played move hangs a piece (SEE) | "This hangs your {piece}." |
| Blunder | opponent now has mate | "This allows checkmate." |
| Great | only-move | "The only move that keeps the {advantage/balance}." |
| Great | punish | "You found the move that punishes your opponent's mistake." |
| Best / Excellent | none | "{Move} is the best move." / "An excellent move." |

The bubble also shows `+0.37`-style evals (White's POV, mate as `M3`) and, for Inaccuracy and worse, an arrow for `best`.

### 3.9 Game Rating (defer, milestone 4)

chess.com's "Game Rating 850 / 1300" is proprietary. A deterministic stand-in is a fixed regression from (accuracy, average EP loss, game length) to Elo, fitted once offline on a public lichess dataset that has both ratings and evals, then shipped as constants. Label it "Estimated performance" so nobody mistakes it for a real rating.

---

## 4. Architecture (Manifest V3)

```
lichess.org tab                         extension
┌───────────────────────────┐          ┌────────────────────────────────────┐
│ content script            │  msg     │ service worker (background)        │
│ - detect game end         │ ───────► │ - routes requests, owns the cache  │
│ - fetch /game/export/{id} │          │ - creates offscreen doc on demand  │
│ - inject popup card       │ ◄─────── └──────────────┬─────────────────────┘
│   (Shadow DOM)            │ progress,               │
└───────────────────────────┘ result                  ▼
                                       ┌────────────────────────────────────┐
                                       │ offscreen document = ENGINE HOST   │
                                       │ - pool of Stockfish WASM workers   │
                                       │ - enforces the fair-play gate      │
                                       └────────────────────────────────────┘
                                       ┌────────────────────────────────────┐
                                       │ review.html (extension page)       │
                                       │ - board, move list, graph, bubble  │
                                       │ - reads cached result / subscribes │
                                       └────────────────────────────────────┘
```

### 4.1 Why it is split this way
- **MV3 service workers can't create Web Workers** and get killed when idle, so the engine lives in an **offscreen document** (`chrome.offscreen`, reason `WORKERS`).
- **Review as an extension page** (`chrome-extension://…/review.html?game={id}`) rather than injected into lichess. This gives full control of CSS and layout, no breakage when lichess changes its DOM, and room to set COOP/COEP later if we want multi-threaded Stockfish. The popup card is the only thing injected into lichess, inside a Shadow DOM so lichess's CSS can't leak in.
- WASM needs `"content_security_policy": { "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" }`.

### 4.2 Lichess integration
- **Game id**: first 8 characters of the path segment (`/abcdefgh` or `/abcdefghWXYZ` player URLs).
- **Game end**: a MutationObserver on the move list / result element (exact selectors decided in the spike, §7 M0), then confirm with the API's `status`. Also offer the Game Review button on any page of an already-finished game.
- **Data**: `GET /game/export/{id}?clocks=true&evals=true&opening=true` with `Accept: application/json`. Issue one request at a time, and on HTTP 429 back off 60 s, as the lichess API guidelines ask.
- **Scope v1**: standard chess only, starting from the normal initial position. Refuse variants and From Position games with a clear message.

### 4.3 Engine plan (fast *and* deterministic)
- **Binary**: Stockfish 17+ "lite" single-threaded WASM build with the small NNUE (≈7 MB). It needs no SharedArrayBuffer or cross-origin isolation.
- **Determinism**: multi-threaded Stockfish is non-deterministic, and so is `go movetime`. Instead, each position is searched with **`Threads=1`, fixed `Hash`, `ucinewgame` before every position, `MultiPV=2`, `go nodes N`**. With the same binary, the same position always yields the same output.
- **Speed without losing determinism**: since each position starts from a cleared hash, positions are independent. Run a pool of `min(hardwareConcurrency − 1, 4)` single-threaded workers and hand out positions in parallel. Results don't depend on scheduling order.
- **Budget**: start at `N = 1,000,000` nodes (about 1 s per position per core). Measure in M0 and tune. One budget serves both popup and review, so there is no "Best 5 vs 6" discrepancy.
- **Cache key**: `gameId + engineVersion + N + configVersion`. A change to thresholds bumps `configVersion` and invalidates old results.

### 4.4 Data contract (the output of analysis + classification)

```ts
type Label = 'brilliant'|'great'|'best'|'excellent'|'good'|'book'
           |'inaccuracy'|'mistake'|'miss'|'blunder'|'forced';

interface PlyReview {
  ply: number; san: string; uci: string; color: 'white'|'black';
  fenBefore: string;
  evalAfter: Score;            // White POV, for graph and bubble
  best: { uci: string; san: string; score: Score; pv: string[] };
  second?: { uci: string; score: Score };
  epLoss: number; gap: number;
  label: Label; explanation: string; keyMoment: boolean;
}
interface GameReview {
  gameId: string; configVersion: string; engine: { name: string; nodes: number };
  players: { white: PlayerSummary; black: PlayerSummary };
  plies: PlyReview[];
}
interface PlayerSummary { name: string; rating?: number; accuracy: number;
                          counts: Record<Label, number>; }
type Score = { cp: number } | { mate: number };
```

---

## 5. Tech stack

- **TypeScript + Vite** (build into `dist/`, loaded unpacked during development).
- **Move generation / FEN / SAN**: `chessops` (lichess's library, which also has SEE-friendly attack tables) or `chess.js`. Pick one in M0. `chessops` is the better fit next to `chessground`.
- **Board UI**: `chessground` (lichess's board) for the review page.
- **Eval graph**: a small hand-drawn SVG.
- **Tests**: Vitest. The `core/` folder has no DOM or Chrome APIs, so it is 100% unit-testable.
- **Licence**: Stockfish, chessground and chessops are **GPL-3.0**, so the extension must be GPL-3.0. Decide this before the first public commit.
- **Branding**: draw our own icons and art. Don't copy chess.com's icons, coach avatar or styling.

### Repository layout

```
manifest.json
src/
  core/        winprob.ts  classify.ts  accuracy.ts  book.ts  see.ts
               keymoments.ts  explain.ts  config.ts       ← pure, deterministic
  engine/      uci.ts  pool.ts  stockfish/ (vendored wasm + js)
  lichess/     api.ts  detect.ts  user.ts
  background/  service-worker.ts  cache.ts
  offscreen/   offscreen.html  host.ts                      ← fair-play gate lives here
  content/     popup-card.ts (Shadow DOM)
  review/      review.html  board.ts  movelist.ts  graph.ts  bubble.ts
data/          openings/*.tsv   (lichess chess-openings, CC0)
test/fixtures/ reference games: PGN + engine output snapshot + chess.com labels
```

---

## 6. Calibration and testing

chess.com's exact algorithm is private, so the aim is **close agreement**, not identical output.

1. **Golden fixtures.** Collect 20–30 of your own games that also exist on chess.com, or play-alike positions, and record chess.com's labels per ply, like the table in §2. Store the PGN, the labels and a **snapshot of our engine output**.
2. **Two test layers.**
   - `core/` tests run on the stored engine snapshot, with no engine in CI. They give the exact same labels every run (true determinism tests).
   - A slower opt-in test runs the real WASM engine and checks the snapshot is reproduced, which proves the engine setup is deterministic.
3. **Agreement report.** A script prints the per-label confusion matrix against chess.com. Tune `GREAT_GAP`, `GREAT_PUNISH_GAP`, the Miss rules and the book ply limit until agreement plateaus. Targets: ≥90% exact on Book/Best, ≥75% within one step on the loss scale, and Great/Miss precision above recall (a wrong "Great" is worse than a missed one).
4. **Lichess cross-check.** For games with lichess server analysis, our accuracy should be within a couple of points of lichess's.

---

## 7. Milestones

| # | Milestone | Deliverable | Done when |
|---|---|---|---|
| **M0** | Spike (2–3 days) | Minimal MV3 extension. Stockfish WASM running in an offscreen doc. Game-end detection and user detection selectors confirmed on lichess. | One finished game's 60–90 positions analysed. Time measured on your machine. Same output twice. |
| **M1** | Core engine + classifier | `core/` complete except Brilliant. Worker pool, cache, fair-play gate. Fixtures and tests. | Reference game (§2) gives Miss on 8...d5 and 16...Bxg6, Great on 9.Bxg7 and 12...Nxd4, Book on 1.e4 / 6...Nf6, Blunder on 8.Bh6. |
| **M2** | **Phase 1: post-game popup** | Shadow-DOM card on game end: result line, the 3 counters (§3.6), a progress indicator while analysing, and a Game Review button. | Card appears within ~1 s of game end. Counters fill in when analysis finishes. Never appears during a live game. |
| **M3** | **Phase 2a: review summary** | `review.html` with players, accuracy, the full count table (both players) and the eval graph with coloured dots on key moments. | Matches §2's layout for the reference game. |
| **M4** | **Phase 2b: move-by-move review** | Board, move list with icons, bubble with label, eval and template sentence, best-move arrow, Next through key moments, ◀ ▶ / keyboard through every move. | Navigation over the reference game hits every key moment in order. |
| **M5** | Polish / extras | Brilliant (SEE), Game Rating estimate, opening name, settings (engine strength, key-moment set), sound. | Optional. |
| **Later** | Coach message | Summary sentence for the popup and review header. Deterministic templates from the eval-graph shape first ("You took the advantage in the middlegame"); LLM only if templates aren't good enough, and that's the only part that would need a server. | n/a |

---

## 8. Open questions for you

1. **Whose moves count in the popup** when you're spectating someone else's game: White, or no popup at all? (The plan shows White.)
2. **Key-moment set**: does Next on chess.com also stop on *Best* moves? Checking two or three more reviews would settle §3.7.
3. **Speed vs. strength**: is ~20–40 s before the popup counters fill in acceptable for a 1-minute game, or should the popup appear with a spinner and the review page take over the wait?
4. **Licence**: OK with GPL-3.0 (required by Stockfish/chessground)?
5. **Firefox**: Chrome only for v1? Everything here also works on Firefox MV3 except `chrome.offscreen`, which has a different workaround there.
