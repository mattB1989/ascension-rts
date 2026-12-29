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

/** "3 Steel Mills", "2 Oil Refineries", "2 Cement Works". */
export function countOf(n: number, name: string): string {
  if (n === 1 || name.endsWith('s')) return `${n} ${name}`;
  return `${n} ${/[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`}`;
}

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
    case 'goods': return [...new Set([...makersOf(good), ...usersOf(good)])];
    case 'work': return [...new Set(world.buildings.filter((b) => b.owner === player && b.complete && b.city && b.def.econ?.jobs && b.city.workers < jobsOf(b)).map((b) => b.type as string))];
    default: return typesWhere((d) => d.econ!.service?.kind === (kind as ServiceKind));
  }
}
