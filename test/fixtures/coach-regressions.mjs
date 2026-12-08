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

// The two endgame and mate-threat lines are from lichess.org/game/j53KZga5.
export const refinementRegressions = {
  'exchange-loss': {
    fenBefore: '6k1/8/8/3p4/4b3/8/4R3/6K1 w - - 0 1',
    ply: 1, label: 'mistake', san: 'Rxe4', uci: 'e2e4',
    bestUci: 'e2e1', bestScore: { cp: 0 }, playedScore: { cp: -220 },
    replyUci: 'd5e4', replyPv: ['d5e4'],
  },
  'j53KZga5-promotion': {
    fenBefore: '3R4/p7/8/PP4p1/3bk3/7P/3p4/5K2 w - - 3 50',
    ply: 99, label: 'blunder', san: 'Re8+', uci: 'd8e8',
    bestUci: 'f1e2', bestPv: ['f1e2', 'd4e3', 'd8d7', 'e4f4'],
    bestScore: { cp: 621 }, playedScore: { cp: -721 }, replyScore: { cp: 721 },
    replyUci: 'e4d3', replyPv: ['e4d3', 'e8e1', 'd2e1q', 'f1e1', 'd4c3', 'e1f2', 'c3a5'],
  },
  'j53KZga5-mate-threat': {
    fenBefore: '6k1/pp4p1/2p5/7p/P2q1b2/5P1P/1P4Q1/4R2K b - - 1 28',
    ply: 56, label: 'mistake', san: 'h4', uci: 'h5h4',
    bestUci: 'd4d7', bestPv: ['d4d7', 'g2f1', 'b7b5', 'a4b5'],
    bestScore: { cp: -150 }, playedScore: { cp: -504 }, replyScore: { cp: 504 },
    replyUci: 'g2g6', replyPv: ['g2g6', 'f4d6', 'e1e8', 'd6f8', 'g6e6'],
  },
};

export const nuanceRegressions = {
  'jnlGhUHM-king-shelter': {
    label: 'mistake', ply: 21, san: 'Kb1', uci: 'c1b1',
    fenBefore: 'r2q1rk1/pp2npbp/3pb1p1/2p1p3/3nPP2/2PPBN2/PP1QN1PP/2KR1B1R w - - 1 11',
    bestUci: 'f4e5', bestPv: ['f4e5', 'd4e2', 'f1e2', 'e6a2', 'd2c2', 'a2e6'],
    bestScore: { cp: -41 }, playedScore: { cp: -108 }, replyScore: { cp: 108 },
    replyUci: 'e6a2', replyPv: ['e6a2', 'b1a2', 'd8a5', 'a2b1', 'd4b3', 'd2e1', 'a5a1'],
  },
  '188833007120-pawn-break': {
    label: 'mistake', ply: 42, san: 'O-O-O', uci: 'e8c8',
    fenBefore: 'r3k2r/pp3p2/2pp2p1/5nRp/2PP1P2/P1B1P3/1P2KP1P/R7 b kq - 1 21',
    bestUci: 'd6d5', bestPv: ['d6d5', 'e2d3'], bestScore: { cp: -162 }, playedScore: { cp: -339 },
    replyUci: 'd4d5', replyPv: ['d4d5', 'h8e8', 'e2d3', 'f5e7', 'e3e4', 'b7b5', 'b2b3'],
  },
  '188707428812-paid-pin': {
    label: 'blunder', ply: 15, san: 'Bd3', uci: 'f1d3',
    fenBefore: 'r1bqkb1r/pp1p1ppp/n1p5/4P3/8/2Q2N2/PPP2PPP/R1B1KB1R w KQkq - 1 8',
    bestUci: 'f1a6', bestPv: ['f1a6', 'd8b6', 'e1g1', 'b7a6', 'c1e3', 'b6b4', 'c3d3', 'f8e7'],
    bestScore: { cp: 205 }, playedScore: { cp: -547 },
    replyUci: 'f8b4', replyPv: ['f8b4', 'c1d2', 'b4c3', 'd2c3', 'a6c5', 'e1c1', 'c5d3'],
  },
};

export const polishRegressions = {
  'BJAZEaut-king-hunt': {
    label: 'blunder', ply: 53, san: 'Qa5', uci: 'a3a5',
    fenBefore: '4r1k1/p1p2pp1/1r1p3p/4n3/2b1P3/Q1N5/PPPq4/1K1BR2R w - - 6 27',
    replyUci: 'b6b2', replyPv: ['b6b2', 'b1b2', 'e8b8', 'b2a3', 'd2c1', 'a3a4', 'e5c6', 'e1e2', 'c6a5'],
  },
  'BJAZEaut-added-attacker': {
    label: 'best', ply: 48, san: 'Bc4', uci: 'e6c4',
    fenBefore: '1r2r1k1/p1p2pp1/3pb2p/4n3/4P3/Q1N1q3/PPP1B3/1K4RR b - - 1 24',
    replyUci: 'e2d1', replyPv: ['e2d1', 'b8b6', 'g1e1', 'e3d2', 'a3a5', 'e8b8', 'b2b3', 'e5d3', 'e1e2'],
  },
  '185892319584-exchange-passer': {
    label: 'blunder', ply: 30, san: 'Na6', uci: 'b4a6',
    fenBefore: '2kr1b1r/pp2q2p/2p2p2/3Pp3/1nB3bP/P1N2NP1/1PP1QP2/R3R1K1 b - - 0 15',
    bestUci: 'b4d5', bestPv: ['b4d5', 'c4d5', 'd8d5', 'c3d5', 'c6d5', 'e2d3'],
    bestScore: { cp: -93 }, playedScore: { cp: -556 },
    replyUci: 'c4a6', replyPv: ['c4a6', 'b7a6', 'd5c6', 'c8b8', 'a1d1', 'e7c7'],
  },
  '1017485798-exchange-pawn': {
    label: 'mistake', ply: 35, san: 'Rf1', uci: 'e1f1',
    fenBefore: 'r4rk1/p1p2ppp/2p5/8/3P2Q1/4p1N1/PPP1KPq1/R3R3 w - - 0 18',
    bestUci: 'g4f3', bestPv: ['g4f3', 'g2f3', 'e2f3', 'e3f2', 'f3f2', 'a8e8'],
    bestScore: { cp: 363 }, playedScore: { cp: 73 },
    replyUci: 'a8e8', replyPv: ['a8e8', 'g4f4'],
  },
  '187969039324-ephemeral-doubled-pawns': {
    label: 'miss', ply: 57, san: 'cxb5', uci: 'c4b5',
    fenBefore: 'r1b5/1kp1b1Q1/p2q4/1p2N3/1nP2P2/7P/PP4P1/4RRK1 w - - 1 29',
    bestUci: 'g7h7', bestPv: ['g7h7', 'd6d4', 'g1h2', 'e7c5', 'a2a3', 'b4c6'],
    bestScore: { cp: 269 }, playedScore: { cp: 96 },
    replyUci: 'a6b5', replyPv: ['a6b5', 'a2a3', 'b4d5', 'g7g3', 'c8e6', 'g3f3'],
  },
};

export const attributionRegressions = {
  'BJAZEaut-bishop-development': {
    label: 'good', ply: 22, san: 'Be6', uci: 'c8e6',
    fenBefore: 'r1b2rk1/ppp2ppp/3p1n2/8/4P2q/2N1QP2/PPP2P1P/2KR1BR1 b - - 1 11',
    replyPv: ['f3f4', 'f6g4', 'e3d4', 'h4f6', 'd4b4', 'f6f4'],
  },
  'BJAZEaut-pawn-attack': {
    label: 'excellent', ply: 42, san: 'b4', uci: 'b5b4',
    fenBefore: 'r3r1k1/p1p2ppp/3pb3/Qp2n3/4P3/2N1q3/PPP1B3/1K1R3R b - - 1 21',
    replyPv: ['a5b4', 'a8b8', 'b4a3', 'h7h6', 'd1g1', 'e6c4', 'e2d1', 'b8b6'],
  },
};
