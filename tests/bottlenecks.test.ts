import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { BottleneckWatch } from '../src/ui/bottlenecks.ts';
import { flow } from '../src/ui/flows.ts';

function town() {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  return { world, put, pc: world.city!.players[0]! };
}

/** Let time pass, checking every second. */
function wait(world: ReturnType<typeof town>['world'], watch: BottleneckWatch, seconds: number, each: (s: number) => void = () => {}) {
  let out = watch.update(world, 0);
  for (let s = 0; s < seconds; s++) {
    each(s);
    world.tick += 15;
    out = watch.update(world, 0);
  }
  return out;
}

test('a stopped building is reported once it has lasted, with its cause, and clears once it works', () => {
  const { world, put } = town();
  const mill = put('sawmill');
  const watch = new BottleneckWatch();
  mill.city!.status = 'No power';
  assert.deepEqual(wait(world, watch, 8), []);
  const [p] = wait(world, watch, 20);
  assert.deepEqual([p!.building, p!.stopped, p!.text], [mill.id, true, 'Sawmill: no power']);
  mill.city!.status = '';
  assert.deepEqual(wait(world, watch, 40), []);
});

test('short gaps between deliveries are not bottlenecks; stopping and starting all the time is, without flicker', () => {
  const { world, put } = town();
  const mill = put('sawmill');
  const watch = new BottleneckWatch();
  assert.deepEqual(wait(world, watch, 200, (s) => (mill.city!.status = s % 20 < 6 ? 'Needs timber' : '')), []);
  const often = (s: number) => (mill.city!.status = s % 20 < 14 ? 'Storage full: needs a warehouse or a buyer' : '');
  wait(world, watch, 100, often);
  for (let i = 0; i < 100; i++) assert.equal(wait(world, watch, 1, () => often(i)).length, 1);
});

test('crops piling up: too few food plants, or ones that stand idle', () => {
  const { world, put, pc } = town();
  const farm = put('farm');
  const watch = new BottleneckWatch();
  pc.stockpile = { crops: 176 };
  pc.made = { crops: 24 };
  pc.used = { crops: 11 };
  const at = (id: number) => wait(world, watch, 1).find((x) => x.building === id);
  assert.deepEqual([at(farm.id)!.stopped, at(farm.id)!.fix], [false, 'Build a Food Plant to use it.']);
  const plant = put('food_plant');
  plant.city!.workers = 8;
  assert.match(at(plant.id)!.text, /Crops piling up: 176 in stock, 24 made and 11 used a minute/);
  assert.equal(at(plant.id)!.fix, 'Build another Food Plant to use it.');
  // One plant can use 12 a minute: enough for 10, so a second would not help.
  pc.made = { crops: 10 };
  pc.used = { crops: 4 };
  assert.match(at(plant.id)!.text, /could use 12 a minute, but used 4/);
  assert.match(at(plant.id)!.fix, /Warehouse/);
  pc.used = { crops: 10 };
  assert.deepEqual(wait(world, watch, 30), [], 'used as fast as it is made');
  pc.used = { crops: 4 };
  pc.trade = { crops: { import: 0, export: 50 } };
  assert.deepEqual(wait(world, watch, 1), [], 'kept to sell');
});

test('goods used faster than made: how long they last, and a warning in time', () => {
  const { world, put, pc } = town();
  const market = put('market');
  const plant = put('food_plant');
  const watch = new BottleneckWatch();
  pc.stockpile = { food: 156, crops: 176 };
  pc.made = { food: 21, crops: 24 };
  pc.used = { food: 33, crops: 24 };
  // 156 at 12 a minute: 13 minutes, 6.5 years of 2 minutes.
  assert.deepEqual([flow(world, 0, 'food').trend, flow(world, 0, 'food').lasts], ['down', 6.5]);
  assert.equal(flow(world, 0, 'crops').trend, 'level');
  const warned = () => wait(world, watch, 1).find((p) => p.building === market.id);
  assert.equal(warned(), undefined, 'not yet');
  pc.stockpile = { food: 60, crops: 176 };
  assert.match(warned()!.text, /Food running out: 60 left, 21 made and 33 needed a minute \(lasts about 3 years\)/);
  assert.equal(warned()!.fix, 'Build another Food Plant, or import it (🚢).');
  // A harbour makes food too, but the crops are there.
  const harbour = addCityBuilding(world, 'fishing_harbour', 0, ...suggestSites(world, 0, 'food_plant')[0]!, true);
  assert.equal(warned()!.fix, 'Build another Food Plant, or import it (🚢).');
  world.removeBuilding(harbour);
  pc.stockpile = { food: 60 };
  assert.match(warned()!.fix, /another Food Plant, and a Farm to feed it/);
  // A plant that stands idle: another would not help.
  pc.made = { food: 6, crops: 24 };
  pc.used = { food: 16, crops: 24 };
  assert.match(warned()!.fix, /could make 18 a minute but makes 6/);
  assert.ok(plant.complete);
  pc.trade = { food: { import: 100, export: -1 } };
  assert.equal(wait(world, watch, 40).find((p) => p.building === market.id), undefined, 'imports cover it');
});
