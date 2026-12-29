// Worn roads slow every truck: finds your worn roads that no Maintenance Depot reaches,
// and the place where one would do the most good. Reads the world only.

import { ROAD } from '../data/city.ts';
import { YEAR_SECONDS } from '../data/goods.ts';
import type { Building } from '../sim/types.ts';
import { searchRoads } from '../sim/city/roads.ts';
import type { World } from '../sim/world.ts';

/** Below this a road visibly breaks up and trucks lose a quarter of their speed or more. */
export const WORN = 0.5;
/** Worn road tiles out of reach of any depot that are worth a warning. */
export const WORN_TILES = 25;

export interface RoadWear {
  /** Your road tiles, and their average condition (1 new, 0 ruined). */
  tiles: number;
  condition: number;
  /** Truck speed on them, as a share of a new road's. */
  speed: number;
  /** Worn tiles no depot reaches (one being built counts). */
  unkept: number;
  /** Where a new depot would reach the most wear (null: nothing to gain), and how many worn tiles it would reach. */
  spot: { tx: number; ty: number; reaches: number } | null;
}

export function roadWear(world: World, me: number): RoadWear {
  const city = world.city!;
  const W = world.map.width;
  const near = world.map.nearRegion;
  const kept = new Set<number>();
  for (const d of world.buildings) {
    if (d.owner !== me || d.type !== 'maintenance_depot' || !d.city || d.city.access < 0) continue;
    searchRoads(world, d.city.access, ROAD.depotRadius, (t) => (kept.add(t), false));
  }
  let tiles = 0;
  let sum = 0;
  const bad = new Set<number>();
  for (let i = 0; i < city.road.length; i++) {
    if (!city.road[i] || city.regionOwner[near[i]!] !== me) continue;
    tiles++;
    sum += city.condition[i]!;
    if (city.condition[i]! < WORN && !kept.has(i)) bad.add(i);
  }
  const condition = tiles ? sum / tiles : 1;
  let spot: RoadWear['spot'] = null;
  if (bad.size >= WORN_TILES) {
    const all = [...bad];
    const step = Math.max(1, Math.floor(all.length / 16));
    for (let k = 0; k < all.length; k += step) {
      let reaches = 0;
      searchRoads(world, all[k]!, ROAD.depotRadius, (t) => {
        if (bad.has(t)) reaches++;
        return false;
      });
      if (!spot || reaches > spot.reaches) spot = { tx: all[k]! % W, ty: Math.floor(all[k]! / W), reaches };
    }
  }
  return { tiles, condition, speed: ROAD.worstSpeed + (1 - ROAD.worstSpeed) * condition, unkept: bad.size, spot };
}

/** What a depot is doing: the roads in its reach, and years until they are in good repair (null: it can't keep up, or stands idle). */
export function depotWork(world: World, d: Building): { tiles: number; condition: number; years: number | null } {
  const city = world.city!;
  let tiles = 0;
  let sum = 0;
  if (d.city!.access >= 0) {
    searchRoads(world, d.city!.access, ROAD.depotRadius, (t) => {
      tiles++;
      sum += city.condition[t]!;
      return false;
    });
  }
  // Against age; wear by trucks is small beside it.
  const gain = ROAD.repair * (d.city!.workers / (d.def.econ!.jobs?.count ?? 1)) - (tiles * ROAD.ageWear) / 10;
  return { tiles, condition: tiles ? sum / tiles : 1, years: gain > 0 ? Math.max(0, tiles * 0.97 - sum) / gain / YEAR_SECONDS : null };
}

const recent = new WeakMap<World, { key: string; wear: RoadWear }>();

/** The same, worked out again only every ten game seconds or when roads or buildings change (it searches a lot of road). */
export function recentRoadWear(world: World, me: number): RoadWear {
  const key = [me, Math.floor(world.tick / 150), world.city!.roadVersion, world.buildings.length].join();
  const had = recent.get(world);
  if (had?.key === key) return had.wear;
  const wear = roadWear(world, me);
  recent.set(world, { key, wear });
  return wear;
}
