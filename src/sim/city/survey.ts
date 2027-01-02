// Surveyors: for a fee they map a region near yours, so that you can judge where to expand
// without an army to scout with.

import type { World } from '../world.ts';

export const SURVEY = { price: 300, margin: 3 } as const;

/** Share of a region's land this player has seen, for every region (by id; 0: none). */
export function seenShare(world: World, player: number): Float32Array {
  const { region, regions } = world.map;
  const { explored } = world.players[player]!;
  const seen = new Float32Array(regions.length + 1);
  for (let i = 0; i < region.length; i++) if (explored[i]) seen[region[i]!]!++;
  for (const r of regions) seen[r.id]! /= Math.max(1, r.tiles);
  seen[0] = 0;
  return seen;
}

/** Why surveyors can't go there (null: they can). `seen`: from seenShare, when at hand. */
export function surveyProblem(world: World, player: number, region: number, seen = seenShare(world, player)): string | null {
  const city = world.city!;
  const r = world.map.regions[region - 1];
  if (!r) return 'No such region';
  if (seen[region]! > 0.97) return 'You know this region already';
  // Next to your land, or to land you have seen most of: step by step, as far as you like.
  if (seen[region]! < 0.25 && !r.neighbors.some((n) => city.regionOwner[n] === player || seen[n]! > 0.6)) return 'Too far: survey the regions in between first';
  if (city.players[player]!.credits < SURVEY.price) return 'Not enough credits';
  return null;
}

export function survey(world: World, player: number, region: number): string | null {
  const why = surveyProblem(world, player, region);
  if (why) return why;
  const pc = world.city!.players[player]!;
  pc.credits -= SURVEY.price;
  pc.year.construction += SURVEY.price;
  const { width: W, height: H, region: of } = world.map;
  const { explored } = world.players[player]!;
  const m = SURVEY.margin;
  for (let i = 0; i < of.length; i++) {
    if (of[i] !== region) continue;
    const x = i % W;
    const y = (i - x) / W;
    for (let b = Math.max(0, y - m); b <= Math.min(H - 1, y + m); b++) for (let a = Math.max(0, x - m); a <= Math.min(W - 1, x + m); a++) explored[b * W + a] = 1;
  }
  return null;
}
