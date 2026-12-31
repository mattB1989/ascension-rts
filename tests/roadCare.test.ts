import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import { ROAD } from '../src/data/city.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { roadCare, updateRoadCare } from '../src/sim/city/roadCare.ts';
import { cloneWorld } from '../src/sim/save.ts';
import type { World } from '../src/sim/world.ts';

/** A town with `tiles` road tiles on its land (some far from any depot), and depots with this many workers each. */
function town(tiles: number, depots: number[] = []) {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const city = world.city!;
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const mended = depots.map((workers) => {
    const d = addCityBuilding(world, 'maintenance_depot', 0, ...suggestSites(world, 0, 'maintenance_depot')[0]!, true);
    d.city!.workers = workers;
    return d;
  });
  for (let i = 0; i < city.road.length && city.roadCount < tiles; i++) {
    if (city.road[i] || world.occupancy[i] || city.regionOwner[world.map.region[i]!] !== 0) continue;
    city.road[i] = 1;
    city.roadCount++;
  }
  city.roadVersion++;
  for (const d of mended) d.city!.access = Math.max(d.city!.access, city.road.indexOf(1));
  return { world, city, depots: mended };
}
/** Only the road upkeep runs, so workers and traffic stay as set. */
function upkeep(world: World, seconds: number, traffic = 0) {
  for (let s = 1; s <= seconds; s++) {
    if (traffic) world.city!.players[0]!.roadWorn = (world.city!.players[0]!.roadWorn ?? 0) + traffic;
    updateRoadCare(world, s);
  }
}
const setAll = (city: NonNullable<World['city']>, c: number) => city.road.forEach((r, i) => { if (r) city.condition[i] = c; });
const average = (city: NonNullable<World['city']>) => {
  let sum = 0;
  city.road.forEach((r, i) => { if (r) sum += city.condition[i]!; });
  return sum / city.roadCount;
};

test('enough depots keep every road of the nation good, however far; too few leave all of them lower', () => {
  const at = (tiles: number, depots: number[]) => {
    const { world, city } = town(tiles, depots);
    setAll(city, 0.3);
    upkeep(world, 900);
    return { ...roadCare(world, 0), average: average(city), worst: Math.min(...[...city.condition].filter((_, i) => city.road[i])) };
  };
  const enough = at(600, [6]);
  assert.equal(enough.level, 1);
  assert.ok(enough.worst > 0.97, `everywhere, worst ${enough.worst}`);
  const few = at(3500, [6]);
  assert.ok(few.level > 0.2 && few.level < 0.3, `level ${few.level}`);
  assert.equal(few.needed, 4);
  const want = ROAD.ageFloor + (1 - ROAD.ageFloor) * few.level;
  assert.ok(Math.abs(few.average - want) < 0.03, `${few.average} against ${want}`);
  assert.ok(few.average - few.worst < 0.02, 'evenly');
});

test('without depots quiet roads fade to the floor and broken ones stay broken', () => {
  const { world, city } = town(200);
  setAll(city, 0.71);
  const broken = city.road.indexOf(1);
  city.condition[broken] = 0.1;
  upkeep(world, 120);
  assert.equal(roadCare(world, 0).level, 0);
  assert.ok(Math.abs(city.condition[broken]! - 0.1) < 1e-6);
  city.condition[broken] = ROAD.ageFloor;
  assert.ok(Math.abs(average(city) - ROAD.ageFloor) < 1e-5);
});

test('depots without workers do no work, and are not counted as too few', () => {
  const { world } = town(600, [0, 0]);
  upkeep(world, 10);
  const care = roadCare(world, 0);
  assert.equal(care.level, 0);
  assert.equal(care.needed, 1);
  assert.equal(care.depots, 2);
  assert.equal(care.staff, 0);
});

test('traffic raises what is needed, and fades when it stops', () => {
  const { world } = town(600, [6]);
  upkeep(world, 10);
  assert.equal(roadCare(world, 0).needed, 1);
  upkeep(world, 300, 0.5);
  const busy = roadCare(world, 0);
  assert.ok(busy.level < 0.6 && busy.needed === 3, `${busy.level}, ${busy.needed}`);
  upkeep(world, 400);
  assert.equal(roadCare(world, 0).needed, 1);
});

test('your road across free land is kept up too', () => {
  const { world, city } = town(200, [6]);
  const W = world.map.width;
  // The depot's network, spread to a tile on land nobody owns.
  const free = city.road.findIndex((r, i) => !r && world.map.region[i]! > 0 && city.regionOwner[world.map.region[i]!] === -1 && i > W);
  city.road[free] = 1;
  city.roadCount++;
  city.comp[free] = city.comp[world.buildings.find((b) => b.type === 'maintenance_depot')!.city!.access]!;
  city.condition[free] = 0.2;
  upkeep(world, 300);
  assert.ok(city.condition[free]! > 0.9, `${city.condition[free]}`);
});

test('a save from before national upkeep loads and keeps its roads', () => {
  const { world, city } = town(200, [6]);
  setAll(city, 0.4);
  for (const pc of city.players) {
    delete pc.roadTraffic;
    delete pc.roadWorn;
    delete pc.roadTiles;
  }
  const back = cloneWorld(world);
  assert.ok(Math.abs(average(back.city!) - 0.4) < 1e-5);
  assert.equal(roadCare(back, 0).tiles, 200);
  for (let i = 0; i < 15 * 30; i++) back.step();
  assert.ok(Number.isFinite(average(back.city!)));
});
