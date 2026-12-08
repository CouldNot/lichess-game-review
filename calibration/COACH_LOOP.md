# Chess coach replication

Make the local coach a demonstrable near-replica of Chess.com Game Review's observable decisions. Reproduce when a reason fires, which move or reply it explains, which reason takes priority, and which pieces or squares it refers to. The same local inputs produce the same local result.

## Iteration

Batch two or three fixes when each has the same root cause in at least three development or extra games. Triage classification and arrow routing first, factual errors second, and concepts on the same engine branch third. Use local checks during development and grade only changed plies once per cycle. Stop after three cycles, or after two consecutive cycles with less than a one-point gain in arrow or same-line match and less than a half-point drop in factual errors.

1. **Pick a mismatch.** Use a development review, a fresh game, or an observed contrast. Write down what you expect to change the reference's decision and what should stay the same.
2. **Collect the smallest useful evidence.** Capture natural games and use related positions as negative controls. Record the full FEN, played move, reference label and text, board-arrow endpoints and colors if shown, URL, and relevant review context. Replay the moves legally before using the observation.
3. **Explain the decision.** Compare the local recommendation, reply, and reason. When the engines choose different moves, compare the reasoning on the same branch when possible. Record which disagreement comes from move selection and which comes from the coach rule.
4. **Implement and test the rule.** Use general chess conditions. Add a focused regression for the trigger and its negative control. Start with the controlled replayer and relevant development games. Reuse evaluated positions and existing judgments for identical inputs. Run broader checks when a candidate is worth releasing.
5. **Check that it generalizes.** Try fresh natural Key Moments and contrast pairs that were absent from development. Inspect factual disagreements and recurring priority errors. Use blinded aggregates when they help detect regressions. Accept changes that reproduce independently observed decisions without introducing a systematic correctness regression.
6. **Ship and continue.** Bump `CONFIG_VERSION` for runtime rule changes, run `npm test` and an invariant check, then commit, push to `origin/main`, and refresh `lichess-game-review.zip`. Record which decisions now match, the evidence used, and the remaining gaps.

## Wording and context

Group wording variants by their underlying condition, move or reply, motif, and piece targets. Record which differences are reproducible in natural games. Where two supported reasons coexist, a deterministic explanation can cover both. Use legal board facts in the local output.

## Evidence and commands

- Controlled observations belong in [coach-contrasts.jsonl](coach-contrasts.jsonl). Replay with `node calibration/replay-coach-contrasts.mjs calibration/coach-contrasts.jsonl [candidate-directory] [--aligned]`.
- Store fresh natural reviews in `chesscom-coach-extra.jsonl`. Use one record per unique game with `url`, `engine`, full `sans` or `pgn`, and `keyMoments` containing `ply`, `san`, `label`, `eval`, `coachTitle`, `coachText`, and `bestMove` when shown.
- For a fast development check, run `node --test test/explain.test.mjs` or `npm run bench:coach -- --focus=<development-or-extra-game-id> --diff`. Use `--cache-missing` when an observation needs a local Stockfish evaluation.
- For broader regression checks, use `npm run bench:coach -- --diff --html` or replay the same saved coach inputs through the candidate. `--export-judge` and `--score-judge` support the historical semantic scorecard. The scorecard supplements direct evidence about rule decisions.
- Run `npm run bench:coach -- --scorecard` for the four measures. Games 21–30 of `chesscom-coach-lines.jsonl` are the frozen set. The benchmark prints only held-out totals. Arrow-mode accuracy uses critical errors with one verifiable green or red/blue branch. Critical-label accuracy counts both missing and extra critical labels. Same-line parity also requires the arrow move and label to match. Read coverage with each measurement.
- Before editing, save an isolated snapshot with `--save-baseline --baseline=/tmp/coach-cycle-baseline.json`. On the candidate use `--diff --baseline=/tmp/coach-cycle-baseline.json --export-judge-changed=/tmp/coach-cycle-judge.jsonl`. The export carries the board and branch context for isolated grading. Append `verdict`, `root_cause`, and `note` with the original fields to `calibration/judge-log.jsonl` to make those grades reusable.

## Completion

Demonstrate the rule set on controlled contrasts and fresh natural games spanning positive play, errors, tactical and positional decisions, and endgames. Show where the recommended branch, primary reason, and affected piece agree. Account for remaining mismatches with concrete evidence of reference variation, context differences, or engine branch differences. Keep iterating while independent examples reveal recurring, reproducible mismatches the local coach could address.
