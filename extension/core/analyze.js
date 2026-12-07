// Analysis pipeline, independent of how the engine is run (browser workers or Node processes).
import { Chess } from '../vendor/chess.js';
import { classifyPlies } from './classify.js';
import { countLabels, popupCounters } from './counters.js';
import { gameAccuracy } from './accuracy.js';
import { markKeyMoments } from './keymoments.js';
import { explainMove } from './explain.js';
import { positionKey } from './position.js';
import { negate } from './winprob.js';
import { BOOK_MAX_PLY, CONFIG_VERSION, ENGINE, MATERIAL } from './config.js';

/** Material balance in pawns from `color`'s point of view ('w' or 'b'). */
export function materialBalance(fen, color) {
  let total = 0;
  for (const ch of fen.split(' ')[0]) {
    const v = MATERIAL.values[ch.toLowerCase()];
    if (v === undefined) continue;
    total += (ch === ch.toUpperCase() ? 1 : -1) * v;
  }
  return color === 'w' ? total : -total;
}

/**
 * Follow an engine line from `fen` and return `color`'s material balance at the first quiet
 * point: after at least the first reply, where the next move in the line is not a capture
 * (so an exchange in progress is counted whole). Gives up at MATERIAL.plies half-moves and
 * uses the balance there; deeper parts of a fixed-node line are too unreliable.
 */
export function settledBalance(fen, pv, color) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, MATERIAL.plies);
  for (let k = 0; k < moves.length; k++) {
    try { chess.move({ from: moves[k].slice(0, 2), to: moves[k].slice(2, 4), promotion: moves[k][4] }); }
    catch { break; }
    const next = moves[k + 1];
    const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
    if (k >= 1 && !nextIsCapture) break;
  }
  return materialBalance(chess.fen(), color);
}

/**
 * Follow an engine line up to MATERIAL.plies half-moves and return `color`'s material balance
 * at the *last* quiet point (where the next move is not a capture). Unlike settledBalance,
 * this sees 2-move tactical forks/pins where the capture happens after a quiet reply.
 */
function deepQuietBalance(fen, pv, color) {
  const chess = new Chess(fen);
  const moves = (pv || []).slice(0, MATERIAL.plies);
  let lastQuiet = materialBalance(fen, color);
  for (let k = 0; k < moves.length; k++) {
    try { chess.move({ from: moves[k].slice(0, 2), to: moves[k].slice(2, 4), promotion: moves[k][4] }); }
    catch { break; }
    const next = moves[k + 1];
    const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
    if (!nextIsCapture) lastQuiet = materialBalance(chess.fen(), color);
  }
  return lastQuiet;
}

/**
 * True if the opponent's best reply creates a fork (the moved piece simultaneously attacks
 * >= 2 non-pawn pieces, or gives check while attacking a non-pawn piece). Catches tactical
 * refutations like 27.b3 -> 27...Bf5 even when Stockfish's PV is truncated by a hash hit.
 */
function isForkReply(fenAfter, replyUci) {
  if (!fenAfter || !replyUci) return false;
  try {
    const chess = new Chess(fenAfter);
    const m = chess.move({ from: replyUci.slice(0, 2), to: replyUci.slice(2, 4), promotion: replyUci[4] });
    if (!m) return false;
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const targets = probe.moves({ square: m.to, verbose: true }).filter((x) => x.captured && x.captured !== 'p');
    return targets.length + (chess.inCheck() ? 1 : 0) >= 2;
  } catch { return false; }
}

/**
 * Static exchange: what the side to move gains by capturing on `square`, if it captures
 * with its least valuable piece each time and either side may stop. Uses legal moves, so
 * pins and x-rays are handled by replaying the exchange.
 */
function exchangeGain(chess, square) {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  const value = (p) => (p === 'k' ? 100 : MATERIAL.values[p]);
  captures.sort((a, b) => value(a.piece) - value(b.piece));
  const m = captures[0];
  chess.move(m);
  const gain = MATERIAL.values[m.captured] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** The most the opponent (to move in `chess`) can win by capturing one of `color`'s pieces (not pawns or king). */
function mostEnPrise(chess, color) {
  let most = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== color || sq.type === 'p' || sq.type === 'k') continue;
      most = Math.max(most, exchangeGain(chess, sq.square));
    }
  }
  return most;
}

/**
 * How much material (pawns) the mover has just offered: the most the opponent can win by
 * capturing any of the mover's pieces (not pawns or king), minus what the move itself captured.
 */
export function sacrificedMaterial(fenAfter, moverColor, capturedValue) {
  return mostEnPrise(new Chess(fenAfter), moverColor) - capturedValue;
}

/**
 * The sacrifice the move itself makes. A piece that was already en prise before the move is not a
 * new offer, so only the increase counts, unless the piece en prise is the one that just moved
 * (it moved from one attacked square to another). Before the move, "en prise" is measured as if
 * the opponent were to move; when the mover is in check that can't be asked, so nothing counts as
 * already en prise.
 */
export function newSacrifice(fenBefore, fenAfter, move, capturedValue) {
  const after = sacrificedMaterial(fenAfter, move.color, capturedValue);
  const before = new Chess(fenBefore);
  let already = 0;
  if (!before.inCheck()) {
    const f = fenBefore.split(' ');
    f[1] = f[1] === 'w' ? 'b' : 'w';
    f[3] = '-';
    already = mostEnPrise(new Chess(f.join(' ')), move.color);
  }
  if (after > already) return after - already;
  const chess = new Chess(fenAfter);
  const moved = exchangeGain(chess, move.to) - capturedValue;
  return moved >= after ? after : 0;
}

/** Replay SAN moves; record what classification needs for each ply. */
export function preparePlies(sans, book) {
  const chess = new Chess();
  return sans.map((san, i) => {
    const fenBefore = chess.fen();
    const legalMoves = chess.moves().length;
    const m = chess.move(san);
    const fenAfter = chess.fen();
    return {
      ply: i + 1,
      color: m.color === 'w' ? 'white' : 'black',
      san: m.san,
      uci: m.from + m.to + (m.promotion || ''),
      to: m.to,
      captured: Boolean(m.captured),
      legalMoves,
      book: Object.hasOwn(book, positionKey(fenAfter)),
      fenBefore,
      fenAfter,
      terminal: chess.isCheckmate() ? 'mate' : (chess.isStalemate() || chess.isInsufficientMaterial()) ? 'draw' : null,
      sacrifice: chess.isGameOver() ? 0 : newSacrifice(fenBefore, fenAfter, m, m.captured ? MATERIAL.values[m.captured] : 0),
    };
  });
}

/**
 * Positions the engine must search: the position before every non-book, non-forced move
 * (best and 2nd-best) and the position after it (score of the played move). Book moves
 * need nothing for the counters.
 */
export function positionsToSearch(prepared) {
  const fens = new Set();
  prepared.forEach((p, i) => {
    if ((p.book && i < BOOK_MAX_PLY) || p.legalMoves === 1) return;
    fens.add(p.fenBefore);
    if (!p.terminal) fens.add(p.fenAfter);
  });
  return [...fens];
}

/** Everything the classifier needs per ply. Independent of thresholds, so it can be reused. */
export function classificationInput(prepared, evals) {
  return prepared.map((p) => {
    const before = evals.get(p.fenBefore);
    const after = evals.get(p.fenAfter);
    const me = p.color === 'white' ? 'w' : 'b';
    const base = materialBalance(p.fenBefore, me);
    return {
      ...p,
      best: before?.[0],
      second: before?.[1],
      reply: after?.[0]?.uci ?? null,
      replyScore: after?.[0]?.score ?? null,
      replyPv: after?.[0]?.pv ?? null,
      allowsMate: Boolean(after?.[0]?.score && 'mate' in after[0].score && after[0].score.mate > 0),
      allowsFork: isForkReply(p.fenAfter, after?.[0]?.uci ?? null),
      // material the mover ends up with vs. before the move, after the opponent's best reply line
      playedMaterial: after ? settledBalance(p.fenAfter, after[0].pv, me) - base
        : materialBalance(p.fenAfter, me) - base,
      deepMaterial: after ? deepQuietBalance(p.fenAfter, after[0].pv, me) - base
        : materialBalance(p.fenAfter, me) - base,
      played: p.terminal === 'mate' ? { mate: 1 }
        : p.terminal === 'draw' ? { cp: 0 }
        : after ? negate(after[0].score) : undefined,
    };
  });
}

/** evals: Map fen -> [{uci, score, pv}, ...] (MultiPV lines, side-to-move POV). */
export function buildReview(prepared, evals, params) {
  return labelPlies(classificationInput(prepared, evals), params);
}

function uciToSan(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return m ? m.san : null;
  } catch { return null; }
}

/**
 * Convert up to `maxMoves` plies of a UCI PV into structured `{ uci, san, num, from, to, board }`
 * steps, trimming trailing quiet moves after the tactical sequence resolves.
 */
export function pvToLineMoves(fen, pv, maxMoves = 5) {
  if (!fen || !pv || pv.length < 2) return null;
  try {
    const c = new Chess(fen);
    let moveNum = Number(fen.split(' ')[5]) || 1;
    const raw = [];
    for (let k = 0; k < Math.min(pv.length, maxMoves); k++) {
      const turn = c.turn();
      const uci = pv[k];
      const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (!m) break;
      const num = turn === 'w' ? `${moveNum}.` : (k === 0 ? `${moveNum}...` : '');
      if (turn === 'b') moveNum++;
      raw.push({
        uci, san: m.san, num, from: m.from, to: m.to,
        board: c.fen().split(' ')[0],
        forcing: Boolean(m.captured || c.inCheck()),
      });
    }
    if (raw.length < 2) return null;
    // Trim trailing quiet moves: stop right after the last capture/check (min 2 plies),
    // or cap at 3 plies if the continuation is purely positional.
    let lastForcing = -1;
    for (let k = 1; k < raw.length; k++) if (raw[k].forcing) lastForcing = k;
    const end = lastForcing >= 1 ? lastForcing + 1 : Math.min(raw.length, 3);
    return raw.slice(0, end).map(({ uci, san, num, from, to, board }) => ({ uci, san, num, from, to, board }));
  } catch { return null; }
}

/** Format up to `maxMoves` plies of a UCI PV into numbered SAN notation (e.g. "19. Bxd5 Qxd5 20. Qa4+"). */
export function pvToSanLine(fen, pv, maxMoves = 5) {
  const steps = pvToLineMoves(fen, pv, maxMoves);
  return steps ? steps.map((s) => (s.num ? `${s.num} ${s.san}` : s.san)).join(' ') : null;
}

export function labelPlies(input, params, { openingName = null } = {}) {
  const labels = classifyPlies(input, params);
  const plies = input.map((p, i) => {
    const isTop = Boolean(p.best && p.uci === p.best.uci);
    const moverScore = isTop ? p.best.score : p.played;
    const evalAfter = moverScore ? (p.color === 'white' ? moverScore : negate(moverScore)) : null;
    const bestUci = p.best ? p.best.uci : null;
    const replyUci = p.reply ?? null;
    const tacticalError = labels[i].label === 'blunder'
      || (labels[i].label === 'mistake' && ((p.deepMaterial ?? p.playedMaterial ?? 0) <= -1 || Boolean(p.allowsMate) || Boolean(p.allowsFork)));
    return {
      ply: p.ply, color: p.color, san: p.san, uci: p.uci,
      from: p.uci.slice(0, 2), to: p.to,
      best: bestUci,
      bestSan: bestUci ? (isTop ? p.san : uciToSan(p.fenBefore, bestUci)) : null,
      reply: replyUci,
      replySan: replyUci ? uciToSan(p.fenAfter, replyUci) : null,
      tacticalError,
      evalAfter,
      label: labels[i].label,
      loss: round(labels[i].loss),
      gap: round(labels[i].gap),
    };
  });
  const keys = markKeyMoments(plies, params);
  return plies.map((p, i) => {
    const explanation = explainMove({
      label: p.label, san: p.san, uci: p.uci, color: p.color,
      keyMoment: keys[i], tacticalError: p.tacticalError,
      fenBefore: input[i].fenBefore, fenAfter: input[i].fenAfter,
      bestUci: p.best, bestSan: p.bestSan, bestScore: input[i].best?.score ?? null,
      replyUci: p.reply, replySan: p.replySan, replyScore: input[i].replyScore ?? null,
      replyPv: input[i].replyPv ?? null,
      prevLabel: i > 0 ? plies[i - 1].label : null,
      openingName,
    });
    // Skip "Show line" for 1-move obvious motifs where the board arrow already tells the whole story.
    const isOneMoveObvious = /^This hangs a |^This allows checkmate in 1\.|^This misses a free /.test(explanation)
      || (p.label === 'miss' && input[i].best?.score?.mate === 1);
    const lineFromBefore = !p.tacticalError && (p.label === 'miss' || p.label === 'mistake');
    const lineMoves = isOneMoveObvious ? null
      : p.tacticalError
        ? pvToLineMoves(input[i].fenAfter, input[i].replyPv, 5)
        : lineFromBefore
          ? pvToLineMoves(input[i].fenBefore, input[i].best?.pv, 5)
          : null;
    const line = lineMoves ? lineMoves.map((s) => (s.num ? `${s.num} ${s.san}` : s.san)).join(' ') : null;
    return {
      ...p,
      keyMoment: keys[i],
      line,
      lineMoves,
      lineFromBefore: Boolean(lineMoves && lineFromBefore),
      explanation,
    };
  });
}

function round(x) { return Math.round(x * 1e4) / 1e4; }

/**
 * @param {{sans:string[], book:object, evaluate:(fens:string[], onDone:(n:number)=>void)=>Promise<Map>,
 *          onProgress?:(done:number,total:number)=>void}} args
 */
/**
 * @param ratings  {white, black} on chess.com's scale (see chessComRating); missing means refRating.
 */
export async function analyzeGame({ sans, book, evaluate, ratings = {}, openingName = null, onProgress = () => {} }) {
  const prepared = preparePlies(sans, book);
  const fens = positionsToSearch(prepared);
  onProgress(0, fens.length);
  const evals = await evaluate(fens, (done) => onProgress(done, fens.length));
  const input = classificationInput(prepared, evals).map((p) => ({ ...p, rating: ratings[p.color] }));
  const plies = labelPlies(input, undefined, { openingName });
  const accuracy = gameAccuracy(plies);
  const summary = {};
  for (const color of ['white', 'black']) {
    const counts = countLabels(plies.filter((p) => p.color === color).map((p) => p.label));
    summary[color] = { counts, popup: popupCounters(counts), accuracy: accuracy[color] };
  }
  return { configVersion: CONFIG_VERSION, engine: { ...ENGINE }, positions: fens.length, plies, summary };
}
