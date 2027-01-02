// Water as a way to travel: which stretches of it are one (a river with its lake and sea), for docks.
// Worked out once per map: bridges change what a tile looks like, not where the water goes.

import { Terrain, type GameMap } from '../map.ts';

const bodies = new WeakMap<GameMap, { body: Int32Array; grid: Uint8Array }>();

export function isWaterTile(map: GameMap, i: number): boolean {
  const t = map.terrain[i];
  return t === Terrain.Shallow || t === Terrain.Deep || t === Terrain.Bridge;
}

function water(map: GameMap): { body: Int32Array; grid: Uint8Array } {
  let w = bodies.get(map);
  if (w) return w;
  const n = map.width * map.height;
  w = { body: new Int32Array(n), grid: new Uint8Array(n) };
  for (let i = 0; i < n; i++) w.grid[i] = isWaterTile(map, i) ? 1 : 0;
  let next = 1;
  for (let s = 0; s < n; s++) {
    if (!w.grid[s] || w.body[s]) continue;
    const queue = [s];
    w.body[s] = next;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!;
      const x = i % map.width;
      for (const j of [x > 0 ? i - 1 : -1, x < map.width - 1 ? i + 1 : -1, i - map.width, i + map.width]) {
        if (j < 0 || j >= n || !w.grid[j] || w.body[j]) continue;
        w.body[j] = next;
        queue.push(j);
      }
    }
    next++;
  }
  bodies.set(map, w);
  return w;
}

/** The body of water this tile belongs to (1 and up; 0: dry land). */
export const waterBody = (map: GameMap, tile: number): number => water(map).body[tile]!;

/** 1 where boats can go, for searches. */
export const waterGrid = (map: GameMap): Uint8Array => water(map).grid;
