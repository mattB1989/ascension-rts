// The recent past in numbers, for the curves behind the top bar: money, people, jobs, mood, power and
// every good, noted every few seconds. Kept in the game (and its saves) for people, not for AI nations.
// Nothing in the simulation reads it.

import { CONSUMPTION, HOUSE_LEVELS, houseLevelAge } from '../../data/city.ts';
import { GOOD_IDS, sumTiers, YEAR_SECONDS, type GoodId } from '../../data/goods.ts';
import type { World } from '../world.ts';
import { houseCapacity } from './economy.ts';
import { get, type PlayerCity } from './state.ts';

/** Game seconds between two notes, and how many are kept (ten game years). */
export const TREND_EVERY = 5;
export const TREND_KEEP = 240;

export interface TrendPoint {
  /** Game time. */
  t: number;
  credits: number;
  /** Credits since the point before: taxes and sales, and running costs with imports (not construction). */
  earned: number;
  spent: number;
  people: number;
  places: number;
  workforce: number;
  jobs: number;
  /** 0..1. */
  happy: number;
  /** MW made and needed, and what storage holds. */
  power: number;
  demand: number;
  stored: number;
  /** Per good: made and needed a minute, what your stores hold, and what lies everywhere else (makers, users, markets). */
  goods: Partial<Record<GoodId, [made: number, need: number, store: number, elsewhere: number]>>;
}

export interface Trends {
  points: TrendPoint[];
  /** This year's totals at the last point. */
  earned: number;
  spent: number;
}

/**
 * Units a minute your homes would buy: food for everyone, other goods where the house needs them to keep its level.
 * Once you make a good, also what homes buy of it on the way up (as in `households`): that is what houses growing needs.
 */
export function homesWant(world: World, player: number, good: GoodId): number {
  if (!(good in CONSUMPTION)) return 0;
  const pc = world.city!.players[player]!;
  const sold = get(pc.made, good) > 0;
  const needs = (level: number) => (HOUSE_LEVELS[level]?.needs ?? []) as readonly string[];
  let people = 0;
  for (const h of world.buildings) {
    if (h.owner !== player || h.type !== 'house' || !h.complete || !h.city) continue;
    const l = h.city.level;
    if (good === 'food' || needs(l).includes(good) || (sold && ((good === 'goods' && l >= 1) || (houseLevelAge(l + 1) <= pc.age && needs(l + 1).includes(good))))) people += h.city.residents;
  }
  return (people * CONSUMPTION[good as keyof typeof CONSUMPTION] * 60) / YEAR_SECONDS;
}

const earnedIn = (y: PlayerCity['year']) => y.taxes + y.trade;
const spentIn = (y: PlayerCity['year']) => y.imports + y.upkeep + y.roads + y.military;

/** Once a second, after everything else has been worked out. */
export function noteTrends(world: World, sec: number): void {
  if (sec % TREND_EVERY) return;
  world.city!.players.forEach((pc, id) => {
    if (world.players[id]?.role !== 'human') return;
    // The first time there is nothing to compare this year's totals with: start from here.
    const tr = pc.trends;
    if (!tr) {
      pc.trends = { points: [], earned: earnedIn(pc.year), spent: spentIn(pc.year) };
      return;
    }
    // The year's totals start again at zero each new year.
    const since = (total: (y: PlayerCity['year']) => number, had: number) => (sec % YEAR_SECONDS === 0 ? total(pc.lastYear) : total(pc.year)) - had;
    const p: TrendPoint = {
      t: world.time,
      credits: pc.credits,
      earned: since(earnedIn, tr.earned),
      spent: since(spentIn, tr.spent),
      people: sumTiers(pc.population),
      places: 0,
      workforce: sumTiers(pc.workforce),
      jobs: sumTiers(pc.jobs),
      happy: pc.happiness,
      power: pc.powerSupply,
      demand: pc.powerDemand,
      stored: pc.storeLevel ?? 0,
      goods: {},
    };
    tr.earned = earnedIn(pc.year);
    tr.spent = spentIn(pc.year);
    const inStore: Partial<Record<GoodId, number>> = {};
    for (const b of world.buildings) {
      if (b.owner !== id || !b.complete || !b.city) continue;
      if (b.type === 'house') {
        if (b.city.access >= 0 && (b.city.sabotagedUntil ?? 0) <= world.time) p.places += houseCapacity(b);
      } else if (b.def.econ?.storage) for (const g of GOOD_IDS) if (b.city.stock[g]) inStore[g] = (inStore[g] ?? 0) + b.city.stock[g]!;
    }
    for (const g of GOOD_IDS) {
      const made = get(pc.made, g);
      const need = Math.max(get(pc.used, g), homesWant(world, id, g));
      const all = get(pc.stockpile, g);
      const store = inStore[g] ?? 0;
      if (made || need || all >= 0.5) p.goods[g] = [made, need, store, Math.max(0, all - store)].map((n) => Math.round(n * 10) / 10) as [number, number, number, number];
    }
    tr.points.push(p);
    if (tr.points.length > TREND_KEEP) tr.points.shift();
  });
}
