import { branchPreference, ERROR_LABELS, IMMEDIATE_MOVE_LABELS, PAWN_WEAKNESSES } from './contrast.js';
import { scoreToCp } from '../explain/board.js';

const RELEVANCE = {
  simplifies: 47, king_has_room: 51, more_active_piece: 44, opens_piece_lines: 42, central_pawn: 44, challenges_pawn: 42, backs_piece_with_pawn: 45,
  safer_king_evasion: 52, builds_pressure: 52, centralizes_piece: 46, prepares_castling: 49, connects_rooks: 46, preserves_pawn_structure: 53, avoids_pawn_capture: 51,
  only_legal_move: 11, opening: 85,
  insufficient_material: 200, repetition_draw: 125,
  forced_mate: 180, back_rank_mate: 185, smothered_mate: 185, prevents_mate: 177, stalemate: 175, prevents_material_loss: 88, mate_threat: 113,
  pawn_promotion: 131, promotion_stoppage: 122, promotion_threat: 88, ignored_hanging_threat: 118, hanging_piece: 115, abandoned_defender: 115,
  skewer: 115, king_capture_skewer: 112, discovered_attack: 118, fork: 113, pin: 109, discovered_check: 83,
  free_capture: 110, exchange_win: 108, favorable_trade: 92, material_gain: 92, checking_exchange: 96,
  removes_defender: 106, deflection: 106, attraction: 99, overloaded_defender: 112,
  intermezzo: 103, interference: 106, x_ray: 103, trapped_piece: 105, sound_sacrifice: 124,
  shatters_king_shield: 120, weakens_king_shield: 78, opens_king_line: 82,
  castles: 76, check_evasion: 43, king_luft: 52, back_rank_weakness: 74, forcing_checks: 76, breaches_king_shelter: 116,
  captures_piece: 43, clean_recapture: 56, equal_trade: 45, offers_trade: 60, changes_capturer: 58, exchange_pawn: 84,
  saves_piece: 74, defends_piece: 68, blocks_attack: 68, improves_mobility: 52, kicks_piece: 65, attacks_piece: 61, adds_attacker: 72, challenges_piece: 51, gains_tempo: 75, pressure_on_pin: 83, coordinates_sliders: 54,
  pawn_offer_with_attack: 66,
  creates_passer: 65, advances_passer: 51, blockades_passer: 54,
  rook_seventh: 56, rook_file: 51, knight_outpost: 56, activates_king: 53,
  develops_piece: 58, center_control: 46, pawn_break: 60, prepares_fianchetto: 50, pawn_chain: 38,
  backward_pawn: 49, isolated_pawn: 45, doubled_pawns: 46, passive_retreat: 54,
};

const PROMOTIONS = new Set(['pawn_promotion', 'promotion_stoppage', 'promotion_threat']);
const MATES = new Set(['forced_mate', 'back_rank_mate', 'smothered_mate', 'prevents_mate']);
const SAFETY = new Set(['prevents_material_loss', 'saves_piece', 'defends_piece', 'blocks_attack']);
const VERIFIED_THREATS = new Set(['mate_threat', 'promotion_threat', 'gains_tempo', 'kicks_piece']);

export const isDeepPayoff = (fact) => !fact.meta.directExchange && (fact.meta.settledPly ?? fact.meta.capturePly ?? fact.plyDepth) >= 5;

function payoffDepth(fact) {
  return fact.meta.capturePly ?? fact.meta.payoffPly ?? fact.plyDepth;
}

function magnitude(fact) {
  if (MATES.has(fact.id)) return 10;
  if (PROMOTIONS.has(fact.id)) return fact.id === 'promotion_threat' ? 3 : 6;
  if (fact.branch === 'prevents') return 0;
  if (fact.id === 'material_gain' || fact.id === 'exchange_win' || fact.id === 'sound_sacrifice') {
    return Math.abs(fact.materialDelta);
  }
  return Math.max(0, Math.min(fact.materialDelta, fact.meta.capture?.netGain ?? fact.materialDelta));
}

function verifiedMoveThreat(fact, args) {
  if (fact.branch !== 'played' || fact.plyDepth !== 0) return false;
  if (VERIFIED_THREATS.has(fact.id) || fact.id === 'builds_pressure' && fact.meta.attackUci) return true;
  if (fact.id === 'attacks_piece') {
    const reply = args.replyUci || args.replyPv?.[0];
    // A quiet attack explains the move when the reply actually moves the threatened piece.
    return reply && !/[+#]$/.test(args.san ?? '') && ['knight', 'bishop', 'rook', 'queen'].includes(fact.meta.target)
      && reply.slice(0, 2) === fact.meta.targetSquare;
  }
  return fact.domain === 'tactic' && fact.id !== 'material_gain' && magnitude(fact) > 0
    && (fact.meta.legalReplyFork || fact.meta.capturePly <= 4);
}

function quietFollowUp(fact) {
  if (fact.domain === 'tactic' && fact.meta.rootCause && fact.meta.capturePly === 4
    && (fact.plyDepth === 2 || fact.meta.rootCause === 'forcing')
    && magnitude(fact) >= 2) return false;
  return fact.branch === 'played' && fact.plyDepth >= 2 && fact.id !== 'exchange_pawn'
    && fact.domain !== 'mate' && magnitude(fact) < 3;
}

function decisiveEvents(facts) {
  const branches = new Map();
  for (const fact of facts) {
    if (fact.id === 'promotion_threat' || magnitude(fact) < 3) continue;
    const events = branches.get(fact.branch) ?? [];
    events.push({ ply: payoffDepth(fact), magnitude: magnitude(fact) });
    branches.set(fact.branch, events);
  }
  return branches;
}

function sequenceStart(fact, facts) {
  if (fact.meta.setupPly != null) return fact.meta.setupPly;
  if (fact.meta.rootCause === 'forcing') return 0;
  const payoff = payoffDepth(fact);
  const forcing = facts.find((candidate) => candidate.id === 'forcing_checks' && candidate.branch === fact.branch
    && candidate.plyDepth <= 1 && candidate.meta.checkCount >= 2 && candidate.meta.checkPlies.at(-1) >= payoff - 2);
  return forcing?.plyDepth ?? fact.plyDepth;
}

function unlinkedFollowUp(fact, facts) {
  return !MATES.has(fact.id) && fact.plyDepth >= 4 && sequenceStart(fact, facts) >= 4;
}

function score(fact, args, preference, events, facts) {
  const material = magnitude(fact);
  const explainedPayoff = fact.id === 'material_gain' && facts.some((candidate) => candidate !== fact
    && candidate.domain === 'tactic' && candidate.branch === fact.branch && candidate.materialDelta > 0
    && candidate.meta.capturePly === fact.meta.capturePly && candidate.plyDepth < fact.plyDepth);
  const genericPenalty = explainedPayoff ? 15
    : fact.id === 'material_gain' && !fact.meta.terms && !fact.meta.namedGain ? 13 : 0;
  const passivePasser = (fact.id === 'creates_passer' || fact.id === 'advances_passer')
    && fact.meta.advanced === false && fact.meta.endgame === false ? -18 : 0;
  const pawnDefense = ['saves_piece', 'defends_piece', 'blocks_attack'].includes(fact.id) && fact.meta.target === 'pawn' ? -12 : 0;
  const pawnAttack = fact.id === 'attacks_piece' && fact.meta.target === 'pawn' ? -13 : 0;
  const pressure = fact.id === 'opens_king_line' && fact.meta.checks ? 6 : 0;
  const evasion = fact.id === 'check_evasion' ? fact.branch === 'misses' ? 40 : args.label === 'forced' ? 15 : 0 : 0;
  const concession = fact.branch === 'played' && ERROR_LABELS.has(args.label) && fact.domain === 'king_safety'
    ? Math.max(0, preference.allows) * 0.55 : 0;
  const forced = fact.domain === 'mate' && fact.meta.mateIn ? Math.max(0, 9 - (fact.meta.mateIn - 1) * 2) : 0;
  const witnessedDetail = fact.meta.region ? 5 : 0;
  const isolatedCheck = fact.id === 'forcing_checks' && fact.meta.checkCount === 1 ? 30 : 0;
  const deepGain = (fact.id === 'material_gain' || fact.id === 'exchange_win') && isDeepPayoff(fact);
  const forcingLead = deepGain && facts.some((candidate) => candidate.branch === fact.branch
    && candidate.id === 'forcing_checks' && candidate.meta.checkCount >= 2 && candidate.plyDepth <= 1);
  const exchangeDetail = fact.meta.afterExchange ? 10 : 0;
  const recoveredMaterial = fact.id === 'clean_recapture' ? 4 * (fact.meta.capture?.capturedValue ?? 0) : 0;
  const witnessedOpening = fact.id === 'opens_piece_lines' && fact.meta.sliderFrom;
  const advancedPasser = fact.id === 'advances_passer' && fact.branch === 'played' && fact.plyDepth === 0
    && (fact.meta.actor === 'w' ? /[67]$/ : /[23]$/).test(fact.squares[1])
    && facts.some((candidate) => candidate.id === 'opens_piece_lines' && candidate.meta.sliderFrom);
  const relevance = witnessedOpening ? 59 : fact.id === 'equal_trade' && fact.meta.capture?.crossSquare
    ? RELEVANCE.free_capture : (RELEVANCE[fact.id] ?? 0) + (advancedPasser ? 10 : 0);
  const hasBranchMaterial = facts.some((candidate) => candidate.branch === fact.branch
    && candidate !== fact && magnitude(candidate) >= 2 && !unlinkedFollowUp(candidate, facts));
  const checkingDiscovery = fact.id === 'discovered_check' && (fact.meta.enPassant || fact.meta.doubleCheck)
    && !hasBranchMaterial ? 42 : 0;
  const depth = MATES.has(fact.id) ? fact.plyDepth : sequenceStart(fact, facts);
  const decay = 0.77 ** Math.max(0, depth - 2);
  const overshadowed = events.get(fact.branch)?.some((event) => event.ply < payoffDepth(fact) && event.magnitude > material);
  const weight = overshadowed ? decay * 0.25 : decay;
  return Math.round((relevance * fact.confidence
    + Math.min(9, material) * 11 - genericPenalty + passivePasser + pawnDefense + pawnAttack + pressure + evasion + concession + forced + witnessedDetail
    - isolatedCheck - (forcingLead ? 24 : 0) + exchangeDetail + recoveredMaterial + checkingDiscovery
    + (ERROR_LABELS.has(args.label) ? preference[fact.branch] ?? 0 : 0)
    + Math.min(5, fact.pieces.length * 2)) * weight);
}

function complements(a, b, facts) {
  if (!a || a === b) return false;
  if (a.id === b.id && (a.id === 'mate_threat' || a.id === 'material_gain'
    && (isDeepPayoff(a) || isDeepPayoff(b)))) return false;
  if (a.id === 'check_evasion') {
    return b.id === 'offers_trade' && b.meta.checker && a.branch === b.branch && a.plyDepth === b.plyDepth;
  }
  if (a.id === 'stalemate' && a.branch === 'played' && MATES.has(b.id) && b.branch === 'misses') return true;
  if (a.id === 'insufficient_material' && a.branch === 'played') {
    return b.id === 'pawn_promotion' && b.branch === 'played' && b.plyDepth === 0
      || MATES.has(b.id) && b.branch === 'misses';
  }
  if (a.id === 'opening') {
    return ['develops_piece', 'center_control', 'pawn_break', 'prepares_fianchetto', 'pawn_chain', 'castles', 'free_capture', 'check_evasion'].includes(b.id);
  }
  if (a.id === 'shatters_king_shield' || a.id === 'weakens_king_shield') {
    return b.id === 'opens_king_line' && a.meta.king === b.meta.king && b.plyDepth >= a.plyDepth;
  }
  if (a.id === 'breaches_king_shelter' && b.id === 'forcing_checks') {
    return a.branch === b.branch && a.plyDepth === b.plyDepth && a.meta.victimColor === b.meta.victimColor
      && b.meta.checkCount >= 2;
  }
  if (a.id === 'opens_king_line') return false;
  if (b.id === 'forcing_checks' && b.meta.checkCount >= 2 && a.branch === b.branch && a.materialDelta >= 3 && a.plyDepth > b.plyDepth) {
    return a.id === 'material_gain' || a.id === 'exchange_win';
  }
  if (a.id === 'sound_sacrifice') {
    return b.branch === 'played' && (b.domain === 'mate' || b.materialDelta >= 1);
  }
  if (b.id === 'sound_sacrifice' && a.branch === 'played' && a.materialDelta >= 3) {
    return b.plyDepth <= a.plyDepth && payoffDepth(a) > b.plyDepth;
  }
  if (MATES.has(a.id) && a.meta.mateIn > 1 && b.branch === a.branch) {
    return b.id === 'promotion_stoppage' || b.id === 'pawn_promotion'
      || (a.branch === 'played' && b.id === 'sound_sacrifice');
  }
  if (a.branch === 'played' && (a.id === 'develops_piece' || a.id === 'castles')) {
    return b.id === 'center_control' && b.branch === 'played' && a.meta.targetId === b.meta.targetId;
  }
  const opposite = (a.branch === 'allows' && b.branch === 'misses') || (a.branch === 'misses' && b.branch === 'allows');
  if (opposite && (unlinkedFollowUp(a, facts) || unlinkedFollowUp(b, facts))) return false;
  if (opposite && a.branch === 'allows' && MATES.has(a.id) && !MATES.has(b.id)) return false;
  return opposite && (a.materialDelta >= 3 || a.domain === 'mate') && (b.materialDelta >= 3 || b.domain === 'mate');
}

export function rankFacts(facts, args) {
  const preference = branchPreference(args);
  const events = decisiveEvents(facts);
  const filtered = facts.filter((f) => {
    if (f.id === 'material_gain' && f.plyDepth >= 4 && magnitude(f) <= 1) return false;
    // Prefer the witnessed consequence of an exchange when the same offer has a concrete payoff.
    return f.id !== 'offers_trade' || f.meta.checker || !facts.some((payoff) => payoff.id === 'exchange_pawn'
      && payoff.branch === f.branch && payoff.meta.exchangeStart === f.plyDepth + 1
      && payoff.meta.traded === f.meta.piece && payoff.meta.traded === f.meta.target);
  });
  const candidates = filtered.map((fact) => ({ ...fact, score: score(fact, args, preference, events, filtered) }));
  // Outcome-dominance invariant: a zero-material attack/tempo/check/shelter motif must never outrank
  // a verified material payoff (magnitude >= 2) on the same branch.
  const ZERO_MAT_SUBORDINATE = new Set([
    'discovered_check', 'attacks_piece', 'gains_tempo', 'builds_pressure',
    'adds_attacker', 'challenges_piece', 'opens_king_line', 'opens_piece_lines',
    'breaches_king_shelter',
  ]);
  for (const branch of ['allows', 'misses', 'played']) {
    const topMaterial = candidates
      .filter((f) => f.branch === branch && (magnitude(f) >= 3 || (magnitude(f) >= 2 && !unlinkedFollowUp(f, filtered))))
      .reduce((best, f) => Math.max(best, f.score), -Infinity);
    if (topMaterial === -Infinity) continue;
    for (const f of candidates) {
      if (f.branch === branch && magnitude(f) === 0 && ZERO_MAT_SUBORDINATE.has(f.id) && f.score >= topMaterial) {
        f.score = topMaterial - 2;
      }
    }
  }
  const concrete = Math.min(Infinity, ...candidates.filter(({ domain }) =>
    ['mate', 'tactic', 'trade', 'king_safety'].includes(domain)).map((fact) => fact.score));
  if (concrete !== Infinity) {
    for (const fact of candidates.filter(({ id }) => PAWN_WEAKNESSES.has(id))) {
      fact.score = Math.min(fact.score, concrete - 1);
    }
  }
  if (IMMEDIATE_MOVE_LABELS.has(args.label)) {
    const bestImmediate = Math.max(-Infinity, ...candidates.filter((fact) => fact.branch === 'played' && fact.plyDepth === 0)
      .map((fact) => fact.score));
    for (const fact of candidates.filter(quietFollowUp)) {
      // A verified follow-up can support the explanation, but the played move leads.
      const followUpScore = Math.round(fact.score * 0.35 ** (fact.plyDepth / 2));
      fact.score = bestImmediate === -Infinity ? followUpScore : Math.min(followUpScore, bestImmediate - 1);
    }
    const lineOpening = candidates.find((fact) => fact.id === 'opens_piece_lines' && fact.meta.sliderFrom);
    if (lineOpening) {
      const strongest = Math.max(-Infinity, ...candidates.filter((fact) => fact.branch === 'played'
        && (['trade', 'tactic', 'mate'].includes(fact.domain)
          || ['kicks_piece', 'defends_piece', 'saves_piece', 'blocks_attack', 'castles'].includes(fact.id)))
        .map((fact) => fact.score));
      if (strongest !== -Infinity) lineOpening.score = Math.min(lineOpening.score, strongest - 1);
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.plyDepth - b.plyDepth);
  // If the move ignores a major immediate threat and passes up an even bigger capture, lead with the cause.
  const highest = candidates[0];
  const ignored = highest?.branch === 'misses' && candidates.find((candidate) =>
    (candidate.id === 'ignored_hanging_threat' && candidate.materialDelta >= 3 && complements(candidate, highest, candidates))
    || (preference.allows > 12 && candidate.branch === 'allows'
      && (candidate.materialDelta >= 2 || candidate.domain === 'mate') && highest.domain !== 'mate'
      && !unlinkedFollowUp(candidate, candidates)));
  const evasion = candidates.find((fact) => fact.id === 'check_evasion' && fact.branch === 'played' && fact.plyDepth === 0);
  const onlyMove = args.label === 'forced' && (evasion || candidates.find((fact) => fact.id === 'only_legal_move'));
  const immediateMate = highest?.branch === 'played' && MATES.has(highest.id) && highest.meta.mateIn === 1;
  const opponentMate = candidates.find((fact) => fact.branch === 'allows' && MATES.has(fact.id)
    && fact.meta.mateIn === 1 && fact.meta.terminalPly === fact.plyDepth);
  const terminalDraw = candidates.find((fact) => ['insufficient_material', 'stalemate'].includes(fact.id)
    && fact.branch === 'played' && fact.plyDepth === 0);
  const checkOverPawnAttack = highest?.id === 'attacks_piece' && highest.meta.target === 'pawn' && highest.branch === 'played'
    && candidates.find((fact) => fact.id === 'forcing_checks' && fact.branch === 'played' && fact.plyDepth === 0);
  const captureOverDrift = highest?.id === 'material_gain' && highest.branch === 'played' && isDeepPayoff(highest)
    && candidates.find((fact) => fact.branch === 'played'
      && fact.plyDepth === 0 && ['clean_recapture', 'captures_piece'].includes(fact.id));
  const verifiedCaptureChoice = highest?.branch === 'misses' && highest.domain === 'positional'
    && candidates.find((fact) => fact.id === 'changes_capturer');
  const threatOverSafety = IMMEDIATE_MOVE_LABELS.has(args.label) && SAFETY.has(highest?.id)
    && candidates.find((fact) => verifiedMoveThreat(fact, args));
  const decisive = highest && (highest.domain === 'mate' || magnitude(highest) >= 2);
  let primary = terminalDraw || (!immediateMate && onlyMove) || opponentMate || (!decisive && evasion)
    || checkOverPawnAttack || captureOverDrift || ignored || verifiedCaptureChoice || threatOverSafety || highest || null;
  // Confidence-gated fallback: on a decisive error swing (>= 250 cp), do not bluff with a
  // zero-material minor motif (attack/tempo/development) when no concrete mate or material payoff was found.
  const bestCp = scoreToCp(args.bestScore);
  const playedCp = scoreToCp(args.playedScore);
  const evalDrop = bestCp != null && playedCp != null ? bestCp - playedCp : 0;
  const LOW_CONF_MINOR = new Set([
    ...ZERO_MAT_SUBORDINATE, 'defends_piece', 'saves_piece', 'center_control',
    'develops_piece', 'improves_mobility', 'king_luft', 'activates_king', 'rook_file',
  ]);
  if (primary && ['blunder', 'mistake', 'miss'].includes(args.label) && evalDrop >= 250
    && primary.domain !== 'mate' && magnitude(primary) === 0 && LOW_CONF_MINOR.has(primary.id)) {
    primary = null;
  }
  const secondary = primary ? (candidates.find((candidate) => complements(primary, candidate, candidates)) ?? null) : null;
  return { primary, secondary, candidates };
}
