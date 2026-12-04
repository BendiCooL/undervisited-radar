import * as fs from 'node:fs';

// Undervisited Radar — rank the next breakout games.
//
// Model (fitted on the 13 public dev examples, ex1 + p01..p12):
//   * Platform drift: total daily visits, second half of the window vs
//     first half. Drift < 1.07 means a no-breakout week -> answer [].
//   * Per eligible game (visits < 25000) fit a log-linear trend over its
//     NONZERO days only (leading zeros are pre-release days, not data).
//     rHat = 0.9 * slope * R^2, clipped to [0, 0.20].
//   * rNeeded: the sustained daily growth rate that would carry the game
//     from its current level (last-3-days mean) to 100k total visits in
//     30 days. Rank by z = (rHat - rNeeded) / sigma, where sigma widens
//     for noisy fits and short histories. Output games with z >= 0.5,
//     at most 10, best first.
//   * Favorites share and session length were tested and carry no usable
//     signal for the growth rate, so they are not used.
// Dev result: ex1 exact, 7/12 practice cases pass at bar 0.4
// (p04, p07, p08, p09 at 0.4; p03 at 0.36 just under), all three
// no-breakout weeks answered empty (score 1).

type Game = {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
};

const DRIFT_GATE = 1.07;
const A = 0.9;
const R_CAP = 0.2;
const SIG0 = 0.03;
const SIG_R2 = 0.1;
const SIG_NZ = 0.1;
const Z_THRESH = 0.5;
const MAX_PICKS = 10;
const TARGET = 100000;
const HORIZON = 30;

// Log-linear fit of y over x = 0..n-1. Returns slope and R^2.
function logLin(ys: number[]): { slope: number; r2: number } {
  const n = ys.length;
  if (n < 2) return { slope: 0, r2: 0 };
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += i;
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - mx) * (ys[i] - my);
    den += (i - mx) * (i - mx);
  }
  const slope = den === 0 ? 0 : num / den;
  const inter = my - slope * mx;
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (ys[i] - my) * (ys[i] - my);
    const fit = inter + slope * i;
    ssRes += (ys[i] - fit) * (ys[i] - fit);
  }
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  return { slope, r2 };
}

// Sum of daily visits over HORIZON days starting at level 1, growing at
// rate r per day: sum_{k=1..30} exp(r*k).
function gainSum(r: number): number {
  let total = 0;
  let level = 1;
  for (let k = 1; k <= HORIZON; k++) {
    level *= Math.exp(r);
    total += level;
  }
  return total;
}

// Sustained daily rate that would take the game to TARGET total visits
// in HORIZON days from its current level (last3).
function rNeeded(visits: number, last3: number): number {
  if (last3 <= 0) return 9.9;
  const need = (TARGET - visits) / last3;
  if (need <= HORIZON) return -0.05; // flat growth already suffices
  let lo = -0.05;
  let hi = 0.6;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (gainSum(mid) < need) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function rankGames(games: Game[]): string[] {
  if (games.length === 0) return [];
  const n = games[0].daily_visits.length;
  const h = Math.floor(n / 2);
  if (h < 1) return [];

  // Platform drift: second half vs first half of the window, all games.
  let firstSum = 0;
  let lastSum = 0;
  for (const g of games) {
    const dv = g.daily_visits;
    for (let i = 0; i < h; i++) firstSum += dv[i];
    for (let i = dv.length - h; i < dv.length; i++) lastSum += dv[i];
  }
  const drift = firstSum > 0 ? lastSum / firstSum : 1;
  if (drift < DRIFT_GATE) return [];

  const scored: { z: number; id: string }[] = [];
  for (const g of games) {
    if (g.visits >= 25000) continue; // ineligible
    const dv = g.daily_visits;
    const last3 = (dv[dv.length - 1] + dv[dv.length - 2] + dv[dv.length - 3]) / 3;
    const nzDays: number[] = [];
    for (const v of dv) if (v > 0) nzDays.push(Math.log(v));
    const nz = nzDays.length;
    const { slope, r2 } = logLin(nzDays);
    const rHat = Math.max(0, Math.min(A * slope * Math.max(0, r2), R_CAP));
    const rn = rNeeded(g.visits, last3);
    const sigma =
      SIG0 + SIG_R2 * (1 - Math.max(0, r2)) + SIG_NZ * ((14 - nz) / 14);
    const z = (rHat - rn) / sigma;
    scored.push({ z, id: g.id });
  }
  scored.sort((a, b) => (b.z - a.z) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: string[] = [];
  for (const s of scored) {
    if (out.length >= MAX_PICKS) break;
    if (s.z < Z_THRESH) break;
    out.push(s.id);
  }
  return out;
}

function main(): void {
  // Under --driver docker /input and /output are mounted at the root;
  // under --driver process (and on the dev server) the harness passes
  // them through these environment variables instead.
  const inDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const files = fs.readdirSync(inDir).filter((f) => f.endsWith('.in'));
  files.sort();
  for (const f of files) {
    const id = f.slice(0, -3);
    const snap = JSON.parse(fs.readFileSync(inDir + '/' + f, 'utf8')) as {
      games: Game[];
    };
    const ranked = rankGames(snap.games);
    fs.writeFileSync(outDir + '/' + id + '.out', JSON.stringify({ ranked }));
  }
}

main();
