# National road upkeep and rail links: implementation plan

**Goal:** depots keep up all the nation's roads at a level set by capacity against need; rail links regions as fully as roads.
**Spec:** `docs/superpowers/specs/2026-12-31-national-roads-and-rail-links-design.md`
**Constraints:** `src/sim` deterministic, no DOM; new saved fields optional; `npm test`, `npm run typecheck` green; `npm run docs` after data changes.

## Review focus

- Your busy road through unclaimed land: still mended (by the nation whose network it is on).
- Depots without workers: the advice asks for workers, not more depots.
- An old save: loads, roads drift from their present condition.
- Track cut while a crew is on it: the crew goes home, the site can get another.
- Another nation's station on the same track: networks never merge across nations.

## Part 1: roads

- [ ] **Sim.** New `src/sim/city/roadCare.ts`: `updateRoadCare(world, sec)` (every `ROAD.careEvery` s) and
  `roadCare(world, player): { tiles, need, capacity, level, depots, coming, needed, staff }`; takes `roadsByOwner` from `economy.ts`.
  Need = tiles x ageing + smoothed truck wear (`PlayerCity.roadTraffic`, counted by `moveTrucks`). Target for a tile
  = `ageFloor + (1 - ageFloor) x level`; above it ages down, below it mends by `mend x level x (target - condition)` a second.
  Tests (`tests/roadCare.test.ts`): no depot, enough, too few in between, unstaffed, far-off tile, traffic raises need, free land, old save.
- [ ] **AI.** Depot orders: fewer than `needed`, and more than 150 road tiles.
- [ ] **UI.** `roadWear.ts` summarises the level; advice, roads card, depot panel, toast, map legend; depot reach removed.
- [ ] README, PLAN, TECH_TREE, commit. Start 48 rotation games.

## Part 2: rail

- [ ] **Networks.** `joinNetworks(world)` in new `src/sim/city/railLinks.ts`, each second after road access: sets `city.rail` for stations
  and offices, and merges `city.comp` per owner through finished stations. Tests (`tests/railLinks.test.ts`): workers, power shared; cut
  splits; other nation's station does not join.
- [ ] **Crews.** `railTrip(world, home, idx, wanted): { site, path } | null`: cheapest trip by road and rail legs, changing at finished
  stations, within the trip limit in road-tile time. Crew trucks may drive on tiles with road or rail. Tests: an office with no
  road is built and claims the region, then a station and a house beside it; cut track sends the crew home.
- [ ] **No road.** Statuses, freight, guide, advisor, power map and texts use the merged network.
- [ ] README, PLAN, TECH_TREE, full checks, commit.
