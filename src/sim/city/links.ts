// Links between towns, all working the same way. A road joins whatever touches it. Track and water
// join through their stops: a nation's finished Rail Stations on the same track, and its finished
// River Docks on the same water, make one network of the roads they stand on, so workers, power and
// water are shared. Offices and stops beside such track or water need no road, and construction crews
// go there by road, rail and boat.

import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { BARGE, RAIL, railAccess, waterBeside } from './rail.ts';
import { pathTo, searchRoads } from './roads.ts';
import { ROAD } from '../../data/city.ts';
import { waterBody, waterGrid } from './water.ts';

/** Ways to travel other than by road. */
const WAYS = ['rail', 'water'] as const;
type Way = (typeof WAYS)[number];

/** Buildings that can live off track or water alone, without a road. */
export const linkSide = (b: Pick<Building, 'type'>): boolean => b.type === 'rail_station' || b.type === 'river_dock' || b.type === 'regional_office';

/** The ways this building touches: a station only its track and a dock only its water, an office both. */
const waysOf = (b: Building): Way[] => WAYS.filter((w) => (b.city?.[w] ?? -1) >= 0 && b.type !== (w === 'rail' ? 'river_dock' : 'rail_station'));

/** A finished stop, where people and goods change between the road and this way. */
const stop = (b: Building, way: Way): boolean => b.complete && b.type === (way === 'rail' ? 'rail_station' : 'river_dock') && (b.city?.[way] ?? -1) >= 0;
const isStop = (b: Building): boolean => WAYS.some((w) => stop(b, w));

/** Once a second, after every building has its road network (`comp`): networks joined by rail or water get one id, per nation. */
export function joinNetworks(world: World): void {
  const city = world.city!;
  const sides: Building[] = [];
  for (const b of world.buildings) {
    if (!b.city || !linkSide(b)) continue;
    b.city.rail = city.railCount ? railAccess(world, b) : -1;
    b.city.water = b.type === 'rail_station' ? -1 : waterBeside(world, b);
    if (waysOf(b).length) sides.push(b);
  }
  // Ids after those of the roads: tracks, then waters.
  const id = (b: Building, way: Way) => (way === 'rail' ? city.road.length + city.railComp[b.city!.rail!]! : city.road.length * 2 + waterBody(world.map, b.city!.water!));
  for (const owner of new Set(sides.filter(isStop).map((b) => b.owner))) {
    const parent = new Map<number, number>();
    const root = (x: number): number => {
      let r = x;
      while (parent.has(r)) r = parent.get(r)!;
      return r;
    };
    const linked = new Set<number>();
    for (const s of sides) {
      if (s.owner !== owner) continue;
      for (const way of waysOf(s)) {
        if (!stop(s, way)) continue;
        const t = id(s, way);
        linked.add(t);
        if (!s.city!.comp) continue;
        const a = root(s.city!.comp);
        const b = root(t);
        // Road ids are the smaller ones, so a network with a road keeps a road's id.
        if (a !== b) parent.set(Math.max(a, b), Math.min(a, b));
      }
    }
    const crews = new Set<number>();
    for (const b of world.buildings) {
      if (b.owner !== owner || !b.city?.comp) continue;
      b.city.comp = root(b.city.comp);
      if (b.complete && b.def.econ?.crews) crews.add(b.city.comp);
    }
    // Offices and stops beside a link are on its network, unless only their road leads to builders.
    for (const b of sides) {
      if (b.owner !== owner) continue;
      for (const way of waysOf(b)) {
        const t = id(b, way);
        if (!linked.has(t)) continue;
        if (!b.city!.comp || (crews.has(root(t)) && !crews.has(b.city!.comp))) b.city!.comp = root(t);
      }
    }
  }
}

/** Does this nation have a finished dock on the water beside these tiles? */
export function dockOnWater(world: World, player: number, at: Pick<Building, 'tx' | 'ty' | 'w' | 'h'>): boolean {
  const tile = waterBeside(world, at);
  if (tile < 0) return false;
  const body = waterBody(world.map, tile);
  return world.buildings.some((b) => {
    if (b.owner !== player || b.type !== 'river_dock' || !b.complete) return false;
    const t = waterBeside(world, b);
    return t >= 0 && waterBody(world.map, t) === body;
  });
}

/** Why a site on no network at all gets nothing, and what would link it. */
export function cutOff(b: Building): string {
  if (!linkSide(b)) return 'No road: connect it to your roads';
  if ((b.city!.rail ?? -1) >= 0) return 'Cut off: its track leads to no finished Rail Station of yours. Build one where the track meets your roads';
  if ((b.city!.water ?? -1) >= 0) return 'No road: connect it to your roads, or build a River Dock in your town on the same water';
  return 'No road: connect it to your roads, or to a railway with a Rail Station of yours';
}

/**
 * The quickest trip for a crew by road, rail and boat to a building `wanted` says yes to, changing
 * between them at finished stops. `limit` is in tiles of good road; track and water count for the
 * time they take. The path runs over road, rail and water tiles; null when there is none.
 */
export function linkTrip(world: World, home: Building, idx: Map<number, Building[]>, limit: number, wanted: (b: Building) => boolean): { site: Building; path: number[] } | null {
  const city = world.city!;
  const at: Record<Way, Map<number, Building[]>> = { rail: new Map(), water: new Map() };
  let stops = 0;
  for (const b of world.buildings) {
    if (b.owner !== home.owner || !linkSide(b)) continue;
    if (isStop(b)) stops++;
    for (const way of waysOf(b)) at[way].set(b.city![way]!, [...(at[way].get(b.city![way]!) ?? []), b]);
  }
  if (!stops) return null;
  type Leg = { cost: number; path: number[]; tile: number; by: Way | 'road'; site: Building | null };
  const time = (by: Leg['by'], path: number[]) => (by === 'road' ? path.length : by === 'rail' ? path.reduce((t, i) => t + ROAD.speed / railSpeed(world, i), 0) : (path.length * ROAD.speed) / BARGE.speed);
  const open: Leg[] = [{ cost: 0, path: [], tile: home.city!.access, by: 'road', site: null }];
  const been = new Set<string>();
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[k]!.cost) k = i;
    const now = open.splice(k, 1)[0]!;
    if (now.site) return { site: now.site, path: now.path };
    const key = `${now.by}:${now.tile}`;
    if (been.has(key)) continue;
    been.add(key);
    // One leg: everything on it that is a site, or a stop to change at.
    const ends: Array<[number, Building]> = [];
    const seen = new Set<number>();
    const { by } = now;
    searchRoads(world, now.tile, by === 'road' ? limit - now.cost : 10000, (tile) => {
      for (const b of (by === 'road' ? idx : at[by]).get(tile) ?? []) {
        if (b.owner !== home.owner || seen.has(b.id) || !(wanted(b) || (by === 'road' ? isStop(b) : stop(b, by)))) continue;
        seen.add(b.id);
        ends.push([tile, b]);
      }
      return false;
    }, by === 'road' ? undefined : by === 'rail' ? city.rail : waterGrid(world.map));
    for (const [tile, b] of ends) {
      const leg = pathTo(world, tile);
      const cost = now.cost + time(by, leg);
      if (cost > limit) continue;
      const path = now.path.concat(leg);
      if (wanted(b)) open.push({ cost, path, tile, by, site: b });
      else if (by !== 'road') {
        if (b.city!.access >= 0) open.push({ cost, path, tile: b.city!.access, by: 'road', site: null });
      } else for (const way of WAYS) if (stop(b, way)) open.push({ cost, path, tile: b.city![way]!, by: way, site: null });
    }
  }
  return null;
}

/** Tiles per second on this piece of track. */
export function railSpeed(world: World, tile: number): number {
  return RAIL.speed * (world.city!.rail[tile] === 2 ? RAIL.maglevSpeed : 1);
}
