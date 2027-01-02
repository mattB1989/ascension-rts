// Working in another country (DESIGN.md §8): with a mining rights treaty you may dig, drill and quarry
// on your partner's land, and lay the roads, track and stops to bring it home. They keep the land and
// get a royalty on what comes out of it.

import type { BuildingDef } from '../../data/types.ts';
import type { Building } from '../types.ts';
import type { World } from '../world.ts';

/** Share of the value of what a mine digs up (at reference prices) that goes to the country it stands in. */
export const ROYALTY = 0.2;

const DEPOSITS = new Set(['stone', 'ore', 'oil', 'rare', 'uranium']);
const STOPS = new Set(['rail_station', 'river_dock']);

/** Mines, wells and quarries: what a mining rights treaty is about. */
export const digs = (def: BuildingDef): boolean => !!def.econ?.extract && DEPOSITS.has(def.placement ?? '');

/** What you may build on a partner's land. */
export const buildsAbroad = (def: BuildingDef): boolean => digs(def) || STOPS.has(def.id);

/** Has `player` the right to dig on `owner`'s land? */
export function mayMine(world: World, player: number, owner: number): boolean {
  if (owner < 0 || owner === player) return false;
  const city = world.city!;
  if (city.war[player]?.[owner]) return false;
  return city.treaties.some((t) => t.kind === 'mining' && ((t.a === player && t.b === owner) || (t.a === owner && t.b === player)));
}

/** The other country this building stands in (-1: it stands at home, or on land nobody owns). */
export function hostOf(world: World, b: Building): number {
  const map = world.map;
  const owner = world.city!.regionOwner[map.region[Math.floor(b.y) * map.width + Math.floor(b.x)]!] ?? -1;
  return owner === b.owner ? -1 : owner;
}

/** War: each side takes over what the other had built on its land. */
export function seizeAbroad(world: World, a: number, b: number): void {
  const city = world.city!;
  for (const x of world.buildings) {
    if (!x.city || !buildsAbroad(x.def) || (x.owner !== a && x.owner !== b)) continue;
    const host = hostOf(world, x);
    if (host !== a && host !== b) continue;
    world.emit({ kind: 'notify', player: x.owner, text: `⚔ ${world.players[host]!.name} has seized your ${x.def.name}`, x: x.x, y: x.y });
    x.owner = host;
  }
  for (const t of city.trucks) {
    const home = world.getBuilding(t.home);
    if (home) t.owner = home.owner;
  }
}
