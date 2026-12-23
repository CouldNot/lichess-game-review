import { ERROR_LABELS } from './contrast.js';
import { isDeepPayoff } from './rank.js';
import { styleCoachCopy, styleFallback } from './copy.js';

const ALGEBRAIC = /(?<![a-z0-9])(?:[KQRBN][a-h1-8]{0,2}x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8](?:=[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?(?![a-z0-9])/gi;

const article = (word) => /^[aeiou]/i.test(word) ? 'an' : 'a';
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

function action(branch, verb, thirdPerson) {
  if (branch === 'allows') return `This lets the opponent ${verb}`;
  if (branch === 'misses') return `The better move would ${verb}`;
  return `This ${thirdPerson}`;
}

const tradeOffer = ({ piece, target }) => piece === target
  ? `a ${piece} trade` : `to trade a ${piece} for a ${target}`;

const threatSource = ({ piece, square }) => `the ${piece} on ${square}`;

function tactic(fact, verb, thirdPerson) {
  if (fact.plyDepth >= 4 && !verb.endsWith('in the continuation')) {
    if (fact.branch === 'allows') return `Later in the line, the opponent can ${verb}`;
    if (fact.branch === 'misses') return `Later in the better line, you can ${verb}`;
  }
  if (fact.branch === 'allows') return `This allows the opponent to ${verb}`;
  if (fact.branch === 'misses') return `This misses a chance to ${verb}`;
  if (fact.plyDepth > 0) return `The continuation can ${verb}`;
  return `This ${thirdPerson}`;
}

function pieceList(pieces) {
  const counts = new Map();
  for (const piece of pieces) counts.set(piece, (counts.get(piece) ?? 0) + 1);
  return [...counts].map(([piece, count]) => count === 1 ? `a ${piece}`
    : `${['zero', 'one', 'two', 'three'][count] ?? count} ${piece}s`).join(' and ');
}

function materialPayoff(fact) {
  if (isDeepPayoff(fact)) return '';
  const { target, terms, namedGain, capture, tradeTerms } = fact.meta;
  if (tradeTerms) return `${pieceList(tradeTerms.wins)} for ${pieceList(tradeTerms.costs)}`;
  if (terms?.wins.length && terms.wins.length <= 2 && terms.costs.length <= 2) {
    return pieceList(terms.wins) + (terms.costs.length ? ` for ${pieceList(terms.costs)}` : '');
  }
  if (capture?.cost && capture.compensation.length && ['exchange_win', 'favorable_trade', 'hanging_piece'].includes(fact.id)) {
    return `${pieceList([capture.capturedPiece])} for ${pieceList(capture.compensation)}`;
  }
  if (fact.id === 'exchange_win') return 'a rook for a minor piece';
  return namedGain ? `a ${target}` : '';
}

function material(fact) {
  const { capture, promotedVictim, terms, tradeTerms } = fact.meta;
  if (promotedVictim) {
    const target = `the promoted ${capture.capturedPiece}`;
    const cost = `a ${capture.recapturedPiece}`;
    return action(fact.branch, `take ${target} and give up ${cost}`, `takes ${target} and gives up ${cost}`);
  }
  if (isDeepPayoff(fact)) return fact.branch === 'played'
    ? 'The continuation can win material'
    : tactic(fact, 'win material in the continuation', 'wins material in the continuation');
  const pieces = materialPayoff(fact);
  if (fact.branch === 'allows' && !tradeTerms && !terms && capture?.cost && capture.compensation.length
    && ['exchange_win', 'favorable_trade', 'hanging_piece'].includes(fact.id)) {
    return `This gives up the ${capture.capturedPiece} for ${pieceList(capture.compensation)}`;
  }
  if (!pieces && fact.id === 'favorable_trade' && capture?.netGain > 0) {
    return tactic(fact, `win material by taking the ${capture.capturedPiece}`,
      `wins material by taking the ${capture.capturedPiece}`);
  }
  if (pieces && fact.branch === 'played' && fact.plyDepth === 0
    && (capture?.netGain <= 0 || fact.domain === 'tactic' && capture?.cost && terms?.costs.length === 0)
    && fact.meta.settledPly > fact.plyDepth) return `The continuation can win ${pieces}`;
  return pieces ? tactic(fact, `win ${pieces}`, `wins ${pieces}`)
    : tactic(fact, 'come out ahead in material', 'comes out ahead in material');
}

function mate(fact, args) {
  if (fact.id === 'prevents_mate') return 'This prevents an immediate checkmate';
  if (fact.id === 'insufficient_material') return action(fact.branch,
    'reach a draw by insufficient material', 'draws by insufficient material');
  if (fact.id === 'repetition_draw') return 'This repeats the position, so a draw can be claimed';
  if (fact.id === 'stalemate') {
    if (fact.branch === 'allows') return 'This allows a stalemate';
    if (fact.branch === 'misses') return 'This misses a stalemate';
    return ['blunder', 'mistake', 'miss', 'inaccuracy'].includes(args?.label)
      ? 'This causes a stalemate' : 'This forces a stalemate';
  }
  const { mateIn } = fact.meta;
  if (fact.id === 'mate_threat') {
    return action(fact.branch, 'threaten mate in one', 'threatens mate in one');
  }
  const motif = { back_rank_mate: 'back-rank mate', smothered_mate: 'smothered mate' }[fact.id];
  const count = mateIn === 1 ? 'one' : mateIn;
  const result = motif ? `a ${motif} in ${count}` : `mate in ${count}`;
  if (fact.branch === 'allows') return mateIn === 1 && !ERROR_LABELS.has(args?.label)
    ? `The opponent has ${result}` : `This allows ${result}`;
  if (fact.branch === 'misses') return `This misses ${result}`;
  if (mateIn === 1) return motif ? `This delivers a ${motif}` : 'Checkmate';
  return `This forces ${result}`;
}

const targetPawn = ({ region }) => region
  ? `the ${region} pawn` : 'an opposing pawn';

function checkingPhrase(meta) {
  return meta.checkCount >= 2 ? 'a series of checks' : 'a forcing check';
}

function checkDescription(fact) {
  const { checkCount, transition } = fact.meta;
  if (!checkCount) return '';
  if (checkCount === 1) return action(fact.branch, 'give a forcing check', 'gives a forcing check');
  const [verb, thirdPerson] = transition === 'continues'
    ? ['keep the king under attack', 'keeps the king under attack']
    : transition === 'worsens'
      ? ['intensify the attack on the king', 'intensifies the attack on the king']
      : ['put the king under attack', 'puts the king under attack'];
  return action(fact.branch, `${verb} with ${checkingPhrase(fact.meta)}`,
    `${thirdPerson} with ${checkingPhrase(fact.meta)}`);
}

function tacticalPrice(fact) {
  const { capture, tradeTerms } = fact.meta;
  if (tradeTerms) return ` for ${pieceList(tradeTerms.costs)}`;
  const price = capture?.compensation ?? [];
  return !isDeepPayoff(fact) && capture?.cost > 0 && capture.netGain > 0 && price.length
    ? ` for ${pieceList(price)}` : '';
}

const softenTacticalPrize = (fact) => isDeepPayoff(fact) && fact.meta.capture
  && (fact.meta.capture.cost > 0 || fact.meta.capture.netGain > fact.materialDelta);

function tacticalPrize(fact, opponentOwned = false) {
  if (softenTacticalPrize(fact)) return 'material';
  const { target, tradeTerms } = fact.meta;
  const extra = tradeTerms?.wins.slice() ?? [];
  if (extra.includes(target)) extra.splice(extra.indexOf(target), 1);
  const prize = `${opponentOwned ? 'the opponent’s' : 'the'} ${target}`;
  return `${prize}${extra.length ? ` and ${pieceList(extra)}` : ''}${tacticalPrice(fact)}`;
}

const POSITIONAL = {
  simplifies: ({ target, piece }) => [
    piece === target ? `trade ${piece}s` : `trade a ${piece} for a ${target}`, '',
  ],
  safer_king_evasion: () => ['answer the check by putting the king under less pressure', ''],
  king_has_room: () => ['move the king to a square with more escape routes', ''],
  more_active_piece: ({ piece }) => [`give the ${piece} more room to move`, ''],
  opens_piece_lines: ({ piece, sliderFrom }) => [`open up lines for the ${piece}`, sliderFrom
    ? piece === 'bishop' ? 'opens the bishop’s diagonal' : `opens a line for the ${piece}` : ''],
  challenges_pawn: (meta) => [`challenge ${targetPawn(meta)} directly`, ''],
  backs_piece_with_pawn: ({ target }) => [`give the ${target} pawn support`, ''],
  centralizes_piece: ({ piece }) => [`use the ${piece} to control more of the center`, ''],
  prepares_castling: () => ['clear the way for castling', ''],
  prepares_fianchetto: () => ['prepare to fianchetto the bishop', 'prepares to fianchetto the bishop'],
  connects_rooks: () => ['connect the rooks so they can support each other', ''],
  preserves_pawn_structure: ({ piece, target, weakness }) => [
    `take the ${target} with the ${piece} and avoid ${weakness === 'doubled_pawns' ? 'doubling the pawns' : 'isolating a pawn'}`, '',
  ],
  avoids_pawn_capture: ({ target }) => [`keep the opponent’s pawn from taking the ${target} profitably`, ''],
  central_pawn: ({ occupies }) => [occupies ? 'put a pawn in the center' : 'use the pawn to control more of the center', ''],
  develops_piece: ({ piece, fianchetto }) => fianchetto ? ['fianchetto the bishop', 'fianchettoes the bishop']
    : [`develop the ${piece}`, `develops the ${piece}`],
  center_control: ({ occupies, piece }) => [
    occupies ? 'occupy the center' : `use the ${piece} to control the center`,
    occupies ? 'occupies the center' : `uses the ${piece} to control the center`,
  ],
  creates_passer: () => ['create a passed pawn', 'creates a passed pawn'],
  advances_passer: () => ['advance the passed pawn', 'advances the passed pawn'],
  blockades_passer: () => ['blockade the passed pawn', 'blockades the passed pawn'],
  rook_file: ({ open }) => [`put the rook on ${open ? 'an open' : 'a semi-open'} file`, `puts the rook on ${open ? 'an open' : 'a semi-open'} file`],
  rook_seventh: () => ['get the rook onto the seventh rank', 'gets the rook onto the seventh rank'],
  knight_outpost: () => ['give the knight a secure outpost', 'gives the knight a secure outpost'],
  activates_king: () => ['bring the king toward the center', 'brings the king toward the center'],
  kicks_piece: ({ target }) => [`drive the ${target} away with a pawn`, `drives the ${target} away with a pawn`],
  attacks_piece: ({ piece, target }, branch) => [
    `attack the ${piece === target && branch !== 'allows' ? 'opposing ' : ''}${target}`,
    `attacks the ${piece === target && branch !== 'allows' ? 'opposing ' : ''}${target}`,
  ],
  adds_attacker: ({ target }) => [`add an attacker to the ${target}`, `adds an attacker to the ${target}`],
  challenges_piece: ({ target }) => [`challenge the opposing ${target}`, `challenges the opposing ${target}`],
  improves_mobility: ({ piece }) => [`give the ${piece} more room to move`, `gives the ${piece} more room to move`],
  blocks_attack: ({ target, threat }) => {
    const attack = threat ? `${threatSource(threat)}’s attack on the ${target}` : `the attack on the ${target}`;
    return [`cut off ${attack}`, `cuts off ${attack}`];
  },
  defends_piece: ({ target, threat }) => {
    const defense = threat ? `the ${target} from ${threatSource(threat)}` : `the threatened ${target}`;
    return [`protect ${defense}`, `protects ${defense}`];
  },
  saves_piece: ({ target, threat }) => threat
    ? [`save the ${target} from capture by ${threatSource(threat)}`, `saves the ${target} from capture by ${threatSource(threat)}`]
    : [`move the threatened ${target} to safety`, `moves the threatened ${target} to safety`],
  changes_capturer: ({ piece, target }) => [piece === target
    ? `use your ${piece} for the capture` : `take the ${target} with the ${piece}`, ''],
  gains_tempo: ({ piece, target, develops }) => develops
    ? [`develop the ${piece} with an attack on the ${target}`, `develops the ${piece} with an attack on the ${target}`]
    : (piece
      ? [`gain time with the ${piece} by attacking the ${target}`, `gains time with the ${piece} by attacking the ${target}`]
      : [`gain time by attacking the ${target}`, `gains time by attacking the ${target}`]),
  builds_pressure: ({ target, transition, targetId, attackUci }) => {
    if (transition === 'worsens') return [`increase the pressure on the ${target}`, `increases the pressure on the ${target}`];
    const victim = attackUci ? target === 'pawn' ? `the ${targetId}-pawn` : `the ${target} on ${targetId}` : `the ${target}`;
    return [`put pressure on ${victim}`, `puts pressure on ${victim}`];
  },
  pressure_on_pin: ({ target }) => [`add pressure to the pinned ${target}`, `adds pressure to the pinned ${target}`],
  coordinates_sliders: ({ piece }) => [`coordinate the ${piece} with another piece on the same line`, `lines up the ${piece} with another piece to build pressure`],
  pawn_chain: () => ['link the pawns into a chain', 'links the pawns into a chain'],
  pawn_break: (meta) => [`challenge ${targetPawn(meta)}`, `challenges ${targetPawn(meta)}`],
  backward_pawn: () => ['', 'leaves a backward pawn that cannot advance safely'],
  doubled_pawns: () => ['', 'doubles your pawns'],
  isolated_pawn: () => ['', 'leaves the pawn without support from either neighboring file'],
  passive_retreat: ({ piece }) => ['', `retreats with the ${piece} and gives it fewer squares`],
};

const FOLLOW_UP = {
  challenge_pawn: (meta) => `challenging ${targetPawn(meta)}`,
  castle: () => 'castling',
  create_passer: () => 'creating a passed pawn',
  advance_passer: () => 'advancing the passed pawn',
  rook_open_file: () => 'putting a rook on an open file',
  develop_to_center: ({ piece }) => `developing the ${piece} toward the center`,
};

function describe(fact, args, opponentOwned = false) {
  if (fact.domain === 'mate') return mate(fact, args);
  const { id, branch, meta } = fact;
  const { target, attacker, piece, wing } = meta;
  if (meta.afterExchange && id === 'creates_passer') {
    if (branch === 'allows') return 'This leaves the opponent with a passed pawn after the trades';
    return action(branch, 'create a passed pawn after the trades', 'leaves you with a passed pawn after the trades');
  }
  if (meta.effect === 'tempo_attack') {
    const subject = branch === 'allows' ? 'The opponent’s' : branch === 'misses' ? 'In the better line, the' : 'The';
    return `${subject} ${piece} can then attack the ${target} with tempo`;
  }
  if (meta.effect) {
    const subject = { allows: 'The opponent can follow up', misses: 'The better line follows up', played: 'The line continues' };
    return `${subject[branch]} by ${FOLLOW_UP[meta.effect](meta)}`;
  }
  if (POSITIONAL[id]) return action(branch, ...POSITIONAL[id](meta, branch));
  switch (id) {
    case 'pawn_offer_with_attack': return action(branch,
      `attack the ${target} by offering a pawn`, `attacks the ${target} and offers the pawn`);
    case 'offers_trade': return action(branch, `offer ${tradeOffer(meta)}`, `offers ${tradeOffer(meta)}`);
    case 'king_capture_skewer': return `This allows a ${piece} sacrifice. Taking it with the king allows a ${attacker} skewer on the king and ${target}`;
    case 'prevents_material_loss': return action(branch, ...(POSITIONAL[meta.action] ?? POSITIONAL.defends_piece)(meta));
    case 'only_legal_move': return 'Only legal move';
    case 'opening': return meta.openingName ? `This follows the ${meta.openingName}` : 'This follows opening theory';
    case 'castles': return action(branch, `castle ${wing}`,
      `castles ${wing}${meta.rookReady ? ', bringing the rook into play' : ''}`);
    case 'check_evasion': {
      if (branch === 'misses' && meta.checker) return `The better move would capture the checking ${meta.checker}`;
      const description = {
        capture: ['capture the checking piece', 'captures the checking piece'],
        block: ['block the check', 'blocks the check'],
        evade: ['move the king out of check', 'moves the king out of check'],
      };
      return action(branch, ...description[meta.method]);
    }
    case 'forcing_checks': return checkDescription(fact);
    case 'checking_exchange': {
      const { terms, recovery } = meta;
      const prize = pieceList(terms.wins) + (terms.costs.length ? ` for ${pieceList(terms.costs)}` : '');
      const verb = recovery ? 'recover' : 'win';
      return tactic(fact, `${verb} ${prize} with a forcing check`, `${verb}s ${prize} with a forcing check`);
    }
    case 'breaches_king_shelter': return action(branch, 'take a pawn from the king’s shelter with check',
      'takes a pawn from the king’s shelter with check');
    case 'king_luft': return 'This gives the king an escape square';
    case 'back_rank_weakness': return 'This leaves the king vulnerable on the back rank';
    case 'shatters_king_shield': return meta.enPassant
      ? `This lets an en passant capture break up the ${wing} pawn shield`
      : `This lets a pawn exchange break up the ${wing} pawn shield`;
    case 'weakens_king_shield': return `This weakens the ${wing} pawn shield`;
    case 'opens_king_line': return meta.checks
      ? `The opponent’s ${attacker} gets a direct line to the king`
      : `The opponent’s ${attacker} gains a line into the king’s shelter`;
    case 'promotion_threat': return action(branch, 'threaten to promote the pawn', 'threatens to promote the pawn');
    case 'promotion_stoppage':
      if (branch === 'played' && fact.plyDepth === 0 && meta.capturePly > 0) {
        return `This promotes the pawn, and if the ${target} takes the new ${meta.promotedTo}, you can take it in return`;
      }
      if (branch === 'allows') return `Stopping the pawn’s promotion costs the ${target} in this line`;
      return tactic(fact, `win the ${target} after it gets in the way of promotion`,
        `threatens promotion, and stopping the pawn costs the opponent a ${target} in this line`);
    case 'pawn_promotion': {
      if (fact.plyDepth >= 4 && !meta.givesCheck) return tactic(fact, 'get a pawn to promotion', 'gets a pawn to promotion');
      const what = `${article(meta.promotedTo)} ${meta.promotedTo}${meta.givesCheck ? ' with check' : ''}`;
      return fact.plyDepth === 0 && branch === 'played'
        ? `This promotes the pawn to ${what}`
        : tactic(fact, `promote a pawn to ${what}`, `sets up promotion to ${what}`);
    }
    case 'free_capture': {
      if (meta.capture?.cost !== 0) return material(fact);
      const verb = `capture a free ${target}`;
      if (branch === 'allows') return `This lets the opponent take the ${target} for free`;
      return tactic(fact, verb, `captures a free ${target}`);
    }
    case 'captures_piece': return `This captures ${article(target)} ${target}`;
    case 'clean_recapture': return action(branch, `recapture the ${target}`, `recaptures the ${target}`);
    case 'equal_trade': {
      const compensation = meta.capture?.compensation;
      const [given] = compensation ?? [];
      if (meta.capture?.counterCapturedPiece && compensation.length === 1) {
        const victim = `${article(target)} ${target}`;
        if (branch === 'played' && fact.plyDepth === 0) return `This captures ${victim}`;
        const payment = given === target ? 'one' : `${article(given)} ${given}`;
        return action(branch, `take ${victim} and let the other side take ${payment} in return`,
          `takes ${victim} and lets the other side take ${payment} in return`);
      }
      const pieces = compensation?.length === 1
        ? given === target ? `${target}s` : `a ${given} for a ${target}`
        : `the ${target}`;
      return action(branch, `trade ${pieces}`, `trades ${pieces}`);
    }
    case 'exchange_pawn': {
      const [payoff, result] = fact.materialDelta > 0 ? ['win a pawn', 'wins a pawn']
        : [`remove the advanced ${meta.pawnFile}-pawn`, `removes the advanced ${meta.pawnFile}-pawn`];
      return action(branch, `trade ${meta.traded}s and ${payoff}`, `trades ${meta.traded}s and ${result}`);
    }
    case 'sound_sacrifice': return `This offers the ${piece} as a sound sacrifice`;
    case 'favorable_trade':
    case 'exchange_win':
    case 'material_gain': return material(fact);
    case 'ignored_hanging_threat': return `This ignores the threat on the ${target}`;
    case 'hanging_piece': return meta.capture?.cost === 0
      ? `This gives away a free ${target}` : material(fact);
    case 'abandoned_defender': return `Moving the ${meta.defender} lets the opponent win the ${target}`;
    case 'discovered_check':
      if (meta.doubleCheck) return tactic(fact, 'give double check', 'gives double check');
      if (meta.enPassant) return tactic(fact, 'give a discovered check with en passant', 'gives a discovered check with en passant');
      return tactic(fact, 'give a discovered check', 'gives a discovered check');
    case 'discovered_attack': {
      if (softenTacticalPrize(fact)) return tactic(fact, `win material with a discovered attack on the ${target}`,
        `wins material with a discovered attack on the ${target}`);
      const payoff = `win ${tacticalPrize(fact, opponentOwned)}`;
      return tactic(fact, `${payoff} with a discovered attack`, `${payoff.replace('win', 'wins')} with a discovered attack`);
    }
    case 'fork': {
      if (meta.recovers) return `This lets the opponent fork the king and ${target} and recover a ${target}`;
      if (meta.otherTarget === target) {
        const forked = opponentOwned ? `the opponent’s two ${target}s` : `both ${target}s`;
        const result = softenTacticalPrize(fact) ? 'material' : `one of them${tacticalPrice(fact)}`;
        return tactic(fact, `fork ${forked} and win ${result}`, `forks ${forked} and wins ${result}`);
      }
      const prize = tacticalPrize(fact, opponentOwned);
      const forked = `the ${meta.otherTarget} and ${opponentOwned && softenTacticalPrize(fact) ? 'the opponent’s ' : ''}${target}`;
      return tactic(fact, `win ${prize} with a fork on ${forked}`, `forks ${forked}, winning ${prize}`);
    }
    case 'pin': {
      if (softenTacticalPrize(fact)) return tactic(fact, `win material by pinning the ${target}`,
        `pins the ${target} and wins material`);
      const price = tacticalPrice(fact);
      return tactic(fact, price ? `pin the ${target} to the ${meta.anchor} and win it${price}`
        : `win the ${target} by pinning it to the ${meta.anchor}`,
      `pins the ${target} to the ${meta.anchor} and wins it${price}`);
    }
    case 'skewer': return tactic(fact, `skewer the ${meta.front} and win ${tacticalPrize(fact, opponentOwned)}`,
      `skewers the ${meta.front} and wins ${tacticalPrize(fact)}`);
    case 'removes_defender': return tactic(fact, `remove the defender and win the ${target}`, `removes the defender and wins the ${target}`);
    case 'overloaded_defender': return tactic(fact, `exploit the overloaded ${meta.defender} to win the ${target}`, `overloads the ${meta.defender} and wins the ${target}`);
    case 'deflection': return tactic(fact, `pull the ${meta.deflected} away from its defense of the ${target}`, `pulls the ${meta.deflected} away from its defense of the ${target}`);
    case 'attraction': return tactic(fact, `lure the ${meta.piece} out and win material`, `draws the ${meta.piece} out to win material`);
    case 'intermezzo': return tactic(fact, `play an in-between move before taking the ${target}`, `plays an in-between move before taking the ${target}`);
    case 'interference': return tactic(fact, `cut off the defense of the ${target}`, `cuts off the defense of the ${target}`);
    case 'x_ray': return tactic(fact, `win the ${target} through an X-ray`, `wins the ${target} through an X-ray`);
    case 'trapped_piece': return tactic(fact, `trap the ${target}`, `traps the ${target}`);
    default: return '';
  }
}

function safeOpeningName(name) {
  const cleaned = name?.replace(ALGEBRAIC, '').replace(/[—:]+/g, ', ')
    .replace(/\s+,/g, ',').replace(/(?:\s*,\s*){2,}/g, ', ').replace(/\s+/g, ' ')
    .replace(/\s*\(\s*\)/g, '').replace(/[,\s]+$/g, '').trim();
  return cleaned || null;
}

function fallback(args) {
  if (args.san?.endsWith('#')) return 'Checkmate.';
  if (args.label === 'book') return 'This follows opening theory.';
  if (args.label === 'forced') return 'Only legal move.';
  const { bestScore, playedScore, fenBefore, ply = 20 } = args;
  const best = bestScore?.mate ? Math.sign(bestScore.mate) * 1000 : bestScore?.cp ?? 0;
  const played = playedScore?.mate ? Math.sign(playedScore.mate) * 1000 : playedScore?.cp ?? 0;
  const pieces = fenBefore?.split(' ')[0].match(/[nbrq]/gi)?.length;
  const endgame = pieces != null ? pieces <= 4 : ply >= 65;
  if (ERROR_LABELS.has(args.label)) {
    if (best >= 175 && played < 90) return 'This lets a comfortable advantage slip.';
    if (best >= -65 && played <= -120) return 'This tips the position in the opponent’s favor.';
    if (played <= -170) return 'This makes an already difficult position harder to hold.';
    if (best >= 75 && played >= 65) return 'The advantage is still there, but it’s harder to convert now.';
    if (Math.abs(best) <= 65 && Math.abs(played) <= 100) return 'The position is still close, but this gives up some ground.';
    return endgame ? 'This makes the ending harder to play.' : 'This makes the position harder to play.';
  }
  if (played >= 100) return 'You have the advantage here.';
  if (played <= -110) return 'The position is difficult to hold.';
  if (endgame && Math.abs(played) <= 65) return 'The ending is balanced.';
  return ply <= 16 ? 'This is a sound opening move.' : 'This is a solid move.';
}

export function renderReferenceCoach({ primary, secondary }, args) {
  if (!primary) return fallback(args);
  if (primary.id === 'opening') {
    const opening = safeOpeningName(primary.meta.openingName);
    if (secondary) {
      return `${describe(secondary)}${opening ? ` in the ${opening}` : ''}.`;
    }
    return opening ? `This follows the ${opening}.` : 'This follows opening theory.';
  }
  const first = describe(primary, args);
  if (!first) return fallback(args);
  if (!secondary) return `${first}.`;
  if (primary.branch === 'allows' && secondary.branch === 'misses' && primary.meta.target === secondary.meta.target
    && ['hanging_piece', 'ignored_hanging_threat'].includes(primary.id) && primary.meta.capture?.cost === 0) {
    const target = primary.meta.target;
    const loss = primary.id === 'ignored_hanging_threat'
      ? `This ignores the threat to your ${target}` : `This gives away your ${target}`;
    if (secondary.id === 'free_capture' && secondary.meta.capture?.cost === 0) {
      return `${loss}. You could have taken the opponent’s ${target} for free.`;
    }
    if (['discovered_attack', 'fork', 'skewer'].includes(secondary.id)) {
      return `${loss}. ${describe(secondary, args, true)}.`;
    }
  }
  if (primary.id === 'insufficient_material' && secondary.id === 'pawn_promotion') {
    return `${describe(secondary, args)}, leaving insufficient material for checkmate.`;
  }
  if (primary.domain === 'mate' && primary.meta.mateIn && secondary.id === 'pawn_promotion') {
    const { promotedTo, givesCheck } = secondary.meta;
    if (primary.branch === 'misses' && secondary.plyDepth === 0) {
      return `Promoting to ${article(promotedTo)} ${promotedTo} would force mate in ${primary.meta.mateIn}.`;
    }
    return `${first}. The line includes a promotion to ${article(promotedTo)} ${promotedTo}${givesCheck ? ' with check' : ''}.`;
  }
  if (primary.id === 'check_evasion' && secondary.id === 'offers_trade') return `${first} and offers ${tradeOffer(secondary.meta)}.`;
  if (secondary.id === 'forcing_checks') {
    if (primary.id === 'breaches_king_shelter' && secondary.meta.checks?.[1]) {
      return `${first}. A ${secondary.meta.checks[1].piece} check can follow.`;
    }
    const pieces = materialPayoff(primary);
    const subject = primary.branch === 'allows' ? 'the opponent can use' : primary.branch === 'misses' ? 'you could use' : 'you can use';
    const context = primary.branch === 'misses' ? 'In the better line' : 'In the continuation';
    return `${context}, ${subject} ${checkingPhrase(secondary.meta)} to ${pieces ? `win ${pieces}` : 'come out ahead in material'}.`;
  }
  if (secondary.id === 'opens_king_line') {
    const { attacker, direction, checks } = secondary.meta;
    const line = direction === 'diagonal' ? 'a diagonal' : direction === 'file' ? 'a file' : 'a rank';
    return `${first}. The opponent’s ${attacker} gains ${line} ${checks ? 'to the king' : 'into the king’s shelter'}.`;
  }
  if (primary.id === 'develops_piece' && secondary.id === 'center_control') return `${first} and helps control the center.`;
  if (secondary.id === 'sound_sacrifice') {
    const piece = secondary.meta.piece;
    return secondary.meta.offered
      ? `${first}. The move also offers the ${piece} as a sacrifice.`
      : `${first}. The ${piece} sacrifice makes that possible.`;
  }
  const second = describe(secondary, args);
  return second ? `${first}. ${capitalize(second)}.` : `${first}.`;
}

export function renderCoach(ranked, args, variant) {
  const reference = renderReferenceCoach(ranked, args);
  return reference === fallback(args)
    ? styleFallback(reference, args, variant)
    : styleCoachCopy(reference, args, variant);
}
