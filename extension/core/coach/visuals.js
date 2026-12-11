import { Chess } from '../../vendor/chess.js';
import { MATERIAL } from '../config.js';
import { exchangeGain } from '../exchange.js';

const CENTER = ['d4', 'e4', 'd5', 'e5'];
const VALUES = MATERIAL.values;
const MATES = ['forced_mate', 'back_rank_mate', 'smothered_mate'];
const MOVEMENT = new Set([
  'develops_piece', 'centralizes_piece', 'central_pawn', 'knight_outpost', 'activates_king', 'saves_piece',
  'check_evasion', 'creates_passer', 'advances_passer', 'blockades_passer', 'only_legal_move',
]);
const CAPTURES = new Set([
  'free_capture', 'clean_recapture', 'equal_trade', 'favorable_trade', 'exchange_win', 'material_gain', 'exchange_pawn',
]);
const ATTACKS = new Set([
  'attacks_piece', 'challenges_piece', 'adds_attacker', 'gains_tempo', 'kicks_piece', 'pawn_break',
  'challenges_pawn', 'builds_pressure', 'pressure_on_pin', 'offers_trade', 'pawn_offer_with_attack',
]);
const arrow = (kind, from, to) => from && to && from !== to ? { kind, from, to } : null;
const marker = (square) => square ? { kind: 'square', square } : null;

function asTurn(board, color) {
  if (board.turn() === color) return board;
  const fen = board.fen().split(' ');
  fen[1] = color;
  fen[3] = '-';
  return new Chess(fen.join(' '));
}

function targets(board, from, color) {
  return board.moves({ square: from, verbose: true }).filter((move) => move.color === color);
}

function attacks(board, from, to, color) {
  return Boolean(to && board.get(from)?.color === color && board.attackers(to, color).includes(from));
}

function attack(board, from, to, color) {
  const piece = to && board.get(to);
  if (!piece || piece.color === color || !attacks(board, from, to, color)) return null;
  if (piece.type !== 'k' && !targets(asTurn(board, color), from, color).some((move) => move.to === to)) return null;
  return arrow('attack', from, to);
}

function controlArrows({ move, before, after }) {
  const { from, to, color } = move;
  if (CENTER.includes(to)) return [arrow('move', from, to)];
  return CENTER.flatMap((sq) => {
    if (!attacks(after, to, sq, color) || attacks(before, from, sq, color)) return [];
    // Verify that a pin would not prevent taking on this square.
    const position = new Chess(asTurn(after, color).fen());
    const occupant = position.get(sq);
    if (occupant?.color === color || occupant?.type === 'k') return [];
    if (!occupant) position.put({ color: color === 'w' ? 'b' : 'w', type: 'p' }, sq);
    return targets(position, to, color).some((m) => m.to === sq) ? [arrow('attack', to, sq)] : [];
  });
}

function fianchettoRay(board, source, color) {
  const file = source.charCodeAt(0);
  const direction = source[0] === 'b' ? 1 : -1;
  const rank = Number(source[1]);
  let end;
  for (let i = 1; i < 7; i++) {
    const sq = String.fromCharCode(file + i * direction) + (rank + i * (color === 'w' ? 1 : -1));
    if (!/^[a-h][1-8]$/.test(sq)) break;
    const piece = board.get(sq);
    if (piece?.color === color) break;
    end = sq;
    if (piece) break;
  }
  return arrow('ray', source, end);
}

function royalChecks(board, color) {
  if (!board.inCheck()) return [];
  const [king] = board.findPiece({ type: 'k', color: board.turn() });
  return board.attackers(king, color).map((from) => arrow('attack', from, king));
}

function capturable(board, square) {
  return board.attackers(square, board.turn()).length ? exchangeGain(board, square) : 0;
}

function defends({ move, before, after }, square) {
  const { to, color } = move;
  if (!square || after.get(square)?.color !== color || !attacks(after, to, square, color)
    || !capturable(asTurn(before, after.turn()), square) || capturable(after, square)) return false;
  return after.moves({ verbose: true }).some((take) => take.captured && take.to === square
    && targets(new Chess(take.after), to, color).some((reply) => reply.to === square && reply.captured));
}

function forkPays(board, from, squares, color) {
  const replies = board.moves({ verbose: true });
  return replies.length && replies.every((reply) => {
    if (reply.to === from) return false;
    const next = new Chess(reply.after);
    return targets(next, from, color).some((take) => take.captured && take.captured !== 'p'
      && squares.some((sq) => (reply.from === sq ? reply.to : sq) === take.to)
      && VALUES[take.captured] > (VALUES[reply.captured] ?? 0) + capturable(new Chess(take.after), take.to));
  });
}

function playedVisuals({ id, meta, squares, materialDelta }, node) {
  const { move, before, after, victim } = node;
  const { from, to, color, piece } = move;
  const movement = arrow('move', from, to);
  if (meta.fianchetto && id === 'develops_piece') return [fianchettoRay(after, to, color)];
  if (id === 'center_control' || id === 'centralizes_piece') return controlArrows(node);
  if (id === 'prepares_fianchetto') {
    const bishop = meta.positionSquares?.find((sq) => after.get(sq)?.type === 'b' && after.get(sq)?.color === color);
    const landing = to[0] + from[1];
    return bishop && !after.get(landing) && targets(asTurn(after, color), bishop, color).some((m) => m.to === landing)
      ? [arrow('preview', bishop, landing)] : [];
  }
  if (id === 'castles' && (move.isKingsideCastle() || move.isQueensideCastle())) {
    const rookFrom = (move.isKingsideCastle() ? 'h' : 'a') + from[1];
    const rookTo = (move.isKingsideCastle() ? 'f' : 'd') + to[1];
    return [movement, arrow('move', rookFrom, rookTo)];
  }
  if (id === 'opens_piece_lines' && meta.sliderFrom && meta.sliderTo) {
    const { sliderFrom, sliderTo } = meta;
    return attacks(after, sliderFrom, sliderTo, color) && !attacks(before, sliderFrom, sliderTo, color)
      && after.get(sliderTo)?.color !== color ? [arrow('ray', sliderFrom, sliderTo)] : [];
  }
  if (id === 'rook_file' && piece === 'r') {
    const file = to[0];
    const pawns = after.board().flat().filter((p) => p?.type === 'p' && p.square[0] === file);
    if (pawns.some((p) => p.color === color) || meta.open !== (pawns.length === 0)) return [];
    return [{ kind: 'file', file }, marker(pawns.find((p) => attacks(after, to, p.square, color))?.square)];
  }
  if (id === 'rook_seventh' && piece === 'r' && to[1] === (color === 'w' ? '7' : '2')) {
    return [movement, attack(after, to, meta.targetSquare, color)];
  }
  if (id === 'connects_rooks' || id === 'coordinates_sliders') {
    const line = id === 'connects_rooks' ? after.findPiece({ color, type: 'r' }) : meta.ray;
    if (line?.length === 2 && line.every((sq) => after.get(sq)?.color === color)
      && attacks(after, line[0], line[1], color)) return [arrow('link', ...line)];
    return [];
  }
  if (ATTACKS.has(id)) return [attack(after, to, meta.targetSquare ?? squares[2] ?? meta.targetId, color)];
  if (id === 'backs_piece_with_pawn' || id === 'pawn_chain') {
    const supported = meta.positionSquares?.find((sq) => sq !== to && after.get(sq)?.color === color);
    const [source, target] = id === 'pawn_chain' ? [supported, to] : [to, supported];
    return source && after.get(source)?.type === 'p' && attacks(after, source, target, color)
      ? [arrow('link', source, target)] : [];
  }
  const protection = id === 'prevents_material_loss' ? meta.action : id;
  if (protection === 'defends_piece') {
    return defends(node, meta.targetId) ? [arrow('link', to, meta.targetId)] : [];
  }
  if (protection === 'blocks_attack' || protection === 'saves_piece') {
    const target = protection === 'saves_piece' ? to : meta.targetId;
    const origin = protection === 'saves_piece' ? from : target;
    return target && before.get(origin)?.color === color && after.get(target)?.color === color
      && capturable(asTurn(before, after.turn()), origin) && !capturable(after, target) ? [movement] : [];
  }
  if (id === 'forcing_checks' || id === 'discovered_check' || id === 'breaches_king_shelter') return royalChecks(after, color);
  if (id === 'opens_king_line' && meta.checks) return royalChecks(after, color);
  if (id === 'fork') {
    const marks = squares.slice(1).map((sq) => attack(after, to, sq, color));
    return squares[0] === to && marks.length === 2 && marks.every(Boolean) && materialDelta > 0
      && forkPays(after, to, squares.slice(1), color) ? marks : [];
  }
  if (id === 'pin' || id === 'skewer') {
    const [slider, front, rear] = squares;
    const mark = attack(after, slider, front, color);
    if (slider !== to || !mark || after.get(rear)?.color !== after.turn()
      || (id === 'skewer' && materialDelta <= 0)) return [];
    const openRay = new Chess(after.fen());
    openRay.remove(front);
    return attacks(openRay, slider, rear, color) ? [mark, marker(rear)] : [];
  }
  if (CAPTURES.has(id) && move.captured && meta.capturePly === 0) {
    return [movement, move.isEnPassant() ? marker(victim) : null];
  }
  if (id === 'promotion_threat' && meta.threat && !after.inCheck()) {
    const pawn = meta.threat.slice(0, 2);
    const promotion = targets(asTurn(after, color), pawn, color).find((m) => m.lan === meta.threat && m.promotion);
    if (promotion && VALUES[promotion.promotion] > capturable(new Chess(promotion.after), promotion.to)) {
      return [{ ...arrow('preview', pawn, promotion.to), uci: promotion.lan }];
    }
    return [];
  }
  if (id === 'pawn_promotion' || id === 'promotion_stoppage') return move.promotion ? [movement] : [];
  if (id === 'mate_threat' && meta.threat && !after.inCheck()) {
    const from = meta.threat.slice(0, 2);
    const mate = targets(asTurn(after, color), from, color).find((m) => m.lan === meta.threat && m.san.endsWith('#'));
    return mate ? [{ ...arrow('preview', from, mate.to), uci: mate.lan }] : [];
  }
  if (MATES.includes(id)) return after.isCheckmate() ? [movement] : [];
  if (MOVEMENT.has(id)) return [movement];
  return [];
}

/** Use the same replay that produced the comment. Each shape declares its board. */
export function coachVisuals({ primary, secondary }, lines) {
  if (!primary) return [];
  const fact = primary.id === 'opening' ? secondary : primary;
  const node = fact && lines[fact.meta.line]?.[fact.plyDepth];
  if (!node) return [];
  const { id, branch, plyDepth } = fact;
  let shapes = [];
  let at = 'after';
  if (branch === 'misses' && plyDepth === 0 && fact.meta.line === 'best') {
    at = 'before';
    shapes = [arrow('preview', node.move.from, node.move.to)];
  } else if (branch === 'allows' && ((fact.meta.line === 'played' && plyDepth === 1) || fact.meta.line === 'reply' && plyDepth === 0)) {
    const matches = id === 'ignored_hanging_threat' ? node.victimId === fact.meta.targetId
      : !MATES.includes(id) || node.after.isCheckmate();
    if (matches) shapes = [arrow('preview', node.move.from, node.move.to)];
  } else if (plyDepth === 0 && fact.meta.line === 'played' && ['played', 'prevents'].includes(branch)) {
    const center = id === 'develops_piece' && secondary?.id === 'center_control' && secondary.plyDepth === 0;
    shapes = center && !fact.meta.fianchetto ? controlArrows(node) : playedVisuals(fact, node);
  }
  // A combined continuation can replace the primary clause with a different explanation.
  if (secondary?.id === 'forcing_checks' && id !== 'breaches_king_shelter') return [];
  const preview = shapes.some((shape) => shape?.kind === 'preview');
  return shapes.filter(Boolean).slice(0, 2).map((shape) => ({
    ...shape, at, fact: id, ...(preview && shape.kind === 'preview' && ['misses', 'allows'].includes(branch)
      ? { uci: node.uci }
      : {}),
  }));
}
