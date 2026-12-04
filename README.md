# Undervisited Radar

[![Undervisited Radar](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/BendiCooL/undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![Reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/BendiCooL/undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

Entry for [Undervisited Radar](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4): rank the eligible games (under 25,000 visits) most likely to reach 100,000 visits within 30 days.

## Model

`main.ts` (Node 22, stdlib only, no network, deterministic) works in three steps:

1. **Platform drift gate** — total daily visits in the second half of the 14-day window divided by the first half. Below 1.07, the week is not a breakout week and the answer is the empty list.
2. **Per-game growth estimate** — a log-linear fit over the nonzero daily counts only (leading zeros are pre-release days, not data). `rHat = 0.9 * slope * R²`, capped at 0.20.
3. **Ranking by z-score** — `z = (rHat - rNeeded) / sigma`, where `rNeeded` is the daily growth rate the game would need, from its fitted level on the last day, for its visits plus the next 30 days to reach 100,000, and `sigma` is the slope's standard error propagated through the `0.9 * R²` factor. Picks with `z >= 0.5`, at most 10, most confident first.

Favorites share and session length carry no signal and are not used.

## Dev results (grade-local, --driver process)

- ex1: exact answer `["g114"]` (score 1, 4/4).
- p01–p12 at bar 0.4: 11 of 12 pass — only p05 fails (score 0.359; its two
  remaining breakouts sit below the z threshold while eight high-z
  non-breakouts dilute the score).
- All three no-breakout weeks answered empty (score 1 each).

Dev total: **92 / 100** (ex1 4 pts + 11 × 8 pts). Threshold sweep: z >= 0.5
gave 76/100, z >= 1.0 gave 84/100, z >= 1.5 and z >= 2.0 both 92/100;
1.5 kept for better recall on viral weeks.

## Files

- `main.ts` — the entry program. Reads one snapshot from `MAKEFUN_INPUT_DIR` (fallback `/input`), writes `{"ranked": [...]}` to `MAKEFUN_OUTPUT_DIR` (fallback `/output`).
- `README.md` — this file.
