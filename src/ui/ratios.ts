// How many of what: farms for a food plant, wells for a refinery, and whether what you have adds up.
// Also what a building lacks before it is any use. All at full staff. Reads the world only.

import { AGES } from '../data/ages.ts';
import { BUILDINGS } from '../data/buildings.ts';
import { CONSUMPTION } from '../data/city.ts';
import { GOOD_IDS, GOODS, TIERS, YEAR_SECONDS, type GoodId } from '../data/goods.ts';
import type { BuildingDef } from '../data/types.ts';
import { get } from '../sim/city/state.ts';
import type { World } from '../sim/world.ts';
import { defs, recipeMakes } from './bottlenecks.ts';
import { countOf } from './finder.ts';
import { flow, imported } from './flows.ts';

const defOf = (type: string) => (BUILDINGS as Record<string, BuildingDef | undefined>)[type];
const keys = (o: object | undefined) => Object.keys(o ?? {}) as GoodId[];

/** Units a minute one of these makes (or takes) of a good, at full staff on good land. */
export const makesRate = (d: BuildingDef, g: GoodId): number => ((d.econ?.recipe?.out[g] ?? 0) * 60) / (d.econ?.recipe?.seconds ?? 60);
export const takesRate = (d: BuildingDef, g: GoodId): number => ((d.econ?.recipe?.in[g] ?? 0) * 60) / (d.econ?.recipe?.seconds ?? 60);

/** How good the land is under yours (1: you have none, or it needs no land). */
export function landOf(world: World, me: number, d: BuildingDef): number {
  const mine = d.econ?.extract ? world.buildings.filter((b) => b.owner === me && b.def === d && b.city) : [];
  return mine.length ? Math.max(0.1, mine.reduce((t, b) => t + b.city!.yield, 0) / mine.length) : 1;
}

const PEOPLE: ReadonlyArray<keyof typeof CONSUMPTION> = ['food', 'goods', 'electronics', 'pharma'];

/** Who would make a good for you: what you have, else the first you can build, else the earliest there is. */
export function makerOf(world: World, me: number, g: GoodId): BuildingDef | undefined {
  const age = world.city!.players[me]!.age;
  const ways = defs.filter((d) => recipeMakes(d, g)).sort((p, q) => AGES[p.age].index - AGES[q.age].index);
  return ways.find((d) => world.buildings.some((b) => b.owner === me && b.def === d)) ?? ways.find((d) => AGES[d.age].index <= age) ?? ways[0];
}

/** The simplest whole numbers close to n : 1, e.g. 0.8 → [4, 5]. */
export function whole(n: number): [number, number] {
  let best: [number, number] = [Math.max(1, Math.round(n)), 1];
  let bestError = Infinity;
  for (let q = 1; q <= 6; q++) {
    const p = Math.max(1, Math.round(n * q));
    const error = Math.abs(p / q - n) / n;
    // A bigger pair has to be clearly closer.
    if (error < bestError - 0.04) {
      best = [p, q];
      bestError = error;
    }
  }
  return best;
}

const count = (n: number, d: BuildingDef) => countOf(n, d.name);

/** "5 Iron Mines feed 4 Steel Mills" for each thing it takes, and for each it gives. */
export function pairings(world: World, me: number, type: string): string[] {
  const def = defOf(type);
  if (!def?.econ?.recipe) return [];
  const say = (from: BuildingDef, to: BuildingDef, g: GoodId) => {
    const [p, q] = whole(takesRate(to, g) / (makesRate(from, g) * landOf(world, me, from)));
    return `${GOODS[g].icon} ${count(p, from)} ${p === 1 ? 'feeds' : 'feed'} ${count(q, to)}`;
  };
  const out: string[] = [];
  for (const g of keys(def.econ.recipe.in)) {
    const from = makerOf(world, me, g);
    if (from) out.push(say(from, def, g));
  }
  const age = world.city!.players[me]!.age;
  for (const g of keys(def.econ.recipe.out)) {
    const users = defs.filter((d) => takesRate(d, g) > 0 && AGES[d.age].index <= Math.max(age, AGES[def.age].index));
    for (const d of users.slice(0, 4)) out.push(say(def, d, g));
    const eats = PEOPLE.find((p) => p === g);
    if (eats) out.push(`${GOODS[g].icon} 1 ${def.name} supplies about ${Math.round((makesRate(def, g) * landOf(world, me, def)) / ((CONSUMPTION[eats] * 60) / YEAR_SECONDS))} people`);
  }
  return out;
}

/** Everything one of these needs behind it, in buildings: [what, how many]. */
export function wholeChain(world: World, me: number, type: string): Array<[BuildingDef, number]> {
  const out = new Map<BuildingDef, number>();
  const visit = (def: BuildingDef, n: number, path: readonly BuildingDef[]) => {
    for (const g of keys(def.econ?.recipe?.in)) {
      const from = makerOf(world, me, g);
      if (!from || path.includes(from)) continue;
      const more = (n * takesRate(def, g)) / (makesRate(from, g) * landOf(world, me, from));
      // One refinery gives both its goods: the larger need counts, not the sum, when both come from one user.
      out.set(from, (out.get(from) ?? 0) + more);
      visit(from, more, [...path, from]);
    }
  };
  const def = defOf(type);
  if (def) visit(def, 1, [def]);
  return [...out];
}

export interface Balance {
  good: GoodId;
  /** Units a minute, if everything you have (sites too) ran at full staff. */
  could: number;
  wants: number;
  makers: number;
  /** How many more makers it takes (negative: how many users the rest would feed). */
  more: number;
  maker?: BuildingDef;
}

/** Whether your buildings match each other, good by good: what they could make against what they could use. */
export function balances(world: World, me: number): Balance[] {
  const mine = world.buildings.filter((b) => b.owner === me && b.city && b.type !== 'house');
  const out: Balance[] = [];
  for (const good of GOOD_IDS) {
    const makers = mine.filter((b) => recipeMakes(b.def, good));
    const could = makers.reduce((t, b) => t + makesRate(b.def, good) * (b.def.econ!.extract ? b.city!.yield : 1), 0);
    const people = PEOPLE.some((p) => p === good) ? Math.max(0, flow(world, me, good).need - mine.reduce((t, b) => t + (b.complete ? takesRate(b.def, good) : 0), 0)) : 0;
    const wants = mine.reduce((t, b) => t + takesRate(b.def, good), 0) + people;
    if (could < 0.5 && wants < 0.5) continue;
    const maker = makerOf(world, me, good);
    // New ones are taken to be as good as the ones you have.
    const each = makers.length ? could / makers.length : maker ? makesRate(maker, good) : 1;
    out.push({ good, could, wants, makers: makers.length, maker, more: wants > could * 1.05 ? Math.ceil((wants - could) / Math.max(0.1, each) - 0.05) : 0 });
  }
  return out;
}

// --- What stands between a building and being any use.

export interface Lack {
  /** For the build bar. */
  icon: string;
  text: string;
  /** What would end it. */
  build?: string;
  good?: GoodId;
}

/** Stock that counts as a supply of its own for a while. */
const PLENTY = 40;

/** Looks up what is missing for many buildings at once (one look at the world for each good). */
export function lackFinder(world: World, me: number): (type: string) => Lack[] {
  const pc = world.city!.players[me]!;
  const mine = world.buildings.filter((b) => b.owner === me && b.city);
  const source = new Map<GoodId, boolean>();
  const comes = (g: GoodId) => {
    let known = source.get(g);
    if (known === undefined) source.set(g, (known = mine.some((b) => recipeMakes(b.def, g)) || imported(world, me, g)));
    return known;
  };
  const powered = pc.powerSupply > 0 || mine.some((b) => (b.def.econ?.power ?? 0) < 0);
  return (type) => {
    const def = defOf(type);
    const e = def?.econ;
    if (!def || !e) return [];
    const out: Lack[] = [];
    const lack = (g: GoodId, text: string) => {
      const maker = makerOf(world, me, g);
      out.push({ icon: GOODS[g].icon, text: `${text}, and nothing of yours makes it${maker ? ` (${maker.name})` : ''}`, build: maker?.id, good: g });
    };
    for (const [g, n] of Object.entries(e.materials ?? {}) as Array<[GoodId, number]>) {
      if (get(pc.stockpile, g) < n && !comes(g)) lack(g, `Needs ${n} ${GOODS[g].name.toLowerCase()} to build: you have ${Math.floor(get(pc.stockpile, g))}`);
    }
    for (const g of new Set([...keys(e.recipe?.in), ...keys(e.supplies)])) {
      if (get(pc.stockpile, g) < PLENTY && !comes(g) && !out.some((l) => l.good === g)) lack(g, `Runs on ${GOODS[g].name.toLowerCase()}`);
    }
    if (e.jobs?.tier && pc.population[e.jobs.tier] < 1) out.push({ icon: '👷', text: `Needs ${e.jobs.count} ${TIERS[e.jobs.tier]!.name.toLowerCase()}: you have none` });
    if ((e.power ?? 0) > 0 && !powered) out.push({ icon: '⚡', text: `Needs ${e.power} MW: you have no power yet`, build: 'power_plant' });
    return out;
  };
}

