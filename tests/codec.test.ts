import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCity } from '../src/sim/city/index.ts';
import { decode, encode } from '../src/sim/codec.ts';
import { revive, snapshot, type SaveFile } from '../src/sim/save.ts';

test('a running game survives being sent as text, and plays on the same', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', nations: 1, gradual: true });
  for (let i = 0; i < 15 * 60; i++) world.step();
  const copy = revive(decode(encode(snapshot(world, 'x'))) as SaveFile);
  assert.deepEqual(copy.city!.players, world.city!.players);
  assert.equal(copy.city!.bots[0]!.maxPop, world.city!.bots[0]!.maxPop, 'infinities');
  for (let i = 0; i < 15 * 120; i++) {
    world.step();
    copy.step();
  }
  assert.equal(copy.buildings.length, world.buildings.length);
  assert.deepEqual(copy.city!.players, world.city!.players);
  assert.equal(copy.rng.next(), world.rng.next());
});

test('shared arrays stay shared; maps, sets and odd numbers come through', () => {
  const a = new Float32Array([1.5, Infinity]);
  const back = decode(encode({ a, b: a, m: new Map([[1, { x: -Infinity }]]), s: new Set(['q']), n: [null, NaN, [2]] })) as { a: unknown; b: unknown; m: Map<number, unknown>; s: Set<string>; n: unknown[] };
  assert.equal(back.a, back.b);
  assert.deepEqual(back.a, a);
  assert.deepEqual(back.m.get(1), { x: -Infinity });
  assert.ok(back.s.has('q'));
  assert.deepEqual(back.n, [null, NaN, [2]]);
});
