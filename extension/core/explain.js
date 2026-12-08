// Public entry point for coaching copy and chess helpers used by game review.
export { explainMove, explainMoveDebug } from './coach/index.js';
export {
  detectFork, detectPinOrSkewer, exposesPieceToWinningSkewer, detectDiscoveredAttack,
  detectFreeCapture, exposesQueenToFreeCapture, detectTrappedPiece, exposesQueenToDiscoveredAttack,
} from './explain/tactics.js';
export {
  coordinatesBeforeEqualTrade, pressuresPinnedPiece, blocksAttackOn,
} from './explain/positional.js';
