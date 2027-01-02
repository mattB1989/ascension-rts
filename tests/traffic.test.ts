import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, stockUp } from '../src/sim/city/place.ts';
import { CAPACITY, crowding, hauled, TRUCKS, trucksOf } from '../src/sim/city/traffic.ts';
import { cloneWorld } from '../src/sim/save.ts';

function town() {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  const run = (s: number) => { for (let i = 0; i < s * 15; i++) world.step(); };
  return { world, city: world.city!, hall, put, run };
}

test('trucks on the road are counted, and so is what they bring; it survives a save', () => {
  const { world, city, hall, put, run } = town();
  const market = put('market');
  stockUp(hall, { food: 300 });
  run(40);
  assert.ok(market.city!.stock.food! > 0);
  assert.ok(city.traffic![market.city!.access]! > 0, 'its road saw trucks');
  assert.ok(hauled(world, market.id, 'to').food! > 5);
  assert.ok(hauled(world, hall.id, 'from').food! > 5);
  assert.deepEqual(cloneWorld(world).city!.hauls, city.hauls);
  hall.city!.stock = {};
  run(400);
  assert.deepEqual(hauled(world, market.id, 'to'), {}, 'and forgotten once nothing comes');
});

test('a link carries so much at full speed; beyond it everyone slows, but never stops', () => {
  const { city } = town();
  city.traffic = new Float32Array(city.road.length);
  const at = (n: number) => ((city.traffic![5] = n), crowding(city, 5, 'road'));
  assert.equal(at(CAPACITY.road), 1);
  assert.ok(Math.abs(at(CAPACITY.road * 1.25) - 0.8) < 1e-6);
  assert.equal(at(CAPACITY.road * 10), CAPACITY.slowest);
  at(CAPACITY.maglev);
  assert.ok(crowding(city, 5, 'rail') < 1);
  assert.equal(crowding(city, 5, 'maglev'), 1);
});

test('more trucks can be bought for a building, up to a limit, and carry more at once', () => {
  const { world, city, hall, put, run } = town();
  put('market');
  stockUp(hall, { food: 400 });
  const pc = city.players[0]!;
  const had = pc.credits;
  world.step([{ kind: 'truck', player: 0, building: hall.id, more: true }]);
  assert.ok(pc.credits <= had - TRUCKS.price + 1);
  assert.equal(trucksOf(hall), 3);
  let most = 0;
  for (let s = 0; s < 20; s++) {
    run(1);
    most = Math.max(most, hall.city!.trucksOut);
  }
  assert.equal(most, 3);
  for (let i = 0; i < 9; i++) world.step([{ kind: 'truck', player: 0, building: hall.id, more: true }]);
  assert.equal(hall.city!.moreTrucks, TRUCKS.most);
  world.step([{ kind: 'truck', player: 0, building: hall.id, more: false }]);
  assert.equal(hall.city!.moreTrucks, TRUCKS.most - 1);
});
