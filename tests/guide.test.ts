import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestRoad, suggestSites, suggestStreets } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { sumTiers } from '../src/data/goods.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem } from '../src/sim/city/place.ts';
import type { Command } from '../src/sim/commands.ts';
import { firstStreet, guide } from '../src/ui/guide.ts';

test('a new game starts with a street, then houses, and what is being built is waited for', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0, gradual: true });
  assert.equal(guide(world, 0).now?.act.kind, 'street');
  world.step([{ kind: 'road', player: 0, tiles: firstStreet(world, 0) }]);
  assert.equal(guide(world, 0).now?.act.kind, 'houses');
  world.step([{ kind: 'placeMany', player: 0, building: 'house', spots: suggestSites(world, 0, 'house', 4) }]);
  assert.deepEqual(guide(world, 0).now?.act, { kind: 'build', type: 'logging_camp' });
  const [x, y] = suggestSites(world, 0, 'logging_camp')[0]!;
  assert.equal(cityPlacementProblem(world, 0, 'logging_camp', x, y), null);
  world.step([{ kind: 'place', player: 0, building: 'logging_camp', tx: x, ty: y }]);
  const g = guide(world, 0);
  assert.notDeepEqual(g.now?.act, { kind: 'build', type: 'logging_camp' });
  assert.ok(g.waiting.some((t) => t.startsWith('Logging Camp')), g.waiting.join());
});

test('a building without a road is the first thing to see to', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0, gradual: true });
  const hall = world.buildings[0]!;
  let b;
  for (let d = 9; d < 20 && !b; d++) if (cityPlacementProblem(world, 0, 'house', hall.tx, hall.ty + d) === null) b = addCityBuilding(world, 'house', 0, hall.tx, hall.ty + d, true);
  const act = guide(world, 0).now!.act;
  assert.deepEqual(act, { kind: 'connect', building: b!.id });
  world.step([{ kind: 'road', player: 0, tiles: suggestRoad(world, 0, b!)! }]);
  for (let i = 0; i < 30; i++) world.step();
  assert.ok(b!.city!.access >= 0);
  assert.notEqual(guide(world, 0).now?.act.kind, 'connect');
});

test('out of concrete with no power to make any: the guide says to import it, and it arrives without a port', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0, gradual: true });
  const hall = world.buildings[0]!;
  const pc = world.city!.players[0]!;
  for (const type of ['cement_works', 'oil_well'] as const) pc.unlocked = [...(pc.unlocked ?? []), type, 'power_plant'];
  world.step([{ kind: 'road', player: 0, tiles: firstStreet(world, 0) }]);
  hall.city!.stock.concrete = 0;
  const [x, y] = suggestSites(world, 0, 'power_plant')[0]!;
  world.step([{ kind: 'place', player: 0, building: 'power_plant', tx: x, ty: y }]);
  for (let i = 0; i < 30; i++) world.step();
  const act = guide(world, 0).now!.act;
  assert.ok(act.kind === 'trade' && act.good === 'concrete' && act.import >= 20, JSON.stringify(act));
  world.step([{ kind: 'tradeRule', player: 0, good: act.good, import: act.import, export: act.export }]);
  assert.notEqual(guide(world, 0).now?.act.kind, 'trade', 'ordered once');
  const plant = world.buildings.find((b) => b.type === 'power_plant')!;
  for (let i = 0; i < 15 * 180 && !plant.complete; i++) world.step();
  assert.ok(plant.complete, plant.city!.status);
});

for (const [seed, biome] of [[7, 'temperate'], [101, 'arid']] as const) {
  test(`a player who only does what the guide says gets a powered town (${biome})`, () => {
    const world = createCity({ seed, size: 256, biome, cityStates: 0, nations: 0, gradual: true });
    const seen: string[] = [];
    for (let s = 0; s < 120 * 9; s++) {
      const cmds: Command[] = [];
      if (s % 5 === 0) {
        const g = guide(world, 0);
        const act = g.now?.act;
        const label = act ? `${Math.floor(s / 12) / 10}: ${act.kind}${'type' in act ? ` ${act.type}` : ''}` : '';
        if (label && !seen.at(-1)?.endsWith(label.split(': ')[1]!)) seen.push(label);
        if (act?.kind === 'street') cmds.push({ kind: 'road', player: 0, tiles: firstStreet(world, 0) });
        else if (act?.kind === 'houses') cmds.push({ kind: 'placeMany', player: 0, building: 'house', spots: suggestSites(world, 0, 'house', 4) });
        else if (act?.kind === 'streets') cmds.push({ kind: 'road', player: 0, tiles: suggestStreets(world, 0) });
        else if (act?.kind === 'trade') cmds.push({ kind: 'tradeRule', player: 0, good: act.good, import: act.import, export: act.export });
        else if (act?.kind === 'connect') cmds.push({ kind: 'road', player: 0, tiles: suggestRoad(world, 0, world.getBuilding(act.building)!)! });
        else if (act?.kind === 'build') {
          const at = suggestSites(world, 0, act.type as BuildingTypeId)[0];
          if (at) cmds.push({ kind: 'place', player: 0, building: act.type as BuildingTypeId, tx: at[0], ty: at[1] });
        }
      }
      world.step(cmds);
      for (let i = 1; i < 15; i++) world.step();
    }
    const pc = world.city!.players[0]!;
    const g = guide(world, 0);
    const story = `pop ${sumTiers(pc.population)}, tiers ${pc.population}, ₡${Math.round(pc.credits)}, chapter ${g.at} ${g.done}/${g.steps}, now ${JSON.stringify(g.now)}, waiting ${g.waiting.join(' | ')}\n${seen.join('\n')}`;
    if (process.env.STORY) console.log(story);
    assert.ok(pc.powerSupply > 0, `no power: ${story}`);
    assert.ok(sumTiers(pc.population) >= 150, `few people: ${story}`);
    assert.ok(pc.credits > 0, `broke: ${story}`);
  });
}
