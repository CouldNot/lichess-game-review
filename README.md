<p align="center"><img src="docs/readme-logo.png" width="96" height="96" alt="Game Review for Lichess logo"></p>
<h1 align="center">Game Review for Lichess</h1>
<p align="center">Free, open-source game review on your computer</p>

![Post-game summary with move ratings and a Game Review button](docs/store-screenshots/01-post-game-summary.jpg)

## What you can do

- See your accuracy and move ratings, from Brilliant to Blunder.
- Jump to key moments on the evaluation graph. Read what happened and follow arrows that show the idea on the board.
- Try a different move and see how it changes the position.
- Customize the extension to choose when the post-game popup appears and whether to show comments, arrows, and hints.

![Game Review analysis showing 45. Rxf6 rated Brilliant](docs/store-screenshots/02-brilliant-move.jpg)

## How it works

The extension fetches the completed game from Lichess. Stockfish runs in your browser and compares what you played with stronger alternatives. The move rating reflects how much the move changes the expected result at your rating level. The accuracy score uses Lichess’s formula.

Game analysis starts after the game ends. Reviews and settings are saved in Chrome’s local extension storage. [Privacy policy](PRIVACY.md)

## Benchmarks vs. Chess.com Game Review and Methodology

We compared our move ratings with Chess.com Game Review on 839 moves set aside for testing.

| % of Chess.com’s own agreement | Match type | Our agreement with Chess.com | Chess.com Fast vs. Maximum |
| --- | --- | ---: | ---: |
| **96%** | Within one rating tier (Best to Blunder) | 91.6% | 95.3% |
| **86%** | Same move rating | 61.3% | 71.6% |

**Brilliant moves.** We found 22 of 28 moves rated Brilliant by Chess.com, with two false positives across 2,228 moves (**precision: 91.7%, recall: 78.6%**).

We tuned move ratings across four skill levels and tested them on separate games. To refine the sacrifice rules, we reviewed examples focused on Brilliant moves. We compared our ratings with Chess.com’s Stockfish Fast reviews. As a baseline, we measured how often Chess.com’s Fast and Maximum reviews agreed on a separate sample. The first column shows our agreement as a share of that baseline.

### How the coach writes comments

The coach replays Stockfish’s lines for the move played, the engine’s best alternative, and the opponent’s reply. It checks the resulting positions for concrete changes such as a fork, a missed capture, or a safer king. It compares the lines to see which changes explain the move rating, ranks the most relevant ideas, and turns them into a short comment. When the board can show the same idea, the coach draws an arrow. We reviewed comments on real games and added automated checks to catch unsupported claims.

See the [full benchmarks](BENCHMARKS.md) for the datasets and key-moment results, and the [coach source](extension/core/coach/) for the explanation logic.

## Install from source

Run `npm ci` and `npm run build`. Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the `extension/` folder.

For your own finished games, sign in to Lichess to see the post-game summary. To review another player’s finished standard game, open its Analysis Board and click **Game Review** in the sidebar.

## Publish an update

Check the published version in the Chrome Web Store dashboard and make sure the latest released source is on GitHub before making changes. Bump the version in `extension/manifest.json` and run `npm version <new-version> --no-git-tag-version` to update both npm metadata files.

Run `npm ci`, `npm run build`, `npm test`, and `npm run release:check -- <published-version>`. Load the unpacked extension and check the toolbar icon, settings popup, and a completed game review. Commit and push the release source, then ZIP the contents of `extension/` with `manifest.json` at the archive root and upload that ZIP. Keep the release ZIP or tag the corresponding source commit in GitHub for recovery.

## About

Game Review for Lichess is an independent project. The extension is licensed under GPL-3.0-or-later.
