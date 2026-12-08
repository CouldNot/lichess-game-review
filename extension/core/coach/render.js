import { ERROR_LABELS } from './contrast.js';

const ALGEBRAIC = /(?<![a-z0-9])(?:[KQRBN][a-h1-8]{0,2}x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8](?:=[QRBN])?|[O0]-[O0](?:-[O0])?)[+#]?(?![a-z0-9])/gi;

const article = (word) => /^[aeiou]/i.test(word) ? 'an' : 'a';
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

function action(branch, verb, thirdPerson) {
  if (branch === 'allows') return `This lets the opponent ${verb}`;
  if (branch === 'misses') return `The better move would ${verb}`;
  return `This ${thirdPerson}`;
}

function tactic(fact, verb, thirdPerson) {
  if (fact.branch === 'allows') return `This allows the opponent to ${verb}`;
  if (fact.branch === 'misses') return `This misses a chance to ${verb}`;
  return `This ${thirdPerson}`;
}

function pieceList(pieces) {
  const counts = new Map();
  for (const piece of pieces) counts.set(piece, (counts.get(piece) ?? 0) + 1);
  return [...counts].map(([piece, count]) => count === 1 ? `a ${piece}`
    : `${['zero', 'one', 'two', 'three'][count] ?? count} ${piece}s`).join(' and ');
}

function materialPayoff(fact) {
  const { target, terms, namedGain, capture } = fact.meta;
  if (capture?.cost && capture.compensation.length && ['exchange_win', 'favorable_trade', 'hanging_piece'].includes(fact.id)) {
    return `${pieceList([capture.capturedPiece])} for ${pieceList(capture.compensation)}`;
  }
  if (fact.id === 'exchange_win') return 'a rook for a minor piece';
  if (terms?.wins.length && terms.wins.length <= 2 && terms.costs.length <= 2) {
    return pieceList(terms.wins) + (terms.costs.length ? ` for ${pieceList(terms.costs)}` : '');
  }
  return namedGain ? `a ${target}` : '';
}

function material(fact) {
  const pieces = materialPayoff(fact);
  const { capture } = fact.meta;
  if (fact.branch === 'allows' && capture?.cost && capture.compensation.length
    && ['exchange_win', 'favorable_trade', 'hanging_piece'].includes(fact.id)) {
    return `This gives up the ${capture.capturedPiece} for ${pieceList(capture.compensation)}`;
  }
  return pieces ? tactic(fact, `win ${pieces}`, `wins ${pieces}`)
    : tactic(fact, 'come out ahead in material', 'comes out ahead in material');
}

function mate(fact) {
  if (fact.id === 'prevents_mate') return 'This prevents an immediate checkmate';
  const { mateIn } = fact.meta;
  if (fact.id === 'mate_threat') {
    return action(fact.branch, 'threaten mate in one', 'threatens mate in one');
  }
  const motif = { back_rank_mate: 'back-rank mate', smothered_mate: 'smothered mate' }[fact.id];
  const count = mateIn === 1 ? 'one' : mateIn;
  const result = motif ? `a ${motif} in ${count}` : `mate in ${count}`;
  if (fact.branch === 'allows') return `This allows ${result}`;
  if (fact.branch === 'misses') return `This misses ${result}`;
  if (mateIn === 1) return motif ? `This delivers a ${motif}` : 'Checkmate';
  return `This forces ${result}`;
}

const POSITIONAL = {
  uses_check: ({ piece, kingMoved }) => [kingMoved ? `check with the ${piece} and force the king to move` : `give check with the ${piece}`, ''],
  simplifies: ({ target, piece }) => [
    piece === target ? `trade ${piece}s` : `trade a ${piece} for a ${target}`, '',
  ],
  safer_king_evasion: () => ['answer the check by putting the king under less pressure', ''],
  king_has_room: () => ['move the king to a square with more escape routes', ''],
  more_active_piece: ({ piece }) => [`give the ${piece} more room to move`, ''],
  opens_piece_lines: ({ piece }) => [`open up lines for the ${piece}`, ''],
  challenges_pawn: () => ['challenge the opposing pawn directly', ''],
  backs_piece_with_pawn: ({ target }) => [`give the ${target} pawn support`, ''],
  centralizes_piece: ({ piece }) => [`use the ${piece} to control more of the center`, ''],
  prepares_castling: () => ['clear the way for castling', ''],
  connects_rooks: () => ['connect the rooks so they can support each other', ''],
  preserves_pawn_structure: ({ piece, target }) => [`take the ${target} with the ${piece} and keep the pawns intact`, ''],
  avoids_pawn_capture: ({ target }) => [`keep the opponent’s pawn from taking the ${target} profitably`, ''],
  central_pawn: ({ occupies }) => [occupies ? 'put a pawn in the center' : 'use the pawn to control more of the center', ''],
  develops_piece: ({ piece }) => [`develop the ${piece}`, `develops the ${piece}`],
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
  attacks_piece: ({ piece, target }) => [`attack the ${target} with the ${piece}`, `uses the ${piece} to attack the ${target}`],
  improves_mobility: ({ piece }) => [`give the ${piece} more room to move`, `gives the ${piece} more room to move`],
  blocks_attack: ({ target }) => [`cut off the attack on the ${target}`, `cuts off the attack on the ${target}`],
  defends_piece: ({ target }) => [`protect the threatened ${target}`, `protects the threatened ${target}`],
  saves_piece: ({ target }) => [`move the threatened ${target} to safety`, `moves the threatened ${target} to safety`],
  changes_capturer: ({ piece, target }) => [`take the ${target} with the ${piece}`, ''],
  gains_tempo: ({ piece, target, develops }) => develops
    ? [`develop the ${piece} with an attack on the ${target}`, `develops the ${piece} with an attack on the ${target}`]
    : [`gain time by attacking the ${target}`, `gains time by attacking the ${target}`],
  builds_pressure: ({ target }) => [`add pressure to the ${target}`, `adds pressure to the ${target}`],
  pressure_on_pin: ({ target }) => [`add pressure to the pinned ${target}`, `adds pressure to the pinned ${target}`],
  coordinates_sliders: ({ piece }) => [`coordinate the ${piece} with another piece on the same line`, `lines up the ${piece} with another piece to build pressure`],
  pawn_chain: () => ['link the pawns into a chain', 'links the pawns into a chain'],
  pawn_break: () => ['challenge the pawn structure', 'challenges the pawn structure'],
  backward_pawn: () => ['', 'leaves a backward pawn that cannot advance safely'],
  doubled_pawns: () => ['', 'doubles your pawns'],
  isolated_pawn: () => ['', 'leaves the pawn without support from either neighboring file'],
  passive_retreat: ({ piece }) => ['', `retreats with the ${piece} and gives it fewer squares`],
};

const FOLLOW_UP = {
  challenge_pawn: () => 'challenging an opposing pawn',
  castle: () => 'castling',
  create_passer: () => 'creating a passed pawn',
  advance_passer: () => 'advancing the passed pawn',
  rook_open_file: () => 'putting a rook on an open file',
  develop_to_center: ({ piece }) => `developing the ${piece} toward the center`,
  tempo_attack: ({ target }) => `gaining time by attacking the ${target}`,
};

function describe(fact) {
  if (fact.domain === 'mate') return mate(fact);
  const { id, branch, meta } = fact;
  const { target, attacker, piece, wing } = meta;
  if (meta.effect) {
    const subject = { allows: 'The opponent can follow up', misses: 'The better line follows up', played: 'The line continues' };
    return `${subject[branch]} by ${FOLLOW_UP[meta.effect](meta)}`;
  }
  if (POSITIONAL[id]) return action(branch, ...POSITIONAL[id](meta));
  const setup = branch === 'played' && fact.plyDepth > 0;
  switch (id) {
    case 'prevents_material_loss': {
      if (meta.action === 'saves_piece') return `This moves the threatened ${target} to safety`;
      if (meta.action === 'blocks_attack') return `This cuts off the attack on the ${target}`;
      return `This protects the threatened ${target}`;
    }
    case 'only_legal_move': return 'Only legal move';
    case 'opening': return meta.openingName ? `This follows the ${meta.openingName}` : 'This follows opening theory';
    case 'castles': return action(branch, `castle ${wing}`, `castles ${wing}, bringing the rook into play`);
    case 'check_evasion': {
      const description = {
        capture: ['capture the checking piece', 'captures the checking piece'],
        block: ['block the check', 'blocks the check'],
        evade: ['move the king out of check', 'moves the king out of check'],
      };
      return action(branch, ...description[meta.method]);
    }
    case 'forcing_checks': return action(branch, 'keep the king under attack with a series of checks',
      'keeps the king under attack with a series of checks');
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
      if (branch === 'allows') return `Stopping the pawn’s promotion costs the ${target} in this line`;
      return tactic(fact, `win the ${target} after it gets in the way of promotion`,
        `threatens promotion, and stopping the pawn costs the opponent a ${target} in this line`);
    case 'pawn_promotion': {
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
    case 'clean_recapture': return action(branch, `regain the material by taking the ${target}`, `recaptures the ${target} and restores the material balance`);
    case 'equal_trade': return action(branch, `trade the ${target} without losing material`, `trades the ${target} without losing material`);
    case 'sound_sacrifice': return `This offers the ${piece} as a sound sacrifice`;
    case 'favorable_trade':
    case 'exchange_win':
    case 'material_gain': return material(fact);
    case 'ignored_hanging_threat': return `This ignores the threat on the ${target}`;
    case 'hanging_piece': return meta.capture?.cost === 0
      ? `This gives away a free ${target}` : material(fact);
    case 'abandoned_defender': return `Moving the ${meta.defender} lets the opponent win the ${target}`;
    case 'discovered_check': return fact.plyDepth === 0 || branch !== 'played'
      ? tactic(fact, 'uncover a discovered check', 'gives a discovered check')
      : 'This sets up a discovered check';
    case 'discovered_attack': {
      const payoff = meta.tradePiece ? `win the ${target} for a ${meta.tradePiece}` : `win the ${target}`;
      return tactic(fact, `${payoff} with a discovered attack`,
        setup ? `sets up a discovered attack to ${payoff}` : `${payoff.replace('win', 'wins')} with a discovered attack`);
    }
    case 'fork': {
      const payoff = `win the ${target} with a fork on the ${meta.otherTarget} and ${target}`;
      return tactic(fact, payoff, setup ? `sets up a fork to win the ${target}` : `forks the ${target} and ${meta.otherTarget}, winning the ${target}`);
    }
    case 'pin': return tactic(fact, `win the ${target} by pinning it to the ${meta.anchor}`, `wins the ${target} by pinning it to the ${meta.anchor}`);
    case 'skewer': return tactic(fact, `skewer the ${meta.front} and win the ${target}`,
      setup ? `sets up a skewer to win the ${target}` : `skewers the ${meta.front} and wins the ${target}`);
    case 'removes_defender': return tactic(fact, `remove the defender and win the ${target}`, `removes the defender and wins the ${target}`);
    case 'overloaded_defender': return tactic(fact, `exploit the overloaded ${meta.defender} to win the ${target}`, `overloads the ${meta.defender} and wins the ${target}`);
    case 'deflection': return tactic(fact, `pull the ${meta.deflected} away from its defense of the ${target}`, `pulls the ${meta.deflected} away from its defense of the ${target}`);
    case 'attraction': return tactic(fact, `lure the ${meta.piece} out and win material`, `draws the ${meta.piece} out to win material`);
    case 'intermezzo': return tactic(fact, `play an in-between move before taking the ${target}`, `plays an in-between move before taking the ${target}`);
    case 'interference': return tactic(fact, `cut off the defense of the ${target}`, `cuts off the defense of the ${target}`);
    case 'x_ray': return tactic(fact, `win the ${target} through an X-ray`, `wins the ${target} through an X-ray`);
    case 'trapped_piece': return tactic(fact, `win the trapped ${target}`, `wins the trapped ${target}`);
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
    if (Math.abs(best) <= 65 && Math.abs(played) <= 100) return 'A more accurate move would have kept the balance.';
    return endgame ? 'This makes the ending harder to play.' : 'This gives the opponent more room to play.';
  }
  if (played >= 100) return 'This maintains the advantage.';
  if (played <= -110) return 'This keeps the position as resistant as possible.';
  if (endgame) return 'This keeps the ending balanced.';
  return ply <= 16 ? 'This keeps the opening position sound.' : 'This keeps the position solid.';
}

export function renderCoach({ primary, secondary }, args) {
  if (!primary) return fallback(args);
  if (primary.id === 'opening') {
    const opening = safeOpeningName(primary.meta.openingName);
    if (secondary) {
      return `${describe(secondary)}${opening ? ` in the ${opening}` : ''}.`;
    }
    return opening ? `This follows the ${opening}.` : 'This follows opening theory.';
  }
  const first = describe(primary);
  if (!first) return fallback(args);
  if (!secondary) return `${first}.`;
  if (secondary.id === 'forcing_checks') {
    const pieces = materialPayoff(primary);
    const subject = primary.branch === 'allows' ? 'The opponent can use' : primary.branch === 'misses' ? 'The better line would use' : 'This uses';
    return `${subject} a series of checks to ${pieces ? `win ${pieces}` : 'come out ahead in material'}.`;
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
  const second = describe(secondary);
  return second ? `${first}. ${capitalize(second)}.` : `${first}.`;
}
