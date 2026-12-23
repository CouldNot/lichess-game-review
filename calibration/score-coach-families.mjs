// Usage: node calibration/score-coach-families.mjs calibration/coach-baseline.json
// Compares the first recognized rule and its piece types on Chess.com Key Moments.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const piece = '(?:pawn|knight|bishop|rook|queen|king)';
const target = `(?:(?:a|an|the|that) )?(?:[a-h][1-8] )?(${piece})\\b`;
const mate = '(?:check)?mate\\b';
const family = (name, ...patterns) => [name, new RegExp(patterns.join('|'), 'i')];
const rules = [
  family('back-rank mate', `back.rank ${mate}`),
  family('allows mate threat', `(?:allows|permits).*(?:threaten(?:s|ing)? (?:the king with )?${mate}|${mate} threat)`),
  family('missed mate threat', `misses? (?:a )?${mate} threat`, `misses? (?:an opportunity|a chance) to threaten ${mate}`, `better (?:move |option )?was to threaten ${mate}`),
  family('missed mate', `misses? (?:an opportunity to (?:(?:force|deliver) (?:eventual )?)?|a chance to (?:force|deliver) |forced )?${mate}`),
  family('allows mate', `(?:allows|permits) (?:the opponent to (?:force (?:an? )?(?:eventual )?)?|an? )?${mate}`),
  family('prevents mate threat', `(?:stops|prevents?|avoids?) (?:the |a )?${mate} threat`),
  family('prevents mate', `(?:stops|prevents?|avoids?|defends against)(?: the opponent from being able to)? (?:forced )?${mate}`),
  family('mate delivered', '^checkmate[.!]?$', `(?:delivers|gives) ${mate}`),
  family('maintains mate threat', `(?:continues|maintains) the ${mate} threat`),
  family('creates mate threat', `threaten(?:s|ing)? (?:to |with )?${mate}`, `creates? (?:a )?${mate} threat`),
  family('forces mate', `(?:forces|force) (?:an? )?(?:eventual )?${mate}`, `forcing (?:eventual )?${mate}`, 'will lead to checkmate'),
  family('missed trade wins material', `miss(?:es|ed) (?:an opportunity|a chance) to capture ${target} and win material after (?:the )?(?:follow.up )?trades`),
  family('allows trade wins material', `(?:allows|permits) the opponent to capture ${target} and win material after (?:the )?(?:follow.up )?trades`),
  family('trade wins material', `(?:capturing|taking) ${target} (?:will )?wins? material`, `(?:captures?|takes?) ${target} and wins? material after (?:the )?(?:follow.up )?trades`, `wins? material after (?:the )?(?:follow.up )?trades by capturing ${target}`),
  family('missed free capture', `miss(?:es|ed) (?:an opportunity to capture |a chance to capture |a better way to capture |a )?(?:a )?free (${piece})`, `(?:best option|better move) was to capture a free (${piece})`),
  family('free capture', `(?:(?:captures?|takes?|wins?) (?:a |the )?free |that was a free )(${piece})`, `that (${piece}) was free for the taking`),
  family('allows discovered win', `(?:allow(?:s|ed)?|permit(?:s|ted)?) the opponent to win ${target} through (?:an? )?(?:eventual )?discovered attack`),
  family('missed discovered win', `miss(?:es|ed) (?:an opportunity|a chance) to win ${target} through (?:an? )?(?:eventual )?discovered attack`),
  family('lose piece', `(?:this (?:loses?|gives? (?:away|up)|leads to losing)|allows the opponent to win|allows .+? to lose) (?:a |an |the )?(${piece}|material|exchange)\\b`),
  family('win piece', `(?:this wins|this leads to winning|this will win) (?:a |an |the )?(${piece}|material|exchange)\\b`),
  family('missed win', `miss(?:es|ed) (?:an opportunity|a chance) to win (?:a |an |the )?(${piece}|material|exchange)\\b`),
  family('abandoned defense', `moving (?:a |an |the )?${piece} leaves ${target} (?:undefended|hanging)`, `removes (?:a |the )?key defender.*leaves ${target} (?:undefended|hanging)`, `removes protection from ${target}`),
  family('leaves hanging', `(?:hangs? ${target}|leaves? ${target} (?:open to being captured|without defenders))`, `leaves? ${target} (?:hanging|undefended|unprotected)`, `(?:gives away|loses) a free (${piece})`),
  family('defends against check', '(?:blocks?|blocking) the check'),
  family('escapes check', '(?:evades?|evading) the check', `steps? away from the checking ${piece}`),
  family('takes checker', '(?:captures?|capturing|takes?) the checking piece'),
  family('move to safety', `(?:moves?|moving|retreats?|retreating) ${target} (?:out of danger|to (?:a )?(?:safer square|safety))`, `(?:removes|steps?) ${target} (?:from an immediate threat|out of danger)`, `puts? ${target} on a safer square`, `(?:a (?:better|safer) way to move|move|moving) ${target} (?:out of danger|to safety)`, `^this saves ${target}`),
  family('ignores threatened piece', `(${piece}) was attacked, but this move does nothing to protect it`),
  family('defends piece', `(?:defends?|defending|protects?|protecting|guards?) (?:(?:a|an|the) )?(?:attacked |vulnerable |central |center |[a-h][1-8] )?(${piece})\\b`, `blocks? an attack on (?:(?:a|an|the) )?(?:vulnerable )?(${piece})\\b`, `${target} is now adequately defended`),
  family('attacks piece', `(?:attacks?|attacking|threatens? to capture) ${target}`),
  family('pawn kick', `(?:kicks?|kicking|drives?|driving) ${target}`, `${target} is kicked by a pawn`),
  family('fork', `fork(?:s)? (?:on )?(?:a |the )?(${piece}) and (?:a |the )?(${piece})`, 'fork'),
  family('pin', `pin(?:s)? (?:on )?(?:a |the )?(${piece}) (?:and|to) (?:a |the )?(${piece})`, 'pin(?:s|ned|ning)?'),
  family('skewer', `skewer(?:s)? (?:on )?(?:a |the )?(${piece}) and (?:a |the )?(${piece})`, 'skewer'),
  family('discovered check', 'discovered check'),
  family('discovered attack', `discovered attack on ${target}`, 'discovered attack'),
  family('passed pawn push', '(?:pushes?|pushing|advance[ds]?|advancing) (?:a |the )?passed pawn'),
  family('passed pawn created', '(?:creates?|creating) (?:a |the )?passed pawn', 'pawn is now passed'),
  family('pawn promotion', '(?:promotes?|promoting|promotion) (?:the |a )?pawn', 'pawn (?:promotion|promotes?)'),
  family('recapture', `recaptur(?:es?|ing) ${target}`, '(?:clear|clean|straightforward|obvious) recapture', '^recaptures?[.!]?$', 'recapturing'),
  family('avoids trade', `avoid(?:s|ing)? trading ${target}`),
  family('queen trade', '(?:trades?|trading|exchange[ds]?|exchanging|trade of) (?:the )?queens'),
  family('equal trade', '(?:equal (?:trade|exchange)|exchange pieces of equal value|trade of pieces of equal value)'),
  family('develops piece', `(?:develops?|developing) ${target}`),
  family('rook on open file', '(?:brings?|bringing|puts?|putting|activates?|activating) the rook (?:to|on) an open file', 'the rook is now on an open file'),
  family('rook on semi-open file', '(?:brings?|bringing|puts?|putting|activates?|activating) the rook (?:to|on) a semi.open file', 'the rook is now on a semi.open file'),
  family('escape square', '(?:escape square|creates? luft)'),
  family('prepares to castle', 'prepar(?:es|ing) to castle|prepares to tuck the king'),
  family('castle', '\\bcastl(?:es?|ing)\\b'),
  family('counterthreat', '(?:counterthreat|counterattack|threat of its own)'),
  family('in-between', '(?:in.between move|zwischenzug)'),
  family('sacrifice piece', `(?:sacrifices?|sacrificing) ${target}`, `(?:brilliant )?(${piece}) sacrifice`, `${target} was sacrificed`),
  family('sacrifice', '\\bsacrific(?:e[ds]?|ing)\\b'),
  family('check', '^(?:this (?:gives|delivers) check|giving check was better|this allows a strong check)'),
  family('trapped piece', `(?:traps?|trapped) ${target}`, `(${piece}) (?:is|to be) trapped`),
  family('ignored threat', `ignor(?:es?|ing) the threat (?:on|to) ${target}`),
  family('adds attacker', `(?:adds?|adding) (?:an |another )?attacker (?:on|against) ${target}`, `adds pressure (?:to|on) ${target}`),
  family('better capture', `better (?:move |option )?was to capture (?!a free )${target}`),
  family('pawn break', '(?:pawn break|break in the center|center break)'),
  family('center contest', 'strikes? at the center|fights? for the center|central advance'),
  family('activity', `(?:moves?|moving) ${target} to a more active (?:square|position)`, `activating ${target}`),
  family('doubled rooks', '(?:double|doubling) (?:the )?rooks'),
  family('forces doubled pawns', '(?:forces?|forcing) the opponent to double (?:their )?pawns'),
  family('undoubles pawns', 'undoubl(?:es|ing) (?:the )?pawns'),
  family('pawn chain', '(?:creates?|creating) (?:a |the )?pawn chain'),
  family('isolated pawn', '(?:forces?|forcing|creates?|creating) (?:an? )?isolated pawn'),
  family('passed pawn block', '(?:blockades?|blockading|blocks?|blocking) (?:the |a )?passed pawn'),
  family('unsafe piece', `(?:places?|moving) ${target} (?:on|to) an unsafe square`),
  family('mobility', `allows? ${target} to control more squares`),
  family('opening theory', 'book move|opening theory|established theory'),
  family('forced legal move', '(?:only legal move|no other option on the board)'),
  family('only good move', '(?:only (?:good )?move that (?:works|holds)|it was the only move|there was only one good move|^only move!)'),
  family('loses advantage', '(?:lost|loses|lets .* slip) (?:their |the |a )?(?:winning )?advantage'),
  family('allows winning advantage', '(?:worse off.*(?:losing position)|gives the opponent a winning edge)'),
  family('overloaded defender', '(?:exploits?|exploit) (?:an? )?overloaded defender'),
];

const directionalRules = new Set(['fork', 'pin', 'skewer', 'discovered attack', 'discovered check', 'trapped piece']);
function signature(line) {
  let onlyGoodMove = null;
  for (const sentence of line.split(/(?<=[.!?])\s+/)) {
    for (const [name, pattern] of rules) {
      const match = pattern.exec(sentence);
      if (!match) continue;
      const slots = match.slice(1).filter(Boolean).map((slot) => slot.toLowerCase());
      if (name === 'only good move') {
        onlyGoodMove = name;
        break;
      }
      if (directionalRules.has(name)) {
        const direction = /\b(?:miss(?:es|ed)?|better)\b/i.test(sentence) ? 'missed'
          : /\b(?:allow(?:s|ed)?|permit(?:s|ted)?) (?:the opponent|a|an|the)/i.test(sentence) ? 'allows'
          : 'played';
        return [direction, name, ...(name === 'fork' ? slots.sort() : slots)].join('|');
      }
      return [name, ...slots].join('|');
    }
  }
  return onlyGoodMove;
}

function matchesReference(actual, reference) {
  if (!actual || !reference) return false;
  // Some references name a tactic without identifying the pieces it targets.
  // If the reference does name targets, require the same targets in the output.
  if (/^(?:played|missed|allows)\|(?:fork|pin|skewer|discovered attack|trapped piece)$/.test(reference)) {
    return actual === reference || actual.startsWith(`${reference}|`);
  }
  return actual === reference;
}

function selfTest() {
  const same = (a, b) => {
    assert.ok(signature(a));
    assert.equal(signature(a), signature(b));
  };
  same('A clear recapture.', 'Recaptures.');
  same('This moves the rook to safety.', 'This move puts the rook on a safer square.');
  same('Only one good move here, and Black spotted it! This blocks an attack on a pawn.', 'This defends the attacked pawn.');
  same('Capturing that knight wins material.', 'Taking the knight will win material after the follow-up trades.');
  same('This allows a fork on the rook and queen.', 'This allows a fork on a queen and a rook.');
  assert.notEqual(signature('This defends the attacked pawn.'), signature('This defends the attacked rook.'));
  assert.notEqual(signature('This misses a fork on the rook and queen.'), signature('This allows a fork on the rook and queen.'));
  assert.notEqual(signature('This creates a checkmate threat.'), signature('This forces eventual checkmate.'));
  assert.equal(signature('This allows the opponent to win material.'), 'lose piece|material');
  assert.equal(signature('This permits the opponent to force eventual checkmate.'), 'allows mate');
  assert.equal(signature('This misses an opportunity to threaten checkmate.'), 'missed mate threat');
  assert.equal(signature('This allows the opponent to win a queen through a discovered attack.'), 'allows discovered win|queen');
  assert.equal(signature('This misses an opportunity to capture a pawn and win material after the follow-up trades.'), 'missed trade wins material|pawn');
  assert.equal(signature('This misses a better way to capture a free rook.'), 'missed free capture|rook');
  assert.notEqual(signature('Moving the rook to a better square was better.'), signature('This moves the rook to safety.'));
  assert.notEqual(signature('The game is over.'), signature('Checkmate.'));
  assert.ok(matchesReference(signature('This forks the knight and queen.'), signature('Nice fork!')));
  assert.ok(!matchesReference(signature('This forks the knight and queen.'), signature('This forks the queen and rook.')));
  assert.ok(!matchesReference(signature('Nice fork!'), signature('This forks the queen and rook.')));
  console.log('Canonical scoring checks passed');
}

const [snapshotPath, ...options] = process.argv.slice(2);
if (snapshotPath === '--self-test') {
  selfTest();
  process.exit(0);
}
if (!snapshotPath) throw new Error('Pass a JSON snapshot from bench:coach --save-baseline');
const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
const readGames = (path) => fs.existsSync(path)
  ? fs.readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  : [];
const games = readGames('calibration/chesscom-coach-lines.jsonl');
const extra = readGames('calibration/chesscom-coach-extra.jsonl');
if (games.length !== 30) throw new Error('Expected the frozen 30-game corpus');
const splits = [['dev', games.slice(0, 20)], ['extra', extra], ['held-out', games.slice(20, 30)]];
for (const [split, records] of splits) {
  if (split === 'held-out' && options.includes('--dev-only')) continue;
  const counts = { exact: 0, family: 0, recognized: 0, compared: 0, pending: 0 };
  const misses = new Map();
  for (const game of records) {
    const gameId = game.url.split('/').at(-1);
    for (const move of game.keyMoments ?? game.moves.filter((move) => move.isKeyMoment)) {
      if (!move.coachText) continue;
      const ours = snapshot[`${gameId}#${move.ply}`]?.explanation;
      if (ours === undefined) {
        counts.pending++;
        continue;
      }
      const reference = signature(move.coachText);
      const exact = ours === move.coachText;
      const actual = signature(ours);
      const match = exact || matchesReference(actual, reference);
      if (split === 'dev' && options.includes('--dev-unrecognized') && reference === null) console.log(move.coachText);
      if (split !== 'held-out' && options.includes('--misses') && reference && !match) {
        const bucket = misses.get(reference) ?? [];
        bucket.push({ key: `${gameId}#${move.ply}`, ours, reference: move.coachText });
        misses.set(reference, bucket);
      }
      counts.compared++;
      counts.recognized += reference !== null;
      counts.exact += exact;
      counts.family += match;
    }
  }
  if (!counts.compared && !counts.pending) continue;
  const { exact, family, recognized, compared, pending } = counts;
  const pct = (n) => compared ? `${(100 * n / compared).toFixed(1)}%` : 'N/A';
  console.log(`${split}: ${family}/${compared} family matches (${pct(family)}), ${exact}/${compared} literal matches (${pct(exact)}), ${recognized}/${compared} reference rules recognized, ${pending} pending`);
  for (const [rule, rows] of [...misses].sort((a, b) => b[1].length - a[1].length).slice(0, 12)) {
    console.log(JSON.stringify({ split, rule, count: rows.length, sample: rows.slice(0, 3) }));
  }
}
