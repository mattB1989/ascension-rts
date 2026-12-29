// Explore: a unit keeps heading for the nearest unexplored ground it can reach,
// until there is nothing left to discover. In the economy game it also looks after itself:
// troops go home to mend before they run out of supplies, aircraft refuel and fly out again.

import { nearestSupply, SUPPLY } from './city/military.ts';
import { setDestination, stopUnit } from './movement.ts';
import { NavLayer } from './nav.ts';
import { FUEL_MARGIN, homeFor, orderReturn, takeOff } from './transport.ts';
import type { Unit } from './types.ts';
import type { World } from './world.ts';

type ExploreTask = Extract<NonNullable<Unit['task']>, { kind: 'explore' }>;

const STEP = 3; // sample every 3rd tile
const ATTEMPTS = 6; // unreachable candidates tried per pick
const MAX_TRIED = 400;
/** Roads and paths are longer than the straight line: allowance for the way home, and health kept in hand. */
const DETOUR = 1.6;
const RESERVE = 0.12;

export function orderExplore(world: World, units: Unit[]): void {
  for (const u of units) {
    u.task = { kind: 'explore', tried: [] };
    u.working = false;
    if (world.city) u.scouting = true;
    takeOff(u);
    pickTarget(world, u, u.task);
  }
}

export function updateExplore(world: World, u: Unit): void {
  // Back at the airfield, with full tanks: out again.
  if (u.scouting && u.parked && !u.task && u.fuel >= (u.def.fuel ?? 0)) {
    u.task = { kind: 'explore', tried: [] };
    takeOff(u);
    pickTarget(world, u, u.task);
    return;
  }
  const task = u.task;
  if (task?.kind !== 'explore') return;
  if (world.city && mending(world, u, task)) return;
  // Jets never stop: "arrived" means circling the goal.
  const arrived = u.def.move === 'jet' ? (u.x - u.goalX) ** 2 + (u.y - u.goalY) ** 2 < 25 : u.state === 'idle';
  if (arrived) pickTarget(world, u, task);
}

/** Share of its health a unit loses walking this far beyond its supply. */
const toll = (u: Unit, far: number) => (Math.max(0, far) * DETOUR * SUPPLY.attrition) / u.def.speed;

/** Troops: turn back while there is health for the way home, and stay there until mended. True while doing so. */
function mending(world: World, u: Unit, task: ExploreTask): boolean {
  if (!task.home && world.tick % 15 !== u.id % 15) return false;
  const post = nearestSupply(world, u);
  if (!post) return false;
  const health = u.hp / u.maxHp;
  if (task.home) {
    if (health < 0.98) {
      if (u.state === 'idle' && post.d > SUPPLY.radius * 0.8) setDestination(world, u, post.x, post.y);
      return true;
    }
    task.home = false;
    pickTarget(world, u, task);
    return true;
  }
  if (post.d <= SUPPLY.radius) return false;
  // The straight line first, which is cheap; when that gets near, or now and then, the real way back.
  if (health > toll(u, post.d - SUPPLY.radius) + RESERVE) {
    if (health > 0.75 || world.tick % 75 >= 15) return false;
    const path = world.pathfinder.findPath(u.layer, u.x, u.y, post.x, post.y, u.owner) ?? [];
    let far = 0;
    for (let i = 0, x = u.x, y = u.y; i + 1 < path.length; x = path[i]!, y = path[i + 1]!, i += 2) far += Math.sqrt((path[i]! - x) * (path[i]! - x) + (path[i + 1]! - y) * (path[i + 1]! - y));
    if (health > toll(u, far - SUPPLY.radius) + RESERVE) return false;
  }
  goHome(world, u, task, post);
  return true;
}

function goHome(world: World, u: Unit, task: ExploreTask, post: { x: number; y: number }): void {
  // What it was heading for is further than it looked.
  if (task.goal !== undefined) task.tried.push(task.goal);
  task.home = true;
  setDestination(world, u, post.x, post.y);
}

/** Whether a unit can get to a place and home again on the health or fuel it has. */
function range(world: World, u: Unit): (x: number, y: number, d: number) => boolean {
  if (!world.city) return () => true;
  if (u.def.fuel) {
    const home = homeFor(world, u);
    const reach = (u.fuel - FUEL_MARGIN - 1) * u.def.speed;
    return home ? (x, y, d) => d + Math.sqrt((x - home.x) * (x - home.x) + (y - home.y) * (y - home.y)) <= reach : () => true;
  }
  const post = nearestSupply(world, u);
  if (!post) return () => true;
  const spare = u.hp / u.maxHp - RESERVE;
  return (x, y, d) => toll(u, d - Math.max(0, SUPPLY.radius - post.d)) + toll(u, Math.sqrt((x - post.x) * (x - post.x) + (y - post.y) * (y - post.y)) - SUPPLY.radius) < spare;
}

function pickTarget(world: World, u: Unit, task: ExploreTask): void {
  const p = world.players[u.owner]!;
  const { width: w, height: h } = world.map;
  const air = u.layer === NavLayer.Air;
  const tried = new Set(task.tried);
  const near = range(world, u);
  let beyond = false;
  const cands: Array<{ key: number; x: number; y: number; d: number }> = [];
  for (let ty = 1; ty < h; ty += STEP) {
    for (let tx = 1; tx < w; tx += STEP) {
      const key = ty * w + tx;
      if (p.explored[key] || tried.has(key)) continue;
      if (!air && !world.nav.passable(u.layer, tx, ty)) continue;
      const x = tx + 0.5;
      const y = ty + 0.5;
      const d = (x - u.x) * (x - u.x) + (y - u.y) * (y - u.y);
      if (!near(x, y, Math.sqrt(d))) {
        beyond = true;
        continue;
      }
      cands.push({ key, x, y, d });
    }
  }
  cands.sort((a, b) => a.d - b.d || a.key - b.key);
  for (let i = 0; i < Math.min(ATTEMPTS, cands.length); i++) {
    const c = cands[i]!;
    task.goal = c.key;
    if (air) {
      u.goalX = c.x;
      u.goalY = c.y;
      u.path = [c.x, c.y];
      u.pathIdx = 0;
      u.state = 'moving';
      return;
    }
    setDestination(world, u, c.x, c.y);
    const ex = u.path.length >= 2 ? u.path[u.path.length - 2]! : u.x;
    const ey = u.path.length >= 2 ? u.path[u.path.length - 1]! : u.y;
    if ((ex - c.x) * (ex - c.x) + (ey - c.y) * (ey - c.y) <= 16 && u.state === 'moving') return;
    // Out of reach (an island, the far shore for a ship): skip it from now on.
    task.tried.push(c.key);
    if (task.tried.length > MAX_TRIED) task.tried.shift();
  }
  if (cands.length === 0) {
    // Too far for what it has left: mend or refuel first, then look again.
    if (beyond && u.def.fuel && u.fuel < u.def.fuel - 3) {
      orderReturn(world, [u]);
      return;
    }
    const post = beyond ? nearestSupply(world, u) : null;
    if (post && u.hp < u.maxHp * 0.98) {
      task.goal = undefined;
      goHome(world, u, task, post);
      return;
    }
    u.task = null;
    u.scouting = false;
    if (world.city && u.def.fuel) orderReturn(world, [u]);
    else if (world.city) stopUnit(u);
    const why = !beyond ? 'nothing left to explore' : u.def.fuel ? 'has seen all it can reach on one tank' : 'has seen all it can reach before its supplies run out: claim land further out, or send aircraft';
    world.emit({ kind: 'notify', player: u.owner, text: `${u.def.name}: ${why}`, x: u.x, y: u.y });
  }
}
