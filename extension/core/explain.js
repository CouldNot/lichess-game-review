// Deterministic 4-tier tactical & positional coach explainer (notation-free, pure JS, no LLM).
import { Chess } from '../vendor/chess.js';
import { COACH_ENGINE, PUZZLER_MODE } from './config.js';
import { explainMoveV2 } from './coach/index.js';
export { explainMoveDebug } from './coach/index.js';
import { exchangeGain } from './exchange.js';
import { explainPuzzlerAllows, explainPuzzlerMisses } from './explain/puzzler.js';
import { createsLadderThreat, ladderMateInLine } from './ladder.js';
import { positionKey } from './position.js';
import { queenLossAfterEvasion } from './evasion.js';
import {
  DIAG, EQUAL_CP, ERRORS, IGNORED_RELATIVE_PIN, LADDER_THREAT, NAMES, ONLY_GOOD_MOVE_MISSED, STRONG_REPLY_FALLBACK, VAL, WEAKENED_KING_SHIELD, WINNING_CP, detectPieceAttack, detectSavesPiece, isHangingAfter, moveOnBoard, netCaptureValue, perpetualCheck, scoreToCp, toMoveObj,
} from './explain/board.js';
import {
  captureGain, checkingTradeUncoversPawn, crossSquarePawnTrade, defenderDisplacementThreat, detectAbandonedDefender, detectDiscoveredAttack, detectFork, detectFreeCapture, detectIgnoredHangingPiece, detectLostPieceInPv, detectMateThreat, detectPinOrSkewer, detectPreventedTactic, detectProphylaxis, detectTrappedPiece, detectWonMaterialInPv, detectedDiscovery, equalCaptureSequence, explainDelayedSkewer, explainForkWin, explainsPromotion, forkFollowedByCapture, formatForkTargets, freeCaptureAfterMovingDefender, guardsAgainstImmediateMate, isBackRankMate, isEqualOrBetterRecapture, isKnightOutpost, pawnCaptureForkThreat, pawnForkForcesExchange, pawnForkWins, pinnedPawnWin, pvNetMaterialChange, threatensFreePawn, tradeDelaysRetreat, tradesTwoActivePiecesForRook, winningAbsolutePin, winningAbsolutePinInLine, winningCaptureSequence, winningCheckContinuation, winningCheckingFork, winningDelayedSkewer, winningForkSequence, winningSkewerAfterSetup, winsMaterialThroughPinnedPawn, winsThroughDelayedDiscovery,
} from './explain/tactics.js';
import {
  addsPressureToPinnedTarget, allowedTempo, allowsOccupationOfPromotionSquare, blocksAttackOn, castlesIntoAttack, classifyCheckResponse, connectsRooks, coordinatesSliders, createsPassedPawn, defendThreatenedPawn, detectAddedPressure, detectCounterthreat, detectDefendsPiece, detectIgnoredThreat, detectQueenTradeOffer, detectSavesOrDefendsPawn, doubledPawnsOnRecapture, entersKingZone, explainOverload, explainPassedPawnBlockade, explainPinnedPressure, explainTempo, forcesPassiveBishop, gainsControlOfPromotionSquare, hasFriendlyRookOnFile, ignoredPinnedCapture, ignoresRelativePin, invadesEnemyHalf, isCompletelyOpenFile, isKingLuft, isOpenOrSemiOpenFile, isPassedPawn, lostCastlingRights, moveDoublesPawns, nonPawnCount, opposingRookChallengesOpenFile, overloadAtCapture, overloadInLine, passedPawnBlockade, passivelyRetreatsWithRook, pieceMobilityGain, preparesCastling, preparesCentralPawnPush, preparesFianchetto, queenEscapeLosesCounterplay, replyWinningPinnedPressure, sacrificeReleasesPinnedPiece, stackingExplanation, supportsCentralPawn, tempoAction, tempoAttack, threatenedPawnSquares, weakensKingShield,
} from './explain/positional.js';

export {
  detectFork, detectPinOrSkewer, exposesPieceToWinningSkewer, detectDiscoveredAttack, detectFreeCapture, exposesQueenToFreeCapture, detectTrappedPiece, exposesQueenToDiscoveredAttack,
} from './explain/tactics.js';
export {
  coordinatesBeforeEqualTrade, pressuresPinnedPiece, blocksAttackOn,
} from './explain/positional.js';

/** Describe concrete Tier 2 & Tier 3 features of a better move (`bestUci` on `fenBefore`). */
function explainBetterMoveAction({
  fenBefore, fenAfter, uci, bestUci, replyUci, bestScore, ply, me, prevUci, prevCaptured, missedOnlyWin, bestPv, replyPv,
  kingShield, promotionBlocked,
}) {
  if (!fenBefore || !bestUci) return '';
  try {
    const c = new Chess(fenBefore);
    const wasInCheck = c.inCheck();
    const m = c.move(toMoveObj(bestUci));
    if (!m) return '';
    const cPlayed = uci ? new Chess(fenBefore) : null;
    const played = cPlayed ? cPlayed.move(toMoveObj(uci)) : null;
    const playedInCheck = Boolean(cPlayed && cPlayed.inCheck());
    const bestCp = scoreToCp(bestScore);
    const oppColor = m.color === 'w' ? 'b' : 'w';
    const board = c.board();
    const safe = !isHangingAfter(c, m.to);

    // Check response when king was in check before the move
    if (wasInCheck) {
      const bestResp = classifyCheckResponse(fenBefore, bestUci);
      const playedResp = classifyCheckResponse(fenBefore, uci);
      if (bestResp === 'capture' && playedResp !== 'capture') return 'Capturing the checking piece was better.';
      if (bestResp === 'block' && playedResp !== 'block') return 'Blocking the check was better.';
      if (bestResp === 'evade' && playedResp !== 'evade') return 'Evading the check with the king was better.';
      if (bestResp === 'evade') return 'Evading the check to a better square was better.';
      if (bestResp === 'block') return 'Blocking the check a different way was better.';
      return 'A better way to get out of check was available.';
    }

    // The same piece can be active on either square while only one square is safe.
    if (played?.from === m.from && !played.captured && safe && replyUci?.slice(2, 4) === played.to
      && detectFreeCapture(fenAfter || cPlayed.fen(), replyUci, { allowTrade: false }) === NAMES[m.piece]) {
      return `Moving the ${NAMES[m.piece]} to a safer square was better.`;
    }
    // Tier 2: Concrete piece actions
    if (m.promotion) return 'Promoting the pawn was better.';
    if (m.flags.includes('k') || m.flags.includes('q')) {
      if (played && (played.flags.includes('k') || played.flags.includes('q'))) {
        return m.flags.includes('k') ? 'Castling kingside was better.' : 'Castling queenside was better.';
      }
      return 'Castling was better.';
    }
    // Recapturing on the square where opponent just captured (when played move didn't recapture)
    if (prevCaptured && prevUci && m.captured && m.to === prevUci.slice(2, 4) && played?.to !== m.to) {
      return `Recapturing the ${NAMES[m.captured]} was better.`;
    }
    if (m.piece === 'b' && played?.from === m.from && !m.captured && !played.captured
      && '18'.includes(m.to[1]) && exchangeGain(c, m.to) === 0) {
      const allowBackRank = { allowBackRank: true };
      const safeSquares = { ...allowBackRank, safeOnly: true };
      if (pieceMobilityGain(fenBefore, bestUci, allowBackRank) >= 3
        && pieceMobilityGain(fenBefore, bestUci, safeSquares) > Math.max(0, pieceMobilityGain(fenBefore, uci, safeSquares))) {
        return 'The better move was to move a bishop to a more active position.';
      }
    }
    const saved = detectSavesPiece(fenBefore, bestUci, { includePawns: true, allowLosingCaptures: true });
    if (saved) {
      if (saved === 'pawn') return 'The best option was to move a pawn out of danger.';
      if (played && played.from === m.from) {
        if (isHangingAfter(cPlayed, played.to)) return `Moving the ${saved} to a safer square was better.`;
        const retreat = `The best option was to move a ${saved} to safety.`;
        if (passivelyRetreatsWithRook(played, m, replyUci)) {
          return 'This places the rook in a passive position. This misses a better way to move a rook out of danger.';
        }
        if (bestPv?.[1] && bestPv[1] !== replyUci && opposingRookChallengesOpenFile(played, m, replyUci)) {
          return retreat + ' This allows the opponent to challenge the opposing rook for the open file.';
        }
        return retreat;
      }
      return `Moving the ${saved} to safety was better.`;
    }
    const doublesRooks = m.piece === 'r' && m.from[0] !== m.to[0]
      && hasFriendlyRookOnFile(board, m.to.charCodeAt(0) - 97, m.color, 8 - Number(m.to[1]));
    if (doublesRooks && safe) return 'Doubling rooks was better.';
    const defended = detectDefendsPiece(fenBefore, bestUci);
    if (defended) return `Defending the ${defended} was better.`;
    const block = blocksAttackOn(fenBefore, bestUci);
    if (block && blocksAttackOn(fenBefore, uci)?.target !== block.target) {
      return `The better move was to block an attack on a vulnerable ${block.piece}.`;
    }
    if (m.piece === 'p' && !m.captured && isPassedPawn(board, m.to.charCodeAt(0) - 97, 8 - Number(m.to[1]), m.color)) {
      if (!played || played.from !== m.from) return 'Pushing the passed pawn was better.';
    }
    if (m.captured === 'q' && m.piece === 'q' && !(played?.piece === 'q' && played?.captured === 'q')) {
      return 'Trading queens was better.';
    }
    const doubled = m.captured && m.captured !== 'p' && doubledPawnsOnRecapture(c, m.to);
    if (doubled === 'isolated') return 'The better move was to force isolated doubled pawns.';
    if (doubled === 'castle') return 'The better move was to force doubling of castle pawns.';
    if (doubled) return "Damaging the opponent's pawn structure was better.";
    if (m.captured && m.captured !== 'p' && VAL[m.captured] >= VAL[m.piece] && bestCp != null && bestCp >= 200) {
      return missedOnlyWin && VAL[m.captured] === VAL[m.piece] ? ONLY_GOOD_MOVE_MISSED : 'Simplifying the position was better.';
    }
    const pressure = detectAddedPressure(fenBefore, bestUci);
    if (pressure?.pinned && !addsPressureToPinnedTarget(fenBefore, uci, pressure.targetSq)) {
      const target = pressure.piece === 'pawn' ? 'pawn' : 'piece';
      return `The better move was to add pressure to a pinned ${target}.`;
    }
    const tempo = bestUci !== uci && bestCp >= -WINNING_CP && bestPv?.[0] === bestUci
      && tempoAttack(fenBefore, bestUci, bestPv[1]);
    if (tempo) {
      const playedTempo = tempoAttack(fenBefore, uci, replyUci);
      if (playedTempo?.square === tempo.square && playedTempo.develops === tempo.develops) {
        return `This misses a better way to ${tempoAction(tempo)}.`;
      }
      return `The better move was to ${tempoAction(tempo)}.`;
    }
    const target = detectPieceAttack(fenBefore, bestUci);
    if (target && detectPieceAttack(fenBefore, uci) !== target) {
      if (m.piece === 'p' && kingShield) return `The best option was to attack the ${target} with a pawn.`;
      return m.piece === 'p' ? `Kicking the ${target} with a pawn was better.` : `Attacking the ${target} was better.`;
    }
    const blockade = passedPawnBlockade(m, c);
    if (blockade && !(played?.captured === 'p' && played.to === blockade.pawn)) {
      return blockade.kind === 'promotion' ? 'The better move was to occupy the promotion square.'
        : 'The better move was to blockade a passed pawn.';
    }
    const pawnChallenge = classifyPawnChallenge(board, m);
    const attacksNewPawnChain = !m.captured && pawnChallenge === 'chain'
      && !(played?.piece === 'p' && classifyPawnChallenge(cPlayed.board(), played) === 'chain');
    if (pressure && (pressure.piece !== 'pawn' || !attacksNewPawnChain)) {
      return kingShield || promotionBlocked ? `The better move was to add an attacker against a ${pressure.piece}.`
        : `Adding an attacker on the ${pressure.piece} was better.`;
    }
    if (c.inCheck() && safe) {
      if (playedInCheck && played?.from === m.from && played.to !== m.to
        && !played.captured && !m.captured) {
        const king = c.findPiece({ type: 'k', color: oppColor })[0];
        if (c.attackers(king, m.color).includes(m.to) && cPlayed.attackers(king, m.color).includes(played.to)) {
          return `This misses a better way to check the king with a ${NAMES[m.piece]}.`;
        }
      }
      if (!playedInCheck) return 'Giving check was better.';
    }
    if (m.captured === 'p' && !played?.captured) {
      return safe ? 'Winning the pawn was better.' : 'Capturing the pawn was better.';
    }
    if (m.captured && m.captured !== 'p' && (safe || VAL[m.captured] >= VAL[m.piece])) {
      if (played?.captured !== m.captured) return `Trading the ${NAMES[m.captured]} was better.`;
    }
    if (safe && bestPv?.[0] === bestUci && preparesCentralPawnPush(m, bestPv[1], bestPv[2])) {
      return 'The better move was to prepare a central pawn push.';
    }
    const pawnDef = detectSavesOrDefendsPawn(fenBefore, fenAfter, bestUci, replyUci, me);
    if (pawnDef) return pawnDef;

    if (missedOnlyWin) {
      if (threatensFreePawn(fenBefore, bestUci, bestPv)
        && !threatensFreePawn(fenBefore, uci, [uci, ...(replyPv ?? [])])) {
        return 'The better move was to threaten to capture a pawn.';
      }
      return ONLY_GOOD_MOVE_MISSED;
    }

    // Tier 3: Phase-aware positional principles
    const endgame = nonPawnCount(fenBefore) <= 6;
    const backRank = m.color === 'w' ? '1' : '8';
    const seventhRank = m.color === 'w' ? '7' : '2';
    const toFile = m.to.charCodeAt(0) - 97;
    if (ply <= 30 && (m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank && played?.from !== m.from) {
      return `Developing the ${NAMES[m.piece]} was better.`;
    }
    if (connectsRooks(fenBefore, c.fen(), me) && !connectsRooks(fenBefore, fenAfter, me)) {
      return 'Connecting the rooks was better.';
    }
    if (preparesCastling(fenBefore, c.fen(), me) && !preparesCastling(fenBefore, fenAfter, me)) {
      return 'Preparing to castle was better.';
    }
    if (attacksNewPawnChain) {
      return 'The better move was to attack a pawn chain.';
    }
    if (safe && createsPawnChain(board, m) && !(played?.piece === 'p' && createsPawnChain(cPlayed.board(), played))) {
      if (opensBackRankBishop(board, m) && !(played && opensBackRankBishop(cPlayed.board(), played))) {
        return 'The better move was to prepare a bishop for development.';
      }
      return 'The best option was to create a pawn chain.';
    }
    if (ply <= 24 && m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1])) {
      return 'Fighting for the center was better.';
    }
    if (pawnChallenge) {
      return 'Pushing a pawn break was better.';
    }
    if (supportsCentralPawn(board, m)) {
      return 'Supporting the center was better.';
    }
    if (preparesFianchetto(board, m)) {
      return 'Preparing to fianchetto the bishop was better.';
    }
    if (isKingLuft(board, m) && !(played && cPlayed && isKingLuft(cPlayed.board(), played))) {
      return 'Giving the king an escape square was better.';
    }
    if (safe && nonPawnCount(fenBefore) > 4 && entersKingZone(board, m)) {
      return `Bringing the ${NAMES[m.piece]} toward the king was better.`;
    }
    if (m.piece === 'r' && m.from[1] !== seventhRank && m.to[1] === seventhRank) {
      return 'Bringing the rook to the 7th rank was better.';
    }
    if (m.piece === 'r' && m.from[0] !== m.to[0] && isOpenOrSemiOpenFile(board, toFile, m.color)) {
      if (played?.from === m.from) return 'Putting the rook on a better file was better.';
      return isCompletelyOpenFile(board, toFile)
        ? 'Activating the rook on an open file was better.'
        : 'Activating the rook on a semi-open file was better.';
    }
    if (m.piece === 'r' && m.from[1] === backRank && 'abgh'.includes(m.from[0]) && 'cde'.includes(m.to[0])) {
      return 'Centralizing the rook was better.';
    }
    if (m.piece === 'r' && m.from[1] !== m.to[1] && '3456'.includes(m.to[1])) {
      return 'Activating the rook was better.';
    }
    if (isKnightOutpost(board, m)) {
      return 'Placing the knight on an outpost was better.';
    }
    if (m.piece === 'k') {
      if (played?.piece === 'k') {
        const centerDist = (sq) => Math.abs((sq.charCodeAt(0) - 97) - 3.5) + Math.abs(Number(sq[1]) - 4.5);
        if (endgame && centerDist(m.to) + 0.5 < centerDist(played.to)) {
          return 'Moving the king closer to the center was better.';
        }
        return 'Moving the king to a better square was better.';
      }
      return endgame ? 'Activating the king was better.' : 'Moving the king to safety was better.';
    }
    if (safe && invadesEnemyHalf(m)) {
      return `Activating the ${NAMES[m.piece]} was better.`;
    }
    if (pieceMobilityGain(fenBefore, bestUci) >= 3 && (played?.from !== m.from || pieceMobilityGain(fenBefore, bestUci) > pieceMobilityGain(fenBefore, uci) + 2)) {
      return `Moving the ${NAMES[m.piece]} to a more active square was better.`;
    }
    if ((m.piece === 'n' || m.piece === 'b' || m.piece === 'q')
      && ('ah'.includes(m.from[0]) || m.from[1] === backRank)
      && 'cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])) {
      return `Activating the ${NAMES[m.piece]} was better.`;
    }
    if (m.piece === 'p' && safe && '45'.includes(m.to[1])) {
      return endgame ? 'Advancing the pawn was better.' : 'Gaining space with the pawn was better.';
    }
    const pawnThreats = threatenedPawnSquares(m);
    if (pawnThreats.length) {
      const playedThreats = threatenedPawnSquares(played);
      if (played?.from === m.from && pawnThreats.some((square) => playedThreats.includes(square))) {
        return 'This misses a better way to threaten to capture a pawn.';
      }
      if (!playedThreats.length) {
        const threat = `The better move was to threaten a capture with a ${NAMES[m.piece]}.`;
        const reply = moveOnBoard(played?.after, replyUci);
        if (reply?.piece === 'b' && !reply.captured && bestPv?.[1] && bestPv[1] !== replyUci
          && pieceMobilityGain(played.after, replyUci, { safeOnly: true }) >= 2) {
          return threat + ' This allows the opponent to move a bishop to a more active position.';
        }
        return threat;
      }
    }
    if (m.piece === 'b' && !m.captured && pieceMobilityGain(fenBefore, bestUci) < 2
      && pieceMobilityGain(fenBefore, bestUci, { safeOnly: true }) >= 2
      && pieceMobilityGain(fenBefore, uci, { safeOnly: true }) < 2) {
      return 'The best option was to move a bishop to a more active position.';
    }
    return defendThreatenedPawn(m, played, replyUci);
  } catch { return ''; }
}

/** Describe concrete Tier 2 features of an opponent's punishing reply (`replyUci` on `fenAfter`). */
function explainReplyAction(fenBefore, fenAfter, uci, replyUci, me, replyPv) {
  if (!fenAfter || !replyUci) return '';
  try {
    const c = new Chess(fenAfter);
    const r = c.move(toMoveObj(replyUci));
    if (!r) return '';
    const played = fenBefore && uci ? new Chess(fenBefore).move(toMoveObj(uci)) : null;
    const isEqualRecapture = Boolean(played?.captured && r.to === played.to && VAL[played.captured] >= VAL[played.piece]);
    const board = c.board();
    const safe = !isHangingAfter(c, r.to);
    if (r.promotion) return 'This allows pawn promotion.';
    if (r.captured && c.inCheck()) {
      return r.captured === 'p' ? 'This exposes the king.' : 'This allows a strong check.';
    }
    if (r.piece === 'p' && !r.captured && isPassedPawn(board, r.to.charCodeAt(0) - 97, 8 - Number(r.to[1]), r.color)) {
      return 'This allows the passed pawn to advance.';
    }
    if (r.captured === 'q' && r.piece === 'q') return 'This allows a queen trade.';
    if (r.captured === 'p' && safe) {
      if (!isEqualRecapture) {
        const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
        if (abandoned) return `Moving the ${abandoned} leaves a pawn undefended.`;
      }
      return 'This gives up a pawn.';
    }
    if (r.captured && r.captured !== 'p' && !isEqualRecapture) {
      return safe ? 'This allows a favorable trade.' : `This allows the opponent to capture a ${NAMES[r.captured]}.`;
    }
    if (!r.captured) {
      const tempo = replyPv?.[0] === replyUci && tempoAttack(fenAfter, replyUci, replyPv[1]);
      if (tempo) return `This allows the opponent to ${tempoAction(tempo)}.`;
      const target = detectPieceAttack(fenAfter, replyUci);
      if (target) return r.piece === 'p' ? `This allows the ${target} to be kicked.` : `This allows an attack on the ${target}.`;
      if (c.inCheck() && detectQueenTradeOffer(fenAfter, replyUci)) return 'This allows a queen trade.';
    }
    if (c.inCheck() && safe) return 'This allows a strong check.';
    if (r.flags.includes('k') || r.flags.includes('q')) return 'This lets the opponent castle safely.';
    if (safe && nonPawnCount(fenAfter) > 4 && entersKingZone(board, r)) return 'This allows an attack near the king.';
    if (safe && invadesEnemyHalf(r)) return `This lets the opponent's ${NAMES[r.piece]} invade.`;
    if (uci && lostCastlingRights(fenBefore, fenAfter, me)) {
      const moved = new Chess(fenBefore).get(uci.slice(0, 2));
      if (moved?.type === 'k') return 'This gives up castling rights.';
    }
    return '';
  } catch { return ''; }
}

function offersDecoy(fen, uci) {
  const check = moveOnBoard(fen, uci);
  if (!check || check.captured || !check.san.endsWith('+')) return false;
  const checked = new Chess(check.after);
  return checked.moves({ verbose: true }).some((accept) => {
    if (accept.to !== check.to || !accept.captured || accept.piece === 'k') return false;
    const after = new Chess(accept.after);
    return after.moves({ verbose: true }).some((capture) => {
      if (!capture.captured || VAL[capture.captured] < VAL[check.piece]) return false;
      const original = moveOnBoard(fen, capture.lan);
      if (original?.captured !== capture.captured) return false;
      const before = new Chess(original.after);
      const oldRecapture = before.moves({ square: accept.from, verbose: true })
        .find((move) => move.to === capture.to && move.captured);
      return oldRecapture && captureGain(before, oldRecapture) > 0
        && exchangeGain(new Chess(capture.after), capture.to) === 0;
    });
  });
}

/** Find the material the opponent can take on the moved piece's square. */
function recommendedPieceOffer(fen, uci, bestUci, bestScore, playedScore) {
  if (!fen || !bestUci || bestUci === uci || !Number.isFinite(bestScore?.cp) || bestScore.cp < -WINNING_CP) return null;
  const move = moveOnBoard(fen, bestUci);
  if (!move || !'nbrq'.includes(move.piece)) return null;
  const after = new Chess(move.after);
  const gain = exchangeGain(after, move.to);
  if (move.captured) {
    const played = scoreToCp(playedScore);
    if (!Number.isFinite(played) || bestScore.cp - played < EQUAL_CP || gain <= VAL[move.captured]) return null;
  } else if (bestScore.cp < -EQUAL_CP || gain !== VAL[move.piece]) {
    return null;
  }
  return {
    capture: Boolean(move.captured),
    text: move.captured
      ? `The better move was to sacrifice a ${NAMES[move.piece]} with a capture.`
      : `The better move was to leave a ${NAMES[move.piece]} en prise.`,
  };
}

/** Tier 1 missed-opportunity check on `bestUci` (aligned with the green arrow). */
function explainMissedTactic({ fenBefore, fenAfter, uci, bestUci, bestScore, bestPv, playedScore, replyUci, replyPv, me }) {
  if (bestScore?.mate > 0) {
    if (!(playedScore?.mate > 0)) {
      const free = uci?.slice(2, 4) !== replyUci?.slice(2, 4)
        && detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
      return free ? `This leaves a ${free} undefended. This misses an opportunity to deliver checkmate.`
        : 'This misses forced checkmate.';
    }
    return bestScore.mate < playedScore.mate ? 'A faster checkmate was available.' : '';
  }
  if (!bestUci) return '';
  if (PUZZLER_MODE === 'primary' && bestUci !== uci && bestPv?.[0] === bestUci) {
    const pz = explainPuzzlerMisses(fenBefore, bestPv);
    if (pz) return pz.text;
  }
  const trade = bestUci !== uci ? winningCaptureSequence(fenBefore, bestUci, bestPv) : null;
  if (trade && (trade !== 'pawn' || crossSquarePawnTrade(fenBefore, bestPv) !== 'win'
    || replyPv?.[0] !== replyUci || crossSquarePawnTrade(fenBefore, [uci, ...(replyPv ?? [])]) !== 'win')) {
    return `This misses an opportunity to capture a ${trade} and win material after the follow-up trades.`;
  }
  const check = bestUci !== uci ? winningCheckContinuation(fenBefore, bestUci, bestPv) : null;
  if (check) {
    const playedLine = replyUci && replyPv?.[0] === replyUci ? [uci, ...replyPv] : null;
    if ((winningCheckContinuation(fenBefore, uci, playedLine)?.gain ?? 0) < check.gain) {
      const gain = check.kind === 'fork' && check.piece ? `a ${check.piece}` : 'material';
      return `This misses an opportunity to win ${gain} through a ${check.kind}.`;
    }
  }
  if (bestUci !== uci && bestPv?.[0] === bestUci) {
    if (overloadInLine(fenBefore, bestPv) && !overloadInLine(fenBefore, [uci, ...(replyPv ?? [])])) {
      return 'This misses an opportunity to exploit an overloaded defender.';
    }
    const skewer = winningDelayedSkewer(fenBefore, bestPv);
    if (skewer && skewer.gain > (winningDelayedSkewer(fenBefore, [uci, ...(replyPv ?? [])])?.gain ?? 0)) {
      return explainDelayedSkewer(skewer, 'This misses an opportunity to win');
    }
    const playedLine = [uci, ...(replyPv ?? [])];
    const fork = winningForkSequence(fenBefore, bestPv) || winningCheckingFork(fenBefore, bestPv);
    const playedFork = fork && (winningForkSequence(fenBefore, playedLine) || winningCheckingFork(fenBefore, playedLine));
    if (fork && fork.gain > (playedFork?.gain ?? 0)) {
      return explainForkWin(fork, 'This misses an opportunity to win');
    }
  }
  if (bestUci !== uci && offersDecoy(fenBefore, bestUci) && !offersDecoy(fenBefore, uci)) {
    return 'This misses an opportunity to decoy a piece away from its post.';
  }
  if (queenEscapeLosesCounterplay(fenBefore, uci, bestUci)) {
    return 'This move escapes the attack, but the piece lands on a passive square. This misses a better way to move a queen out of danger.';
  }
  const fork = detectFork(fenBefore, bestUci);
  if (fork) return `This misses a fork on ${formatForkTargets(fork.pieces)}.`;
  const ps = detectPinOrSkewer(fenBefore, bestUci);
  if (ps) return `This misses a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
  const disc = detectedDiscovery(fenBefore, bestUci);
  if (disc?.kind === 'check') return 'This misses a discovered check.';
  const playedDiscovery = disc ? detectedDiscovery(fenBefore, uci) : null;
  const repeatsDiscovery = disc && playedDiscovery?.targetSq === disc.targetSq
    && playedDiscovery.sliderSq === disc.sliderSq;
  if (disc) {
    if (bestPv?.[0] === bestUci) {
      const discovery = { targetSq: disc.targetSq, sliderSq: disc.sliderSq, fenBefore };
      const bestLine = pvNetMaterialChange(fenBefore, bestPv, me, discovery);
      if (bestLine?.settledTargetCapture && bestLine.netDelta > 0) {
        const playedLine = repeatsDiscovery && replyUci && replyPv?.[0] === replyUci
          ? pvNetMaterialChange(fenAfter, replyPv, me, discovery)
          : null;
        // Both moves can uncover the same attack but only one can win the target.
        if (!repeatsDiscovery || (playedLine && (!playedLine.settledTargetCapture || playedLine.netDelta <= 0))) {
          return `This misses an opportunity to win a ${disc.target} through a discovered attack.`;
        }
      }
    }
    if (!repeatsDiscovery) return `This misses a discovered attack on the ${disc.target}.`;
  }
  if (bestUci !== uci && winsMaterialThroughPinnedPawn(fenBefore, bestUci)) {
    return 'This misses an opportunity to win material because the pawn is pinned.';
  }
  const free = detectFreeCapture(fenBefore, bestUci, { includePawns: true, allowTrade: false });
  if (free) return `This misses a free ${free}.`;
  const trapped = detectTrappedPiece(fenBefore, bestUci);
  if (trapped) return `This misses a chance to trap the ${trapped}.`;
  if (detectMateThreat(fenBefore, bestUci)) return 'This misses a checkmate threat.';
  const offer = recommendedPieceOffer(fenBefore, uci, bestUci, bestScore, playedScore);
  if (offer?.capture) return offer.text;
  const won = detectWonMaterialInPv(fenBefore, bestPv, me);
  if (won) {
    // Don't say "misses a chance to win X" if the played move itself already captured a piece of >= that value
    if (fenBefore && uci) {
      try {
        const pm = new Chess(fenBefore).move(toMoveObj(uci));
        const wonVal = { 'a pawn': 1, 'a knight': 3, 'a bishop': 3, 'a rook': 5, 'a queen': 9 }[won] ?? 0;
        if (pm?.captured && wonVal && VAL[pm.captured] >= wonVal) return offer?.text ?? '';
      } catch {}
    }
    return `This misses a chance to win ${won}.`;
  }
  if (PUZZLER_MODE === 'fallback' && bestPv?.[0] === bestUci) {
    const pz = explainPuzzlerMisses(fenBefore, bestPv);
    if (pz) return pz.text;
  }
  return offer?.text ?? '';
}

/** Tier 4 eval-aware outcome fallback when no concrete tactical or positional motif matched. */
function explainEvaluationTransition(best, played, me) {
  if (!Number.isFinite(best?.cp) || !Number.isFinite(played?.cp) || best.cp - played.cp < 40) return '';
  const mover = me === 'w' ? 'White' : 'Black';
  const opponent = me === 'w' ? 'Black' : 'White';
  const equal = EQUAL_CP;
  const losing = WINNING_CP;
  if (Math.abs(best.cp) <= equal) {
    if (played.cp <= -losing) return `The game was close to equal, but now ${mover} is in a losing position.`;
    if (played.cp < -equal) return `The game was close to equal, but now ${opponent} has the advantage.`;
  }
  if (best.cp < -equal && best.cp > -losing && played.cp <= -losing) {
    return `${mover} was worse off, but now they are in a losing position.`;
  }
  if (best.cp > equal && played.cp < -equal) {
    return `The advantage has moved from ${mover} to ${opponent}.`;
  }
  if (best.cp > equal && Math.abs(played.cp) <= equal) {
    if (best.cp >= losing) return `${mover} lost their winning advantage and now the game is close to equal.`;
    return `The game is still close to equal, but ${mover} lost their advantage.`;
  }
  return '';
}

function outcomeFallback(label, isPunish, bestScore, playedScore, me) {
  const transition = explainEvaluationTransition(bestScore, playedScore, me);
  if (transition) return transition;
  const bestCp = scoreToCp(bestScore);
  const playedCp = scoreToCp(playedScore);
  if (label === 'miss') {
    if (bestCp != null && playedCp != null && bestCp >= 200 && playedCp < 100) {
      return 'This lets a winning advantage slip.';
    }
    return 'This misses a strong continuation.';
  }
  if (label === 'blunder' || label === 'mistake') {
    if (bestCp != null && playedCp != null) {
      if (bestCp >= 150 && playedCp < 80) return 'This gives away the advantage.';
      if (bestCp >= -80 && playedCp <= -200) return 'This gives the opponent a winning edge.';
    }
    return isPunish ? STRONG_REPLY_FALLBACK : 'A more accurate move was available.';
  }
  return 'A slightly more accurate move was available.';
}

function isPawnAt(board, rank, file, color) {
  const piece = board[rank]?.[file];
  return piece?.type === 'p' && piece.color === color;
}

function hasPawnChainLink(board, rank, file, color) {
  return DIAG.some(([df, dr]) => isPawnAt(board, rank + dr, file + df, color));
}

function createsPawnChain(board, move) {
  if (move.piece !== 'p' || move.captured || move.promotion) return false;
  const rank = 8 - Number(move.to[1]);
  const file = move.to.charCodeAt(0) - 97;
  const homeRank = move.color === 'w' ? 6 : 1;
  let before;
  for (const [df, dr] of DIAG) {
    const neighborRank = rank + dr;
    const neighborFile = file + df;
    if (neighborRank === homeRank || !isPawnAt(board, neighborRank, neighborFile, move.color)) continue;
    before ??= new Chess(move.before).board();
    if (!hasPawnChainLink(before, neighborRank, neighborFile, move.color)) return true;
  }
  return false;
}

function pawnChainExplanation(board, move) {
  if (!createsPawnChain(board, move)) return '';
  if (detectSavesPiece(move.before, move.lan, { includePawns: true })) return 'This moves the pawn out of danger.';
  return 'This creates a pawn chain, linked pawns that form a strong structure.';
}

function opensBackRankBishop(board, move) {
  const rank = move.color === 'w' ? 6 : 1;
  const step = move.color === 'w' ? -1 : 1;
  if (move.piece !== 'p' || move.captured || 8 - Number(move.from[1]) !== rank) return false;
  const file = move.from.charCodeAt(0) - 97;
  return [-1, 1].some((df) => {
    const bishop = board[rank - step][file - df];
    return bishop?.type === 'b' && bishop.color === move.color;
  });
}

/** Classify what a pawn push challenges: 'chain' (enemy pawn supported by/supporting another pawn), 'center' (d/e pawn), or 'pawn'. */
function classifyPawnChallenge(board, m) {
  if (m.piece !== 'p') return null;
  const rank = Number(m.to[1]);
  if (rank < 3 || rank > 6) return null;
  const f = m.to.charCodeAt(0) - 97;
  const targetRankIdx = m.color === 'w' ? (8 - (rank + 1)) : (8 - (rank - 1));
  if (targetRankIdx < 0 || targetRankIdx > 7) return null;
  const opp = m.color === 'w' ? 'b' : 'w';
  let foundFile = -1;
  for (const df of [-1, 1]) {
    const tf = f + df;
    if (tf < 0 || tf > 7) continue;
    if (!isPawnAt(board, targetRankIdx, tf, opp)) continue;
    if (hasPawnChainLink(board, targetRankIdx, tf, opp)) return 'chain';
    foundFile = tf;
  }
  if (foundFile < 0) return null;
  return (foundFile === 3 || foundFile === 4) ? 'center' : 'pawn';
}

/** An opening pawn offer can be taken without an immediate material recovery. */
function takesOfferedBookPawn(move, prevCaptured, prevUci) {
  return move.captured === 'p' && !prevCaptured && prevUci?.slice(2, 4) === move.to
    && netCaptureValue(move) === VAL.p;
}

function offersBookPawn(move, chess) {
  if (!'cdef'.includes(move.to[0]) || !'45'.includes(move.to[1])) return false;
  const opponent = chess.turn();
  const targets = chess.findPiece({ type: 'p', color: opponent })
    .filter((square) => 'de'.includes(square[0]) && chess.attackers(square, move.color).includes(move.to));
  return targets.length > 0 && chess.moves({ verbose: true }).some((capture) =>
    capture.to === move.to && capture.captured === 'p' && netCaptureValue(capture) === VAL.p);
}

/** Produce a natural, notation-free description of a book move (avoiding robotic "Book move: X: Y."). */
function explainBookMove(fenBefore, uci, openingName, prevCaptured, prevUci, ply) {
  const suffix = openingName
    ? ` in ${/^the /i.test(openingName) ? openingName : `the ${openingName}`}`
    : '';
  if (!fenBefore || !uci) return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
  try {
    const c = new Chess(fenBefore);
    const m = c.move(toMoveObj(uci));
    if (!m) return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
    const board = c.board();
    const backRank = m.color === 'w' ? '1' : '8';
    let lead = '';

    if (m.flags.includes('k') || m.flags.includes('q')) {
      lead = 'Castles to safety';
    } else if (m.captured) {
      const isRecap = Boolean(prevCaptured && prevUci && m.to === prevUci.slice(2, 4));
      const advancesIntoOpponentHalf = m.color === 'w' ? Number(m.to[1]) >= 5 : Number(m.to[1]) <= 4;
      if (takesOfferedBookPawn(m, prevCaptured, prevUci)) {
        lead = m.piece === 'p' && advancesIntoOpponentHalf && 'bcdefg'.includes(m.to[0])
          ? "Accepts the gambit and takes control of squares in the opponent's half"
          : 'Accepts the gambit';
      } else if (m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1])) lead = 'Captures in the center';
      else if (m.captured === 'p') lead = 'Captures a pawn';
      else if (m.piece === m.captured) lead = `Trades the ${NAMES[m.captured]}`;
      else lead = isRecap ? `Recaptures the ${NAMES[m.captured]}` : `Captures the ${NAMES[m.captured]}`;
    } else if (m.piece === 'b' && ['b2', 'g2', 'b7', 'g7'].includes(m.to) && m.from[1] === backRank) {
      lead = 'Fianchettoes the bishop';
    } else if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank) {
      const target = detectPieceAttack(fenBefore, uci);
      if (target) lead = `Develops the ${NAMES[m.piece]} and attacks the ${target}`;
      else if ('cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])) lead = `Develops the ${NAMES[m.piece]} toward the center`;
      else lead = `Develops the ${NAMES[m.piece]}`;
    } else if (m.piece === 'p') {
      const target = detectPieceAttack(fenBefore, uci);
      const opensBishop = opensBackRankBishop(board, m);
      if (target) lead = `Challenges the ${target}`;
      else if (offersBookPawn(m, c)) lead = 'Offers a pawn to challenge the center';
      else if (createsPawnChain(board, m)) lead = 'Creates a pawn chain';
      else if ('cdef'.includes(m.to[0]) && '45'.includes(m.to[1])) {
        lead = opensBishop ? 'Controls the center and opens a diagonal for the bishop' : 'Fights for the center';
      } else if (supportsCentralPawn(board, m)) lead = 'Supports the center';
      else if (preparesFianchetto(board, m)) lead = 'Prepares to fianchetto the bishop';
      else {
        const ch = classifyPawnChallenge(board, m);
        if (ch === 'chain') lead = 'Challenges the pawn chain';
        else if (ch === 'center') lead = 'Challenges the center';
        else if (ch === 'pawn') lead = 'Challenges the pawn';
        else if (opensBishop) {
          lead = ply === 1 && 'de'.includes(m.to[0])
            ? 'Prepares the bishop for development with a modest claim to the center'
            : 'Prepares the bishop for development';
        }
        else lead = 'Standard theory';
      }
    } else if (m.piece === 'q') {
      if (m.to[1] === backRank) lead = 'Retreats the queen';
      else if (m.from[1] === backRank) lead = 'Brings the queen into play';
      else lead = 'Repositions the queen';
    } else if (m.piece === 'r') {
      lead = 'Activates the rook';
    } else {
      lead = `Repositions the ${NAMES[m.piece]}`;
    }
    return `${lead}${suffix}.`;
  } catch {
    return openingName ? `Standard theory${suffix}.` : 'Standard opening move.';
  }
}

function offersEqualExchange(fen, uci) {
  if (!fen || !uci) return false;
  try {
    const board = new Chess(fen);
    const move = board.move(toMoveObj(uci));
    if (move.captured || !board.inCheck() || !['r', 'q'].includes(move.piece)) return false;
    return board.moves({ verbose: true }).some((reply) => {
      if (reply.to !== move.to || reply.piece !== move.piece || !reply.captured) return false;
      const recapture = new Chess(board.fen());
      recapture.move({ from: reply.from, to: reply.to });
      return recapture.moves({ verbose: true }).some((m) => m.to === move.to && m.captured);
    });
  } catch { return false; }
}

function captureRemovesThreat(move) {
  const fen = move.before.split(' ');
  fen[1] = move.color === 'w' ? 'b' : 'w';
  fen[3] = '-';
  const before = new Chess(fen.join(' '));
  if (before.inCheck()) return false;
  return before.moves({ square: move.to, verbose: true }).some((attack) => {
    if (!attack.captured) return false;
    const after = new Chess(attack.after);
    return VAL[attack.captured] > exchangeGain(after, attack.to);
  });
}

/** Concise, factual description for positive moves (Best / Excellent / Good) when something concrete occurred. */
function explainPositiveMove({ ply, uci, fenBefore, fenAfter, playedScore, me, prevLabel, prevUci, prevCaptured, replyUci, replyPv }) {
  if (!fenBefore || !uci) return '';
  try {
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return playedScore.mate === 1 ? 'This forces checkmate in 1.' : `This forces checkmate in ${playedScore.mate}.`;
    }
    const c = new Chess(fenBefore);
    const wasInCheck = c.inCheck();
    const m = c.move(toMoveObj(uci));
    if (!m) return '';
    const board = c.board();
    const safe = !isHangingAfter(c, m.to);
    if (wasInCheck) {
      const response = classifyCheckResponse(fenBefore, uci);
      if (response === 'capture') return 'This captures the checking piece.';
      if (response === 'evade') return 'This evades the check.';
      return 'This blocks the check.';
    }
    if (m.promotion) return explainsPromotion(m.promotion);
    if (m.piece === 'n' && replyPv?.[0] === replyUci && replyUci
      && forcesPassiveBishop(fenBefore, [uci, ...replyPv])) {
      return 'This forces the opponent to move a bishop to a passive square.';
    }
    const overloaded = replyPv?.[0] === replyUci && overloadInLine(fenBefore, [uci, ...(replyPv ?? [])]);
    if (overloaded) return explainOverload(overloaded, 'This will win');
    if (m.captured && replyPv?.length) {
      const trade = winningCaptureSequence(fenBefore, uci, [uci, ...replyPv]);
      if (trade) return `Capturing that ${trade} wins material after the follow-up trades.`;
      if (crossSquarePawnTrade(fenBefore, [uci, ...replyPv]) === 'equal') return 'This is an equal trade.';
    }
    if (replyUci && replyPv?.[0] === replyUci && checkingTradeUncoversPawn(m, replyPv)) {
      return 'This uncovers an attack on a pawn. The continuation wins material.';
    }
    if (m.captured && VAL[m.captured] === VAL[m.piece] && replyUci && replyPv?.[0] === replyUci) {
      const doubled = moveDoublesPawns(m, replyUci);
      if (doubled === 'isolated') return 'This forces the opponent to have isolated doubled pawns.';
      if (doubled === 'castle') return 'This forces the opponent to double castle pawns.';
      if (doubled) return 'This forces the opponent to double pawns.';
    }
    if (prevCaptured && prevUci && m.captured && m.to === prevUci.slice(2, 4)) {
      return 'A clean recapture.';
    }
    if (m.captured) {
      const pinnedWin = pinnedPawnWin(fenBefore, uci);
      if (pinnedWin) return pinnedWin;
    }
    if (m.captured) {
      const cost = exchangeGain(c, m.to);
      const immediateRecapture = replyUci?.slice(2, 4) === m.to ? moveOnBoard(m.after, replyUci) : null;
      if (cost === 0 && !immediateRecapture?.captured) {
        const capture = `This captures a free ${NAMES[m.captured]}.`;
        if (m.captured === 'r' && detectMateThreat(fenBefore, uci)
          && !createsLadderThreat(fenBefore, m.after, me)) {
          return capture + ' This threatens checkmate.';
        }
        return m.captured !== 'p' && createsPassedPawn(new Chess(fenBefore).board(), board, m)
          ? capture + ' This makes a passed pawn.'
          : capture;
      }
      if (immediateRecapture?.captured && m.captured === 'p' && m.piece === 'p'
        && exchangeGain(new Chess(immediateRecapture.after), m.to) === 0) return 'This is an equal trade.';
      if (cost > 0 && VAL[m.captured] > cost && captureRemovesThreat(m)) {
        return `This captures a ${NAMES[m.captured]} and eliminates a threat.`;
      }
    }
    const check = replyPv?.length && winningCheckContinuation(fenBefore, uci, [uci, ...replyPv]);
    if (check) return `This will win material through a ${check.kind}.`;
    const skewer = replyPv?.length && winningDelayedSkewer(fenBefore, [uci, ...replyPv]);
    if (skewer) return explainDelayedSkewer(skewer, 'This will win');
    const laterFork = replyPv?.length && winningForkSequence(fenBefore, [uci, ...replyPv]);
    if (laterFork) return explainForkWin(laterFork, 'This will win');
    const equalTrade = equalCaptureSequence(m, replyPv);
    if (equalTrade) return equalTrade;
    const pawnFork = m.piece === 'n' && pawnCaptureForkThreat(fenBefore, uci, replyUci, replyPv);
    if (pawnFork) return pawnFork;
    const fork = detectFork(fenBefore, uci);
    const guardedTarget = !fork || fork.pieces.includes('pawn') ? defenderDisplacementThreat(fenBefore, uci) : null;
    if (guardedTarget) return `This threatens to win a ${guardedTarget} by eventually kicking a key defender.`;
    if (fork) return `This forks ${formatForkTargets(fork.pieces)}.`;
    const ps = detectPinOrSkewer(fenBefore, uci);
    if (ps) return `This creates a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
    const disc = detectDiscoveredAttack(fenBefore, uci);
    if (disc) return disc.kind === 'check' ? 'This delivers a discovered check.' : `This creates a discovered attack on the ${disc.target}.`;
    const pressure = detectAddedPressure(fenBefore, uci);
    if (pressure?.pinned || pressure?.relativePin) return explainPinnedPressure(pressure, replyPv);
    const trapped = detectTrappedPiece(fenBefore, uci);
    if (trapped) return `This traps the ${trapped}.`;
    const counter = detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me);
    if (counter === 'zwischenzug') return 'This plays an in-between move instead of recapturing.';
    if (counter === 'counterthreat') return 'This creates a counterthreat instead of retreating.';
    if (m.captured && m.captured !== 'p' && VAL[m.captured] === VAL[m.piece] && replyUci?.slice(2, 4) === m.to
      && replyPv?.[0] === replyUci && pvNetMaterialChange(fenBefore, [uci, ...replyPv], me)?.netDelta === 0) {
      return `This trades a ${NAMES[m.piece]} for a ${NAMES[m.captured]}.`;
    }
    if (offersEqualExchange(fenBefore, uci)) return 'This offers to exchange pieces of equal value.';
    if (m.captured === 'r' && (m.piece === 'n' || m.piece === 'b')
      && replyUci?.slice(2, 4) === m.to && replyPv?.[0] === replyUci
      && pvNetMaterialChange(fenBefore, [uci, ...replyPv], me)?.netDelta > 0) {
      return 'This wins the exchange.';
    }
    const tempo = tempoAttack(fenBefore, uci, replyUci);
    if (tempo) return explainTempo(tempo);
    if (coordinatesSliders(fenBefore, uci)) return stackingExplanation(me);
    if (prevLabel && ERRORS.has(prevLabel)) return 'This capitalizes on the mistake.';
    if (m.flags.includes('k') || m.flags.includes('q')) return 'This gets the king to safety.';
    const saved = detectSavesPiece(fenBefore, uci);
    if (saved) return `This moves the ${saved} to safety.`;
    const block = blocksAttackOn(fenBefore, uci);
    if (block) return `This blocks an attack on a ${block.piece}.`;
    const defended = detectDefendsPiece(fenBefore, uci);
    if (defended) return `This defends the attacked ${defended}.`;
    if (detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'This defends the attacked pawn.';
    const prevented = detectPreventedTactic(c, m);
    if (prevented) return prevented;
    const blockade = passedPawnBlockade(m, c);
    if (blockade) return explainPassedPawnBlockade(blockade.kind);
    if (m.piece === 'p' && !m.captured && isPassedPawn(board, m.to.charCodeAt(0) - 97, 8 - Number(m.to[1]), m.color)) {
      return 'This pushes the passed pawn.';
    }
    if (m.piece === 'p') {
      const target = detectPieceAttack(fenBefore, uci);
      if (target) return `This kicks the ${target}.`;
    }
    if (safe && replyPv?.[0] === replyUci && preparesCentralPawnPush(m, replyUci, replyPv?.[1])) {
      return 'This move strengthens the base for a future center push.';
    }
    if (connectsRooks(fenBefore, fenAfter, me)) return 'This connects the rooks.';
    if (preparesCastling(fenBefore, fenAfter, me)) return 'This clears the way to castle.';
    const backRank = m.color === 'w' ? '1' : '8';
    const seventhRank = m.color === 'w' ? '7' : '2';
    if (m.piece === 'r' && m.from[1] !== seventhRank && m.to[1] === seventhRank) {
      return 'This brings the rook to the 7th rank.';
    }
    if (m.piece === 'r' && m.from[0] !== m.to[0] && isOpenOrSemiOpenFile(board, m.to.charCodeAt(0) - 97, m.color)) {
      return isCompletelyOpenFile(board, m.to.charCodeAt(0) - 97)
        ? 'This brings the rook to an open file.'
        : 'This brings the rook to a semi-open file.';
    }
    if (m.captured && VAL[m.captured] === VAL[m.piece]) {
      const hasRecap = c.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
      if (hasRecap) return 'This is an equal trade.';
    }
    if (ply <= 24 && (m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank) {
      return 'cdef'.includes(m.to[0]) && '3456'.includes(m.to[1])
        ? `This develops the ${NAMES[m.piece]} toward the center.`
        : `This develops the ${NAMES[m.piece]}.`;
    }
    if (!m.captured && classifyPawnChallenge(board, m) === 'chain') {
      if (safe) return 'This attacks a pawn chain.';
      if (replyPv?.[0] === replyUci && replyPv?.[1]?.startsWith(m.to)) {
        const response = moveOnBoard(m.after, replyUci);
        const take = response && moveOnBoard(response.after, replyPv[1]);
        if (take?.captured === 'p') return 'This attacks a pawn chain.';
      }
    }
    if (safe) {
      const chain = pawnChainExplanation(board, m);
      if (chain) return chain;
    }
    if (ply <= 20 && m.piece === 'p' && 'cde'.includes(m.to[0]) && '45'.includes(m.to[1]) && safe) {
      return 'This fights for the center.';
    }
    if (ply <= 20 && m.piece === 'p' && supportsCentralPawn(board, m) && safe) {
      return 'This supports the center.';
    }
    const attTarget = detectPieceAttack(fenBefore, uci);
    if (attTarget) return `This attacks the ${attTarget}.`;
    if (pressure) return `This adds an attacker on the ${pressure.piece}.`;
    if (safe && pieceMobilityGain(fenBefore, uci) >= 3) {
      return `This moves the ${NAMES[m.piece]} to a more active square.`;
    }
    return '';
  } catch { return ''; }
}

function explainGreatFallback({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, me, pressure }) {
  if (!fenBefore || !uci) return '';
  if (detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'This defends the attacked pawn.';
  try {
    const chess = new Chess(fenBefore);
    const before = chess.board();
    const move = chess.move(toMoveObj(uci));
    if (!move.captured) {
      const prevented = detectPreventedTactic(chess, move);
      if (prevented) return prevented;
      if (move.piece === 'p' && isPassedPawn(chess.board(), move.to.charCodeAt(0) - 97, 8 - Number(move.to[1]), me)
        && !isHangingAfter(chess, move.to)) return 'This pushes the passed pawn.';
      if (move.piece === 'r' && move.from[0] !== move.to[0] && isCompletelyOpenFile(chess.board(), move.to.charCodeAt(0) - 97)
        && !isHangingAfter(chess, move.to)) return 'This brings the rook to an open file.';
      if (move.piece === 'p' && !isHangingAfter(chess, move.to)) {
        const chain = pawnChainExplanation(chess.board(), move);
        if (chain) return chain;
      }
      return pressure ? `This adds an attacker on the ${pressure.piece}.` : '';
    }
    if (createsPassedPawn(before, chess.board(), move) && !isHangingAfter(chess, move.to)) {
      return 'This creates a passed pawn.';
    }
    const pv = bestUci === uci && bestPv?.[0] === uci ? bestPv
      : replyUci && replyPv?.[0] === replyUci ? [uci, ...replyPv] : null;
    if (!pv || pv.length < 3) return '';
    const material = pvNetMaterialChange(fenBefore, pv, me);
    if (material?.netDelta > 0 && pv[1].slice(2, 4) === move.to) {
      const captured = move.captured;
      return `Capturing that ${NAMES[captured]} wins material after the follow-up trades.`;
    }
    if (material?.netDelta === 0 && pv[1].slice(2, 4) === move.to
      && VAL[move.captured] === VAL[move.piece]) return 'This is an equal trade.';
  } catch {}
  return '';
}

function addMissedOpportunity(primary, { fenBefore, uci, bestUci, bestScore }) {
  if (!bestUci || !uci || uci.slice(2, 4) === bestUci.slice(2, 4)) return primary;
  if (bestScore?.mate > 0) return primary + ' This misses an opportunity to force eventual checkmate.';
  const free = detectFreeCapture(fenBefore, bestUci, { includePawns: true, allowTrade: false });
  if (!free) return primary;
  const playedFree = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
  const pieceType = (name) => Object.keys(NAMES).find((type) => NAMES[type] === name);
  if (playedFree && VAL[pieceType(playedFree)] >= VAL[pieceType(free)]) return primary;
  return primary + ' This misses an opportunity to capture a free ' + free + '.';
}

/** Generate a concise, notation-free coach message aligned with the board arrow. */
export function explainMove(args) {
  return COACH_ENGINE === 'v2' ? explainMoveV2(args) : explainMoveV1(args);
}

export function explainMoveV1({
  ply = 20, label, san, uci, color, tacticalError, exposesSkewer, exposesQueen, discoveredQueenLoss,
  fenBefore, fenAfter, bestUci, bestScore, bestPv, playedScore, secondScore,
  replyUci, replyScore, replyPv,
  prevLabel, prevUci, prevCaptured, openingName,
}) {
  const me = color === 'white' ? 'w' : 'b';

  if (label === 'book') {
    return explainBookMove(fenBefore, uci, openingName, prevCaptured, prevUci, ply);
  }
  if (label === 'forced') return 'Only legal move.';
  if (san?.endsWith('#')) return ladderMateInLine(fenBefore, [uci]) ? 'This delivers a ladder mate.' : 'Checkmate.';
  if (replyScore?.mate > 0 && replyUci
    && (!(bestScore?.mate < 0) || ERRORS.has(label) || label === 'inaccuracy')
    && ladderMateInLine(fenAfter, replyPv?.[0] === replyUci ? replyPv : [replyUci])) {
    return addMissedOpportunity('This allows the opponent to deliver a ladder mate.', { fenBefore, uci, bestUci, bestScore });
  }
  if (bestScore?.mate > 0 && bestUci && bestUci !== uci
    && (!(playedScore?.mate > 0) || playedScore.mate > bestScore.mate)
    && ladderMateInLine(fenBefore, bestPv?.[0] === bestUci ? bestPv : [bestUci])) {
    return 'This misses an opportunity to deliver a ladder mate.';
  }

  if (discoveredQueenLoss) return 'This leads to losing a queen.';
  if (exposesQueen) return 'This gives away a free queen.';

  if ((label === 'mistake' || label === 'miss' || label === 'inaccuracy')
    && bestUci !== uci && bestPv?.[0] === bestUci && replyPv?.[0] === replyUci
    && tradesTwoActivePiecesForRook(fenBefore, [uci, ...(replyPv ?? [])])
    && !tradesTwoActivePiecesForRook(fenBefore, bestPv)) {
    return 'This exchange gives up two active pieces for a single rook.';
  }

  if (san?.startsWith('K') && !(replyScore?.mate > 0) && !(bestScore?.mate > 0)) {
    const queenLoss = queenLossAfterEvasion({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, bestScore, playedScore });
    if (queenLoss?.discoveredCheck) return 'This allows the opponent to win a queen through a discovered check.';
    if (queenLoss) return queenLoss.freeQueen ? 'This gives away a free queen.' : 'This loses a queen.';
  }

  if (label === 'brilliant') {
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return 'Brilliant sacrifice forcing checkmate!';
    }
    const checkResponse = classifyCheckResponse(fenBefore, uci);
    if (checkResponse === 'block') return 'This blocks the check.';
    if (checkResponse === 'capture') return 'This captures the checking piece.';
    const sacrificed = replyPv?.[0] === replyUci && sacrificeReleasesPinnedPiece(fenBefore, uci, replyPv);
    if (sacrificed) return `The ${sacrificed} was sacrificed. A stunning move!`;
    const ignored = detectIgnoredThreat(fenBefore, uci, me);
    if (ignored) return `Brilliant! Ignoring the threat on the ${ignored}!`;
    const pinnedTarget = winsMaterialThroughPinnedPawn(fenBefore, uci);
    if (pinnedTarget && pinnedTarget !== 'p') return 'This wins material, taking advantage of the pinned defender.';
    if (fenBefore && uci) {
      try {
        const m = new Chess(fenBefore).move(toMoveObj(uci));
        if (m?.promotion) return explainsPromotion(m.promotion);
        if (m?.captured && m.captured !== 'p') {
          return `Brilliant sacrifice capturing the ${NAMES[m.captured]}!`;
        }
      } catch {}
    }
    const pieceChar = /^[NBRQ]/.test(san || '') ? san[0].toLowerCase() : null;
    return pieceChar ? `Brilliant ${NAMES[pieceChar]} sacrifice!` : 'Brilliant sacrifice!';
  }

  if (label === 'great') {
    if (perpetualCheck(fenAfter, replyUci, replyScore, replyPv)) return 'This can draw by repetition.';
    if (playedScore && 'mate' in playedScore && playedScore.mate > 0) {
      return 'Great move forcing checkmate!';
    }
    if (uci?.length === 5 && fenBefore) {
      const promotion = moveOnBoard(fenBefore, uci)?.promotion;
      if (promotion) return explainsPromotion(promotion);
    }
    const overloaded = replyPv?.[0] === replyUci && overloadInLine(fenBefore, [uci, ...(replyPv ?? [])]);
    if (overloaded) return explainOverload(overloaded, 'This will win');
    const trade = replyPv?.length ? winningCaptureSequence(fenBefore, uci, [uci, ...replyPv]) : null;
    if (trade) return `Capturing that ${trade} wins material after the follow-up trades.`;
    if (createsLadderThreat(fenBefore, fenAfter, me)) {
      const free = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
      return free ? `This captures a free ${free}. ${LADDER_THREAT}` : LADDER_THREAT;
    }
    const check = replyPv?.length && winningCheckContinuation(fenBefore, uci, [uci, ...replyPv]);
    if (check) return `This will win material through a ${check.kind}.`;
    const skewer = replyPv?.length && winningDelayedSkewer(fenBefore, [uci, ...replyPv]);
    if (skewer) return explainDelayedSkewer(skewer, 'This will win');
    const laterFork = replyPv?.length && winningForkSequence(fenBefore, [uci, ...replyPv]);
    if (laterFork) return explainForkWin(laterFork, 'This will win');
    if (replyPv?.[0]?.slice(2, 4) === uci?.slice(2, 4) && fenBefore && uci) {
      const first = moveOnBoard(fenBefore, uci);
      const equalTrade = equalCaptureSequence(first, replyPv);
      if (equalTrade) {
        if (tradeDelaysRetreat(first, replyPv)) {
          return 'This delays answering the threat by creating an immediate threat first.';
        }
        if (checkingTradeUncoversPawn(first, replyPv)) {
          return 'This uncovers an attack on a pawn. The continuation wins material.';
        }
        return equalTrade;
      }
    }
    const pawnFork = pawnCaptureForkThreat(fenBefore, uci, replyUci, replyPv);
    if (pawnFork) return pawnFork;
    const fork = detectFork(fenBefore, uci);
    const guardedTarget = !fork || fork.pieces.includes('pawn') ? defenderDisplacementThreat(fenBefore, uci) : null;
    if (guardedTarget) return `This threatens to win a ${guardedTarget} by eventually kicking a key defender.`;
    if (fork) return `Great fork on ${formatForkTargets(fork.pieces)}!`;
    const ps = detectPinOrSkewer(fenBefore, uci, replyUci);
    if (ps) return `Great ${ps.kind} on the ${ps.front} and ${ps.back}!`;
    const disc = detectDiscoveredAttack(fenBefore, uci);
    if (disc) return disc.kind === 'check' ? 'Great discovered check!' : `Great discovered attack on the ${disc.target}!`;
    const pressure = detectAddedPressure(fenBefore, uci);
    if (pressure?.pinned || pressure?.relativePin) return explainPinnedPressure(pressure, replyPv);
    const trapped = detectTrappedPiece(fenBefore, uci);
    if (trapped) return `Great move! Traps the ${trapped}!`;
    const counter = detectCounterthreat(fenBefore, uci, prevCaptured, prevUci, me);
    if (counter === 'zwischenzug') return 'Great in-between move!';
    if (counter === 'counterthreat') return 'Great counterthreat!';
    if (san?.startsWith('R') && guardsAgainstImmediateMate(fenBefore, uci)) return 'This prevents checkmate.';
    if (secondScore && 'mate' in secondScore && secondScore.mate < 0) return 'This stops checkmate.';
    const chkResp = classifyCheckResponse(fenBefore, uci);
    if (chkResp === 'capture') return 'Only move! Captures the checking piece.';
    if (chkResp === 'block') return 'Only move! Blocks the check.';
    if (chkResp === 'evade') return 'Only move! Evades the check.';
    if (detectMateThreat(fenBefore, uci)) return 'Great move! Threatens checkmate.';
    const pinnedWin = pinnedPawnWin(fenBefore, uci);
    if (pinnedWin) return pinnedWin;
    const freeGreat = detectFreeCapture(fenBefore, uci, { includePawns: true, allowTrade: false });
    if (freeGreat) {
      const capture = `This captures a free ${freeGreat}.`;
      return freeGreat === 'pawn' && guardsAgainstImmediateMate(fenBefore, uci)
        ? capture + ' This prevents checkmate.' : capture;
    }
    const saved = detectSavesPiece(fenBefore, uci);
    if (saved) return `This saves the ${saved}.`;
    const defended = detectDefendsPiece(fenBefore, uci);
    if (defended) return `This defends the ${defended}.`;
    if (fenBefore && uci) {
      try {
        const m = new Chess(fenBefore).move(toMoveObj(uci));
        if (m?.piece === 'p') {
          const target = detectPieceAttack(fenBefore, uci);
          if (target) return `Great move! Kicks the ${target}.`;
        }
      } catch {}
    }
    if (offersEqualExchange(fenBefore, uci)) return 'This offers to exchange pieces of equal value.';
    const block = blocksAttackOn(fenBefore, uci);
    if (block) return `This blocks an attack on a ${block.piece}.`;
    const followUp = explainGreatFallback({ fenBefore, uci, bestUci, bestPv, replyUci, replyPv, me, pressure });
    if (followUp) return followUp;
    if (coordinatesSliders(fenBefore, uci)) return stackingExplanation(me);
    const tempo = tempoAttack(fenBefore, uci, replyUci);
    if (tempo) return explainTempo(tempo);
    const defensiveMove = moveOnBoard(fenBefore, uci);
    const blockade = defensiveMove && passedPawnBlockade(defensiveMove, new Chess(defensiveMove.after));
    if (blockade) return explainPassedPawnBlockade(blockade.kind);
    if (san?.startsWith('N') && !san.includes('x')) {
      if (gainsControlOfPromotionSquare(moveOnBoard(fenBefore, uci))) {
        return 'This gains control of the opposing pawn’s promotion square.';
      }
      if (pieceMobilityGain(fenBefore, uci, { safeOnly: true }) >= 3) {
        return 'This allows the knight to control more squares.';
      }
    }
    if (prevLabel && ERRORS.has(prevLabel)) return 'This punishes the mistake.';
    return 'Only move that holds the position.';
  }

  // Red/Blue arrow: Blunder or tactical Mistake -> explain `replyUci`
  const passiveBishop = (ERRORS.has(label) || label === 'inaccuracy') && bestUci !== uci
    && bestPv?.[1] && bestPv[0] === bestUci && replyUci && bestPv[1] !== replyUci
    && replyPv?.[0] === replyUci && forcesPassiveBishop(fenAfter, replyPv, uci, bestUci);
  let bishopRetreat = 'This permits the opponent to force moving the bishop to a passive square.';
  if (passiveBishop) {
    const doubled = moveDoublesPawns(moveOnBoard(fenBefore, bestUci), bestPv[1]);
    if (doubled === 'isolated') bishopRetreat += ' The better move was to force isolated doubled pawns.';
    if (doubled === 'castle') bishopRetreat += ' The better move was to force doubling of castle pawns.';
  }
  const isPunish = label === 'blunder' || (label === 'mistake' && tacticalError);
  if (isPunish) {
    const explainAlso = (primary) => {
      const combined = addMissedOpportunity(primary, { fenBefore, uci, bestUci, bestScore });
      if (combined !== primary || bestUci === uci || bestPv?.[0] !== bestUci) return combined;
      const fork = pawnForkForcesExchange(fenBefore, bestPv);
      return fork ? combined + ' ' + explainForkWin(fork, 'This misses an opportunity to win') : combined;
    };
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      if (isBackRankMate(fenAfter, replyUci, replyScore, me)) return explainAlso('This allows a back-rank checkmate.');
      return explainAlso(
        replyScore.mate === 1 ? 'This allows checkmate in 1.' : `This allows checkmate in ${replyScore.mate}.`,
      );
    }
    if (replyUci) {
      if (PUZZLER_MODE === 'primary' && replyPv?.[0] === replyUci) {
        const pz = explainPuzzlerAllows(fenBefore, uci, replyPv, { includeHanging: true });
        if (pz) return explainAlso(pz.text);
      }
      if (ignoresRelativePin(fenBefore, uci, bestUci, replyUci)) return explainAlso(IGNORED_RELATIVE_PIN);
      const missedOverload = bestUci !== uci && bestPv?.[0] === bestUci && overloadInLine(fenBefore, bestPv);
      if (missedOverload && detectFreeCapture(fenAfter, replyUci, { includePawns: true, allowTrade: false }) === 'pawn'
        && !overloadInLine(fenBefore, [uci, ...(replyPv ?? [])])) {
        return 'This gives away a free pawn. This misses an opportunity to exploit an overloaded defender.';
      }
      const trade = winningCaptureSequence(fenAfter, replyUci, replyPv);
      if (trade && !isEqualOrBetterRecapture(fenBefore, uci, replyUci)) {
        return explainAlso(`This allows the opponent to capture a ${trade} and win material after the follow-up trades.`);
      }
      const check = winningCheckContinuation(fenAfter, replyUci, replyPv);
      if (check) return explainAlso(`This permits the opponent to win material through a ${check.kind}.`);
      if (replyPv?.[0] === replyUci && bestUci && bestUci !== uci && winsThroughDelayedDiscovery(fenAfter, replyPv)) {
        const best = moveOnBoard(fenBefore, bestUci);
        const bestAllows = best && (bestPv?.[0] === bestUci
          ? winsThroughDelayedDiscovery(best.after, bestPv.slice(1))
          : winsThroughDelayedDiscovery(best.after, replyPv));
        if (best && !bestAllows) {
          return explainAlso('This allows the opponent to win material through an eventual discovered attack.');
        }
      }
      const fork = detectFork(fenAfter, replyUci);
      if (fork) return explainAlso(`This allows a fork on ${formatForkTargets(fork.pieces)}.`);
      const ps = detectPinOrSkewer(fenAfter, replyUci);
      const reply = fenAfter ? moveOnBoard(fenAfter, replyUci) : null;
      if (ps) {
        if (ps.kind === 'skewer' && exposesSkewer) {
          return explainAlso('This allows the opponent to win material through a skewer.');
        }
        const pinned = ps.kind === 'pin' && ps.back === 'king' && reply
          ? winningAbsolutePin(new Chess(reply.after), reply) : null;
        return pinned
          ? explainAlso(`This allows the opponent to win a ${pinned} by pinning a piece to the king.`)
          : `This allows a ${ps.kind} on the ${ps.front} and ${ps.back}.`;
      }
      if (reply?.piece === 'n' && !reply.captured && pawnForkWins(new Chess(reply.after), reply)) {
        return explainAlso('This allows the opponent to win a pawn through a fork.');
      }
      const disc = detectedDiscovery(fenAfter, replyUci);
      if (disc?.kind === 'check') return 'This allows a discovered check.';
      if (disc) {
        const opponent = me === 'w' ? 'b' : 'w';
        const line = replyPv?.[0] === replyUci
          ? pvNetMaterialChange(fenAfter, replyPv, opponent, { targetSq: disc.targetSq, sliderSq: disc.sliderSq, fenBefore })
          : null;
        return line?.settledTargetCapture && line.netDelta > 0
          ? `This allows the opponent to win a ${disc.target} through a discovered attack.`
          : `This allows a discovered attack on the ${disc.target}.`;
      }
      if (!isEqualOrBetterRecapture(fenBefore, uci, replyUci)) {
        const pinnedTarget = winsMaterialThroughPinnedPawn(fenAfter, replyUci);
        if (pinnedTarget) {
          const defender = pinnedTarget === 'p' ? 'pawn' : 'defender';
          return explainAlso(`This allows the opponent to win material because the ${defender} is pinned.`);
        }
        const abandonedProtection = freeCaptureAfterMovingDefender(fenBefore, uci, bestUci, replyUci);
        if (abandonedProtection) return explainAlso(abandonedProtection);
        const free = detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
        if (free) {
          const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
          if (abandoned) return `Moving the ${abandoned} leaves the ${free} undefended.`;
          if (detectIgnoredHangingPiece(fenBefore, uci, replyUci, me)) return explainAlso(`This ignores the threat on the ${free}.`);
          return explainAlso(`This leaves a ${free} hanging.`);
        }
      }
      if (replyWinningPinnedPressure(fenAfter, replyUci, replyPv)) {
        return explainAlso('This permits the opponent to win material by adding pressure to a pinned piece.');
      }
      const trapped = detectTrappedPiece(fenAfter, replyUci);
      if (trapped) return `This allows the ${trapped} to be trapped.`;
      const skewer = replyPv?.[0] === replyUci ? winningDelayedSkewer(fenAfter, replyPv) : null;
      if (skewer) return explainAlso(explainDelayedSkewer(skewer, 'This allows the opponent to win'));
      const laterFork = replyPv?.[0] === replyUci ? winningForkSequence(fenAfter, replyPv) : null;
      if (laterFork?.compensatedQueen) return explainAlso('This leads to losing a queen.');
      if (laterFork) return explainAlso(explainForkWin(laterFork, 'This allows the opponent to win'));
      if (passiveBishop) return explainAlso(bishopRetreat);
      const lost = replyPv?.[0] === replyUci ? detectLostPieceInPv(fenBefore, fenAfter, replyPv, me) : null;
      if (lost === 'the exchange' && san?.startsWith('R') && uci?.slice(2, 4) === replyUci.slice(2, 4)) {
        return explainAlso('This moves the rook to an unsafe square and loses the exchange.');
      }
      if (lost) {
        if (weakensKingShield(fenBefore, uci, me) && !weakensKingShield(fenBefore, bestUci, me)) {
          const alternative = detectAddedPressure(fenBefore, bestUci, { allowCapture: true });
          if (alternative && detectAddedPressure(fenBefore, uci)?.targetSq !== alternative.targetSq) {
            return WEAKENED_KING_SHIELD + ` The best option was to add an attacker against a ${alternative.piece}.`;
          }
        }
        return explainAlso(`This loses ${lost}.`);
      }
      if (detectMateThreat(fenAfter, replyUci)) return 'This allows a checkmate threat.';
      if (threatensFreePawn(fenAfter, replyUci, replyPv)) return explainAlso('This leads to losing a pawn.');
      const replyAct = explainReplyAction(fenBefore, fenAfter, uci, replyUci, me, replyPv);
      if (replyAct === 'This allows a strong check.' && bestUci && bestUci !== uci) {
        const target = detectPieceAttack(fenBefore, bestUci);
        if (target && target !== detectPieceAttack(fenBefore, uci)) {
          return replyAct + ` This misses an opportunity to threaten the ${target}.`;
        }
      }
      if (replyAct && replyAct !== 'This allows a strong check.') return replyAct;
      if (PUZZLER_MODE === 'fallback' && replyPv?.[0] === replyUci) {
        const pz = explainPuzzlerAllows(fenBefore, uci, replyPv);
        if (pz) return explainAlso(pz.text);
      }
      const fallback = replyAct || outcomeFallback(label, true, bestScore, playedScore, me);
      if (fallback === STRONG_REPLY_FALLBACK && bestUci !== uci) {
        const retreat = detectSavesPiece(fenBefore, bestUci, { allowLosingCaptures: true });
        if (retreat) return `The better move was to move a ${retreat} out of danger.`;
      }
      const offer = recommendedPieceOffer(fenBefore, uci, bestUci, bestScore, playedScore);
      return offer && (!replyAct || offer.capture) ? fallback + ' ' + offer.text : fallback;
    }
    return outcomeFallback(label, false, bestScore, playedScore, me);
  }

  // Green arrow: Miss, non-tactical Mistake, Inaccuracy -> explain `bestUci`
  if (label === 'miss' || label === 'mistake' || label === 'inaccuracy') {
    if (replyScore && 'mate' in replyScore && replyScore.mate > 0) {
      if (isBackRankMate(fenAfter, replyUci, replyScore, me)) return 'This allows a back-rank checkmate.';
      return replyScore.mate === 1 ? 'This allows checkmate in 1.' : `This allows checkmate in ${replyScore.mate}.`;
    }

    const replyFork = replyPv?.[0] === replyUci && forkFollowedByCapture(fenAfter, replyPv);
    if (replyFork && bestUci && bestUci !== uci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !forkFollowedByCapture(best.after, replyPv)
        && !(bestPv?.[0] === bestUci && forkFollowedByCapture(best.after, bestPv.slice(1)))) {
        const consequence = explainForkWin(replyFork, 'This allows the opponent to win');
        const explanation = addMissedOpportunity(consequence, { fenBefore, uci, bestUci, bestScore });
        if (explanation !== consequence) return explanation;
      }
    }
    const tempo = allowedTempo(fenBefore, fenAfter, bestUci, bestPv, replyUci, replyPv);
    const withTempo = (explanation) => tempo ? explanation + ' ' + tempo : explanation;
    // If both the played move and best move capture on the exact same square, explain recapturing with the right piece
    if (fenBefore && uci && bestUci && uci.slice(2, 4) === bestUci.slice(2, 4)) {
      try {
        const playedM = new Chess(fenBefore).move(toMoveObj(uci));
        const bestM = new Chess(fenBefore).move(toMoveObj(bestUci));
        if (playedM?.captured && bestM?.captured && playedM.piece !== bestM.piece) {
          return withTempo(`Capturing with the ${NAMES[bestM.piece]} was better.`);
        }
      } catch {}
    }
    const tactic = explainMissedTactic({ fenBefore, fenAfter, uci, bestUci, bestScore, bestPv, playedScore, replyUci, replyPv, me });
    if (tactic) return tactic;
    if (passiveBishop) return bishopRetreat;
    if (replyPv?.[0] === replyUci && bestPv?.[0] === bestUci && bestUci !== uci) {
      const overloaded = overloadAtCapture(fenAfter, replyUci);
      const best = overloaded && moveOnBoard(fenBefore, bestUci);
      if (best && !overloadAtCapture(best.after, replyUci) && !overloadInLine(best.after, bestPv.slice(1))) {
        return explainOverload(overloaded, 'This allows the opponent to win');
      }
    }
    if (ignoresRelativePin(fenBefore, uci, bestUci, replyUci)) return IGNORED_RELATIVE_PIN;
    const abandoned = freeCaptureAfterMovingDefender(fenBefore, uci, bestUci, replyUci, replyPv);
    if (abandoned) return abandoned;
    const ignoredPinned = label !== 'inaccuracy' && uci !== bestUci
      && ignoredPinnedCapture(fenAfter, replyUci, moveOnBoard(fenBefore, bestUci));
    if (ignoredPinned) return `That leaves a ${ignoredPinned} open to being captured.`;
    const pinned = replyPv?.[0] === replyUci && winningAbsolutePinInLine(fenAfter, replyPv);
    if (pinned && bestPv?.[0] === bestUci && bestUci !== uci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !winningAbsolutePinInLine(best.after, bestPv.slice(1))
        && !winningAbsolutePinInLine(best.after, replyPv)) {
        return `This permits the opponent to win a ${pinned} by pinning a piece to the king.`;
      }
    }
    // Distinguish a single winning continuation from a generally favorable position.
    const missedOnlyWin = label !== 'inaccuracy' && bestUci !== uci && bestScore?.cp >= WINNING_CP
      && Math.abs(secondScore?.cp) <= EQUAL_CP && Math.abs(playedScore?.cp) <= EQUAL_CP;
    const kingShield = weakensKingShield(fenBefore, uci, me) && !weakensKingShield(fenBefore, bestUci, me);
    const sameReplySquare = bestPv?.[0] === bestUci && bestPv?.[1]?.slice(2, 4) === replyUci?.slice(2, 4);
    const promotionBlocked = !sameReplySquare && /^[a-h]/.test(san ?? '')
      && allowsOccupationOfPromotionSquare(fenBefore, uci, replyUci);
    const action = explainBetterMoveAction({
      fenBefore, fenAfter, uci, bestUci, replyUci, bestScore, ply, me, prevUci, prevCaptured, missedOnlyWin, bestPv, replyPv,
      kingShield, promotionBlocked,
    });
    // The green arrow can point to a different piece while the danger is on the played square.
    if (uci && bestUci && uci.slice(0, 2) !== bestUci.slice(0, 2)
      && replyUci?.slice(2, 4) === uci.slice(2, 4) && san && !san.includes('x')) {
      const hanging = detectFreeCapture(fenAfter, replyUci, { allowTrade: false });
      if (hanging) {
        const danger = 'This move places the ' + hanging + ' on an unsafe square.';
        return action ? danger + ' ' + action : danger;
      }
    }
    const pressure = replyWinningPinnedPressure(fenAfter, replyUci, replyPv);
    if (pressure && fenBefore && bestUci) {
      const best = moveOnBoard(fenBefore, bestUci);
      if (best && !addsPressureToPinnedTarget(best.after, replyUci, pressure.targetSq)) {
        const reason = 'This permits the opponent to win material by adding pressure to a pinned piece.';
        return action ? action + ' ' + reason : reason;
      }
    }
    if (replyPv?.[0] === replyUci && bestPv?.[0] === bestUci) {
      const best = moveOnBoard(fenBefore, bestUci);
      for (const [motif, find] of [['skewer', winningSkewerAfterSetup], ['fork', winningForkSequence]]) {
        const found = motif === 'skewer' && action ? null : find(fenAfter, replyPv);
        if (found && best && found.gain > Math.max(find(best.after, bestPv.slice(1))?.gain ?? 0,
          find(best.after, replyPv)?.gain ?? 0)) {
          return motif === 'fork' ? explainForkWin(found, 'This allows the opponent to win')
            : explainDelayedSkewer(found, 'This allows the opponent to win');
        }
      }
    }
    let kingDanger = kingShield ? WEAKENED_KING_SHIELD : '';
    if (san?.startsWith('O-O') && castlesIntoAttack(fenBefore, uci, bestUci, replyUci)) {
      kingDanger = 'This castles into an attack, giving the opponent strong pressure on the king.';
    }
    if (action) {
      const recommendation = kingDanger ? kingDanger + ' ' + action : action;
      if (promotionBlocked) {
        return withTempo(recommendation + ' This permits the opponent to occupy the promotion square.');
      }
      return withTempo(recommendation);
    }
    if (tempo) return kingDanger ? kingDanger + ' ' + tempo : tempo;
    const transition = explainEvaluationTransition(bestScore, playedScore, me);
    if (transition && replyUci && replyPv?.[0] === replyUci
      && replyUci.slice(2, 4) === uci?.slice(2, 4)
      && equalCaptureSequence(moveOnBoard(fenBefore, uci), replyPv)) return transition;
    const proph = detectProphylaxis(fenBefore, fenAfter, uci, bestUci, replyUci, replyPv);
    if (proph) return proph;
    if (detectDefendsPiece(fenBefore, bestUci, { pawnOnly: true })
      && !detectDefendsPiece(fenBefore, uci, { pawnOnly: true })) return 'The better move was to defend a pawn that was under attack.';
    if (replyUci && detectFreeCapture(fenAfter, replyUci, { includePawns: true }) === 'pawn') {
      const played = fenBefore && uci ? (() => { try { return new Chess(fenBefore).move(toMoveObj(uci)); } catch { return null; } })() : null;
      const isPawnTradeRecap = Boolean(played?.captured && replyUci.slice(2, 4) === played.to);
      if (!isPawnTradeRecap) {
        const abandoned = detectAbandonedDefender(fenBefore, uci, replyUci, me);
        return abandoned ? `Moving the ${abandoned} leaves a pawn undefended.` : 'This leaves a pawn undefended.';
      }
    }
    return kingDanger || outcomeFallback(label, false, bestScore, playedScore, me);
  }

  // Positive moves (Best / Excellent / Good): concise factual description when something concrete occurred
  if (label === 'best' || label === 'excellent' || label === 'good') {
    if (perpetualCheck(fenAfter, replyUci, replyScore, replyPv)) return 'This can draw by repetition.';
    const note = explainPositiveMove({ ply, uci, fenBefore, fenAfter, playedScore, me, prevLabel, prevUci, prevCaptured, replyUci, replyPv });
    if (createsLadderThreat(fenBefore, fenAfter, me)) {
      return note ? note + ' ' + LADDER_THREAT : LADDER_THREAT;
    }
    return note;
  }
  return '';
}

