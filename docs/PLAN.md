# Project plan

Working title: **Ascension**. A browser city and nation builder with real-time war, from
the Modern age to the Space age, in the spirit of Pharaoh, Caesar III, Anno and SimCity.
Economics is the core: production chains, infrastructure, trade, population. You grow
through settling, trade, diplomacy or war. Single player against AI nations (Easy /
Normal / Hard) and neutral city-states. Mobile friendly, works offline.

All names, units and designs are original.

- [DESIGN.md](DESIGN.md): the game design (economy, infrastructure, trade, regions,
  diplomacy, war, ages, victory).
- [TECH_TREE.md](TECH_TREE.md): the catalog of what is in the game today, generated
  from `src/data/`. It grows as each part of the design is built.

### History

Milestones M0–M3 built an Empire Earth style RTS: engine, Twin Shores map, base
building, and the full Modern-age combat and defense layer. In October 2026 the design
moved to economy first. Everything built so far is kept: the engine, the deterministic
sim, the command system, rendering, fog, transports and combat. The Twin Shores skirmish
stays playable as a mode while the new game grows.

---

## 1. Technical approach

### Stack (unchanged)

- **TypeScript (strict)**, **Vite**, **three.js** (pinned). `npm run dev`, `npm run
  typecheck`, `npm test` (Node's test runner), `npm run build`, `npm run build:single`.
- **Offline:** PWA with every asset precached; no runtime fetches (all models, textures
  and sounds are generated in code). Also a single self-contained HTML file.
- **CI:** typecheck, tests, both builds, deploy to GitHub Pages on every push to `main`.

### Architecture

```
src/data/       single source of truth: goods, buildings, chains, tiers, networks, units, techs
src/sim/        deterministic simulation, no DOM, no three.js, runs in Node
  world.ts        entities, fixed tick
  mapgen/         seeded generator: heightmap, rivers, biomes, resources, regions
  network/        road/rail/pipeline/power graphs, routing, capacity, condition
  logistics.ts    supply/demand matching, warehouses, freight vehicles on the networks
  economy/        production, households and tiers, services, budget, happiness
  trade.ts        markets, prices, routes, overseas market
  regions.ts      ownership, claiming, annexation, unrest
  diplomacy.ts    relations, treaties, war state
  combat.ts …     (M3: weapons, garrisons, projectiles, victory) + supply and attrition
  save.ts         serialize / load the whole world
src/ai/         city-state AI, nation AI (economy, expansion, diplomacy, military), difficulty
src/render/     chunked terrain with LOD, rivers, networks, buildings, traffic, overlays
src/ui/         build palette, overlays, info sheets, economy / trade / diplomacy screens
tools/          headless.ts (AI-vs-AI runs, stats as JSON), gen-docs.ts (catalog tables)
tests/          determinism, map generation, networks, logistics, economy balance, combat
```

Key rules (unchanged, more important now):
1. **The sim never imports three.js or touches the DOM.** It runs headless at high speed.
2. **Everything is a command.** Player, AI and future network play all go through
   `commands.ts`. Replays, AI-vs-AI and save files come from this.
3. **Determinism:** seeded RNG, fixed tick, custom trig. Seed + commands reproduce a game.
4. **Data-driven:** goods, chains and buildings are plain data. Game, AI, UI and docs read them.

### Two clocks

- **Movement and combat:** 15 Hz, as now.
- **Economy:** production, logistics matching, households, prices run at 1 Hz in staggered
  slices (one fifteenth of the cities' blocks each tick), so a large map stays cheap.

### Scale

- Maps up to 768² tiles: terrain in 64² chunks with distance LOD; instanced buildings and
  vehicles; fog stored per tile but drawn per chunk.
- Freight moves along network edges (position = edge + distance), which is cheap even for
  thousands of vehicles. Off-road military movement uses hierarchical pathfinding over
  the tile grid (clusters + A*), replacing plain A* for long trips.
- Saves: the world serialized to IndexedDB, autosave every few game years, export a save
  to a file.

---

## 2. Game rules

See [DESIGN.md](DESIGN.md). In short: credits, materials and labour; four citizen tiers;
production chains per age; networks with capacity and wear; physical trade routes;
regions gained by settling, economic union, treaty, conquest or secession; war paid for by
the economy with supply lines; ages reached by milestones; economic, federation, space or
conquest victory, or endless sandbox.

---

## 3. Understanding the state of the game (UI)

| Element | What it shows |
|---|---|
| **Top bar** | Credits (with net per year), population by tier, happiness, date and speed, current age and milestone progress, alerts. Wraps onto a second row when the window is too narrow, and the panels below move down |
| **Overlays** (one button) | Traffic, network condition, power, water, coverage per service, happiness, pollution, land value, regions and opinion, supply lines |
| **Info sheet** | Inputs, outputs, stock, workers filled, upkeep, and one line saying why it isn't working |
| **Economy panel** | Budget by category, taxes, a goods table: production vs consumption with trend arrows |
| **Trade / Diplomacy / Regions** | Routes and prices; relations and treaties; region owner, resources, unrest, dependence |
| **Tech tree, codex** | Generated from `src/data`, as planned before |
| **Graphs, post-game report** | Population, GDP, trade, army value, compared with rivals you know about |

Mobile: build palette at the bottom, drag to draw roads/rail/walls (the M3 wall tool),
bottom sheets for info, pause in one tap. Desktop gets hotkeys on top.

**Advice, skills, exploring, roads.** The guide no longer stops at a building without a road (skippable early, an
advice item later). `src/ui/skills.ts` works out what houses lack to hold the next kind of people, judged on the best
few houses, since a house needs everything at once; checked by following only its advice on a stuck Digital Age
save: 0 to 300+ engineers in 1–1.5 years. Exploring units (`src/sim/explore.ts`, `Unit.scouting`) turn back in time.
Overland imports go to a warehouse when the Town Hall is full (before, a full hall silently stopped them). Roads:
depot reach 30 → 90 road tiles (its crew could keep some 875 tiles but reached few) and age alone stops at 70%
condition (`ROAD.ageFloor`), so quiet links no longer fall to ruin. These help every nation alike (balance: see
national road upkeep below).

**National road upkeep** (`src/sim/city/roadCare.ts`). Depots no longer have a reach. A nation's staffed depots
(`ROAD.repair` each) against its need (age of every tile + truck wear averaged over a minute) give a level; a quiet road
settles at 70% + 30% x level, and mending pulls worn tiles there faster the higher the level, so busy roads sit lower
when depots are short. Truck speed follows condition as before; there is no other penalty. Rivals play by the same
rules and order the depots they need (before: one per 300 tiles).
Balance, 48 rotation games x 70 years, against the version just before on the same maps: Traders 9 (was 9), Builders 13
(10), Expansionists 8 (14), Warlords 18 (15) wins; GDP share 18 / 22 / 17 / 26% (17 / 19 / 23 / 26%); Space ~2010 in 26
games (~2008 in 26). Six of those games followed to 1995: Expansionists' roads are hit no harder than others' (60% against
61% condition from 1980), so their drop is taken as noise for now. Nations with a depot have better roads than before (90%
against 74%), but most rivals have none before 1980, under either rule.

**Rail as a full link** (`src/sim/city/links.ts`). A nation's finished stations on connected track join the road
networks they stand on (`city.comp` gets one id, worked out each second), so workers, power and water cross; offices
and stations beside such track need no road. Crews make one trip by road and rail, changing at finished stations;
goods still go by train, and materials for a site without a road by paid freight. Rivals still expand by road only.

**Water as a full link, capacity and flow.** Docks join networks as stations do, per body of water (`water.ts`; before,
all docks counted as one network and collected goods they could never ship). `traffic.ts` counts vehicles a minute on
each tile (`CAPACITY`: road 90, rail and water 60, i.e. 900, 3600 and 2400 goods; maglev 150, 9000 goods; over it speed falls, never under 50%) and logs who sent what to whom
for the player only. The limits sit just under the busiest tiles of AI games (peaks 80–107), so they shape the late game
more than the early one. Four games x 18 years, before and after: the same numbers, but for one city-state's GDP (-0.6%).
No 48-game tournament was run on it, and the late ages are untested. Roads were not what held towns back in those games:
65–85% of trucks were busy and 7–17% of makers full, hence extra trucks (`TRUCKS`; rivals don't buy any yet),
and extra trains, barges and planes (`TRAINS`): one vehicle a station, not the track, is what limits a line.

**Saves on other devices.** `src/sim/pack.ts` packs a game with its arrays as they are (a 512 map: 25 MB and 1.4 s as text
with `codec.ts`, which stays for tools). `tools/saves.ts` keeps them on a computer, bound to localhost; `tailscale serve`
gives it https, which the public page needs. It answers only to its own names and to this project's Pages site.

**Surveys** (`survey.ts`): ₡300 uncovers a region next to your land or to one you know. Rivals don't use them.

**Agreements** (`rights.ts`, `treaties.ts`). Mining rights (opinion 15, 20 years, 20% royalty, city-states too) and
alliances (opinion 40, 10 years). Only the player proposes them. War seizes what stands abroad; when rights end, the
mines stop but stay yours.

**Seeing flows** (`src/ui/transport.ts`, drawn by `src/render/flowView.ts`): piles, arrows, hub reports, the chain behind
a building. `flow().soon` adds the rated output and input of what is being built, and of what was finished in the last
minute, which the averages don't show yet. Pins (`bottlenecks.ts`) go 8 s after the cause is gone (15 s for deliveries)
instead of waiting for the average (35–180 s).

**Pages behind the top bar.** Each figure leads to a page of the same shape: answer and buttons (`src/ui/answers.ts`),
curves (`src/ui/curves.ts`), details, map. The curves come from `src/sim/city/trends.ts`: a point every 5 game
seconds for ten years, for the player only; nothing in the simulation reads it, so balance is unchanged.

**Finding buildings.** `src/ui/finder.ts` says which buildings belong to a good, a map, a piece of land or another
building; `src/render/findPins.ts` frames and names the player's own ones. Above 40 only the frames are drawn.

---

## 4. AI

Same commands as the player, own fog of war, no cheating at any level.

- **City-state AI:** grows its city, produces what its regions allow, prices its market,
  forms opinions, defends itself. No expansion. Simple and predictable on purpose.
- **Nation AI**, three layers:
  1. **Strategy** (every few game months): economic goals, which regions to claim, which
     partners to court, when to go to war, when to make peace.
  2. **City manager:** zoning, chains, networks, services, budget.
  3. **Military:** defense, supply lines, campaigns, convoy escorts (the M3 combat layer).

| | Easy | Normal | Hard |
|---|---|---|---|
| City management | slow, leaves shortages | balanced | efficient chains, good networks |
| Expansion | few regions | steady | contests key regions early |
| Trade and diplomacy | passive | uses treaties | courts city-states, uses embargoes |
| War | rarely, defends | when it has a reason | raids convoys, cuts supply, picks targets |

**Harness:** `tools/headless.ts` runs AI-only games in Node and reports GDP curves, game
length, how regions changed hands (peaceful vs war), and which goods are always short.
That is how the economy gets balanced. `tools/tournament.ts` plays the four strategies in
every seat and times the ages; the target is the Space Age reached in about three games in
four (Digital ~1967, Nano ~1985, Space ~2005), and wins other than conquest and the Space
Elevator need the Space Age. Tuning so far found and fixed: regions cut off from their
materials (long-haul freight), ports on lakes (sea lanes checked), landlocked nations
(overland trade), technicians soaked up by farm jobs (jobs by own tier first), oil stuck in
wells while plants starved (freight from producers), AI power planning (dams, wind, batteries),
and towers left empty by smoke next door (AI keeps industry and homes apart). Result over 12
maps × 70 years (normal): Digital first reached ~1966, Nano in every game (~1983), Space in 9
of 12 (first ~1993, range 1975–2015); the three that miss end in an early conquest or reach
2020 short of scientists.

Strategy balance, 24 maps × 70 years (normal, `SPREAD=1`): Traders 6 wins, Builders 6,
Expansionists 5, Warlords 7; GDP share 22 / 26 / 19 / 23%. The earlier "Expansionists 1 in 12,
Warlords 6" was mostly noise: with 24 games one strategy's wins vary by about ±2 by chance,
and every AI change reshuffles who attacks whom. Two attempts made it worse and were not kept
(branch `balance-experiments`): Expansionists that guard harder, expand on less cash and buy
city-states readily (their share rose to 25%, regions 2.1 → 3.0, but Traders and Warlords took
8 wins each and Builders fell to 2); and the same plus Warlords that raid city-states later and
less (Warlords were eliminated in 13 of 24, Builders won 10). Mechanisms seen in traced games:
Expansionists hold the fewest regions because expansion needs ₡4,000 in hand and their
treasury rarely has it, and they field the smallest army, so rivals (who attack the nearest
nation they outgun) pick them first; attacks on a defended seat usually cost the attacker its
army, and a third nation then eats the attacker; Warlords snowball on city-state spoils
(₡15k → ₡143k in four years in one game).

Rotation mode (12 maps × 4 seatings = 48 games, every strategy in every seat) settles it:
Traders 11, Builders 12, Expansionists 12, Warlords 13 wins; GDP share 21 / 26 / 21 / 21%;
regions 2.5 / 2.8 / 2.7 / 2.6. Seat and map decide far more than strategy, and nothing needs
fixing. Letting Expansionists expand with ₡2,800 instead of ₡4,000 (branch
`expansionist-land`) moved them 12 → 13 wins and regions 2.7 → 2.8, within noise, while they
were eliminated more often (12 → 17); not kept. Judge future balance changes the same way
(48 rotation games, `CACHE=dir`, ~2.5 h on 10 processes).

**Rivals' pace**: on Normal a nation gives one order for its town (building, land, trade, taxes) every 30 s, on Easy
every 45 s, on Hard every 2 s (`DIFFICULTY.build`); troops and diplomacy still react every 2–5 s. At 3 s they left a
player following the guide far behind (year 8 GDP 5,451 against 2,119); at 30 s the player leads.
48 rotation games × 70 years at 30 s: Traders 11, Builders 11, Expansionists 12, Warlords 14 wins; GDP share
20 / 19 / 21 / 23%; regions 2.6 / 2.4 / 2.7 / 2.4; eliminated 17 / 18 / 17 / 17 times: more even than at 3 s.
The cost is late in the game: Digital still ~1967, but Nano ~1998 (39 of 48, was ~1977 in 47) and Space ~2009
(19 of 48, was ~1987 in 35, medians); 27 games run to 2020 and end on points (was 9). Open: one order per 30 s is
little for a nation of thousands; a pace that picks up as a nation grows would bring the late ages back.

**Rivals under gradual unlocks** (the player's rule; `GRADUAL=1` in the tournament). The AI builds
what opens a locked building instead of waiting for it, no longer orders a locked regional office
every turn (which froze two nations in the sample at 64 people), and land without a usable quarry
site doesn't lock cement. 15 years, 16 games each way: population 915 against 883 without locks,
every nation gets a power or hydro plant (year ~7 instead of ~2), 3 of 64 stall (4 without locks).
48 rotation games × 70 years: Traders 13, Builders 12, Expansionists 10, Warlords 13 wins; GDP share
24 / 23 / 18 / 27%; regions 2.8 / 2.6 / 2.0 / 3.3; eliminated 20 / 19 / 22 / 16 times. Digital first
reached ~1966, Nano ~1977 (47 of 48), Space ~1990 (35 of 48). Wins are within noise; to watch:
Expansionists hold the fewest regions and the smallest share (2.7 regions and 21% before).

---

## 5. Milestones

Each milestone ends with a playable build on GitHub Pages.

| # | Milestone | Done when |
|---|---|---|
| **M0** ✅ | Repo, plan | Plan and catalog committed |
| **M1** ✅ | Engine skeleton | Vite + TS, CI, Pages, PWA, single file; terrain, water, bridges, camera, selection, pathfinding |
| **M2** ✅ | RTS economy | Data catalog + generated docs, gathering, building, production, fog |
| **M3** ✅ | Combat and defense | Weapons and counters, transports, walls, gates, garrisons, turrets, victory |
| **E1** ✅ | Big world | Seeded map generator (rivers, biomes, resources, regions), 512² map with chunked terrain and LOD, pause and game speeds, save/load, Twin Shores kept as a skirmish mode |
| **E2** ✅ | Roads and building | Drag roads (tiers), road graph and routing, construction with credits + materials delivered by trucks, Construction Office, budget and upkeep |
| **E3** ✅ | A living city | Housing, Workers and Technicians, jobs and labour, Modern chains (food, lumber, concrete, steel, fuel, goods), warehouses and logistics, power grid, water, services coverage, happiness, overlays and info sheets. **Checkpoint: is the solo city fun?** |
| **E4** ✅ | Networks and trade | ✅ overseas market, trade ports and ships, network condition and maintenance, hydro power, railways with stations and trains. pirates raiding cargo ships, coast guard, oil pipelines, river docks and barges |
| **E5** ✅ | Neighbours | City-states with their own economies (AI on the same rules), local prices, trade deals by road, opinion and dependence, regional offices, economic union, purchase; treaties with nations (non-aggression, research pacts, trade agreements) and negotiated peace |
| **E6** ✅ | Rivals and war | ✅ nation AI (Easy / Normal / Hard) that builds, trades, expands and makes war; units paid in credits and goods with upkeep; army limit by population; war and peace; capturing seats and their regions; garrisons; defeat. war weariness; peace offers; supply depots, attrition and mending; shipyards, airfields and blockades of trade ports. balance harness (`tools/headless.ts`), embargoes followed by friendly city-states |
| **E7** ✅ | Digital age | ✅ ages reached by research, people, GDP and a price; Engineers tier and towers, rare earths and uranium, electronics, pharmaceuticals and hospitals, nuclear power, data network, exo-troopers, rocket artillery, the Warden mech; AI nations advance too. cargo airports; nuclear submarines, Aegis cruisers, carriers and stealth bombers; AI airfields and gunships; Space-age craft from the launch site |
| **E8** ✅ | Nano age | ✅ Scientists tier and spires, universities, nanomaterials, robotics and automation, fusion, Disruptor (EMP stuns vehicles and mechs), Juggernaut, Arclight. shield generators, maglev |
| **E9** ✅ | Space age | Launch sites and orbital alloys, orbital solar relays, the Space Elevator; economic, federation, space and conquest victories (or sandbox) |
| **E10** ✅ | Polish and content | ✅ sound effects and generative music (WebAudio, no files), history graphs, post-game report, AI personalities, AI-vs-AI spectator, house colour variety, a fifth biome (Lakeland: lakes and rivers for barges), replays (setup + order log, checked deterministic across save and load), four scenarios with goals and deadlines, day and night with street lights, ambient cars, procedural textures for the ground and buildings, site overlay and deposit pins (where a building can go), ground redrawn so farmland, streams and each deposit look distinct; building search, the way to locked buildings in the advisor, right click on the land to build; range preview while placing (services along the roads with the houses they would newly serve, smoke, supply, guns); the guide (one step at a time, with a spot suggested by the AI's own site finder; `tests/guide.test.ts` plays a town by it alone), and honest figures: jobs from the workforce, power short only when something is dark (not while storage covers it), prices with policies, what city-states will buy, running balance apart from construction, rivals' progress, attack and supply warnings |
| Later | Multiplayer | Lockstep over a relay or WebRTC, on the command system |

Graphics improve alongside each milestone (buildings and tier upgrades are the first
visual priority, since a city builder is looked at a lot).

---

## 6. Risks and how we handle them

- **Scope.** This is a much bigger game. E3 is a checkpoint: if the solo city isn't fun,
  we fix that before adding trade, neighbours or war.
- **Economy balance.** Chains can deadlock or snowball. The harness and per-good
  production vs consumption stats make this measurable; data tables keep tuning cheap.
- **Phone performance on big maps.** Chunked terrain, LOD, instancing, staggered economy
  ticks, aggregate citizens. Test on a mid-range Android from E1.
- **UI density on mobile.** Overlays and bottom sheets instead of many floating windows;
  every screen designed for a phone first.
- **AI difficulty.** City-states first (simple), nations last, built on the harness.
- **Long games.** Save/load and autosave arrive in E1, before anything else needs them.
