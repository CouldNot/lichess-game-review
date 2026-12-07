import { Chess } from '../vendor/chess.js';
import { MATERIAL } from './config.js';
import { exchangeGain } from './exchange.js';

function materialAfterEvasion(fen, pv) {
  const chess = new Chess(fen);
  const mover = chess.turn();
  let balance = 0;
  let queenLostAt = null;
  let freeQueen = false;
  let discovery;
  let discoveredCheck = false;
  let quietAfterLoss = false;
  let last;
  let plies = 0;
  for (const uci of pv.slice(0, MATERIAL.plies + 2)) {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (move.promotion) return null;
    plies++;
    last = move;
    if (queenLostAt && !move.captured) {
      quietAfterLoss = true;
      break;
    }
    const friendly = move.color === mover;
    if (plies === 2 && chess.inCheck()) {
      const king = chess.findPiece({ type: 'k', color: mover })[0];
      const queens = chess.findPiece({ type: 'q', color: mover });
      if (chess.attackers(king, move.color).some((square) => square !== move.to)) {
        const target = queens.find((queen) => chess.attackers(queen, move.color).includes(move.to));
        if (target) discovery = { attacker: move.to, target };
      }
    }
    balance += (friendly ? 1 : -1) * (MATERIAL.values[move.captured] ?? 0);
    if (queenLostAt === null && !friendly && move.captured === 'q') {
      queenLostAt = plies;
      discoveredCheck = discovery?.attacker === move.from && discovery.target === move.to;
      freeQueen = plies === 2 && balance === -MATERIAL.values.q && exchangeGain(chess, move.to) === 0;
    }
    if (plies > 2 && discovery && (move.from === discovery.attacker || move.from === discovery.target
      || move.to === discovery.attacker || move.to === discovery.target)) discovery = null;
  }
  if (!quietAfterLoss && last?.captured
    && chess.moves({ verbose: true }).some((move) => move.to === last.to && move.captured)) return null;
  return { loss: -balance, queenLostAt, freeQueen, discoveredCheck, plies };
}

/** Identify a king evasion that loses more material than the recommended defense. */
export function queenLossAfterEvasion({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, bestScore, playedScore }) {
  if (!fenBefore || !uci || uci === bestUci || !bestUci || bestPv?.[0] !== bestUci
    || !replyUci || replyPv?.[0] !== replyUci) return null;
  try {
    const before = new Chess(fenBefore);
    if (!before.inCheck() || before.get(uci.slice(0, 2))?.type !== 'k') return null;
    const actual = materialAfterEvasion(fenBefore, [uci, ...replyPv]);
    if (!actual?.queenLostAt || actual.loss < 4) return null;
    const best = materialAfterEvasion(fenBefore, bestPv);
    if (!best || (!best.queenLostAt && best.plies < actual.queenLostAt)) return null;
    if (actual.loss - best.loss >= 2) return actual;
    if (actual.discoveredCheck && !best.discoveredCheck && best.queenLostAt && actual.loss === best.loss
      && bestScore?.cp - playedScore?.cp >= 100) return actual;
    return null;
  } catch { return null; }
}
