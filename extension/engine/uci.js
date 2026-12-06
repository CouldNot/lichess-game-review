// UCI helpers shared by the browser pool and the Node test engine.
import { ENGINE } from '../core/config.js';

/** Commands for one deterministic search: cleared hash, fixed nodes. */
export function searchCommands(fen, nodes = ENGINE.nodes) {
  return ['ucinewgame', `position fen ${fen}`, `go nodes ${nodes}`];
}

export function setupCommands(hashMb = ENGINE.hashMb) {
  return [
    `setoption name Hash value ${hashMb}`,
    `setoption name MultiPV value ${ENGINE.multiPv}`,
    'setoption name Threads value 1',
  ];
}

/** Collects the latest info line per multipv index; call finish() on "bestmove". */
export function createCollector() {
  const lines = [];
  return {
    feed(line) {
      const m = line.match(/^info .*\bmultipv (\d+) .*\bscore (cp|mate) (-?\d+).*? pv (.+)$/);
      if (!m) return;
      const idx = Number(m[1]) - 1;
      const pv = m[4].trim().split(/\s+/);
      lines[idx] = { uci: pv[0], score: m[2] === 'cp' ? { cp: Number(m[3]) } : { mate: Number(m[3]) }, pv };
    },
    finish() { return lines.filter(Boolean); },
  };
}
