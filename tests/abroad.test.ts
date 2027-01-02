import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { atWar } from '../src/sim/city/military.ts';
import { addCityBuilding, cityPlacementProblem, landYield } from '../src/sim/city/place.ts';
import { roadAllowed } from '../src/sim/city/roads.ts';
import { changeOpinion, hasTreaty, opinionOf, type TreatyKind } from '../src/sim/city/treaties.ts';

/** Need no power. */
const DIGS: BuildingTypeId[] = ['quarry', 'oil_well'];

/** A game with a neighbour (nation or city-state) whose land has a deposit: where a mine could go there. */
function abroad(role: 'nation' | 'cityState') {
  for (const seed of [7, 3, 11, 5, 9, 21]) {
    const world = createCity({ seed, size: 256, biome: 'temperate', cityStates: 2, nations: 2 });
    const city = world.city!;
    city.bots.length = 0;
    city.players[0]!.credits = 100000;
    for (const them of world.players.filter((p) => p.role === role)) {
      changeOpinion(world, them.id, 0, 90);
      for (const type of DIGS) for (let y = 0; y < 250; y++) for (let x = 0; x < 250; x++) {
        if (city.regionOwner[world.map.region[y * 256 + x]!] !== them.id) continue;
        const why = cityPlacementProblem(world, 0, type, x, y);
        if (!why?.startsWith('Belongs to') || landYield(world.map, BUILDINGS[type], x, y).yield < 0.8) continue;
        const sign = (treaty: TreatyKind, target = them.id) => world.step([{ kind: 'proposeTreaty', player: 0, target, treaty }]);
        sign('mining');
        if (cityPlacementProblem(world, 0, type, x, y) === null) return { world, city, them, type, x, y, sign };
        world.step([{ kind: 'cancelTreaty', player: 0, target: them.id, treaty: 'mining' }]);
        changeOpinion(world, them.id, 0, 90);
      }
    }
  }
  throw new Error(`no deposit in a ${role}'s land`);
}

for (const role of ['nation', 'cityState'] as const) {
  test(`mining rights from a ${role}: a mine on its land, a royalty for it, and it stops when the treaty ends`, () => {
    const { world, city, them, type, x, y } = abroad(role);
    const region = world.map.region[y * 256 + x]!;
    assert.ok(roadAllowed(world, 0, region));
    assert.equal(cityPlacementProblem(world, 0, 'house', x, y), 'Not your territory', 'only mines and stops');
    const mine = addCityBuilding(world, type, 0, x, y, true);
    world.step([{ kind: 'road', player: 0, tiles: [...Array(12).keys()].map((k) => [x - 4 + k, y + mine.h] as [number, number]) }]);
    for (const [dx, dy] of [[-4, 1], [-2, 1], [4, 1], [6, 1]]) addCityBuilding(world, 'house', 0, x + dx!, y + mine.h + dy!, true).city!.residents = 8;
    const paid = () => city.players[0]!.year.imports;
    const opinion = opinionOf(world, them.id, 0);
    for (let i = 0; i < 60 * 15; i++) {
      for (const h of world.buildings) if (h.owner === 0 && h.type === 'house') h.city!.residents = 8;
      world.step();
    }
    assert.ok(Object.values(mine.city!.stock).some((n) => n! > 0), mine.city!.status);
    assert.ok(paid() > 0, 'they are paid');
    assert.ok(opinionOf(world, them.id, 0) > opinion - 2);
    world.step([{ kind: 'cancelTreaty', player: 0, target: them.id, treaty: 'mining' }]);
    // (Not the flood that chance may have sent.)
    mine.city!.sabotagedUntil = 0;
    for (let i = 0; i < 30; i++) world.step();
    assert.match(mine.city!.status, /No mining rights/);
    assert.equal(mine.owner, 0);
  });
}

test('war: what you built on their land is theirs', () => {
  const { world, them, type, x, y } = abroad('nation');
  const mine = addCityBuilding(world, type, 0, x, y, true);
  world.step([{ kind: 'declareWar', player: 0, target: them.id }]);
  assert.equal(mine.owner, them.id);
  assert.ok(!hasTreaty(world, 0, them.id, 'mining'));
});

test('an alliance: no attack on each other, and whoever attacks one is at war with both', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 1, nations: 2 });
  world.city!.bots.length = 0;
  const sign = (target: number) => world.step([{ kind: 'proposeTreaty', player: 0, target, treaty: 'alliance' }]);
  sign(1);
  assert.ok(!hasTreaty(world, 0, 1, 'alliance'), 'not before they like you');
  changeOpinion(world, 1, 0, 60);
  sign(1);
  assert.ok(hasTreaty(world, 0, 1, 'alliance'));
  world.step([{ kind: 'declareWar', player: 0, target: 1 }]);
  assert.ok(!atWar(world, 0, 1));
  world.step([{ kind: 'declareWar', player: 2, target: 0 }]);
  assert.ok(atWar(world, 2, 0));
  assert.ok(atWar(world, 1, 2), 'your ally joins');
  assert.ok(!atWar(world, 0, 1));
});
