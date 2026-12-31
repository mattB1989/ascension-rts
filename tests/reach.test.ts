import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITY_PALETTE } from '../src/data/city.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem } from '../src/sim/city/place.ts';
import type { World } from '../src/sim/world.ts';
import { computeOverlay } from '../src/ui/overlays.ts';
import { reachOf, reachPreview } from '../src/ui/reach.ts';

const GREEN = 0x46f06e;
const AMBER = 0xffb428;

/** A town with one long street: spots for buildings along its north side. */
function town(): { world: World; row: number; x0: number; spot: (type: BuildingTypeId, from: number, step?: number) => [number, number] } {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  const row = hall.ty + 5;
  const tiles: Array<[number, number]> = [];
  for (let x = hall.tx - 20; x <= hall.tx + 20; x++) tiles.push([x, row]);
  world.step([{ kind: 'road', player: 0, tiles }]);
  const spot = (type: BuildingTypeId, from: number, step = 1): [number, number] => {
    for (let x = from; x > hall.tx - 21 && x < hall.tx + 20; x += step) {
      for (const y of [row + 1, row - 2]) if (cityPlacementProblem(world, 0, type, x, y) === null) return [x, y];
    }
    return assert.fail(`no room for ${type}`);
  };
  return { world, row, x0: hall.tx, spot };
}

test('the houses a water tower preview promises are the ones the sim then serves', () => {
  const { world, x0, spot } = town();
  const houses = [-19, -14, -9, 8, 13].map((dx) => {
    const h = addCityBuilding(world, 'house', 0, ...spot('house', x0 + dx), true);
    h.city!.residents = 8;
    return h;
  });
  addCityBuilding(world, 'water_well', 0, ...spot('water_well', x0 + 4), true);
  const at = spot('water_tower', x0 - 17);
  const base = computeOverlay(world, 'water', 0);
  const before = base.tiles.slice();
  const pv = reachPreview(world, 'water_tower', 0, ...at, base)!;
  assert.deepEqual(base.tiles, before, 'the overlay underneath is left alone');
  const promised = houses.map((h) => pv.marks.some((m) => m.x === h.tx && m.y === h.ty && m.color === GREEN));
  assert.ok(promised.includes(true) && promised.includes(false), `some near, some too far: ${promised}`);

  addCityBuilding(world, 'water_tower', 0, ...at, true);
  for (let i = 0; i < 15 * 20; i++) world.step([]);
  assert.deepEqual(houses.map((h) => h.city!.covered.water), promised);

  const again = reachPreview(world, 'water_tower', 0, ...spot('water_tower', at[0]), null)!;
  assert.match(again.note, /no new houses/);
});

test('houses past a service\'s capacity are shown as left out', () => {
  const { world, x0, spot } = town();
  for (const dx of [-19, -14]) addCityBuilding(world, 'house', 0, ...spot('house', x0 + dx), true).city!.residents = 300;
  const pv = reachPreview(world, 'water_tower', 0, ...spot('water_tower', x0 - 17), null)!;
  assert.equal(pv.marks.filter((m) => m.color === GREEN).length, 1);
  assert.equal(pv.marks.filter((m) => m.color === AMBER).length, 1);
});

test('away from any road a service reaches nothing, and says so', () => {
  const { world, row, x0 } = town();
  const pv = reachPreview(world, 'school', 0, x0, row + 12, null)!;
  assert.match(pv.note, /No road/);
  assert.equal(pv.marks.length, 0);
});

test('smoke fades with distance and stops at its radius', () => {
  const { world, row, x0 } = town();
  const [tx, ty] = [x0, row + 12];
  const pv = reachPreview(world, 'steel_mill', 0, tx, ty, null)!;
  const { radius } = reachOf(world, 'steel_mill', 0)!;
  const W = world.map.width;
  const [cx, cy] = [Math.floor(tx + 2), Math.floor(ty + 1.5)];
  const a = (dx: number) => pv.tiles[(cy * W + cx + dx) * 4 + 3]!;
  assert.ok(a(0) > a(5) && a(5) > 0);
  assert.equal(a(radius + 2), 0);
});

test('every building in the palette can be previewed, even off the edge of the map', () => {
  const { world } = town();
  for (const { items } of CITY_PALETTE) {
    for (const type of items) {
      if (!reachOf(world, type, 0)) continue;
      for (const [x, y] of [[-3, -3], [254, 254]] as const) assert.ok(reachPreview(world, type as BuildingTypeId, 0, x, y, null)!.note);
    }
  }
  for (const type of ['water_tower', 'market', 'supply_depot', 'gun_turret', 'quarry']) assert.ok(reachOf(world, type, 0), type);
  for (const type of ['road', 'house', 'warehouse', 'maintenance_depot']) assert.equal(reachOf(world, type, 0), null, type);
});
