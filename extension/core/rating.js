// Lichess rating -> chess.com rating for the same time control, from ChessGoals' rating comparison
// (https://chessgoals.com/rating-comparison/, updated July 2026). ChessGoals ranks players who have
// active accounts on both sites (RD < 150) and matches them rank for rank, with chess.com blitz as
// the common column. About 50% of players fall within roughly +/-70 to +/-135 points of a row.

// Columns: chess.com blitz, chess.com bullet, chess.com rapid,
//          lichess blitz, lichess bullet, lichess rapid, lichess classical
const TABLE = [
  [500, 550, 815, 1090, 1060, 1290, 1505],
  [600, 615, 905, 1160, 1120, 1360, 1540],
  [700, 685, 995, 1225, 1180, 1425, 1575],
  [800, 760, 1085, 1290, 1240, 1490, 1610],
  [900, 840, 1170, 1360, 1305, 1555, 1650],
  [1000, 920, 1255, 1425, 1375, 1615, 1690],
  [1100, 1010, 1340, 1490, 1445, 1680, 1730],
  [1150, 1055, 1380, 1525, 1480, 1710, 1750],
  [1200, 1100, 1420, 1555, 1515, 1740, 1770],
  [1250, 1145, 1460, 1590, 1550, 1765, 1795],
  [1300, 1195, 1500, 1620, 1585, 1795, 1815],
  [1350, 1240, 1540, 1655, 1625, 1825, 1835],
  [1400, 1290, 1580, 1685, 1660, 1850, 1860],
  [1450, 1340, 1620, 1720, 1700, 1880, 1880],
  [1500, 1385, 1655, 1755, 1735, 1905, 1900],
  [1550, 1435, 1690, 1785, 1775, 1935, 1925],
  [1600, 1485, 1730, 1820, 1815, 1960, 1945],
  [1650, 1540, 1765, 1850, 1855, 1990, 1970],
  [1700, 1590, 1800, 1885, 1890, 2015, 1990],
  [1750, 1640, 1835, 1915, 1930, 2040, 2015],
  [1800, 1690, 1870, 1950, 1970, 2065, 2035],
  [1850, 1745, 1900, 1980, 2010, 2090, 2055],
  [1900, 1795, 1935, 2015, 2050, 2115, 2080],
  [1950, 1850, 1965, 2045, 2095, 2140, 2100],
  [2000, 1900, 1995, 2080, 2135, 2165, 2120],
  [2100, 2005, 2055, 2145, 2215, 2215, 2165],
  [2200, 2110, 2110, 2210, 2300, 2260, 2205],
  [2300, 2215, 2165, 2275, 2380, 2310, 2245],
  [2400, 2320, 2215, 2340, 2465, 2355, 2280],
  [2500, 2425, 2260, 2410, 2550, 2400, 2320],
  [2600, 2530, 2300, 2475, 2635, 2445, 2350],
  [2700, 2630, 2340, 2540, 2715, 2490, 2385],
  [2800, 2725, 2375, 2610, 2800, 2530, 2415],
  [2900, 2825, 2405, 2675, 2885, 2575, 2440],
  [3000, 2915, 2430, 2745, 2970, 2615, 2465],
];
const COL = { ccBlitz: 0, ccBullet: 1, ccRapid: 2, liBlitz: 3, liBullet: 4, liRapid: 5, liClassical: 6 };

// Piecewise-linear lookup from one column to another; beyond the table, the end segment is extended.
function lookup(x, from, to) {
  let i = 1;
  while (i < TABLE.length - 1 && x > TABLE[i][from]) i++;
  const [a, b] = [TABLE[i - 1], TABLE[i]];
  return a[to] + (b[to] - a[to]) * (x - a[from]) / (b[from] - a[from]);
}

// lichess speed -> [lichess column, chess.com column]
const SPEED = {
  ultraBullet: ['liBullet', 'ccBullet'],
  bullet: ['liBullet', 'ccBullet'],
  blitz: ['liBlitz', 'ccBlitz'],
  rapid: ['liRapid', 'ccRapid'],
  classical: ['liClassical', 'ccRapid'],
  correspondence: ['liClassical', 'ccRapid'],
};

export const UNKNOWN_RATING = 1500;   // lichess's starting rating, for unrated or anonymous players
const MIN = 100;

/** A lichess rating in the given speed -> the equivalent chess.com rating for that time control. */
export function chessComRating(lichessRating, speed = 'blitz') {
  const r = Number.isFinite(lichessRating) ? lichessRating : UNKNOWN_RATING;
  const [li, cc] = SPEED[speed] ?? SPEED.blitz;
  const blitz = lookup(r, COL[li], COL.ccBlitz);
  return Math.max(MIN, Math.round(cc === 'ccBlitz' ? blitz : lookup(blitz, COL.ccBlitz, COL[cc])));
}
