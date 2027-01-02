import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, stockUp } from '../src/sim/city/place.ts';
import { BottleneckWatch } from '../src/ui/bottlenecks.ts';
import { curveSvg } from '../src/ui/curves.ts';
import { flow } from '../src/ui/flows.ts';
import { arrows, chainOf, fleet, hubReport, linkNote, piles } from '../src/ui/transport.ts';

function town() {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations: 0 });
  const hall = world.buildings[0]!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId, done = true) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, done);
  const pc = world.city!.players[0]!;
  const run = (s: number) => { for (let i = 0; i < s * 15; i++) world.step(); };
  return { world, hall, put, pc, run };
}

test('a pin shows a tick soon after its cause is gone and then goes, without waiting for the average', () => {
  const { world, put } = town();
  const mill = put('sawmill');
  const watch = new BottleneckWatch();
  const wait = (s: number) => {
    let out = watch.update(world, 0);
    for (let i = 0; i < s; i++) {
      world.tick += 15;
      out = watch.update(world, 0);
    }
    return out;
  };
  mill.city!.status = 'No power';
  assert.equal(wait(120)[0]!.easing, false);
  mill.city!.status = '';
  assert.equal(wait(5)[0]!.easing, true);
  assert.deepEqual(wait(5), []);
  mill.city!.status = 'No power';
  assert.deepEqual(wait(5), [], 'and has to last before it is marked again');
});

test('what is being built counts towards what a good is heading for, until it is measured', () => {
  const { world, put, pc } = town();
  pc.stockpile = { crops: 50 };
  pc.used = { crops: 20 };
  assert.equal(flow(world, 0, 'crops').soon, null);
  const farm = put('farm', false);
  const f = flow(world, 0, 'crops');
  const r = farm.def.econ!.recipe!;
  const adds = (r.out.crops! * 60 * farm.city!.yield) / r.seconds;
  assert.equal(f.tone, 'down');
  assert.ok(Math.abs(f.soon!.made - adds) < 1e-6);
  farm.complete = true;
  farm.city!.doneAt = world.time;
  assert.ok(Math.abs(flow(world, 0, 'crops').soon!.made - adds) < 1e-6, 'just finished: not in the averages yet');
  farm.city!.doneAt = world.time - 1000;
  assert.equal(flow(world, 0, 'crops').soon, null);
});

test('a hoped-for end is drawn as a dashed line inside the chart', () => {
  const chart = { years: [1, 2, 3], curves: [{ name: 'Made', color: '#fff', values: [1, 2, 3], hope: 30 }] };
  const svg = curveSvg(chart as Parameters<typeof curveSvg>[0]);
  assert.match(svg, /class="hope"/);
  assert.match(svg, /once built/);
  assert.match(svg, /⇢ 30/);
});

test('the chain behind a building goes down to the link at fault', () => {
  const { world, put, run } = town();
  put('market');
  run(2);
  let c = chainOf(world, 0, 'market');
  assert.equal(c[0]!.def.id, 'market');
  const missing = c.find((n) => n.state === 'missing')!;
  assert.ok(missing.culprit && missing.build, 'a maker you lack');
  assert.equal(c[0]!.culprit, false, 'not the shop itself');
  const plant = put('food_plant');
  const farm = put('farm');
  run(2);
  farm.city!.status = 'No workers';
  plant.city!.status = 'Needs crops';
  c = chainOf(world, 0, 'market');
  const at = (id: string) => c.find((n) => n.def.id === id)!;
  assert.deepEqual([at('farm').culprit, at('food_plant').culprit, at('market').culprit], [true, false, false]);
  assert.deepEqual([at('market').depth, at('food_plant').depth, at('farm').depth], [0, 1, 2]);
});

test('goods on the move make arrows, goods lying about make piles, and a full maker asks for a truck', () => {
  const { world, hall, put, run } = town();
  const market = put('market');
  stockUp(hall, { food: 300 });
  run(40);
  const a = arrows(world, 0);
  assert.ok(a.some((w) => w.good === 'food' && w.x1 === hall.x && w.x2 === market.x && w.rate > 1));
  assert.deepEqual(arrows(world, 0, new Set(['steel'])), []);
  assert.ok(piles(world, 0).find((p) => p.building === hall.id)!.bars.some((b) => b.good === 'food'));
  const mill = put('sawmill');
  mill.city!.stock = { lumber: 40 };
  mill.city!.trucksOut = 1;
  assert.ok(piles(world, 0).find((p) => p.building === mill.id)!.stuck);
  const w = fleet(world, 0).waiting.find((x) => x.building === mill.id)!;
  assert.ok(w.helps);
  assert.match(w.why, /only truck/);
});

test('a lone station says it needs a second one, and an office out of reach says what would link it', () => {
  const { world, hall } = town();
  const street = hall.ty + 5;
  const tiles = [...Array(12).keys()].map((k) => [hall.tx + k, street + 4] as [number, number]);
  world.city!.players[0]!.credits = 1e5;
  world.step([{ kind: 'rail', player: 0, tiles }]);
  const s = addCityBuilding(world, 'rail_station', 0, hall.tx + 2, street + 1, true);
  s.city!.workers = 5;
  world.step();
  const r = hubReport(world, s);
  assert.equal(r.ok, false);
  assert.match(r.text, /only Rail Station|Not on any track/);
  const far = world.map.regions.find((x) => world.city!.regionOwner[x.id] === -1 && x.siteX >= 0)!;
  const l = linkNote(world, 0, 'regional_office', far.siteX, far.siteY)!;
  assert.equal(l.ok, false);
  assert.equal(linkNote(world, 0, 'house', far.siteX, far.siteY), null);
});
