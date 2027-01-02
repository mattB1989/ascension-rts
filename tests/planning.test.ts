import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem } from '../src/sim/city/place.ts';
import { SURVEY } from '../src/sim/city/survey.ts';
import { TRAINS, trainsOf } from '../src/sim/city/traffic.ts';
import { expansion } from '../src/ui/expand.ts';
import { balances, lackFinder, pairings, whole, wholeChain } from '../src/ui/ratios.ts';
import { shortOf, towns } from '../src/ui/towns.ts';

function town() {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId, done = true) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, done);
  const run = (s: number) => { for (let i = 0; i < s * 15; i++) world.step(); };
  return { world, hall, put, run, pc: world.city!.players[0]! };
}

test('how many of what, in whole buildings', () => {
  const { world, put } = town();
  assert.deepEqual([whole(1), whole(0.8), whole(0.4), whole(3)], [[1, 1], [4, 5], [2, 5], [3, 1]]);
  const plant = pairings(world, 0, 'food_plant');
  assert.match(plant[0]!, /1 Farm feeds 1 Food Plant/);
  assert.match(plant.at(-1)!, /supplies about 90 people/);
  const chain = new Map(wholeChain(world, 0, 'goods_factory').map(([d, n]) => [d.id as string, n]));
  assert.ok(Math.abs(chain.get('steel_mill')! - 0.8) < 1e-9 && Math.abs(chain.get('oil_refinery')! - 0.4) < 1e-9 && Math.abs(chain.get('oil_well')! - 0.4) < 1e-9);
  for (let i = 0; i < 3; i++) put('food_plant');
  const crops = balances(world, 0).find((b) => b.good === 'crops')!;
  assert.deepEqual([crops.maker!.id, crops.more], ['farm', 3]);
});

test('a building says what it lacks until something supplies it', () => {
  const { world, put, pc } = town();
  pc.stockpile = { lumber: 500, concrete: 500, steel: 0 };
  const goods = () => lackFinder(world, 0)('goods_factory').map((l) => l.good ?? l.icon);
  assert.deepEqual(goods(), ['steel', 'plastics', '👷', '⚡']);
  put('oil_refinery', false);
  assert.deepEqual(goods(), ['steel', '👷', '⚡'], 'one under way counts');
  pc.trade = { steel: { import: 40, export: -1 } };
  assert.deepEqual(goods(), ['👷', '⚡']);
  assert.deepEqual(lackFinder(world, 0)('farm'), []);
});

test('surveyors uncover a region next door, for a fee, and what lies there can be compared and claimed', () => {
  const { world, pc } = town();
  const before = expansion(world, 0).options;
  const to = before.find((o) => o.owner === -1 && o.survey === null)!;
  const had = pc.credits;
  world.step([{ kind: 'survey', player: 0, region: to.region }]);
  assert.ok(Math.abs(had - pc.credits - SURVEY.price) < 2);
  const after = expansion(world, 0).options.find((o) => o.region === to.region)!;
  assert.ok(after.seen > 0.97);
  assert.equal(after.survey, undefined);
  for (const o of expansion(world, 0).options) if (o.spot) assert.equal(cityPlacementProblem(world, 0, 'regional_office', ...o.spot), null);
  const far = world.map.regions.find((r) => !expansion(world, 0).options.some((o) => o.region === r.id) && world.city!.regionOwner[r.id] !== 0)!;
  const left = pc.credits;
  world.step([{ kind: 'survey', player: 0, region: far.id }]);
  assert.ok(pc.credits > left - 2, 'too far: not sent, not paid');
});

test('open jobs next to jobless people: on other roads, or too little skill', () => {
  const { world, hall, put, run } = town();
  world.city!.bots.length = 0;
  const home = put('house');
  home.city!.residents = 40;
  home.city!.level = 0;
  put('steel_mill');
  const lab = put('goods_factory');
  run(2);
  const one = towns(world, 0);
  assert.equal(one.length, 1);
  if (one[0]!.idle[0]! > 0) assert.equal(shortOf(one, lab)!.cause, 'skill');
  // A workplace on a road of its own.
  const W = world.map.width;
  for (let y = hall.ty + 9; y < hall.ty + 40; y++) {
    const tiles = [0, 1, 2, 3, 4].map((k) => [hall.tx + k, y] as [number, number]);
    if (cityPlacementProblem(world, 0, 'sawmill', hall.tx, y + 1) !== null) continue;
    world.step([{ kind: 'road', player: 0, tiles }]);
    if (!world.city!.road[y * W + hall.tx]) continue;
    const mill = addCityBuilding(world, 'sawmill', 0, hall.tx, y + 1, true);
    home.city!.residents = 200;
    run(2);
    if (mill.city!.comp === home.city!.comp || !mill.city!.comp) continue;
    const two = towns(world, 0);
    const s = shortOf(two, mill)!;
    assert.equal(s.cause, 'roads');
    assert.ok(s.town.join, 'and where they come closest');
    return;
  }
  assert.fail('no place for a second town');
});

test('a station can get more trains', () => {
  const { world, hall, pc } = town();
  pc.credits = 50000;
  const b = addCityBuilding(world, 'rail_station', 0, hall.tx, hall.ty + 7, true);
  for (let i = 0; i < 6; i++) world.step([{ kind: 'hauler', player: 0, building: b.id, more: true }]);
  assert.equal(trainsOf(b), 1 + TRAINS.rail_station!.most);
  world.step([{ kind: 'hauler', player: 0, building: b.id, more: false }]);
  assert.equal(trainsOf(b), TRAINS.rail_station!.most);
});
