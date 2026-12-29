import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggestSites } from '../src/ai/cityBot.ts';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { storageSpace } from '../src/sim/city/logistics.ts';
import { addCityBuilding } from '../src/sim/city/place.ts';
import { TREND_EVERY, TREND_KEEP } from '../src/sim/city/trends.ts';
import { revive, snapshot } from '../src/sim/save.ts';
import { goodPage, jobsAnswer, moneyAnswer, peopleAnswer, powerAnswer, storageAnswer } from '../src/ui/answers.ts';
import { curveSvg, niceTop, readCurve, recent, smooth, type CurveChart } from '../src/ui/curves.ts';
import { computeOverlay } from '../src/ui/overlays.ts';

function town(nations = 0) {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations });
  const hall = world.buildings.find((b) => b.owner === 0 && b.type === 'town_hall')!;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(30).keys()].map((k) => [hall.tx + k, hall.ty + 5] as [number, number]) }]);
  const put = (type: BuildingTypeId) => addCityBuilding(world, type, 0, ...suggestSites(world, 0, type)[0]!, true);
  const run = (seconds: number) => { for (let i = 0; i < seconds * 15; i++) world.step(); };
  return { world, hall, put, run, pc: world.city!.players[0]! };
}

test('the recent past is noted for you, not for AI nations, kept to ten years, and saved', () => {
  const { world, put, run, pc } = town(1);
  put('house').city!.residents = 8;
  run(31);
  const pts = pc.trends!.points;
  assert.equal(pts.length, 6);
  assert.ok(pts.every((p, i) => !i || Math.abs(p.t - pts[i - 1]!.t - TREND_EVERY) < 0.1));
  assert.equal(world.city!.players[1]!.trends, undefined);
  const last = pts[pts.length - 1]!;
  assert.ok(pts[0]!.earned > 0, 'not from zero');
  assert.ok(last.places >= 8 && last.goods.lumber![2] > 0, 'the start stock lies in the Town Hall');
  pts.splice(0, pts.length, ...Array.from({ length: TREND_KEEP }, () => ({ ...last })));
  run(5);
  assert.equal(pts.length, TREND_KEEP);
  assert.equal(revive(structuredClone(snapshot(world, 'x'))).city!.players[0]!.trends!.points.length, TREND_KEEP);
});

test('income and costs between two notes add up, over the new year too', () => {
  const { world, put, run, pc } = town();
  put('house').city!.residents = 8;
  put('police_station');
  run(118);
  const had = pc.trends!.points.length;
  const before = { t: pc.trends!.earned, s: pc.trends!.spent };
  run(10);
  assert.ok(world.time > 120);
  const fresh = pc.trends!.points.slice(had);
  const sum = (k: 'earned' | 'spent') => fresh.reduce((t, p) => t + p[k], 0);
  assert.ok(Math.abs(sum('earned') - (pc.lastYear.taxes + pc.lastYear.trade - before.t + pc.trends!.earned)) < 1e-6);
  assert.ok(Math.abs(sum('spent') - (pc.lastYear.upkeep + pc.lastYear.roads - before.s + pc.trends!.spent)) < 1e-6);
  assert.ok(fresh.every((p) => p.earned >= 0 && p.spent > 0));
});

test('a good that is short says to stop selling it, how many makers to add, and what they need', () => {
  const { world, put, pc } = town();
  put('food_plant').city!.workers = 8;
  Object.assign(pc, { made: { food: 16, crops: 12 }, used: { food: 60, crops: 12 }, stockpile: { food: 25 }, trade: { food: { import: 0, export: 20 } } });
  const p = goodPage(world, 0, 'food');
  assert.equal(p.tone, 'down');
  assert.deepEqual(p.hints[0]!.act, { kind: 'trade', good: 'food', import: 0, export: -1 });
  assert.ok(p.hints.some((h) => h.act?.kind === 'build' && h.act.type === 'food_plant' && /about 3 more/.test(h.text)));
  assert.ok(p.hints.some((h) => h.act?.kind === 'panel' && h.act.panel === 'good:crops'));
  assert.ok(p.hints.some((h) => h.act?.kind === 'trade' && h.act.import === 100));
});

test('a factory that stands still for want of a good makes that good short, though none is used', () => {
  const { world, put } = town();
  put('steel_mill').city!.status = 'Needs iron ore';
  const p = goodPage(world, 0, 'ore');
  assert.equal(p.tone, 'down');
  assert.match(p.title, /Steel Mill stands still/);
  assert.ok(p.hints.some((h) => h.act?.kind === 'build' && h.act.type === 'iron_mine'));
});

test('selling is not suggested for what you import', () => {
  const { world, pc } = town();
  Object.assign(pc, { made: { oil: 60 }, used: { oil: 10 }, stockpile: { oil: 200 }, trade: { oil: { import: 100, export: -1 } } });
  const hints = goodPage(world, 0, 'oil').hints;
  assert.ok(hints.some((h) => h.act?.kind === 'trade' && h.act.import === 0 && h.act.export === -1));
  assert.ok(!hints.some((h) => h.act?.kind === 'trade' && h.act.export >= 0));
});

test('a Warehouse is suggested when the stores are full, and only then; it gets things moving', () => {
  const { world, hall, put } = town();
  const has = () => storageAnswer(world, 0).hints.some((h) => h.act?.kind === 'build' && h.act.type === 'warehouse');
  assert.equal(has(), false);
  hall.city!.stock.concrete = (hall.city!.stock.concrete ?? 0) + storageSpace(hall);
  assert.equal(storageAnswer(world, 0).tone, 'down');
  assert.ok(has());
  assert.ok(goodPage(world, 0, 'lumber').hints.some((h) => h.act?.kind === 'panel' && h.act.panel === 'goods'));
  put('warehouse');
  assert.equal(storageAnswer(world, 0).tone, 'fit');
});

test('jobs, people, power and money say what is wrong and offer the way out', () => {
  const { world, put, pc } = town();
  for (let i = 0; i < 3; i++) Object.assign(put('house').city!, { residents: 6 });
  Object.assign(pc, { population: [100, 0, 0, 0], workforce: [50, 0, 0, 0], employed: [20, 0, 0, 0], jobs: [20, 0, 0, 0] });
  assert.equal(jobsAnswer(world, 0).tone, 'up');
  assert.equal(jobsAnswer(world, 0).hints[0]!.act!.kind, 'build');
  assert.match(peopleAnswer(world, 0).title, /no work/);
  Object.assign(pc, { employed: [50, 0, 0, 0], jobs: [90, 0, 0, 0] });
  assert.match(jobsAnswer(world, 0).title, /40 jobs unfilled/);
  Object.assign(pc, { powerSupply: 10, powerDemand: 30, powerDark: 20 });
  assert.equal(powerAnswer(world, 0).tone, 'down');
  Object.assign(pc, { powerSupply: 40, powerDark: 5 });
  assert.match(powerAnswer(world, 0).text, /not on their roads/);
  pc.credits = 1000;
  Object.assign(pc.lastYear, { taxes: 1000, upkeep: 1500 });
  const m = moneyAnswer(world, 0);
  assert.match(m.title, /lose ₡500 a year/);
  assert.match(m.text, /about 2 years/);
  pc.lastYear.taxes = 4000;
  assert.equal(moneyAnswer(world, 0).tone, 'fit');
});

test('curves: round scale, minute mean, the last years only, and the value under the pointer', () => {
  assert.deepEqual([niceTop(0), niceTop(7), niceTop(105), niceTop(2100)], [1, 8, 150, 3000]);
  assert.deepEqual(smooth([0, 4, 8], 2), [0, 2, 6]);
  const chart: CurveChart = { id: 'c', years: [1960, 1960.5, 1961], gap: true, unit: 'MW', curves: [{ name: 'Made', color: '#fff', values: [0, 5, 10] }, { name: 'Needed', color: '#000', values: [10, 5, 0] }] };
  const svg = curveSvg(chart);
  assert.ok(svg.includes('gap-up') && svg.includes('gap-down') && !svg.includes('NaN'));
  assert.equal(readCurve(chart, 0)!.text, 'Jan 1960: made 0 MW, needed 10 MW');
  assert.match(readCurve(chart, 1)!.text, /^Jan 1961: made 10/);
  assert.match(curveSvg({ ...chart, years: [1960] }), /appears in a few seconds/);
  const at = (t: number) => ({ t }) as Parameters<typeof recent>[0][number];
  assert.equal(recent([at(0), at(100), at(500), at(700)], 2).length, 2);
});

test('the jobs and goods maps tint your workplaces, and what makes and uses a good', () => {
  const { world, put } = town();
  Object.assign(put('sawmill').city!, { workers: 0, status: '' });
  Object.assign(put('logging_camp').city!, { status: 'No workers' });
  assert.equal(computeOverlay(world, 'work', 0).marks.length, 2);
  const colors = (g: 'timber' | 'ore') => computeOverlay(world, 'goods', 0, g).marks.map((m) => m.color.toString(16));
  assert.deepEqual(new Set(colors('timber')), new Set(['ebeef2', '9085e9', 'eb3c32']));
  assert.deepEqual(colors('ore'), ['ebeef2'], 'only the Town Hall, a store');
});
