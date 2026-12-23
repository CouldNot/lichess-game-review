// Copy varies after the renderer has selected the claim and its degree of certainty.
// Twelve positions cover every two-, three-, or four-option lead.
const LEAD_VARIANTS = 12;
export const MAX_COPY_VARIANTS = LEAD_VARIANTS * 4;

export function copyPerspective(args) {
  const turn = args.fenBefore?.split(' ')[1];
  const side = turn === 'w' || turn === 'b' ? turn : { white: 'w', black: 'b', w: 'w', b: 'b' }[args.color];
  return {
    side,
    mover: side === 'w' ? 'White' : side === 'b' ? 'Black' : 'the moving side',
    opponent: side === 'w' ? 'Black' : side === 'b' ? 'White' : 'the other side',
    personal: Boolean(side && args.viewerSide === side),
  };
}

export function chooseCopy(lines, args, variant, salt = 0) {
  if (Number.isInteger(variant)) return lines[((variant % lines.length) + lines.length) % lines.length];
  const seed = `${args.gameId ?? ''}|${args.fenBefore ?? ''}|${args.uci ?? args.san ?? ''}|${args.ply ?? ''}`;
  let hash = (2166136261 ^ salt) >>> 0;
  for (const char of seed) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return lines[hash % lines.length];
}

const MOVE_ACTOR = /^(?:adds|advances|attacks|blockades|blocks|brings|captures|castles|challenges|comes|controls|creates|cuts|defends|develops|doubles|draws|drives|evades|fianchettoes|forces|forks|gains|gets|gives|ignores|increases|intensifies|keeps|leaves|links|lines|moves|occupies|offers|opens|pins|plays|prepares|prevents|promotes|protects|puts|recaptures|recovers|removes|retreats|saves|sets|skewers|takes|threatens|trades|traps|uses|weakens|wins)\b/;

function subjectCase(text) {
  return text[0].toUpperCase() + text.slice(1);
}

function sentenceOptions(text, viewer) {
  const { mover, opponent, side, personal } = viewer;
  const subject = side ? mover : 'the move';
  const move = personal ? 'Your move' : 'The move';
  // These patterns keep the original verb phrase, including prices and conditions.
  let match = text.match(/^This (?:lets|allows) the opponent (?:to )?(.+)$/);
  if (match) {
    const [, reply] = match;
    return [`${subjectCase(opponent)} can now ${reply}`, `After the move, ${opponent} can ${reply}`,
      `${move} gives ${opponent} a chance to ${reply}`, `${subjectCase(opponent)} has a chance to ${reply} here`];
  }
  const missedBy = subjectCase(personal ? 'you' : mover);
  match = text.match(/^This misses a chance to win (.+?) with a fork on (.+)$/);
  if (match) {
    const [, prize, targets] = match;
    return [`A fork on ${targets} could have won ${prize}`,
      `${missedBy} could have won ${prize} with a fork on ${targets}`,
      `There was a chance to fork ${targets} and win ${prize}`,
      `${missedBy} missed a chance to win ${prize} with a fork on ${targets}`];
  }
  match = text.match(/^This misses a chance to (.+)$/);
  if (match) return [`There was a chance to ${match[1]}`, `${missedBy} had a chance to ${match[1]}`,
    `${missedBy} missed a chance to ${match[1]}`, `The move misses a chance to ${match[1]}`];
  match = text.match(/^The better move would (.+)$/);
  if (match) return [`It was stronger to ${match[1]}`, `A better option was to ${match[1]}`,
    `For ${personal ? 'you' : mover}, it was better to ${match[1]}`];
  match = text.match(/^This offers a (bishop|knight|rook|queen) trade$/);
  if (match) {
    const pieces = `${match[1]}s`;
    return [`${subjectCase(subject)} offers to trade ${pieces}`, `The ${pieces} can be exchanged here`,
      `${move} offers an exchange of ${pieces}`, `A trade of ${pieces} is available here`];
  }
  match = text.match(/^This captures (.+)$/);
  if (match) {
    const [, target] = match;
    return [`${subjectCase(subject)} takes ${target}`, `${subjectCase(target)} is captured`, `${move} captures ${target}`];
  }
  match = text.match(/^This saves the (\w+) from capture by (.+)$/);
  if (match) {
    const [, piece, attacker] = match;
    return [`The ${piece} moves and avoids capture by ${attacker}`,
      `${move} saves the ${piece} from ${attacker}`,
      `The ${piece} escapes capture by ${attacker}`,
      `${subjectCase(subject)} moves the ${piece} to avoid capture by ${attacker}`];
  }
  match = text.match(/^This puts pressure on the (.+)$/);
  if (match) return [`The ${match[1]} is under pressure now`, `${subjectCase(subject)} puts pressure on the ${match[1]}`,
    `${move} puts the ${match[1]} under pressure`];
  match = text.match(/^This gains time with the (\w+) by attacking the (.+)$/);
  if (match) return [`The ${match[1]} attacks the ${match[2]} with tempo`,
    `${subjectCase(subject)} gains time by attacking the ${match[2]} with the ${match[1]}`,
    `Attacking the ${match[2]} with the ${match[1]} gains time`];
  match = text.match(/^This recaptures the (.+)$/);
  if (match) return [`${subjectCase(subject)} recaptures, taking the ${match[1]}`, `The ${match[1]} is recaptured`];
  match = text.match(/^This attacks the (.+)$/);
  if (match) return [`${subjectCase(subject)} attacks the ${match[1]}`, `The ${match[1]} comes under attack`,
    `${move} targets the ${match[1]}`];
  match = text.match(/^This develops the (\w+)( and helps control the center)?$/);
  if (match) {
    const [, piece, center] = match;
    return [`${subjectCase(subject)} brings the ${piece} into play${center ?? ''}`,
      `The ${piece} comes into play${center ? ' and helps control the center' : ''}`,
      `${move} develops the ${piece}${center ?? ''}`];
  }
  if (text === 'This moves the king out of check') {
    return [`The king steps out of check`, `${subjectCase(subject)} gets the king out of check`];
  }
  match = text.match(/^This threatens mate in one$/);
  if (match) return [`${subjectCase(subject)} threatens immediate mate`, `There’s a threat of mate in one`];
  match = text.match(/^This (allows|misses) ((?:a )?(?:back-rank |smothered )?mate in .+)$/);
  if (match) return match[1] === 'allows'
    ? [`${subjectCase(opponent)} now has ${match[2]}`, `The move gives ${opponent} ${match[2]}`]
    : [`There was ${match[2]}`, `${subjectCase(mover)} had ${match[2]}`];
  match = text.match(/^This leaves (you|the opponent) with a passed pawn after the trades$/);
  if (match) {
    const actor = match[1] === 'the opponent' ? opponent : personal ? 'you' : mover;
    return [`After the trades, ${actor} ${actor === 'you' ? 'have' : 'has'} a passed pawn`,
      `The exchanges leave ${actor} with a passed pawn`];
  }
  match = text.match(/^This follows the (.+)$/);
  if (match) return [`A known move in the ${match[1]}`, `This is part of the ${match[1]}`];
  match = text.match(/^(The line continues|The opponent can follow up|The better line follows up) by (.+)$/);
  if (match) {
    const actor = match[1] === 'The opponent can follow up' ? opponent : mover;
    const line = match[1] === 'The better line follows up' ? 'the better line' : 'the continuation';
    return [`In ${line}, ${actor} follows up by ${match[2]}`,
      `${subjectCase(line)} continues with ${match[2]}`];
  }
  match = text.match(/^The continuation can (.+)$/);
  if (match) return [`In the continuation, ${mover} can ${match[1]}`, `${subjectCase(mover)} can ${match[1]} later in the line`];
  match = text.match(/^Later in the (better )?line, (the opponent|you) can (.+)$/);
  if (match) {
    const actor = match[2] === 'the opponent' ? opponent : personal ? 'you' : mover;
    const line = match[1] ? 'the better line' : 'the continuation';
    return [`In ${line}, ${actor} can ${match[3]}`, `Later in ${line}, ${actor} can ${match[3]}`];
  }
  match = text.match(/^Moving the (\w+) lets the opponent (.+)$/);
  if (match) return [`After the ${match[1]} moves, ${opponent} can ${match[2]}`,
    `The ${match[1]} move gives ${opponent} a chance to ${match[2]}`];
  match = text.match(/^The opponent’s (\w+) (gets a direct line to the king|gains a line into the king’s shelter)$/);
  if (match) return [`${subjectCase(opponent)}’s ${match[1]} ${match[2]}`, `After the move, ${opponent}’s ${match[1]} ${match[2]}`];
  match = text.match(/^Stopping the pawn’s promotion costs the (\w+) in this line$/);
  if (match) return [`In this line, stopping promotion costs the ${match[1]}`,
    `The ${match[1]} is lost if the pawn’s promotion is stopped in this line`];
  match = text.match(/^This (.+)$/);
  if (match) {
    const [, clause] = match;
    const actor = MOVE_ACTOR.test(clause) ? subjectCase(subject) : move;
    return actor === move ? [`${move} ${clause}`, `This move ${clause}`]
      : [`${actor} ${clause}`, `${move} ${clause}`];
  }
  return [text];
}

export function styleCoachCopy(reference, args, variant) {
  const viewer = copyPerspective(args);
  const { mover, opponent, personal } = viewer;
  return reference.split(/(?<=\.)\s+(?=[A-Z])/).map((sentence, index) => {
    const ending = sentence.endsWith('.') ? '.' : '';
    const clause = ending ? sentence.slice(0, -1) : sentence;
    const sentenceVariant = Number.isInteger(variant) && index > 0 ? Math.floor(variant / LEAD_VARIANTS) : variant;
    let text = chooseCopy(sentenceOptions(clause, viewer), args, sentenceVariant, index);
    if (viewer.side) text = text.replace(/\b[Tt]he opponent’s\b/g, `${opponent}’s`)
      .replace(/\bthe opponent\b/g, opponent).replace(/^The opponent\b/, opponent);
    if (!personal) text = text.replace(/\byour\b/gi, `${mover}’s`).replace(/\byou\b/gi, (word) => word === 'You' ? subjectCase(mover) : mover);
    return text + ending;
  }).join(' ');
}

const FALLBACKS = {
  'This follows opening theory.': [
    'A move from opening theory.', 'A known opening move.', 'Opening theory covers this move.',
    'A move that follows opening theory.', 'This is a known move in the opening.',
    'This move is covered by opening theory.',
  ],
  'This lets a comfortable advantage slip.': [
    'The move gives up a clear advantage.', 'This move costs a clear advantage.',
    'The position no longer offers a clear advantage.', 'The clear advantage is gone after this move.',
    'After this move, the advantage is no longer clear.', 'The position was clearly better before this move.',
  ],
  'This tips the position in the opponent’s favor.': [
    'The other side now has the better position.', 'The balance shifts to the other side.',
    'The other side takes the advantage.', 'The move gives the other side the advantage.', 'The position now favors the other side.',
    'After the move, the other side has the advantage.',
  ],
  'This makes an already difficult position harder to hold.': [
    'A difficult position gets harder to hold.', 'This position was already hard to defend. The move makes it harder.',
    'The move makes a difficult defense even harder.', 'Defending this position is harder after the move.',
    'An already difficult defense becomes more difficult.', 'The position was difficult before, and it is harder to hold now.',
  ],
  'The advantage is still there, but it’s harder to convert now.': [
    'The advantage remains, and it is harder to use.', 'The position is still better, and winning from here is harder.',
    'There is still an advantage. Turning it into a win will be harder.', 'The move keeps the advantage and makes it harder to win.',
    'It is harder to win from here, even with the advantage.', 'The position still favors the same side, and the win is harder to achieve.',
  ],
  'The position is still close, but this gives up some ground.': [
    'The move makes the position slightly worse. It is still close.', 'The position stays close after a small setback.',
    'The position is still close and a little worse than before.', 'The position is a little worse, and the game is still close.',
    'The move makes a close position a little worse.', 'The game remains close after a small setback.',
  ],
  'This makes the ending harder to play.': [
    'The ending gets harder to play.', 'Playing this ending gets tougher.', 'The move makes the ending more difficult.',
    'The endgame becomes harder to handle.', 'This endgame is harder to play now.', 'The endgame is more difficult after this move.',
  ],
  'This makes the position harder to play.': [
    'The position gets harder to play.', 'Playing this position gets tougher.', 'The move makes the position more difficult.',
    'The position becomes harder to handle.', 'This position is harder to play now.', 'The position is more difficult after this move.',
  ],
  'You have the advantage here.': [
    'The position favors {side}.', '{Side} has the advantage here.', '{Side} has the better position.',
    'There is an advantage for {side}.', 'This is a better position for {side}.', 'The advantage belongs to {side}.',
  ],
  'The position is difficult to hold.': [
    'A tough position to hold.', 'Holding this position is difficult.', 'The defense is difficult here.',
    'A difficult defensive position.', 'This position is hard to defend.', 'Defending this position will be difficult.',
  ],
  'The ending is balanced.': [
    'A balanced ending.', 'The endgame is even.', 'The ending is level.', 'An even endgame position.',
    'Neither side has a clear advantage in this ending.', 'The endgame is balanced between the two sides.',
  ],
  'This is a sound opening move.': [
    'A sound choice in the opening.', 'A solid opening move.', 'A reasonable way to play the opening.',
    'A sensible opening choice.', 'Solid play in the opening.', 'This is a reasonable opening move.',
  ],
  'This is a solid move.': [
    'A solid choice here.', 'A sound move.', 'A reasonable choice in this position.',
    'A sensible move here.', 'Solid play.', 'This is a sound choice.',
  ],
};

export function styleFallback(reference, args, variant) {
  const lines = FALLBACKS[reference];
  if (!lines) return reference;
  const { mover } = copyPerspective(args);
  const gameOffset = args.gameId ? [...args.gameId].reduce((sum, char) => sum + char.charCodeAt(0), 0) : 0;
  const selection = variant ?? (Number.isInteger(args.ply) ? (gameOffset + args.ply) % lines.length : undefined);
  return chooseCopy(lines, args, selection).replace('{side}', mover).replace('{Side}', subjectCase(mover));
}
