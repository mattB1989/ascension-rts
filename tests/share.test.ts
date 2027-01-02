import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCity } from '../src/sim/city/index.ts';
import { encode } from '../src/sim/codec.ts';
import { pack, unpack } from '../src/sim/pack.ts';
import { revive, snapshot, type SaveFile } from '../src/sim/save.ts';
import { saveServer } from '../tools/saves.ts';

test('a packed game plays on exactly as the one it was made from', () => {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate' });
  for (let i = 0; i < 300; i++) world.step();
  const back = revive(unpack(pack(snapshot(world, 'x'))) as SaveFile);
  for (let i = 0; i < 300; i++) {
    world.step();
    back.step();
  }
  assert.equal(encode(snapshot(back, 'x').world), encode(snapshot(world, 'x').world));
  assert.throws(() => unpack(new Uint8Array(20)), /not an Ascension save/);
});

test('the save server keeps and returns saves, for your own pages only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'saves-'));
  const server = saveServer({ dir, origins: ['https://me.github.io'] });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  try {
    const origin = 'https://me.github.io';
    const put = await fetch(`${base}/saves/tab-auto?name=Rivers&device=Tablet&slot=auto`, { method: 'PUT', body: new Uint8Array([1, 2, 3]), headers: { origin } });
    assert.equal(put.status, 204);
    assert.equal(put.headers.get('access-control-allow-origin'), origin);
    const list = await (await fetch(`${base}/saves`)).json() as Array<Record<string, unknown>>;
    assert.deepEqual(list.map((s) => [s.id, s.name, s.device, s.slot, s.size]), [['tab-auto', 'Rivers', 'Tablet', 'auto', 3]]);
    assert.deepEqual([...new Uint8Array(await (await fetch(`${base}/saves/tab-auto`)).arrayBuffer())], [1, 2, 3]);
    assert.equal((await fetch(`${base}/saves`, { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(`${base}/saves/..%2Fx`, { method: 'PUT', body: 'x' })).status, 400);
    const asHost = (host: string) => new Promise<number>((done) => request({ port, host: '127.0.0.1', path: '/saves', headers: { host } }, (r) => { r.resume(); done(r.statusCode!); }).end());
    assert.equal(await asHost('evil.example'), 403);
    assert.equal(await asHost('pc.tail1.ts.net:8443'), 200);
  } finally {
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true });
  }
});
