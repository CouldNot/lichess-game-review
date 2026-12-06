// Shared helpers for the calibration scripts.
export function parsePgn(pgn) {
  return pgn.replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, ' ')
    .split(/\s+/).filter(Boolean);
}
export function readJsonl(file, fs) {
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
