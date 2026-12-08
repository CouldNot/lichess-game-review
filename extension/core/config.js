// Every tunable number lives here. Changing any of them must bump CONFIG_VERSION,
// which invalidates cached reviews (results are cached per version).
export const CONFIG_VERSION = '125';

// Switch to 'v1' to use the original coach.
export const COACH_ENGINE = 'v2';

// Mode for PV-verified tactical motif classifier ported from ornicar/lichess-puzzler (tagger/cook.py):
//   'primary'  = cook.py leads on tactical Blunders/Mistakes/Misses (with piece names)
//   'fallback' = cook.py only upgrades vague fallbacks
//   'off'      = completely disabled
export const PUZZLER_MODE = 'primary';

export const ENGINE = {
  name: 'stockfish-19-lite-single',
  nodes: 200_000,   // fixed node budget: results depend only on the game, never the machine
  multiPv: 2,
  hashMb: 16,
};

// Expected-points loss thresholds (upper bounds, inclusive).
export const EP = {
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.10,
  mistake: 0.20,
};

// A move that loses no more than this vs. the engine's top move is within search noise
// (about 1-2 cp near equality) and counts as Best.
export const BEST_TOLERANCE = 0;

export const BOOK_MAX_PLY = 14;

export const MATE_VERIFICATION = {
  nodes: 500_000,
  minBestCp: 1500,
  maxPlayedCp: 800,
  minDropCp: 600,
};

export const PRESSURE_VERIFICATION = {
  nodes: 800_000,
  maxShallowDropCp: 100,
  maxShallowLeadCp: 20,
  minDeepLeadCp: 15,
};

// chess.com: "a blunder must lose material or allow a forced checkmate"; otherwise it is a
// Mistake (or a Miss, if it missed a chance). Material is read off the engine's best line,
// up to MATERIAL_PLIES half-moves deep, at the last point where no capture is pending.
export const MATERIAL = {
  values: { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 },
  plies: 6,
  recaptureTailPlies: 3,
  blunderLoss: 1,   // pawns of material a blunder must lose (tuned on chess.com reviews)
};

// chess.com: "a Brilliant move is when you find a good piece sacrifice", which is the best or
// nearly best move, "you should not be in a bad position after", and "you should not be
// completely winning even if you hadn't found the move".
export const BRILLIANT = {
  minSacrifice: 1,     // material (pawns) the move newly leaves en prise, by static exchange
  maxLoss: 0.05,       // best or nearly best (tuned across 120 Brilliant + 30 Stockfish games)
  minEpAfter: 0.45,    // not in a bad position after the move
  maxEpWithout: 0.975, // the second-best move must not already be completely winning
  nonTopMinGap: 0.005, // non-top moves must still have a meaningful gap over the 2nd-best move
  noKingMoves: true,   // king moves (not castling) are not Brilliant: chess.com almost never marks one
};

export const GREAT = {
  onlyMoveGap: 0.09,      // best vs 2nd-best EP gap for an "only move"
  punishGap: 0.09,        // gap needed when punishing the opponent's error
  alreadyWonEp: 0.97,     // no Great when the mover is completely winning anyway
};

// Outcome buckets on EP: losing < equal < winning (tuned on chess.com Stockfish reviews).
export const BUCKET = { equal: 0.35, winning: 0.60 };

// Everything the classifier reads, in one object, so the calibration harness can try
// alternative values without touching the defaults above.
export const CLASSIFY = {
  winK: 0.0042,        // slope of the win-probability curve at refRating (tuned on chess.com Stockfish)
  winKPerKRating: 0.5, // log-growth of that slope per 1000 rating points: stronger players, steeper curve
  refRating: 1500,
  evalMap: null,      // optional map of our evaluations onto chess.com's scale (see calib-evalmap.mjs)
  carry: false,       // carry the evaluation forward after top moves (chess.com does; measured no gain)
  ep: EP,
  bestTolerance: BEST_TOLERANCE,
  bookMaxPly: BOOK_MAX_PLY,
  blunderLoss: MATERIAL.blunderLoss,
  brilliant: BRILLIANT,
  great: GREAT,
  bucket: BUCKET,
};

// Popup: first three non-zero categories in this order.
export const POPUP_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book'];

// Lichess game statuses that mean "the game is over". Anything else (created, started, ...)
// is treated as in progress and the engine must not run.
export const FINISHED_STATUSES = new Set([
  'mate', 'resign', 'stalemate', 'timeout', 'draw', 'outoftime', 'cheat',
  'noStart', 'unknownFinish', 'insufficientMaterialClaim', 'variantEnd',
]);
