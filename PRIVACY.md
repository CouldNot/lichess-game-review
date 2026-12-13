# Privacy policy for Game Review for Lichess

Game Review for Lichess is an independent Chrome extension that analyzes completed Lichess games on your computer.

## Information the extension uses

- **Lichess usernames.** The extension reads your signed-in Lichess username from the page and compares it with the player names in the game data to identify your games. It uses player names when displaying a review.
- **Lichess game pages and game data.** The extension reads the Lichess game URL to identify the game. It requests the game record from Lichess over HTTPS using the game ID. The record can include moves, results, player names, ratings, and opening information. The extension uses this information to display the post-game summary and analyze completed games. It also uses moves played on the analysis board to review variations.

## Where your data goes

Stockfish analysis runs on your computer. The extension saves review results and preferences in Chrome's local extension storage. Review results are stored by game ID so they can be reopened. These records remain in local storage until it is cleared or the extension is uninstalled.

The extension contacts Lichess to retrieve game records. It does not send your reviews, settings, or username to the extension developer or to analytics or advertising services. It does not collect your Lichess password or access your browser's history database.

The extension's use of data complies with the Chrome Web Store User Data Policy, including its Limited Use requirements. We do not sell user data, use or transfer it for purposes unrelated to game review, or use it for lending or creditworthiness decisions.

## Contact

For privacy questions, use the project's [GitHub issue tracker](https://github.com/CouldNot/lichess-game-review/issues). Avoid including private information in public issues.
