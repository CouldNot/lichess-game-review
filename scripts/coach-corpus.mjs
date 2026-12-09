import fs from 'node:fs';
import { Chess } from '../extension/vendor/chess.js';
import { preparePlies } from '../extension/core/analyze.js';
import { positionKey } from '../extension/core/position.js';

function loadJsonl(path) {
  if (!fs.existsSync(path)) return [];
  return fs.readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function pgnToSans(pgn) {
  if (!pgn) return [];
  const ch = new Chess();
  try {
    ch.loadPgn(pgn);
    return ch.history();
  } catch {
    return [];
  }
}

export function loadCorpus(path) {
  if (path) {
    const { games, evals } = JSON.parse(fs.readFileSync(path, 'utf8'));
    return { games, evals: new Map(evals) };
  }
  const evals = new Map();
  for (const p of [
    'calibration/cache/evals-sf30.jsonl',
    'calibration/cache/evals-bril120.jsonl',
    'calibration/cache/evals-extra.jsonl',
  ]) {
    for (const r of loadJsonl(p)) {
      if (r.fen && r.lines && !evals.has(r.fen)) evals.set(r.fen, r.lines);
    }
  }

  // Collect unique games by move-list signature
  const seen = new Set();
  const games = [];
  const sources = [
    'calibration/chesscom-coach-lines.jsonl',
    'calibration/chesscom-coach-extra.jsonl',
    'calibration/chesscom-reviews.jsonl',
    'calibration/chesscom-reviews-2.jsonl',
    'calibration/chesscom-reviews-brilliant-balanced.jsonl',
  ];

  // Also map URL -> SANs from PGN sources so coach-lines games without PGN can be hydrated
  const sansByUrl = new Map();
  const ratingsByUrl = new Map();
  for (const src of sources) {
    for (const g of loadJsonl(src)) {
      const ratings = readRatings(g);
      if (ratings.length && g.url) ratingsByUrl.set(g.url, ratings);
      const sans = g.sans || (g.pgn ? pgnToSans(g.pgn) : (g.moves ? g.moves.map((m) => m.san).filter(Boolean) : []));
      if (sans.length && g.url) sansByUrl.set(g.url, sans);
    }
  }

  for (const src of sources) {
    for (const g of loadJsonl(src)) {
      const sans = g.sans || (g.pgn ? pgnToSans(g.pgn) : null) || (g.url ? sansByUrl.get(g.url) : null) || (g.moves ? g.moves.map((m) => m.san).filter(Boolean) : null);
      if (!sans?.length) continue;
      const sig = sans.join(' ');
      if (seen.has(sig)) continue;
      seen.add(sig);
      const id = (g.url || `${src}#${games.length}`).split('/').at(-1);
      games.push({ id, sans, src, ratings: ratingsByUrl.get(g.url) ?? [] });
    }
  }
  return { evals, games };
}

function readRatings(game) {
  const pgn = game.pgn ?? '';
  const ratings = [game.whiteRating ?? game.white?.rating, game.blackRating ?? game.black?.rating,
    ...Array.from(pgn.matchAll(/\[(?:White|Black)Elo "(\d+)"\]/g), (m) => Number(m[1]))];
  return ratings.map(Number).filter((rating) => rating > 0);
}

// Most source games have only partial cache coverage. Stop at the first missing position
// before computing material and legal-move features for the whole game.
export function prepareCachedPlies(game, book, evals) {
  const board = new Chess();
  for (const san of game.sans) {
    const before = board.fen();
    board.move(san);
    if (!evals.has(before) && !Object.hasOwn(book, positionKey(board.fen()))) return null;
  }
  return preparePlies(game.sans, book);
}
