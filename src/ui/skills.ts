// How to get skilled people (technicians, engineers, scientists): they are not hired, they live in
// houses that have grown far enough. For a kind of people: which house, what it needs, how many of
// yours have each of those, and what to do about the first that holds them back. Reads the world only.

import { AGES } from '../data/ages.ts';
import { BUILDINGS } from '../data/buildings.ts';
import type { BuildingDef } from '../data/types.ts';
import { AGE_STEPS, CONSUMPTION, HOUSE_LEVELS, houseLevelAge, type HouseNeed } from '../data/city.ts';
import { GOODS, TIERS, TRUCK_LOAD, YEAR_SECONDS, type GoodId, type Tier } from '../data/goods.ts';
import { nextAge } from '../sim/city/ages.ts';
import { storageSpace } from '../sim/city/logistics.ts';
import { get } from '../sim/city/state.ts';
import { hasSeaTrade } from '../sim/city/trade.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { AdviceAction } from './advisor.ts';
import { defs, moreText, recipeMakes, supplyOf } from './bottlenecks.ts';
import { buildName, landSuits, powerChoice } from './buildGuide.ts';
import { manyOf } from './finder.ts';
import { flow } from './flows.ts';

export interface NeedRow {
  need: HouseNeed;
  /** Houses that have it now. */
  have: number;
  ok: boolean;
  /** What to do about it (empty when it is fine). */
  fix: string;
  act?: AdviceAction;
  /** What it takes is being built already. */
  coming: boolean;
}

export interface SkillPath {
  tier: Tier;
  /** "Engineers". */
  name: string;
  /** The house they live in, and how many people it holds. */
  home: string;
  holds: number;
  people: number;
  /** How many to aim for, and the houses that takes. */
  goal: number;
  homes: number;
  houses: number;
  /** The age that brings this house, if you are not there yet. */
  age: string | null;
  rows: NeedRow[];
  /** The first need to see to (null: all are met, houses are growing). */
  first: NeedRow | null;
}

const SERVICE: Partial<Record<HouseNeed, string>> = { police: 'police_station', health: 'clinic', school: 'school', data: 'data_exchange', university: 'university' };
const SOLD: readonly string[] = ['food', 'goods', 'electronics', 'pharma'];
/** What the stock keeps back when the rest is sold. */
export const KEEP: Partial<Record<GoodId, number>> = { food: 150, lumber: 120, timber: 80, crops: 80, stone: 80, concrete: 150, ore: 80, steel: 100 };
/** Stock to buy up to, and the money it takes to live on imports for a while. */
const IMPORT = 200;
const RICH = 20000;

/** The kind of people to work towards: the one the next age asks for, or the next you have none of. */
export function nextTier(world: World, me: number): Tier {
  const pc = world.city!.players[me]!;
  const next = nextAge(world, me);
  if (next) return AGE_STEPS[next.age]!.tier as Tier;
  const none = pc.population.findIndex((n, t) => t > 0 && n < 1);
  return (none < 0 ? 3 : none) as Tier;
}

export function skillPath(world: World, me: number, tier: Tier): SkillPath {
  const pc = world.city!.players[me]!;
  const level = HOUSE_LEVELS.findIndex((l) => l.tier === tier);
  const home = HOUSE_LEVELS[level]!;
  const mine = world.buildings.filter((b) => b.owner === me && b.city);
  const houses = mine.filter((b) => b.type === 'house' && b.complete);
  const next = nextAge(world, me);
  const holds = (BUILDINGS.house as BuildingDef).econ!.housing![level]!;
  const goal = next && AGE_STEPS[next.age]!.tier === tier ? AGE_STEPS[next.age]!.people : 100;
  const homes = Math.ceil(goal / holds);
  const site = (type: string) => mine.some((b) => b.type === type && !b.complete);
  const has = (type: string) => mine.some((b) => b.type === type && b.complete);

  // A house needs everything at once: judge the services by the houses that already have most of them.
  const services = (home.needs as readonly HouseNeed[]).filter((n) => !SOLD.includes(n));
  const score = (h: Building) => services.filter((n) => h.city!.needs[n]).length;
  const best = [...houses].sort((a, b) => score(b) - score(a) || a.id - b.id).slice(0, homes);
  const hall = mine.find((b) => b.type === 'town_hall');
  const markets = mine.filter((b) => b.type === 'market' && b.complete);

  const rows = (home.needs as readonly HouseNeed[]).map((need): NeedRow => {
    const have = houses.filter((h) => h.city!.needs[need]).length;
    const row: NeedRow = { need, have, ok: best.length >= homes && best.every((h) => h.city!.needs[need]), fix: '', coming: false };
    const build = (type: string, fix: string): NeedRow => ({ ...row, ok: false, fix, act: { kind: 'build', type }, coming: site(type) });
    if (SOLD.includes(need)) {
      const g = need as GoodId;
      const f = flow(world, me, g);
      // Houses grow only on a steady supply: enough made or bought for all who buy it, and markets that get it.
      const target = Math.max(f.need, (goal * CONSUMPTION[g as keyof typeof CONSUMPTION] * 60) / YEAR_SECONDS);
      const bought = pc.trade[g]?.import ?? 0;
      // Plenty in stock: the shops are what is missing, not the goods.
      const short = f.made < target * 0.9 && get(pc.stockpile, g) < IMPORT;
      if (short && bought < IMPORT) {
        const s = supplyOf(world, me, f);
        const maker = s.def ?? defs.find((d) => recipeMakes(d, g));
        const why = f.made > 0 ? `${Math.round(f.made)} made a minute, but your homes would buy ${Math.round(target)}.` : 'You make none.';
        // With money in the bank, buying is by far the quickest.
        if (pc.credits > RICH || !maker) return { ...row, ok: false, fix: `${why} Importing is the quickest way${maker ? `; making it takes ${f.made > 0 ? moreText(s) : `a ${maker.name}`} and what goes in` : ''}.`.replace(/ a ([AEIO])/, ' an $1'), act: { kind: 'trade', good: g, import: IMPORT, export: -1 } };
        for (const i of Object.keys(maker.econ!.recipe!.in) as GoodId[]) {
          if (get(pc.made, i) > 0 || get(pc.stockpile, i) >= 20) continue;
          const from = defs.find((d) => recipeMakes(d, i));
          if (from && !has(from.id)) return build(from.id, `${manyOf(maker.name)} need ${GOODS[i].name.toLowerCase()}, and nothing gives you any yet.`);
        }
        return build(maker.id, why);
      }
      if (bought > 0 && short && hall && !hasSeaTrade(world, me)) {
        // Purchases come to the Town Hall, or a warehouse when that is full: with no room anywhere they stay away.
        const room = Math.max(storageSpace(hall), ...mine.filter((b) => b.type === 'warehouse').map((b) => storageSpace(b)));
        const spare = (Object.keys(KEEP) as GoodId[]).filter((x) => (pc.trade[x]?.export ?? -1) < 0 && !pc.trade[x]?.import && get(pc.stockpile, x) > KEEP[x]! + 20 && get(hall.city!.stock, x) >= 10 && !(SOLD.includes(x) && flow(world, me, x).made < flow(world, me, x).need))
          .sort((x, y) => get(hall.city!.stock, y) - get(hall.city!.stock, x))[0];
        if (room < TRUCK_LOAD * 3 && spare) return { ...row, ok: false, fix: `What you buy has no room: your Town Hall and warehouses are full. Sell what you can spare: ${Math.floor(get(pc.stockpile, spare))} ${GOODS[spare].name.toLowerCase()} in stock.`, act: { kind: 'trade', good: spare, import: 0, export: KEEP[spare]! } };
        if (room < TRUCK_LOAD * 3 && get(pc.stockpile, g) < IMPORT / 4) return build('warehouse', 'What you buy has no room: your Town Hall and warehouses are full.');
      }
      if (row.ok) return row;
      const full = markets.filter((m) => m.city!.served >= m.def.econ!.service!.capacity * 0.85);
      if (full.length && full.length > markets.length / 2) return build('market', 'Your markets serve all the people they can, and sell out: add one right among your houses.');
      return { ...row, ok: false, coming: true, fix: `Enough is ${f.made < target * 0.9 ? 'ordered' : 'made'}: it is on its way to your markets.` };
    }
    if (row.ok) return row;
    if (need === 'water') {
      const dry = mine.some((b) => b.type === 'water_tower' && /^(No|Not enough) water/.test(b.city!.status));
      return dry ? build(landSuits(world, me, 'pumping_station') ? 'pumping_station' : 'water_well', 'Your pumps give all they can: add one.') : build('water_tower', 'A Water Tower near the houses spreads it.');
    }
    if (need === 'power') return build(powerChoice(world, me), 'Houses get it over the road, once enough is made.');
    const type = SERVICE[need]!;
    const name = buildName(type);
    return build(type, (has(type) ? `Your ${name} is full, or too far from your best houses: add one among them.` : `Build a ${name} near your houses.`).replace(/ a ([AEIO])/, ' an $1'));
  });
  return {
    tier, name: TIERS[tier]!.name, home: home.name, holds, people: Math.floor(pc.population[tier]), goal, homes, houses: houses.length,
    age: houseLevelAge(level) > pc.age ? Object.values(AGES).find((a) => a.index === houseLevelAge(level))!.name : null,
    rows, first: rows.find((r) => !r.ok && !r.coming) ?? rows.find((r) => !r.ok) ?? null,
  };
}
