// Goods at a glance: how much of each you hold, whether it is piling up or being used
// faster than it is made, and how long it lasts. Shown in the strip in the top bar.

import { GOOD_IDS, YEAR_SECONDS, type GoodId } from '../data/goods.ts';
import { get } from '../sim/city/state.ts';
import type { World } from '../sim/world.ts';

export interface Flow {
  good: GoodId;
  stock: number;
  /** Over the last game minute (building sites, recruits and trade not counted). */
  made: number;
  used: number;
  trend: 'up' | 'down' | 'level';
  /** Game years until it runs out at this rate (null: it doesn't). */
  lasts: number | null;
}

/** Warn when a good runs out within this many years: time enough to build what makes more. */
export const RUNNING_OUT = 5;

export function flow(world: World, me: number, good: GoodId): Flow {
  const pc = world.city!.players[me]!;
  const stock = get(pc.stockpile, good);
  const made = get(pc.made, good);
  const used = get(pc.used, good);
  const net = made - used;
  // Goods are made and used in batches: small differences are noise.
  const real = Math.abs(net) >= 2 && Math.abs(net) > Math.max(made, used) * 0.15;
  const trend = !real ? 'level' : net > 0 ? 'up' : 'down';
  return { good, stock, made, used, trend, lasts: trend === 'down' ? (stock / -net) * (60 / YEAR_SECONDS) : null };
}

/** Every good you hold, make or use. */
export function flows(world: World, me: number): Flow[] {
  return GOOD_IDS.map((g) => flow(world, me, g)).filter((f) => f.stock >= 1 || f.made > 0 || f.used > 0);
}

/** Whether a standing order brings this good in as it is used up. */
export function imported(world: World, me: number, good: GoodId): boolean {
  const pc = world.city!.players[me]!;
  return (pc.trade[good]?.import ?? 0) > 0 || Object.values(pc.deals).some((d) => (d[good]?.import ?? 0) > 0);
}

export function yearsText(years: number): string {
  if (years < 1) return 'under a year';
  const n = Math.round(years);
  return n > 20 ? 'over 20 years' : `about ${n} year${n === 1 ? '' : 's'}`;
}
