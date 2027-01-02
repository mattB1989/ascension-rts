// Goods at a glance: how much of each you hold, whether it is piling up or being used
// faster than it is made, and how long it lasts. Shown in the strip in the top bar.

import { GOOD_IDS, YEAR_SECONDS, type GoodId } from '../data/goods.ts';
import { get } from '../sim/city/state.ts';
import type { Building } from '../sim/types.ts';
import { CONSUMPTION } from '../data/city.ts';
import { houseCapacity } from '../sim/city/economy.ts';
import { homesWant } from '../sim/city/trends.ts';
import type { World } from '../sim/world.ts';

export interface Flow {
  good: GoodId;
  stock: number;
  /** Over the last game minute (building sites, recruits and trade not counted). */
  made: number;
  used: number;
  /** What would be used if there were enough: hungry homes buy nothing, but want it all the same. */
  need: number;
  trend: 'up' | 'down' | 'level';
  /** Its colour everywhere: short (red), in balance or taken care of by trade (green), more than you use (blue), not moving (none). */
  tone: 'down' | 'fit' | 'up' | 'idle';
  /** Game years until it runs out at this rate (null: it doesn't). */
  lasts: number | null;
  /** Where it is heading: the same once everything being built works at full staff (null: nothing under way changes it). */
  soon: { made: number; need: number; tone: Flow['tone'] } | null;
}

/** A building just finished shows in the averages only after about a minute: until then it counts as on its way. */
const RAMP = 60;

/** Share of a building's work that is still to come (0: what it does is measured already). */
export function toCome(world: World, b: Building): number {
  if (!b.complete) return 1;
  const since = b.city?.doneAt;
  return since === undefined ? 0 : Math.max(0, 1 - (world.time - since) / RAMP);
}

/** What the buildings under way will make and use a minute, fully staffed and supplied. */
export function underway(world: World, me: number, good: GoodId): { made: number; need: number } {
  let made = 0;
  let need = 0;
  for (const b of world.buildings) {
    if (b.owner !== me || !b.city) continue;
    const part = toCome(world, b);
    if (!part) continue;
    if (b.type === 'house') {
      // Its people eat; what else they want shows once it has grown.
      if (good === 'food' && !b.complete) need += (houseCapacity(b) * CONSUMPTION.food * 60) / YEAR_SECONDS;
      continue;
    }
    const r = b.def.econ?.recipe;
    if (!r) continue;
    made += (part * (r.out[good] ?? 0) * 60 * (b.def.econ!.extract ? b.city.yield : 1)) / r.seconds;
    need += (part * (r.in[good] ?? 0) * 60) / r.seconds;
  }
  return { made, need };
}

/** Warn when a good runs out within this many years: time enough to build what makes more. */
export const RUNNING_OUT = 5;

/** Goods are made and used in batches: small differences are noise. */
function trendOf(made: number, need: number): Flow['trend'] {
  const net = made - need;
  return Math.abs(net) < 2 || Math.abs(net) <= Math.max(made, need) * 0.15 ? 'level' : net > 0 ? 'up' : 'down';
}

export function flow(world: World, me: number, good: GoodId): Flow {
  const pc = world.city!.players[me]!;
  const stock = get(pc.stockpile, good);
  const made = get(pc.made, good);
  const used = get(pc.used, good);
  const need = Math.max(used, homesWant(world, me, good));
  const net = made - need;
  const trend = trendOf(made, need);
  const rules = [pc.trade[good], ...Object.values(pc.deals).map((d) => d[good])].filter((r) => r !== undefined);
  // Trade evens it out, as long as it keeps up.
  const sold = rules.some((r) => r.export >= 0 && stock <= r.export + 40);
  const bought = rules.some((r) => r.import > 0 && stock >= r.import / 2);
  const toneOf = (t: Flow['trend'], moving: boolean): Flow['tone'] => (t === 'up' ? (sold ? 'fit' : 'up') : t === 'down' ? (bought ? 'fit' : 'down') : moving ? 'fit' : 'idle');
  const tone = toneOf(trend, made > 0 || used > 0);
  const more = underway(world, me, good);
  const soon = more.made + more.need < 0.5 ? null : { made: made + more.made, need: need + more.need, tone: toneOf(trendOf(made + more.made, need + more.need), true) };
  return { good, stock, made, used, need, trend, tone, lasts: trend === 'down' ? (stock / -net) * (60 / YEAR_SECONDS) : null, soon };
}

/** Every good you hold, make or use. */
export function flows(world: World, me: number): Flow[] {
  return GOOD_IDS.map((g) => flow(world, me, g)).filter((f) => f.stock >= 1 || f.made > 0 || f.need > 0 || f.soon);
}

/** Whether a standing order brings this good in as it is used up. */
export function imported(world: World, me: number, good: GoodId): boolean {
  const pc = world.city!.players[me]!;
  return (pc.trade[good]?.import ?? 0) > 0 || Object.values(pc.deals).some((d) => (d[good]?.import ?? 0) > 0);
}

/** The mark that goes with the colour, so it never depends on the colour alone. */
export const TONE_MARK = { down: '▼', fit: '●', up: '▲', idle: '' } as const;

export function yearsText(years: number): string {
  if (years < 1) return 'under a year';
  const n = Math.round(years);
  return n > 20 ? 'over 20 years' : `about ${n} year${n === 1 ? '' : 's'}`;
}
