import { Chess } from '../vendor/chess.js';

const isSlider = (type) => type === 'r' || type === 'q';

function ladderFinish(chess, mate) {
  if (!isSlider(mate.piece) || !mate.san.endsWith('#')) return false;
  const king = chess.findPiece({ type: 'k', color: chess.turn() })[0];
  if (!king || !chess.attackers(king, mate.color).includes(mate.to)) return false;

  const rankMate = king[1] === mate.to[1] && '18'.includes(king[1]);
  const fileMate = king[0] === mate.to[0] && 'ah'.includes(king[0]);
  if (!rankMate && !fileMate) return false;
  const axis = rankMate ? 1 : 0;
  const inside = { '1': '2', '8': '7', a: 'b', h: 'g' }[king[axis]];
  const blockers = chess.board().flat().filter((piece) =>
    piece?.color === mate.color && isSlider(piece.type) && piece.square[axis] === inside);
  return blockers.some((piece) => {
    const withoutSupport = new Chess(chess.fen());
    withoutSupport.remove(piece.square);
    return withoutSupport.moves({ square: king, verbose: true }).some((move) => move.to[axis] === inside);
  });
}

export function ladderMateInLine(fen, pv) {
  if (!fen || !pv?.length) return false;
  try {
    const chess = new Chess(fen);
    const attacker = chess.turn();
    for (const uci of pv) {
      const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      if (move.san.endsWith('#')) return move.color === attacker && ladderFinish(chess, move);
    }
  } catch {}
  return false;
}

function hasLadderThreat(fen, color) {
  const actual = new Chess(fen);
  if (actual.turn() !== color && actual.inCheck()) return false;
  if (actual.board().flat().filter((piece) => piece?.color === color && isSlider(piece.type)).length < 2) return false;
  const targetColor = color === 'w' ? 'b' : 'w';
  const king = actual.findPiece({ type: 'k', color: targetColor })[0];
  if (!king || !('ah'.includes(king[0]) || '18'.includes(king[1]))) return false;

  const fields = fen.split(' ');
  fields[1] = color;
  fields[3] = '-';
  const probe = new Chess(fields.join(' '));
  return probe.moves({ verbose: true }).some((move) =>
    isSlider(move.piece) && move.san.endsWith('#') && ladderFinish(new Chess(move.after), move));
}

export function createsLadderThreat(fenBefore, fenAfter, color) {
  if (!fenBefore || !fenAfter) return false;
  try {
    return hasLadderThreat(fenAfter, color) && !hasLadderThreat(fenBefore, color);
  } catch { return false; }
}
