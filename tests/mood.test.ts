import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { advise } from '../src/ui/advisor.ts';
import { flow } from '../src/ui/flows.ts';
import { MoodAverage, moodCauses } from '../src/ui/mood.ts';
import { conditionColor } from '../src/ui/overlays.ts';
import { roadWear, upkeepText } from '../src/ui/roadWear.ts';

function town(road = 30) {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(road).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  return { world, put, pc: world.city!.players[0]! };
}

test('the causes of unhappiness add up to the happiness the game shows', () => {
  const { world, put, pc } = town();
  const homes = [0, 1, 2, 3].map(() => put('house'));
  homes.forEach((h, i) => Object.assign(h.city!, { level: i % 2, residents: 8 + i * 2 }));
  put('farm'); // Work for them: with nobody employed the worst houses hit 0%, where the game stops counting.
  put('sawmill');
  pc.taxRate = 1.05;
  pc.weariness = 0.02;
  for (let i = 0; i < 45; i++) world.step();
  const m = moodCauses(world, 0);
  const sum = m.best + m.causes.reduce((t, c) => t + c.points, 0);
  assert.ok(homes.every((h) => h.city!.happiness > 0));
  assert.ok(Math.abs(sum - pc.happiness * 100) < 1.5, `${sum.toFixed(1)} against ${(pc.happiness * 100).toFixed(1)}`);
  assert.ok(Math.abs(m.happiness - pc.happiness * 100) < 1.5);
  const cause = (id: string) => m.causes.find((c) => c.id === id);
  assert.ok(Math.abs(cause('tax')!.points + 3) < 0.01);
  assert.equal(cause('war')!.houses, 0, 'the whole nation');
  assert.equal(cause('water')!.overlay, 'water');
  assert.ok(cause('water')!.houses > 0 && cause('water')!.at);
  assert.ok(m.causes.every((c, i) => !i || c.points >= m.causes[i - 1]!.points), 'worst first');
});

test('too little road upkeep is reported, with a depot, or workers, as the answer', () => {
  const { world, put } = town(40);
  const city = world.city!;
  const hall = world.buildings[0]!;
  assert.equal(roadWear(world, 0).lacks, null, 'a few streets need no depot');
  world.step([{ kind: 'road', player: 0, tiles: [...Array(40).keys()].map((k) => [hall.tx + k, hall.ty + 9] as [number, number]) }]);
  delete world.city!.players[0]!.roadTiles;
  for (let i = 0; i < city.road.length; i++) if (city.road[i]) city.condition[i] = 0.2;
  const r = roadWear(world, 0);
  assert.equal(r.lacks, 'depots');
  assert.equal(upkeepText(r), 'Road upkeep 0%: 0 depots, you need 1');
  assert.ok(Math.abs(r.speed - 0.56) < 0.01);
  const a = advise(world, 0).find((x) => x.icon === '🛣')!;
  assert.ok(a.action?.kind === 'build' && a.action.type === 'maintenance_depot');
  const depot = put('maintenance_depot');
  depot.complete = false;
  assert.equal(roadWear(world, 0).lacks, null, 'one is on its way');
  depot.complete = true;
  assert.equal(roadWear(world, 0).lacks, 'workers');
  depot.city!.workers = 6;
  assert.equal(roadWear(world, 0).lacks, null);
});

test('the road map goes from red to green', () => {
  const [red, amber, green] = [conditionColor(0.2), conditionColor(0.5), conditionColor(1)];
  assert.ok(red[1] < amber[1] && amber[0] > 200 && green[0] < 100);
});

test('hungry homes count: food is short, not in balance, and the mood does not jump with every truck', () => {
  const { world, put, pc } = town();
  const homes = [0, 1, 2, 3].map(() => put('house'));
  for (const h of homes) h.city!.residents = 100;
  put('food_plant');
  // All that is made is eaten, and it is half of what they want.
  Object.assign(pc, { made: { food: 40 }, used: { food: 40 }, stockpile: { food: 15 } });
  const f = flow(world, 0, 'food');
  assert.deepEqual([f.used, f.need, f.tone], [40, 80, 'down']);
  const avg = new MoodAverage();
  let mood = avg.update(world, 0);
  for (let s = 0; s < 80; s++) {
    world.tick += 15;
    for (const h of homes) h.city!.needs.food = s % 20 < 10;
    mood = avg.update(world, 0);
  }
  const [fed, hungry] = [true, false].map((food) => {
    for (const h of homes) h.city!.needs.food = food;
    return moodCauses(world, 0).happiness;
  });
  assert.ok(Math.abs(mood.happiness - (fed! + hungry!) / 2) < 3, `${mood.happiness} between ${hungry} and ${fed}`);
  assert.ok(Math.abs(mood.causes.find((c) => c.id === 'food')!.share! - 0.5) < 0.05);
});
