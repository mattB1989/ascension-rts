// Ground overlays for the economy game: what reaches where. Each returns one
// RGBA texel per tile (alpha 0 = leave the ground alone).

import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { POLLUTION_RADIUS } from '../data/city.ts';
import type { BuildingDef, ServiceKind } from '../data/types.ts';
import { cityPlacementProblem, landYield } from '../sim/city/place.ts';
import { buildsAbroad, mayMine } from '../sim/city/rights.ts';
import { houseTier } from '../sim/city/economy.ts';
import { shortOf, towns, type Cause } from './towns.ts';
import { searchRoads } from '../sim/city/roads.ts';
import type { GoodId } from '../data/goods.ts';
import { Deposit, Terrain } from '../sim/map.ts';
import type { World } from '../sim/world.ts';

export type OverlayKind = 'land' | 'roads' | 'water' | 'power' | 'market' | 'police' | 'health' | 'school' | 'data' | 'university' | 'happiness' | 'pollution' | 'work' | 'goods' | 'flow' | 'chain' | 'site';

export const OVERLAYS: Array<{ id: OverlayKind; icon: string; name: string; legend: string }> = [
  { id: 'land', icon: '🌾', name: 'Land', legend: 'Green: fertile farmland. Brown: ore, grey: stone, black: oil, teal: rare earths, yellow-green: uranium deposits.' },
  { id: 'flow', icon: '🚚', name: 'Flows', legend: 'Arrows: goods on the move, in the colour of the good, thicker for more. Little charts: what lies at each building; a red frame means it is full. Roads, track and water from grey (quiet) over green to amber (busy); red carries more than it can, so everything on it slows.' },
  { id: 'chain', icon: '🔗', name: 'Chain', legend: 'Everything behind one building. Green works, amber is slowed, red stands still; framed in white: where the trouble starts. Arrows: what goes where.' },
  { id: 'roads', icon: '🛣', name: 'Road wear', legend: 'Condition, not traffic (that is 🚚 Flows). Red: ruined, amber: half worn, green: good. All your Maintenance Depots (blue) together keep up all your roads; busy roads wear most.' },
  { id: 'water', icon: '💧', name: 'Water', legend: 'Blue: reached by a water tower. Houses: blue with water, red without.' },
  { id: 'power', icon: '⚡', name: 'Power', legend: 'Yellow: powered. Red: needs power and has none.' },
  { id: 'market', icon: '🛒', name: 'Market', legend: 'Orange: within a market\'s reach. Houses: green fed, red not.' },
  { id: 'police', icon: '🚓', name: 'Police', legend: 'Blue: patrolled by a police station.' },
  { id: 'health', icon: '🏥', name: 'Health', legend: 'Pink: within a clinic\'s reach.' },
  { id: 'school', icon: '🎓', name: 'School', legend: 'Purple: within a school\'s reach.' },
  { id: 'university', icon: '🏛', name: 'University', legend: 'Gold: within a university\'s reach. Nano-age spires need it.' },
  { id: 'data', icon: '📡', name: 'Data', legend: 'Cyan: on the data network (Digital age: data exchanges). Towers need it.' },
  { id: 'happiness', icon: '😊', name: 'Happiness', legend: 'Houses from red (unhappy) to green (happy).' },
  { id: 'pollution', icon: '🏭', name: 'Pollution', legend: 'Red haze around heavy industry: houses nearby are less happy.' },
  { id: 'work', icon: '👷', name: 'Jobs', legend: 'Workplaces: green has its staff; red is short while people who could work there live on other roads; purple asks for more skill than the jobless have; amber: too few people. Blue houses: people out of work. Roads of one colour are one town: distance does not matter, but nobody crosses to another colour.' },
  { id: 'goods', icon: '📦', name: 'Goods', legend: 'Orange: makes it. Purple: uses or sells it. Red: one of these at a standstill. White: stores.' },
];

/** Ruined red, over amber at half, to green as new: each step on the way shows. */
export function conditionColor(c: number): [number, number, number] {
  const [from, to, t] = c < 0.5 ? [[225, 45, 40], [250, 190, 40], c * 2] as const : [[250, 190, 40], [50, 215, 90], c * 2 - 1] as const;
  return [0, 1, 2].map((i) => Math.round(from[i]! + (to[i]! - from[i]!) * t)) as [number, number, number];
}

/** The deposit each kind of mine, quarry or well has to stand on. */
const DEPOSIT_FOR: Record<string, number> = { stone: Deposit.Stone, ore: Deposit.Ore, oil: Deposit.Oil, rare: Deposit.Rare, uranium: Deposit.Uranium };
const SITE_PLACEMENTS = new Set(['fertile', 'forest', 'coast', 'freshWater', ...Object.keys(DEPOSIT_FOR)]);

const placementOf = (type: string) => (BUILDINGS as Record<string, BuildingDef | undefined>)[type]?.placement ?? '';

/**
 * Whether the land decides where this building can go (a deposit, a shore, farmland, forest).
 * Not trade ports: finding a sea lane for every stretch of coast takes seconds, and would
 * fill the sim's route cache from the UI.
 */
export function needsSite(type: string): boolean {
  return type !== 'trade_port' && SITE_PLACEMENTS.has(placementOf(type));
}

/** The deposit a building stands on (0: none). */
export function depositFor(type: string): number {
  return DEPOSIT_FOR[placementOf(type)] ?? 0;
}

/**
 * Where `type` can be built, by the same rules the sim applies: every tile a valid
 * footprint would cover, amber (poor yield) to green (best). The rest of the player's
 * land is dimmed; deposits of the right kind elsewhere are blue. `spots` counts valid positions.
 */
export function siteOverlay(world: World, type: BuildingTypeId, viewer: number): OverlayResult & { spots: number } {
  const map = world.map;
  const W = map.width;
  const def: BuildingDef = BUILDINGS[type];
  const [w, h] = def.size;
  const owner = world.city!.regionOwner;
  const deposit = depositFor(type);
  const best = new Float32Array(W * map.height);
  // Mines may go on a partner's land too.
  const open = (r: number) => owner[r] === viewer || (buildsAbroad(def) && mayMine(world, viewer, owner[r]!));
  let spots = 0;
  for (let ty = 0; ty + h <= map.height; ty++) {
    for (let tx = 0; tx + w <= W; tx++) {
      if (!open(map.region[ty * W + tx]!)) continue;
      if (cityPlacementProblem(world, viewer, type, tx, ty)) continue;
      spots++;
      const y = Math.max(0.01, landYield(map, def, tx, ty).yield);
      for (let j = ty; j < ty + h; j++) for (let i = j * W + tx; i < j * W + tx + w; i++) if (y > best[i]!) best[i] = y;
    }
  }
  const tiles = new Uint8Array(best.length * 4);
  for (let i = 0; i < best.length; i++) {
    const mine = owner[map.region[i]!] === viewer;
    const y = best[i]!;
    if (y > 0) {
      const t = Math.max(0, Math.min(1, (y - 0.3) / 0.7));
      tiles.set([Math.round(255 - 225 * t), Math.round(170 + 60 * t), Math.round(30 + 50 * t), 200], i * 4);
    } else if (deposit && map.deposit[i] === deposit && !mine && map.terrain[i] !== Terrain.Shallow && map.terrain[i] !== Terrain.Deep) tiles.set([70, 140, 255, 200], i * 4);
    else if (mine) tiles.set([8, 12, 20, 120], i * 4);
  }
  return { tiles, marks: [], spots };
}

/** Changes whenever the site overlay could: something was built, removed, laid or claimed. */
export function siteKey(world: World): string {
  const c = world.city!;
  return [world.buildings.length, world.buildings[world.buildings.length - 1]?.id, c.roadVersion, c.railVersion, c.pipeVersion, c.regionOwner.join(), c.treaties.filter((t) => t.kind === 'mining').length].join('|');
}

/** Overlay to show automatically while placing a building. */
export function overlayFor(type: BuildingTypeId | string): OverlayKind | null {
  if (needsSite(type)) return 'site';
  switch (type) {
    case 'data_exchange':
      return 'data';
    case 'university':
      return 'university';
    case 'fusion_plant':
      return 'power';
    case 'hospital':
      return 'health';
    case 'water_tower':
    case 'water_well':
      return 'water';
    case 'power_plant':
    case 'nuclear_plant':
      return 'power';
    case 'market':
      return 'market';
    case 'police_station':
      return 'police';
    case 'clinic':
      return 'health';
    case 'school':
      return 'school';
    case 'house':
      return 'happiness';
    case 'steel_mill':
    case 'oil_refinery':
    case 'cement_works':
      return 'pollution';
    case 'maintenance_depot':
      return 'roads';
    default:
      return null;
  }
}

const SERVICE_COLOR: Record<ServiceKind, [number, number, number]> = {
  water: [60, 150, 255],
  market: [255, 160, 50],
  police: [70, 110, 255],
  health: [255, 110, 180],
  school: [170, 110, 255],
  data: [60, 220, 230],
  university: [240, 200, 60],
};

/** A building to tint in the overlay. */
export interface OverlayMark {
  x: number;
  y: number;
  w: number;
  h: number;
  color: number;
}

export interface OverlayResult {
  tiles: Uint8Array;
  marks: OverlayMark[];
}

const hex = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;

/** `good`: the one the goods overlay follows. */
const JOB_COLORS: Record<'none' | Cause, readonly [number, number, number]> = { none: [60, 200, 90], roads: [235, 50, 40], skill: [180, 80, 230], people: [250, 180, 40] };
/** Last: when there is only one. */
const TOWN_COLORS: ReadonlyArray<readonly [number, number, number]> = [[90, 220, 230], [250, 220, 90], [245, 130, 200], [150, 240, 120], [250, 160, 90], [225, 230, 235]];

export function computeOverlay(world: World, kind: OverlayKind, viewer: number, good: GoodId = 'food'): OverlayResult {
  const map = world.map;
  const n = map.width * map.height;
  const out = new Uint8Array(n * 4);
  const marks: OverlayMark[] = [];
  const put = (i: number, r: number, g: number, b: number, a: number) => {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  };
  const paintBuilding = (bx: number, by: number, w: number, h: number, r: number, g: number, b: number, a = 220) => {
    for (let y = by; y < by + h; y++) for (let x = bx; x < bx + w; x++) put(y * map.width + x, r, g, b, a);
    marks.push({ x: bx, y: by, w, h, color: hex(r, g, b) });
  };
  /** Colour the ground beside a road tile too, so reach shows as a band. */
  const band = (tile: number, r: number, g: number, b: number, a: number) => {
    const tx = tile % map.width;
    const ty = (tile - tx) / map.width;
    for (let y = ty - 2; y <= ty + 2; y++) {
      for (let x = tx - 2; x <= tx + 2; x++) {
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const i = y * map.width + x;
        if (out[i * 4 + 3]! < a) put(i, r, g, b, a);
      }
    }
  };
  const mine = world.buildings.filter((b) => b.owner === viewer && b.city);

  if (kind === 'land') {
    for (let i = 0; i < n; i++) {
      const t = map.terrain[i];
      const d = map.deposit[i];
      if (d === 1) put(i, 190, 80, 40, 230);
      else if (d === 2) put(i, 20, 20, 20, 230);
      else if (d === 3) put(i, 225, 225, 220, 230);
      else if (d === 4) put(i, 60, 200, 150, 230);
      else if (d === 5) put(i, 180, 220, 50, 230);
      else if (t === Terrain.Fertile) put(i, 90, 220, 60, 200);
      else if (t === Terrain.Grass) put(i, 160, 200, 80, 90);
      else if (t === Terrain.Forest) put(i, 30, 110, 40, 160);
    }
    return { tiles: out, marks };
  }

  if (kind === 'roads') {
    const city = world.city!;
    for (let i = 0; i < n; i++) {
      if (!city.road[i]) continue;
      const [r, g, b] = conditionColor(city.condition[i]!);
      const tx = i % map.width;
      const ty = (i - tx) / map.width;
      for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) {
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const j = y * map.width + x;
        if (j === i) put(j, r, g, b, 235);
        else if (out[j * 4 + 3]! === 0) put(j, r, g, b, 90);
      }
    }
    for (const d of mine) if (d.type === 'maintenance_depot') paintBuilding(d.tx, d.ty, d.w, d.h, 80, 160, 255);
    return { tiles: out, marks };
  }

  if (kind === 'happiness') {
    for (const b of mine) {
      if (b.type !== 'house' || !b.complete) continue;
      const h = b.city!.happiness;
      paintBuilding(b.tx, b.ty, b.w, b.h, Math.round(255 * (1 - h)), Math.round(220 * h), 60);
    }
    return { tiles: out, marks };
  }

  if (kind === 'work') {
    const list = towns(world, viewer);
    // Each town's roads in a colour of their own: whoever lives on one can work anywhere on it.
    const city = world.city!;
    const nets = new Map<number, number>();
    for (const b of mine) if (b.city!.access >= 0 && b.city!.comp) nets.set(city.comp[b.city!.access]!, b.city!.comp);
    const real = list.filter((t) => t.comp);
    for (let i = 0; i < n; i++) {
      const at = city.road[i] ? real.findIndex((t) => t.comp === nets.get(city.comp[i]!)) : -1;
      if (at >= 0) put(i, ...TOWN_COLORS[real.length > 1 ? at % TOWN_COLORS.length : TOWN_COLORS.length - 1]!, 225);
    }
    for (const b of mine) {
      if (!b.complete) continue;
      const town = list.find((t) => t.comp === b.city!.comp);
      if (b.type === 'house') {
        // Blue: people there are out of work.
        if (town?.idle.some((k) => k > 0) && (!town.comp || town.idle[houseTier(b)]! > 0)) paintBuilding(b.tx, b.ty, b.w, b.h, 60, 130, 255);
        else paintBuilding(b.tx, b.ty, b.w, b.h, 150, 160, 170, 120);
      } else if (b.def.econ?.jobs) paintBuilding(b.tx, b.ty, b.w, b.h, ...JOB_COLORS[shortOf(list, b)?.cause ?? 'none']);
    }
    return { tiles: out, marks };
  }

  if (kind === 'goods') {
    for (const b of mine) {
      const e = b.def.econ;
      if (!b.complete || !e) continue;
      const makes = !!e.recipe?.out[good];
      const shop = e.service?.kind === 'market' && (good === 'food' || good === 'goods' || good === 'electronics' || good === 'pharma');
      if (makes || shop || e.recipe?.in[good] || e.supplies?.[good]) {
        if (/^(No |Needs|Storage full|Empty)/.test(b.city!.status)) paintBuilding(b.tx, b.ty, b.w, b.h, 235, 60, 50);
        else if (makes) paintBuilding(b.tx, b.ty, b.w, b.h, 240, 160, 20);
        else paintBuilding(b.tx, b.ty, b.w, b.h, 144, 133, 233);
      } else if (e.storage) paintBuilding(b.tx, b.ty, b.w, b.h, 235, 238, 242);
    }
    return { tiles: out, marks };
  }

  if (kind === 'pollution') {
    for (const s of world.buildings) {
      const p = s.def.econ?.pollution ?? 0;
      if (!p || !s.complete) continue;
      const R = POLLUTION_RADIUS;
      for (let y = Math.floor(s.y - R); y <= s.y + R; y++) {
        for (let x = Math.floor(s.x - R); x <= s.x + R; x++) {
          if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
          const d = Math.sqrt((x + 0.5 - s.x) ** 2 + (y + 0.5 - s.y) ** 2);
          if (d >= R) continue;
          const i = y * map.width + x;
          const a = Math.min(220, out[i * 4 + 3]! + Math.round(p * (1 - d / R) * 260));
          put(i, 220, 60, 40, a);
        }
      }
    }
    return { tiles: out, marks };
  }

  if (kind === 'power') {
    for (const b of mine) {
      if (!b.complete) continue;
      const needs = (b.def.econ?.power ?? 0) > 0 || (b.type === 'house' && b.city!.level >= 1);
      const makes = (b.def.econ?.power ?? 0) < 0;
      if (makes) paintBuilding(b.tx, b.ty, b.w, b.h, 255, 230, 60);
      else if (needs) b.city!.powered ? paintBuilding(b.tx, b.ty, b.w, b.h, 255, 220, 80, 170) : paintBuilding(b.tx, b.ty, b.w, b.h, 240, 60, 50);
    }
    // Road networks that carry power.
    const lit = new Set<number>();
    for (const b of mine) if ((b.def.econ?.power ?? 0) < 0 && b.city!.powerOut > 0 && b.city!.comp) lit.add(b.city!.comp);
    const city = world.city!;
    // Rail links join road networks: every one whose buildings share the power.
    const powered = new Set<number>();
    for (const b of mine) if (b.city!.access >= 0 && lit.has(b.city!.comp)) powered.add(city.comp[b.city!.access]!);
    for (let i = 0; i < n; i++) if (city.road[i] && powered.has(city.comp[i]!)) band(i, 255, 220, 60, 110);
    return { tiles: out, marks };
  }

  // Service coverage: road tiles within reach, houses served or not.
  const svc = kind as ServiceKind;
  const [r, g, b] = SERVICE_COLOR[svc];
  for (const s of mine) {
    const sv = s.def.econ?.service;
    if (!sv || sv.kind !== svc || !s.complete || s.city!.access < 0) continue;
    searchRoads(world, s.city!.access, sv.radius, (tile, d) => {
      band(tile, r, g, b, Math.round(170 - (d / sv.radius) * 100));
      return false;
    });
    paintBuilding(s.tx, s.ty, s.w, s.h, r, g, b, 240);
  }
  for (const h of mine) {
    if (h.type !== 'house' || !h.complete) continue;
    const c = h.city!;
    const ok = svc === 'market' ? c.needs.food : c.covered[svc];
    if (ok) paintBuilding(h.tx, h.ty, h.w, h.h, r, g, b, 200);
    else paintBuilding(h.tx, h.ty, h.w, h.h, 230, 60, 50, 200);
  }
  return { tiles: out, marks };
}
