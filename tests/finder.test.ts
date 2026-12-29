import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCity } from '../src/sim/city/index.ts';
import { Terrain } from '../src/sim/map.ts';
import { countOf, landTypes, makersOf, overlayTypes, owned, relatedTypes } from '../src/ui/finder.ts';

test('buildings are named with their number', () => {
  assert.equal(countOf(1, 'Steel Mill'), '1 Steel Mill');
  assert.equal(countOf(3, 'Steel Mill'), '3 Steel Mills');
  assert.equal(countOf(2, 'Oil Refinery'), '2 Oil Refineries');
  assert.equal(countOf(2, 'Cement Works'), '2 Cement Works');
});

test('a building leads to who supplies it and who uses what it makes', () => {
  assert.ok(relatedTypes('steel_mill').includes('iron_mine'));
  assert.ok(relatedTypes('logging_camp').includes(makersOf('lumber')[0]!));
  assert.ok(relatedTypes('water_tower').includes('pumping_station'));
  assert.ok(!relatedTypes('steel_mill').includes('steel_mill'));
  assert.deepEqual(relatedTypes('road'), []);
});

test('land and maps lead to the buildings they are about', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', difficulty: 'normal', nations: 1 });
  const forest = world.map.terrain.findIndex((t, i) => t === Terrain.Forest && !world.map.deposit[i]);
  const types = landTypes(world, forest);
  assert.ok(types.includes('logging_camp') && types.includes(makersOf('lumber')[0]!), types.join());
  assert.deepEqual(landTypes(world, world.map.terrain.findIndex((t, i) => t === Terrain.Grass && !world.map.deposit[i])), []);
  assert.ok(overlayTypes(world, 0, 'power', 'food').includes('power_plant'));
  assert.deepEqual(overlayTypes(world, 0, 'police', 'food'), ['police_station']);
  const goods = overlayTypes(world, 0, 'goods', 'food');
  assert.ok(goods.includes('market') && goods.includes(makersOf('food')[0]!));
  // Only your own are found.
  const halls = owned(world, 0, ['town_hall']);
  assert.equal(halls.length, 1);
  assert.equal(halls[0]!.owner, 0);
});
