import { scoreToCp } from '../explain/board.js';

const MATES = new Set(['forced_mate', 'back_rank_mate', 'smothered_mate']);
const TRADE_CLAIMS = new Set(['equal_trade', 'simplifies']);
export const MATERIAL_GAIN_CLAIMS = new Set(['free_capture', 'favorable_trade', 'exchange_win', 'material_gain']);
const GAINS = new Set([
  'free_capture', 'favorable_trade', 'exchange_win', 'exchange_pawn', 'material_gain', 'ignored_hanging_threat',
  'hanging_piece', 'abandoned_defender', 'discovered_attack', 'skewer', 'fork', 'pin',
  'removes_defender', 'overloaded_defender', 'deflection', 'attraction', 'intermezzo',
  'interference', 'x_ray', 'trapped_piece', 'checking_exchange',
]);
const SHIELD = new Set(['shatters_king_shield', 'weakens_king_shield']);
const PROTECTION = new Set(['saves_piece', 'defends_piece', 'blocks_attack', 'prevents_material_loss']);
export const ERROR_LABELS = new Set(['blunder', 'mistake', 'miss', 'inaccuracy']);
export const IMMEDIATE_MOVE_LABELS = new Set(['good', 'excellent', 'best', 'great', 'brilliant']);
export const PAWN_WEAKNESSES = new Set(['doubled_pawns', 'isolated_pawn', 'backward_pawn']);

function shared(fact, alternative) {
  if (fact.branch === 'misses' && TRADE_CLAIMS.has(fact.id)
    && (TRADE_CLAIMS.has(alternative.id) || alternative.id === 'clean_recapture')) {
    const { capture } = fact.meta;
    const other = alternative.meta.capture;
    if (capture?.compensation.length === 1 && other?.compensation.length === 1
      && capture.capturedPiece === other.capturedPiece && capture.compensation[0] === other.compensation[0]) return true;
  }
  if (fact.id === 'checking_exchange') return GAINS.has(alternative.id)
    && fact.meta.targetId === alternative.meta.targetId && alternative.materialDelta >= fact.materialDelta
    && (alternative.meta.payoffPly ?? alternative.meta.capturePly) <= fact.meta.exchangeEnd;
  if (fact.id === 'material_gain' && Math.abs(fact.materialDelta - alternative.materialDelta) <= 1
    && GAINS.has(alternative.id) && (fact.meta.targetId === alternative.meta.targetId
      || alternative.id === 'material_gain' && !fact.meta.namedGain && !alternative.meta.namedGain)) return true;
  if (GAINS.has(fact.id) && GAINS.has(alternative.id) && fact.materialDelta > 0
    && fact.meta.targetId && fact.meta.targetId === alternative.meta.targetId) {
    if (fact.branch === 'allows' && fact.id === 'free_capture' && fact.plyDepth === 1
      && fact.materialDelta >= 3 && alternative.meta.capturePly > fact.meta.capturePly + 2) return false;
    if (fact.branch === 'misses' && fact.id === 'fork' && fact.plyDepth === 0
      && alternative.meta.capturePly > fact.meta.capturePly + 2
      && fact.meta.payoffAfterReply > (alternative.meta.payoffAfterReply
        ?? alternative.meta.capture?.netGain ?? alternative.materialDelta)) return false;
    return alternative.materialDelta >= fact.materialDelta
      || alternative.id === fact.id && alternative.materialDelta >= fact.materialDelta - 0.5;
  }
  if (MATES.has(fact.id)) return MATES.has(alternative.id)
    && alternative.meta.mateIn <= fact.meta.mateIn + (fact.branch === 'misses' ? 0 : 1);
  if (SHIELD.has(fact.id)) {
    return SHIELD.has(alternative.id) && fact.meta.king === alternative.meta.king
      && (fact.id !== 'shatters_king_shield' || alternative.id === fact.id);
  }
  if (fact.id !== alternative.id) return false;
  if (fact.id === 'mate_threat') return true;
  if (fact.id === 'forcing_checks') {
    return fact.meta.victimColor === alternative.meta.victimColor
      && alternative.meta.checkCount >= fact.meta.checkCount;
  }
  if (fact.id === 'promotion_threat' || fact.id === 'promotion_stoppage') {
    return fact.meta.pawnId === alternative.meta.pawnId && alternative.materialDelta >= fact.materialDelta;
  }
  if (fact.id === 'opens_king_line') {
    return fact.meta.king === alternative.meta.king && fact.squares[1] === alternative.squares[1]
      && (!fact.meta.checks || alternative.meta.checks);
  }
  if (fact.id === 'pawn_promotion') {
    return fact.meta.targetId === alternative.meta.targetId && alternative.materialDelta >= fact.materialDelta;
  }
  // A comparable positional idea can be achieved by a different piece (e.g. central control).
  if (fact.id === 'castles') return fact.meta.wing === alternative.meta.wing;
  if (['center_control', 'check_evasion', 'pawn_chain', 'activates_king', 'king_luft'].includes(fact.id)) return true;
  if (fact.id === 'rook_file') return Boolean(fact.meta.open) === Boolean(alternative.meta.open);
  if (fact.id === 'develops_piece') return fact.meta.piece === alternative.meta.piece && fact.squares[0] === alternative.squares[0];
  return fact.meta.targetId ? fact.meta.targetId === alternative.meta.targetId
    : fact.squares.some((sq) => alternative.squares.includes(sq));
}

export function contrastFacts({ facts, comparison, lines, materialComparison }, args) {
  const error = ERROR_LABELS.has(args.label);
  const played = facts.filter((fact) => fact.branch === 'played');
  const allowed = facts.filter((fact) => fact.branch === 'allows');
  const bestOpponent = comparison.filter((fact) => fact.branch === 'allows');
  const adverse = comparison.filter((fact) => fact.branch === 'played');
  const missed = facts.filter((fact) => fact.branch === 'misses');

  return facts.filter((fact) => {
    if (PROTECTION.has(fact.id)) {
      if (fact.branch === 'misses' && !fact.meta.playedRisk) return false;
      const reply = fact.branch === 'misses' ? bestOpponent : allowed;
      if (reply.some((threat) => threat.meta.targetId === fact.meta.targetId
        && threat.materialDelta > 0 && threat.meta.capture?.netGain > 0
        && threat.meta.capturePly > fact.plyDepth && threat.meta.capturePly <= fact.plyDepth + 3)) return false;
    }
    switch (fact.branch) {
      case 'allows':
        // The opponent's obligation to answer a check is context, not a concession.
        if (fact.id === 'check_evasion' || fact.meta.sharedReplyAttack) return false;
        if (MATES.has(fact.id) && fact.meta.mateIn === 1 && fact.meta.terminalPly === fact.plyDepth) return true;
        // Already facing the same forced mate is not a consequence of this move.
        if (MATES.has(fact.id) && args.bestScore?.mate < 0
          && -args.bestScore.mate <= fact.meta.mateIn + 2) return false;
        if (fact.domain === 'positional'
          && !['rook_seventh', 'creates_passer', 'kicks_piece', 'rook_file', 'knight_outpost', 'advances_passer', 'attacks_piece',
            'adds_attacker', 'gains_tempo', 'pressure_on_pin', 'builds_pressure', 'pawn_break'].includes(fact.id)) return false;
        if (fact.domain === 'trade' && fact.materialDelta <= 0 && fact.id !== 'exchange_pawn') return false;
        return error && !bestOpponent.some((candidate) => shared(fact, candidate));
      case 'misses':
        if (MATES.has(fact.id) && args.playedScore?.mate > 0
          && args.playedScore.mate <= fact.meta.mateIn) return false;
        if (fact.id === 'check_evasion') return error && fact.meta.method === 'capture' && fact.meta.checker !== 'pawn'
          && !played.some((candidate) => candidate.id === 'check_evasion' && candidate.meta.method === 'capture');
        if (PAWN_WEAKNESSES.has(fact.id) || fact.id === 'passive_retreat') return false;
        const sameCapture = lines.played?.[0]?.victimId && lines.played[0].victimId === lines.best[0]?.victimId;
        if (sameCapture && fact.id === 'equal_trade' && fact.meta.capturePly === 0) return false;
        if (MATERIAL_GAIN_CLAIMS.has(fact.id)) {
          if (materialComparison && lines.played.length > 1 && lines.best.length > 1
            && materialComparison.best <= Math.max(0, materialComparison.played)) return false;
          if (sameCapture && fact.meta.capturePly === 0 && fact.meta.targetId === lines.played[0].victimId) return false;
        }
        // A worse outcome after taking the same piece is a difference in the capture or its aftermath.
        if (fact.id === 'free_capture' || fact.id === 'material_gain'
          && (fact.meta.terms ? fact.meta.terms.wins.length === 1 && !fact.meta.terms.costs.length : fact.meta.namedGain)) {
          if (fact.meta.targetId && lines.played?.some((node) =>
            node.move.color === fact.meta.actor && node.victimId === fact.meta.targetId
            && (node.ply <= fact.meta.capturePly || node.captureCost === 0))) return false;
        }
        return error && lines.best.length > 0 && !played.some((candidate) => shared(fact, candidate));
      case 'played':
        if (SHIELD.has(fact.id) || ['opens_king_line', 'back_rank_weakness'].includes(fact.id)) {
          return error && !adverse.some((candidate) => shared(fact, candidate));
        }
        if (PAWN_WEAKNESSES.has(fact.id)) return error && fact.plyDepth === 0 && fact.meta.avoidedByBest;
        if (!error && fact.id === 'passive_retreat') return false;
        if (error) {
          return fact.plyDepth === 0 && ['check_evasion', 'passive_retreat', 'stalemate', 'insufficient_material', 'repetition_draw'].includes(fact.id)
            && !missed.some((candidate) => shared(fact, candidate));
        }
        return true;
      case 'prevents':
        return !error && !allowed.some((candidate) => shared(fact, candidate)
          || (fact.id === 'prevents_material_loss' && candidate.meta.targetId === fact.meta.targetId && candidate.materialDelta > 0));
      default:
        return false;
    }
  });
}

export function branchPreference(args) {
  const best = scoreToCp(args.bestScore);
  const played = scoreToCp(args.playedScore);
  if (best == null || played == null) return { allows: 0, misses: 0 };
  // Price the winning chances left on the table and the advantage handed to the opponent separately.
  const lostEdge = Math.min(650, Math.max(0, best) - Math.max(0, played));
  const concededEdge = Math.min(650, Math.min(0, best) - Math.min(0, played));
  const priority = Math.max(-24, Math.min(24, (concededEdge - lostEdge) / 14));
  return { allows: priority, misses: -priority };
}
