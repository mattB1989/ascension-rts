import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDINGS } from '../src/data/buildings.ts';
import { Game } from '../src/game.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem } from '../src/sim/city/place.ts';
import { cloneWorld } from '../src/sim/save.ts';
import type { Command } from '../src/sim/commands.ts';
import type { World } from '../src/sim/world.ts';

const newCity = () => createCity({ seed: 7, size: 256, biome: 'temperate', nations: 0, cityStates: 0 });
const money = (w: World) => w.city!.players[0]!.credits;
/** Equal but for the upkeep of a few ticks. */
const same = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1, `${a} is not ${b}`);
const undo: Command = { kind: 'undo', player: 0 };

function spots(world: World, type: keyof typeof BUILDINGS, n: number): Array<[number, number]> {
  const hall = world.buildings[0]!;
  const out: Array<[number, number]> = [];
  const [w, h] = BUILDINGS[type].size;
  for (let y = hall.ty - 24; y < hall.ty + 24; y += h) {
    for (let x = hall.tx - 24; x < hall.tx + 24; x += w) {
      if (cityPlacementProblem(world, 0, type, x, y) === null) out.push([x, y]);
      if (out.length === n) return out;
    }
  }
  throw new Error('no room');
}

/** Tiles of one free row. */
const row = (world: World): Array<[number, number]> => {
  const [x, y] = spots(world, 'warehouse', 1)[0]!;
  return [[x, y], [x + 1, y], [x + 2, y]];
};
const at = (world: World, [x, y]: [number, number]) => y * world.map.width + x;

test('undo takes back an unfinished building and returns its price and materials', () => {
  const world = newCity();
  const hall = world.buildings[0]!;
  const before = money(world);
  const [tx, ty] = spots(world, 'warehouse', 1)[0]!;
  world.step([{ kind: 'place', player: 0, building: 'warehouse', tx, ty }]);
  const b = world.buildings.find((x) => x.type === 'warehouse')!;
  assert.ok(money(world) < before);
  b.city!.delivered = { lumber: 5 };
  const lumber = hall.city!.stock.lumber ?? 0;
  world.step([undo]);
  assert.equal(world.getBuilding(b.id), undefined);
  same(money(world), before);
  assert.equal(hall.city!.stock.lumber, lumber + 5);
  assert.equal(world.city!.players[0]!.year.construction, 0);
});

test('undo goes back one order at a time, and does nothing when there is nothing left', () => {
  const world = newCity();
  const before = money(world);
  const [a, b] = spots(world, 'house', 2);
  world.step([{ kind: 'placeMany', player: 0, building: 'house', spots: [a!] }]);
  world.step([{ kind: 'place', player: 0, building: 'house', tx: b![0], ty: b![1] }]);
  world.step([undo]);
  assert.deepEqual(world.buildings.filter((x) => x.type === 'house').map((x) => [x.tx, x.ty]), [a]);
  world.step([undo, undo]);
  assert.equal(world.buildings.filter((x) => x.type === 'house').length, 0);
  same(money(world), before);
});

test('an order that built nothing is not something to undo', () => {
  const world = newCity();
  const [a] = spots(world, 'house', 1);
  world.step([{ kind: 'place', player: 0, building: 'house', tx: a![0], ty: a![1] }]);
  world.step([{ kind: 'place', player: 0, building: 'house', tx: a![0], ty: a![1] }]);
  world.step([undo]);
  assert.equal(world.buildings.filter((x) => x.type === 'house').length, 0);
});

test('finished buildings are not refunded', () => {
  const world = newCity();
  const [tx, ty] = spots(world, 'warehouse', 1)[0]!;
  world.step([{ kind: 'place', player: 0, building: 'warehouse', tx, ty }]);
  const b = world.buildings.find((x) => x.type === 'warehouse')!;
  b.complete = true;
  const left = money(world);
  world.step([undo]);
  assert.equal(world.getBuilding(b.id), b);
  same(money(world), left);
});

test('undo removes only the road tiles that order laid, for what they cost', () => {
  const world = newCity();
  const tiles = row(world);
  world.step([{ kind: 'road', player: 0, tiles: tiles.slice(0, 1) }]);
  const before = money(world);
  world.step([{ kind: 'road', player: 0, tiles }]);
  assert.ok(money(world) < before);
  world.step([undo]);
  assert.deepEqual(tiles.map((t) => world.city!.road[at(world, t)]), [1, 0, 0]);
  same(money(world), before);
});

test('undo puts bulldozed roads back, as worn as they were', () => {
  const world = newCity();
  const tiles = row(world);
  world.step([{ kind: 'road', player: 0, tiles }]);
  world.city!.condition[at(world, tiles[0]!)] = 0.5;
  world.step([{ kind: 'unroad', player: 0, tiles }]);
  assert.equal(world.city!.road[at(world, tiles[0]!)], 0);
  const left = money(world);
  world.step([undo]);
  assert.deepEqual(tiles.map((t) => world.city!.road[at(world, t)]), [1, 1, 1]);
  assert.ok(Math.abs(world.city!.condition[at(world, tiles[0]!)]! - 0.5) < 0.01);
  same(money(world), left);
});

test('undo puts a demolished building back with its people, unless the ground is taken', () => {
  const world = newCity();
  const [tx, ty] = spots(world, 'house', 1)[0]!;
  const house = addCityBuilding(world, 'house', 0, tx, ty, true);
  house.city!.residents = 7;
  world.step([{ kind: 'demolish', player: 0, building: house.id }]);
  world.step([undo]);
  const back = world.buildings.find((b) => b.type === 'house')!;
  assert.deepEqual([back.tx, back.ty, back.complete, Math.round(back.city!.residents)], [tx, ty, true, 7]);
  world.step([{ kind: 'demolish', player: 0, building: back.id }]);
  addCityBuilding(world, 'house', 0, tx, ty, true);
  world.step([undo]);
  assert.equal(world.buildings.filter((b) => b.type === 'house').length, 1);
});

test('place, demolish, undo, undo: the money comes back', () => {
  const world = newCity();
  const before = money(world);
  const [tx, ty] = spots(world, 'warehouse', 1)[0]!;
  world.step([{ kind: 'place', player: 0, building: 'warehouse', tx, ty }]);
  world.step([{ kind: 'demolish', player: 0, building: world.buildings.find((b) => b.type === 'warehouse')!.id }]);
  world.step([undo]);
  assert.ok(world.buildings.some((b) => b.type === 'warehouse'));
  world.step([undo]);
  assert.ok(!world.buildings.some((b) => b.type === 'warehouse'));
  same(money(world), before);
});

test('undo works after loading a save', () => {
  const world = newCity();
  const before = money(world);
  const tiles = row(world);
  world.step([{ kind: 'road', player: 0, tiles }]);
  const copy = cloneWorld(world);
  copy.step([undo]);
  assert.equal(copy.city!.road[at(copy, tiles[0]!)], 0);
  same(money(copy), before);
});

test('while paused, undo drops the order that has not started yet', () => {
  const world = newCity();
  const game = new Game(world, 0);
  const tiles = row(world);
  game.paused = true;
  game.issue({ kind: 'road', player: 0, tiles });
  assert.equal(game.undo(), 'dropped');
  game.paused = false;
  game.update(0.1);
  assert.equal(world.city!.road[at(world, tiles[0]!)], 0);
  assert.equal(game.log.length, 0);
});
