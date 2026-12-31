// How well your roads are kept up, in words: the national level, what worn roads cost
// your trucks, and whether it takes more depots or more workers. Reads the world only.

import { ROAD } from '../data/city.ts';
import { roadCare, type RoadCare } from '../sim/city/roadCare.ts';
import type { World } from '../sim/world.ts';

/** Fewer road tiles than this are not worth a depot. */
export const FEW_ROADS = 60;

export interface RoadWear extends RoadCare {
  /** Average condition of your roads (1 new, 0 ruined). */
  condition: number;
  /** Truck speed on them, as a share of a new road's. */
  speed: number;
  /** What would help: another depot, workers for those you have, or nothing (it is fine, or a depot is on its way). */
  lacks: 'depots' | 'workers' | null;
}

export function roadWear(world: World, me: number): RoadWear {
  const city = world.city!;
  const near = world.map.nearRegion;
  const care = roadCare(world, me);
  let tiles = 0;
  let sum = 0;
  for (let i = 0; i < city.road.length; i++) {
    if (!city.road[i] || city.regionOwner[near[i]!] !== me) continue;
    tiles++;
    sum += city.condition[i]!;
  }
  const condition = tiles ? sum / tiles : 1;
  const short = tiles >= FEW_ROADS && care.level < 0.95;
  const lacks = !short ? null : care.depots + care.coming < care.needed ? 'depots' : care.depots >= care.needed ? 'workers' : null;
  return { ...care, tiles, condition, speed: ROAD.worstSpeed + (1 - ROAD.worstSpeed) * condition, lacks };
}

/** "Road upkeep 72%: 2 depots, you need 3". */
export function upkeepText(r: RoadWear): string {
  const have = `${r.depots} depot${r.depots === 1 ? '' : 's'}${r.coming ? ` and ${r.coming} being built` : ''}`;
  const need = r.lacks === 'workers' ? `only ${Math.round(r.staff * 100)}% of their jobs are filled` : r.needed > r.depots ? `you need ${r.needed}` : 'enough';
  return `Road upkeep ${Math.round(r.level * 100)}%: ${have}, ${need}`;
}

const recent = new WeakMap<World, { key: string; wear: RoadWear }>();

/** The same, worked out again only every few game seconds or when roads or buildings change. */
export function recentRoadWear(world: World, me: number): RoadWear {
  const key = [me, Math.floor(world.tick / 75), world.city!.roadVersion, world.buildings.length].join();
  const had = recent.get(world);
  if (had?.key === key) return had.wear;
  const wear = roadWear(world, me);
  recent.set(world, { key, wear });
  return wear;
}
