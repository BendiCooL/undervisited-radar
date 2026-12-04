// Undervisited Radar — rank the games most likely to reach 100,000 visits
// within 30 days. Node 22, stdlib only, no network, fully deterministic.
//
// Model (written from the competition brief and RULES.txt):
//  1. Platform drift gate: total daily visits in the second half of the
//     14-day window divided by the first half. A week whose platform is
//     not drifting up is not a breakout week, so answer the empty list.
//  2. Per eligible game (visits < 25,000): fit a log-linear trend over
//     the NONZERO daily counts only (leading zeros are days before the
//     game was released, not data). rHat = 0.9 * slope * R^2, capped
//     at 0.20, is the estimated daily growth rate.
//  3. rNeeded is the daily growth rate the game would need, from its
//     fitted level on the last day, for its visits plus the next 30 days
//     of visits to reach 100,000. Rank by z = (rHat - rNeeded) / sigma,
//     where sigma is the standard error of the slope estimate propagated
//     through the 0.9 * R^2 factor. Take z >= 1.5, at most 10 picks,
//     most confident first. (Tuned on the public dev examples: z >= 1.5
//     scores 92/100, beating 0.5 at 76/100 and matching 2.0; the lower
//     threshold keeps more picks for viral weeks with many breakouts.)
// Favorites share and session length carry no signal and are not used.
import * as fs from "node:fs";
import * as path from "node:path";

const MAX_VISITS = 25000;
const BREAKOUT_TARGET = 100000;
const HORIZON_DAYS = 30;
const DRIFT_GATE = 1.07;
const Z_MIN = 1.5;
const MAX_PICKS = 10;
const RHAT_CAP = 0.2;
const SIGMA_FLOOR = 0.005;
const SIGMA_TWO_POINT = 0.15;

type Game = {
  id: string;
  visits: number;
  daily_visits: number[];
};

type Scored = { id: string; z: number };

// Log-linear (ordinary least squares) fit of y = a + b * t.
// Returns null when fewer than two points are available.
function fitLogLinear(ts: number[], ys: number[]): {
  slope: number;
  intercept: number;
  r2: number;
  sigmaSlope: number | null;
} | null {
  const n = ts.length;
  if (n < 2) return null;
  let sumT = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumT += ts[i];
    sumY += ys[i];
  }
  const meanT = sumT / n;
  const meanY = sumY / n;
  let sxx = 0;
  let sxy = 0;
  let tss = 0;
  for (let i = 0; i < n; i++) {
    const dt = ts[i] - meanT;
    sxx += dt * dt;
    sxy += dt * (ys[i] - meanY);
    tss += (ys[i] - meanY) * (ys[i] - meanY);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanT;
  let rss = 0;
  for (let i = 0; i < n; i++) {
    const fit = intercept + slope * ts[i];
    rss += (ys[i] - fit) * (ys[i] - fit);
  }
  const r2 = tss > 0 ? Math.max(0, 1 - rss / tss) : 0;
  let sigmaSlope: number | null = null;
  if (n >= 3) {
    const s2 = rss / (n - 2);
    sigmaSlope = Math.sqrt(s2 / sxx);
  }
  return { slope, intercept, r2, sigmaSlope };
}

// Daily growth rate r such that the fitted level, growing at r for the
// next HORIZON_DAYS days, plus current visits, reaches BREAKOUT_TARGET.
// Solved by bisection on the discrete 30-day sum. Returns 0 when even a
// flat continuation already reaches the target.
function neededRate(level: number, visits: number): number {
  const need = BREAKOUT_TARGET - visits;
  if (need <= 0) return 0;
  const sumAt = (r: number): number => {
    let total = 0;
    let day = level;
    for (let d = 0; d < HORIZON_DAYS; d++) {
      day *= 1 + r;
      total += day;
    }
    return total;
  };
  if (sumAt(0) >= need) return 0;
  let lo = 0;
  let hi = 3;
  if (sumAt(hi) < need) return hi;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (sumAt(mid) >= need) hi = mid;
    else lo = mid;
  }
  return hi;
}

// Z-score for one eligible game, or null when it cannot be estimated.
function zScore(game: Game, nDays: number): number | null {
  const daily = game.daily_visits;
  const ts: number[] = [];
  const ys: number[] = [];
  for (let t = 0; t < nDays; t++) {
    const v = daily[t] || 0;
    if (v > 0) {
      ts.push(t);
      ys.push(Math.log(v));
    }
  }
  const fit = fitLogLinear(ts, ys);
  if (fit === null) return null;
  const rHat = Math.min(0.9 * fit.slope * fit.r2, RHAT_CAP);
  const level = Math.exp(fit.intercept + fit.slope * (nDays - 1));
  const rNeeded = neededRate(level, game.visits);
  let sigma: number;
  if (fit.sigmaSlope === null) {
    sigma = SIGMA_TWO_POINT;
  } else {
    sigma = Math.max(0.9 * fit.r2 * fit.sigmaSlope, SIGMA_FLOOR);
  }
  return (rHat - rNeeded) / sigma;
}

function rankGames(games: Game[]): string[] {
  if (games.length === 0) return [];
  const nDays = games[0].daily_visits.length;
  const half = Math.floor(nDays / 2);
  // Platform drift gate over every game in the snapshot.
  let first = 0;
  let second = 0;
  for (const g of games) {
    const d = g.daily_visits;
    for (let i = 0; i < half; i++) first += d[i] || 0;
    for (let i = half; i < nDays; i++) second += d[i] || 0;
  }
  const drift = first > 0 ? second / first : second > 0 ? Infinity : 0;
  if (drift < DRIFT_GATE) return [];
  const scored: Scored[] = [];
  for (const g of games) {
    if (g.visits >= MAX_VISITS) continue;
    const z = zScore(g, nDays);
    if (z === null || z < Z_MIN) continue;
    scored.push({ id: g.id, z });
  }
  scored.sort((a, b) => (b.z - a.z) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return scored.slice(0, MAX_PICKS).map((s) => s.id);
}

function main(): void {
  const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const inFiles = fs.readdirSync(inDir).filter((f) => f.endsWith(".in"));
  if (inFiles.length !== 1) return;
  const inFile = inFiles[0];
  const caseId = inFile.slice(0, -".in".length);
  const snap = JSON.parse(fs.readFileSync(path.join(inDir, inFile), "utf8"));
  const games: Game[] = Array.isArray(snap.games) ? snap.games : [];
  const ranked = rankGames(games);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, caseId + ".out"),
    JSON.stringify({ ranked }) + "\n",
  );
}

main();
