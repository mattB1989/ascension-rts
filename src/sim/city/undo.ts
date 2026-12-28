// Undo (Ctrl+Z): takes back your latest building and bulldozer orders. It is an order like any
// other, recorded and applied in the simulation, so saves and replays stay exact.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings.ts';
import type { BuildingDef } from '../../data/types.ts';
import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { addCityBuilding, demolish } from './place.ts';
import { setPipe } from './pipes.ts';
import { setRail } from './rail.ts';
import { findAccess, roadAllowed, setRoad } from './roads.ts';
import { add, type CityBuildingState } from './state.ts';
import type { CityCommand } from './index.ts';

/** How many orders back you can go. */
const DEPTH = 20;

type Grid = 'road' | 'rail' | 'pipe';
const GRIDS: readonly Grid[] = ['road', 'rail', 'pipe'];

export type UndoEntry =
  /** Buildings placed: ids and what each cost. */
  | { kind: 'placed'; ids: number[]; price: number }
  /** Tiles changed: what was there before and after, road condition before; `cost` for all of them. */
  | { kind: 'tiles'; tiles: Array<{ grid: Grid; i: number; was: number; now: number; condition: number }>; cost: number }
  | { kind: 'demolished'; id: number; type: BuildingTypeId; tx: number; ty: number; complete: boolean; progress: number; hp: number; city: CityBuildingState };

/** Carry out a building order and remember how to take it back (yours only: rivals never undo). */
export function recordUndo(world: World, c: CityCommand, apply: () => void): void {
  const city = world.city!;
  const pc = city.players[c.player];
  if (!pc || world.players[c.player]?.role !== 'human') return apply();
  let entry: UndoEntry | null = null;
  const credits = pc.credits;
  if (c.kind === 'place' || c.kind === 'placeMany') {
    const had = world.buildings.length;
    apply();
    const ids = world.buildings.slice(had).map((b) => b.id);
    if (ids.length) entry = { kind: 'placed', ids, price: (credits - pc.credits) / ids.length };
  } else if (c.kind === 'demolish') {
    const b = world.getBuilding(c.building);
    apply();
    if (b?.city && !world.getBuilding(b.id)) {
      entry = { kind: 'demolished', id: b.id, type: b.type, tx: b.tx, ty: b.ty, complete: b.complete, progress: b.progress, hp: b.hp, city: b.city };
    }
  } else if (c.kind === 'road' || c.kind === 'rail' || c.kind === 'pipe' || c.kind === 'unroad') {
    const { width, height } = world.map;
    const at = new Set(c.tiles.filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height).map(([x, y]) => y * width + x));
    const before = [...at].flatMap((i) => GRIDS.map((grid) => ({ grid, i, was: city[grid][i]!, condition: city.condition[i]! })));
    apply();
    const tiles = before.map((t) => ({ ...t, now: city[t.grid][t.i]! })).filter((t) => t.was !== t.now);
    if (tiles.length) entry = { kind: 'tiles', tiles, cost: credits - pc.credits };
  } else return apply();
  if (!entry) return;
  const stack = (pc.undo ??= []);
  stack.push(entry);
  if (stack.length > DEPTH) stack.shift();
}

/** Take back the latest order. Returns what to tell the player. */
export function undoLast(world: World, player: number): string {
  const pc = world.city!.players[player];
  const e = pc?.undo?.pop();
  if (!pc || !e) return 'Nothing to undo';
  const refund = (n: number) => {
    pc.credits += n;
    pc.year.construction = Math.max(0, pc.year.construction - n);
    return n > 0 ? `, ₡${Math.round(n)} back` : '';
  };
  if (e.kind === 'placed') {
    const there = e.ids.map((id) => world.getBuilding(id)).filter((b): b is Building => !!b && b.owner === player);
    if (!there.length) return "Can't undo: it is no longer there";
    const open = there.filter((b) => !b.complete);
    const name = there[0]!.def.name;
    if (!open.length) return `Can't undo: ${name} is already finished (B: bulldozer)`;
    const hall = world.buildings.find((b) => b.owner === player && b.type === 'town_hall');
    for (const b of open) {
      // Materials already on the site go back to the Town Hall.
      if (hall?.city) for (const [g, n] of Object.entries(b.city!.delivered)) add(hall.city.stock, g as never, n!);
      demolish(world, b);
    }
    return `↩ Undone: ${name}${open.length > 1 ? ` ×${open.length}` : ''}${refund(e.price * open.length)}`;
  }
  if (e.kind === 'demolished') return restore(world, player, e, pc.undo!);
  // Tiles changed again since (or built over, or lost to someone else) stay as they are.
  // Laying puts roads first (rail may need their bridges); removing takes rail off first.
  const { width } = world.map;
  const laid = e.tiles.some((t) => t.now > t.was);
  let n = 0;
  for (const t of laid ? [...e.tiles].reverse() : e.tiles) {
    const x = t.i % width;
    const y = Math.floor(t.i / width);
    const reg = world.map.nearRegion[t.i]!;
    if (world.city![t.grid][t.i] !== t.now || (reg && !roadAllowed(world, player, reg)) || (t.was && world.occupancy[t.i])) continue;
    if (t.grid === 'road') {
      if (!t.was && t.now === 2 && world.city!.rail[t.i]) continue;
      setRoad(world, x, y, t.was > 0);
      if (t.was) world.city!.condition[t.i] = t.condition;
    } else if (t.grid === 'rail') setRail(world, x, y, t.was > 0, t.was === 2);
    else setPipe(world, x, y, t.was > 0);
    n++;
  }
  if (!n) return "Can't undo: the land has changed since";
  const names = { road: 'road', rail: 'railway', pipe: 'pipeline' };
  return `↩ Undone: ${names[e.tiles[0]!.grid]}${laid ? '' : ' removal'}${refund((e.cost * n) / e.tiles.length)}`;
}

/** Put a demolished building back as it was. */
function restore(world: World, player: number, e: Extract<UndoEntry, { kind: 'demolished' }>, stack: UndoEntry[]): string {
  const { map } = world;
  const city = world.city!;
  const def: BuildingDef = BUILDINGS[e.type];
  const [w, h] = def.size;
  for (let y = e.ty; y < e.ty + h; y++) {
    for (let x = e.tx; x < e.tx + w; x++) {
      const i = y * map.width + x;
      const owner = city.regionOwner[map.region[i]!];
      // An unfinished Regional Office stands on land nobody owns yet.
      const mine = owner === player || (e.type === 'regional_office' && owner === -1);
      if (!mine || world.occupancy[i] || city.road[i] || city.rail[i] || city.pipe[i]) return `Can't undo: the ground where the ${def.name} stood is taken`;
    }
  }
  if (def.limit !== undefined && world.buildings.filter((b) => b.owner === player && b.type === e.type).length >= def.limit) return `Can't undo: limit ${def.limit}`;
  const b = addCityBuilding(world, e.type, player, e.tx, e.ty, e.complete);
  b.progress = e.progress;
  b.hp = Math.min(b.maxHp, e.hp);
  // Its trucks, trains and crews turned back or went with it.
  b.city = { ...e.city, access: findAccess(world, b), incoming: {}, trucksOut: 0, crewsOut: 0, crewsHere: 0, trainsOut: 0 };
  // It has a new id: undoing the order that placed it still has to find it.
  for (const s of stack) if (s.kind === 'placed') s.ids = s.ids.map((id) => (id === e.id ? b.id : id));
  return `↩ Undone: ${def.name} is back`;
}
