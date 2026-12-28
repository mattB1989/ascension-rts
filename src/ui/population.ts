// Why people do or don't move in: the same rules as `households` in the simulation, in words.

import { sumTiers } from '../data/goods.ts';
import { houseCapacity, SETTLER_MOOD, SETTLERS_FIRST, SETTLERS_IDLE, settlersWanted, WORK_SHARE } from '../sim/city/economy.ts';
import type { World } from '../sim/world.ts';

export interface Settlers {
  /** Empty places in finished houses. */
  room: number;
  /** What keeps settlers away (null: they are coming, or there are no houses yet). */
  stop: 'jobs' | 'unhappy' | 'full' | null;
  text: string;
  why: string;
}

export interface Capacity {
  /** People your finished houses hold as they are now, and more once houses being built are done. */
  places: number;
  placesSoon: number;
  /** Jobs in finished workplaces, and more once those being built are done. */
  jobs: number;
  jobsSoon: number;
  /** About how many people those jobs attract: beyond it settlers stop coming. */
  jobsFor: number;
}

export function capacity(world: World, me: number): Capacity {
  const pc = world.city!.players[me]!;
  let places = 0;
  let placesSoon = 0;
  let jobsSoon = 0;
  for (const b of world.buildings) {
    if (b.owner !== me || !b.city) continue;
    if (b.type === 'house') {
      // Nobody can live in a house without a road, or one closed after an accident.
      if (b.city.access < 0 || (b.city.sabotagedUntil ?? 0) > world.time) continue;
      if (b.complete) places += houseCapacity(b);
      else placesSoon += houseCapacity(b);
    } else if (!b.complete) jobsSoon += b.def.econ?.jobs?.count ?? 0;
  }
  const jobs = sumTiers(pc.jobs);
  return { places, placesSoon, jobs, jobsSoon, jobsFor: Math.max(SETTLERS_FIRST, Math.floor(jobs / WORK_SHARE / (1 - SETTLERS_IDLE))) };
}

export function settlers(world: World, me: number): Settlers {
  const pc = world.city!.players[me]!;
  const houses = world.buildings.filter((b) => b.owner === me && b.type === 'house' && b.complete && b.city && b.city.access >= 0);
  const vacant = houses.filter((h) => h.city!.residents < houseCapacity(h));
  const room = Math.floor(vacant.reduce((s, h) => s + houseCapacity(h) - h.city!.residents, 0));
  const none: Settlers = { room, stop: null, text: '', why: '' };
  if (!houses.length) return none;
  if (room < Math.max(2, houses.length * 0.5)) {
    return { room, stop: 'full', text: 'Your houses are full', why: 'Build more, or give them what they need to grow: a cottage holds 8 people, a house with food and water 16.' };
  }
  const workforce = sumTiers(pc.workforce);
  const idle = workforce - sumTiers(pc.employed);
  if (!settlersWanted(pc)) {
    return { room, stop: 'jobs', text: `Nobody moves in: no free jobs (${idle} of ${workforce} workers idle)`, why: `There is room for ${room} more people, but settlers come for work. Build workplaces, not houses.` };
  }
  const sad = vacant.filter((h) => h.city!.happiness < SETTLER_MOOD);
  if (sad.length > vacant.length / 2) {
    const avg = (f: (h: (typeof sad)[number]) => number) => sad.reduce((s, h) => s + f(h), 0) / sad.length;
    const causes: Array<[number, string]> = [
      [avg((h) => (h.city!.needs.food ? 0 : 0.25)), 'they have no food: they need a market with food in reach'],
      [avg((h) => h.city!.pollution * 0.35), 'smoke from industry nearby: build homes further away'],
      [(pc.taxRate - 1) * 0.6, 'high taxes: lower them in the budget (₡)'],
      [pc.weariness, 'they are tired of war: make peace'],
      [workforce ? (idle / workforce) * 0.25 : 0, 'too many are out of work: build workplaces'],
      [0.05, 'they lack services: click a house to see what it needs'],
    ];
    causes.sort((a, b) => b[0] - a[0]);
    return { room, stop: 'unhappy', text: `Nobody moves into ${sad.length} houses: people there are unhappy`, why: `Mostly because ${causes[0]![1]}. Settlers want at least ${Math.round(SETTLER_MOOD * 100)}% happiness.` };
  }
  return none;
}
