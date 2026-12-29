// Goods at a glance: how much of each you hold, whether it is piling up or being used
// faster than it is made, and how long it lasts. Shown in the strip in the top bar.

import { CONSUMPTION, HOUSE_LEVELS } from '../data/city.ts';
import { GOOD_IDS, YEAR_SECONDS, type GoodId } from '../data/goods.ts';
import { get } from '../sim/city/state.ts';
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
}

/** Warn when a good runs out within this many years: time enough to build what makes more. */
export const RUNNING_OUT = 5;

/** Units a minute your homes would buy: food for everyone, other goods where the house needs them to keep its level. */
function homesWant(world: World, me: number, good: GoodId): number {
  if (!(good in CONSUMPTION)) return 0;
  let people = 0;
  for (const h of world.buildings) {
    if (h.owner !== me || h.type !== 'house' || !h.complete || !h.city) continue;
    if (good === 'food' || (HOUSE_LEVELS[h.city.level]!.needs as readonly string[]).includes(good)) people += h.city.residents;
  }
  return (people * CONSUMPTION[good as keyof typeof CONSUMPTION] * 60) / YEAR_SECONDS;
}

export function flow(world: World, me: number, good: GoodId): Flow {
  const pc = world.city!.players[me]!;
  const stock = get(pc.stockpile, good);
  const made = get(pc.made, good);
  const used = get(pc.used, good);
  const need = Math.max(used, homesWant(world, me, good));
  const net = made - need;
  // Goods are made and used in batches: small differences are noise.
  const real = Math.abs(net) >= 2 && Math.abs(net) > Math.max(made, need) * 0.15;
  const trend = !real ? 'level' : net > 0 ? 'up' : 'down';
  const rules = [pc.trade[good], ...Object.values(pc.deals).map((d) => d[good])].filter((r) => r !== undefined);
  // Trade evens it out, as long as it keeps up.
  const sold = rules.some((r) => r.export >= 0 && stock <= r.export + 40);
  const bought = rules.some((r) => r.import > 0 && stock >= r.import / 2);
  const tone = trend === 'up' ? (sold ? 'fit' : 'up') : trend === 'down' ? (bought ? 'fit' : 'down') : made > 0 || used > 0 ? 'fit' : 'idle';
  return { good, stock, made, used, need, trend, tone, lasts: trend === 'down' ? (stock / -net) * (60 / YEAR_SECONDS) : null };
}

/** Every good you hold, make or use. */
export function flows(world: World, me: number): Flow[] {
  return GOOD_IDS.map((g) => flow(world, me, g)).filter((f) => f.stock >= 1 || f.made > 0 || f.need > 0);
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
