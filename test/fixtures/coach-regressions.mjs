export const coachRegressions = {
  'q4m0Mof9': {
      ply: 40, label: 'blunder', san: 'Qd7', uci: 'e7d7', color: 'black', tacticalError: true,
      fenBefore: 'r2k2nr/p3q1bp/6P1/2pQ4/1p1P2P1/3B4/PP2N3/RNB1K2b b Q - 2 20', fenAfter: 'r2k2nr/p2q2bp/6P1/2pQ4/1p1P2P1/3B4/PP2N3/RNB1K2b w Q - 3 21', bestUci: 'h1d5', bestScore: { cp: 1164 },
      bestPv: ['h1d5', 'g6h7', 'e7h4', 'e1d1', 'h8h7', 'c1f4', 'a8c8', 'b1d2', 'h4h1', 'd1c2', 'c5d4', 'e2c3', 'h1a1'],
      playedScore: { cp: -540 }, replyUci: 'd5h1', replyScore: { cp: 540 },
      replyPv: ['d5h1', 'a8c8', 'g6h7', 'g8f6', 'd3f5', 'd7c6', 'h1c6', 'c8c6', 'c1g5', 'd8c7', 'g5f4', 'd7d8', 'b1d2', 'h8e8'],
  },
  'R16rkCEB': {
    ply: 17, label: 'mistake', san: 'h3', uci: 'h2h3', color: 'white',
    keyMoment: true, tacticalError: true,
    fenBefore: '2kr2nr/1pp1qppp/p1nb4/8/4P1b1/2N2N2/PPP1BPPP/R1BQ1RK1 w - - 2 9', bestUci: 'c1g5', bestScore: { cp: 0 }, bestPv: ['c1g5', 'f7f6', 'g5e3'],
    playedScore: { cp: -130 }, replyUci: 'g4f3', replyScore: { cp: 130 },
    replyPv: ['g4f3', 'e2f3', 'd6h2', 'g1h2', 'd8d1', 'f1d1'],
  },
  '188337882948': {
    ply: 102, label: 'blunder', san: 'Kd4', uci: 'e3d4', color: 'black',
    keyMoment: true, tacticalError: true,
    fenBefore: '8/P7/8/3b1R1p/2p3p1/4kpP1/1PP1r3/3K4 b - - 2 51',
    fenAfter: '8/P7/8/3b1R1p/2pk2p1/5pP1/1PP1r3/3K4 w - - 3 52',
    bestUci: 'e2e8', bestScore: { cp: -200 }, bestPv: ['e2e8', 'f5h5', 'e8a8'],
    playedScore: { cp: -900 }, replyUci: 'f5d5', replyScore: { cp: 900 },
    replyPv: ['f5d5', 'd4d5', 'a7a8q', 'd5c5', 'a8a5', 'c5d6'],
  },
  'king-shield': {
    ply: 39, label: 'blunder', san: 'f4', uci: 'f2f4', color: 'white',
    keyMoment: true, tacticalError: true,
    fenBefore: 'r3r1k1/ppq2pp1/2p5/4b2p/P3p3/2P1B2P/1P1Q1PP1/R3R1K1 w - - 0 20', fenAfter: 'r3r1k1/ppq2pp1/2p5/4b2p/P3pP2/2P1B2P/1P1Q2P1/R3R1K1 b - f3 0 20', bestUci: 'd2e2', bestScore: { cp: -50 }, bestPv: ['d2e2'],
    playedScore: { cp: -520 }, replyUci: 'e4f3', replyScore: { cp: 520 },
    replyPv: ['e4f3', 'g2f3', 'a8d8', 'd2c2', 'e5g3', 'e3f2', 'e8e1', 'a1e1'],
  },
};
