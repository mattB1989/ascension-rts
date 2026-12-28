import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attackForce } from '../src/ai/cityBot.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { unsupplied } from '../src/sim/city/military.ts';
import { unlockProblem } from '../src/sim/city/unlocks.ts';
import { suggestSites } from '../src/ai/cityBot.ts';
import { advise } from '../src/ui/advisor.ts';
import { settlersWanted } from '../src/sim/city/economy.ts';
import { capacity, settlers } from '../src/ui/population.ts';

const town = (nations = 0) => createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations, gradual: true });
const says = (w: ReturnType<typeof town>, re: RegExp) => advise(w, 0).some((a) => re.test(a.text));

test('only the workforce counts as jobless', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  pc.population = [200, 0, 0, 0];
  pc.workforce = [100, 0, 0, 0];
  pc.employed = [98, 0, 0, 0];
  pc.jobs = [160, 0, 0, 0];
  assert.ok(!says(world, /out of work/));
  assert.ok(says(world, /62 jobs unfilled/));
  pc.employed = [70, 0, 0, 0];
  assert.ok(says(world, /^30 people are out of work/));
});

test('says why nobody moves in: no jobs, unhappy homes, or full houses', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(20).keys()].map((k) => [world.buildings[0]!.tx + k, world.buildings[0]!.ty + 5] as [number, number]) }]);
  const homes = suggestSites(world, 0, 'house', 5).map(([x, y]) => addCityBuilding(world, 'house', 0, x, y, true));
  for (let i = 0; i < 15; i++) world.step();
  for (const h of homes) Object.assign(h.city!, { residents: 5, happiness: 0.6 });
  pc.population = [25, 0, 0, 0];
  pc.workforce = [12, 0, 0, 0];
  pc.jobs = [6, 0, 0, 0];
  pc.employed = [6, 0, 0, 0];
  assert.equal(settlers(world, 0).stop, 'jobs');
  assert.ok(says(world, /Nobody moves in: no free jobs \(6 of 12 workers idle\)/));
  pc.jobs = [20, 0, 0, 0];
  assert.equal(settlers(world, 0).stop, null);
  for (const h of homes) Object.assign(h.city!, { happiness: 0.2, pollution: 1 });
  assert.equal(settlers(world, 0).stop, 'unhappy');
  assert.match(settlers(world, 0).why, /smoke/);
  for (const h of homes) h.city!.residents = 8;
  assert.equal(settlers(world, 0).stop, 'full');
});

test('storage covering a gap is not a power shortage; a dark building is', () => {
  const world = town();
  const lines = [...Array(30).keys()].map((k) => [world.buildings[0]!.tx + k, world.buildings[0]!.ty + 5] as [number, number]);
  world.step([{ kind: 'road', player: 0, tiles: lines }]);
  for (let k = 0; k < 6; k++) {
    const h = addCityBuilding(world, 'house', 0, ...suggestSites(world, 0, 'house')[0]!, true);
    h.city!.level = k ? 1 : 2; // one terrace: the battery needs a technician
    h.city!.residents = 10;
  }
  const at = suggestSites(world, 0, 'battery_storage')[0]!;
  const cell = addCityBuilding(world, 'battery_storage', 0, ...at, true);
  cell.city!.stored = 1000;
  const heard: string[] = [];
  const run = () => { for (let i = 0; i < 15; i++) world.step(); for (const e of world.events) if (e.kind === 'notify') heard.push(e.text); };
  run();
  const pc = world.city!.players[0]!;
  assert.ok(pc.powerDemand > pc.powerSupply + 0.5, `demand ${pc.powerDemand}`);
  assert.equal(pc.powerDark, 0);
  assert.ok(!says(world, /Power shortage/) && says(world, /stored power/));
  cell.city!.stored = 0;
  run();
  assert.ok(pc.powerDark! > 0.5);
  assert.ok(says(world, /Power shortage/));
});

test('a nation strong enough to attack by its own rule is warned about, not only a hostile one', () => {
  const world = town(1);
  const bot = world.city!.bots.find((b) => b.nation)!;
  const hall = world.buildings.find((b) => b.owner === bot.player)!;
  assert.ok(!says(world, /may attack/));
  for (let i = 0; i < Math.ceil(attackForce(world, bot, 0)); i++) world.spawnUnit('rifleman', bot.player, hall.x + i * 0.3, hall.y + 5);
  assert.ok(says(world, /may attack/));
});

test('troops far from home are reported as out of supply', () => {
  const world = town(1);
  const enemy = world.buildings.find((b) => b.owner === 1)!;
  world.spawnUnit('rifleman', 0, world.buildings[0]!.x, world.buildings[0]!.y + 5);
  assert.equal(unsupplied(world, 0).length, 0);
  world.spawnUnit('rifleman', 0, enemy.x, enemy.y + 6);
  assert.equal(unsupplied(world, 0).length, 1);
  assert.ok(says(world, /out of supply/));
});

test('no stone in the land: cement is not locked for ever behind a quarry', () => {
  const world = town();
  assert.match(unlockProblem(world, 0, 'cement_works')!, /quarry/);
  world.map.regions.forEach((r, i) => { if (world.city!.regionOwner[i + 1] === 0) r.stone = 0; });
  assert.equal(unlockProblem(world, 0, 'cement_works'), null);
});

test('water advice names something that can be built now, and is urgent only for houses that need it to stay', () => {
  const world = town();
  const lines = [...Array(30).keys()].map((k) => [world.buildings[0]!.tx + k, world.buildings[0]!.ty + 5] as [number, number]);
  world.step([{ kind: 'road', player: 0, tiles: lines }]);
  const homes = [...Array(5)].map(() => addCityBuilding(world, 'house', 0, ...suggestSites(world, 0, 'house')[0]!, true));
  const water = () => advise(world, 0).find((a) => a.icon === '💧')!;
  world.city!.players[0]!.population = [24, 0, 0, 0];
  assert.ok(unlockProblem(world, 0, 'pumping_station'), 'still locked at 24 people');
  assert.deepEqual(water().action, { kind: 'build', type: 'water_well' });
  assert.equal(unlockProblem(world, 0, 'water_well'), null);
  assert.ok(water().severity < 3, 'cottages live without it');
  // The tower opens once the well is finished.
  const well = addCityBuilding(world, 'water_well', 0, ...suggestSites(world, 0, 'water_well')[0]!, false);
  assert.equal(water().action, undefined);
  well.complete = true;
  assert.deepEqual(water().action, { kind: 'build', type: 'water_tower' });
  for (const h of homes) h.city!.level = 1;
  assert.equal(water().severity, 3);
});

test('room: places in houses, jobs, and how many people those jobs keep', () => {
  const world = town();
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const house = (done: boolean) => addCityBuilding(world, 'house', 0, ...suggestSites(world, 0, 'house')[0]!, done);
  const homes = [...Array(10)].map(() => house(true));
  house(false);
  const mill = addCityBuilding(world, 'sawmill', 0, ...suggestSites(world, 0, 'sawmill')[0]!, false);
  for (let i = 0; i < 15; i++) world.step();
  const before = capacity(world, 0);
  assert.equal(before.places, 80, 'ten cottages of 8');
  assert.equal(before.placesSoon, 8);
  assert.equal(before.jobsSoon, 6);
  homes[0]!.city!.level = 1;
  assert.equal(capacity(world, 0).places, 88, 'a house holds 16');
  mill.complete = true;
  for (let i = 0; i < 15; i++) world.step();
  const after = capacity(world, 0);
  assert.equal(after.jobs, before.jobs + 6);
  assert.ok(after.jobsFor > before.jobsFor || after.jobsFor === 24);
  // The rule settlers go by: at `jobsFor` people they stop coming, a little below it they still come.
  const pc = world.city!.players[0]!;
  const at = (people: number) => {
    pc.population = [people, 0, 0, 0];
    pc.workforce = [people / 2, 0, 0, 0];
    pc.jobs = [40, 0, 0, 0];
    pc.employed = [Math.min(40, people / 2), 0, 0, 0];
    return settlersWanted(pc);
  };
  at(80);
  const n = capacity(world, 0).jobsFor;
  assert.ok(at(n - 2) && !at(n + 2), `settlers stop at about ${n}`);
});

test('a tower with room but too little water behind it: more pumps, not more towers', () => {
  const world = town();
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: 'house' | 'water_well' | 'water_tower') => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  put('water_well');
  const tower = put('water_tower');
  const homes = [...Array(10)].map(() => put('house'));
  for (const h of homes) Object.assign(h.city!, { level: 3, residents: 30 });
  // 300 people, 200 people's worth of water, a tower for 400.
  for (let i = 0; i < 15 * 12; i++) {
    for (const h of homes) h.city!.residents = 30;
    world.step();
  }
  assert.ok(tower.city!.served > 100 && tower.city!.served <= 200, `served ${tower.city!.served}`);
  assert.match(tower.city!.status, /^Not enough water/);
  const a = advise(world, 0).find((x) => x.icon === '💧')!;
  assert.match(a.why, /pumps give all they can/);
  assert.ok(a.action?.kind === 'build' && ['water_well', 'pumping_station'].includes(a.action.type));
  put('water_well');
  for (let i = 0; i < 15 * 12; i++) {
    for (const h of homes) h.city!.residents = 30;
    world.step();
  }
  assert.equal(tower.city!.status, '');
  assert.ok(homes.every((h) => h.city!.needs.water));
});
