// Where are they? Which buildings belong to a good, a map, a piece of land or another building, and
// which of them the player has. The interface marks them on the map. Reads the world, never changes it.

import { BUILDINGS } from '../data/buildings.ts';
import type { GoodId } from '../data/goods.ts';
import type { BuildingDef, ServiceKind } from '../data/types.ts';
import { jobsOf } from '../sim/city/state.ts';
import { Deposit, Terrain } from '../sim/map.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { OverlayKind } from './overlays.ts';

const defs = Object.values(BUILDINGS) as BuildingDef[];
const typesWhere = (fits: (d: BuildingDef) => unknown): string[] => defs.filter((d) => d.econ && fits(d)).map((d) => d.id);
const goodsOf = (s: Partial<Record<GoodId, number>> | undefined) => Object.keys(s ?? {}) as GoodId[];

const SOLD: readonly GoodId[] = ['food', 'goods', 'electronics', 'pharma'];
export const makersOf = (g: GoodId): string[] => typesWhere((d) => d.econ!.recipe?.out[g]);
export const usersOf = (g: GoodId): string[] =>
  typesWhere((d) => d.econ!.recipe?.in[g] || d.econ!.supplies?.[g] || (d.econ!.service?.kind === 'market' && SOLD.includes(g)));

/** "Steel Mills", "Oil Refineries", "Cement Works". */
export const manyOf = (name: string): string => (name.endsWith('s') ? name : /[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`);

/** "3 Steel Mills", "2 Oil Refineries", "2 Cement Works". */
export const countOf = (n: number, name: string): string => `${n} ${n === 1 ? name : manyOf(name)}`;

/** The player's buildings of these types, oldest first, so that each keeps its number. */
export function owned(world: World, player: number, types: readonly string[]): Building[] {
  return world.buildings.filter((b) => b.owner === player && b.city && types.includes(b.type)).sort((a, b) => a.id - b.id);
}

/** Who feeds a building and who takes what it makes. */
export function relatedTypes(type: string): string[] {
  const e = (BUILDINGS as Record<string, BuildingDef | undefined>)[type]?.econ;
  if (!e) return [];
  const takes = new Set([...goodsOf(e.recipe?.in), ...goodsOf(e.supplies), ...(e.service?.kind === 'market' ? SOLD : [])]);
  const pumps = e.service?.kind === 'water' ? typesWhere((d) => d.econ!.waterSupply) : [];
  const towers = e.waterSupply ? typesWhere((d) => d.econ!.service?.kind === 'water') : [];
  const all = [...[...takes].flatMap(makersOf), ...pumps, ...goodsOf(e.recipe?.out).flatMap(usersOf), ...towers];
  return [...new Set(all)].filter((t) => t !== type);
}

const ON_DEPOSIT: Record<number, string> = {
  [Deposit.Stone]: 'stone', [Deposit.Ore]: 'ore', [Deposit.Oil]: 'oil', [Deposit.Rare]: 'rare', [Deposit.Uranium]: 'uranium',
};

/** What lives off the ground at a tile: who works it, and who uses what they get from it. */
export function landTypes(world: World, tile: number): string[] {
  const map = world.map;
  const t = map.terrain[tile];
  const water = t === Terrain.Shallow || t === Terrain.Deep;
  const place = (!water && ON_DEPOSIT[map.deposit[tile]!]) || (t === Terrain.Forest ? 'forest' : t === Terrain.Fertile ? 'fertile' : '');
  if (!place) return [];
  const workers = defs.filter((d) => d.econ?.extract && d.placement === place);
  return [...new Set([...workers.map((d) => d.id as string), ...workers.flatMap((d) => goodsOf(d.econ!.recipe?.out).flatMap(usersOf))])];
}

/** The buildings a map is about. */
export function overlayTypes(world: World, player: number, kind: OverlayKind, good: GoodId): string[] {
  switch (kind) {
    case 'site': return [];
    case 'land': return typesWhere((d) => d.econ!.extract);
    case 'roads': return ['maintenance_depot'];
    case 'water': return typesWhere((d) => d.econ!.waterSupply || d.econ!.service?.kind === 'water');
    case 'power': return typesWhere((d) => (d.econ!.power ?? 0) < 0);
    case 'happiness': return ['house'];
    case 'pollution': return typesWhere((d) => d.econ!.pollution);
    case 'flow': return ['warehouse', 'rail_station', 'river_dock', 'airport', 'trade_port'];
    case 'chain': return [];
    case 'goods': return [...new Set([...makersOf(good), ...usersOf(good)])];
    case 'work': return [...new Set(world.buildings.filter((b) => b.owner === player && b.complete && b.city && b.def.econ?.jobs && b.city.workers < jobsOf(b)).map((b) => b.type as string))];
    default: return typesWhere((d) => d.econ!.service?.kind === (kind as ServiceKind));
  }
}

export interface DepositPatch {
  kind: number;
  x: number;
  y: number;
  /** Region it lies in, and whose that is (-1: nobody's). */
  region: string;
  owner: number;
}

/** Deposits you have explored and nobody has built on, nearest to your Town Hall first. */
export function depositsSeen(world: World, player: number, kind: number): DepositPatch[] {
  const map = world.map;
  const W = map.width;
  const explored = world.players[player]!.explored;
  const hall = world.buildings.find((b) => b.owner === player && b.type === 'town_hall');
  const seen = new Uint8Array(map.deposit.length);
  const out: DepositPatch[] = [];
  for (let s = 0; s < seen.length; s++) {
    if (map.deposit[s] !== kind || seen[s] || !explored[s] || map.terrain[s] === Terrain.Shallow || map.terrain[s] === Terrain.Deep) continue;
    const tiles = [s];
    seen[s] = 1;
    let sx = 0;
    let sy = 0;
    let built = false;
    for (let q = 0; q < tiles.length; q++) {
      const tx = tiles[q]! % W;
      const ty = (tiles[q]! - tx) / W;
      sx += tx;
      sy += ty;
      if (world.occupancy[tiles[q]!]) built = true;
      for (let y = Math.max(0, ty - 1); y <= Math.min(map.height - 1, ty + 1); y++) for (let x = Math.max(0, tx - 1); x <= Math.min(W - 1, tx + 1); x++) {
        const j = y * W + x;
        if (seen[j] || map.deposit[j] !== kind) continue;
        seen[j] = 1;
        tiles.push(j);
      }
    }
    if (built) continue;
    const r = map.region[s]!;
    out.push({ kind, x: sx / tiles.length + 0.5, y: sy / tiles.length + 0.5, region: map.regions[r - 1]?.name ?? '', owner: r ? world.city!.regionOwner[r]! : -1 });
  }
  const d = (p: DepositPatch) => (hall ? Math.hypot(p.x - hall.x, p.y - hall.y) : 0);
  return out.sort((a, b) => d(a) - d(b));
}
