// Railways (DESIGN.md §6): track drawn like roads (level crossings allowed, and
// over road bridges), stations that are warehouses on the line, and trains that
// carry big loads fast between stations of the same network. A station collects
// goods that other stations on its line want (what the buildings around them are
// short of), so trucks drop them at the nearest station and trains do the long haul.

import { isOpenLand, Terrain, type TerrainId } from '../map.ts';
import { NavLayer } from '../nav.ts';
import { GOOD_IDS, type GoodId } from '../../data/goods.ts';
import { DT } from '../time.ts';
import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { pathTo, roadAllowed, searchRoads } from './roads.ts';
import { add, get, type Stock } from './state.ts';
import { crowding, noteHaul, pass, trainsOf } from './traffic.ts';
import { waterBody } from './water.ts';

export const RAIL = {
  cost: 40,
  /** Maglev (Nano age): laid over track or new, faster trains. */
  maglevCost: 120,
  maglevSpeed: 2.5,
  upkeepPerYear: 2,
  /** Tiles per second. */
  speed: 8,
  /** Units a train carries. */
  load: 60,
  /** Smallest load worth a trip. */
  minLoad: 15,
  /** Road tiles around a station whose needs it serves. */
  reach: 40,
} as const;

export interface Train {
  id: number;
  owner: number;
  /** Station it belongs to and goes back to. */
  home: number;
  to: number;
  path: number[];
  pos: number;
  prevPos: number;
  phase: 'out' | 'back';
  good: GoodId | null;
  amount: number;
  /** A cargo plane between airports (flies straight; no track). */
  air?: boolean;
  /** A barge between river docks. */
  boat?: boolean;
}

/** Why a railway (or maglev) cannot go on this tile (null: it can). Maglev may upgrade existing track. */
export function railProblem(world: World, player: number, tx: number, ty: number, maglev = false): string | null {
  const map = world.map;
  const city = world.city!;
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 'Off the map';
  const i = ty * map.width + tx;
  if (maglev && (city.players[player]?.age ?? 0) < 2) return 'Maglev needs the Nano Age';
  if (city.rail[i] === 2 || (city.rail[i] && !maglev)) return 'Already a railway';
  if (city.rail[i] && maglev) return roadAllowed(world, player, map.nearRegion[i]!) ? null : 'Not your territory';
  if (!roadAllowed(world, player, map.nearRegion[i]!)) return 'Not your territory';
  if (world.occupancy[i]) return 'Blocked';
  const t = map.terrain[i] as TerrainId;
  if (isOpenLand(t) || t === Terrain.Forest) return null;
  if (t === Terrain.Bridge) return null;
  if (t === Terrain.Shallow || t === Terrain.Deep) return 'Railways cross water on road bridges';
  return 'Too steep';
}

export function placeRails(world: World, player: number, tiles: ReadonlyArray<readonly [number, number]>, maglev = false): { built: number; problem: string | null } {
  const pc = world.city!.players[player]!;
  const cost = maglev ? RAIL.maglevCost : RAIL.cost;
  let built = 0;
  let problem: string | null = null;
  for (const [tx, ty] of tiles) {
    const why = railProblem(world, player, tx, ty, maglev);
    if (why) {
      if (why !== 'Already a railway') problem ??= why;
      continue;
    }
    if (pc.credits < cost) {
      problem = 'Not enough credits';
      break;
    }
    pc.credits -= cost;
    pc.year.construction += cost;
    setRail(world, tx, ty, true, maglev);
    built++;
  }
  return { built, problem };
}

export function setRail(world: World, tx: number, ty: number, on: boolean, maglev = false): void {
  const map = world.map;
  const city = world.city!;
  const i = ty * map.width + tx;
  const want = on ? (maglev ? 2 : 1) : 0;
  if (city.rail[i] === want) return;
  if (on && map.terrain[i] === Terrain.Forest) map.terrain[i] = Terrain.Grass;
  if (!city.rail[i] && on) city.railCount++;
  if (city.rail[i] && !on) city.railCount--;
  city.rail[i] = want;
  city.railVersion++;
}

/** Remove railways (no refund). */
export function removeRails(world: World, player: number, tiles: ReadonlyArray<readonly [number, number]>): number {
  const map = world.map;
  const city = world.city!;
  let n = 0;
  for (const [tx, ty] of tiles) {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
    const i = ty * map.width + tx;
    if (!city.rail[i]) continue;
    const reg = map.nearRegion[i]!;
    if (reg && city.regionOwner[reg] !== player && city.regionOwner[reg] !== -1) continue;
    setRail(world, tx, ty, false);
    n++;
  }
  return n;
}

/** The rail tile a station is reached from (first rail tile along its edge), or -1. */
export function railAccess(world: World, b: Pick<Building, 'tx' | 'ty' | 'w' | 'h'>): number {
  const map = world.map;
  const rail = world.city!.rail;
  const w = map.width;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < map.height && rail[y * w + x] ? y * w + x : -1);
  for (let x = b.tx; x < b.tx + b.w; x++) for (const y of [b.ty + b.h, b.ty - 1]) {
    const a = at(x, y);
    if (a >= 0) return a;
  }
  for (let y = b.ty; y < b.ty + b.h; y++) for (const x of [b.tx + b.w, b.tx - 1]) {
    const a = at(x, y);
    if (a >= 0) return a;
  }
  return -1;
}

/** Hubs: rail stations (connected by track) and airports (all of one owner's airports are connected). */
export const HUBS = new Set(['rail_station', 'airport', 'river_dock']);
export const AIR = { speed: 14, load: 30 } as const;
/** River barges between docks on the same water. */
export const BARGE = { speed: 4, load: 40 } as const;

export function isHub(b: Building): boolean {
  return HUBS.has(b.type);
}

/** Which network a hub is on (0: none): its rail network, -1 for the air network, below that the water a dock stands on. */
export function network(world: World, b: Building): number {
  if (b.type === 'airport') return -1;
  if (b.type === 'river_dock') {
    const w = waterBeside(world, b);
    return w < 0 ? 0 : -1 - waterBody(world.map, w);
  }
  const r = b.city!.rail;
  return r === undefined || r < 0 ? 0 : world.city!.railComp[r]!;
}

export function hubs(world: World, owner: number): Building[] {
  return world.buildings.filter((b) => isHub(b) && b.owner === owner && b.complete && b.city);
}

/** What the buildings around a hub are short of (computed every few seconds). */
function updateWants(world: World, idx: Map<number, Building[]>, demand: (b: Building, g: GoodId) => number): void {
  for (const s of world.buildings) {
    if (!isHub(s) || !s.complete || !s.city) continue;
    const c = s.city;
    const wants: Stock = {};
    if (c.access >= 0) {
      searchRoads(world, c.access, RAIL.reach, (tile) => {
        const list = idx.get(tile);
        if (!list) return false;
        for (const b of list) {
          if (b === s || b.owner !== s.owner || !b.city || isHub(b) || b.type === 'trade_port') continue;
          for (const g of GOOD_IDS) {
            const d = demand(b, g);
            if (d > 0) add(wants, g, d);
          }
        }
        return false;
      });
    }
    c.wants = wants;
  }
}

/** Goods this hub should collect for others on its network (trucks bring them; see demandFor). */
export function stationDemand(world: World, s: Building, g: GoodId): number {
  const c = s.city!;
  const net = network(world, s);
  if (!net) return 0;
  let want = 0;
  for (const d of hubs(world, s.owner)) {
    if (d === s || network(world, d) !== net) continue;
    want += Math.max(0, get(d.city!.wants ?? {}, g) - get(d.city!.stock, g) - get(d.city!.incoming, g));
  }
  const load = s.type === 'airport' ? AIR.load : s.type === 'river_dock' ? BARGE.load : RAIL.load;
  return Math.max(0, Math.min(load * 2, want) - get(c.stock, g) - get(c.incoming, g));
}

/** Tiles along a straight line (a flight path). */
function linePath(world: World, a: Building, b: Building): number[] {
  const w = world.map.width;
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    const x = Math.floor(a.x + ((b.x - a.x) * k) / n);
    const y = Math.floor(a.y + ((b.y - a.y) * k) / n);
    out.push(y * w + x);
  }
  return out;
}

/** The water tile beside a dock (river, lake or sea), or -1. */
export function waterBeside(world: World, b: Pick<Building, 'tx' | 'ty' | 'w' | 'h'>): number {
  const map = world.map;
  const W = map.width;
  for (let y = b.ty - 1; y <= b.ty + b.h; y++) {
    for (let x = b.tx - 1; x <= b.tx + b.w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= map.height) continue;
      if (x >= b.tx && x < b.tx + b.w && y >= b.ty && y < b.ty + b.h) continue;
      const t = map.terrain[y * W + x];
      if (t === Terrain.Shallow || t === Terrain.Deep) return y * W + x;
    }
  }
  return -1;
}

/** Barge routes between two docks, as tiles (cached; null when the water doesn't connect). */
const bargeRoutes = new WeakMap<World, Map<string, number[] | null>>();
function bargePath(world: World, a: Building, b: Building): number[] | null {
  let cache = bargeRoutes.get(world);
  if (!cache) bargeRoutes.set(world, (cache = new Map()));
  const key = `${a.id}:${b.id}`;
  if (cache.has(key)) return cache.get(key)!;
  const W = world.map.width;
  const wa = waterBeside(world, a);
  const wb = waterBeside(world, b);
  let tiles: number[] | null = null;
  if (wa >= 0 && wb >= 0) {
    const p = world.pathfinder.findPath(NavLayer.Water, (wa % W) + 0.5, Math.floor(wa / W) + 0.5, (wb % W) + 0.5, Math.floor(wb / W) + 0.5);
    if (p && p.length >= 2 && Math.floor(p[p.length - 2]!) === wb % W && Math.floor(p[p.length - 1]!) === Math.floor(wb / W)) {
      // Waypoints to a tile-by-tile path.
      tiles = [wa];
      let px = (wa % W) + 0.5;
      let py = Math.floor(wa / W) + 0.5;
      for (let k = 0; k < p.length; k += 2) {
        const qx = p[k]!;
        const qy = p[k + 1]!;
        const n = Math.max(1, Math.ceil(Math.hypot(qx - px, qy - py)));
        for (let s = 1; s <= n; s++) tiles.push(Math.floor(py + ((qy - py) * s) / n) * W + Math.floor(px + ((qx - px) * s) / n));
        px = qx;
        py = qy;
      }
    }
  }
  cache.set(key, tiles);
  cache.set(`${b.id}:${a.id}`, tiles ? tiles.slice().reverse() : null);
  return tiles;
}

/** A hub with an idle train (or plane) sends it where its goods are wanted most. */
function dispatchTrain(world: World, s: Building): void {
  const city = world.city!;
  const c = s.city!;
  const e = s.def.econ!;
  const air = s.type === 'airport';
  const boat = s.type === 'river_dock';
  const net = network(world, s);
  if (trainsOf(s) <= (c.trainsOut ?? 0) || !net || c.workers <= 0) return;
  if ((e.power ?? 0) > 0 && !c.powered) return;
  const load = air ? AIR.load : boat ? BARGE.load : RAIL.load;
  let best: { d: Building; g: GoodId; n: number } | null = null;
  for (const d of hubs(world, s.owner)) {
    if (d === s || network(world, d) !== net) continue;
    if (boat && !bargePath(world, s, d)) continue;
    for (const g of GOOD_IDS) {
      const spare = get(c.stock, g) - get(c.wants ?? {}, g);
      if (spare < 1) continue;
      const want = get(d.city!.wants ?? {}, g) - get(d.city!.stock, g) - get(d.city!.incoming, g);
      const n = Math.floor(Math.min(spare, want, load));
      if (n >= Math.min(RAIL.minLoad, want) && n >= 1 && (!best || n > best.n)) best = { d, g, n };
    }
  }
  if (!best) return;
  let path: number[];
  if (air) path = linePath(world, s, best.d);
  else if (boat) path = bargePath(world, s, best.d)!;
  else {
    const goal = best.d.city!.rail!;
    const end = searchRoads(world, c.rail!, 10000, (tile) => tile === goal, city.rail);
    if (end < 0) return;
    path = pathTo(world, end);
  }
  add(c.stock, best.g, -best.n);
  add(best.d.city!.incoming, best.g, best.n);
  c.trainsOut = (c.trainsOut ?? 0) + 1;
  city.trains.push({ id: city.nextTrainId++, owner: s.owner, home: s.id, to: best.d.id, path, pos: 0, prevPos: 0, phase: 'out', good: best.g, amount: best.n, air, boat });
}

function finishTrain(world: World, t: Train): void {
  const city = world.city!;
  city.trains.splice(city.trains.indexOf(t), 1);
  const home = world.getBuilding(t.home);
  if (home?.city) {
    home.city.trainsOut = Math.max(0, (home.city.trainsOut ?? 1) - 1);
    if (t.good && t.amount > 0) add(home.city.stock, t.good, t.amount);
  }
}

/** Every tick: trains and planes move; once a second each hub may send one; every 5 s hubs work out what they need. */
export function updateRail(world: World, idx: Map<number, Building[]>, demand: (b: Building, g: GoodId) => number): void {
  const city = world.city!;
  const sec = Math.floor(world.tick / 15);
  if (world.tick % 15 === 7 && sec % 5 === 0 && world.buildings.some((b) => isHub(b) && b.complete)) updateWants(world, idx, demand);
  if (!city.trains.length && !world.buildings.some((b) => isHub(b) && b.complete)) return;
  for (const t of [...city.trains]) {
    t.prevPos = t.pos;
    const last = t.path.length - 1;
    const here = t.path[Math.min(last, Math.floor(t.pos))]!;
    const speed = t.air ? AIR.speed : (t.boat ? BARGE.speed : RAIL.speed * (city.rail[here] === 2 ? RAIL.maglevSpeed : 1)) * crowding(city, here, t.boat ? 'water' : city.rail[here] === 2 ? 'maglev' : 'rail');
    const next = Math.min(last, t.pos + speed * DT);
    const k = Math.min(last, Math.ceil(next));
    if (!t.air && !t.boat && !city.rail[t.path[k]!]) {
      // Track taken up: the train is lost, its cargo goes back to the station.
      if (t.phase === 'out' && t.good) {
        const dest = world.getBuilding(t.to);
        if (dest?.city) add(dest.city.incoming, t.good, -t.amount);
      }
      finishTrain(world, t);
      continue;
    }
    if (!t.air && Math.floor(next) !== Math.floor(t.pos)) pass(city, t.path[Math.floor(next)]!);
    t.pos = next;
    if (t.pos < last) continue;
    if (t.phase === 'back') {
      finishTrain(world, t);
      continue;
    }
    const dest = world.getBuilding(t.to);
    if (dest?.city && t.good) {
      add(dest.city.incoming, t.good, -t.amount);
      add(dest.city.stock, t.good, t.amount);
      noteHaul(world, t.owner, t.home, t.to, t.good, t.amount, t.air ? 'air' : t.boat ? 'water' : 'rail');
    }
    t.good = null;
    t.amount = 0;
    t.path = t.path.slice().reverse();
    t.pos = t.prevPos = 0;
    t.phase = 'back';
  }
  const slot = world.tick % 15;
  for (const b of world.buildings) if (isHub(b) && b.complete && b.city && b.id % 15 === slot) dispatchTrain(world, b);
}

let railOwners: { world: World; version: number; counts: number[] } | null = null;

/** Rail tiles per owner (for upkeep), recounted when the railways change. */
export function railsByOwner(world: World): number[] {
  const city = world.city!;
  if (railOwners && railOwners.world === world && railOwners.version === city.railVersion) return railOwners.counts;
  const counts = new Array(world.players.length).fill(0);
  railOwners = { world, version: city.railVersion, counts };
  if (!city.railCount) return counts;
  const near = world.map.nearRegion;
  for (let i = 0; i < city.rail.length; i++) {
    if (!city.rail[i]) continue;
    const o = city.regionOwner[near[i]!] ?? -1;
    counts[o >= 0 ? o : 0]++;
  }
  return counts;
}
