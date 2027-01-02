// Bottlenecks: which of your buildings have stopped or can't keep up, why, and what to do.
// Reads the world only. The map marks them, the guide card lists them.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { AGES } from '../data/ages.ts';
import type { BuildingDef } from '../data/types.ts';
import { GOODS, TRUCK_LOAD, type GoodId } from '../data/goods.ts';
import { OUTPUT_CAP, storageSpace } from '../sim/city/logistics.ts';
import { get } from '../sim/city/state.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { unlockProblem } from '../sim/city/unlocks.ts';
import { manyOf } from './finder.ts';
import { buildName, landSuits } from './buildGuide.ts';
import { flow, flows, imported, RUNNING_OUT, yearsText, type Flow } from './flows.ts';

export interface Bottleneck {
  building: number;
  x: number;
  y: number;
  icon: string;
  /** Stopped altogether (red), or only slowed down (amber). */
  stopped: boolean;
  text: string;
  fix: string;
  /** The cause is gone: the mark turns into a tick, and goes unless it comes back. */
  easing?: boolean;
}

/**
 * A building that stops and starts all the time is as stuck as one that has stopped, and gaps between
 * deliveries are normal: what counts is the share of time it is blocked, averaged over about this many
 * game seconds.
 */
const OVER = { stopped: 25, input: 60, site: 130 } as const;
/** Shown once blocked for half the time, until it is blocked for less than a quarter. */
const SHOW = 0.5;
const HIDE = 0.25;
/** Gone without a break for this many game seconds (longer where deliveries come in batches): solved, whatever the average says. */
const SOLVED = { stopped: 8, input: 15 } as const;
/** And after this many the mark shows it is getting better. */
const EASING = 3;
/** Stock of a raw good that counts as a pile. */
export const PILE = 60;

export const defs = Object.values(BUILDINGS) as BuildingDef[];
export const recipeMakes = (d: BuildingDef, g: GoodId) => (d.econ?.recipe?.out[g] ?? 0) > 0;
export const turnsInto = (d: BuildingDef, g: GoodId) => (d.econ?.recipe?.in[g] ?? 0) > 0;
export const a = (type: string) => `${/^[AEIOU]/.test(buildName(type)) ? 'an' : 'a'} ${buildName(type)}`;

/** Why a producer's goods stay where they are: the stores are full, or its truck can't keep up. */
function full(world: World, b: Building): string {
  const stores = world.buildings.filter((o) => o.owner === b.owner && o.complete && o.city && o.city.comp === b.city!.comp && o.def.econ?.storage);
  if (stores.some((o) => storageSpace(o) >= TRUCK_LOAD)) return "There is room in store, but its truck can't keep up. Click it and buy another truck, or build a Warehouse close to it.";
  const held = new Map<GoodId, number>();
  for (const o of stores) for (const [g, n] of Object.entries(o.city!.stock) as Array<[GoodId, number]>) held.set(g, (held.get(g) ?? 0) + n);
  const most = [...held].sort((p, q) => q[1] - p[1])[0];
  return `Your ${stores.length > 1 ? 'stores are' : 'Town Hall is'} full${most ? `, mostly of ${GOODS[most[0]].name.toLowerCase()}` : ''}: build a Warehouse, or use or sell more (🚢).`;
}

type Found = Omit<Bottleneck, 'building' | 'x' | 'y'> & { over: number };

function blockage(world: World, b: Building): Found | null {
  const c = b.city!;
  const s = c.status;
  const name = b.def.name;
  const mine = (type: string) => world.buildings.some((o) => o.owner === b.owner && o.type === type && o.complete);
  if (!s) return null;
  if (s.startsWith('No mining rights')) return { icon: '🤝', stopped: true, over: OVER.stopped, text: `${name}: ${s.charAt(0).toLowerCase()}${s.slice(1)}`, fix: 'Ask for mining rights again in 🤝 Diplomacy: they sign when they like you enough.' };
  if (s.startsWith('No road') || s.startsWith('Cut off')) return { icon: '🛣', stopped: true, over: OVER.stopped, text: `${name}: no road to your town`, fix: 'Draw a road (R) from it to the road by your Town Hall, or link the two by track with Rail Stations, or by water with River Docks.' };
  if (!b.complete) {
    if (s.startsWith('Waiting for a crew')) return { icon: '🚧', stopped: false, over: OVER.site, text: `${name} site: waiting for builders`, fix: 'All your crews are busy: a Construction Office adds three.' };
    if (s.startsWith('Waiting for')) return { icon: '🚧', stopped: false, over: OVER.site, text: `${name} site: ${s.charAt(0).toLowerCase()}${s.slice(1)}`, fix: 'If you have the goods, your trucks are busy: a Warehouse nearby adds more. If not, make or import them.' };
    return null;
  }
  if (s.startsWith('No workers') || s.startsWith('No staff')) return { icon: '👷', stopped: true, over: OVER.stopped, text: `${name}: no workers`, fix: 'Everyone who could work here has a job already, or lives on other roads: it needs more people of the right kind on these roads. 👷 at the top says which.' };
  if (s.startsWith('No power')) return { icon: '⚡', stopped: true, over: OVER.stopped, text: `${name}: no power`, fix: 'Build a power station on the same roads, or add to the ones you have.' };
  if (s.startsWith('Empty: waiting for food')) return { icon: '🍞', stopped: true, over: OVER.input, text: `${name}: no food to sell`, fix: 'Food comes from a Food Plant (fed by farms) or a Fishing Harbour on the same roads.' };
  if (s.startsWith('Not enough water')) {
    const pump = landSuits(world, b.owner, 'pumping_station') && !unlockProblem(world, b.owner, 'pumping_station');
    return { icon: '💧', stopped: false, over: OVER.stopped, text: `${name}: not enough water for the houses it reaches`, fix: `Your pumps give all they can (a Water Well serves 200 people, a Pumping Station 600): add ${pump ? 'a Pumping Station by the river' : 'another Water Well'} on the same roads.` };
  }
  if (s.startsWith('No water')) return { icon: '💧', stopped: true, over: OVER.stopped, text: `${name}: no water to spread`, fix: 'Build a Water Well or a Pumping Station on the same roads.' };
  if (s.startsWith('Blockaded') || s.startsWith('No route')) return { icon: '🚢', stopped: true, over: OVER.stopped, text: `${name}: ${s.charAt(0).toLowerCase()}${s.slice(1)}`, fix: 'Ships must reach it from the open sea: clear the way, or trade by road (🤝).' };
  if (s.startsWith('Storage full')) {
    const g = (Object.keys(b.def.econ!.recipe!.out) as GoodId[]).find((x) => get(c.stock, x) >= 1);
    return { icon: '📦', stopped: true, over: OVER.stopped, text: `${name}: full, nobody takes its ${g ? GOODS[g].name.toLowerCase() : 'goods'}`, fix: full(world, b) };
  }
  if (s.startsWith('Needs') && b.def.econ?.recipe) {
    const g = (Object.keys(b.def.econ.recipe.in) as GoodId[]).find((x) => get(c.stock, x) < b.def.econ!.recipe!.in[x]!);
    if (!g) return null;
    const maker = defs.find((d) => recipeMakes(d, g))?.id;
    const have = get(world.city!.players[b.owner]!.stockpile, g) >= 20;
    return {
      icon: GOODS[g].icon, stopped: true, over: OVER.input, text: `${name}: out of ${GOODS[g].name.toLowerCase()}`,
      fix: have ? 'You have some, but trucks are slow to bring it: the way is long or the roads are worn. More trucks where it is made or stored (click that building), or a Maintenance Depot for the roads; importing some (🚢) brings it to your Town Hall.' : maker ? `Build ${mine(maker) ? `another ${buildName(maker)}` : a(maker)}, or import it.` : 'Import it (🚢).',
    };
  }
  const staff = /^Short of staff \((\d+)\/(\d+)\)/.exec(s);
  if (staff && Number(staff[1]) < Number(staff[2]) / 2) return { icon: '👷', stopped: false, over: OVER.input, text: `${name}: only ${staff[1]} of ${staff[2]} workers`, fix: 'It needs more people on these roads: build houses, or make the ones you have grow.' };
  return null;
}

/** Raw goods made faster than they are used: marked on what should use them, or else on what makes them. */
function piles(world: World, me: number, mine: Building[]): Map<Building, Found> {
  const pc = world.city!.players[me]!;
  const out = new Map<Building, Found>();
  for (const [g, n] of Object.entries(pc.stockpile) as Array<[GoodId, number]>) {
    const made = get(pc.made, g);
    const used = get(pc.used, g);
    if (n < PILE || made <= used * 1.25 + 2) continue;
    // Piled up on purpose, to sell.
    if ((pc.trade[g]?.export ?? -1) >= 0 || Object.values(pc.deals).some((d) => (d[g]?.export ?? -1) >= 0)) continue;
    const users = defs.filter((d) => turnsInto(d, g) && Object.keys(d.econ!.recipe!.out).length && AGES[d.age].index <= pc.age);
    if (!users.length) continue;
    const having = mine.filter((b) => users.some((d) => d.id === b.type));
    const working = having.filter((b) => b.complete);
    if (having.length > working.length) continue; // one is on its way
    const name = GOODS[g].name;
    const rate = `${Math.round(made)} made and ${Math.round(used)} used a minute`;
    // What the ones you have could use, if they never stood idle.
    const could = working.reduce((t, b) => t + (b.def.econ!.recipe!.in[g]! * 60) / b.def.econ!.recipe!.seconds, 0);
    const type = (working[0]?.type ?? users[0]!.id) as BuildingTypeId;
    if (made > could * 1.1) {
      const text = `${name} piling up: ${Math.floor(n)} in stock, ${rate}`;
      const fix = `Build ${working.length ? `another ${buildName(type)}` : a(type)} to use it.`;
      for (const b of working.length ? working : mine.filter((x) => x.complete && recipeMakes(x.def, g))) out.set(b, { icon: GOODS[g].icon, stopped: false, over: 0, text, fix });
      continue;
    }
    // Enough of them, but idle much of the time: more of them would not help.
    for (const b of working) {
      const c = b.city!;
      const made = (Object.keys(b.def.econ!.recipe!.out) as GoodId[])[0]!;
      const fix = c.workers < (b.def.econ!.jobs?.count ?? 0) ? 'It is short of workers.' : get(c.stock, made) >= OUTPUT_CAP * 0.6 ? full(world, b) : 'Trucks bring too little at a time: buy more for what makes it, or build a Warehouse close to it.';
      out.set(b, { icon: GOODS[g].icon, stopped: false, over: 0, text: `${name} piling up: your ${b.def.name}${working.length > 1 ? 's' : ''} could use ${Math.round(could)} a minute, but used ${Math.round(used)}`, fix });
    }
  }
  return out;
}

/** What it takes to have more of a good. */
export interface Supply {
  /** You are selling it. */
  selling: boolean;
  makers: Building[];
  /** One being built. */
  coming?: Building;
  /** Units a minute the makers you have would give if nothing held them up, when that is enough but they give far less. */
  held?: number;
  /** What to build and how many, and what should feed it if that is short too. */
  def?: BuildingDef;
  more: number;
  feed?: GoodId;
  feeder?: BuildingDef;
}

export function supplyOf(world: World, me: number, f: Flow): Supply {
  const g = f.good;
  const pc = world.city!.players[me]!;
  const makers = world.buildings.filter((b) => b.owner === me && b.city && recipeMakes(b.def, g));
  const working = makers.filter((b) => b.complete);
  const could = working.reduce((t, b) => t + (b.def.econ!.recipe!.out[g]! * 60 * (b.def.econ!.extract ? b.city!.yield : 1)) / b.def.econ!.recipe!.seconds, 0);
  const selling = [pc.trade, ...Object.values(pc.deals)].some((d) => (d[g]?.export ?? -1) >= 0);
  // Best one whose input is piling up; else one like you have.
  const ways = defs.filter((d) => recipeMakes(d, g) && AGES[d.age].index <= pc.age);
  const fed = ways.find((d) => (Object.keys(d.econ!.recipe!.in) as GoodId[]).some((i) => get(pc.stockpile, i) >= PILE || flow(world, me, i).trend === 'up'));
  const def = fed ?? makers[0]?.def ?? ways[0];
  const out: Supply = { selling, makers, coming: makers.find((b) => !b.complete), def, more: 0 };
  if (could > f.need && f.made < could * 0.7) out.held = could;
  if (def) {
    // More of it takes more of what goes into it.
    out.feed = (Object.keys(def.econ!.recipe!.in) as GoodId[]).find((i) => flow(world, me, i).trend !== 'up' && get(pc.stockpile, i) < PILE);
    out.feeder = out.feed && defs.find((d) => recipeMakes(d, out.feed!));
    out.more = Math.max(1, Math.ceil((f.need - f.made) / ((def.econ!.recipe!.out[g]! * 60) / def.econ!.recipe!.seconds) - 0.1));
  }
  return out;
}

/** "about 3 more Food Plants", "another Farm", "a Sawmill". */
export function moreText(s: Supply): string {
  return s.more > 1 ? `about ${s.more} more ${manyOf(s.def!.name)}` : s.makers.some((b) => b.def === s.def) ? `another ${s.def!.name}` : a(s.def!.id);
}

/** Goods used faster than they are made, and soon gone: marked on what uses them. */
function shortages(world: World, me: number, mine: Building[]): Map<Building, Found> {
  const out = new Map<Building, Found>();
  for (const f of flows(world, me)) {
    const g = f.good;
    if (f.lasts === null || f.lasts > RUNNING_OUT || imported(world, me, g)) continue;
    const users = mine.filter((b) => b.complete && (turnsInto(b.def, g) || (b.def.econ?.service?.kind === 'market' && (g === 'food' || g === 'goods' || g === 'electronics' || g === 'pharma'))));
    const s = supplyOf(world, me, f);
    let fix = 'Import it (🚢).';
    if (s.coming) fix = `More is coming: ${/^[AEIO]/.test(s.coming.def.name) ? 'an' : 'a'} ${s.coming.def.name} is being built.`;
    else if (s.held) fix = `What you have could make ${Math.round(s.held)} a minute but makes ${Math.round(f.made)}: look for what holds up your ${s.makers[0]!.def.name}.`;
    else if (s.def) fix = `${s.selling ? 'Stop exporting it (🚢). ' : ''}Build ${moreText(s)}${s.feeder ? `, and ${a(s.feeder.id)} to feed it` : ''}, or import it (🚢).`;
    const text = `${GOODS[g].name} running out: ${Math.floor(f.stock)} left, ${Math.round(f.made)} made and ${Math.round(f.need)} needed a minute (lasts ${yearsText(f.lasts)})`;
    for (const b of users) out.set(b, { icon: GOODS[g].icon, stopped: false, over: 0, text, fix });
  }
  return out;
}

/** Follows your buildings over time, so that only lasting trouble is reported. Call about once a second. */
export class BottleneckWatch {
  /** Per building and kind of trouble: share of the time it was there lately, and whether it is shown. */
  private readonly seen = new Map<string, { building: number; share: number; shown: boolean; gone: number; found: Found }>();
  private last = -1;

  /** Lasting bottlenecks, stopped buildings first; at most one for each building. */
  update(world: World, me: number): Bottleneck[] {
    const dt = this.last < 0 ? 0 : Math.max(0, world.time - this.last);
    this.last = world.time;
    const mine = new Map(world.buildings.filter((b) => b.owner === me && b.city && b.type !== 'house').map((b) => [b.id, b]));
    const now = new Map<string, Found>();
    for (const b of mine.values()) {
      const f = blockage(world, b);
      if (f) now.set(`${b.id} ${b.complete} ${f.icon}`, f);
    }
    for (const [b, f] of piles(world, me, [...mine.values()])) now.set(`${b.id} pile ${f.icon}`, f);
    for (const [b, f] of shortages(world, me, [...mine.values()])) now.set(`${b.id} short ${f.icon}`, f);
    for (const [key, found] of now) {
      const s = this.seen.get(key);
      if (s) s.found = found;
      else this.seen.set(key, { building: Number(key.split(' ')[0]), share: 0, shown: false, gone: 0, found });
    }
    const worst = new Map<number, Found & { easing?: boolean }>();
    for (const [key, s] of this.seen) {
      const there = now.has(key);
      const { over } = s.found;
      // Piles are measured over a minute already.
      s.share = over ? s.share + ((there ? 1 : 0) - s.share) * (1 - Math.exp(-dt / over)) : there ? 1 : s.share * Math.exp(-dt / 10);
      s.gone = there ? 0 : s.gone + dt;
      // Cleared for good; to be marked again it has to last again.
      if (s.shown && s.gone >= (over === OVER.input ? SOLVED.input : SOLVED.stopped)) s.share = Math.min(s.share, HIDE * 0.9);
      s.shown = s.share > (s.shown ? HIDE : SHOW);
      if (!mine.has(s.building) || (!there && s.share < 0.02)) this.seen.delete(key);
      else if (s.shown) {
        const f = { ...s.found, easing: s.gone >= EASING };
        const had = worst.get(s.building);
        // What still holds it up before what is getting better, and a stop before a delay.
        if (!had || Number(!f.easing) * 2 + Number(f.stopped) > Number(!had.easing) * 2 + Number(had.stopped)) worst.set(s.building, f);
      }
    }
    return [...worst]
      .map(([id, { icon, stopped, text, fix, easing }]) => ({ building: id, x: mine.get(id)!.x, y: mine.get(id)!.y, icon, stopped, text, fix, easing }))
      .sort((p, q) => Number(q.stopped) - Number(p.stopped) || p.building - q.building);
  }
}
