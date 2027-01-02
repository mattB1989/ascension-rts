// Where to expand: every region you know of or could have surveyed, what lies in it, and how to get it.
// Counts only ground you have explored. Reads the world only.

import type { BuildingTypeId } from '../data/buildings.ts';
import { cityPlacementProblem } from '../sim/city/place.ts';
import { mayMine } from '../sim/city/rights.ts';
import { seenShare, surveyProblem } from '../sim/city/survey.ts';
import { Deposit, Terrain } from '../sim/map.ts';
import type { World } from '../sim/world.ts';
import { linkNote } from './transport.ts';

/** Minerals, in the order they come to matter, and what digs them. */
export const MINERALS: ReadonlyArray<{ kind: number; icon: string; name: string; dig: BuildingTypeId }> = [
  { kind: Deposit.Stone, icon: '🪨', name: 'stone', dig: 'quarry' },
  { kind: Deposit.Oil, icon: '🛢', name: 'oil', dig: 'oil_well' },
  { kind: Deposit.Ore, icon: '⛏', name: 'iron ore', dig: 'iron_mine' },
  { kind: Deposit.Rare, icon: '🧲', name: 'rare earths', dig: 'rare_earth_mine' },
  { kind: Deposit.Uranium, icon: '☢', name: 'uranium', dig: 'uranium_mine' },
];

/** Free deposit tiles that count as having the mineral at all. */
const ENOUGH = 4;

export interface ExpandOption {
  region: number;
  name: string;
  x: number;
  y: number;
  /** Share of it explored. */
  seen: number;
  /** Whose it is (-1: free). */
  owner: number;
  /** Free deposits by mineral, in tiles. */
  minerals: Array<{ kind: number; icon: string; name: string; tiles: number; lacking: boolean }>;
  fertile: number;
  river: boolean;
  coast: boolean;
  /** Next to your land. */
  next: boolean;
  /** A spot for a Regional Office today, and how it would be linked. */
  spot: [number, number] | null;
  link: string;
  /** You may dig there already, by treaty. */
  rights: boolean;
  /** Why it can't be surveyed (null: it can; undefined: no need). */
  survey?: string | null;
  score: number;
}

export interface Expansion {
  /** Minerals with no free deposit left on your own land. */
  lacking: string[];
  options: ExpandOption[];
}

export function expansion(world: World, me: number): Expansion {
  const { map } = world;
  const city = world.city!;
  const W = map.width;
  const { explored } = world.players[me]!;
  const seen = seenShare(world, me);
  // One pass over the map: free deposit and fertile tiles you know of, by region.
  const free = new Map<number, number>();
  const fertile = new Uint32Array(map.regions.length + 1);
  for (let i = 0; i < map.region.length; i++) {
    const r = map.region[i]!;
    if (!r || !explored[i]) continue;
    if (map.terrain[i] === Terrain.Fertile) fertile[r]!++;
    const d = map.deposit[i]!;
    if (d && !world.occupancy[i]) free.set(r * 8 + d, (free.get(r * 8 + d) ?? 0) + 1);
  }
  const at = (r: number, kind: number) => free.get(r * 8 + kind) ?? 0;
  const own = map.regions.filter((r) => city.regionOwner[r.id] === me);
  const lacks = new Set(MINERALS.filter((m) => !own.some((r) => at(r.id, m.kind) >= ENOUGH)).map((m) => m.kind));
  const hall = world.buildings.find((b) => b.owner === me && b.type === 'town_hall') ?? { x: W / 2, y: map.height / 2 };

  const options: ExpandOption[] = [];
  for (const r of map.regions) {
    const owner = city.regionOwner[r.id]!;
    if (owner === me) continue;
    const s = seen[r.id]!;
    const near = r.neighbors.some((n) => city.regionOwner[n] === me);
    const survey = s > 0.97 ? undefined : surveyProblem(world, me, r.id, seen);
    if (s < 0.05 && survey !== null && !near) continue;
    const minerals = MINERALS.map((m) => ({ kind: m.kind, icon: m.icon, name: m.name, tiles: at(r.id, m.kind), lacking: lacks.has(m.kind) })).filter((m) => m.tiles >= ENOUGH);
    let spot: [number, number] | null = null;
    let link = '';
    if (owner === -1 && s > 0.25 && r.siteX >= 0) {
      // Around the clear middle of the region; ground shared with a road or track there is taken.
      for (let d = 0; d < 9 && !spot; d++) for (const [dx, dy] of [[d, 0], [0, d], [-d, 0], [0, -d]] as const) {
        if (cityPlacementProblem(world, me, 'regional_office', r.siteX + dx, r.siteY + dy) === null) spot = [r.siteX + dx, r.siteY + dy];
      }
      if (spot) link = linkNote(world, me, 'regional_office', ...spot)?.text ?? '';
    }
    const far = Math.hypot(r.cx - hall.x, r.cy - hall.y) / W;
    const score = minerals.reduce((t, m) => t + (m.lacking ? 10 : 2) + Math.min(3, m.tiles / 20), 0) + Math.min(3, fertile[r.id]! / 150) + (r.river ? 1 : 0) - far * 12 - (owner >= 0 ? 12 : 0) + (near ? 3 : 0) - (s < 0.5 ? 2 : 0);
    options.push({ region: r.id, name: r.name, x: r.cx, y: r.cy, seen: Math.min(1, s), owner, minerals, fertile: fertile[r.id]!, river: r.river > 0 && s > 0.5, coast: r.coast > 0 && s > 0.5, next: near, spot, link, rights: owner >= 0 && mayMine(world, me, owner), survey, score });
  }
  options.sort((p, q) => q.score - p.score || p.region - q.region);
  return { lacking: MINERALS.filter((m) => lacks.has(m.kind)).map((m) => m.name), options };
}
