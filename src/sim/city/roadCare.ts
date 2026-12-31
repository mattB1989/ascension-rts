// Road upkeep is national: the staffed Maintenance Depots of a nation, wherever they
// stand, share the work of keeping up all its roads. What they can do against what is
// needed (the age of every tile, and traffic) sets a level, and every road drifts
// towards the condition that goes with it. Traffic wears busy roads below that.

import { ROAD } from '../../data/city.ts';
import type { World } from '../world.ts';

export interface RoadCare {
  /** Road tiles looked after. */
  tiles: number;
  /** Condition lost a second to age and traffic, and what the depots can put back. */
  need: number;
  capacity: number;
  /** Share of the need that is met (0..1). */
  level: number;
  /** Finished depots, those being built, and how many fully staffed ones it takes. */
  depots: number;
  coming: number;
  needed: number;
  /** Share of the finished depots' jobs that are filled (1 without depots). */
  staff: number;
}

export function roadCare(world: World, player: number): RoadCare {
  const pc = world.city!.players[player]!;
  const tiles = pc.roadTiles ?? roadsByOwner(world)[player] ?? 0;
  const need = (tiles * ROAD.ageWear) / 10 + (pc.roadTraffic ?? 0);
  let depots = 0;
  let coming = 0;
  let staffed = 0;
  let manned = 0;
  for (const d of world.buildings) {
    if (d.owner !== player || d.type !== 'maintenance_depot' || !d.city) continue;
    if (!d.complete) {
      coming++;
      continue;
    }
    depots++;
    const staff = Math.min(1, d.city.workers / (d.def.econ!.jobs?.count ?? 1));
    manned += staff;
    if (d.city.access >= 0) staffed += staff;
  }
  const capacity = staffed * ROAD.repair;
  return { tiles, need, capacity, level: need > 0 ? Math.min(1, capacity / need) : 1, depots, coming, needed: Math.ceil(need / ROAD.repair - 1e-9), staff: depots ? manned / depots : 1 };
}

/** Condition a road without traffic settles at. */
export const settlesAt = (level: number): number => ROAD.ageFloor + (1 - ROAD.ageFloor) * level;

/** Once a second: traffic is averaged; every few seconds roads drift to their nation's level. */
export function updateRoadCare(world: World, sec: number): void {
  const city = world.city!;
  for (const pc of city.players) {
    const had = pc.roadTraffic ?? 0;
    pc.roadTraffic = had + ((pc.roadWorn ?? 0) - had) / ROAD.trafficSeconds;
    pc.roadWorn = 0;
  }
  for (const d of world.buildings) {
    if (d.type !== 'maintenance_depot' || !d.complete || !d.city) continue;
    const jobs = d.def.econ!.jobs?.count ?? 1;
    d.city.efficiency = d.city.access < 0 ? 0 : Math.min(1, d.city.workers / jobs);
    if (d.city.status === '' && d.city.efficiency < 1) d.city.status = d.city.workers ? `Short of staff (${d.city.workers}/${jobs})` : 'No workers: build houses on these roads';
  }
  if (sec % ROAD.careEvery) return;
  // Roads across free land are looked after by the nation whose network they are on.
  const users = new Map<number, number>();
  for (const b of world.buildings) {
    if (!b.city || b.city.access < 0) continue;
    const net = city.comp[b.city.access]!;
    if (net && !users.has(net)) users.set(net, b.owner);
  }
  const near = world.map.nearRegion;
  const keeper = (i: number): number => {
    const owner = city.regionOwner[near[i]!] ?? -1;
    return owner >= 0 ? owner : (users.get(city.comp[i]!) ?? -1);
  };
  const counts = new Array<number>(city.players.length).fill(0);
  const roads: number[] = [];
  for (let i = 0; i < city.road.length; i++) {
    if (!city.road[i]) continue;
    roads.push(i);
    const p = keeper(i);
    if (p >= 0) counts[p]!++;
  }
  const levels = city.players.map((pc, p) => {
    pc.roadTiles = counts[p]!;
    return roadCare(world, p).level;
  });
  const age = (ROAD.ageWear * ROAD.careEvery) / 10;
  for (const i of roads) {
    const level = levels[keeper(i)] ?? 0;
    const goal = settlesAt(level);
    const c = city.condition[i]!;
    city.condition[i] = c > goal ? Math.max(goal, c - age) : c + (goal - c) * Math.min(1, ROAD.mend * level * ROAD.careEvery);
  }
}

let roadOwners: { world: World; version: number; counts: number[] } | null = null;

/** Road tiles per owner, recounted when roads change. */
export function roadsByOwner(world: World): number[] {
  const city = world.city!;
  if (roadOwners && roadOwners.world === world && roadOwners.version === city.roadVersion) return roadOwners.counts;
  const counts = new Array(world.players.length).fill(0);
  const near = world.map.nearRegion;
  for (let i = 0; i < city.road.length; i++) {
    if (!city.road[i]) continue;
    const o = city.regionOwner[near[i]!] ?? -1;
    // Roads on unclaimed land (links between towns) are public: nobody pays their upkeep.
    if (o >= 0) counts[o]++;
  }
  roadOwners = { world, version: city.roadVersion, counts };
  return counts;
}
