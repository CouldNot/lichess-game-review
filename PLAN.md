# Game Review for Lichess Project Plan

A Chrome extension that adds a post-game review to lichess.org, modeled on the chess.com flow:

**Scope: your own games only.** The extension only acts on games where the logged-in lichess user is one of the two players. It never shows the popup or the review on anyone else's game, including games you're spectating.

1. **Post-game popup**: after one of your games ends, a card shows three move-quality counters for you (e.g. `Great 1 · Best 5 · Excellent 1`) and a **Game Review** button.
2. **Review summary**: accuracy for both players, a per-category count table and an evaluation graph.
3. **Move-by-move review**: a board with a move list, a classification icon on each move, an explanation bubble, a best-move arrow, and **Next** that jumps between key moments.

Out of scope for now: the free-text coach message ("A great win! Let's review it together"), trophies and leaderboard rank, and chess.com's locked "Advanced Stats".

---

## 1. Local or server?

**It can run entirely in the browser, and it should.** No server is needed for anything in scope.

| Need | Where it runs | Why |
|---|---|---|
| Game data (PGN, players, result, clocks) | Lichess public API, fetched from the content script | `GET https://lichess.org/game/export/{id}` is public and needs no auth. The content script runs on lichess.org, so the request is same-origin with no CORS issues. |
| Engine evaluation | **Stockfish WASM on the user's machine** | Lichess already runs Stockfish WASM in the browser for its own local analysis. Measured: about **4 s for the reference game on 4 cores**, with identical output on every run (§4.3). |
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

- **Our engine agrees with chess.com's.** Stockfish 19 lite (the `stockfish` npm package, the build chess.com's in-browser engine is based on) scores the start position after 1.e4 at **+0.37**, the same number chess.com shows. It finds 16...Qxd2# at ply 31. It scores 2...Nc6 as losing 0.157 EP against 2...cxd4, which our thresholds call a **Mistake**, the same label chess.com gave.
- **The popup said Best 5, the full review said Best 6.** chess.com runs a quick, shallow pass for the popup and a deeper pass for the review, and the two disagree. We avoid this by running **one analysis** and using it for both views (§4.3).
- **The popup shows only positive categories**: three counters, in the order Great, Best, Excellent. Brilliant was 0 and was skipped.
- **Great and Miss come in pairs.** A Miss is usually a failure to punish the opponent's error. A Great is often the move that *does* punish one. Both depend on the previous move's classification, so the classifier must look at ply *i−1*, not just ply *i*.
- **Next** goes through key moments, not every move. Arrow keys / ◀ ▶ step through every move.
- The bubble shows the **label + eval from White's POV + one sentence**. On a Miss or mistake it also draws the **best-move arrow** and marks the moved piece with the icon.

### First test of the rules on the reference game

I ran the §3 rules over prototype engine output (Stockfish 19 lite, 200k nodes, MultiPV 2). The rules were applied without the Book check, so the "chess.com" column only covers moves chess.com marked with an icon:

| Move | Ours | chess.com | |
|---|---|---|---|
| 2...Nc6 | Mistake (0.150) | Mistake | ✓ |
| 8.Bh6 | Blunder (0.343) | Blunder | ✓ |
| 8...d5 | Miss (0.413, after a blunder) | Miss | ✓ |
| 9.Bxg7 | Great (punish, gap 0.102) | Great | ✓ |
| 9...Kxg7 | Best (recapture, so not Great despite gap 0.311) | none | ✓ |
| 11.Nxd5 | Mistake (0.160) | Mistake | ✓ |
| 11...Qxd5 | Best (recapture, so not Great despite gap 0.442) | none | ✓ |
| 12.c3 | Mistake (0.101) | Mistake | ✓ |
| 12...Nxd4 | Great (punish, gap 0.054) | Great | ✓ |
| 13.cxd4 | Inaccuracy (0.088) | Mistake | ✗, just under the 0.10 line |
| 16.hxg6 | Blunder (0.248) | Mistake | ✗, a full category harsher |
| 16...Bxg6 | Miss (missed mate in 1) | Miss | ✓ |

**9 of 11 match.** Without the Book check, the rules also call 3.Nf3 a Miss and 3...cxd4 a Great. Both are transpositions into the main-line Sicilian (1.e4 c5 2.Nf3 Nc6 3.d4 cxd4), so the per-position Book check (§3.4) turns them into Book, which is why Book must take priority. The two ✗ rows are both cases where chess.com is *milder* than our curve. That points at chess.com's rating-aware Expected Points (§8). The **recapture exclusion is essential**: without it 9...Kxg7 and 11...Qxd5 would both be Great.

One mystery: chess.com counts **1 Miss for White** but no White move in the list shows a Miss icon. Worth checking in the chess.com review UI.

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
   - *punish*: the opponent's previous move was Mistake, Miss or Blunder **and** `gap ≥ GREAT_PUNISH_GAP` (start at **0.05**: in the reference game 12...Nxd4's gap is only 0.054, and 9.Bxg7's is 0.102).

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

If fewer than three are non-zero, show fewer. Never show negative categories in the popup, as chess.com does. "The user" = the logged-in lichess username (`body[data-user]`, to be verified in the spike). If the user isn't one of the two players, nothing happens.

### 3.7 Key moments (what **Next** visits)

**What chess.com says (research).** chess.com doesn't publish an exact rule. What it does say:
- Its help centre: Next "takes you to the next key move", and **"the first key move is usually the last book move."**
- The mobile Game Review announcement: Coach stops "at a **great move you've played** or where you **could have avoided making a mistake**."
- The Key Moments launch post: they cover "Mistakes, yes – but also **Openings, key turning points, critical moves**".
- You saw **Best** moves among the stops. That fits "turning point": the move that punishes the opponent's error is often just labelled Best.
- For comparison, the open-source `i-zaykov/chess-analyser` review stops only at mistakes and blunders (either side) that lose ≥ 8 win-% points.

**Our deterministic rule.** Next visits, in ply order, for **both players**:

1. **Opening exit**: the last Book ply. This is the first stop, as on chess.com.
2. **Critical moves**: every ply labelled Brilliant, Great, Miss, Mistake or Blunder, whose loss is at least `KEY_MIN_SWING` (start at 0.08 EP, so tiny "mistakes" in dead-lost or dead-won positions are skipped).
3. **Turning points**: a Best or Excellent move that comes straight after an opponent's Mistake, Miss or Blunder **and** moves the mover into a better outcome bucket (losing → equal → winning, §3.4). This is the "you punished it" moment, and it's where the Best stops you saw come from.
4. **Final position**: the last ply, so Next always ends on the result.

Inaccuracies, Good and plain Best moves are not stops; ◀ ▶ and the arrow keys still step through every move. All four rules are switches in `config.ts`, so they can be tuned against more chess.com reviews (§6).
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
- **Own games only**: read the logged-in username from the page and compare it with the API's `players.white.user.id` / `players.black.user.id`. If it matches neither, the content script stops there. The review page applies the same check, so a pasted review URL for someone else's game is refused.
- **Game id**: first 8 characters of the path segment (`/abcdefgh` or `/abcdefghWXYZ` player URLs).
- **Game end**: a MutationObserver on the move list / result element (exact selectors decided in the spike, §7 M0), then confirm with the API's `status`. Also offer the Game Review button on any page of an already-finished game.
- **Data**: `GET /game/export/{id}?clocks=true&evals=true&opening=true` with `Accept: application/json`. Issue one request at a time, and on HTTP 429 back off 60 s, as the lichess API guidelines ask.
- **Scope v1**: standard chess only, starting from the normal initial position. Refuse variants and From Position games with a clear message.

### 4.3 Engine plan: a few seconds, deterministic

chess.com shows its popup counters within a few seconds, so that's the target.

**Measured (prototype in this session).** Reference game, 33 positions, MultiPV 2, `ucinewgame` before every position, Stockfish 19 lite single-threaded WASM run under Node on a 4-core 2.1 GHz Xeon cloud VM:

| Setup | Total | Per position |
|---|---|---|
| 1 worker, 200k nodes | 14.4 s | 436 ms |
| 1 worker, 1M nodes | 71.2 s | 2,158 ms |
| 1 worker, full (large-net) engine, 200k nodes | 24.0 s | 727 ms |
| **4 workers, 200k nodes** | **3.9 s** | n/a |
| 4 workers, 100k nodes | 1.9 s | n/a |

- **Two runs at 200k nodes gave identical output**, and the 4-worker run matched the 1-worker run line for line. So parallel workers don't break determinism, because each position is searched from a cleared hash.
- 100k nodes changes some scores by 10–40 cp, but not the reference game's critical moments.
- A 60–80 ply 1-minute game at 200k nodes would take about **7–9 s on this VM**. A modern laptop has more and faster cores (an 8-core Apple Silicon or recent x86 is roughly 2× per core and 2× the cores), so the estimate there is **about 2–3 s**. M0 must confirm this inside Chrome on your machine.

**Design:**
- **Binary**: Stockfish 19 **lite, single-threaded** WASM (≈1.7 MB, `stockfish` npm package, GPL-3). It needs no SharedArrayBuffer or cross-origin isolation, and it is the build whose scores line up with chess.com's.
- **Determinism**: `Threads=1`, `Hash=16`, `MultiPV=2`, `ucinewgame` before every position, `go nodes N`. The node budget depends **only on the game**, never on the user's hardware, so a game gets the same review on any machine. (Checking this across two different machines is an M0 task.)
- **Parallel pool**: `min(hardwareConcurrency − 1, 8)` workers, each taking the next unanalysed position. Hardware changes the speed, never the result.
- **Budget**: `N = 200,000` nodes. If M0 shows it's too slow on typical laptops, drop to 100–150k for long games via a fixed rule such as `N = clamp(12M / plies, 100k, 200k)`, which still depends only on the game.
- **Cheap book positions**: positions whose played move is Book only need an eval for the graph, not MultiPV 2. Search them at 30k nodes. This saves roughly 15–20% on a typical game.
- **Warm start**: when you open one of *your* game pages, start the offscreen document and load the WASM (about 0.3–0.5 s) with **no position sent**. When the game ends, analysis starts immediately. This doesn't break the fair-play rule, because no game position reaches the engine until the API confirms the game is over.
- **Popup UX**: the card appears the instant the game ends, showing the result and a progress ring. The three counters fill in when analysis finishes (target ≤ 3 s).
- **One pass for both views**: the popup and the review read the same result, so their counts always agree (no "Best 5 vs 6").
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
- **Engine**: `stockfish` npm package v19 (`stockfish-19-lite-single.js` + `.wasm`).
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
| **M0** | Spike (2–3 days) | Minimal MV3 extension. Stockfish WASM worker pool running in an offscreen doc. Game-end detection and user detection selectors confirmed on lichess. | A 60–90 ply game analysed in **≤ 3 s** on your laptop in Chrome. Same output twice, and on a second machine. |
| **M1** | Core engine + classifier | `core/` complete except Brilliant. Worker pool, cache, fair-play gate. Fixtures and tests. | Reference game (§2) gives Miss on 8...d5 and 16...Bxg6, Great on 9.Bxg7 and 12...Nxd4, Book on 1.e4 / 6...Nf6, Blunder on 8.Bh6. |
| **M2** | **Phase 1: post-game popup** | Shadow-DOM card on game end, for your own games only: result line, the 3 counters (§3.6), a progress ring while analysing, and a Game Review button. | Card appears at game end. Counters fill in within ~3 s. Never appears during a live game or on anyone else's game. |
| **M3** | **Phase 2a: review summary** | `review.html` with players, accuracy, the full count table (both players) and the eval graph with coloured dots on key moments. | Matches §2's layout for the reference game. |
| **M4** | **Phase 2b: move-by-move review** | Board, move list with icons, bubble with label, eval and template sentence, best-move arrow, Next through key moments, ◀ ▶ / keyboard through every move. | Navigation over the reference game hits every key moment in order. |
| **M5** | Polish / extras | Brilliant (SEE), Game Rating estimate, opening name, settings (engine strength, key-moment set), sound. | Optional. |
| **Later** | Coach message | Summary sentence for the popup and review header. Deterministic templates from the eval-graph shape first ("You took the advantage in the middlegame"); LLM only if templates aren't good enough, and that's the only part that would need a server. | n/a |

---

## 8. Decisions

| Question | Decision |
|---|---|
| Licence | **GPL-3.0** |
| Key moments | Researched. Rule in §3.7, tunable during calibration. |
| Speed | **A few seconds**, like chess.com: parallel deterministic worker pool, 200k nodes, warm start, cheap book positions (§4.3). Confirm in M0. |
| Whose games | **Your own games only.** No popup or review on other people's games or while spectating. |
| Browser | **Chrome first.** Firefox later, if ever. |

### Still open
- chess.com's Expected Points model also uses the **player's rating** (its help centre says winning chances depend on "their rating and the engine evaluation"), which is why it is "more generous for new players". v1 uses lichess's rating-independent curve. A rating-aware curve is a calibration option for later, if agreement with chess.com is poor at low ratings.

---

## 9. MVP status (popup only)

The popup MVP is built in `extension/` and **works on the real lichess.org**. It has been tried on casual games, including one resigned early and one won by checkmate (Best 9 / Good 1 / Book 8). The user found it fast and the counters believable.

- **Done**:
  - M1 classifier (no Brilliant yet)
  - M2 popup
  - caching
  - own-games-only and fair-play gates
  - deterministic worker pool and warm start
  - a "Game summary" button on finished games
  - debug logging, off by default
  - extension icon
- **Verified**:
  - Unit tests, and a real-engine test on the reference game: the black popup reads Great 1 / Best 5 / Excellent 1, matching chess.com, with identical output for 2 vs 4 workers.
  - An end-to-end Chromium test against a stand-in lichess: counters appear ~3.3 s after the card on a 4-core VM. The test also checks that spectated and still-in-progress games never reach the engine.
  - On real lichess, as above.
- **Changed from the plan**:
  - Plain JavaScript ES modules with no build step, instead of TypeScript + Vite.
  - `chess.js` instead of `chessops`.
  - `BEST_TOLERANCE`: a move within 0.005 EP of the top move counts as Best (13...Bf5 was 1 cp off).
  - **Blunder must be concrete** (chess.com's 2023 rule, "a blunder must lose material or allow a forced checkmate"). We replay the engine's line after the played move to the first quiet position and count material. A loss of at least 2 pawns, or an allowed mate, keeps the Blunder label. Otherwise it drops to Mistake, or becomes a **Miss** if the best line would have won at least 2 pawns more.
- **Learned on the real site**:
  - Game pages live under `/game/{id}` (`/game/{id}/{color}`, `/game/{fullId}`), not `/{id}` as older lichess did.
  - `body[data-user]` and `div.result-wrap` are as expected.
- **Still unchecked**:
  - The rating line on rated games, i.e. whether `ratingDiff` is present the instant a game ends.

### Matching chess.com's published definitions (help-centre article, as of 2026-12)

| chess.com | Ours |
|---|---|
| Best / Excellent / Good / Inaccuracy / Mistake / Blunder by expected-points loss: 0 / 0.02 / 0.05 / 0.10 / 0.20 | Same cut-offs. Best also allows 0.005 for search noise. |
| Expected points depend on **rating** and engine eval | **Gap.** We use lichess's rating-independent curve. |
| Blunder "must lose material or allow a forced checkmate" | Engine reply line read to the first quiet position: a loss of ≥ 2 pawns, or an allowed mate. |
| **Brilliant**: "a good piece sacrifice"; best or nearly best; "not in a bad position after"; "not completely winning even if you hadn't found the move" | Static exchange finds the material left en prise (≥ 2 pawns net). Loss ≤ 0.02, EP after ≥ 0.40, second-best EP < 0.90. Legal's trap 5.Nxe5 is a test case. |
| **Great**: "critical to the outcome", e.g. losing → equal, equal → winning, or "the only good move" | Only move (gap ≥ 0.15 and the outcome bucket changes), or punishing the opponent's error (gap ≥ 0.05); never a plain recapture. |
| **Miss**: "fail to capitalize on your opponent's mistake and miss the opportunity to gain a winning position" | Opponent's last move was an error, the best move was winning (EP ≥ 0.70), and the played move isn't. |
| Brilliant, Great and Miss are more generous for lower-rated players | **Gap**: no rating adjustment yet. |

### Research on the popup's three stats
chess.com doesn't document how the popup picks its three counters. Everything found shows only positive categories (a forum thread calls them "brilliant, great and best" counts). chess.com confirms that the quick post-game analysis can disagree with the deeper full review. Our rule (first three non-zero of Brilliant, Great, Best, Excellent, Good, Book) is consistent with every example seen so far.
