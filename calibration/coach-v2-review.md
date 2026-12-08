# Coach v2 quality review

The corpus contains 84 cached games. The sample contains 50 moves, including 14 from 3 games with both players rated 1800–2100 and four fixed regressions.
The same labels, positions and cached engine branches feed both coaches. The sample is stratified by rating, label and game, independently of either coach’s output.

| Check | v1 | v2 |
| --- | ---: | ---: |
| Generic copy on all cached errors | 7.6% (111/1453) | 7.0% (102/1453) |
| Generic copy on sampled errors | 9.8% (4/41) | 4.9% (2/41) |
| Subjective mean (point / depth / tone, 50 paired reviews) | 3.34 / 3.14 / 4.08 | 3.78 / 3.58 / 4.30 |
| Truth audit findings on 84 games / 6,401 plies | 12 | 0 |

Rubric scores were assigned by an AI reviewer reading the positions, recorded continuations and copy. They reflect a subjective review of this sample. See the separate truth audit for mechanical claims.

- **Point** · 1 gives the wrong reason, 3 names a relevant feature, 5 identifies the decisive chess point.
- **Depth** · 1 is generic, 3 gives one concrete reason, 5 connects cause and consequence or explains both sides of a major contrast.
- **Tone** · 1 is awkward or misleading, 3 is serviceable, 5 is concise and natural coaching English.
- **Vagueness** is the share of errors with generic evaluation or “stronger move” boilerplate. This metric applies to Blunder, Mistake, Miss and Inaccuracy.

## Side-by-side review

| Move | Evaluation (mover POV) | v1 | v2 | Point / depth / tone |
| --- | --- | --- | --- | --- |
| [20...Qd7](#q4m0Mof9-40) · blunder | +11.64 → -5.40 (drop 17.04) | This leaves the bishop hanging. This misses an opportunity to capture a free queen. | This ignores the threat on the bishop. This misses a chance to capture a free queen. | 5 / 5 / 5 → 5 / 5 / 5 |
| [9.h3](#R16rkCEB-17) · mistake | +0.00 → -1.30 (drop 1.30) | The game was close to equal, but now Black has the advantage. | This allows the opponent to win the queen for a rook with a discovered attack. | 1 / 1 / 4 → 5 / 5 / 5 |
| [51...Kd4](#188337882948-102) · blunder | -2.00 → -9.00 (drop 7.00) | This allows the opponent to lure the king onto a vulnerable square. | This allows the opponent to promote a pawn to a queen with check. | 2 / 2 / 4 → 5 / 4 / 5 |
| [20.f4](#king-shield-39) · blunder | -0.50 → -5.20 (drop 4.70) | The game was close to equal, but now White is in a losing position. | This lets an en passant capture break up the kingside pawn shield. The opponent’s bishop gains a diagonal into the king’s shelter. | 1 / 1 / 4 → 5 / 5 / 5 |
| [19...Nc5](#188788905382-38) · inaccuracy | -3.68 → -5.19 (drop 1.51) | Attacking the queen was better. | There was a stronger move available. | 3 / 3 / 4 → 1 / 1 / 2 |
| [10.Qf2](#188337882948-19) · inaccuracy | +1.12 → +0.38 (drop 0.74) | Developing the bishop was better. | The better line follows up by castling. | 3 / 3 / 4 → 3 / 3 / 4 |
| [34...Kg5](#187579112906-68) · blunder | -0.69 → -7.77 (drop 7.08) | Moving the king leaves a pawn undefended. | Moving the king lets the opponent win the pawn. | 4 / 3 / 5 → 4 / 4 / 4 |
| [17...c4](#188788905382-34) · mistake | -2.52 → -4.10 (drop 1.58) | Centralizing the rook was better. This allows the opponent to win a tempo by threatening a queen. | This allows the opponent to win a pawn. | 3 / 4 / 4 → 3 / 2 / 4 |
| [10...e5](#188337882948-20) · inaccuracy | -0.38 → -0.92 (drop 0.54) | A slightly more accurate move was available. | There was a stronger move available. | 1 / 1 / 4 → 1 / 1 / 4 |
| [33.Qg4+](#187579112906-65) · blunder | +4.53 → +0.00 (drop 4.53) | White lost their winning advantage and now the game is close to equal. The better move was to leave a rook en prise. | This allows the opponent to win a knight. | 3 / 4 / 4 → 3 / 3 / 4 |
| [14...exd5](#188788905382-28) · inaccuracy | -0.76 → -1.67 (drop 0.91) | Capturing with the knight was better. | This lets the opponent attack the bishop with the bishop. | 3 / 3 / 4 → 3 / 2 / 5 |
| [8...Bh5](#188337882948-16) · inaccuracy | -0.33 → -1.26 (drop 0.93) | The best option was to move a bishop to safety. | This lets the opponent attack the bishop with the pawn. | 4 / 3 / 4 → 3 / 3 / 4 |
| [40.Ke2](#187579112906-79) · miss | +8.11 → -0.46 (drop 8.57) | Giving check was better. | The better line would use a series of checks to win a queen for a knight. | 3 / 3 / 4 → 5 / 5 / 5 |
| [12...Qc7](#188788905382-24) · mistake | -0.01 → -1.15 (drop 1.14) | Capturing the pawn was better. | This allows the opponent to win the pawn with a fork on the queen and pawn. | 3 / 3 / 3 → 4 / 5 / 5 |
| [7.Bd3](#188337882948-13) · inaccuracy | +0.60 → +0.07 (drop 0.53) | Kicking the knight with a pawn was better. | The better move would drive the knight away with a pawn. | 4 / 3 / 4 → 4 / 3 / 4 |
| [39...Kh5](#187579112906-78) · mistake | +2.12 → -8.11 (drop 10.23) | This misses a free pawn. | The opponent can use a series of checks to win a queen for a knight. | 2 / 2 / 4 → 5 / 5 / 5 |
| [9.Bxe4](#187579112906-17) · miss | +4.94 → -0.54 (drop 5.48) | This misses an opportunity to remove the knight defending the bishop. | This misses a chance to remove the defender and win the bishop. This lets the opponent take the bishop for free. | 4 / 4 / 4 → 4 / 5 / 5 |
| [28...Qf6](#188788905382-56) · mistake | -6.92 → M-3 | This allows checkmate in 3. | This allows mate in 3. | 4 / 4 / 5 → 4 / 4 / 5 |
| [34...Kd7](#269834620-68) · blunder | -0.45 → -4.30 (drop 3.85) | This loses a knight. | The opponent can use a series of checks to win a knight. | 4 / 3 / 4 → 5 / 4 / 5 |
| [16...O-O](#188706407544-32) · blunder | +1.75 → -5.13 (drop 6.88) | This allows the opponent to capture a pawn and win material after the follow-up trades. This misses an opportunity to capture a free knight. | This allows the opponent to win material by taking the pawn. | 4 / 5 / 4 → 3 / 3 / 4 |
| [16.Ne4](#187575809180-31) · blunder | -1.57 → -5.26 (drop 3.69) | This allows the opponent to win material because the defender is pinned. | This allows the opponent to win the queen with a fork on the knight and queen. | 3 / 3 / 4 → 4 / 5 / 4 |
| [25.Bxf7](#147393912194-49) · blunder | M+2 → -2.72 | This leaves the bishop hanging. This misses an opportunity to force eventual checkmate. | This misses mate in 2. This lets the opponent take the bishop for free. | 4 / 5 / 4 → 4 / 5 / 5 |
| [41.Qxh5](#2408094012-81) · blunder | +0.27 → -6.99 (drop 7.26) | This allows a fork on the king and queen. | This allows the opponent to win the queen with a fork on the king and queen. | 4 / 4 / 5 → 5 / 4 / 5 |
| [34.Qxe7](#187969039324-67) · blunder | +0.64 → M-1 | This allows checkmate in 1. | This allows mate in one. | 4 / 4 / 5 → 4 / 4 / 5 |
| [8.Bd3](#188707428812-15) · blunder | +2.05 → -5.47 (drop 7.52) | This allows the queen to be trapped. | This allows the opponent to win the queen by pinning it to the king. | 3 / 3 / 4 → 4 / 5 / 4 |
| [33.Bb3](#205648006-65) · mistake | -4.48 → -10.03 (drop 5.55) | This loses a queen. | This allows the opponent to win a queen and a pawn for a bishop. | 4 / 3 / 4 → 5 / 5 / 5 |
| [17.f4](#eacfe2c7-f23f-11f1-a361-a8d58a01000f-33) · mistake | +2.57 → +1.36 (drop 1.21) | Advancing the pawns in front of the king can compromise the king’s safety. Activating the knight was better. | This weakens the kingside pawn shield. | 3 / 4 / 4 → 3 / 3 / 4 |
| [21...O-O-O](#188833007120-42) · mistake | -1.62 → -3.39 (drop 1.77) | This allows a discovered attack on the rook. | The better move would occupy the center. | 4 / 3 / 4 → 2 / 3 / 3 |
| [2...c5](#188989444306-4) · mistake | +0.39 → -0.95 (drop 1.34) | This loses a pawn. This misses an opportunity to capture a free pawn. | This gives away a free pawn. | 4 / 4 / 4 → 4 / 3 / 4 |
| [24.Qxa6](#1014174102-47) · mistake | +5.10 → +0.00 (drop 5.10) | This allows the opponent to win a bishop through an eventual fork. | The better move would gain time by attacking the queen. | 4 / 4 / 5 → 3 / 4 / 4 |
| [6.Nxe5+](#937458911-11) · mistake | +2.02 → -0.28 (drop 2.30) | This misses a fork on the knight and bishop. | This misses a chance to win a knight and a pawn. | 4 / 3 / 4 → 4 / 4 / 4 |
| [6...c5](#188707835498-12) · miss | -0.20 → -1.22 (drop 1.02) | Giving check was better. | The better line follows up by castling. | 3 / 3 / 4 → 3 / 3 / 4 |
| [15.Qg3](#188980541892-29) · miss | +0.69 → -0.48 (drop 1.17) | Trading queens was better. | The better move would threaten mate in one. | 3 / 3 / 4 → 4 / 4 / 4 |
| [40.Qe2+](#188963880956-79) · miss | M+2 → +4.72 | This misses forced checkmate. | This misses mate in 2. | 4 / 4 / 5 → 5 / 4 / 5 |
| [12.Qd2](#188968922968-23) · miss | +3.68 → +1.88 (drop 1.80) | Simplifying the position was better. | The better move would trade the bishop without losing material. | 3 / 3 / 4 → 4 / 3 / 4 |
| [45...Ra3](#188701659062-90) · miss | M+8 → +5.11 | This misses forced checkmate. | This misses mate in 8. | 4 / 4 / 5 → 5 / 4 / 5 |
| [31.Qxe4+](#188601538588-61) · inaccuracy | +15.27 → +6.02 (drop 9.25) | This misses an opportunity to win a rook through an eventual fork. | The better move would keep the king under attack with a series of checks. | 4 / 3 / 4 → 4 / 3 / 4 |
| [20.f4](#188839030312-39) · inaccuracy | -1.98 → -2.66 (drop 0.68) | Advancing the pawns in front of the king can compromise the king’s safety. | This weakens the kingside pawn shield. | 3 / 3 / 4 → 3 / 3 / 4 |
| [33.Qd3](#188957302926-65) · inaccuracy | +1.50 → +0.93 (drop 0.57) | Activating the bishop was better. | This allows the opponent to win the pawn by pinning it to the king. | 3 / 3 / 4 → 4 / 4 / 4 |
| [27.Ke1](#632391629-53) · inaccuracy | +0.20 → -0.31 (drop 0.51) | Pushing the passed pawn was better. | The better move would advance the passed pawn. | 4 / 3 / 4 → 4 / 3 / 4 |
| [31...d4](#188955221636-62) · inaccuracy | -3.15 → -4.17 (drop 1.02) | Activating the king was better. | The better move would bring the king toward the center. | 3 / 3 / 4 → 4 / 3 / 4 |
| [25.Rb8+](#186760114194-49) · brilliant | +7.57 → +7.91 (drop -0.34) | Brilliant rook sacrifice! | This offers the rook as a sound sacrifice. This pulls the bishop away from its defense of the queen. | 4 / 3 / 4 → 5 / 5 / 5 |
| [15.Bd2](#4141809869-29) · brilliant | +8.16 → +8.26 (drop -0.10) | This blocks the check. | This protects the threatened rook. | 3 / 3 / 4 → 3 / 3 / 4 |
| [16...Bxh3](#188556186124-32) · brilliant | +1.54 → +2.03 (drop -0.49) | Brilliant bishop sacrifice! | This offers the bishop as a sound sacrifice. This wins a rook and a pawn for a bishop. | 4 / 3 / 4 → 4 / 4 / 4 |
| [21.Be6+](#188601245658-41) · great | +6.36 → +6.81 (drop -0.45) | Great fork on the king and queen! | This uses the bishop to attack the queen. | 3 / 3 / 4 → 3 / 3 / 4 |
| [25...Rxf5](#188955992070-50) · great | -0.65 → -0.46 (drop -0.19) | This is an equal trade. | This trades the rook without losing material. | 4 / 3 / 4 → 4 / 3 / 4 |
| [15...Rg8](#188975339656-30) · great | -1.18 → -1.00 (drop -0.18) | This saves the rook. | This moves the threatened rook to safety. | 4 / 3 / 4 → 4 / 3 / 4 |
| [21...Qxe2](#188989652876-42) · best | -2.34 → -2.57 (drop 0.23) | This is an equal trade. | This trades the queen without losing material. | 4 / 3 / 4 → 4 / 3 / 4 |
| [25.Bg3](#872633723-49) · best | +0.59 → +0.79 (drop -0.20) |  | The engine favors this move. | 1 / 1 / 1 → 1 / 1 / 4 |
| [45.Qe2](#187938746770-89) · best | +5.58 → +5.59 (drop -0.01) | This defends the attacked pawn. | This protects the threatened pawn. | 4 / 3 / 4 → 4 / 3 / 4 |

## Lines and candidate facts

<a id="q4m0Mof9-40"></a>

### 20...Qd7 · q4m0Mof9

- regression · +11.64 → -5.40 (drop 17.04)
- Best PV · Bxd5 gxh7 Qh4+ Kd1 Rxh7 Bf4 Rc8 Nd2 Qh1+ Kc2 cxd4+ Nc3 Qxa1 (`h1d5 g6h7 e7h4 e1d1 h8h7 c1f4 a8c8 b1d2 h4h1 d1c2 c5d4 e2c3 h1a1`)
- Reply PV · Qxh1 Rc8 gxh7 Nf6 Bf5 Qc6 Qxc6 Rxc6 Bg5 Kc7 Bf4+ (`d5h1 a8c8 g6h7 g8f6 d3f5 d7c6 h1c6 c8c6 c1g5 d8c7 g5f4 d7d8 b1d2 h8e8`)
- FEN · `r2k2nr/p3q1bp/6P1/2pQ4/1p1P2P1/3B4/PP2N3/RNB1K2b b Q - 2 20`
- Review · Both versions identify the bishop that White can take and the much larger queen capture Black passes up.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | free_capture (secondary) | misses | queen | h1, d5 | 9 | 0 | 156 |
| 2 | material_gain | misses | queen | h1, d5 | 9 | 0 | 138 |
| 3 | ignored_hanging_threat (primary) | allows | bishop | h1, d5 | 3 | 1 | 120 |
| 4 | free_capture (secondary) | allows | bishop | d5, h1 | 3 | 1 | 112 |
| 5 | material_gain | allows | bishop | d5, h1 | 4 | 1 | 98 |

<a id="R16rkCEB-17"></a>

### 9.h3 · R16rkCEB

- regression · +0.00 → -1.30 (drop 1.30)
- Best PV · Bg5 f6 Be3 (`c1g5 f7f6 g5e3`)
- Reply PV · Bxf3 Bxf3 Bh2+ Kxh2 Rxd1 Rxd1 (`g4f3 e2f3 d6h2 g1h2 d8d1 f1d1`)
- FEN · `2kr2nr/1pp1qppp/p1nb4/8/4P1b1/2N2N2/PPP1BPPP/R1BQ1RK1 w - - 2 9`
- Review · The reply opens the rook’s line against the queen. After the bishop check, White recovers only the rook for the queen.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | discovered_attack (primary) | allows | rook, queen | d8, d6, d1 | 1 | 3 | 123 |
| 2 | weakens_king_shield | played | pawn, king | g1, h2, h3 | 0 | 0 | 87 |
| 3 | material_gain | allows | queen | d8, d1 | 1 | 5 | 87 |
| 4 | opens_king_line | played | bishop, king | h2, g1 | 0 | 3 | 85 |
| 5 | attacks_piece | misses | bishop, queen | c1, g5, e7 | 0 | 0 | 56 |

<a id="188337882948-102"></a>

### 51...Kd4 · 188337882948

- regression · -2.00 → -9.00 (drop 7.00)
- Best PV · unavailable (`e2e8 f5h5 e8a8`)
- Reply PV · Rxd5+ Kxd5 a8=Q+ Kc5 Qa5+ Kd6 (`f5d5 d4d5 a7a8q d5c5 a8a5 c5d6`)
- FEN · `8/P7/8/3b1R1p/2p3p1/4kpP1/1PP1r3/3K4 b - - 2 51`
- Review · The rook check and king capture clear the way for promotion. The lure is part of the line but leaves out its payoff.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | pawn_promotion (primary) | allows | pawn, queen | a7, a8 | 8 | 3 | 180 |
| 2 | forcing_checks | allows | king, rook | d5, a8, a5 | 0 | 1 | 96 |

<a id="king-shield-39"></a>

### 20.f4 · king-shield

- regression · -0.50 → -5.20 (drop 4.70)
- Best PV · Qe2 (`d2e2`)
- Reply PV · exf3 gxf3 Rad8 Qc2 Bg3 Bf2 Rxe1+ Rxe1 (`e4f3 g2f3 a8d8 d2c2 e5g3 e3f2 e8e1 a1e1`)
- FEN · `r3r1k1/ppq2pp1/2p5/4b2p/P3p3/2P1B2P/1P1Q1PP1/R3R1K1 w - - 0 20`
- Review · En passant draws the g-pawn away from the king and the bishop then enters on the diagonal.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | shatters_king_shield (primary) | played | pawn, king | g1, f2, g2, f3 | 0 | 2 | 129 |
| 2 | opens_king_line (secondary) | played | bishop, king | g3, f2, g1 | 0 | 5 | 79 |
| 3 | advances_passer | allows | pawn | e4, f3 | 0 | 1 | 73 |
| 4 | opens_piece_lines | misses | bishop | d2, e2, e3 | 0 | 0 | 15 |

<a id="188788905382-38"></a>

### 19...Nc5 · 188788905382

- rated error · Ratings 2090 / 2062 · -3.68 → -5.19 (drop 1.51)
- Best PV · Nb8 Nxb8 Rxb8 Bxb8 Qxb8 Qxa7 Qe8 Qxb6 Ng4 Nc3 Bh4 g3 Nxh2 Kxh2 Bxg3+ fxg3 f5 Qd6 Rf6 Qxd5+ Kh7 (`d7b8 c6b8 a8b8 g3b8 e8b8 a6a7 b8e8 a7b6 f6g4 b5c3 e7h4 g2g3 g4h2 g1h2 h4g3 f2g3 f7f5 b6d6 f8f6 d6d5 g8h7`)
- Reply PV · Nxe7+ Qxe7 dxc5 Rfc8 c6 Rxc6 Nd4 Rc5 b4 Rcc8 f3 Qxb4 Re1 Re8 (`c6e7 e8e7 d4c5 f8c8 c5c6 c8c6 b5d4 c6c5 b2b4 c5c8 f2f3 e7b4 d1e1 c8e8`)
- FEN · `r3qrk1/p2nbpp1/QpN2n1p/1N1p4/2pP4/4P1B1/PP3PPP/2RR2K1 b - - 3 19`
- Review · The best line counterattacks the queen with the rook after the knight exchanges. The v2 fallback gives no reason.
- The coach used fallback copy.

<a id="188337882948-19"></a>

### 10.Qf2 · 188337882948

- rated error · Ratings 1851 / 1903 · +1.12 → +0.38 (drop 0.74)
- Best PV · Bd2 e6 O-O-O Bg6 Kb1 h5 f4 Bh7 (`c1d2 e7e6 e1c1 h5g6 c1b1 h7h5 f3f4 g6h7`)
- Reply PV · Nd7 a4 (`f6d7 a2a4`)
- FEN · `2kr1b1r/pp2pppp/1qp2n2/7b/4P3/2NB1P2/PPP1Q1PP/R1B1K2R w KQ - 3 10`
- Review · The best line develops the bishop first and castles afterward. The two versions explain different parts of that sequence.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | castles (primary) | misses | king | e1, c1 | 0 | 2 | 68 |
| 2 | develops_piece | misses | bishop | c1, d2 | 0 | 0 | 65 |

<a id="187579112906-68"></a>

### 34...Kg5 · 187579112906

- rated error · Ratings 1801 / 1818 · -0.69 → -7.77 (drop 7.08)
- Best PV · Kg6 Qg4+ (`h6g6 h3g4`)
- Reply PV · Qxh7 Rd5 f4+ Qxf4 h4+ Kg4 gxf4 Rd8 Qg6+ Kxh4 Re1 Kh3 Qg2+ Kh4 Qf2+ Kg4 Kg2 Kh5 Qf3+ Kg6 (`h3h7 d7d5 f2f4 c7f4 h2h4 g5g4 g3f4 d5d8 h7g6 g4h4 e8e1 h4h3 g6g2 h3h4 g2f2 h4g4 g1g2 g4h5 f2f3 h5g6`)
- FEN · `4R3/2qr2pp/p4b1k/8/1pNp4/1Pn3PQ/P1P2P1P/6K1 b - - 10 34`
- Review · The king stops guarding the pawn that the opponent can now capture. The line suggests other consequences as well.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | abandoned_defender (primary) | allows | king, pawn | h6, h7 | 1 | 1 | 143 |
| 2 | free_capture | allows | pawn | h3, h7 | 1 | 1 | 136 |
| 3 | material_gain | allows | queen | g3, f4 | 8 | 7 | 109 |
| 4 | safer_king_evasion | misses | king | h6, g6, g5 | 0 | 0 | 25 |

<a id="188788905382-34"></a>

### 17...c4 · 188788905382

- rated error · Ratings 2090 / 2062 · -2.52 → -4.10 (drop 1.58)
- Best PV · Rc8 Qxa7 cxd4 Nxd7 Nxd7 Rxd4 Nf6 Rdd1 Ne4 Nxe4 Rxc1 Rxc1 dxe4 Qb7 (`a8c8 a6a7 c5d4 e5d7 f6d7 d1d4 d7f6 d4d1 f6e4 c3e4 c8c1 d1c1 d5e4 a7b7`)
- Reply PV · Nc6 Qe8 b3 cxb3 axb3 Kh7 Nxa7 Ne4 Nxe4 dxe4 Qb7 f5 Rc7 Qh5 Rdc1 Qe2 (`e5c6 d8e8 b2b3 c4b3 a2b3 g8h7 c6a7 f6e4 c3e4 d5e4 a6b7 f7f5 c1c7 e8h5 d1c1 h5e2`)
- FEN · `r2q1rk1/p2nbpp1/Qp3n1p/2ppN3/3P4/2N1P1B1/PP3PPP/2RR2K1 b - - 2 17`
- Review · The rook-versus-pawn choice changes White’s tempo on the queen. A later pawn gain is only part of the effect.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | allows | pawn | a2, b3 | 1 | 5 | 89 |
| 2 | gains_tempo | allows | knight, queen | e5, c6, d8, e8 | 0 | 1 | 86 |
| 3 | attacks_piece | allows | knight, queen | e5, c6, d8 | 0 | 1 | 72 |
| 4 | builds_pressure | allows | knight, pawn | e5, c6, a7 | 0 | 1 | 58 |

<a id="188337882948-20"></a>

### 10...e5 · 188337882948

- rated error · Ratings 1851 / 1903 · -0.38 → -0.92 (drop 0.54)
- Best PV · Nd7 a4 (`f6d7 a2a4`)
- Reply PV · Qxb6 axb6 h4 Bg6 Be3 b5 a4 b4 Ne2 h5 Bb6 Rd6 a5 Nd7 Be3 f6 (`f2b6 a7b6 h2h4 h5g6 c1e3 b6b5 a2a4 b5b4 c3e2 h7h5 e3b6 d8d6 a4a5 f6d7 b6e3 f7f6`)
- FEN · `2kr1b1r/pp2pppp/1qp2n2/7b/4P3/2NB1P2/PPP2QPP/R1B1K2R b KQ - 4 10`
- Review · The lines do not reveal a clean decisive motif. Both coaches fall back to availability copy.
- The coach used fallback copy.

<a id="187579112906-65"></a>

### 33.Qg4+ · 187579112906

- rated error · Ratings 1801 / 1818 · +4.53 → +0.00 (drop 4.53)
- Best PV · Rc8 Ne2+ (`e8c8 c3e2`)
- Reply PV · Kh6 Qh3+ Kg6 Ne5+ Bxe5 Qg4+ Kh6 Qh3+ (`g6h6 g4h3 h6g6 c4e5 f6e5 h3g4 g6h6 g4h3`)
- FEN · `4R3/2qr2pp/p3Qbk1/8/1pNp4/1Pn3P1/P1P2P1P/6K1 w - - 7 33`
- Review · The best line leaves the rook offered and maintains the attack. The played line hands over a knight but the position remains balanced overall.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | allows | knight | f6, e5 | 3 | 5 | 62 |
| 2 | passive_retreat | played | queen | e6, g4 | 0 | 0 | 46 |
| 3 | check_evasion | allows | king | g6, h6, g4 | 0 | 1 | 17 |

<a id="188788905382-28"></a>

### 14...exd5 · 188788905382

- rated error · Ratings 2090 / 2062 · -0.76 → -1.67 (drop 0.91)
- Best PV · Nxd5 Nxd5 (`f6d5 c3d5`)
- Reply PV · Ba6 Bxa6 (`d3a6 b7a6`)
- FEN · `2rq1rk1/pb1nbpp1/1p2pn1p/2pP4/3P4/2NBPNB1/PP2QPPP/2RR2K1 b - - 0 14`
- Review · Both moves capture the same pawn. The better line keeps the pawn structure intact by using the knight. The reply’s bishop attack is secondary.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | attacks_piece (primary) | allows | bishop, bishop | d3, a6, b7 | 0 | 1 | 68 |
| 2 | opens_piece_lines | misses | bishop | f6, d5, e7 | 0 | 0 | 32 |

<a id="188337882948-16"></a>

### 8...Bh5 · 188337882948

- rated error · Ratings 1851 / 1903 · -0.33 → -1.26 (drop 0.93)
- Best PV · Bd7 e5 (`g4d7 e4e5`)
- Reply PV · g4 Bg6 f4 h5 g5 Nd7 f5 Bh7 Bd2 O-O-O Qxh5 g6 Qh3 Qxb2 Rb1 Qa3 O-O Qd6 Kg2 gxf5 exf5 Bxf5 Qxh8 Bxd3 cxd3 Qxd3 (`g2g4 h5g6 f3f4 h7h5 g4g5 f6d7 f4f5 g6h7 c1d2 e8c8 d1h5 g7g6 h5h3 b6b2 a1b1 b2a3 e1g1 a3d6 g1g2 g6f5 e4f5 h7f5 h3h8 f5d3 c2d3 d6d3`)
- FEN · `r3kb1r/pp2pppp/1qp2n2/8/4P1b1/2NB1P2/PPP3PP/R1BQK2R b KQkq - 0 8`
- Review · Moving the bishop to safety addresses the immediate threat. The played retreat still lets a pawn attack it.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | attacks_piece (primary) | allows | pawn, bishop | g2, g4, h5 | 0 | 1 | 68 |

<a id="187579112906-79"></a>

### 40.Ke2 · 187579112906

- rated error · Ratings 1801 / 1818 · +8.11 → -0.46 (drop 8.57)
- Best PV · Qf5+ Kh6 Qh3+ Kg6 Ne5+ Qxe5 fxe5 Rf7 Ke1 a5 Kd1 Re7 Qg4+ Kf7 Qh5+ g6 Rxe7+ Bxe7 Qxh7+ Kf8 (`e6f5 h5h6 f5h3 h6g6 c4e5 c7e5 f4e5 d7f7 f2e1 a6a5 e1d1 f7e7 h3g4 g6f7 g4h5 g7g6 e8e7 f6e7 h5h7 f7f8`)
- Reply PV · Re7 Rxe7 Qxe7 Qxe7 Bxe7 Ne5 Kh4 Nc6 Bc5 Nd8 g6 Ne6 Be7 Kf3 Kh3 Ng5+ Kxh2 Nxh7 Kh3 Ke4 Kg4 Ke5 Kf3 Ng5+ Ke3 (`d7e7 e8e7 c7e7 e6e7 f6e7 c4e5 h5h4 e5c6 e7c5 c6d8 g7g6 d8e6 c5e7 e2f3 h4h3 e6g5 h3h2 g5h7 h2h3 f3e4 h3g4 e4e5 g4f3 h7g5 f3e3`)
- FEN · `4R3/2qr2pp/p3Qb2/7k/1pNp1P2/1P6/P1P2K1P/8 w - - 1 40`
- Review · The forcing checks set up a knight offer and queen capture. v2 connects the checks to the material won.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | misses | queen | f4, e5 | 6 | 6 | 118 |
| 2 | forcing_checks (secondary) | misses | king, queen | f5, h3, e5 | 0 | 0 | 100 |
| 3 | defends_piece | misses | pawn | e6, f5, f4 | 0 | 0 | 82 |
| 4 | uses_check | misses | queen | e6, f5, h5 | 0 | 0 | 65 |
| 5 | opens_piece_lines | misses | rook | e6, f5, e8 | 0 | 0 | 63 |

<a id="188788905382-24"></a>

### 12...Qc7 · 188788905382

- rated error · Ratings 2090 / 2062 · -0.01 → -1.15 (drop 1.14)
- Best PV · cxd4 Nxd4 Ne5 Bxf6 Bxf6 cxd5 Nxd3 Qxd3 Bxd5 Ndb5 a6 Nxd5 Qxd5 Qxd5 exd5 Nd4 Bxd4 exd4 (`c5d4 f3d4 d7e5 h4f6 e7f6 c4d5 e5d3 e2d3 b7d5 d4b5 a7a6 c3d5 d8d5 d3d5 e6d5 b5d4 f6d4 e3d4`)
- Reply PV · cxd5 c4 Bb1 exd5 Nb5 Qd8 Nxa7 Ra8 Nb5 Ra5 Nc3 b5 a3 Ne4 Bxe7 Qxe7 Qe1 Nxc3 Qxc3 Raa8 (`c4d5 c5c4 d3b1 e6d5 c3b5 c7d8 b5a7 c8a8 a7b5 a8a5 b5c3 b6b5 a2a3 f6e4 h4e7 d8e7 e2e1 e4c3 e1c3 a5a8`)
- FEN · `2rq1rk1/pb1nbpp1/1p2pn1p/2pp4/2PP3B/2NBPN2/PP2QPPP/2RR2K1 b - - 1 12`
- Review · The queen move permits the later fork. The pawn is the actual payoff and the queen is the higher-value target.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | fork (primary) | allows | knight, pawn, queen | b5, a7 | 1 | 5 | 110 |
| 2 | material_gain | allows | pawn | b5, a7 | 1 | 7 | 78 |
| 3 | simplifies | misses | pawn, pawn | c5, d4 | 0 | 0 | 38 |

<a id="188337882948-13"></a>

### 7.Bd3 · 188337882948

- rated error · Ratings 1851 / 1903 · +0.60 → +0.07 (drop 0.53)
- Best PV · e5 Ng4 Qe2 Nh6 a4 a5 Ne4 Bf5 h3 O-O-O (`e4e5 f6g4 d1e2 g4h6 a2a4 a7a5 c3e4 c8f5 h2h3 e8c8`)
- Reply PV · e5 O-O (`e7e5 e1g1`)
- FEN · `r1b1kb1r/pp2pppp/1qp2n2/8/4P3/2N5/PPP2PPP/R1BQKB1R w KQkq - 2 7`
- Review · A pawn move drives the knight away with tempo. Both are concrete, with little explanation of the follow-up.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | kicks_piece (primary) | misses | pawn, knight | e4, e5, f6 | 0 | 0 | 73 |
| 2 | attacks_piece | misses | pawn, knight | e4, e5, f6 | 0 | 0 | 63 |

<a id="187579112906-78"></a>

### 39...Kh5 · 187579112906

- rated error · Ratings 1801 / 1818 · +2.12 → -8.11 (drop 10.23)
- Best PV · Qxf4+ Kg2 Qg5+ Kf2 d3 Qxd7 dxc2 Re1 Qh4+ Kf1 Qxe1+ Kxe1 c1=Q+ Ke2 Qc2+ Nd2 Qc5 Kf3 (`c7f4 f2g2 f4g5 g2f2 d4d3 e6d7 d3c2 e8e1 g5h4 f2f1 h4e1 f1e1 c2c1q e1e2 c1c2 c4d2 c2c5 e2f3`)
- Reply PV · Qf5+ Kh6 Qh3+ Kg6 Ne5+ Qxe5 fxe5 Rf7 Ke1 a5 Kd1 Re7 Qg4+ Kf7 Qh5+ g6 Rxe7+ Bxe7 Qxh7+ Kf8 (`e6f5 h5h6 f5h3 h6g6 c4e5 c7e5 f4e5 d7f7 f2e1 a6a5 e1d1 f7e7 h3g4 g6f7 g4h5 g7g6 e8e7 f6e7 h5h7 f7f8`)
- FEN · `4R3/2qr2pp/p3Qb1k/8/1pNp1P2/1P6/P1P2K1P/8 b - - 0 39`
- Review · The king move allows a series of checks followed by the loss of the queen for a knight. The missed pawn is small relative to that concession.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | allows | queen | f4, e5 | 6 | 7 | 114 |
| 2 | forcing_checks (secondary) | allows | king, queen | f5, h3, e5 | 0 | 1 | 96 |
| 3 | forcing_checks (secondary) | misses | king, queen | f4, g5 | 0 | 0 | 52 |
| 4 | defends_piece | misses | pawn | c7, f4, a6 | 0 | 0 | 34 |
| 5 | uses_check | misses | queen | c7, f4, f2 | 0 | 0 | 17 |

<a id="187579112906-17"></a>

### 9.Bxe4 · 187579112906

- rated error · Ratings 1801 / 1818 · +4.94 → -0.54 (drop 5.48)
- Best PV · Bxf6 Qxf6 Bxe4 d5 Bg2 Nd7 c4 bxc3 dxc3 h5 O-O h4 c4 hxg3 hxg3 Rd8 Qe1 (`b2f6 d8f6 g2e4 d7d5 e4g2 b8d7 c2c4 b4c3 d2c3 h7h5 e1g1 h5h4 c3c4 h4g3 h2g3 a8d8 d1e1`)
- Reply PV · Nxe4 O-O (`f6e4 e1g1`)
- FEN · `rn1qkb1r/3p1ppp/p3pn2/2p5/Np2b3/1P4P1/PBPPNPBP/R2QK2R w KQkq - 0 9`
- Review · White can remove the bishop’s defender first. Taking directly leaves a bishop available in the other branch.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | removes_defender (primary) | misses | bishop | b2, f6, e4 | 3 | 0 | 129 |
| 2 | material_gain | misses | bishop | g2, e4 | 3 | 2 | 122 |
| 3 | free_capture (secondary) | allows | bishop | f6, e4 | 3 | 1 | 96 |
| 4 | material_gain | allows | bishop | f6, e4 | 3 | 1 | 78 |
| 5 | simplifies | misses | bishop, knight | b2, f6 | 0 | 0 | 70 |

<a id="188788905382-56"></a>

### 28...Qf6 · 188788905382

- rated error · Ratings 2090 / 2062 · -6.92 → M-3
- Best PV · Qe6 Qxe6 fxe6 Nd4 e5 Ne2 g5 Kf1 (`e7e6 c4e6 f7e6 f5d4 e6e5 d4e2 g7g5 g1f1`)
- Reply PV · Qc8+ Rxc8 Rxc8+ Qd8 Rdxd8# (`c4c8 a8c8 c1c8 f6d8 d1d8`)
- FEN · `r4k2/p3qpp1/1p5p/5N2/2Q1n3/4P3/P4PPP/2RR2K1 b - - 2 28`
- Review · Both give the same mate distance. A more specific mating pattern would add explanation if the PV supported it.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forced_mate (primary) | allows |  | d8 | 0 | 1 | 205 |
| 2 | material_gain | allows | queen | d1, d8 | 5 | 5 | 118 |
| 3 | opens_king_line | played | queen, king | c8, f8 | 0 | 1 | 101 |
| 4 | forcing_checks | allows | king, queen | c8, d8 | 0 | 1 | 96 |
| 5 | centralizes_piece | misses | queen | e7, e6, e4, d5, e5 | 0 | 0 | 19 |

<a id="269834620-68"></a>

### 34...Kd7 · 269834620

- other blunder · -0.45 → -4.30 (drop 3.85)
- Best PV · Kf7 Rh7+ Kg6 Re7 Nd5 Rxb7 Rf8 Ne4 Nxc3 Rxb6 Nxe4 Rxa6 Kf6 d7+ Ke7 Rg6 Kxd7 Rxg4 Nxf2 Rd4+ Kc6 Rf4 Rxf4 gxf4 Ng4 a5 Kb5 g3 h5 (`e8f7 h8h7 f7g6 h7e7 c7d5 e7b7 a8f8 d2e4 d5c3 b7b6 c3e4 b6a6 g6f6 d6d7 f6e7 a6g6 e7d7 g6g4 e4f2 g4d4 d7c6 d4f4 f8f4 g3f4 f2g4 a4a5 c6b5 g2g3 h6h5`)
- Reply PV · Rh7+ Kc6 dxc7 Bxc7 Rxh6+ Kd5 Kf1 Be5 Rh5 Ke6 Ne4 Kd5 f3 a5 b5 Rh8 Rg5 gxf3 gxf3 Rh2 f4 Kxe4 Rxe5+ Kd3 (`h8h7 d7c6 d6c7 b6c7 h7h6 c6d5 g1f1 c7e5 h6h5 d5e6 d2e4 e6d5 f2f3 a6a5 b4b5 a8h8 h5g5 g4f3 g2f3 h8h2 f3f4 d5e4 g5e5 e4d3`)
- FEN · `r3k2R/1pn5/pb1P3p/8/PP4p1/2P3P1/3N1PP1/6K1 b - - 1 34`
- Review · The line of checks explains how the opponent picks up the knight. v1 identifies the loss by itself.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | allows | knight | d6, c7 | 3 | 3 | 118 |
| 2 | forcing_checks (secondary) | allows | king, rook | h7, h6 | 0 | 1 | 96 |

<a id="188706407544-32"></a>

### 16...O-O · 188706407544

- other blunder · Ratings 2701 / 1655 · +1.75 → -5.13 (drop 6.88)
- Best PV · Qxg5 Nc3 (`e7g5 b1c3`)
- Reply PV · Qxe6+ Qxe6 Nxe6 Rf7 Nc3 Re8 Ng5 Rxe1+ Rxe1 Rf5 h4 h6 Nh3 d5 Rd1 d4 Ne4 Re5 (`e4e6 e7e6 g5e6 f8f7 b1c3 a8e8 e6g5 e8e1 a1e1 f7f5 h2h4 h7h6 g5h3 d6d5 e1d1 d5d4 c3e4 f5e5`)
- FEN · `r3k2r/ppp1q2p/2npp1p1/6N1/4Q3/8/PP3PPP/RN2R1K1 b kq - 0 16`
- Review · Taking the knight was available before castling. The pawn capture starts a forcing trade and the better capture matters more than the pawn alone.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | favorable_trade (primary) | allows | pawn, queen | e4, e6 | 1 | 1 | 120 |
| 2 | material_gain | allows | queen | g5, e6 | 1 | 3 | 110 |
| 3 | free_capture | misses | knight | e7, g5 | 3 | 0 | 100 |
| 4 | attacks_piece | allows | queen, queen | e4, e6, e7 | 0 | 1 | 85 |
| 5 | material_gain | misses | knight | e7, g5 | 3 | 0 | 82 |

<a id="187575809180-31"></a>

### 16.Ne4 · 187575809180

- other blunder · Ratings 1611 / 1593 · -1.57 → -5.26 (drop 3.69)
- Best PV · Bd2 Nf5 (`c1d2 e7f5`)
- Reply PV · Bxe5 Nc5 Bd5 Qxe5 d6 Nxe6 dxe5 Nxd8 Raxd8 b3 Nf5 Kg1 exf4 Bxf4 Bb7 Bg5 Rde8 g4 Nd4 Rxf8+ Rxf8 Rd1 (`f6e5 e4c5 b7d5 e3e5 d7d6 c5e6 d6e5 e6d8 a8d8 b2b3 e7f5 h1g1 e5f4 c1f4 d5b7 f4g5 d8e8 g2g4 f5d4 f1f8 e8f8 a1d1`)
- FEN · `r2q1rk1/1b1pn2p/p3pbp1/1p2N3/5P2/2N1Q3/PPP3PP/R1B2R1K w - - 2 16`
- Review · The fork and queen loss are the concrete consequence in the reply line. The two tactical descriptions differ in specificity.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | fork (primary) | allows | pawn, queen, knight | d6, e5 | 7 | 5 | 150 |
| 2 | material_gain | allows | queen | d6, e5 | 7 | 7 | 105 |
| 3 | connects_rooks | misses | rook | c1, d2 | 0 | 0 | 19 |
| 4 | opens_piece_lines | misses | rook | c1, d2, a1 | 0 | 0 | 15 |

<a id="147393912194-49"></a>

### 25.Bxf7 · 147393912194

- other blunder · M+2 → -2.72
- Best PV · Ba6+ Qb7 Qxb7# (`c4a6 c7b7 b4b7`)
- Reply PV · Qxf7 Qc5 (`c7f7 b4c5`)
- FEN · `r1k4r/p1q2p2/2p5/6pp/1QB3b1/2P2N2/PP3PPP/3R2K1 w - - 7 25`
- Review · The position contains both a mate in two and a bishop giveaway. v2 gives the distance and leads with mate.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forced_mate (primary) | misses |  | b7 | 0 | 0 | 211 |
| 2 | material_gain | misses | queen | b4, b7 | 9 | 2 | 146 |
| 3 | forcing_checks | misses | king, bishop | a6, b7 | 0 | 0 | 100 |
| 4 | free_capture (secondary) | allows | bishop | c7, f7 | 3 | 1 | 96 |
| 5 | material_gain | allows | bishop | c7, f7 | 3 | 1 | 78 |

<a id="2408094012-81"></a>

### 41.Qxh5 · 2408094012

- other blunder · +0.27 → -6.99 (drop 7.26)
- Best PV · Kf1 Nf4 (`g2f1 d3f4`)
- Reply PV · Nf4+ Kg3 Nxh5+ Kg4 Kg6 Kh3 Nf4+ Kg3 Kh5 h3 Ne2+ Kh2 Nd4 Kg2 d5 cxd5 Nxb5 d6 Nxd6 (`d3f4 g2g3 f4h5 g3g4 g7g6 g4h3 h5f4 h3g3 g6h5 h2h3 f4e2 g3h2 e2d4 h2g2 d6d5 c4d5 d4b5 d5d6 b5d6`)
- FEN · `8/5pk1/1p1p3p/1Pb1pQ1p/2P1P3/3n1P2/6KP/8 w - - 2 41`
- Review · The checking fork forces a king response and the queen is captured. v2 makes the payoff explicit.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | fork (primary) | allows | knight, queen, king | f4, h5 | 9 | 1 | 174 |
| 2 | material_gain | allows | queen | f4, h5 | 9 | 3 | 142 |
| 3 | forcing_checks | allows | king, knight | f4, h5 | 0 | 1 | 96 |
| 4 | attacks_piece | allows | knight, queen | d3, f4, h5 | 0 | 1 | 85 |

<a id="187969039324-67"></a>

### 34.Qxe7 · 187969039324

- other blunder · Ratings 1403 / 1400 · +0.64 → M-1
- Best PV · Rf3 Nf5 (`f1f3 e3f5`)
- Reply PV · Qxg2# (`d5g2`)
- FEN · `r1b5/1kp1b1Q1/8/1p1qN3/5P2/P3n2P/1P4P1/2R2R1K w - - 7 34`
- Review · Both accurately identify immediate mate. Either can be understood without a diagram.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forced_mate (primary) | allows |  | g2 | 0 | 1 | 209 |
| 2 | abandoned_defender | allows | queen, pawn | g7, g2 | 1 | 1 | 143 |
| 3 | free_capture | allows | pawn | d5, g2 | 1 | 1 | 136 |
| 4 | material_gain | allows | pawn | d5, g2 | 1 | 1 | 118 |
| 5 | opens_king_line | played | queen, king | g2, h1 | 0 | 1 | 101 |

<a id="188707428812-15"></a>

### 8.Bd3 · 188707428812

- other blunder · Ratings 2701 / 2625 · +2.05 → -5.47 (drop 7.52)
- Best PV · Bxa6 Qb6 O-O bxa6 Be3 Qb4 Qd3 Be7 Bd2 Qg4 (`f1a6 d8b6 e1g1 b7a6 c1e3 b6b4 c3d3 f8e7 e3d2 b4g4`)
- Reply PV · Bb4 Bd2 Bxc3 Bxc3 Nc5 O-O-O Nxd3+ Rxd3 O-O Bb4 d5 e6 fxe6 Bxf8 Qxf8 (`f8b4 c1d2 b4c3 d2c3 a6c5 e1c1 c5d3 d1d3 e8g8 c3b4 d7d5 e5e6 f7e6 b4f8 d8f8`)
- FEN · `r1bqkb1r/pp1p1ppp/n1p5/4P3/8/2Q2N2/PPP2PPP/R1B1KB1R w KQkq - 1 8`
- Review · The decisive capture is of the queen pinned to the king. Calling it trapped gives less information about why it cannot move.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | pin (primary) | allows | queen, king | b4, c3, e1 | 6 | 1 | 157 |
| 2 | trapped_piece | allows | queen | f8, b4, c3 | 6 | 1 | 136 |
| 3 | material_gain | allows | queen | b4, c3 | 6 | 3 | 117 |
| 4 | attacks_piece | allows | bishop, queen | f8, b4, c3 | 0 | 1 | 85 |
| 5 | castles | misses | king | e1, g1 | 0 | 2 | 38 |

<a id="205648006-65"></a>

### 33.Bb3 · 205648006

- other mistake · -4.48 → -10.03 (drop 5.55)
- Best PV · Qb7 Rf8 g3 Qxe5 Be4 Qe6 Bd3 a5 a3 d5 Rf1 Rxf1+ Bxf1 c2 (`e7b7 c8f8 g2g3 f4e5 d5e4 e5e6 e4d3 a6a5 a2a3 d6d5 b1f1 f8f1 d3f1 c3c2`)
- Reply PV · Bxe5 Qxe5+ dxe5 h4 c2 Bxc2 Qxh4+ Kg1 Qd4+ Kh1 (`d4e5 e7e5 d6e5 h2h4 c3c2 b3c2 f4h4 h1g1 h4d4 g1h1`)
- FEN · `2r4k/4Q2p/p2p2p1/3BP3/3b1q2/2p5/P5PP/1R5K w - - 0 33`
- Review · The queen and a pawn go for a bishop after the first trade. v2 accounts for the compensation.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | allows | queen | d6, e5 | 7 | 3 | 134 |
| 2 | gains_tempo | misses | queen, rook | e7, b7, c8, f8 | 0 | 0 | 55 |
| 3 | attacks_piece | misses | queen, rook | e7, b7, c8 | 0 | 0 | 41 |
| 4 | attacks_piece | misses | queen, rook | e7, b7, c8 | 0 | 0 | 35 |

<a id="eacfe2c7-f23f-11f1-a361-a8d58a01000f-33"></a>

### 17.f4 · eacfe2c7-f23f-11f1-a361-a8d58a01000f

- other mistake · +2.57 → +1.36 (drop 1.21)
- Best PV · Nb5 g5 (`c3b5 g6g5`)
- Reply PV · exf4 Rxf4 g5 Rf2 Nd7 Nc4 Ne5 Nxe5 dxe5 d6 Ng6 Nd5 Nf4 Nxf4 gxf4 Qd5 Bd7 Qxb7 c4 (`e5f4 f1f4 g6g5 f4f2 b6d7 e3c4 d7e5 c4e5 d6e5 d5d6 e7g6 c3d5 g6f4 d5f4 g5f4 d2d5 c8d7 d5b7 c5c4`)
- FEN · `r1bq4/1p2n1k1/1n1p1ppr/p1pPp3/P3P1Pp/2N1N2P/1PPQ1PB1/R4RK1 w - - 0 17`
- Review · The pawn move weakens the shield, but the alternative offers more active knight play. Neither version names a concrete kingside intrusion.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | weakens_king_shield (primary) | played | pawn, king | g1, f2, f4 | 0 | 0 | 82 |
| 2 | creates_passer | allows | pawn | e5, f4 | 0 | 1 | 54 |

<a id="188833007120-42"></a>

### 21...O-O-O · 188833007120

- other mistake · -1.62 → -3.39 (drop 1.77)
- Best PV · d5 Kd3 (`d6d5 e2d3`)
- Reply PV · d5 Rhe8 Kd3 Ne7 e4 b5 b3 bxc4+ bxc4 Kd7 Rb1 Rb8 Rgg1 cxd5 cxd5 Rec8 Rb4 (`d4d5 h8e8 e2d3 f5e7 e3e4 b7b5 b2b3 b5c4 b3c4 c8d7 a1b1 d8b8 g5g1 c6d5 c4d5 e8c8 b1b4`)
- FEN · `r3k2r/pp3p2/2pp2p1/5nRp/2PP1P2/P1B1P3/1P2KP1P/R7 b kq - 1 21`
- Review · The continuation threatens the rook via a discovered attack. Central occupation is a property of the alternative and a weaker explanation of the swing.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | center_control (primary) | misses | pawn | d6, d5 | 0 | 0 | 35 |
| 2 | central_pawn | misses | pawn | d6, d5, e4 | 0 | 0 | 29 |
| 3 | pawn_chain | misses | pawn | d6, d5 | 0 | 0 | 27 |
| 4 | challenges_pawn | misses | pawn | d6, d5, c4 | 0 | 0 | 27 |

<a id="188989444306-4"></a>

### 2...c5 · 188989444306

- other mistake · +0.39 → -0.95 (drop 1.34)
- Best PV · dxe4 Nc3 (`d5e4 b1c3`)
- Reply PV · dxc5 Nf6 exd5 Nxd5 Bc4 e6 Bxd5 Qxd5 Qxd5 exd5 Be3 Be6 (`d4c5 g8f6 e4d5 f6d5 f1c4 e7e6 c4d5 d8d5 d1d5 e6d5 c1e3 c8e6`)
- FEN · `rnbqkbnr/ppp1pppp/8/3p4/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2`
- Review · The played pawn is available and another pawn capture was possible. The more concise version leaves out the missed countercapture.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | hanging_piece (primary) | allows | pawn | c5, d4 | 1 | 1 | 121 |
| 2 | free_capture | allows | pawn | d4, c5 | 1 | 1 | 116 |
| 3 | free_capture | misses | pawn | d5, e4 | 1 | 0 | 112 |
| 4 | material_gain | allows | pawn | d4, c5 | 1 | 1 | 98 |
| 5 | material_gain | misses | pawn | d5, e4 | 1 | 0 | 94 |

<a id="1014174102-47"></a>

### 24.Qxa6 · 1014174102

- other mistake · +5.10 → +0.00 (drop 5.10)
- Best PV · Bc1 Qg4 Qf7 Qe2 Qf2 Qxd3 Qf3 Qxf3 Rxf3 Rc8 Bd2 Kg8 (`b2c1 g5g4 b7f7 g4e2 f7f2 e2d3 f2f3 d3f3 f1f3 g8c8 c1d2 h8g8`)
- Reply PV · Qe3+ Kh1 Qe2 Rg1 Qxb2 Qxd6 Nf4 Nc5 Ne2 Re1 Nf4 (`g5e3 g1h1 e3e2 f1g1 e2b2 a6d6 g6f4 b3c5 f4e2 g1e1 e2f4`)
- FEN · `6rk/1Q4pp/p2p2n1/4p1q1/4P3/1N1P4/PB4PP/5RK1 w - - 1 24`
- Review · The reply attacks the rook and bishop, then captures the bishop. The alternative’s tempo on the queen matters but leaves out the clearest concrete concession.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | gains_tempo (primary) | misses | bishop, queen | b2, c1, g5, g4 | 0 | 0 | 103 |
| 2 | fork | allows | queen, bishop, rook | e2, b2 | 2 | 3 | 90 |
| 3 | attacks_piece | misses | bishop, queen | b2, c1, g5 | 0 | 0 | 89 |
| 4 | opens_king_line | played | queen, king | e3, g1 | 0 | 1 | 88 |
| 5 | attacks_piece | misses | bishop, queen | b2, c1, g5 | 0 | 0 | 83 |

<a id="937458911-11"></a>

### 6.Nxe5+ · 937458911

- other mistake · +2.02 → -0.28 (drop 2.30)
- Best PV · b4 Be7 Nxe5+ Ke8 bxa5 Nf6 O-O d6 Nf3 c6 Re1 Qxa5 (`b2b4 c5e7 f3e5 f7e8 b4a5 g8f6 e1g1 d7d6 e5f3 c7c6 f1e1 d8a5`)
- Reply PV · Kf8 d4 (`f7f8 d2d4`)
- FEN · `r1bq2nr/pppp1kpp/8/n1b1p3/4P3/2P2N2/PP1P1PPP/RNBQK2R w KQ - 0 6`
- Review · The pawn push attacks the bishop and subsequently takes the knight. v2 identifies the material payoff and includes the central pawn already captured in the line.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | material_gain (primary) | misses | knight | b4, a5 | 4 | 4 | 106 |
| 2 | kicks_piece | misses | pawn, bishop | b2, b4, c5 | 0 | 0 | 81 |
| 3 | attacks_piece | misses | pawn, knight | b2, b4, a5 | 0 | 0 | 77 |
| 4 | attacks_piece | misses | pawn, knight | b2, b4, a5 | 0 | 0 | 71 |
| 5 | attacks_piece | misses | pawn, bishop | b2, b4, c5 | 0 | 0 | 71 |

<a id="188707835498-12"></a>

### 6...c5 · 188707835498

- other miss · Ratings 2701 / 2703 · -0.20 → -1.22 (drop 1.02)
- Best PV · Bb4+ Nc3 O-O f3 d6 Be3 Be6 Bg5 h6 Bh4 c5 Qd3 Qa5 (`f8b4 b1c3 e8g8 f2f3 d7d6 c1e3 c8e6 e3g5 h7h6 g5h4 c7c5 d4d3 d8a5`)
- Reply PV · Qd3 d6 Nc3 Be7 Bf4 O-O Be2 Ng4 Rd1 Ne5 Qg3 Bh4 Qe3 Bf6 b3 (`d4d3 d7d6 b1c3 f8e7 c1f4 e8g8 f1e2 f6g4 a1d1 g4e5 d3g3 e7h4 g3e3 h4f6 b2b3`)
- FEN · `r1bqkb1r/pppp1ppp/5n2/8/2PQP3/8/PP3PPP/RNB1KB1R b KQkq - 0 6`
- Review · The bishop checks while developing in the best line, clearing the way for castling. Each version names one part of the plan.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | castles (primary) | misses | king | e8, g8 | 0 | 2 | 55 |
| 2 | develops_piece | misses | bishop | f8, b4 | 0 | 0 | 53 |
| 3 | uses_check | misses | bishop | f8, b4, e1 | 0 | 0 | 33 |
| 4 | more_active_piece | misses | bishop | f8, b4 | 0 | 0 | 33 |

<a id="188980541892-29"></a>

### 15.Qg3 · 188980541892

- other miss · +0.69 → -0.48 (drop 1.17)
- Best PV · Qxb6 axb6 (`f2b6 a7b6`)
- Reply PV · Ne4 Bxe4 Qxb5 Bd3 Qxb2 Rab1 Qc3 Ng5 Qe5 Nxf7 Qxg3 hxg3 Rhe8 (`f6e4 d3e4 b6b5 e4d3 b5b2 a1b1 b2c3 f3g5 c3e5 g5f7 e5g3 h2g3 h8e8`)
- FEN · `2kr3r/pp1b1ppp/1qn1pn2/1N1p4/8/P2B1N2/1PP2QPP/R4R1K w - - 8 15`
- Review · The queen exchange idea matters because of the immediate mating threat it creates. v2 identifies that threat.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | mate_threat (primary) | misses | king | b6 | 0 | 0 | 96 |
| 2 | material_gain | allows | knight | b6, b5 | 1 | 3 | 85 |
| 3 | attacks_piece | allows | knight, queen | f6, e4, g3 | 0 | 1 | 60 |
| 4 | knight_outpost | allows | knight | f6, e4 | 0 | 1 | 53 |
| 5 | equal_trade | misses | queen | f2, b6 | 0 | 0 | 49 |

<a id="188963880956-79"></a>

### 40.Qe2+ · 188963880956

- other miss · M+2 → +4.72
- Best PV · Bc8+ Qb7 Qa4# (`d7c8 d5b7 e8a4`)
- Reply PV · b5 gxh7 Nb1 Bxg4 Nc3 Qf3 Qxf3 Bxf3 Nxa2 Rh4 c5 Rf4 Nc3 Rf7 (`b6b5 g6h7 a3b1 d7g4 b1c3 e2f3 d5f3 g4f3 c3a2 h1h4 c7c5 h4f4 a2c3 f4f7`)
- FEN · `4Q3/p1pB2bp/kp1p2P1/3q4/6p1/nP6/P4P2/6KR w - - 2 40`
- Review · v2 describes the missed mate with the exact distance.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forced_mate (primary) | misses |  | a4 | 0 | 0 | 211 |
| 2 | forcing_checks | misses | king, bishop | c8, a4 | 0 | 0 | 100 |

<a id="188968922968-23"></a>

### 12.Qd2 · 188968922968

- other miss · +3.68 → +1.88 (drop 1.80)
- Best PV · Bxh3 Qxh3 (`g2h3 d7h3`)
- Reply PV · Bxg2 Kxg2 (`h3g2 g1g2`)
- FEN · `rn2k2r/pp1q1pbp/2p5/4p1pn/2NpP3/1P1P1PPb/PBP1N1BP/R2Q1RK1 w kq - 2 12`
- Review · The move trades bishops and simplifies, with no winning tactic in the shown sequence. Naming the piece adds specificity.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | equal_trade (primary) | misses | bishop | g2, h3 | 0 | 0 | 60 |
| 2 | simplifies | misses | bishop, bishop | g2, h3 | 0 | 0 | 59 |

<a id="188701659062-90"></a>

### 45...Ra3 · 188701659062

- other miss · Ratings 2660 / 2620 · M+8 → +5.11
- Best PV · Rb3 Kxa7 Ke7 a6 Kd7 Ka8 Kc6 Ka7 Ra3 Ka8 Rxa6+ Kb8 Ra3 Kc8 Ra8# (`f3b3 a6a7 f7e7 a5a6 e7d7 a7a8 d7c6 a8a7 b3a3 a7a8 a3a6 a8b8 a6a3 b8c8 a3a8`)
- Reply PV · Kxa7 Rxa5+ Kb6 Ra2 Kxc5 Ke6 Kc6 Rf2 Kc5 Rf1 Kc6 Rc1 Kc5 Ke5 Kc6 Rxc4+ Kd7 (`a6a7 a3a5 a7b6 a5a2 b6c5 f7e6 c5c6 a2f2 c6c5 f2f1 c5c6 f1c1 c6c5 e6e5 c5c6 c1c4 c6d7`)
- FEN · `8/p4k2/K7/P1p5/2P5/5r2/8/8 b - - 3 45`
- Review · The mate count distinguishes a concrete win from the still-favorable played line.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forced_mate (primary) | misses |  | b3 | 0 | 0 | 200 |
| 2 | fork | allows | king, pawn, rook | b6, c5 | 1 | 3 | 86 |
| 3 | rook_file | misses | rook | f3, b3 | 0 | 0 | 77 |
| 4 | more_active_piece | misses | rook | f3, b3 | 0 | 0 | 65 |

<a id="188601538588-61"></a>

### 31.Qxe4+ · 188601538588

- other inaccuracy · Ratings 1295 / 1258 · +15.27 → +6.02 (drop 9.25)
- Best PV · Qe5+ Kd8 Qd5+ Ke8 fxe4 Rh8 Qe5+ Kd7 Qe7+ Kc6 b5+ Kxb5 Qxb7+ Qb6 Bxb6 (`d4e5 e8d8 e5d5 d8e8 f3e4 g8h8 d5e5 e8d7 e5e7 d7c6 b4b5 c6b5 e7b7 g6b6 c5b6`)
- Reply PV · Qxe4 fxe4 Rh8 Bd6 Kd8 Rf8+ Rxf8 Bxf8 Rd7 d4 Rxd4 Bc5 Rd7 Bf2 Ke7 (`g6e4 f3e4 g8h8 c5d6 e8d8 f1f8 h8f8 d6f8 b7d7 d3d4 d7d4 f8c5 d4d7 c5f2 d8e7`)
- FEN · `4k1r1/pr6/6q1/2B3p1/1P1Qp1p1/3P1PP1/8/2R2RK1 w - - 0 31`
- Review · The best continuation gives the first check and keeps checking in the following moves. v1 identifies a later tactical idea and v2 identifies the forcing character of the line.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | forcing_checks (primary) | misses | king, queen | e5, d5 | 0 | 0 | 100 |

<a id="188839030312-39"></a>

### 20.f4 · 188839030312

- other inaccuracy · Ratings 1394 / 1419 · -1.98 → -2.66 (drop 0.68)
- Best PV · Bd3 Nc4 (`b5d3 a5c4`)
- Reply PV · Nc4 Bxc4 Qxc4 Qe1 b5 f5 b4 f6 bxc3 Be3 gxf6 exf6 Ng6 Nf5 exf5 gxf5 Kh7 fxg6+ fxg6 Bxh6 Rf7 (`a5c4 b5c4 c7c4 b1e1 b7b5 f4f5 b5b4 f5f6 b4c3 d2e3 g7f6 e5f6 e7g6 h4f5 e6f5 g4f5 g8h7 f5g6 f7g6 e3h6 f8f7`)
- FEN · `2r2rk1/ppq1npp1/4p2p/nB1pP3/3P2PN/2P5/P2B1P1P/1Q3RK1 w - - 3 20`
- Review · Both identify damage to the king’s shelter. The copy would be stronger with a confirmed attacking line.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | weakens_king_shield (primary) | played | pawn, king | g1, f2, f4 | 0 | 0 | 85 |

<a id="188957302926-65"></a>

### 33.Qd3 · 188957302926

- other inaccuracy · +1.50 → +0.93 (drop 0.57)
- Best PV · Bf4 g6 (`c1f4 g7g6`)
- Reply PV · Ra2 Bg2 Rxc2 Qxd4 Rxc1 Qxc5 Rxc5 Rd8 g6 f6 Rxg5 Re8 Rc5 g4 Rc3 (`a8a2 h3g2 a2c2 d3d4 c2c1 d4c5 c1c5 d1d8 g7g6 f5f6 c5g5 d8e8 g5c5 g3g4 c5c3`)
- FEN · `r4nk1/2p2ppp/8/2q2PP1/1p1bP3/1P4PB/2P1Q2K/2BR4 w - - 1 33`
- Review · The branch gives the opponent a way to win the pinned pawn. The alternative bishop move is relevant but tells less about the consequence.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | pin (primary) | allows | pawn, king | a2, c2, h2 | 1 | 1 | 109 |
| 2 | material_gain | allows | queen | c1, c5 | 1 | 7 | 66 |
| 3 | rook_seventh | allows | rook | a8, a2 | 0 | 1 | 50 |
| 4 | opens_piece_lines | misses | rook | c1, f4, d1 | 0 | 0 | 43 |
| 5 | builds_pressure | allows | rook, pawn | a8, a2, c2 | 0 | 1 | 43 |

<a id="632391629-53"></a>

### 27.Ke1 · 632391629

- other inaccuracy · +0.20 → -0.31 (drop 0.51)
- Best PV · c6 Na4 (`c5c6 c3a4`)
- Reply PV · Na4 Bf4+ (`c3a4 e3f4`)
- FEN · `8/2k1bppp/8/1PP5/2P5/2n1B3/5PPP/5K2 w - - 3 27`
- Review · Advancing the passer is the actionable improvement. Neither version explains what ties down the defense.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | advances_passer (primary) | misses | pawn | c5, c6 | 0 | 0 | 52 |
| 2 | builds_pressure | allows | knight, pawn | c3, a4, c5 | 0 | 1 | 48 |
| 3 | pawn_chain | misses | pawn | c5, c6 | 0 | 0 | 39 |
| 4 | opens_piece_lines | misses | bishop | c5, c6, e3 | 0 | 0 | 38 |

<a id="188955221636-62"></a>

### 31...d4 · 188955221636

- other inaccuracy · -3.15 → -4.17 (drop 1.02)
- Best PV · Kg7 Bd3 Be7 Kf1 h5 f4 h4 Ke2 hxg3 (`g8g7 f1d3 f8e7 g1f1 h7h5 f2f4 h5h4 f1e2 h4g3`)
- Reply PV · Bd3 Be7 Kf1 Kf8 Ke2 Ke8 Bc4 Kd7 Kd3 Kc6 Ra6+ Kb7 (`f1d3 f8e7 g1f1 g8f8 f1e2 f8e8 d3c4 e8d7 e2d3 d7c6 a4a6 c6b7`)
- FEN · `1r3bk1/5p1p/4p3/2Pp1p2/RP6/6P1/2P2P1P/5BK1 b - - 1 31`
- Review · Both recommend king activity. v2 identifies the direction of the king move.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | activates_king (primary) | misses | king | g8, g7 | 0 | 0 | 48 |

<a id="186760114194-49"></a>

### 25.Rb8+ · 186760114194

- brilliant · +7.57 → +7.91 (drop -0.34)
- Best PV · Rb8+ Bxb8 Qxa3 Rd6 Nxf7 Rb6 Bxb8 Rxb8 Qa6+ Kd7 Qd6+ Ke8 Qxb8+ Kxf7 Qb7+ Ke8 (`b7b8 d6b8 b3a3 d8d6 e5f7 d6b6 f4b8 b6b8 a3a6 c8d7 a6d6 d7e8 d6b8 e8f7 b8b7 f7e8`)
- Reply PV · Bxb8 Qxa3 Rd6 Nxf7 Rb6 Bxb8 Bxh3 Nxh8 Kxb8 Qf8+ Ka7 Qc5 h4 Qc7+ Rb7 Qa5+ Kb8 (`d6b8 b3a3 d8d6 e5f7 d6b6 f4b8 f5h3 f7h8 c8b8 a3f8 b8a7 f8c5 h5h4 c5c7 b6b7 c7a5 a7b8`)
- FEN · `2kr3r/1R3pp1/3bpn2/4Nb1p/3P1B2/qQ5P/P3BPP1/6K1 w - - 1 25`
- Review · The rook offer pulls the bishop off its defense of the queen. v2 links the sacrifice to compensation.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | sound_sacrifice (primary) | played | rook | b7, b8 | -5 | 0 | 140 |
| 2 | deflection (secondary) | played | queen | b7, b8, a3 | 10 | 0 | 129 |
| 3 | material_gain | played | queen | b3, a3 | 10 | 2 | 122 |

<a id="4141809869-29"></a>

### 15.Bd2 · 4141809869

- brilliant · +8.16 → +8.26 (drop -0.10)
- Best PV · Bd2 Qb2 Rb1 Qa2 Nb5 Qe6 Rc1 b6 Bc4 Bb7 f3 Rc8 Bxe6 Rxc1 Qxc1 fxe6 (`c1d2 c3b2 a1b1 b2a2 d4b5 a2e6 b1c1 b7b6 e2c4 c8b7 f2f3 a8c8 c4e6 c8c1 d1c1 f7e6`)
- Reply PV · Qb2 Nb5 b6 Rb1 Qa2 Bf3 Rb8 Rc1 Nc5 Nc7+ Kf8 O-O (`c3b2 d4b5 b7b6 a1b1 b2a2 e2f3 a8b8 b1c1 a6c5 b5c7 e8f8 e1g1`)
- FEN · `r1b1k2r/pp1p1p1p/n2P1p2/4p3/3N4/P1q1P3/4BPPP/R1BQK2R w KQkq - 2 15`
- Review · Blocking check and protecting the rook are both concrete observations. The sentence leaves out why the block was worth choosing.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | prevents_material_loss (primary) | prevents | rook | c1, d2, a1 | 5 | 0 | 110 |
| 2 | defends_piece | played | rook | c1, d2, a1 | 0 | 0 | 70 |
| 3 | attacks_piece | played | bishop, queen | c1, d2, c3 | 0 | 0 | 65 |
| 4 | check_evasion | played | bishop | c1, d2, c3 | 0 | 0 | 45 |

<a id="188556186124-32"></a>

### 16...Bxh3 · 188556186124

- brilliant · +1.54 → +2.03 (drop -0.49)
- Best PV · Bxh3 Ne5 Bxe5 Rxe5 Nxe5 dxe5 Bg4 f3 (`d7h3 f3e5 g7e5 e2e5 c6e5 d4e5 h3g4 f2f3`)
- Reply PV · Ne5 Bxe5 Rxe5 Nxe5 dxe5 Bf5 Be2 Bg4 f3 (`f3e5 g7e5 e2e5 c6e5 d4e5 h3f5 d3e2 f5g4 f2f3`)
- FEN · `r1q2rk1/3bp1bp/ppn3p1/3p3n/3P1p2/1NPB1N1P/PP1QRPPB/4R1K1 b - - 5 16`
- Review · The bishop offer is real even though the reply declines it. v2 also explains the material gained in the recorded continuation.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | sound_sacrifice (primary) | played | bishop | d7, h3 | -1 | 0 | 118 |
| 2 | material_gain (secondary) | played | rook | c6, e5 | 3 | 4 | 90 |

<a id="188601245658-41"></a>

### 21.Be6+ · 188601245658

- great · Ratings 1269 / 1233 · +6.36 → +6.81 (drop -0.45)
- Best PV · Be6+ Qxe6 Rxe6 Rxf2 Kxf2 g3+ Qxg3 hxg3+ Kxg3 Ne5 Rf6 c5 Re1 Rg8+ Kh2 (`c4e6 f5e6 e1e6 f8f2 g1f2 g4g3 h2g3 h4g3 f2g3 c6e5 e6f6 c7c5 b1e1 h8g8 g3h2`)
- Reply PV · Qxe6 Rxe6 Rxf2 Kxf2 g3+ Qxg3 hxg3+ Kxg3 Rg8+ Kh2 a5 Rf1 axb4 Re4 Ne5 Bc1 bxa3 (`f5e6 e1e6 f8f2 g1f2 g4g3 h2g3 h4g3 f2g3 h8g8 g3h2 a7a5 b1f1 a5b4 e6e4 c6e5 b2c1 b4a3`)
- FEN · `2k2r1r/ppp5/2np4/5q2/1PBp2pp/P2P3P/1BP2PPQ/1R2R1K1 w - - 2 21`
- Review · The bishop attacks the queen with check. The reply takes the bishop, so a claim about a forced fork payoff needs care.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | attacks_piece (primary) | played | bishop, queen | c4, e6, f5 | 0 | 0 | 65 |

<a id="188955992070-50"></a>

### 25...Rxf5 · 188955992070

- great · -0.65 → -0.46 (drop -0.19)
- Best PV · Rxf5 Rxf5 (`f8f5 f1f5`)
- Reply PV · Rxf5 Qg6 (`f1f5 g7g6`)
- FEN · `1r3r2/2k3q1/1p1p3p/2pPpR2/2P3n1/2P5/1Q4PP/2B2RK1 b - - 6 25`
- Review · The immediate rook trade balances materially. Neither sentence explains the positional reason to trade.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | equal_trade (primary) | played | rook | f8, f5 | 0 | 0 | 47 |

<a id="188975339656-30"></a>

### 15...Rg8 · 188975339656

- great · -1.18 → -1.00 (drop -0.18)
- Best PV · Rg8 Bc3 Nf5 Qe1 Be4 Rd1 f6 Ba5 Qb7 Qc3 Kf7 Qd2 d6 Ne1 Ne5 Bc3 Rad8 (`h8g8 g7c3 e7f5 d1e1 b7e4 a1d1 f7f6 c3a5 c7b7 e1c3 e8f7 c3d2 d7d6 f3e1 g4e5 a5c3 a8d8`)
- Reply PV · Bc3 Nf5 (`g7c3 e7f5`)
- FEN · `r3k2r/1bqpnpB1/p3p3/2p4p/2P3nP/1P3NP1/P3PPB1/R2Q1RK1 b kq - 0 15`
- Review · The threatened rook moves out of reach. Both convey the relevant defense.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | prevents_material_loss (primary) | prevents | rook | h8, g8 | 5 | 0 | 110 |
| 2 | saves_piece | played | rook | h8, g8 | 0 | 0 | 76 |
| 3 | attacks_piece | played | rook, bishop | h8, g8, g7 | 0 | 0 | 65 |
| 4 | rook_file | played | rook | h8, g8 | 0 | 0 | 53 |

<a id="188989652876-42"></a>

### 21...Qxe2 · 188989652876

- best · -2.34 → -2.57 (drop 0.23)
- Best PV · Qxe2 Rxe2 g6 Ne1 Re8 Kf1 Kf8 Bc2 a5 Nd3 Rxe2 Kxe2 Ke7 f4 Kd6 Nf2 Ke7 (`e8e2 e1e2 g7g6 f3e1 c8e8 g1f1 g8f8 d3c2 a6a5 e1d3 e8e2 f1e2 f8e7 f2f4 e7d6 d3f2 d6e7`)
- Reply PV · Rxe2 g6 Ne1 a5 Bc2 Re8 Kf1 Rxe2 Kxe2 Ne8 g4 Nd6 f4 Kg7 Nf3 f5 gxf5 gxf5 Ne5 Nb8 Kd3 Kf6 Kd2 (`e1e2 g7g6 f3e1 a6a5 d3c2 c8e8 g1f1 e8e2 f1e2 f6e8 g2g4 e8d6 f2f4 g8g7 e1f3 f7f5 g4f5 g6f5 f3e5 d7b8 e2d3 g7f6 d3d2`)
- FEN · `2r1q1k1/3n1pp1/p4n1p/2pP4/1pP5/1P1B1N2/P3QPPP/4R1K1 b - - 2 21`
- Review · The queen exchange is equal. v2 names the pieces, though neither explains whether it helps the endgame.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | equal_trade (primary) | played | queen | e8, e2 | 0 | 0 | 47 |

<a id="872633723-49"></a>

### 25.Bg3 · 872633723

- best · +0.59 → +0.79 (drop -0.20)
- Best PV · Bg3 Bd7 Ne5 Rec8 Qd4 Bb5 Rab1 Be8 h3 a3 Ra1 Ba4 Rd2 f6 Ng6 Rc4 (`h4g3 c8d7 f3e5 e8c8 c5d4 d7b5 a1b1 b5e8 h2h3 a4a3 b1a1 e8a4 d1d2 f7f6 e5g6 c8c4`)
- Reply PV · Bd7 Ne5 Rac8 Qd4 Red8 Nxd7 Rxd7 h4 Rc4 Qb2 Qf5 Rac1 (`c8d7 f3e5 a8c8 c5d4 e8d8 e5d7 d8d7 h2h4 c8c4 d4b2 e6f5 a1c1`)
- FEN · `r1b1r1k1/p4pp1/1n1Pq2p/2Q5/p6B/4PN2/5PPP/R2R2K1 w - - 1 25`
- Review · Neither version says why the bishop is useful on its new square.
- The coach used fallback copy.

<a id="187938746770-89"></a>

### 45.Qe2 · 187938746770

- best · +5.58 → +5.59 (drop -0.01)
- Best PV · Qe7+ Kg6 Qe8+ Kh6 Qe2 Kg7 g3 Qc7 Qd2 h6 Kg2 Qe5 Qd1 Qxb2 Qd7+ Kg6 (`e8e7 g7g6 e7e8 g6h6 e8e2 h6g7 g2g3 c1c7 e2d2 h7h6 h2g2 c7e5 d2d1 e5b2 d1d7 g7g6`)
- Reply PV · Qc5 g3 Qd6 h4 f4 g4 Qe5 Qd1 f5 (`c1c5 g2g3 c5d6 h3h4 f5f4 g3g4 d6e5 e2d1 f6f5`)
- FEN · `4Q3/6kp/5p2/p4p2/Pp6/5B1P/1P3PPK/2q5 w - - 4 45`
- Review · Both identify protection of an attacked pawn. The continuation does not call for a more elaborate tactical story.

| Rank | Fact | Branch | Pieces | Squares | Gain | Ply | Score |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: |
| 1 | defends_piece (primary) | played | pawn | e8, e2, b2 | 0 | 0 | 58 |
