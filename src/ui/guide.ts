// The guide: one thing to do now, why, and where, from the first street to the
// last age. Reads the world and never changes it; the HUD shows it when nothing
// is selected. What is already on its way (a site being built, people moving in)
// is listed as such, so the guide always points at something you can act on.

import { suggestRoad } from '../ai/cityBot.ts';
import type { BuildingTypeId } from '../data/buildings.ts';
import { HOUSE_LEVELS, houseLevelAge } from '../data/city.ts';
import { sumTiers } from '../data/goods.ts';
import { nextAge } from '../sim/city/ages.ts';
import { buildPrice } from '../sim/city/place.ts';
import { roadProblem } from '../sim/city/roads.ts';
import { roadsByOwner } from '../sim/city/economy.ts';
import { unlockPath } from '../sim/city/unlocks.ts';
import { victoryProgress, VICTORY_NAMES } from '../sim/city/victory.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { buildName, firstStep, landSuits, powerChoice } from './buildGuide.ts';

/** What the guide's button does. */
export type GuideAct =
  | { kind: 'street' }
  | { kind: 'houses' }
  | { kind: 'connect'; building: number }
  | { kind: 'build'; type: string }
  | { kind: 'panel'; panel: string };

export interface GuideNow {
  title: string;
  /** The step it serves, if it can be skipped. */
  step?: string;
  why: string;
  act: GuideAct;
}

export interface Guide {
  chapter: string;
  /** Which chapter of how many, and steps done in it. */
  at: number;
  of: number;
  done: number;
  steps: number;
  now: GuideNow | null;
  /** On its way: nothing to do but wait. */
  waiting: string[];
  /** The next few after this one. */
  next: string[];
}

interface Step {
  title: string;
  why: string;
  done: boolean;
  /** Building it is about: followed back to whatever unlocks it. */
  type?: string;
  act?: GuideAct;
  /** Takes time rather than an order: how far it has come. */
  wait?: string;
}

interface Chapter {
  name: string;
  steps: Step[];
}

const NEED_BUILDS: Record<string, string> = { food: 'market', water: 'water_tower', police: 'police_station', health: 'clinic', school: 'school', goods: 'goods_factory', data: 'data_exchange', electronics: 'electronics_plant', pharma: 'pharma_plant', university: 'university' };

/** What most houses are missing before they can move up a level (null: nothing, or no houses). */
export function growthNeed(world: World, me: number): { need: string; houses: number } | null {
  const lacking: Record<string, number> = {};
  const age = world.city!.players[me]!.age;
  for (const b of world.buildings) {
    if (b.owner !== me || b.type !== 'house' || !b.complete || !b.city) continue;
    const up = b.city.level + 1;
    if (!HOUSE_LEVELS[up] || houseLevelAge(up) > age) continue;
    for (const n of HOUSE_LEVELS[up]!.needs) if (!b.city.needs[n]) lacking[n] = (lacking[n] ?? 0) + 1;
  }
  const worst = Object.entries(lacking).sort((a, b) => b[1] - a[1])[0];
  return worst ? { need: worst[0], houses: worst[1] } : null;
}

/** The first street: along the road in front of the Town Hall, as far as the ground allows. */
export function firstStreet(world: World, me: number): Array<[number, number]> {
  const hall = world.buildings.find((b) => b.owner === me && b.type === 'town_hall');
  if (!hall) return [];
  const y = hall.ty + hall.h;
  const out: Array<[number, number]> = [];
  for (const dir of [-1, 1]) {
    const from = dir < 0 ? hall.tx - 1 : hall.tx + hall.w;
    for (let k = 0; k < 14; k++) {
      const x = from + dir * k;
      const why = roadProblem(world, me, x, y);
      if (why === 'Already a road') continue;
      if (why) break;
      out.push([x, y]);
    }
  }
  return out;
}

function chapters(world: World, me: number): Chapter[] {
  const pc = world.city!.players[me]!;
  const mine = world.buildings.filter((b) => b.owner === me);
  const has = (t: string) => mine.some((b) => b.type === t && b.complete);
  const any = (...t: string[]) => t.some(has);
  const suits = (t: string) => landSuits(world, me, t);
  const pop = sumTiers(pc.population);
  const build = (type: string, why: string, done = has(type), title = `Build a ${buildName(type)}`): Step => ({ title: title.replace(/ a ([AEIO])/, ' an $1'), why, done, type });
  const people = (n: number): Step => ({ title: `Grow to ${n} people`, why: 'More people means more workers and more taxes. Settlers move into new houses by themselves while there are jobs.', done: pop >= n, act: { kind: 'houses' } });
  const regions = world.city!.regionOwner.reduce((s, o) => s + (o === me ? 1 : 0), 0);
  const power = powerChoice(world, me);

  const list: Chapter[] = [
    {
      name: 'Found a village',
      steps: [
        { title: 'Lay your first street', why: 'Every building needs a road along its edge: trucks and builders travel on it.', done: roadsByOwner(world)[me]! > 14, act: { kind: 'street' } },
        { title: 'Build four houses on it', why: 'Settlers move in by themselves. They are your workers and pay your taxes.', done: mine.filter((b) => b.type === 'house').length >= 4, act: { kind: 'houses' } },
        build('logging_camp', 'Timber from the forest. Almost everything is built with lumber, and your starting stock runs out.'),
        build('sawmill', 'Saws timber into lumber.'),
        build('farm', 'Grows crops, best on the fertile striped fields.', any('farm', 'fishing_harbour')),
        build('food_plant', 'Turns crops into food.', any('food_plant', 'fishing_harbour')),
        build('market', 'Sells food to the houses near it by road. Fed houses grow.'),
      ],
    },
    {
      name: 'Become a town',
      steps: [
        build('water_well', 'Water lets huts grow into proper houses, with twice the people.', any('water_well', 'pumping_station')),
        build('water_tower', 'Spreads the water to the houses near it.'),
        people(70),
        build('police_station', 'With police and power, houses become terraces: their people are technicians, who run industry.'),
        ...(suits('quarry') ? [build('quarry', 'Stone, for concrete.')] : []),
        build('cement_works', 'Turns stone into concrete, which bigger buildings need.'),
      ],
    },
    {
      name: 'Power and industry',
      steps: [
        ...(power === 'power_plant' ? [build('oil_well', 'Oil to burn in a power plant, and later for fuel and plastics.')] : []),
        build(power, 'Power for houses and industry.', any('power_plant', 'hydro_plant', 'wind_farm', 'nuclear_plant')),
        { title: 'Get 20 technicians', why: '', done: pc.population[1]! >= 20 || pc.age > 0, wait: `${pc.population[1]} of 20 technicians` },
        ...(suits('iron_mine') ? [build('iron_mine', 'Ore, for steel.'), build('steel_mill', 'Steel is what you need for big buildings and an army.')] : []),
        build('clinic', 'Healthy houses grow into apartments.', any('clinic', 'hospital')),
        build('school', 'Educated houses grow into apartments.'),
      ],
    },
  ];

  // From here on, the next age sets the goals.
  const next = nextAge(world, me);
  if (next) {
    const steps: Step[] = [];
    if (next.age === 1) {
      steps.push(build('regional_office', 'Claims a neighbouring region: more land, deposits and room for towns. Put it beyond your border.', regions > 1, 'Claim a second region'));
      steps.push(build('research_institute', 'Technicians here earn the research the next age needs.'));
    } else if (next.age === 2) {
      steps.push(build('data_exchange', 'Digital-age houses need the data network.'), build('electronics_plant', 'Electronics for homes, robots and advanced units.'), build('university', 'Engineers here do research too.'));
    } else {
      steps.push(build('nano_fab', 'Nanomaterials, for spires, robots and the Space Elevator.'));
    }
    const fmt = (n: number) => Math.round(n).toLocaleString('en');
    for (const c of next.checks) {
      steps.push({ title: `${c.label}: ${fmt(c.need)}`, why: '', done: c.ok, wait: `${c.label} ${fmt(c.have)} of ${fmt(c.need)}` });
    }
    steps.push({ title: `Enter the ${next.name}`, why: `Everything is ready. It unlocks ${next.unlocks}.`, done: !next.ready, act: { kind: 'panel', panel: 'ages' } });
    list.push({ name: `Reach the ${next.name}`, steps });
  } else {
    const goals = victoryProgress(world, me).sort((a, b) => b.frac - a.frac);
    list.push({
      name: 'Win the game',
      steps: [
        build('launch_site', 'Orbital parts, for the Space Elevator.'),
        build('space_elevator', 'Keep it running to win the Space victory.'),
        { title: 'Win', why: '', done: false, wait: `closest: ${VICTORY_NAMES[goals[0]!.kind]}, ${goals[0]!.text}` },
      ],
    });
  }
  return list;
}

/** One building that no road reaches yet, if any. */
function unconnected(world: World, me: number): Building | undefined {
  return world.buildings.find((b) => b.owner === me && b.city && b.type !== 'town_hall' && b.city.access < 0);
}

/** `skipped`: titles of steps the player chose to pass over. */
export function guide(world: World, me: number, skipped: ReadonlySet<string> = new Set()): Guide {
  const all = chapters(world, me);
  for (const c of all) for (const s of c.steps) if (skipped.has(s.title)) s.done = true;
  let at = all.findIndex((c) => c.steps.some((s) => !s.done));
  if (at < 0) at = all.length - 1;
  const { name, steps } = all[at]!;
  const pc = world.city!.players[me]!;
  const mine = world.buildings.filter((b) => b.owner === me);
  const waiting: string[] = [];
  const next: string[] = [];
  let now: GuideNow | null = null;
  const say = (text: string) => {
    if (!waiting.includes(text)) waiting.push(text);
  };
  const site = (type: string) => mine.find((b) => b.type === type && !b.complete);
  const homes = mine.filter((b) => b.type === 'house').length;

  const cut = unconnected(world, me);
  if (cut) {
    now = {
      title: `Connect your ${cut.def.name} to the road`,
      why: 'No road runs along its edge, so builders, workers and trucks cannot reach it.',
      act: suggestRoad(world, me, cut) ? { kind: 'connect', building: cut.id } : { kind: 'build', type: 'road' },
    };
  }

  /** The step's own order, or null when it only has to be waited for. */
  const order = (s: Step): GuideNow | null => {
    if (s.wait) {
      say(s.wait);
      return null;
    }
    if (!s.type) {
      if (s.act?.kind === 'houses' && homes >= 4) {
        // Room for them already: they are moving in.
        const room = mine.some((b) => b.type === 'house' && b.city && (!b.complete || b.city.residents < 7));
        if (room) {
          say(`${sumTiers(pc.population)} people: settlers are moving in`);
          return null;
        }
      }
      return { title: s.title, why: s.why, act: s.act! };
    }
    let type = s.type;
    let title = s.title;
    let why = s.why;
    const step = firstStep(world, me, type);
    if (step) {
      if (!step.build) {
        say(`${buildName(type)}: ${step.note}`);
        return null;
      }
      if (step.build === 'house') {
        const pop = unlockPath(world, me, type).find((p) => p.kind === 'pop');
        const need = pop?.kind === 'pop' ? pop.n : 0;
        if (homes * 8 >= need) {
          say(`${buildName(type)}: opens at ${need} people (${sumTiers(pc.population)} now, settlers are moving in)`);
          return null;
        }
        return { title: 'Build more houses', why: `A ${buildName(type)} opens at ${need} people; you have ${sumTiers(pc.population)}.`, act: { kind: 'houses' } };
      }
      type = step.build;
      title = `Build a ${buildName(type)}`.replace(/ a ([AEIO])/, ' an $1');
      why = `It opens the way to a ${buildName(s.type)}: ${step.chain}.`;
    }
    const going = site(type);
    if (going) {
      say(`${buildName(type)}: ${going.city?.status || 'being built'}`);
      return null;
    }
    const price = buildPrice(world, me, type as BuildingTypeId);
    if (pc.credits < price) {
      say(`${buildName(type)}: costs ₡${price}, you have ₡${Math.floor(pc.credits)}`);
      return null;
    }
    return { title, why, act: { kind: 'build', type } };
  };

  for (const s of steps) {
    if (s.done) continue;
    const going = s.type ? site(s.type) : undefined;
    if (going) {
      say(`${going.def.name}: ${going.city?.status || 'being built'}`);
      continue;
    }
    if (now) {
      if (!s.wait && s.title !== now.title && next.length < 2) next.push(s.title);
      continue;
    }
    now = order(s);
    if (now) now.step = s.title;
  }
  // Nothing left to order in this chapter but waiting: help the houses grow meanwhile.
  if (!now && at >= 2) {
    const g = growthNeed(world, me);
    const type = g && NEED_BUILDS[g.need];
    if (g && type && g.houses >= 3) {
      now = order({ title: `Build a ${buildName(type)}`.replace(/ a ([AEIO])/, ' an $1'), why: `${g.houses} houses lack ${g.need} to grow further. Bigger houses bring technicians, taxes and GDP.`, done: false, type });
    } else if (!mine.some((b) => b.type === 'house' && !b.complete)) {
      now = { title: 'Build more houses', why: 'Your houses have what they need: more of them bring more workers, taxes and GDP.', act: { kind: 'houses' } };
    }
  }
  return { chapter: name, at: at + 1, of: all.length, done: steps.filter((s) => s.done).length, steps: steps.length, now, waiting: waiting.slice(0, 3), next };
}
