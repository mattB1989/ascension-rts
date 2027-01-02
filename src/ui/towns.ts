// Who can work where. People reach any job on the roads they live on, however far, and on roads joined
// to them by stations or docks; never one on other roads, nor one that asks for more skill than they
// have. This tells those cases apart, town by town (a town: everything on one network). Reads only.

import { sumTiers, TIERS, type Tier } from '../data/goods.ts';
import { houseTier, WORK_SHARE } from '../sim/city/economy.ts';
import { jobsOf } from '../sim/city/state.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';

/** Why jobs stay open: the people who could do them live on other roads, are not skilled enough, or there are none. */
export type Cause = 'roads' | 'skill' | 'people';

export interface Town {
  /** Its network (0: no road at all). */
  comp: number;
  name: string;
  /** Without work and open jobs, by skill. */
  idle: number[];
  open: number[];
  buildings: Building[];
  /** Why its jobs are open, by the skill asked for. */
  cause: Array<Cause | null>;
  text: string;
  at: { x: number; y: number };
  /** The road ends nearest to each other, here and in the town whose people could work here. */
  join?: { x: number; y: number };
}

export function towns(world: World, me: number): Town[] {
  const by = new Map<number, Town>();
  for (const b of world.buildings) {
    const c = b.city;
    if (b.owner !== me || !c || !b.complete || (b.type !== 'house' && !b.def.econ?.jobs)) continue;
    let t = by.get(c.comp);
    if (!t) by.set(c.comp, (t = { comp: c.comp, name: '', idle: [0, 0, 0, 0], open: [0, 0, 0, 0], buildings: [], cause: [null, null, null, null], text: '', at: { x: b.x, y: b.y } }));
    t.buildings.push(b);
    if (b.type === 'house') t.idle[houseTier(b)]! += Math.floor(c.residents * WORK_SHARE);
    else t.open[b.def.econ!.jobs!.tier]! += jobsOf(b);
  }
  const list = [...by.values()];
  for (const t of list) {
    // No road, no work: each of those stands for itself.
    if (t.comp) {
      // Own skill first, then those left over take simpler work, as in the simulation.
      for (const up of [0, 1, 2, 3]) for (let tier = 0; tier + up < TIERS.length; tier++) {
        const n = Math.min(t.idle[tier + up]!, t.open[tier]!);
        t.idle[tier + up]! -= n;
        t.open[tier]! -= n;
      }
    }
    const main = t.buildings.find((b) => b.type === 'town_hall') ?? t.buildings.find((b) => b.type === 'regional_office') ?? t.buildings[0]!;
    t.at = { x: main.x, y: main.y };
    const region = world.map.regions[world.map.nearRegion[Math.floor(main.y) * world.map.width + Math.floor(main.x)]! - 1]?.name;
    t.name = t.comp ? region ?? main.def.name : 'Without a road';
  }
  // Two towns in one region: say what stands there.
  for (const t of list) if (t.comp && list.some((o) => o !== t && o.name === t.name)) t.name += ` (${(t.buildings.find((b) => b.type !== 'house') ?? t.buildings[0]!).def.name})`;
  for (const t of list) {
    const parts: string[] = [];
    for (const tier of [0, 1, 2, 3] as Tier[]) {
      const open = t.open[tier]!;
      if (!open) continue;
      const skilled = (o: Town) => sumTiers(o.idle.map((n, i) => (i >= tier ? n : 0)));
      const from = list.filter((o) => o !== t && skilled(o) > 0).sort((a, b) => skilled(b) - skilled(a))[0];
      const who = tier ? TIERS[tier].name.toLowerCase() : 'workers';
      if (!t.comp) {
        t.cause[tier] = 'roads';
        parts.push(`${open} jobs for ${who} have no road: nobody can get there`);
      } else if (from) {
        t.cause[tier] = 'roads';
        parts.push(`${open} jobs for ${who} are open, and ${skilled(from)} who could do them live in ${from.name}, on other roads: join the two by road, or by stations or docks`);
        t.join ??= gap(world, t, from);
      } else if (tier && sumTiers(t.idle) > 0) {
        t.cause[tier] = 'skill';
        parts.push(`${open} jobs ask for ${who}, but those without work have less skill: houses with more services raise them`);
      } else {
        t.cause[tier] = 'people';
        parts.push(`${open} jobs for ${who} are open and no ${who} are free: build houses, or help them grow`);
      }
    }
    const idle = sumTiers(t.idle);
    if (idle && !parts.length) parts.push(t.comp ? `${idle} without work and no job open on these roads: build workplaces here, or join them to a town with open jobs` : `${idle} without work: no road leads to their houses`);
    t.text = parts.join('. ');
  }
  return list.sort((a, b) => b.buildings.length - a.buildings.length || a.comp - b.comp);
}

/** Where the first town's buildings come nearest to the second's. */
function gap(world: World, a: Town, b: Town): { x: number; y: number } | undefined {
  const W = world.map.width;
  const ends = (t: Town) => t.buildings.filter((x) => x.city!.access >= 0).map((x) => [x.city!.access % W, Math.floor(x.city!.access / W)] as const);
  let best = Infinity;
  let at: { x: number; y: number } | undefined;
  const there = ends(b);
  for (const [x, y] of ends(a)) for (const [p, q] of there) {
    const d = (x - p) ** 2 + (y - q) ** 2;
    if (d < best) {
      best = d;
      at = { x: (x + p) / 2 + 0.5, y: (y + q) / 2 + 0.5 };
    }
  }
  return at;
}

/** Why a workplace is short of people (null: it isn't). */
export function shortOf(list: readonly Town[], b: Building): { cause: Cause; town: Town } | null {
  const job = b.def.econ?.jobs;
  if (!job || !b.city || b.city.workers >= jobsOf(b)) return null;
  const town = list.find((t) => t.buildings.includes(b));
  const cause = town?.cause[job.tier];
  return town && cause ? { cause, town } : null;
}
