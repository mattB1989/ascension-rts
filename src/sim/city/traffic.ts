// What moves over the links, whatever they are: every road, track and water tile counts the
// vehicles that pass, and one that carries more than it can slows them down. Who sent what to
// whom is noted too (for people, not AI nations), for the maps; nothing in the simulation reads that.

import type { GoodId } from '../../data/goods.ts';
import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { add, get, type CityState } from './state.ts';

/**
 * Vehicles a minute a tile carries at full speed, and the speed left (as a share) however crowded it gets.
 * A truck carries 10, a train 60, a barge 40: in goods, track carries four times what a road does, maglev ten, water nearly three.
 */
export const CAPACITY = { road: 90, rail: 60, maglev: 150, water: 60, slowest: 0.5 } as const;
export type LinkKind = 'road' | 'rail' | 'maglev' | 'water';

/** Averages run over about this many game seconds; brought up to date every few seconds. */
const OVER = 60;
const EVERY = 5;
const FADE = Math.exp(-EVERY / OVER);

/** Goods that went from one building to another (0: overseas). */
export interface Haul {
  owner: number;
  from: number;
  to: number;
  good: GoodId;
  by: 'truck' | 'rail' | 'water' | 'air' | 'pipe' | 'freight' | 'ship';
  /** Units a minute, averaged. */
  rate: number;
  /** Game time of the last arrival. */
  last: number;
}

/** A vehicle drives onto a tile. */
export function pass(city: CityState, tile: number): void {
  city.traffic ??= new Float32Array(city.road.length);
  city.traffic[tile]!++;
}

/** Vehicles a minute on this tile lately. */
export const trafficOn = (city: CityState, tile: number): number => city.traffic?.[tile] ?? 0;

/** Share of full speed left on a tile as crowded as this one (1: room to spare). */
export function crowding(city: CityState, tile: number, kind: LinkKind): number {
  const n = trafficOn(city, tile);
  return n <= CAPACITY[kind] ? 1 : Math.max(CAPACITY.slowest, CAPACITY[kind] / n);
}

/** Goods arrived. */
export function noteHaul(world: World, owner: number, from: number, to: number, good: GoodId, n: number, by: Haul['by']): void {
  if (world.players[owner]?.role !== 'human' || n <= 0) return;
  const city = world.city!;
  const list = (city.hauls ??= []);
  let h = list.find((x) => x.from === from && x.to === to && x.good === good && x.by === by && x.owner === owner);
  if (!h) list.push((h = { owner, from, to, good, by, rate: 0, last: 0 }));
  h.rate += n;
  h.last = world.time;
}

/** Once a second: what passed a while ago counts for less. */
export function updateTraffic(world: World, sec: number): void {
  if (sec % EVERY) return;
  const city = world.city!;
  const t = city.traffic;
  if (t) for (let i = 0; i < t.length; i++) if (t[i]) t[i] = t[i]! < 0.05 ? 0 : t[i]! * FADE;
  if (!city.hauls?.length) return;
  for (const h of city.hauls) h.rate *= FADE;
  city.hauls = city.hauls.filter((h) => h.rate > 0.2 && (!h.from || world.getBuilding(h.from)) && (!h.to || world.getBuilding(h.to)));
}

// --- Trucks: those a building comes with, and more that its owner buys for it.

export const TRUCKS = { price: 400, upkeep: 30, most: 4 } as const;

export const trucksOf = (b: Building): number => (b.def.econ?.trucks ?? 0) + (b.city?.moreTrucks ?? 0);

/** Why this building can't get another truck (null: it can). */
export function truckProblem(world: World, player: number, b: Building): string | null {
  if (b.owner !== player || !b.city || !b.def.econ?.trucks) return 'It has no trucks of its own';
  if (!b.complete) return 'Not built yet';
  if ((b.city.moreTrucks ?? 0) >= TRUCKS.most) return `No room for more than ${TRUCKS.most} extra trucks`;
  if (world.city!.players[player]!.credits < TRUCKS.price) return 'Not enough credits';
  return null;
}

export function buyTruck(world: World, player: number, b: Building): string | null {
  const why = truckProblem(world, player, b);
  if (why) return why;
  const pc = world.city!.players[player]!;
  pc.credits -= TRUCKS.price;
  pc.year.construction += TRUCKS.price;
  b.city!.moreTrucks = (b.city!.moreTrucks ?? 0) + 1;
  return null;
}

/** Let one go again (no refund): its upkeep ends. */
export function sellTruck(player: number, b: Building): void {
  if (b.owner === player && b.city?.moreTrucks) b.city.moreTrucks--;
}

// --- The same for the trains, barges and planes of stations, docks and airports.

export const TRAINS: Partial<Record<string, { price: number; upkeep: number; most: number }>> = {
  rail_station: { price: 1200, upkeep: 90, most: 3 },
  river_dock: { price: 800, upkeep: 60, most: 3 },
  airport: { price: 4000, upkeep: 300, most: 3 },
};

export const trainsOf = (b: Building): number => (b.def.econ?.trains ?? 0) + (b.city?.moreTrains ?? 0);

/** Why this station, dock or airport can't get another train, barge or plane (null: it can). */
export function trainProblem(world: World, player: number, b: Building): string | null {
  const t = TRAINS[b.type];
  if (b.owner !== player || !b.city || !t) return 'It has no trains of its own';
  if (!b.complete) return 'Not built yet';
  if ((b.city.moreTrains ?? 0) >= t.most) return `No room for more than ${t.most} extra`;
  if (world.city!.players[player]!.credits < t.price) return 'Not enough credits';
  return null;
}

export function buyTrain(world: World, player: number, b: Building): string | null {
  const why = trainProblem(world, player, b);
  if (why) return why;
  const pc = world.city!.players[player]!;
  const { price } = TRAINS[b.type]!;
  pc.credits -= price;
  pc.year.construction += price;
  b.city!.moreTrains = (b.city!.moreTrains ?? 0) + 1;
  return null;
}

export function sellTrain(player: number, b: Building): void {
  if (b.owner === player && b.city?.moreTrains) b.city.moreTrains--;
}

/** What the extra vehicles of a building cost a year. */
export const fleetUpkeep = (b: Building): number => (b.city?.moreTrucks ?? 0) * TRUCKS.upkeep + (b.city?.moreTrains ?? 0) * (TRAINS[b.type]?.upkeep ?? 0);

/** Total units a minute moved for a player into or out of a building, per good. */
export function hauled(world: World, id: number, side: 'from' | 'to'): Partial<Record<GoodId, number>> {
  const out: Partial<Record<GoodId, number>> = {};
  for (const h of world.city!.hauls ?? []) if (h[side] === id) add(out, h.good, h.rate);
  for (const g of Object.keys(out) as GoodId[]) if (get(out, g) < 0.3) delete out[g];
  return out;
}
