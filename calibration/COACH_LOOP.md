# Chess coach replication

Make the local coach a demonstrable near-replica of Chess.com Game Review's observable decisions. Reproduce when a reason fires, which move or reply it explains, which reason takes priority, and which pieces or squares it refers to. The same local inputs produce the same local result.

## Iteration

Group three to five independently verified fixes in one candidate when the evidence is available. During development, run the focused test or replay for each affected branch. Run the full tests, invariant replay, and blind check once for the combined candidate before release. Carry forward a grade when the label and explanation are identical.

1. **Pick a mismatch.** Use a development review, a fresh game, or an observed contrast. Write down what you expect to change the reference's decision and what should stay the same.
2. **Collect the smallest useful evidence.** Use the browser to review positions that isolate the factor. Keep a nearby negative control. Record the full FEN, played move, reference label and text, recommended move or reply if shown, URL, and relevant preceding moves or review context. Replay the moves legally before using the observation.
3. **Explain the decision.** Compare the local recommendation, reply, and reason. When the engines choose different moves, compare the reasoning on the same branch when possible. Record which disagreement comes from move selection and which comes from the coach rule.
4. **Implement and test the rule.** Use general chess conditions. Add a focused regression for the trigger and its negative control. Start with the controlled replayer and relevant development games. Reuse evaluated positions and existing judgments for identical inputs. Run broader checks when a candidate is worth releasing.
5. **Check that it generalizes.** Try fresh natural Key Moments and contrast pairs that were absent from development. Inspect factual disagreements and recurring priority errors. Use blinded aggregates when they help detect regressions. Accept changes that reproduce independently observed decisions without introducing a systematic correctness regression.
6. **Ship and continue.** Bump `CONFIG_VERSION` for runtime rule changes, run `npm test` and an invariant check, then commit, push to `origin/main`, and refresh `lichess-game-review.zip`. Record which decisions now match, the evidence used, and the remaining gaps.

## Wording and context

Group wording variants by their underlying condition, move or reply, motif, and piece targets. Reimport the same FEN and continuation when a difference might be wording variation. Record each sampled result. If different reasons still appear, vary the surrounding game or review context and record which differences are reproducible. Where two supported reasons coexist, a deterministic explanation can cover both. Keep inconsistent or unverifiable reference claims as observations and use legal board facts in the local output.

## Evidence and commands

- Controlled observations belong in [coach-contrasts.jsonl](coach-contrasts.jsonl). Replay with `node calibration/replay-coach-contrasts.mjs calibration/coach-contrasts.jsonl [candidate-directory] [--aligned]`.
- Store fresh natural reviews in `chesscom-coach-extra.jsonl`. Use one record per unique game with `url`, `engine`, full `sans` or `pgn`, and `keyMoments` containing `ply`, `san`, `label`, `eval`, `coachTitle`, `coachText`, and `bestMove` when shown.
- For a fast development check, run `node --test test/explain.test.mjs` or `npm run bench:coach -- --focus=<development-or-extra-game-id> --diff`. Use `--cache-missing` when an observation needs a local Stockfish evaluation.
- For broader regression checks, use `npm run bench:coach -- --diff --html` or replay the same saved coach inputs through the candidate. `--export-judge` and `--score-judge` support the historical semantic scorecard. The scorecard supplements direct evidence about rule decisions.

## Completion

Demonstrate the rule set on controlled contrasts and fresh natural games spanning positive play, errors, tactical and positional decisions, and endgames. Show where the recommended branch, primary reason, and affected piece agree. Account for remaining mismatches with concrete evidence of reference variation, context differences, or engine branch differences. Keep iterating while independent examples reveal recurring, reproducible mismatches the local coach could address.
