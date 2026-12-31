# Ascension — notes for Claude Code

Browser city/nation builder (three.js + TypeScript), SimCity/Pharaoh-style economy with
Empire Earth's late ages (Industrial → Digital → Nano → Space). Design in `docs/DESIGN.md`,
roadmap and balance notes in `docs/PLAN.md`, player-facing summary in `README.md`.
Keep README and PLAN up to date with every change that players or balance would notice.

## Commands

- Node 24 (`.nvmrc`, same as CI). Distro Node builds may lack TypeScript stripping
  (`ERR_NO_TYPESCRIPT`, every test fails): use nvm's Node, e.g. `nvm use`.
- `npm install`, then `npm run dev` (Vite) to play at http://localhost:5173
- `npm run inspect` reports on the game open in the browser on the dev server (read only; `-- --save f.json` keeps it).
  The dev server doesn't reload the page on code changes (that would restart the player's game): reload by hand.
- `npm run typecheck` (three tsconfigs: app, sim, node tools)
- `npm test` (node:test, no browser; must stay green)
- `npm run docs` regenerates `docs/TECH_TREE.md` from the data; a test fails if it is stale,
  so run it after changing anything in `src/data/`
- Balance: `node --experimental-strip-types --no-warnings tools/tournament.ts [games] [size] [years] [difficulty] [biomes] [jobs]`
  - `jobs` = games run in parallel (one process each, up to ~0.5 GB each); default half the cores,
    capped by free memory. Using every core on a busy machine has run out of memory.
  - `SPREAD=1` a new map every game (else each map is played 4 times, every strategy in every seat)
  - `PLAY_ON=1` keep playing after a win (to time the ages)
  - e.g. `SPREAD=1 node --experimental-strip-types --no-warnings tools/tournament.ts 24 256 70 normal temperate,arid,lakeland,alpine`
- `tools/headless.ts` one AI-only game with stats; `tools/play.ts` play a nation from the CLI
- URL options for watching AI play: `?mode=city&spectate=1&fog=0&seed=7`

## Architecture rules

- `src/sim/` never imports three.js or touches the DOM; it is deterministic (15 Hz ticks,
  `world.rng` for all randomness, no `Math.random`, no WeakMaps for game state). Replays and
  saves depend on it. Saves use structuredClone: new state fields must be optional or
  migrated with `??=`.
- AI pacing fields live on the saved bot state (`BotState` and intersections), not module state.
- Economy data tables are in `src/data/city.ts` (buildings, `AGE_STEPS`, `VICTORY`, house levels).
- AI: `src/ai/cityBot.ts` (`botStep` → embargo, spies, policy, military, town). `botTrace`
  (exported) records why a nation skipped each building it wanted: set `botTrace.player`.

## Current balance state (see PLAN.md for history)

48 rotation games × 70 years, all nations under gradual unlocks (`GRADUAL=1`, as in a normal game), town orders every 30 s
(`DIFFICULTY.build`, Normal): Digital ~1968, Nano ~1998 (41 games), Space in 26 of 48 (~2010); 25 games end on points in 2020.
Economic, federation and domination wins need the Space Age (`VICTORY.minAge = 3`).
Wins (12 maps, every strategy in every seat, national road upkeep): Traders 9, Builders 13, Expansionists 8, Warlords 18;
the version just before, same maps: 9 / 10 / 14 / 15. Warlords lead in both; watch Expansionists (PLAN.md §4).
Open items: rivals build their first Maintenance Depot very late (roads at ~40% condition until then); rivals are slow in the late ages (an order pace that picks up as nations grow is the likely fix); early conquests can end a game before the late ages.
- Tournament runs take ~0.4 GB per job and ~20 min per full 70-year game; use `CACHE=dir` so a
  stopped run resumes, and judge balance changes on 48 rotation games (±2–3 wins of noise per strategy).

## Git

Commit in small steps with clear messages and push to `main` (CI deploys to GitHub Pages).
