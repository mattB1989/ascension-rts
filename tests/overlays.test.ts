import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCity } from '../src/sim/city/index.ts';
import { cityPlacementProblem, placeCityBuilding } from '../src/sim/city/place.ts';
import { Deposit } from '../src/sim/map.ts';
import { overlayFor, siteOverlay } from '../src/ui/overlays.ts';

test('the site overlay is offered where the land matters, except for trade ports (too slow to map)', () => {
  for (const t of ['quarry', 'iron_mine', 'farm', 'logging_camp', 'fishing_harbour']) assert.equal(overlayFor(t), 'site');
  assert.notEqual(overlayFor('trade_port'), 'site');
});

test('the site overlay marks land a quarry can use, and follows what is built', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate' });
  const { map } = world;
  const W = map.width;
  const lit = (o: ReturnType<typeof siteOverlay>, i: number) => o.tiles[i * 4 + 3] === 200 && o.tiles[i * 4 + 2]! < 200;
  const before = siteOverlay(world, 'quarry', 0);
  assert.ok(before.spots > 0);

  // Every lit tile is covered by some position the sim accepts.
  let spot: [number, number] | null = null;
  for (let i = 0; i < W * map.height; i++) {
    if (!lit(before, i)) continue;
    const tx = i % W;
    const ty = (i - tx) / W;
    let ok = false;
    for (let y = ty - 2; y <= ty; y++) for (let x = tx - 2; x <= tx; x++) if (cityPlacementProblem(world, 0, 'quarry', x, y) === null) {
      ok = true;
      spot ??= [x, y];
    }
    assert.ok(ok, `tile ${tx},${ty} is lit but no quarry fits over it`);
  }

  // Stone outside our land is pointed out in blue, not offered as a place to build.
  const away = map.deposit.findIndex((d, i) => d === Deposit.Stone && world.city!.regionOwner[map.region[i]!] !== 0);
  assert.ok(away >= 0 && !lit(before, away) && before.tiles[away * 4 + 2] === 255);

  assert.equal(typeof placeCityBuilding(world, 0, 'quarry', ...spot!), 'object');
  const after = siteOverlay(world, 'quarry', 0);
  assert.ok(after.spots < before.spots);
  assert.ok(!lit(after, spot![1] * W + spot![0]), 'a taken spot is no longer lit');
});
