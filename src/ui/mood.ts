// Why people are as happy as they are: what each cause takes off (or adds), how many houses it
// touches, the map overlay that shows it, and what helps. Same sums as the game itself (houseMood).

import type { BuildingTypeId } from '../data/buildings.ts';
import { GOODS, type GoodId } from '../data/goods.ts';
import { houseMood, moodContext } from '../sim/city/economy.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { OverlayKind } from './overlays.ts';

export interface MoodCause {
  id: string;
  icon: string;
  text: string;
  /** Happiness points out of 100: below zero takes away, above adds. */
  points: number;
  /** Houses it touches (0: the whole nation alike), and one of them to look at. */
  houses: number;
  at?: { x: number; y: number };
  fix: string;
  overlay?: OverlayKind;
  build?: BuildingTypeId;
  panel?: 'budget' | 'policy' | 'economy';
}

const NEEDS: Record<string, Pick<MoodCause, 'icon' | 'text' | 'fix' | 'overlay' | 'build' | 'panel'>> = {
  food: { icon: '🍞', text: 'No food', fix: 'They need a stocked market nearby.', overlay: 'market', panel: 'economy' },
  water: { icon: '💧', text: 'No water', fix: 'More pumps, or a Water Tower closer by.', overlay: 'water', panel: 'economy' },
  power: { icon: '⚡', text: 'No power', fix: 'More power or fuel, on the same roads.', overlay: 'power', panel: 'economy' },
  police: { icon: '🚓', text: 'No police', fix: 'A Police Station in reach.', overlay: 'police', build: 'police_station' },
  health: { icon: '🏥', text: 'No clinic', fix: 'A Clinic in reach.', overlay: 'health', build: 'clinic' },
  school: { icon: '🎓', text: 'No school', fix: 'A School in reach.', overlay: 'school', build: 'school' },
  data: { icon: '📡', text: 'No data network', fix: 'A Data Exchange in reach.', overlay: 'data', build: 'data_exchange' },
  university: { icon: '🏛', text: 'No university', fix: 'A University in reach.', overlay: 'university', build: 'university' },
};
const need = (n: string): (typeof NEEDS)[string] =>
  NEEDS[n] ?? { icon: GOODS[n as GoodId]?.icon ?? '❔', text: `No ${GOODS[n as GoodId]?.name.toLowerCase() ?? n}`, fix: 'Make or import it; markets sell it.', overlay: 'market', panel: 'economy' };

/** Causes for these houses (all of yours by default), worst first, weighted by how many live there as the game does. */
export function moodCauses(world: World, me: number, only?: Building[]): { happiness: number; best: number; causes: MoodCause[] } {
  const ctx = moodContext(world);
  const pc = world.city!.players[me]!;
  const houses = (only ?? world.buildings).filter((b) => b.owner === me && b.type === 'house' && b.complete && b.city && (b.city.sabotagedUntil ?? 0) <= world.time);
  const found = new Map<string, MoodCause>();
  let weight = 0;
  let happy = 0;
  const add = (id: string, h: Building, w: number, loss: number, what: Omit<MoodCause, 'id' | 'points' | 'houses'>, local = true) => {
    if (Math.abs(loss) < 1e-6) return;
    const c = found.get(id) ?? { id, points: 0, houses: 0, ...what };
    c.points -= loss * w * 100;
    if (local) {
      c.houses++;
      c.at ??= { x: h.x, y: h.y };
    }
    found.set(id, c);
  };
  for (const h of houses) {
    const c = h.city!;
    const w = Math.max(1, c.residents);
    const m = houseMood(world, h, ctx);
    weight += w;
    happy += m.happy * w;
    // Each need counts the same; one the house needs to stay as it is also spoils the mood by itself.
    for (const n of m.missing) {
      const keep = m.losing.includes(n) ? 0.25 / m.losing.length : 0;
      add(n, h, w, 0.45 / m.wanted + keep, need(n));
    }
    for (const n of m.losing) if (!m.missing.includes(n)) add(n, h, w, 0.25 / m.losing.length, need(n));
    if (m.pollution > 0.005) add('pollution', h, w, m.pollution, { icon: '🏭', text: 'Factory smoke', fix: 'Keep houses about 10 tiles from heavy industry, wells and power plants.', overlay: 'pollution' });
    add('tax', h, w, m.tax, m.tax > 0 ? { icon: '₡', text: 'High taxes', fix: 'Lower them in the budget.', panel: 'budget' } : { icon: '₡', text: 'Low taxes', fix: '', panel: 'budget' }, false);
    add('jobless', h, w, m.jobless, { icon: '👷', text: 'People out of work', fix: 'Build workplaces, not houses.', panel: 'economy' }, false);
    add('war', h, w, m.war, { icon: '⚔', text: 'Tired of war', fix: 'It fades in peace.' }, false);
    add('smog', h, w, m.smog, { icon: '🌫', text: 'Smog from oil power', fix: 'Cleaner power: hydro, or wind backed by storage.', panel: 'policy' }, false);
    add('shock', h, w, m.shock, { icon: '☢', text: 'Shaken by the nuclear accident', fix: 'It passes with time.' }, false);
    add('policy', h, w, -m.policy, { icon: '📜', text: m.policy < 0 ? 'Unpopular policies' : 'Popular policies', fix: '', panel: 'policy' }, false);
  }
  const causes = [...found.values()].map((c) => ({ ...c, points: weight ? c.points / weight : 0 })).sort((a, b) => a.points - b.points);
  return { happiness: weight ? (happy / weight) * 100 : pc.happiness * 100, best: 95, causes };
}
