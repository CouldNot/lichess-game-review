// Tactical geometry and material helpers shared by move classification and coaching.
import { Chess } from '../../vendor/chess.js';
import { MATERIAL } from '../config.js';
import { exchangeGain } from '../exchange.js';
import { positionKey } from '../position.js';
import {
  DIAG, NAMES, ORTH, RAYS, VAL, isDefendedByPawn, isHangingAfter, isSquareDefendedBy,
  isUndefendedCapture, moveOnBoard, netCaptureValue, sqName, toMoveObj,
} from './board.js';

/**
 * Detect if playing `uci` on `fen` creates a fork:
 * - >= 2 genuinely threatened non-pawn targets (king, greater value than the forker, or a profitable capture), OR
 * - 1 genuinely threatened non-king piece + 1 undefended enemy pawn.
 * Rejects moves where the forking piece immediately hangs, or where a target is a defended lower/equal piece.
 */
export function detectForkTargets(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    if (isHangingAfter(chess, m.to)) return null;
    const oppMoves = chess.moves({ verbose: true });
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const capMoves = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'k');
    // A non-pawn piece is only a genuine fork target if it is strictly higher value than the forker
    // or the forking piece can take it profitably (excluding a mutual equal-value capture).
    const nonPawns = capMoves
      .filter((x) => {
        if (x.captured === 'p') return false;
        if (VAL[x.captured] === VAL[m.piece] && oppMoves.some((om) => om.from === x.to && om.to === m.to)) {
          return false;
        }
        return VAL[x.captured] > VAL[m.piece] || VAL[x.captured] > exchangeGain(new Chess(x.after), x.to);
      });
    if (chess.inCheck()) {
      const king = chess.findPiece({ type: 'k', color: chess.turn() })[0];
      if (chess.attackers(king, m.color).includes(m.to)) nonPawns.push({ captured: 'k', to: king });
    }
    if (nonPawns.length >= 2) return nonPawns.sort((a, b) => VAL[b.captured] - VAL[a.captured]);
    if (nonPawns.length === 1 && nonPawns[0].captured !== 'k') {
      const undefPawn = capMoves.find((x) => x.captured === 'p' && isUndefendedCapture(probe, x));
      if (undefPawn) return [nonPawns[0], undefPawn];
    }
    return null;
  } catch { return null; }
}

export function detectFork(fen, uci) {
  const targets = detectForkTargets(fen, uci);
  return targets && { pieces: targets.slice(0, 2).map((target) => NAMES[target.captured]) };
}

function findPinOrSkewerFromSq(board, f0, r0, pieceType, color, fen) {
  const dirs = RAYS[pieceType];
  if (!dirs) return null;
  for (const [df, dr] of dirs) {
    let first = null, second = null, firstSq = null, secondSq = null;
    for (let step = 1; step < 8; step++) {
      const f = f0 + df * step, r = r0 + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const sq = board[r][f];
      if (!sq) continue;
      if (!first) { first = sq; firstSq = sqName(f, r); }
      else { second = sq; secondSq = sqName(f, r); break; }
    }
    if (!first || !second || first.color === color || second.color === color) continue;
    // Skewer: higher-value piece in front of a valuable piece that can actually be won (higher value than slider OR undefended)
    if (VAL[first.type] > VAL[second.type] && VAL[second.type] >= 3) {
      if (VAL[second.type] > VAL[pieceType] || !isSquareDefendedBy(board, secondSq, second.color)) {
        return { kind: 'skewer', front: NAMES[first.type], back: NAMES[second.type], firstSq, firstType: first.type, secondSq, secondType: second.type };
      }
    }
    // Pin: only real pieces (never pawns); absolute pin to king, or relative pin on non-pawn-defended target
    if (VAL[first.type] < VAL[second.type] && first.type !== 'k' && first.type !== 'p' && VAL[second.type] >= 5) {
      const meaningful = second.type === 'k'
        || (!isDefendedByPawn(board, firstSq, first.color)
          && (VAL[first.type] >= VAL[pieceType] || !isSquareDefendedBy(board, firstSq, first.color)));
      if (meaningful) {
        return { kind: 'pin', front: NAMES[first.type], back: NAMES[second.type], firstSq, firstType: first.type };
      }
    }
  }
  return null;
}

/** Detect if playing slider move `uci` on `fen` creates a new, safe, meaningful pin or skewer. */
export function detectNewPinOrSkewer(fen, uci, replyUci) {
  if (!fen || !uci) return null;
  try {
    const before = new Chess(fen);
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !RAYS[m.piece]) return null;
    if (isHangingAfter(chess, m.to)) return null;
    const f0 = m.to.charCodeAt(0) - 97;
    const r0 = 8 - Number(m.to[1]);
    const res = findPinOrSkewerFromSq(chess.board(), f0, r0, m.piece, m.color, chess.fen());
    if (!res) return null;
    // Reject equal trades where the "pinned" front piece can legally capture the pinner for equal/less value
    if (VAL[res.firstType] <= VAL[m.piece]
      && chess.moves({ square: res.firstSq, verbose: true }).some((x) => x.to === m.to)) return null;
    // Ensure the same piece wasn't already pinned from `m.from` before this move
    const bf = m.from.charCodeAt(0) - 97;
    const br = 8 - Number(m.from[1]);
    const prev = findPinOrSkewerFromSq(before.board(), bf, br, m.piece, m.color, fen);
    if (prev && prev.kind === res.kind && prev.firstSq === res.firstSq) return null;
    if (res.kind === 'skewer' && res.firstType !== 'k') {
      // Reject non-king skewers that can be safely blocked by interposing on a square between slider and front piece (e.g. Bg5-Qe7-Rd8 blocked by f6)
      const [tf, tr] = [res.firstSq.charCodeAt(0) - 97, 8 - Number(res.firstSq[1])];
      const df = Math.sign(tf - f0), dr = Math.sign(tr - r0);
      const between = new Set();
      for (let sf = f0 + df, sr = r0 + dr; sf !== tf || sr !== tr; sf += df, sr += dr) {
        between.add(sqName(sf, sr));
      }
      if (between.size) {
        const canBlockSafely = chess.moves({ verbose: true }).some((blk) => {
          if (!between.has(blk.to)) return false;
          const afterBlk = new Chess(chess.fen());
          afterBlk.move(blk);
          return !isHangingAfter(afterBlk, blk.to);
        });
        if (canBlockSafely) return null;
      }
    }
    if (res.kind === 'skewer' && res.firstType === 'k' && VAL[res.secondType] < VAL[m.piece]
      && replyUci?.slice(0, 2) === res.firstSq) {
      const king = chess.move(toMoveObj(replyUci));
      if (chess.attackers(res.secondSq, king.color).includes(king.to)
        && !detectFreeCapture(chess.fen(), m.to + res.secondSq, { allowTrade: false })) return null;
    }
    return res;
  } catch { return null; }
}

export function detectPinOrSkewer(fen, uci, replyUci) {
  const detail = detectNewPinOrSkewer(fen, uci, replyUci);
  return detail && { kind: detail.kind, front: detail.front, back: detail.back };
}

/** Verify an immediate skewer and the material it wins after the front piece moves. */
function winningDirectSkewer(fen, pv) {
  if (!pv?.[2]) return null;
  const [attack, evade, capture] = pv;
  const skewer = detectNewPinOrSkewer(fen, attack, evade);
  if (skewer?.kind !== 'skewer' || !evade.startsWith(skewer.firstSq) || capture !== attack.slice(2, 4) + skewer.secondSq) return null;
  const move = moveOnBoard(fen, attack);
  if (move.captured) return null;
  const retreat = moveOnBoard(move.after, evade);
  const payoff = retreat && moveOnBoard(retreat.after, capture);
  if (payoff?.captured !== skewer.secondType) return null;
  const value = netCaptureValue(payoff);
  const gain = value - (VAL[retreat.captured] ?? 0);
  return gain > 0 ? { gain, square: skewer.secondSq } : null;
}

export function exposesPieceToWinningSkewer({ fenBefore, fenAfter, uci, bestUci, bestPv, replyUci, replyPv }) {
  if (!bestUci || !uci || uci === bestUci || bestPv?.[0] !== bestUci
    || !bestPv[1] || !replyPv?.[2] || replyPv[0] !== replyUci) return false;
  const played = moveOnBoard(fenBefore, uci);
  if (!played || played.captured || !fenAfter || positionKey(played.after) !== positionKey(fenAfter)) return false;
  const win = winningDirectSkewer(fenAfter, replyPv);
  if (!win || win.square !== played.to) return false;
  const best = moveOnBoard(fenBefore, bestUci);
  return Boolean(best && (winningDirectSkewer(best.after, replyPv)?.gain ?? 0) < win.gain
    && (winningDirectSkewer(best.after, bestPv.slice(1))?.gain ?? 0) < win.gain);
}

/** Detect if moving a piece uncovers a check, a higher-value target, or an undefended piece. */
export function detectDiscoveredAttack(fen, uci) {
  const motif = detectedDiscovery(fen, uci);
  return motif?.kind === 'attack' ? { kind: motif.kind, target: motif.target } : motif;
}

export function detectedDiscovery(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m) return null;
    const board = chess.board();
    const f0 = m.from.charCodeAt(0) - 97;
    const r0 = 8 - Number(m.from[1]);
    for (const [df, dr] of [...DIAG, ...ORTH]) {
      const isDiag = df !== 0 && dr !== 0;
      let slider = null;
      let sliderSq;
      for (let step = 1; step < 8; step++) {
        const f = f0 - df * step, r = r0 - dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color === m.color && (sq.type === 'q' || (isDiag ? sq.type === 'b' : sq.type === 'r'))) {
          slider = sq;
          sliderSq = sqName(f, r);
        }
        break;
      }
      if (!slider || sliderSq === m.to) continue;
      for (let step = 1; step < 8; step++) {
        const f = f0 + df * step, r = r0 + dr * step;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const sq = board[r][f];
        if (!sq) continue;
        if (sq.color !== m.color) {
          if (sq.type === 'k') return { kind: 'check' };
          if (VAL[sq.type] >= 3) {
            const targetSq = sqName(f, r);
            // Equal slider faceoffs usually offer a trade instead of a gain.
            if (VAL[sq.type] <= VAL[slider.type]
              && (sq.type === slider.type || isSquareDefendedBy(board, targetSq, sq.color))) break;
            if (chess.attackers(m.to, sq.color).includes(targetSq)) {
              const escape = chess.moves({ square: targetSq, verbose: true }).find((move) => move.to === m.to);
              // A more valuable target cannot safely escape by capturing a defended blocker.
              if (escape && (VAL[escape.piece] <= VAL[m.piece] || isUndefendedCapture(chess, escape))) break;
            }
            return { kind: 'attack', target: NAMES[sq.type], targetSq, sliderSq };
          }
        }
        break;
      }
    }
    return null;
  } catch { return null; }
}

/** Detect if `uci` on `fen` captures a free/undefended piece (or higher-value piece with lower-value). */
export function detectFreeCapture(fen, uci, { includePawns = false, allowTrade = true } = {}) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || !m.captured) return null;
    if (!includePawns && m.captured === 'p') return null;
    const recaptures = chess.moves({ verbose: true }).filter((x) => x.to === m.to && x.captured);
    if (recaptures.length === 0) return NAMES[m.captured];
    if (allowTrade && VAL[m.captured] > VAL[m.piece]) return NAMES[m.captured];
    return null;
  } catch { return null; }
}

/** A queen move newly gives away the queen when the recommended square keeps it safe. */
export function exposesQueenToFreeCapture({ fenBefore, fenAfter, uci, bestUci, replyUci }) {
  if (!uci || !bestUci || uci === bestUci || uci.slice(0, 2) !== bestUci.slice(0, 2)
    || replyUci?.slice(2, 4) !== uci.slice(2, 4)) return false;
  const played = moveOnBoard(fenBefore, uci);
  if (played?.piece !== 'q' || played.captured || !fenAfter
    || positionKey(played.after) !== positionKey(fenAfter)
    || detectFreeCapture(fenAfter, replyUci, { allowTrade: false }) !== 'queen') return false;
  const best = moveOnBoard(fenBefore, bestUci);
  return Boolean(best && exchangeGain(new Chess(best.after), best.to) === 0);
}

export function firstPieceAlongRay(board, file, rank, df, dr) {
  for (let f = file + df, r = rank + dr; board[r] && f >= 0 && f < 8; f += df, r += dr) {
    if (board[r][f]) return { piece: board[r][f], square: sqName(f, r) };
  }
  return null;
}

/** Detect if playing `uci` on `fen` traps an attacked enemy non-pawn piece (zero safe escapes). */
export function detectTrappedPiece(fen, uci) {
  if (!fen || !uci) return null;
  try {
    const chess = new Chess(fen);
    const m = chess.move(toMoveObj(uci));
    if (!m || chess.inCheck() || isHangingAfter(chess, m.to)) return null;
    // Find enemy non-pawn pieces directly attacked by the moved piece on `m.to`
    const f = chess.fen().split(' ');
    f[1] = m.color;
    f[3] = '-';
    const probe = new Chess(f.join(' '));
    const attacked = probe.moves({ square: m.to, verbose: true })
      .filter((x) => x.captured && x.captured !== 'p' && x.captured !== 'k');
    if (!attacked.length) return null;
    const oppColor = m.color === 'w' ? 'b' : 'w';
    for (const att of attacked) {
      const targetSq = att.to;
      const targetType = att.captured;
      // Only consider pieces threatened profitably (attacker < target) or undefended
      if (VAL[m.piece] >= VAL[targetType] && isSquareDefendedBy(chess.board(), targetSq, oppColor)) continue;
      const escapes = chess.moves({ square: targetSq, verbose: true });
      const hasSafeEscape = escapes.some((esc) => {
        // Capturing an equal/higher-value piece counts as escaping
        if (esc.captured && VAL[esc.captured] >= VAL[targetType]) return true;
        const c2 = new Chess(chess.fen());
        const em = c2.move({ from: esc.from, to: esc.to, promotion: esc.promotion });
        return em && !isHangingAfter(c2, em.to);
      });
      if (!hasSafeEscape && escapes.length <= 4) return NAMES[targetType];
    }
    return null;
  } catch { return null; }
}

/** True if a knight lands on an outpost (ranks 4-6, c-f files, pawn-defended, no enemy pawns can attack it). */
export function isKnightOutpost(board, m) {
  if (m.piece !== 'n') return false;
  const rank = Number(m.to[1]);
  if (m.color === 'w' ? (rank < 4 || rank > 6) : (rank < 3 || rank > 5)) return false;
  if (!'cdef'.includes(m.to[0])) return false;
  if (!isDefendedByPawn(board, m.to, m.color)) return false;
  const f = m.to.charCodeAt(0) - 97;
  const rIdx = 8 - rank;
  const step = m.color === 'w' ? -1 : 1;
  for (let r = rIdx + step; r >= 0 && r < 8; r += step) {
    for (const df of [-1, 1]) {
      const af = f + df;
      if (af < 0 || af > 7) continue;
      const sq = board[r][af];
      if (sq && sq.type === 'p' && sq.color !== m.color) return false;
    }
  }
  return true;
}

function countPieces(fen, color) {
  const c = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  for (const ch of fen.split(' ')[0]) {
    const low = ch.toLowerCase();
    if (!(low in c)) continue;
    const isW = ch === ch.toUpperCase();
    if ((color === 'w') === isW) c[low]++;
  }
  return c;
}
const matScore = (c) => c.q * 9 + c.r * 5 + c.b * 3 + c.n * 3 + c.p;

export function pvNetMaterialChange(fenStart, pv, forColor, { targetSq, sliderSq, fenBefore = fenStart } = {}) {
  if (!fenStart || !pv?.length) return null;
  const oppColor = forColor === 'w' ? 'b' : 'w';
  try {
    const chess = new Chess(fenStart);
    let lastQuietFen = fenStart;
    let targetPresent = Boolean(targetSq);
    let sliderPresent = Boolean(sliderSq);
    let targetCaptured = false;
    let settledTargetCapture = false;
    const moves = pv.slice(0, MATERIAL.plies);
    for (let k = 0; k < moves.length; k++) {
      const m = chess.move(toMoveObj(moves[k]));
      if (!m) break;
      if (k === 0 && !m.captured && !chess.inCheck() && !targetSq) return null;
      if (targetPresent && (m.from === targetSq || m.to === targetSq)) {
        targetCaptured = sliderPresent && m.from === sliderSq && m.to === targetSq && Boolean(m.captured);
        targetPresent = false;
      }
      if (m.from === sliderSq || m.to === sliderSq) sliderPresent = false;
      const next = moves[k + 1];
      const nextIsCapture = Boolean(next && chess.get(next.slice(2, 4)));
      const pendingRecapture = !next && Boolean(m.captured) &&
        chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (!nextIsCapture && !pendingRecapture) {
        lastQuietFen = chess.fen();
        settledTargetCapture = targetCaptured;
      }
    }
    const bMe = countPieces(fenBefore, forColor);
    const aMe = countPieces(lastQuietFen, forColor);
    const bOpp = countPieces(fenBefore, oppColor);
    const aOpp = countPieces(lastQuietFen, oppColor);
    const netDelta = (matScore(aMe) - matScore(aOpp)) - (matScore(bMe) - matScore(bOpp));
    return { netDelta, bMe, aMe, bOpp, aOpp, settledTargetCapture };
  } catch { return null; }
}

/** A check can uncover a queen attack and retain it until the queen is lost. */
export function exposesQueenToDiscoveredAttack({ fenBefore, fenAfter, uci, bestUci, bestPv, replyUci, replyPv }) {
  if (!bestUci || uci === bestUci || !replyPv?.[2] || replyPv[0] !== replyUci || bestPv?.[0] !== bestUci) return false;
  const threat = moveOnBoard(fenAfter, replyUci);
  if (!threat?.san.endsWith('+')) return false;
  const discovery = detectedDiscovery(fenAfter, replyUci);
  if (discovery?.kind !== 'attack' || discovery.target !== 'queen') return false;
  const line = pvNetMaterialChange(fenAfter, replyPv, threat.color, { ...discovery, fenBefore });
  if (!line?.settledTargetCapture || line.netDelta < VAL.n) return false;
  const best = moveOnBoard(fenBefore, bestUci);
  if (!best) return false;
  const sameThreat = detectedDiscovery(best.after, replyUci);
  if (sameThreat?.targetSq === discovery.targetSq) return false;
  return !(pvNetMaterialChange(best.after, bestPv.slice(1), threat.color, { ...discovery, fenBefore })?.settledTargetCapture);
}

/** A forcing setup (check or capture) can set up a discovered attack winning material. */
export function winsThroughDelayedDiscovery(fen, pv) {
  if (!pv?.[4]) return false;
  const setup = moveOnBoard(fen, pv[0]);
  if (!setup || (!setup.san.endsWith('+') && !setup.captured)) return false;
  const response = moveOnBoard(setup.after, pv[1]);
  const reveal = response && moveOnBoard(response.after, pv[2]);
  if (!reveal) return false;
  const discovery = detectedDiscovery(response.after, pv[2]);
  if (discovery?.kind !== 'attack') return false;

  // Case A: Checking discovery (e.g. Bxf3 Bxf3 Bh2+ Kxh2 Rxd1) where the uncovered slider wins the target after the king deals with check
  if (reveal.san.endsWith('+')) {
    const evade = moveOnBoard(reveal.after, pv[3]);
    const payoff = evade && moveOnBoard(evade.after, pv[4]);
    if (payoff && payoff.from === discovery.sliderSq && payoff.to === discovery.targetSq && payoff.captured) {
      const afterPayoff = new Chess(payoff.after);
      const cost = exchangeGain(afterPayoff, payoff.to);
      const balance = (VAL[setup.captured] ?? 0) - (VAL[response.captured] ?? 0)
        + (VAL[reveal.captured] ?? 0) - (VAL[evade.captured] ?? 0)
        + (VAL[payoff.captured] ?? 0) - cost;
      if (balance > 0) return true;
    }
  }

  // Case B: Check-setup double attack where the moving piece itself wins a second target
  if (!setup.san.endsWith('+')) return false;
  const pass = reveal.after.split(' ');
  pass[1] = reveal.color;
  pass[3] = '-';
  const threatFen = pass.join(' ');
  const sliderCapture = moveOnBoard(threatFen, discovery.sliderSq + discovery.targetSq);
  if (netCaptureValue(sliderCapture) <= 0) return false;
  const targets = new Map(new Chess(threatFen).moves({ square: reveal.to, verbose: true })
    .filter((move) => move.captured && move.captured !== 'p' && move.to !== discovery.targetSq
      && netCaptureValue(move) > 0)
    .map((move) => [move.to, move.captured]));
  if (!targets.size) return false;

  const chess = new Chess(reveal.after);
  let balance = (VAL[setup.captured] ?? 0) + (VAL[reveal.captured] ?? 0) - (VAL[response.captured] ?? 0);
  try {
    for (const uci of pv.slice(3, MATERIAL.plies + 1)) {
      const move = chess.move(toMoveObj(uci));
      if (move.to === reveal.to) return false;
      if (move.from === reveal.to) {
        const gain = netCaptureValue(move);
        return targets.get(move.to) === move.captured && gain > 0 && balance + gain > 0;
      }
      balance += (move.color === reveal.color ? 1 : -1) * (VAL[move.captured] ?? 0);
      targets.delete(move.from);
      targets.delete(move.to);
    }
  } catch {}
  return false;
}

// ---------------- Tier 2 & 3: Concrete Piece Actions & Positional Principles ----------------
