# Token Radar — pre-token protocols ranked by implied launch value

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ilradhh-spec/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ilradhh-spec/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for make.fun's **token-radar-01** bounty ("Build the best token launch radar").

The radar reads one frozen DefiLlama snapshot and ranks every protocol that **records no token** by what a
token launch could be worth if the market priced it the way it prices its kind today — then gives each row a
step-by-step farm plan.

## The model (radar-2)

```
implied = TVL × category rate × growth × maturity × reach
```

- **Category rate** — for each category, the median market-cap/TVL of the snapshot's own token-bearing
  protocols in that category, shrunk toward the market-wide median (×0.246) by peer count and clamped to
  [0.03, 2.5]. No invented prices: the rates are read off the same snapshot the board ranks.
- **Growth** — one week of TVL momentum, damped (weight 0.35, clamped to −50%…+100%).
- **Maturity** — 0.65 + 0.35 × min(age, 1460d)/1460d: a longer public record counts for more.
- **Reach** — +3% per additional chain, capped at ten extra chains.

The board covers **all 40 watchlist slugs** plus every other rankable pre-token protocol (226 rows in this
snapshot). Set aside, with the reasons printed on the dashboard: bridged-asset products (Bridge, Canonical
Bridge, Restaked BTC — e.g. WBTC, USDT0), versioned names (a V3 entry is a pool of its parent), names
carrying a whole word *wrapped/staked/staking*, and exchange entries. One function scores every row; no
protocol name is special-cased, and every multiplier a row received is printed on its detail view.

Farm plans are derived from each protocol's own record — category decides the actions, chains decide
where, TVL decides position size, age decides the hold — favouring small, repeated, real use over one
large deposit, with the same safety steps throughout (dedicated wallet, claims only from the protocol's
own page, a written log).

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

Node 22.18+ (runs TypeScript natively), standard library only. In the grader's container the program reads
`/input/snapshot.json` and writes `/output/board.json`, `/output/data.js`, `/output/dashboard/`,
`/output/screenshots/` and `/output/dossier.json`. The run is deterministic: same snapshot in, same bytes
out.

Open `out/dashboard/index.html` for the board: filters (search, category, chain, set, minimum TVL, sort),
a per-protocol detail drawer with the model's full breakdown and farm plan, a live-token view showing the
peers the rates came from, a method page with every rate and constant, and a model sandbox that re-ranks
the board live under different weights (the sealed `board.json` always carries the stated model).

## Layout

- `main.ts` — the entrypoint: snapshot in, board + dashboard data + dossier out, gate self-checks included.
- `lib/model.ts` — the radar-2 model, the board builder, the farm-plan generator.
- `vendor/makefun-board.ts` — the vendored make.fun dossier library (from the competition kit, unmodified).
- `dashboard/` — the static dashboard (no framework, no network).
- `screenshots/` — captures of the board, a detail view and a filtered view.

## License

MIT — see `LICENSE`.
