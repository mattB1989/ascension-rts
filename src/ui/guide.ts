// The guide: one thing to do now, why, and where, from the first street to the
// last age. Reads the world and never changes it; the HUD shows it when nothing
// is selected. What is already on its way (a site being built, people moving in)
// is listed as such, so the guide always points at something you can act on.

import { suggestRoad, suggestSites, suggestStreets } from '../ai/cityBot.ts';
import { AGE_STEPS, HOUSE_LEVELS, houseLevelAge, ROAD } from '../data/city.ts';
import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import type { BuildingDef } from '../data/types.ts';
import { GOODS, sumTiers, type GoodId, type Tier } from '../data/goods.ts';
import { nextAge } from '../sim/city/ages.ts';
import { buildPrice } from '../sim/city/place.ts';
import { roadProblem } from '../sim/city/roads.ts';
import { get } from '../sim/city/state.ts';
import { roadsByOwner } from '../sim/city/roadCare.ts';
import { unlockPath } from '../sim/city/unlocks.ts';
import { victoryProgress, VICTORY_NAMES } from '../sim/city/victory.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { buildName, firstStep, landSuits, powerChoice } from './buildGuide.ts';
import { settlers } from './population.ts';
import { KEEP, skillPath } from './skills.ts';

/** What the guide's button does. */
export type GuideAct =
  | { kind: 'street' }
  | { kind: 'houses' }
  /** More streets, laid out by the AI's planner. */
  | { kind: 'streets' }
  | { kind: 'connect'; building: number }
  | { kind: 'build'; type: string }
  /** A standing trade order: top the stock up to `import`, sell what is above `export` (-1: none). */
  | { kind: 'trade'; good: GoodId; import: number; export: number }
  | { kind: 'panel'; panel: string };

export interface GuideNow {
  title: string;
  /** The step it serves, if it can be skipped. */
  step?: string;
  why: string;
  act: GuideAct;
  /** The kind of people it helps to get: the 👥 page shows the whole way. */
  more?: string;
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
  /** What brings it closer meanwhile. */
  how?: () => GuideNow | null;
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

/** The next thing to build for more engineers (or whoever): they live in houses that have all they need. */
function growSkilled(world: World, me: number, tier: Tier): GuideNow | null {
  const p = skillPath(world, me, tier);
  const f = p.first;
  if (p.age || !f?.act || f.coming) return null;
  const name = GOODS[f.need as GoodId]?.name.toLowerCase() ?? f.need;
  const lead = `${p.name} live in ${p.home}s, the houses that have everything they need. ${f.have} of your ${p.houses} houses have ${name} now. ${f.fix}`;
  if (f.act.kind === 'panel') return { title: `Get ${name} to more houses`, why: lead, act: { kind: 'panel', panel: f.act.panel }, more: p.name };
  if (f.act.kind === 'trade') return { title: f.act.import > 0 ? `For ${p.name.toLowerCase()}: import ${name}` : `Make room for ${name}: sell spare ${GOODS[f.act.good].name.toLowerCase()}`, why: lead, act: { kind: 'trade', good: f.act.good, import: f.act.import, export: f.act.export }, more: p.name };
  if (f.act.kind !== 'build') return null;
  // Locked: the first step on the way to it.
  const step = firstStep(world, me, f.act.type);
  const type = step ? step.build : f.act.type;
  if (!type || world.buildings.some((b) => b.owner === me && b.type === type && !b.complete)) return null;
  return { title: `For ${p.name.toLowerCase()}: build a ${buildName(type)}`.replace(/ a ([AEIO])/, ' an $1'), why: lead, act: { kind: 'build', type }, more: p.name };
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
      const people = c.label.startsWith('👥');
      const step: Step = { title: `${c.label}: ${fmt(c.need)}`, why: '', done: c.ok, wait: `${c.label} ${fmt(c.have)} of ${fmt(c.need)}`, how: people ? () => growSkilled(world, me, AGE_STEPS[next.age]!.tier as Tier) : undefined };
      // Skilled people first: what comes after needs them as staff.
      if (people && next.age > 1) steps.unshift(step);
      else steps.push(step);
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

/**
 * A building material that `materials` still lacks and that we make none of, or too little (over two minutes' worth
 * missing): it has to be bought. This is the way out
 * of the circle cement works → power → power plant → concrete → cement works.
 */
function toBuy(world: World, me: number, materials: Partial<Record<GoodId, number>>): GuideNow | null {
  const pc = world.city!.players[me]!;
  for (const [g, n] of Object.entries(materials) as Array<[GoodId, number]>) {
    if (n <= get(pc.stockpile, g) || n - get(pc.stockpile, g) <= get(pc.made, g) * 2 || (pc.trade[g]?.import ?? 0) >= n) continue;
    const name = GOODS[g].name.toLowerCase();
    return {
      title: `Import ${name}`,
      why: `You need ${Math.ceil(n)} ${name}, have ${Math.floor(get(pc.stockpile, g))} and make ${get(pc.made, g) >= 1 ? 'too little' : 'none yet'}. It comes overland to your Town Hall, no port needed. Change it any time under 🚢.`,
      act: { kind: 'trade', good: g, import: Math.max(50, Math.ceil(n / 50) * 50), export: -1 },
    };
  }
  return null;
}

/** One building that no road reaches yet, if any. */
function unconnected(world: World, me: number): Building | undefined {
  return world.buildings.find((b) => b.owner === me && b.city && b.type !== 'town_hall' && b.city.access < 0 && !b.city.comp);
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
  const coming = settlers(world, me);

  // Early on nothing works without it. A grown town has other things to do too: there it is one advice among others.
  const cut = at < 3 ? unconnected(world, me) : undefined;
  if (cut && !skipped.has(`road ${cut.id}`)) {
    now = {
      step: `road ${cut.id}`,
      title: `Connect your ${cut.def.name} to the road`,
      why: 'No road runs along its edge, so builders, workers and trucks cannot reach it.',
      act: suggestRoad(world, me, cut) ? { kind: 'connect', building: cut.id } : { kind: 'build', type: 'road' },
    };
  }

  const count = (t: string) => mine.filter((b) => b.type === t).length;
  const an = (type: string) => `Build a ${buildName(type)}`.replace(/ a ([AEIO])/, ' an $1');
  const foodNext = () => (count('farm') <= count('food_plant') * 1.2 ? 'farm' : 'food_plant');

  // Sites stuck for a material nobody makes.
  if (!now) {
    const lacking: Partial<Record<GoodId, number>> = {};
    for (const b of mine) {
      if (b.complete || !b.city) continue;
      for (const [g, n] of Object.entries(b.def.econ?.materials ?? {}) as Array<[GoodId, number]>) {
        const left = n - get(b.city.delivered, g) - get(b.city.incoming, g);
        if (left > 0) lacking[g] = (lacking[g] ?? 0) + left;
      }
    }
    now = toBuy(world, me, lacking);
  }

  /** The order if `type` has a place to go, else what makes room for it. */
  const roomFor = (type: string, o: GuideNow): GuideNow | null => {
    const def = (BUILDINGS as Record<string, BuildingDef>)[type]!;
    if (def.placement !== 'land' || type === 'regional_office' || suggestSites(world, me, type as BuildingTypeId).length) return o;
    const tiles = suggestStreets(world, me);
    if (tiles.length) return { title: 'Lay more streets', why: `There is no room left along your roads for a ${buildName(type)}. About ₡${tiles.length * ROAD.cost} for ${tiles.length} tiles.`, act: { kind: 'streets' } };
    say(`${buildName(type)}: no room left on your land`);
    return null;
  };

  /** The step's own order, or null when it only has to be waited for. */
  const order = (s: Step): GuideNow | null => {
    if (s.wait) {
      say(s.wait);
      return s.how?.() ?? null;
    }
    if (!s.type) {
      if (s.act?.kind === 'houses' && homes >= 4) {
        // Room for them already: they are moving in.
        const room = mine.some((b) => b.type === 'house' && b.city && (!b.complete || b.city.residents < 7));
        if (room) {
          say(coming.stop === 'jobs' || coming.stop === 'unhappy' ? coming.text : `${sumTiers(pc.population)} people: settlers are moving in`);
          return null;
        }
      }
      const o: GuideNow = { title: s.title, why: s.why, act: s.act! };
      return s.act?.kind === 'houses' ? roomFor('house', o) : o;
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
        return roomFor('house', { title: 'Build more houses', why: `A ${buildName(type)} opens at ${need} people; you have ${sumTiers(pc.population)}.`, act: { kind: 'houses' } });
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
    // Past the village, a little stays in hand for upkeep.
    if (pc.credits < price + (at >= 1 ? 1000 : 0)) {
      say(`${buildName(type)}: costs ₡${price}${at >= 1 ? ' (keep ₡1000 for upkeep)' : ''}, you have ₡${Math.floor(pc.credits)}`);
      return null;
    }
    return toBuy(world, me, (BUILDINGS as Record<string, BuildingDef>)[type]?.econ?.materials ?? {}) ?? roomFor(type, { title, why, act: { kind: 'build', type } });
  };

  /** Try these in turn: the first that can be ordered now and isn't being built already. */
  const first = (...options: Array<[type: string, why: string]>): GuideNow | null => {
    for (const [type, why] of options) {
      if (site(type)) continue;
      const o = order({ title: an(type), why, done: false, type });
      if (o) return o;
    }
    return null;
  };

  /** More work, in the chain furthest behind: about 8 parts food, 5 wood, 3 stone. */
  const workplace = (why: string): GuideNow | null => {
    const wood = count('logging_camp') <= count('sawmill') * 1.3 ? 'logging_camp' : 'sawmill';
    const stone = count('quarry') <= count('cement_works') * 1.3 ? 'quarry' : 'cement_works';
    const chains: Array<[number, string]> = [[(count('farm') + count('food_plant')) / 8, foodNext()], [(count('logging_camp') + count('sawmill')) / 5, wood]];
    if (pc.powerSupply > 0 && landSuits(world, me, 'quarry')) chains.push([(count('quarry') + count('cement_works')) / 3, stone]);
    return first(...chains.sort((a, b) => a[0] - b[0]).map(([, type]): [string, string] => [type, why]));
  };

  // What holds the town back comes before the next step.
  if (!now && coming.stop === 'jobs') now = workplace(`${coming.text}. ${coming.why}`);
  const works = (t: string) => mine.some((b) => b.type === t && b.complete);
  if (!now && works('market')) {
    const starved = (type: string, status: string) => mine.some((b) => b.type === type && b.complete && b.city?.status.startsWith(status));
    // The Town Hall has two crews for the whole nation.
    const idle = mine.filter((b) => !b.complete && b.city?.status === 'Waiting for a crew').length;
    if (idle >= 2 + count('construction_office') * 2) now = first(['construction_office', `${idle} building sites are waiting for a crew. This adds three crews, so everything gets built faster.`]);
    if (!now && works('food_plant') && starved('market', 'Empty')) {
      const type = foodNext();
      now = first([type, 'Your markets are running empty. Two farms or so keep each Food Plant busy.']);
    }
    if (!now && (starved('water_tower', 'No water') || starved('water_tower', 'Not enough water'))) now = first([landSuits(world, me, 'pumping_station') ? 'pumping_station' : 'water_well', 'A Water Tower has no water to spread: it needs more pumped.']);
    if (!now && pc.powerSupply > 0 && pc.powerDemand > pc.powerSupply * 0.9) now = first([powerChoice(world, me), `Your ${Math.round(pc.powerSupply)} MW are nearly used up, and houses without power shrink.`]);
  }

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
  // Nothing left to order in this chapter but waiting: put idle stock, hands and money to work meanwhile.
  if (!now && at >= 1) {
    const spare = (Object.keys(KEEP) as GoodId[]).find((g) => get(pc.stockpile, g) > KEEP[g]! + 20 && (pc.trade[g]?.export ?? -1) < 0 && !pc.trade[g]?.import);
    if (spare) {
      const name = GOODS[spare].name.toLowerCase();
      now = { title: `Sell your spare ${name}`, why: `${Math.floor(get(pc.stockpile, spare))} in stock. Keep ${KEEP[spare]} for yourself and export the rest: it brings money all year. Change it any time under 🚢.`, act: { kind: 'trade', good: spare, import: 0, export: KEEP[spare]! } };
    }
  }
  if (!now && at >= 1) {
    const hands = sumTiers(pc.workforce) - sumTiers(pc.employed);
    if (hands > Math.max(4, sumTiers(pc.workforce) * 0.06)) {
      now = workplace(`${hands} people have no work. Making more to eat, build with and sell is what raises your GDP.`);
    }
  }
  if (!now && at >= 1) {
    const g = growthNeed(world, me);
    const type = g && NEED_BUILDS[g.need];
    if (g && type && g.houses >= 3) {
      now = order({ title: `Build a ${buildName(type)}`.replace(/ a ([AEIO])/, ' an $1'), why: `${g.houses} houses lack ${g.need} to grow further. Bigger houses bring technicians, taxes and GDP.`, done: false, type });
    } else if (coming.stop === 'full' && !mine.some((b) => b.type === 'house' && !b.complete)) {
      now = roomFor('house', { title: 'Build more houses', why: 'Your houses have what they need: more of them bring more workers, taxes and GDP.', act: { kind: 'houses' } });
    }
  }
  return { chapter: name, at: at + 1, of: all.length, done: steps.filter((s) => s.done).length, steps: steps.length, now, waiting: waiting.slice(0, 3), next };
}
