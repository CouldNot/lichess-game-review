/** Position key used for book lookup: the first four FEN fields (no move counters). */
export function positionKey(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}
