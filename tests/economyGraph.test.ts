import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import { BUILDINGS, type BuildingTypeId } from '../src/data/buildings.ts';
import type { BuildingDef } from '../src/data/types.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { flow } from '../src/ui/flows.ts';
import { CARD, economyGraph } from '../src/ui/economyGraph.ts';

function town() {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  const pc = world.city!.players[0]!;
  const graph = () => {
    const g = economyGraph(world, 0, []);
    const node = (id: string) => g.nodes.find((n) => n.id === id);
    const link = (a: string, b: string) => g.links.find((l) => l.from === a && l.to === b);
    return { ...g, node, link };
  };
  return { world, put, pc, graph };
}

test('goods flow from raw materials through industry and shops to homes, with what is short or piling up', () => {
  const { put, pc, graph } = town();
  for (const t of ['farm', 'fishing_harbour', 'food_plant', 'market', 'house'] as const) put(t).city!.workers = 8;
  pc.stockpile = { crops: 200, food: 10 };
  pc.made = { crops: 24, food: 20 };
  pc.used = { crops: 8, food: 32 };
  const g = graph();
  assert.deepEqual(['farm', 'food_plant', 'market', 'homes'].map((id) => g.node(id)!.sector), ['primary', 'secondary', 'tertiary', 'people']);
  assert.equal(g.link('farm', 'food_plant')!.state, 'up');
  assert.equal(g.link('farm', 'food_plant')!.rate, 8);
  assert.equal(g.link('food_plant', 'market')!.state, 'down');
  // Both kinds of food maker reach the shops, and together make up all the food.
  const eaten = g.link('food_plant', 'market')!.rate + g.link('fishing_harbour', 'market')!.rate;
  pc.population = [80, 0, 0, 0];
  const busy = graph();
  assert.equal(eaten, 0, 'nobody lives here yet');
  assert.ok(Math.abs(busy.link('food_plant', 'market')!.rate + busy.link('fishing_harbour', 'market')!.rate - 32) < 1e-6);
});

test('one colour for each good: red short, green in balance or evened out by trade, blue too much', () => {
  const { world, pc } = town();
  const tone = (made: number, used: number, stock: number) => {
    Object.assign(pc, { made: { oil: made }, used: { oil: used }, stockpile: { oil: stock } });
    return flow(world, 0, 'oil').tone;
  };
  assert.deepEqual([tone(4, 10, 30), tone(10, 10, 30), tone(20, 10, 30), tone(0, 0, 30)], ['down', 'fit', 'up', 'idle']);
  pc.trade = { oil: { import: 40, export: 60 } };
  assert.deepEqual([tone(4, 10, 30), tone(20, 10, 70)], ['fit', 'fit']);
  assert.deepEqual([tone(4, 10, 5), tone(20, 10, 200)], ['down', 'up'], 'trade that does not keep up');
});

test('links you lack are shown as missing buildings, and imports stand in for a maker', () => {
  const { put, pc, graph } = town();
  put('power_plant');
  put('farm');
  pc.made = { crops: 12 };
  let g = graph();
  assert.equal(g.node('oil_well')!.health, 'missing');
  assert.equal(g.node('oil_well')!.build, 'oil_well');
  assert.equal(g.node('food_plant')!.health, 'missing');
  assert.equal(g.link('oil_well', 'power')!.state, 'down');
  pc.trade = { oil: { import: 40, export: -1 }, crops: { import: 0, export: 20 } };
  g = graph();
  assert.equal(g.node('oil_well'), undefined);
  assert.equal(g.node('food_plant'), undefined);
  assert.ok(g.link('imports', 'power') && g.link('farm', 'exports'));
});

test('building materials that pile up unused are pointed out, until they are sold', () => {
  const { put, pc, graph } = town();
  put('sawmill').city!.workers = 6;
  pc.stockpile = { lumber: 300 };
  pc.made = { lumber: 28 };
  assert.match(graph().node('sawmill')!.note, /more lumber than you use/);
  pc.trade = { lumber: { import: 0, export: 100 } };
  assert.equal(graph().node('sawmill')!.health, 'ok');
});

test('a full late economy lays out without overlapping cards or lines through them', () => {
  const { world, pc, graph } = town();
  pc.age = 3;
  const known = (Object.keys(BUILDINGS) as BuildingTypeId[]).filter((t) => (BUILDINGS[t] as BuildingDef).econ?.recipe || (BUILDINGS[t] as BuildingDef).econ?.service);
  known.forEach((t, i) => addCityBuilding(world, t, 0, 10 + (i % 6) * 8, 10 + Math.floor(i / 6) * 8, true));
  const g = graph();
  assert.ok(g.nodes.length > 20);
  for (const a of g.nodes) {
    for (const b of g.nodes) if (a !== b && a.x === b.x) assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} over ${b.id}`);
    assert.ok(a.x >= 0 && a.x + CARD <= g.width && a.y + a.h <= g.height, `${a.id} outside`);
    for (const l of g.links) for (const [x, y] of l.path.slice(1, -1)) assert.ok(x < a.x || x > a.x + CARD || y < a.y || y > a.y + a.h, `${l.from}→${l.to} behind ${a.id}`);
  }
  for (const l of g.links) for (let i = 1; i < l.path.length; i++) assert.ok(l.path[i]![0] > l.path[i - 1]![0], `${l.from}→${l.to} runs back`);
});
