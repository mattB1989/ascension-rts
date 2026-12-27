import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityBuildProblem, cityPlacementProblem } from '../src/sim/city/place.ts';
import { UNLOCKS } from '../src/sim/city/unlocks.ts';
import { CITY_PALETTE } from '../src/data/city.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { Deposit, Terrain } from '../src/sim/map.ts';
import type { World } from '../src/sim/world.ts';
import { advise } from '../src/ui/advisor.ts';
import { firstStep, landChoices, landSuits, powerChoice, searchBuildings } from '../src/ui/buildGuide.ts';

const town = () => createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0, gradual: true });

/** Put up a finished (or unfinished) building anywhere free in the capital's region. */
function put(world: World, type: BuildingTypeId, complete = true): void {
  const W = world.map.width;
  for (let i = 0; i < W * world.map.height; i++) {
    if (cityPlacementProblem(world, 0, type, i % W, Math.floor(i / W)) === null) {
      addCityBuilding(world, type, 0, i % W, Math.floor(i / W), complete);
      return;
    }
  }
  assert.fail(`no room for ${type}`);
}

test('a locked building leads back to something that can be built now', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  const plant = firstStep(world, 0, 'power_plant')!;
  assert.equal(plant.build, 'logging_camp');
  assert.match(plant.chain, /Logging Camp → Sawmill → 50 people → Quarry → Cement Works → Oil Well → Oil Power Plant/);
  put(world, 'logging_camp');
  assert.equal(firstStep(world, 0, 'power_plant')!.build, 'sawmill');
  put(world, 'sawmill');
  pc.population[0] = 10;
  const people = firstStep(world, 0, 'power_plant')!;
  assert.equal(people.build, 'house');
  assert.match(people.note, /of 50 people/);
  pc.population[0] = 60;
  put(world, 'quarry', false);
  const wait = firstStep(world, 0, 'cement_works')!;
  assert.equal(wait.build, null);
  assert.match(wait.note, /Quarry is still being built/);
  assert.equal(firstStep(world, 0, 'farm'), null, 'open from the start');
});

test('whatever is locked, the suggested building is one the sim would accept', () => {
  const world = town();
  world.city!.players[0]!.credits = 1e6;
  for (const type of Object.keys(UNLOCKS)) {
    const step = firstStep(world, 0, type);
    assert.ok(step, type);
    if (step.build) assert.equal(cityBuildProblem(world, 0, step.build as BuildingTypeId), null, `${type}: ${step.build}`);
  }
});

test('power advice suits the land: oil, else a dam, else wind', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  pc.powerDemand = 12;
  pc.powerSupply = 0;
  const mine = world.map.regions.filter((_, i) => world.city!.regionOwner[i + 1] === 0);
  const advised = () => {
    const a = advise(world, 0).find((x) => x.text.startsWith('Power shortage'))!.action!;
    return a.kind === 'build' ? a.type : '';
  };
  for (const r of mine) Object.assign(r, { oil: 5, river: 5 });
  assert.equal(advised(), 'power_plant');
  for (const r of mine) r.oil = 0;
  assert.equal(advised(), 'hydro_plant');
  assert.ok(!landSuits(world, 0, 'oil_well'));
  for (const r of mine) r.river = 0;
  assert.equal(powerChoice(world, 0), 'wind_farm');
});

test('search finds buildings by name, by what they make and by what they do', () => {
  const types = (q: string) => searchBuildings(q).map((r) => r.type);
  assert.deepEqual(types('oil').slice(0, 3).sort(), ['oil_refinery', 'oil_well', 'power_plant']);
  assert.equal(types('oil we')[0], 'oil_well');
  assert.equal(types('WELL')[0], types('well')[0]);
  assert.ok(types('well').includes('water_well'));
  assert.ok(types('power').includes('hydro_plant'));
  assert.ok(types('steel').includes('steel_mill'));
  assert.ok(types('train').includes('rail_station'));
  assert.deepEqual(types('  '), []);
  assert.deepEqual(types('zzz'), []);
  // Everything in the build bar can be found by its name's first word.
  for (const t of CITY_PALETTE) for (const id of t.items) assert.ok(types(id === 'pipe' ? 'pipeline' : id === 'rail' ? 'railway' : id.split('_')[0]!.replace('pharma', 'pharm')).includes(id), id);
});

test('the ground offers what belongs on it, where it fits, and nothing on ordinary land', () => {
  const world = town();
  const { map } = world;
  const W = map.width;
  const owner = world.city!.regionOwner;
  const at = (i: number) => landChoices(world, 0, (i % W) + 0.5, Math.floor(i / W) + 0.5);
  const isWater = (i: number) => map.terrain[i] === Terrain.Shallow || map.terrain[i] === Terrain.Deep;
  const seen = new Set<string>();
  let plain = 0;
  for (let i = 0; i < W * map.height; i += 3) {
    const mine = owner[map.nearRegion[i]!] === 0;
    if (!mine) continue;
    const got = at(i);
    for (const c of got) {
      seen.add(c.type);
      if (c.type !== 'trade_port') assert.equal(cityPlacementProblem(world, 0, c.type, c.tx, c.ty), null, c.type);
    }
    const x = i % W;
    const y = Math.floor(i / W);
    let shore = false;
    for (let yy = Math.max(0, y - 2); yy <= Math.min(map.height - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(W - 1, x + 2); xx++) if (isWater(yy * W + xx)) shore = true;
    if (map.terrain[i] === Terrain.Grass && !map.deposit[i] && !shore) {
      plain++;
      assert.deepEqual(got, [], `grass at ${x},${y}`);
    }
    if (map.deposit[i] === Deposit.Stone && !isWater(i)) assert.ok(got.every((c) => c.type === 'quarry'));
  }
  assert.ok(plain > 100);
  for (const t of ['quarry', 'farm', 'logging_camp']) assert.ok(seen.has(t), `${t} offered somewhere`);
  assert.ok(seen.has('pumping_station') || seen.has('fishing_harbour'), 'something by the water');
  // Nothing on a taken tile.
  const hall = world.buildings[0]!;
  assert.deepEqual(landChoices(world, 0, hall.x, hall.y), []);
});
