# Undervisited Radar — Rank the Next Breakout

[![make.fun](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/BendiCooL/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/BendiCooL/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

A single self-contained `main.ts` (Node 22, stdlib only, no network,
deterministic) that reads one Roblox game snapshot from `/input/<id>.in`
and writes its ranked answer to `/output/<id>.out`.

## The model

Fitted on the 13 public dev examples (ex1 + p01–p12). Two ideas do the
work:

1. **Platform drift decides the week kind.** Total daily visits across
   the snapshot, second half of the window vs first half. Drift below
   1.07 means a no-breakout week, so the answer is the empty list
   (which scores 1 on such weeks, while any pick scores 0). All three
   no-breakout practice weeks sit below 1.07; all nine breakout weeks
   sit above it.
2. **A z-score ranks the games.** For each eligible game
   (visits < 25,000) fit a log-linear trend over its *nonzero* days
   only — leading zeros are pre-release days, not data, and using them
   inflates the slope of new launches that fade after release. The
   estimated sustained growth rate is `rHat = 0.9 * slope * R^2`,
   clipped to [0, 0.20]. `rNeeded` is the rate that would carry the
   game from its current level (last-3-days mean) to 100,000 total
   visits in 30 days. Games are ranked by
   `z = (rHat - rNeeded) / sigma`, where sigma widens for noisy fits
   and short histories; games with `z >= 0.5` are output, at most 10,
   best first.

Favorites share and session length were tested against the practice
outcomes and carry no usable signal for the growth rate, so they are
not used. Games that are flat at the snapshot and only start rising
afterwards are unpredictable by construction and are not chased.

## Dev results

- ex1: exact answer `["g114"]` (score 1).
- p01–p12 at bar 0.4: 7 of 12 pass (p04, p07, p08, p09 clear 0.4;
  p03 at 0.36 just under; p01, p02, p05, p06 below bar).
- All three no-breakout weeks answered empty (score 1 each).

Dev total: 60 / 100 (ex1 4 pts + 7 × 8 pts).
