# National road upkeep, and rail as a full link

## Why

Looking after roads takes too much attention: depots must be placed by reach. And a new
region can only be joined by road, although railways exist. Roads should need one simple
decision (enough depots or not), with a real economic cost for too few; rail should be a
true alternative to a road.

## Goals

- One national road upkeep figure that says how many depots are needed. No reach, no circle.
- Too few depots slow every truck, so production and shops suffer. No separate money penalty.
- A region can be claimed, built up and run with no road to home.

Not now: AI nations expanding by rail; goods trucks on rails; wear on railways; airports and
docks joining networks.

## Approaches

**Roads.** Picked: a national level that each tile drifts towards (keeps the map, potholes and
busy roads). Rejected: one number for all tiles (map pointless, traffic irrelevant); today's
depots without a reach limit (still unclear how many are enough).

**Builders.** Picked: crews ride the rails. Rejected: all trucks on rails (trains lose their
purpose, heavier route search); crews appearing after a delay (invisible, distance is free).

## Part 1: roads

- Need = ageing of all the nation's road tiles + wear by its recent traffic (smoothed).
  Capacity = `ROAD.repair` x staffing, summed over the nation's depots that have a road.
  Level = capacity / need, at most 100%.
- A quiet road settles between 70% (no depots, as today) and 100% (enough). Traffic takes busy
  roads lower; the higher the level, the faster they are mended. Truck speed follows
  condition as today.
- Shown as "Road upkeep 72%: 2 depots, you need 3", with truck speed, in the roads page, the
  depot's panel and the advice. The advice offers a depot, on any road, or says that depots
  lack workers. The depot's reach circle and the blue edges on the road map go.
- AI nations play by the same rules; their depot orders follow the level.
- Saves: any new field is optional; existing roads drift from their present condition.

## Part 2: rail

What the player does:

1. A Rail Station at home, on your roads, and track into the free region.
2. A Regional Office there, touching the track (or a road, as today). Crews come by rail.
   When it is done, the region is yours.
3. A Rail Station there, touching the track. Its streets, and all that stands on them, are now
   one network with home.

Rules:

- Finished stations of one nation on connected track join their road networks: workers, power
  and water are shared. Cut the track and they split.
- An office or station that touches linked track needs no road: it counts as on that network.
- Crews go road, track, road in one trip, at train speed on track (maglev faster). They change
  between road and track only at finished stations, or get off at an office or station site
  beside the track. Track is not worn. Trip limits count travel time.
- Materials for such sites come by the existing freight service (3 credits a unit).
- Goods between regions go by train, as today.
- Unchanged: the office must border your land; stations need your own land, so the office comes
  first; rail unlocks with a Steel Mill, so the earliest regions are still joined by road.
- "No road" messages, placement hints, the guide and the power map know about rail links.

## Checks

- Tests for the level (none, too few, enough, unstaffed depots, traffic), for claiming and
  running a region by rail only, for cutting the track, and for loading an old save.
- Two separate changes, roads first. 48 rotation games after the roads, compared with the
  figures in CLAUDE.md. README, PLAN and TECH_TREE updated.

## Left to the builder

Drift rates, traffic smoothing, wording, and how merged networks are stored.
