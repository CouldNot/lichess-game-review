export const blindAuditRegressions = [
  // t6r8O4q7, 32.Ba1
  {
    san: 'Ba1', label: 'inaccuracy', uci: 'c3a1',
    fenBefore: '6k1/p3b3/2r3p1/P2p3p/3PpP2/1rB1P2R/3K2P1/7R w - - 0 32',
    bestUci: 'h1c1', bestPv: ['h1c1', 'e7b4', 'f4f5', 'b3b2', 'd2e1', 'c6c3', 'c1c3', 'b4c3', 'e1f1', 'c3a5'],
    replyUci: 'e7b4', replyPv: ['e7b4', 'a1c3', 'c6c3', 'h1a1', 'b3b2', 'd2d1', 'c3c7', 'h3h1', 'b2d2'],
    bestScore: { cp: -547 },
    playedScore: { cp: -1745 },
    replyScore: { cp: 1745 },
    previousCaptures: [{ to: 'b3', captured: 'q' }],
  },
  // U56T8Cty, 11...Qb6+
  {
    san: 'Qb6+', label: 'miss', uci: 'd8b6',
    fenBefore: 'r1bqk2r/p4ppp/2p2n2/3p2B1/4P3/P4N2/1PP2KPP/RN1Q3R b kq - 0 11',
    bestUci: 'f6e4', bestPv: ['f6e4', 'f2g1', 'e4g5', 'd1d4', 'g5e6', 'd4f2', 'a8b8'],
    replyUci: 'd1d4', replyPv: ['d1d4', 'b6d4', 'f3d4', 'f6e4', 'f2e3', 'e4g5', 'd4c6', 'e8d7', 'c6d4'],
    bestScore: { cp: 408 },
    playedScore: { cp: 40 },
    replyScore: { cp: -40 },
    previousCaptures: [{ to: 'e4', captured: 'p' }],
  },
  // HxKTzd3K, 26.Nxd5
  {
    san: 'Nxd5', label: 'best', uci: 'c3d5',
    fenBefore: '2b1r1k1/1p3p2/r4qnp/p2p2p1/PbN1P3/1QN3P1/1P4BP/2RR2K1 w - - 0 26',
    bestUci: 'c3d5', bestPv: ['c3d5', 'f6e6', 'd5c7', 'e6e7', 'c7a6', 'b7a6', 'g1h1', 'c8g4', 'd1f1', 'g4e6'],
    replyUci: 'f6e6', replyPv: ['f6e6', 'd5c7', 'e6e7', 'c7a6', 'b7a6', 'c4e3', 'e7a7'],
    bestScore: { cp: 236 },
    playedScore: { cp: 213 },
    replyScore: { cp: -213 },
    previousCaptures: [{ to: 'd5', captured: 'p' }],
  },
  // FdJpGUaI, 12.fxe5
  {
    san: 'fxe5', label: 'best', uci: 'f4e5',
    fenBefore: 'r1bq1rk1/2p2ppp/4pn2/pp1pn3/1P1P1P2/P1NB4/2P2PPP/R2Q1RK1 w - - 0 12',
    bestUci: 'f4e5', bestPv: ['f4e5', 'f6d7'],
    replyUci: 'f6d7', replyPv: ['f6d7', 'c3b5', 'c8a6', 'd1e2', 'd7b6', 'f1b1', 'b6a4', 'e2d2', 'c7c6'],
    bestScore: { cp: 157 },
    playedScore: { cp: 184 },
    replyScore: { cp: -184 },
    previousCaptures: [{ to: 'e5', captured: 'n' }],
  },
  // 434K3zwF, 40...Rf1+
  {
    san: 'Rf1+', label: 'blunder', uci: 'f2f1',
    fenBefore: '8/8/1B1p4/3Pb1k1/1PP1p3/1B1nN2R/5r2/7K b - - 0 40',
    bestUci: 'f2b2', bestPv: ['f2b2', 'b3c2', 'd3f2', 'h1g2', 'f2h3', 'g2h3', 'b2b4', 'c4c5', 'd6c5', 'b6c5'],
    replyUci: 'e3f1', replyPv: ['e3f1', 'd3b4', 'b3d1', 'b4d3', 'd1h5', 'e5c3', 'b6e3', 'g5f6'],
    bestScore: { cp: -19 },
    playedScore: { cp: -769 },
    replyScore: { cp: 769 },
    previousCaptures: [{ to: 'h3', captured: 'b' }],
  },
  // L3HDK8RK, 37...Nf6
  {
    san: 'Nf6', label: 'good', uci: 'h7f6',
    fenBefore: '8/ppk3pn/6p1/1PPR4/P2N2PP/2r2PK1/8/8 b - - 1 37',
    fenAfter: '8/ppk3p1/5np1/1PPR4/P2N2PP/2r2PK1/8/8 w - - 2 38',
    bestUci: 'c3e3', bestPv: ['c3e3', 'd5d6', 'h7f8', 'a4a5', 'e3e7', 'a5a6', 'f8d7', 'd6e6', 'e7e6', 'd4e6'],
    replyUci: 'd4e6', replyPv: ['d4e6', 'c7c8', 'd5d8'],
    bestScore: { cp: -577 },
    playedScore: { mate: -2 },
    replyScore: { mate: 2 },
  },
  // vrAYrKGv, 6.d4
  {
    san: 'd4', label: 'inaccuracy', uci: 'd2d4',
    fenBefore: 'rnbq1rk1/ppp2ppp/3p1n2/2b5/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQ - 4 6',
    bestUci: 'd2d3', bestPv: ['d2d3', 'd6d5'],
    replyUci: 'c5b4', replyPv: ['c5b4', 'f1d3'],
    bestScore: { cp: 168 },
    playedScore: { cp: 79 },
    replyScore: { cp: -79 },
  },
];
