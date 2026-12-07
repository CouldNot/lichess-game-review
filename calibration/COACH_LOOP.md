# Autonomous Coach Improvement Loop Playbook

This document defines the exact workflow, guardrails, and target metrics for an autonomous agent team continuously improving `extension/core/explain.js` against Chess.com Game Review.

## Goal & Stopping Criteria
Iterate in cycles of **5 games** until ALL of the following hold on the **frozen 10-game held-out set** (games 21–30 of `calibration/chesscom-coach-lines.jsonl`):
- **Held-out LLM-judge parity (`(ours_better + tie) / n`):** `>= 85.0%`
- **Held-out `ours_wrong` rate:** `<= 1.5%`
- **Invariant violations:** `0` across all games
- **Unit & regression tests (`npm test`):** `100%` passing

## Non-Negotiable Guardrails
1. **100% local & deterministic (`<1 ms/game`):** No LLM or network calls in `extension/`.
2. **Notation-free & neutral Lichess tone:** Zero algebraic move notation (`Nf3`, `e4`, `O-O`, `Qxd5`) and zero em-dashes (`—`) in coach text. No cheesy Chess.com filler (`"Uh oh!"`, `"did not spend enough time"`).
3. **Strict arrow-text alignment:** On red/blue arrow blunders & tactical mistakes, explain `replyUci`; on green arrow misses/mistakes/inaccuracies, explain `bestUci`.
4. **Keep Held-Out Blind:** NEVER inspect individual `held-out` failure examples when designing fixes. Only read `dev` and `extra` root causes. Only use `held-out` scores as the pass/fail acceptance gate.
5. **Cache Invalidation & Packaging:** Whenever `extension/core/explain.js` changes, bump `CONFIG_VERSION` in `extension/core/config.js`, add regression tests in `test/explain.test.mjs`, commit only tracked project files (never root untracked `.jsonl`/`.txt`/`.zip`/`.DS_Store`), push to `origin/main`, and refresh `lichess-game-review.zip`:
   ```bash
   rm -f lichess-game-review.zip && zip -rq lichess-game-review.zip extension -x "*.DS_Store"
   ```

## Team Roles (Per 5-Game Cycle)
1. **Browser Collector Subagent (single-threaded, 1 tab):**
   - Picks 5 **brand-new** Chess.com games (or fresh Lichess games pasted into Chess.com Game Review) across diverse ratings, openings, endgames, and tactical fights — OR uses any uncollected URLs from the optional pre-cached queue below.
   - Opens Chess.com Game Review and collects **Key Moments only** (~15–25 moves/game where a coach bubble appears) PLUS the full game's `sans` (or `pgn`) so local Stockfish can evaluate any brand-new game automatically.
   - Appends 1 compact JSON object per game to `calibration/chesscom-coach-extra.jsonl`:
     ```json
     {"url":"https://www.chess.com/game/live/...","engine":"chesscom-review","sans":["e4","e5","Nf3","..."],"keyMoments":[{"ply":15,"san":"Qa4","label":"blunder","eval":"-2.71","coachTitle":"Blunder","coachText":"This leads to losing a knight.","bestMove":"Qd2"}]}
     ```
2. **Auto-Cache Stockfish, Export & Parallel Nuance Grader Subagents:**
   - Run `npm run bench:coach -- --cache-missing --save-baseline --export-judge` — this automatically evaluates any brand-new games' uncached FENs with local Stockfish 19 (4 workers, ~5–10s/game) into `calibration/cache/evals-extra.jsonl` and exports all high-signal overlapping plies into `calibration/judge-batches/`.
   - Fan out parallel grader subagents (`Model: flash`) over the batches. Each grader compares `(fenBefore, san, bestSan, replySan, bestPv, replyPv, ours, theirs)` and writes JSONL lines with:
     - `verdict`: `"ours_better"` | `"tie"` | `"cc_better"` | `"ours_wrong"`
     - `root_cause`: `null` (if `ours_better`/`tie`) or one of `quiet_forcing_pv`, `generic_fallback`, `missed_2move_tactic`, `missed_defender_removal`, `wrong_motif_claim`, `missed_pawn_or_material`, `missed_king_safety`, `missed_positional_nuance`, `wrong_priority`, `other`
     - `note`: 5–12 word reason (only for `cc_better`/`ours_wrong`)
   - Append graded results to `calibration/judge-log.jsonl` and run `npm run bench:coach -- --score-judge`.
3. **Engineer / Patcher (Orchestrator):**
   - Inspects ONLY `dev` + `extra` `ours_wrong` and top `cc_better` clusters.
   - Implements **general, clean root-cause fixes** in `extension/core/explain.js` (never one-off position hacks).
   - Adds unit/regression tests in `test/explain.test.mjs`.
   - Runs `npm test` and `npm run bench:coach -- --diff --html`.
   - Re-grades changed plies + verifies **Held-Out Parity improved and `ours_wrong` did not regress**.
   - Bumps `CONFIG_VERSION`, saves new baseline (`npm run bench:coach -- --save-baseline`), commits, pushes, and refreshes `lichess-game-review.zip`.

## Pre-Cached High-Signal Queue (100% Stockfish-Cached in `calibration/cache/evals-bril120.jsonl`)
### Batch A (Cycle 2)
1. https://www.chess.com/game/daily/1004629492
2. https://www.chess.com/game/live/188701659062
3. https://www.chess.com/game/live/3224575032
4. https://www.chess.com/game/live/187805111066
5. https://www.chess.com/game/live/188337882948

### Batch B (Cycle 3)
6. https://www.chess.com/game/daily/1012904392
7. https://www.chess.com/game/live/168722167550
8. https://www.chess.com/game/daily/994969936
9. https://www.chess.com/game/daily/687162553
10. https://www.chess.com/game/live/188575276732

### Batch C (Cycle 4)
11. https://www.chess.com/game/live/187575809180
12. https://www.chess.com/game/daily/979448466
13. https://www.chess.com/game/live/173200830166
14. https://www.chess.com/game/daily/185242054
15. https://www.chess.com/game/live/147474761280

### Batch D (Cycle 5)
16. https://www.chess.com/game/live/188897816452
17. https://www.chess.com/game/daily/1012925548
18. https://www.chess.com/game/daily/438989877
19. https://www.chess.com/game/daily/911478467
20. https://www.chess.com/game/live/184923768754
