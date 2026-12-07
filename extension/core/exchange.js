import { MATERIAL } from './config.js';

/**
 * Static exchange: what the side to move gains by capturing on `square`, if it captures
 * with its least valuable piece each time and either side may stop. Uses legal moves, so
 * pins and x-rays are handled by replaying the exchange.
 */
export function exchangeGain(chess, square) {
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
