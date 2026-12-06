// UCI helpers shared by the browser pool and the Node test engine.
import { ENGINE } from '../core/config.js';

/** Commands for one deterministic search: cleared hash, fixed nodes. */
export function searchCommands(fen) {
  return ['ucinewgame', `position fen ${fen}`, `go nodes ${ENGINE.nodes}`];
}

export function setupCommands() {
  return [
    `setoption name Hash value ${ENGINE.hashMb}`,
    `setoption name MultiPV value ${ENGINE.multiPv}`,
    'setoption name Threads value 1',
  ];
}

/** Collects the latest info line per multipv index; call finish() on "bestmove". */
export function createCollector() {
  const lines = [];
  return {
    feed(line) {
      const m = line.match(/^info .*\bmultipv (\d+) .*\bscore (cp|mate) (-?\d+).*? pv (\S+)/);
      if (!m) return;
      const idx = Number(m[1]) - 1;
      lines[idx] = { uci: m[4], score: m[2] === 'cp' ? { cp: Number(m[3]) } : { mate: Number(m[3]) } };
    },
    finish() { return lines.filter(Boolean); },
  };
}
