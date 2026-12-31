// Railways as links between towns: a nation's finished stations join the road networks
// they stand on, so workers, power and water are shared along the track. Offices and
// stations beside such track need no road, and construction crews ride the rails to them.

import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { RAIL, railAccess } from './rail.ts';
import { pathTo, searchRoads } from './roads.ts';
import { ROAD } from '../../data/city.ts';

/** Buildings that can live off the railway alone, without a road. */
export const railSide = (b: Pick<Building, 'type'>): boolean => b.type === 'rail_station' || b.type === 'regional_office';

const finished = (b: Building): boolean => b.type === 'rail_station' && b.complete && (b.city?.rail ?? -1) >= 0;

/** Once a second, after every building has its road network (`comp`): networks joined by rail get one id, per nation. */
export function joinNetworks(world: World): void {
  const city = world.city!;
  const sides: Building[] = [];
  for (const b of world.buildings) {
    if (!b.city || !railSide(b)) continue;
    b.city.rail = city.railCount ? railAccess(world, b) : -1;
    if (b.city.rail >= 0) sides.push(b);
  }
  const track = (b: Building) => city.road.length + city.railComp[b.city!.rail!]!;
  for (const owner of new Set(sides.filter(finished).map((b) => b.owner))) {
    const parent = new Map<number, number>();
    const root = (x: number): number => {
      let r = x;
      while (parent.has(r)) r = parent.get(r)!;
      return r;
    };
    const linked = new Set<number>();
    for (const s of sides) {
      if (s.owner !== owner || !finished(s)) continue;
      const t = track(s);
      linked.add(t);
      if (!s.city!.comp) continue;
      const a = root(s.city!.comp);
      const b = root(t);
      // Road ids are the smaller ones, so a network with a road keeps a road's id.
      if (a !== b) parent.set(Math.max(a, b), Math.min(a, b));
    }
    const crews = new Set<number>();
    for (const b of world.buildings) {
      if (b.owner !== owner || !b.city?.comp) continue;
      b.city.comp = root(b.city.comp);
      if (b.complete && b.def.econ?.crews) crews.add(b.city.comp);
    }
    // Offices and sites beside the track are on its network, unless only their road leads to builders.
    for (const b of sides) {
      if (b.owner !== owner || !linked.has(track(b))) continue;
      const rail = root(track(b));
      if (!b.city!.comp || (crews.has(rail) && !crews.has(b.city!.comp))) b.city!.comp = rail;
    }
  }
}

/**
 * The quickest trip for a crew by road and rail to a building `wanted` says yes to, changing
 * between the two at finished stations. `limit` is in tiles of good road; track counts for
 * the time it takes. The path runs over road and rail tiles; null when there is none.
 */
export function railTrip(world: World, home: Building, idx: Map<number, Building[]>, limit: number, wanted: (b: Building) => boolean): { site: Building; path: number[] } | null {
  const city = world.city!;
  const byTrack = new Map<number, Building[]>();
  let stations = 0;
  for (const b of world.buildings) {
    if (b.owner !== home.owner || !railSide(b) || (b.city?.rail ?? -1) < 0) continue;
    if (finished(b)) stations++;
    const list = byTrack.get(b.city!.rail!);
    if (list) list.push(b);
    else byTrack.set(b.city!.rail!, [b]);
  }
  if (!stations) return null;
  type Stop = { cost: number; path: number[]; tile: number; rail: boolean; site: Building | null };
  const open: Stop[] = [{ cost: 0, path: [], tile: home.city!.access, rail: false, site: null }];
  const been = new Set<string>();
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.cost < open[k]!.cost) k = i;
    const at = open.splice(k, 1)[0]!;
    if (at.site) return { site: at.site, path: at.path };
    const key = `${at.rail}:${at.tile}`;
    if (been.has(key)) continue;
    been.add(key);
    // One leg by road or by rail: every stop on it that is a site, or a station to change at.
    const stops: Array<[number, Building]> = [];
    const seen = new Set<number>();
    searchRoads(world, at.tile, at.rail ? 10000 : limit - at.cost, (tile) => {
      for (const b of (at.rail ? byTrack : idx).get(tile) ?? []) {
        if (b.owner !== home.owner || seen.has(b.id) || !(wanted(b) || finished(b))) continue;
        seen.add(b.id);
        stops.push([tile, b]);
      }
      return false;
    }, at.rail ? city.rail : undefined);
    for (const [tile, b] of stops) {
      const leg = pathTo(world, tile);
      const cost = at.cost + (at.rail ? leg.reduce((t, i) => t + ROAD.speed / railSpeed(world, i), 0) : leg.length);
      if (cost > limit) continue;
      const path = at.path.concat(leg);
      if (wanted(b)) open.push({ cost, path, tile, rail: at.rail, site: b });
      else {
        const next = at.rail ? b.city!.access : b.city!.rail!;
        if (next >= 0) open.push({ cost, path, tile: next, rail: !at.rail, site: null });
      }
    }
  }
  return null;
}

/** Tiles per second on this piece of track. */
export function railSpeed(world: World, tile: number): number {
  return RAIL.speed * (world.city!.rail[tile] === 2 ? RAIL.maglevSpeed : 1);
}
