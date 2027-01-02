// The overseas market (DESIGN.md §7): trade ports send your surplus away and
// bring in what you lack, on cargo ships that sail in from the open sea. World
// prices drift a little over time. Rival and neighbour markets arrive in E5.

import { OVERSEAS } from '../../data/city.ts';
import { weaponsOf } from '../../data/weapons.ts';
import { atWar } from './military.ts';
import { GOOD_IDS, GOODS, YEAR_SECONDS, type GoodId } from '../../data/goods.ts';
import { fatan2 } from '../fmath.ts';
import { Terrain, type GameMap } from '../map.ts';
import { NavLayer } from '../nav.ts';
import { DT } from '../time.ts';
import type { Building } from '../types.ts';
import type { World } from '../world.ts';
import { storageSpace, stockTotal } from './logistics.ts';
import { add, get, type Ship, type Stock } from './state.ts';
import { noteHaul } from './traffic.ts';
import { tradeFactors } from './policies.ts';
import { priceShock } from './events.ts';

const isWater = (t: number) => t === Terrain.Deep || t === Terrain.Shallow || t === Terrain.Bridge;

const oceanCache = new WeakMap<GameMap, Uint8Array>();

/** Water tiles connected to the map edge (where ships come from). */
export function oceanReach(map: GameMap): Uint8Array {
  let r = oceanCache.get(map);
  if (r) return r;
  const { width: w, height: h } = map;
  r = new Uint8Array(w * h);
  const queue: number[] = [];
  const seed = (x: number, y: number) => {
    const i = y * w + x;
    if (!r![i] && isWater(map.terrain[i]!) && !map.fresh[i]) {
      r![i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x, 0);
    seed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    seed(0, y);
    seed(w - 1, y);
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      // Rivers count too: ships may sail up a river to a port on its bank.
      if (!r[j] && isWater(map.terrain[j]!)) {
        r[j] = 1;
        queue.push(j);
      }
    }
  }
  oceanCache.set(map, r);
  return r;
}

/** Water tile where ships tie up next to a port footprint, or -1. */
export function dockTile(map: GameMap, tx: number, ty: number, w: number, h: number): number {
  const reach = oceanReach(map);
  const W = map.width;
  let best = -1;
  let bestD = Infinity;
  const cx = tx + w / 2;
  const cy = ty + h / 2;
  for (let y = ty - 1; y <= ty + h; y++) {
    for (let x = tx - 1; x <= tx + w; x++) {
      if (x < 0 || y < 0 || x >= W || y >= map.height) continue;
      if (x >= tx && x < tx + w && y >= ty && y < ty + h) continue;
      const i = y * W + x;
      if (!reach[i]) continue;
      const d = (x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  return best;
}

/** Goods held across all of a player's buildings: storage, and producers' finished goods. */
export function updateStockpiles(world: World): void {
  const city = world.city!;
  for (const pc of city.players) pc.stockpile = {};
  for (const b of world.buildings) {
    const c = b.city;
    if (!c || !b.complete) continue;
    const pile = city.players[b.owner]!.stockpile;
    const e = b.def.econ!;
    if (e.storage) for (const g of GOOD_IDS) add(pile, g, get(c.stock, g));
    else if (e.recipe) for (const g of Object.keys(e.recipe.out) as GoodId[]) add(pile, g, get(c.stock, g));
  }
}

/** How much of `g` a port wants trucked in to export. */
export function exportDemand(world: World, port: Building, g: GoodId): number {
  const pc = world.city!.players[port.owner]!;
  const rule = pc.trade[g];
  if (!rule || rule.export < 0) return 0;
  const c = port.city!;
  const space = (port.def.econ!.storage ?? 0) - stockTotal(c.stock) - stockTotal(c.incoming);
  // The surplus that isn't already at (or heading to) this port.
  const surplus = get(pc.stockpile, g) - rule.export - get(c.stock, g) - get(c.incoming, g);
  return Math.max(0, Math.min(space, surplus, 40));
}

export function sellPrice(world: World, g: GoodId, player = -1): number {
  if (player >= 0) return sellPrice(world, g) * tradeFactors(world, player, g).sell;
  return GOODS[g].price * world.city!.prices[g] * OVERSEAS.sell * priceShock(world, g, true);
}

export function buyPrice(world: World, g: GoodId, player = -1): number {
  if (player >= 0) return buyPrice(world, g) * tradeFactors(world, player, g).buy;
  return GOODS[g].price * world.city!.prices[g] * OVERSEAS.buy * priceShock(world, g, false);
}

/** Once a second: prices drift, ships set out for ports that have business. */
/**
 * Overland trade: a nation without a working sea port still trades, by road through
 * its Town Hall, but dearer and slower than by ship (a cart-load every few seconds).
 */
export const OVERLAND = { buy: 1.4, sell: 0.7, every: 10, load: 20 } as const;

/** Does this player have a staffed trade port that ships can reach? */
export function hasSeaTrade(world: World, player: number): boolean {
  return world.buildings.some((b) => b.owner === player && b.type === 'trade_port' && b.complete && b.city && b.city.workers > 0 && seaRoute(world, b) !== null);
}

function overlandTrade(world: World): void {
  const city = world.city!;
  city.players.forEach((pc, id) => {
    const pl = world.players[id];
    if (!pl || pl.defeated || pl.role === 'cityState' || hasSeaTrade(world, id)) return;
    const hall = world.buildings.find((b) => b.owner === id && b.type === 'town_hall' && b.complete && b.city && b.city.access >= 0);
    if (!hall) return;
    const c = hall.city!;
    for (const g of GOOD_IDS) {
      const rule = pc.trade[g];
      if (!rule) continue;
      if (rule.export >= 0) {
        const n = Math.floor(Math.min(OVERLAND.load, get(pc.stockpile, g) - rule.export, get(c.stock, g)));
        if (n > 0) {
          add(c.stock, g, -n);
          add(pc.stockpile, g, -n);
          const income = n * sellPrice(world, g, id) * OVERLAND.sell;
          pc.credits += income;
          pc.year.trade += income;
        }
      }
      if (rule.import > 0) {
        const price = buyPrice(world, g, id) * OVERLAND.buy;
        // A full Town Hall passes it on to the warehouse with the most room.
        let to = hall;
        if (storageSpace(hall) < OVERLAND.load) {
          for (const b of world.buildings) if (b.owner === id && b.type === 'warehouse' && b.city && b.city.access >= 0 && storageSpace(b) > storageSpace(to)) to = b;
        }
        const n = Math.floor(Math.min(OVERLAND.load, rule.import - get(pc.stockpile, g), storageSpace(to), Math.max(0, pc.credits) / price));
        if (n > 0) {
          add(to.city!.stock, g, n);
          add(pc.stockpile, g, n);
          pc.credits -= n * price;
          pc.year.imports += n * price;
        }
      }
    }
  });
}

export function updateTrade(world: World): void {
  const city = world.city!;
  const sec = Math.floor(world.tick / 15);
  if (sec % OVERLAND.every === 0) overlandTrade(world);
  if (sec % 30 === 0) {
    for (const g of GOOD_IDS) {
      const step = (world.rng.next() * 2 - 1) * OVERSEAS.drift;
      city.prices[g] = Math.max(OVERSEAS.min, Math.min(OVERSEAS.max, city.prices[g] * (1 + step)));
    }
  }
  for (const port of world.buildings) {
    if (port.type !== 'trade_port' || !port.complete || !port.city) continue;
    const c = port.city;
    if (city.ships.some((s) => s.port === port.id)) continue;
    if (c.workers <= 0) {
      c.status = 'No workers';
      continue;
    }
    const pc = city.players[port.owner]!;
    const hasExports = GOOD_IDS.some((g) => (pc.trade[g]?.export ?? -1) >= 0 && get(c.stock, g) >= 1);
    const wantsImports = GOOD_IDS.some((g) => (pc.trade[g]?.import ?? 0) > get(pc.stockpile, g) + 5);
    if (!hasExports && !wantsImports) {
      c.status = 'Idle: set what to import or export in 🚢 Trade';
      continue;
    }
    const route = seaRoute(world, port);
    if (!route) {
      c.status = 'No route to the open sea';
      continue;
    }
    c.status = 'Ship on its way';
    let length = 0;
    for (let i = 2; i < route.length; i += 2) {
      const dx = route[i]! - route[i - 2]!;
      const dy = route[i + 1]! - route[i - 1]!;
      length += Math.sqrt(dx * dx + dy * dy);
    }
    const ship: Ship = { id: city.nextShipId++, owner: port.owner, port: port.id, path: route, pos: 0, prevPos: 0, length, phase: 'in', dock: 0, cargo: {} };
    city.ships.push(ship);
  }
}

const routeCache = new WeakMap<World, Map<number, number[] | null>>();

/** Sea route from the nearest edge of the map to a port's dock (flat x, y list). */
export function seaRoute(world: World, port: Building): number[] | null {
  return seaRouteTo(world, dockTile(world.map, port.tx, port.ty, port.w, port.h));
}

/** Sea route from the open sea to a dock tile (cached per tile; null: ships cannot get there). */
export function seaRouteTo(world: World, dock: number): number[] | null {
  let cache = routeCache.get(world);
  if (!cache) routeCache.set(world, (cache = new Map()));
  if (cache.has(dock)) return cache.get(dock)!;
  const map = world.map;
  let route: number[] | null = null;
  if (dock >= 0) {
    const reach = oceanReach(map);
    const W = map.width;
    const dx = dock % W;
    const dy = (dock - dx) / W;
    // Nearest edge tile of open water.
    let best = -1;
    let bestD = Infinity;
    const consider = (x: number, y: number) => {
      const i = y * W + x;
      if (!reach[i] || map.fresh[i]) return;
      const d = (x - dx) * (x - dx) + (y - dy) * (y - dy);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    };
    for (let x = 0; x < W; x++) {
      consider(x, 0);
      consider(x, map.height - 1);
    }
    for (let y = 0; y < map.height; y++) {
      consider(0, y);
      consider(W - 1, y);
    }
    if (best >= 0) {
      const sx = (best % W) + 0.5;
      const sy = Math.floor(best / W) + 0.5;
      const p = world.pathfinder.findPath(NavLayer.Water, sx, sy, dx + 0.5, dy + 0.5);
      if (p && p.length >= 2) {
        const ex = p[p.length - 2]!;
        const ey = p[p.length - 1]!;
        if (Math.floor(ex) === dx && Math.floor(ey) === dy) route = [sx, sy, ...p];
      }
    }
  }
  cache.set(dock, route);
  return route;
}

/** Point at distance `d` along a route. */
export function routePoint(path: number[], d: number): { x: number; y: number; angle: number } {
  let left = d;
  for (let i = 2; i < path.length; i += 2) {
    const ax = path[i - 2]!;
    const ay = path[i - 1]!;
    const bx = path[i]!;
    const by = path[i + 1]!;
    const seg = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    if (left <= seg || i === path.length - 2) {
      const k = seg > 0 ? Math.min(1, left / seg) : 1;
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, angle: fatan2(by - ay, bx - ax) };
    }
    left -= seg;
  }
  return { x: path[0]!, y: path[1]!, angle: 0 };
}

/** Every tick: ships sail, dock (trade happens), and sail away. */
export function moveShips(world: World): void {
  const city = world.city!;
  const step = OVERSEAS.speed * DT;
  for (const s of [...city.ships]) {
    s.prevPos = s.pos;
    const port = world.getBuilding(s.port);
    if (s.phase === 'in') {
      if (!port) {
        s.phase = 'out';
        continue;
      }
      s.pos = Math.min(s.length, s.pos + step);
      if (s.pos >= s.length) {
        s.phase = 'docked';
        s.dock = OVERSEAS.dock;
        const blockader = blockadedBy(world, port);
        if (blockader >= 0) {
          // Enemy warships off the port: the ship turns back without trading.
          s.cargo = {};
          s.dock = 0;
          if (port.city) port.city.status = `Blockaded by ${world.players[blockader]?.name ?? 'the enemy'}`;
          world.emit({ kind: 'notify', player: port.owner, text: `⚓ Your trade port is blockaded by ${world.players[blockader]?.name ?? 'enemy'} warships`, x: port.x, y: port.y });
        } else if (raided(world, port)) {
          // Pirates: no trade this voyage, and repairs to pay.
          const pc = city.players[port.owner]!;
          pc.credits -= PIRATES.repairs;
          pc.year.upkeep += PIRATES.repairs;
          s.cargo = {};
          world.emit({ kind: 'notify', player: port.owner, text: '🏴‍☠️ Pirates raided a cargo ship: no trade this voyage. A Coast Guard station keeps them away.', x: port.x, y: port.y });
        } else trade(world, s, port);
      }
    } else if (s.phase === 'docked') {
      s.dock -= DT;
      if (s.dock <= 0) s.phase = 'out';
    } else {
      s.pos = Math.max(0, s.pos - step);
      if (s.pos <= 0) {
        city.ships.splice(city.ships.indexOf(s), 1);
        if (port?.city) port.city.status = '';
      }
    }
  }
}

/** Pirates prey on cargo ships from 1955, unless a Coast Guard station watches the port. */
export const PIRATES = { fromYear: 5, chance: 0.1, guarded: 0.01, guardRadius: 40, repairs: 300 } as const;

/** Is the port guarded by a working Coast Guard station of its owner? */
export function portGuarded(world: World, port: Building): boolean {
  const r2 = PIRATES.guardRadius * PIRATES.guardRadius;
  return world.buildings.some((b) => b.type === 'coast_guard' && b.owner === port.owner && b.complete && (b.city?.workers ?? 0) > 0 && (b.x - port.x) * (b.x - port.x) + (b.y - port.y) * (b.y - port.y) <= r2);
}

/** Enemy warships within this many tiles of a port stop its trade. */
export const BLOCKADE_RANGE = 14;

/** The player whose armed warships blockade this port (-1: none). */
export function blockadedBy(world: World, port: Building): number {
  const r2 = BLOCKADE_RANGE * BLOCKADE_RANGE;
  for (const u of world.units) {
    if (u.def.domain !== 'sea' || u.carrier || !weaponsOf(u.type).length) continue;
    if (!atWar(world, u.owner, port.owner)) continue;
    if ((u.x - port.x) * (u.x - port.x) + (u.y - port.y) * (u.y - port.y) <= r2) return u.owner;
  }
  return -1;
}

function raided(world: World, port: Building): boolean {
  if (world.time < PIRATES.fromYear * YEAR_SECONDS) return false;
  return world.rng.next() < (portGuarded(world, port) ? PIRATES.guarded : PIRATES.chance);
}

/** At the dock: sell what is waiting for export, buy what is wanted. */
function trade(world: World, ship: Ship, port: Building): void {
  const pc = world.city!.players[port.owner]!;
  const c = port.city!;
  let room = OVERSEAS.capacity;
  const sold: Stock = {};
  for (const g of GOOD_IDS) {
    const rule = pc.trade[g];
    if (!rule || rule.export < 0) continue;
    const n = Math.min(room, Math.floor(get(c.stock, g)));
    if (n <= 0) continue;
    add(c.stock, g, -n);
    noteHaul(world, port.owner, port.id, 0, g, n, 'ship');
    room -= n;
    const income = n * sellPrice(world, g, port.owner);
    pc.credits += income;
    pc.year.trade += income;
    sold[g] = n;
  }
  room = OVERSEAS.capacity;
  const space = () => (port.def.econ!.storage ?? 0) - stockTotal(c.stock) - stockTotal(c.incoming);
  for (const g of GOOD_IDS) {
    const rule = pc.trade[g];
    if (!rule || rule.import <= 0) continue;
    const want = Math.floor(rule.import - get(pc.stockpile, g));
    const price = buyPrice(world, g, port.owner);
    const n = Math.min(want, room, Math.floor(space()), Math.floor(Math.max(0, pc.credits) / price));
    if (n <= 0) continue;
    add(c.stock, g, n);
    noteHaul(world, port.owner, 0, port.id, g, n, 'ship');
    add(pc.stockpile, g, n);
    room -= n;
    pc.credits -= n * price;
    pc.year.imports += n * price;
  }
  ship.cargo = sold;
}
