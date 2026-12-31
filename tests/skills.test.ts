import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROAD } from '../src/data/city.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem } from '../src/sim/city/place.ts';
import { updateTrade } from '../src/sim/city/trade.ts';
import { Deposit } from '../src/sim/map.ts';
import type { World } from '../src/sim/world.ts';
import { advise } from '../src/ui/advisor.ts';
import { depositsSeen } from '../src/ui/finder.ts';
import { guide } from '../src/ui/guide.ts';
import { nextTier, skillPath } from '../src/ui/skills.ts';

const town = (): World => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0, gradual: false });
  return world;
};

/** Trade alone, second by second. */
function updateTradeOnce(world: World, i: number): void {
  world.tick = i;
  if (i % 15 === 0) updateTrade(world);
}

/** A finished building somewhere free near the Town Hall. */
function put(world: World, type: Parameters<typeof addCityBuilding>[1]) {
  const hall = world.buildings[0]!;
  for (let d = 7; d < 40; d++) for (let e = -20; e < 20; e++) {
    if (cityPlacementProblem(world, 0, type, hall.tx + e, hall.ty + d) === null) return addCityBuilding(world, type, 0, hall.tx + e, hall.ty + d, true)!;
  }
  throw new Error(`no room for ${type}`);
}

test('engineers: they live in towers, and the first thing houses lack is what to see to', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  assert.equal(nextTier(world, 0), 1);
  assert.equal(skillPath(world, 0, 2).age, 'Digital Age');
  pc.age = 1;
  assert.equal(nextTier(world, 0), 2);
  for (let i = 0; i < 6; i++) Object.assign(put(world, 'house').city!, { level: 2, residents: 24 });
  const homes = world.buildings.filter((b) => b.type === 'house');
  for (const h of homes) for (const n of ['food', 'water', 'power', 'police', 'health', 'school'] as const) h.city!.needs[n] = true;
  pc.made.food = 500;
  const p = skillPath(world, 0, 2);
  assert.deepEqual([p.name, p.home, p.age, p.goal, p.homes], ['Engineers', 'Tower', null, 200, 4]);
  assert.equal(p.first?.need, 'goods');
  // Rich: buy them. Poor: make them.
  assert.equal(p.first?.act?.kind, 'trade');
  pc.credits = 1000;
  assert.equal(skillPath(world, 0, 2).first?.act?.kind, 'build');
  assert.deepEqual(p.rows.filter((r) => !r.ok).map((r) => r.need), ['goods', 'electronics', 'data']);
  assert.ok(advise(world, 0).some((a) => /^Engineers: 0 of 200/.test(a.text) && a.action?.kind === 'panel'));
});

test('in a grown town a building without a road no longer hides all other advice', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  const cut = put(world, 'house');
  assert.deepEqual(guide(world, 0).now?.act, { kind: 'connect', building: cut.id });
  assert.ok(guide(world, 0).now?.step, 'it can be skipped');
  assert.notEqual(guide(world, 0, new Set([guide(world, 0).now!.step!])).now?.act.kind, 'connect');
  // Everything up to the ages passed over.
  const past = new Set<string>();
  pc.age = 1;
  for (let i = 0; i < 40 && guide(world, 0, past).at < 4; i++) past.add(guide(world, 0, past).now?.step ?? '').add(guide(world, 0, past).next[0] ?? '').add('Get 20 technicians').add('Grow to 70 people');
  const g = guide(world, 0, past);
  assert.equal(g.at, 4);
  assert.notEqual(g.now?.act.kind, 'connect');
  const a = advise(world, 0).find((x) => x.action?.kind === 'connect');
  assert.ok(a && /no road/.test(a.text));
});

test('quiet roads only fade; a depot repairs all of them, wherever it stands', () => {
  const world = town();
  const city = world.city!;
  const W = world.map.width;
  const depot = put(world, 'maintenance_depot');
  // A straight road from the depot's edge, away from all traffic.
  const row = depot.ty + depot.def.size[1];
  const way = depot.tx > W / 2 ? -1 : 1;
  const tile = (d: number) => row * W + depot.tx + way * d;
  for (let d = 0; d <= 85; d++) {
    city.road[tile(d)] = 1;
    city.condition[tile(d)] = d === 80 ? 0.1 : 0.705;
  }
  city.roadVersion++;
  depot.complete = false;
  for (let i = 0; i < 15 * 30; i++) world.step();
  assert.ok(Math.abs(city.condition[tile(50)]! - ROAD.ageFloor) < 1e-6);
  assert.ok(Math.abs(city.condition[tile(80)]! - 0.1) < 1e-6, 'age does not take a broken road further down');
  depot.complete = true;
  const homes = [3, 6, 9, 12].map((d) => addCityBuilding(world, 'house', 0, depot.tx + way * d, row + 1, true)!);
  for (let i = 0; i < 15 * 60; i++) {
    for (const h of homes) h.city!.residents = 8;
    world.step();
  }
  assert.ok(city.condition[tile(80)]! > 0.6, `repaired to ${city.condition[tile(80)]}, ${depot.city!.status}, ${depot.city!.workers} workers`);
});

test('imports go to a warehouse when the Town Hall is full', () => {
  const world = town();
  const pc = world.city!.players[0]!;
  const hall = world.buildings.find((b) => b.type === 'town_hall')!;
  hall.city!.access = 0;
  hall.city!.stock = { stone: hall.def.econ!.storage! };
  pc.trade.goods = { import: 100, export: -1 };
  const buy = () => { for (let i = 0; i < 15 * 12; i++) updateTradeOnce(world, i); };
  buy();
  assert.equal(pc.stockpile.goods ?? 0, 0);
  const store = put(world, 'warehouse');
  store.city!.access = hall.city!.access;
  buy();
  assert.ok((store.city!.stock.goods ?? 0) > 0);
  assert.equal(store.city!.stock.goods, pc.stockpile.goods);
});

test('free deposits: only those explored and not built on, the nearest first', () => {
  const world = town();
  const p = world.players[0]!;
  p.explored.fill(0);
  assert.equal(depositsSeen(world, 0, Deposit.Ore).length, 0);
  p.explored.fill(1);
  const all = depositsSeen(world, 0, Deposit.Ore);
  assert.ok(all.length > 1);
  const hall = world.buildings.find((b) => b.type === 'town_hall')!;
  const d = all.map((x) => Math.hypot(x.x - hall.x, x.y - hall.y));
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
});
