// Finding the right building: what to do first when one is locked, the build
// bar's search, and what the ground under the pointer is good for. Reads the
// world, never changes it.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { CITY_PALETTE } from '../data/city.ts';
import { GOODS, sumTiers, type GoodId } from '../data/goods.ts';
import type { BuildingDef } from '../data/types.ts';
import { cityPlacementProblem } from '../sim/city/place.ts';
import { unlockPath, type PathStep } from '../sim/city/unlocks.ts';
import { Deposit, Terrain } from '../sim/map.ts';
import { footprintAt } from '../sim/placement.ts';
import type { World } from '../sim/world.ts';

const defOf = (type: string): BuildingDef | undefined => (BUILDINGS as Record<string, BuildingDef | undefined>)[type];

const TOOL_NAMES: Record<string, string> = { road: 'Road', rail: 'Railway', maglev: 'Maglev', pipe: 'Pipeline', bulldoze: 'Bulldozer' };

export const buildName = (type: string): string => TOOL_NAMES[type] ?? defOf(type)?.name ?? type;

// ---------------------------------------------------------------------------
// What to do first

/** Whether the player's regions have what `type` stands on (going by each region's counts). */
export function landSuits(world: World, player: number, type: string): boolean {
  const mine = world.map.regions.filter((_, i) => world.city!.regionOwner[i + 1] === player);
  switch (defOf(type)?.placement) {
    case 'oil': return mine.some((r) => r.oil > 0);
    case 'ore': return mine.some((r) => r.ore > 0);
    case 'stone': return mine.some((r) => r.stone > 0);
    case 'rare': return mine.some((r) => r.rare > 0);
    case 'uranium': return mine.some((r) => r.uranium > 0);
    case 'freshWater': return mine.some((r) => r.river > 0);
    case 'coast': return mine.some((r) => r.coast + r.river > 0);
    default: return true;
  }
}

/** The power plant to suggest: oil, unless the land has none; then a dam, then wind. */
export function powerChoice(world: World, player: number): string {
  if (landSuits(world, player, 'oil_well') || world.buildings.some((b) => b.owner === player && b.type === 'oil_well')) return 'power_plant';
  return landSuits(world, player, 'hydro_plant') ? 'hydro_plant' : 'wind_farm';
}

export interface FirstStep {
  /** The whole way there, e.g. "Quarry → Cement Works → Oil Well". */
  chain: string;
  /** What to build now (null: nothing to build, see `note`). */
  build: string | null;
  /** Why this one, or what to wait for. */
  note: string;
}

function stepName(s: PathStep): string {
  switch (s.kind) {
    case 'build': return buildName(s.type);
    case 'wait': return `${buildName(s.type)} (being built)`;
    case 'pop': return `${s.n} people`;
    case 'technicians': return `${s.n} technicians`;
    case 'age': return s.name;
  }
}

/** For a locked building: the way to it, and the first thing that can be done now. Null if it is open. */
export function firstStep(world: World, player: number, type: string): FirstStep | null {
  const fits = (t: string) => landSuits(world, player, t);
  const steps = unlockPath(world, player, type, fits);
  if (!steps.length) return null;
  const chain = [...steps.map(stepName), buildName(type)].join(' → ');
  const open = steps.find((s) => s.kind === 'build' && !unlockPath(world, player, s.type, fits).length);
  if (open?.kind === 'build') return { chain, build: open.type, note: `Start with a ${buildName(open.type)}.` };
  const pc = world.city!.players[player]!;
  const pop = steps.find((s) => s.kind === 'pop');
  if (pop?.kind === 'pop') return { chain, build: 'house', note: `More houses: you have ${sumTiers(pc.population)} of ${pop.n} people.` };
  const wait = steps.find((s) => s.kind === 'wait');
  if (wait?.kind === 'wait') return { chain, build: null, note: `Your ${buildName(wait.type)} is still being built.` };
  const tech = steps.find((s) => s.kind === 'technicians');
  if (tech?.kind === 'technicians') return { chain, build: null, note: `You have ${pc.population[1]} of ${tech.n} technicians: houses with food, water, power and police grow into terraces.` };
  return { chain, build: null, note: `${stepName(steps[0]!)}: see 🔬 Ages for what it needs.` };
}

// ---------------------------------------------------------------------------
// Search

interface Entry {
  type: string;
  tab: number;
  name: string;
  /** Goods it makes or uses, what it serves, and its tab. */
  words: string;
}

const SERVES: Record<string, string> = { house: 'homes people', fishing_harbour: 'fish', logging_camp: 'wood timber', clinic: 'health', hospital: 'health', police_station: 'safety', school: 'education', university: 'education', road: 'street', rail: 'train tracks', rail_station: 'train', pipe: 'oil fuel', bulldoze: 'demolish remove' };

let index: Entry[] | null = null;

function entries(): Entry[] {
  return (index ??= CITY_PALETTE.flatMap((t, tab) =>
    t.items.flatMap((id) => (id === 'road' ? ['road', 'bulldoze'] : [id])).map((type) => {
      const e = defOf(type)?.econ;
      const goods = [...Object.keys(e?.recipe?.in ?? {}), ...Object.keys(e?.recipe?.out ?? {})].map((g) => GOODS[g as GoodId].name);
      const words = [...goods, e?.powerKind ? 'power electricity energy' : '', e?.waterSupply ? 'water' : '', SERVES[type] ?? '', t.tab];
      return { type, tab, name: buildName(type).toLowerCase(), words: words.join(' ').toLowerCase() };
    })));
}

/** Buildings and tools matching what was typed, best first: by name, then by what they make, use or do. */
export function searchBuildings(query: string): Array<{ type: string; tab: number }> {
  const terms = query.toLowerCase().split(/[\s-]+/).filter(Boolean);
  if (!terms.length) return [];
  const starts = (text: string, q: string) => text.split(/[\s-]+/).some((w) => w.startsWith(q));
  const found: Array<{ e: Entry; rank: number }> = [];
  for (const e of entries()) {
    let rank = 0;
    for (const q of terms) {
      const r = e.name.startsWith(q) ? 0 : starts(e.name, q) ? 1 : starts(e.words, q) ? 2 : q.length > 2 && e.name.includes(q) ? 3 : Infinity;
      rank = Math.max(rank, r);
    }
    if (rank < Infinity) found.push({ e, rank });
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ e }) => ({ type: e.type, tab: e.tab }));
}

// ---------------------------------------------------------------------------
// What the ground is good for

const ON_DEPOSIT: Record<number, BuildingTypeId> = {
  [Deposit.Oil]: 'oil_well', [Deposit.Stone]: 'quarry', [Deposit.Ore]: 'iron_mine', [Deposit.Rare]: 'rare_earth_mine', [Deposit.Uranium]: 'uranium_mine',
};
const ON_SEA: BuildingTypeId[] = ['fishing_harbour', 'trade_port', 'coast_guard', 'river_dock'];
const ON_FRESH: BuildingTypeId[] = ['pumping_station', 'hydro_plant', 'fishing_harbour', 'river_dock'];
/** How far from the pointer a building may land (you click the water or the trees, it stands beside them). */
const REACH = 6;
/** Land this close to water counts as its shore. */
const SHORE = 2;

/** The valid spot for `type` nearest to (x, y), as its top-left tile. */
export function nearestSpot(world: World, player: number, type: BuildingTypeId, x: number, y: number): [number, number] | null {
  const [ox, oy] = footprintAt(type, x, y);
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (let dy = -REACH; dy <= REACH; dy++) {
    for (let dx = -REACH; dx <= REACH; dx++) {
      const d = dx * dx + dy * dy;
      if (d >= bestD || d > REACH * REACH) continue;
      if (cityPlacementProblem(world, player, type, ox + dx, oy + dy) !== null) continue;
      bestD = d;
      best = [ox + dx, oy + dy];
    }
  }
  return best;
}

export interface LandChoice {
  type: BuildingTypeId;
  /** Where it would go: its top-left tile. */
  tx: number;
  ty: number;
}

/** What belongs on the ground at (x, y): empty on ordinary land, and wherever nothing would fit. */
export function landChoices(world: World, player: number, x: number, y: number): LandChoice[] {
  const map = world.map;
  const city = world.city;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (!city || cx < 0 || cy < 0 || cx >= map.width || cy >= map.height) return [];
  const i = cy * map.width + cx;
  if (world.occupancy[i] || city.road[i] || city.rail?.[i] || city.pipe?.[i]) return [];
  const isWater = (j: number) => map.terrain[j] === Terrain.Shallow || map.terrain[j] === Terrain.Deep;
  const deposit = isWater(i) ? undefined : ON_DEPOSIT[map.deposit[i]!];
  const types: BuildingTypeId[] = [];
  if (deposit) types.push(city.regionOwner[map.region[i]!] === -1 ? 'regional_office' : deposit);
  else {
    let sea = false;
    let fresh = false;
    for (let ty = Math.max(0, cy - SHORE); ty <= Math.min(map.height - 1, cy + SHORE); ty++) {
      for (let tx = Math.max(0, cx - SHORE); tx <= Math.min(map.width - 1, cx + SHORE); tx++) {
        const j = ty * map.width + tx;
        if (!isWater(j)) continue;
        if (map.fresh[j]) fresh = true;
        else sea = true;
      }
    }
    if (fresh) types.push(...ON_FRESH);
    if (sea) types.push(...ON_SEA.filter((t) => !types.includes(t)));
    if (map.terrain[i] === Terrain.Fertile) types.push('farm');
    if (map.terrain[i] === Terrain.Forest) types.push('logging_camp');
  }
  const out: LandChoice[] = [];
  for (const type of types) {
    // Checking a trade port means finding a sea lane, too slow to try on many spots: a harbour's
    // spot will do, and the placement preview says if ships cannot reach it.
    const spot = nearestSpot(world, player, type === 'trade_port' ? 'coast_guard' : type, x, y);
    if (spot) out.push({ type, tx: spot[0], ty: spot[1] });
  }
  return out;
}
