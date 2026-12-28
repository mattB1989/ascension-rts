// What a building would reach if it were put here: drawn over the ground overlay
// while placing, by the same rules the sim applies. Services spread along the roads,
// so theirs is a band that follows them; smoke, supply and guns reach in a circle.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { POLLUTION_RADIUS, ROAD } from '../data/city.ts';
import { buildingGroup, type BuildingDef } from '../data/types.ts';
import { maxRange, weaponsOf } from '../data/weapons.ts';
import { ENERGY } from '../sim/city/energy.ts';
import { SUPPLY } from '../sim/city/military.ts';
import { RAIL } from '../sim/city/rail.ts';
import { findAccess, searchRoads } from '../sim/city/roads.ts';
import { PIRATES } from '../sim/city/trade.ts';
import { SHIELD } from '../sim/combat.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { OverlayMark, OverlayResult } from './overlays.ts';

type RGB = readonly [number, number, number];

/** Stands out from grass and from the colours of the services already there. */
const YELLOW: RGB = [255, 236, 60];
const GREEN: RGB = [70, 240, 110];
const AMBER: RGB = [255, 180, 40];
const BLUE: RGB = [90, 175, 255];
const SMOKE: RGB = [255, 110, 40];
const RED: RGB = [255, 60, 50];
const CYAN: RGB = [80, 230, 240];

type Use = 'service' | 'depot' | 'hub' | 'pollution' | 'meltdown' | 'supply' | 'guard' | 'shield' | 'guns';

export interface Reach {
  use: Use;
  /** Measured along the roads, or in a straight line from the middle. */
  along: 'roads' | 'air';
  radius: number;
  color: RGB;
}

/** What is worth showing about how far this building reaches (null: nothing). */
export function reachOf(world: World, type: string, player: number): Reach | null {
  const def = (BUILDINGS as Record<string, BuildingDef | undefined>)[type];
  if (!def) return null;
  const e = def.econ;
  if (e?.service) return { use: 'service', along: 'roads', radius: e.service.radius, color: YELLOW };
  switch (type) {
    case 'maintenance_depot':
      return { use: 'depot', along: 'roads', radius: ROAD.depotRadius, color: BLUE };
    case 'rail_station':
    case 'river_dock':
      return { use: 'hub', along: 'roads', radius: RAIL.reach, color: BLUE };
    case 'nuclear_plant':
      return { use: 'meltdown', along: 'air', radius: ENERGY.meltdown.radius, color: RED };
    case 'supply_depot':
    case 'regional_office':
      return { use: 'supply', along: 'air', radius: SUPPLY.radius, color: BLUE };
    case 'coast_guard':
      return { use: 'guard', along: 'air', radius: PIRATES.guardRadius, color: BLUE };
    case 'shield_generator':
      return { use: 'shield', along: 'air', radius: SHIELD.radius, color: CYAN };
  }
  if (e?.pollution) return { use: 'pollution', along: 'air', radius: POLLUTION_RADIUS, color: SMOKE };
  const range = maxRange(weaponsOf(type)) * (world.players[player]?.mult.range[buildingGroup(def)] ?? 1);
  return range > 0 ? { use: 'guns', along: 'air', radius: range, color: SMOKE } : null;
}

export interface ReachPreview extends OverlayResult {
  /** What it would do from here, for the placement card. */
  note: string;
  /** Colours that need explaining there. */
  keys: Array<{ color: string; text: string }>;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const css = (c: RGB) => `rgb(${c.join(',')})`;

/**
 * Draw the reach of `type` at (tx, ty) over `base` (which is left as it is).
 * `outline`: only the edge of a circle, where the ground colours below matter more.
 */
export function reachPreview(world: World, type: BuildingTypeId, viewer: number, tx: number, ty: number, base: OverlayResult | null, outline = false): ReachPreview | null {
  const reach = reachOf(world, type, viewer);
  if (!reach) return null;
  const map = world.map;
  const W = map.width;
  const H = map.height;
  const def: BuildingDef = BUILDINGS[type];
  const [w, h] = def.size;
  const { radius, color } = reach;
  const tiles = base ? base.tiles.slice() : new Uint8Array(W * H * 4);
  const marks = new Map<string, OverlayMark>((base?.marks ?? []).map((m) => [`${m.x},${m.y}`, m]));
  const keys: ReachPreview['keys'] = [];
  const put = (i: number, a: number) => tiles.set([color[0], color[1], color[2], a], i * 4);
  const mark = (b: Building, c: RGB) => marks.set(`${b.tx},${b.ty}`, { x: b.tx, y: b.ty, w: b.w, h: b.h, color: (c[0] << 16) | (c[1] << 8) | c[2] });
  const done = (note: string): ReachPreview => ({ tiles, marks: [...marks.values()], note, keys });
  const mine = world.buildings.filter((b) => b.owner === viewer && b.city);

  if (reach.along === 'roads') {
    const access = findAccess(world, { tx, ty, w, h });
    if (access < 0) {
      // No road can carry it farther than this.
      for (let y = Math.max(0, ty - radius - 1); y <= Math.min(H - 1, ty + h + radius); y++) {
        for (let x = Math.max(0, tx - radius - 1); x <= Math.min(W - 1, tx + w + radius); x++) {
          const d = Math.max(tx - x, 0, x - (tx + w - 1)) + Math.max(ty - y, 0, y - (ty + h - 1));
          if (d === radius + 1) put(y * W + x, 200);
          else if (d <= radius && tiles[(y * W + x) * 4 + 3]! < 70) put(y * W + x, 70);
        }
      }
      return done('No road along its edge: it reaches nothing yet. The outline is the farthest roads could carry it.');
    }
    // Tiles come nearest first, so each keeps its strongest colour.
    const order: number[] = [];
    const painted = new Set<number>();
    searchRoads(world, access, radius, (tile, d) => {
      order.push(tile);
      const x0 = tile % W;
      const y0 = (tile - x0) / W;
      for (let y = Math.max(0, y0 - 2); y <= Math.min(H - 1, y0 + 2); y++) {
        for (let x = Math.max(0, x0 - 2); x <= Math.min(W - 1, x0 + 2); x++) {
          const i = y * W + x;
          if (painted.has(i)) continue;
          painted.add(i);
          put(i, Math.round(215 - (d / radius) * 135));
        }
      }
      return false;
    });
    if (reach.use === 'depot') {
      const worn = order.filter((i) => world.city!.condition[i]! < 0.7).length;
      return done(`Keeps up ${plural(order.length, 'road tile')} from here${worn ? `, ${worn} of them worn` : ''}.`);
    }
    const at = new Map<number, Building[]>();
    for (const b of mine) {
      if (b.city!.access < 0) continue;
      const list = at.get(b.city!.access);
      if (list) list.push(b);
      else at.set(b.city!.access, [b]);
    }
    const near = order.flatMap((i) => at.get(i) ?? []);
    if (reach.use === 'hub') {
      const n = near.filter((b) => b.type !== 'house' && !b.def.econ?.trains && b.type !== 'trade_port').length;
      return done(`Brings goods to ${plural(n, 'workplace')} within ${radius} road tiles.`);
    }
    // Houses nearest first until it is full, as the sim shares it out.
    const svc = def.econ!.service!;
    const houses = near.filter((b) => b.type === 'house' && b.complete);
    if (!houses.length) return done(`No houses within ${radius} road tiles of here.`);
    let used = 0;
    let gained = 0;
    let left = 0;
    let full = false;
    for (const b of houses) {
      if (b.city!.covered[svc.kind]) continue;
      const people = Math.max(1, b.city!.residents);
      if (used + people > svc.capacity) full = true;
      if (full) {
        left++;
        mark(b, AMBER);
      } else {
        used += people;
        gained++;
        mark(b, GREEN);
      }
    }
    const already = houses.length - gained - left;
    if (gained) keys.push({ color: css(GREEN), text: 'newly served' });
    if (left) keys.push({ color: css(AMBER), text: 'in reach, but it would be full' });
    const parts = [gained ? `Newly serves ${plural(gained, 'house')} (${plural(Math.floor(used), 'resident')} of ${svc.capacity})` : 'Serves no new houses'];
    if (already) parts.push(`${already} in reach already served`);
    if (left) parts.push(`no room for ${left} more`);
    return done(`${parts.join(' · ')}.`);
  }

  const cx = tx + w / 2;
  const cy = ty + h / 2;
  for (let y = Math.max(0, Math.floor(cy - radius - 1)); y <= Math.min(H - 1, Math.ceil(cy + radius + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius - 1)); x <= Math.min(W - 1, Math.ceil(cx + radius + 1)); x++) {
      const d = Math.sqrt((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2);
      if (d > radius) continue;
      const i = y * W + x;
      if (d > radius - 1) put(i, 220);
      else if (!outline) {
        const a = reach.use === 'pollution' ? Math.round(30 + 190 * (1 - d / radius)) : 70;
        if (a > tiles[i * 4 + 3]!) put(i, a);
      }
    }
  }
  const within = mine.filter((b) => (b.x - cx) ** 2 + (b.y - cy) ** 2 <= radius * radius);
  switch (reach.use) {
    case 'pollution':
    case 'meltdown': {
      const houses = within.filter((b) => b.type === 'house');
      for (const b of houses) mark(b, color);
      const people = plural(Math.floor(houses.reduce((s, b) => s + b.city!.residents, 0)), 'resident');
      if (reach.use === 'meltdown') return done(houses.length ? `An accident here would empty ${plural(houses.length, 'house')} (${people}).` : `No houses within ${radius} tiles, should there be an accident.`);
      return done(houses.length ? `Its smoke would bother ${plural(houses.length, 'house')} (${people}): the closer, the worse.` : `No houses within ${radius} tiles: its smoke bothers nobody.`);
    }
    case 'guard': {
      const ports = within.filter((b) => b.type === 'trade_port');
      for (const b of ports) mark(b, GREEN);
      return done(ports.length ? `Guards ${plural(ports.length, 'trade port')} from here.` : `No trade port of yours within ${radius} tiles.`);
    }
    case 'shield':
      for (const b of within) mark(b, color);
      return done(`Shields ${plural(within.length, 'building')} from here.`);
    case 'supply':
      return done(`Supplies your troops within ${radius} tiles.`);
    default:
      return done(`Fires up to ${Math.round(radius * 10) / 10} tiles away.`);
  }
}
