# Ascension (working title)

A browser city and nation builder with real-time war, from the Modern age to the Space
age, in the spirit of Pharaoh, Anno and SimCity. Economics comes first (production chains,
infrastructure, trade, population), and you grow by settling, trade, diplomacy or war.
Single player against AI nations (Easy / Normal / Hard) and city-states. Desktop and mobile.

Design: [docs/DESIGN.md](docs/DESIGN.md). Milestones: [docs/PLAN.md](docs/PLAN.md). Catalog
(generated from the game data): [docs/TECH_TREE.md](docs/TECH_TREE.md).

## Play locally

```sh
npm install      # the first time
npm run dev
```

Then open <http://localhost:5173>. Saves stay in that browser. To play on a phone on the same Wi-Fi,
run `npm run dev -- --host` and open the "Network" address it prints.

## Playable today

The start screen offers a **new nation** (map size, landscape, seed), **continue** a save, or the
original **Twin Shores** skirmish.

**Economy game (E1–E3):**
- **Generated worlds**: five landscapes (temperate, great river desert, alpine, archipelago, lakeland),
  256² or 512² tiles, rivers that drain to the sea, lakes, floodplains, forests, mountains, ore,
  stone and oil deposits, and 10–50 named regions. Terrain is drawn in chunks with levels of
  detail so big maps stay smooth.
- **Roads** (drag to draw; bridges over shallow water), and a **construction** chain: you pay
  credits, trucks deliver lumber, concrete and steel to the site, a crew builds it. A site or
  factory that waits 20 s for something held in storage out of a truck's reach (another region)
  gets it by long-haul freight, at ₡3 a unit; empty markets are restocked the same way.
- **People**: houses fill with settlers while there is work, and grow from cottage to house,
  terrace and apartment as their needs are met (food, water, power, police, goods, health,
  school). Cottages and houses supply workers, terraces and apartments technicians.
- **Production chains**: farms and fishing, food plants, logging and sawmills, quarries and
  cement, iron and steel, oil wells, refinery, goods factory; warehouses; oil power plants;
  pumping stations and water towers; markets, police, clinics, schools. Power and water reach
  buildings along the roads. Pollution, happiness, taxes and upkeep.
- **Regions**: a Regional Office claims a neighbouring region. Roads, track and water all link places the same way;
  track needs a Rail Station where it meets your streets, water a River Dock. Put the office on a road, beside the
  track or on the shore (by water, any free shore your boats reach): builders come that way, and the card says what is
  missing. A second station or dock there joins its streets to home: workers, power and water are shared.
- **Flow and capacity**: in goods, track carries four times what a road does and water nearly three (3600, 2400 and 900 a minute a tile; maglev 9000); beyond that everything on
  it slows, down to half speed. 🚚 opens the transport page: trucks in use, where goods wait and why, and whether each
  station, dock and airport does its job. A building's card buys it more trucks (₡400, then ₡30 a year; up to 4), a station's or dock's more trains or barges (up to 3).
- **Overseas trade (E4)**: a Trade Port on a coast that reaches the open sea; per good, import up
  to an amount and export everything above another; cargo ships sail in from the map edge; world
  prices drift. Ports only go where ships can reach. Without a port, the same rules trade
  overland through the Town Hall, buying at 40% more and selling at 30% less. A Hydro Plant gives power on rivers without oil. Roads wear with traffic (quiet ones only
  fade a little). Your Maintenance Depots together keep up all your roads, wherever they stand: 📊 shows the level
  ("Road upkeep 72%: 2 depots, you need 3"). With too few, every road settles in a worse state and all trucks slow down. What you import goes to a warehouse when the
  Town Hall is full.
- **Railways (E4)**: drag track like roads (it crosses roads, and water on road bridges). Rail
  Stations on a line are warehouses with a train: it carries 60 units at a time to stations
  whose surroundings need them, while trucks bring each station what the others want. In the
  Digital age, Cargo Airports do the same by air between any of your airports, and River Docks
  send barges between docks on the same river, lake or coast. Towns far from
  rivers get their water from Water Wells. Pipelines carry oil and fuel from wells and refineries
  straight to the power plants and refineries touching them, no trucks needed. From 1955 pirates raid cargo ships at ports that no
  Coast Guard station watches.
- **City-states (E5)**: 3–5 neighbours run by the same rules as you (an AI plays them with the
  same commands): they build their own towns in their region. Connect a road to one and set deals
  per good: your trucks sell to them and buy from them at their local prices. Trade raises their
  opinion and their dependence on you; a friendly, dependent city-state asks to join your nation,
  and friends can be bought outright. 🤝 Diplomacy shows it all.
- **Rival nations and war (E6)**: 1–3 AI nations (Easy never attacks, Normal goes to war when
  it is stronger, Hard early and often), each with a character (Traders, Builders,
  Expansionists, Warlords), build, trade, absorb city-states and expand with Regional Offices. The
  Military tab has barracks, vehicle factories and defences; units cost credits plus steel or
  fuel delivered to the building, and upkeep; the army limit grows with population. Declare war
  or make peace in Diplomacy. Hold an enemy town hall or regional office for 30 s with no
  defenders nearby and its region is yours; garrisoned infantry defend it. Lose every seat and
  the game is over.
- **Gradual unlocks** (on by default; "Everything" in the start menu turns them off): a new
  town starts with roads, cottages, farms, fishing, logging and wells; each step opens the next
  (a logging camp → the sawmill, people → the market, a market → police and warehouses, oil →
  power, and power → iron mines, steel and refineries: better mines need the grid). The build bar
  shows what is open plus the next two to come, and each unlock is announced. Rival nations play
  by the same rule.
- **Energy that behaves like energy** (📜): oil plants run on demand but their smoke kills (deaths
  each year, fewer with clinics); wind farms and (Digital) solar farms are free and clean but come
  and go with a shared weather — no sun at night, calm overcast spells — so without dams (whose
  reservoirs store surplus), grid batteries or nuclear behind them, the lights go out; nuclear is
  firm and clean but needs uranium and engineers, and an understaffed or sabotaged plant may fail.
- **Policies** (📜): one choice per area, each a trade-off — energy (cheap oil, renewables push,
  nuclear programme), trade (free trade, protectionism), economy (free market, welfare state),
  military (conscription). AI nations pick theirs by character.
- **Events**: oil shocks, recessions, epidemics (clinics and hospitals blunt them), floods (a dam
  halves the risk), strikes when people are unhappy, droughts, and good fortune (breakthroughs,
  bumper harvests, tourism booms).
- **Guide (🧭)**: with nothing selected, a card gives you one thing to do now and says why, in chapters from the
  first street to the ways to win. *Show me where* picks a good spot and you click to build; streets, houses and
  missing roads can be laid for you. It says when to import a material you can't make yet (a cement works needs
  power, and a power plant concrete), why nobody moves in (no free jobs, unhappy homes, full houses), sell spare stock, add crews or streets, and put idle people to work. It lists what is on its way (and what it waits for), and any step can be skipped.
- **Advisor**: below the guide, your top priorities right now (power shortage, food, water,
  jobs, services, money, stalled construction, the next age, threats), each with the reason and a
  button that picks the building to place. It warns of nations about to attack, troops out of supply and
  rivals close to winning (🔬 shows how far each has come). ☰ turns it off.
- **Spies (🕵)**: buy a report on a rival nation (price grows with its size) to see its weak
  points and how to hit them: the plant that makes most of its power, its only steel mill or
  refinery, food or water from one or two buildings, undefended seats, its army and the
  counter. With a recent report, sabotage a building (it stops for half a year; agents are
  caught 35% of the time). A report on yourself costs half and lists what to fix.
- **Mining rights**: a nation or city-state that likes you enough (15) lets you build quarries, mines and wells on its
  land for 20 years, with the roads, track and stops to them; it gets 20% of the value. War seizes them.
- **Alliances**: with a nation that likes you well (40): whoever attacks one of you is at war with both.
- **Treaties (E5)**: rival nations keep an opinion of you. Propose a non-aggression pact (no
  war while it lasts), a research pact (both research 25% faster) or a trade agreement (trade
  with their town hall by truck, as with a city-state). Breaking a pact costs trust, and peace
  must be agreed: a nation talks after a long war or when it is losing, and its own offers of
  peace wait for your answer. Long wars make people weary (less happy) until peace returns.
  War pays: taking a seat brings its region with its people and industry plus a share of the
  loser's treasury (40% for a capital), a defeated nation's whole treasury goes to the victor, and
  at peace the clearly weaker side pays reparations. Domination victory: hold enough regions,
  however won. Troops far from your seats and Supply Depots wear down; near them they mend. Shipyards and
  Airfields build a navy and an air force; enemy warships off a trade port blockade it.
  An **embargo** stops all trade with a nation, and city-states that like you (40+) more than
  them stop trading with them too; it ends any trade agreement and is a cause for war. AI
  nations embargo whoever they fight, and Hard or Trader nations also those they loathe.
- **The Digital age (E7)**: 🔬 Ages shows what the next age needs: research from Research
  Institutes, enough technicians, a yearly GDP and a price. The Digital age brings Engineers and
  glass towers (they want electronics and the data network), rare-earth and uranium deposits,
  electronics and pharmaceutical plants, hospitals, data exchanges, nuclear power, and
  exo-troopers, rocket artillery and the Warden mech (Mech Foundry), nuclear submarines, Aegis
  cruisers and aircraft carriers (Shipyard), stealth bombers (Airfield). Rival nations research,
  advance and field gunships too.
- **The Nano age (E8)**: Scientists and spires (they want pharmaceuticals and a university),
  universities (research and higher education), nano fabs, robotics plants, fusion power, and
  the Disruptor (its EMP stuns vehicles and mechs), Juggernaut, Arclight and repair nano swarms, and shield
  generators, and maglev track for faster trains. Robots in stock halve the staff a farm, mine
  or factory needs.
- **The Space age and ways to win (E9)**: launch sites bring orbital alloys down from the
  asteroids and build orbital fighters, drop ships and one Star Lance; orbital solar relays;
  the Space Elevator. Win by the economy (half the world's GDP
  for 10 years), federation (half the regions, at least half of them joined peacefully),
  domination (most regions, however won) — these three only once you are in the Space Age, so a
  won game has seen every age — space (keep the Space Elevator running for 5 years) or conquest
  (every rival nation defeated). With more nations the shares are smaller.
  🔬 shows your progress. Or choose Sandbox in the menu and play forever.
- **Sound and graphs (E10)**: procedural sound effects (building, roads, battles, alerts) and
  a slow generative music pad, all made in the browser; on/off and volume in ☰. ₡ Budget shows
  population and GDP over the years against the rival nations.
- **Building models (E10)**: every economy building is modelled with a kit (src/render/kit.ts):
  bevelled blocks with lit edges, baked shading, framed windows that glow at night and a surface
  texture per part, merged into one mesh per building. `?mode=models` shows them all in a
  gallery (`&night=1`, `&only=farm,house`).
- **Textures (E10)**: procedural surface textures drawn at start-up (no image files): grass,
  rock strata on slopes, sand ripples and soil on smoothly blended ground; brick, roof tiles,
  concrete, timber, plaster, metal panels and glass curtain walls on buildings.
- **Day and night (E10)**: the light turns golden at dusk; at night windows and street lights
  glow (☰ → Graphics turns it off). Private cars fill the streets as towns grow.
- **Scenarios (E10)**: four hand-picked starts with one goal and a deadline, from the start menu:
  Boomtown (grow fast), The River Republic (bring two city-states in peacefully), Island Hopping
  (a trade economy across the water) and Cold Front (reach the Digital age between two warlike
  powers). The goal and your progress show under Next steps and in 🔬 Ages.
- **Replays (E10)**: the simulation is deterministic, so a game is its setup plus your orders.
  ☰ → 🎬 Watch the replay (or the button on the end screen) replays your game from the first
  day at any speed; the start menu keeps the last one.
- **Where things go**: picking a building the land decides (quarry, mines, wells, farm, logging camp,
  harbours, pumps) lights up where it fits, from amber (poor yield) to green (best), and marks matching deposits
  outside your land in blue. Pins name every deposit while the ⛏ Raw tab or the 🗺 Land overlay is open.
  Quarries go on the pale stone outcrops, not the grey mountains.
- **What it will reach**: while you hold a building over the map you see its range from that spot.
  Water towers, markets, schools and other services spread along the roads, so theirs is a heatmap that
  follows them (strongest nearby): houses it would newly serve turn green, ones it would have no room for
  amber, and the card counts them. Industry shows its smoke and the houses it would bother; supply
  depots, coast guards, shields and gun towers show a circle.
- **Finding the right building**: 🔍 above the build bar (**/**) finds any building by name, by what it
  makes or by what it does, hidden and locked ones included. A locked building shows the whole way to
  it ("Quarry → Cement Works → Oil Well"), and the Advisor and Next steps buttons build the first
  step you can take now. Right click a deposit, shore, farmland or forest on your land (on a phone,
  tap it) for the buildings that belong there; ordinary land offers nothing.
- **Every figure in the top bar opens its own page** (₡ 👥 👷 😊 ⚡ 🔬 📅, and each good): first the answer
  (red too little, green fine, blue too much) with one button for each thing to do about it, then curves of the
  last 2 or 10 years with the gap filled in red or blue (made and needed, stock in store and elsewhere, workers
  and jobs, power, money), then who makes and uses it, and a map that shows it (👷 Jobs and 📦 Goods are maps
  too). A Warehouse is suggested when your stores are full. The curves are saved with the game.
- **Where are my…?** While you place a building, the ones you already have are framed and named on the map and ringed
  on the minimap. 📍 buttons do the same from a building's card (with the buildings it works with), from every map in 🗺,
  from the 📊 chart's cards, the Show buttons and a click on forest, farmland or a deposit (who lives off it).
  Click again, or ◀ ▶, for the next one; Esc stops. The 🗺 Land map also counts the free deposits on explored land
  (iron ore, oil, stone, rare earths, uranium): click one to fly to the nearest, and again for the next.
- **Advice** (🧭): everything worth doing now, most urgent first, each with a button; steps of the guide can be skipped.
- **Skilled people**: 👥 shows how to get technicians, engineers and scientists: the house they live in, what it needs,
  how many of your houses have each, and what to do about what is missing.
- **🧭 Explore** on a unit's card: it uncovers the map by itself. Troops come home to mend before their supplies run
  out, aircraft land to refuel, and both set out again until you give another order.
- **🚚 Flows on the map**: arrows for goods on the move, a small chart of the stock at each building (red frame: full),
  and roads, track and water coloured by traffic. Follow one good, or select a building to see only its own.
- **👷 Jobs, town by town**: people work anywhere on roads that join up, however far, and nowhere else. The page and its
  map say why jobs stay open next to jobless people: other roads (and where the gap is), too little skill, or too few people.
- **⚖ How many of what**: farms for a food plant, wells for a refinery, all that stands behind one of each, and whether
  yours add up. Also on each building's card.
- **🔭 Explore and expand**: regions ranked by the minerals you lack, with a button to claim them, to ask for mining rights,
  or to have them surveyed (₡300, next to land you know). Units can explore for free.
- **Dimmed buildings** in the build bar can be built but would be no use yet: no steel to build them, no plastics to run on,
  no technicians, no power. Their card says what would change that.
- **Your other devices**: 📄 saves to a file any device can open. Or run `npm run saves` on a computer, share it on your
  tailnet with the `tailscale serve` command it prints, and give that address on the start page (💻) of each device: saves
  and autosaves then go there too, and every device can carry on with any of them. Only your own pages may use it; no login
  beyond the tailnet's.
- **🔗 Whole chain**: from a building or a bottleneck, everything behind it on the map and as a list, with the link
  where the trouble starts and a button to fix it.
- **Where it is heading**: a second arrow (▼⇢▲) on goods and in the economy chart, and a dashed end on the curves, count
  what is being built (at full staff).
- **Information**: click anything to see what it needs and why it isn't working; ❗ pins mark buildings that have
  stopped (red) or can't keep up, with goods piling up (amber); a pin turns into a green ✓ as soon as its cause is gone and disappears seconds later; the guide card lists them with the fix;
  a strip shows your stocks with a red ▼ less made than needed (hungry homes count), a green ● in balance or a blue ▲ made faster than used, and warns when one runs out within 5 years; 😊 opens what makes people unhappy, cause by cause, with the overlay that shows each and what helps; too little road upkeep is
  reported, with how many Maintenance Depots it takes; 📊 draws the economy as a
  flow chart (primary, secondary, tertiary, people) with short links in red, balanced ones in green, surpluses in blue and missing buildings marked; 📦 goods made
  and used, ₡ budget and tax rate; 👥 people / places in your houses and 👷 jobs filled / jobs in the top bar, with a warning when you add houses while many stand empty; pause and 1× / 2× / 4× / 8× speed (the top bar wraps in a narrow window, so every button stays in reach); saves (and an autosave
  every game year) stay in the browser.

**Skirmish (M1–M3):** the RTS groundwork: Twin Shores, engineers and ore, the full Modern
army on land, sea and air, transports, walls, gates, garrisoned towers, victory.

URL options: `?mode=city&size=512&biome=temperate&seed=7` starts a nation directly (add
`&spectate=1&fog=0` to watch AI nations play every seat, each with a different strategy shown in the
history graphs; `&victory=0` for a sandbox);
`?mode=skirmish` or `?mode=sandbox` (two armies) the RTS; `?load=auto` continues; `?replay=replay` replays; `?mode=city&scenario=boomtown` starts a scenario; `?fog=0`
turns the fog of war off. `node --experimental-strip-types tools/headless.ts 7 256 temperate normal 30`
plays an AI-only game in Node and prints how every nation does (the balance harness).
`tools/tournament.ts [games] [size] [years]` pits the four AI strategies against each other in
every seat (`SPREAD=1` for a new map each game) and reports wins by type, GDP shares, and the
year each nation reached each age with what the next one still lacked; `tools/play.ts` lets an
agent play a nation from the command line.

Next: more polish (graphics, post-game report), barges and pipelines. See [docs/PLAN.md](docs/PLAN.md).

## Controls

| | Mouse & keyboard | Touch |
|---|---|---|
| Select | Left click, drag a box, Shift to add, double-click for all of a type | Tap, double-tap for all of a type, **Select** mode for box |
| Move / work | Right click: ground = move, enemy = attack, ore = mine, foundation or damaged building = build/repair, tower = garrison; with a building selected = rally point | Tap: same rules |
| Build | Select engineers, pick a building in the command card, click to place (Shift for several) | Pick a building, tap to position, then ✓ |
| Camera | WASD/arrows/screen edge, right drag, wheel zoom, Q/E or middle drag rotate | One finger pans, two fingers pan/pinch/twist |
| Combat | F attack-move, G eject garrison | ➤ Attack button, then tap |
| Economy game | R road, B bulldozer, Ctrl+Z undo the last building, road or demolition (up to 20), drag to draw; click a building in the palette then the map (Shift: keep placing); Space pause, 1–5 speed (up to 16×) | Pick a tool, tap start and end (or the spot), then ✓ |
| Other | `.` next idle engineer, Ctrl+1..9 / 1..9 groups, Ctrl+A army, X stop, Space centre, H home | Idle button in the top bar, buttons at the bottom right |

## Develop

Use Node 24 (`.nvmrc`; `nvm use`). Some Linux distributions build Node without TypeScript support, and then
every test fails with `ERR_NO_TYPESCRIPT`; the game itself still runs.

```sh
npm run typecheck      # three configs: browser code, DOM-free sim, Node tests/tools
npm test               # Node's built-in test runner, runs the .ts files directly
npm run build          # static PWA in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

Append `?seed=42` to the URL for a different map seed.

### Layout

```
src/data/     ages, buildings, units, research, goods, city buildings: the single source of truth
src/sim/      deterministic simulation: map, map generator, nav, A*, movement, combat, fog, saves. No DOM, no three.js.
src/sim/city/ economy game: roads, placement, logistics (trucks, crews), labour, power, water, services, households, budget
src/ai/       scripted city builder (balance tests now, AI nations later)
src/render/   three.js: chunked terrain, water, roads, trucks, unit and building models, fog of war, camera
src/ui/       start menu, input (mouse/keyboard/touch), city tools and HUD, skirmish command card, minimap, saves
tools/        gen-docs.ts: regenerates the tech-tree tables (npm run docs)
tests/        sim and map tests
```

CI (`.github/workflows/ci.yml`) typechecks, tests, builds both versions and deploys to GitHub Pages on every push to `main`.
