// The pages behind the top bar, in words: for each figure up there, whether it is fine, why, and what
// to do about it, each with one button. The curves beside them show the same numbers over time.
// Reads the world only.

import { AGES } from '../data/ages.ts';
import { GOOD_IDS, GOODS, sumTiers, TRUCK_LOAD, YEAR_SECONDS, type GoodId } from '../data/goods.ts';
import { SETTLERS_IDLE } from '../sim/city/economy.ts';
import { smogIndex } from '../sim/city/energy.ts';
import { stockTotal, storageSpace } from '../sim/city/logistics.ts';
import { get, jobsOf, type Budget } from '../sim/city/state.ts';
import { buyPrice, OVERLAND, sellPrice } from '../sim/city/trade.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import type { AdviceAction } from './advisor.ts';
import { defs, moreText, recipeMakes, supplyOf, turnsInto } from './bottlenecks.ts';
import { buildName, powerChoice } from './buildGuide.ts';
import { flow, flows, imported, yearsText, type Flow } from './flows.ts';
import { towns } from './towns.ts';
import { capacity, settlers } from './population.ts';

export interface Hint {
  text: string;
  act?: AdviceAction;
  label?: string;
}

export interface Answer {
  /** Red: too little. Green: fine. Blue: more than you use. None: nothing to say. */
  tone: Flow['tone'];
  title: string;
  text: string;
  /** What to do, best first. */
  hints: Hint[];
}

const n0 = (n: number) => `${Math.round(n)}`;
const money = (n: number) => `₡${n >= 10000 ? `${(n / 1000).toFixed(0)}k` : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n)}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const PER_YEAR = YEAR_SECONDS / 60;

// ---------------------------------------------------------------------------
// Storage

export interface Stores {
  /** Units your Town Hall, warehouses, ports and stations hold and can hold. */
  held: number;
  cap: number;
  /** No store has room for one more load. */
  full: boolean;
  /** The good that takes most of the room. */
  most: { good: GoodId; amount: number } | null;
}

export function storesOf(world: World, me: number): Stores {
  const stores = world.buildings.filter((b) => b.owner === me && b.complete && b.city && b.def.econ?.storage);
  const by = GOOD_IDS.map((good) => ({ good, amount: stores.reduce((t, b) => t + get(b.city!.stock, good), 0) })).sort((p, q) => q.amount - p.amount);
  return {
    held: stores.reduce((t, b) => t + stockTotal(b.city!.stock), 0),
    cap: stores.reduce((t, b) => t + b.def.econ!.storage!, 0),
    full: stores.every((b) => storageSpace(b) < TRUCK_LOAD),
    most: by[0] && by[0].amount >= 1 ? by[0] : null,
  };
}

const worth = (world: World, me: number) => {
  const port = world.buildings.some((b) => b.owner === me && b.type === 'trade_port' && b.complete);
  return { sell: (g: GoodId) => sellPrice(world, g, me) * (port ? 1 : OVERLAND.sell), buy: (g: GoodId) => buyPrice(world, g, me) * (port ? 1 : OVERLAND.buy) };
};

/** Selling what lies above `keep`, unless you do already. */
function sell(world: World, me: number, g: GoodId, keep: number, text: string): Hint | null {
  const rule = world.city!.players[me]!.trade[g];
  if ((rule?.export ?? -1) >= 0 || (rule?.import ?? 0) > 0) return null;
  return { text, act: { kind: 'trade', good: g, import: 0, export: keep }, label: `🚢 Sell above ${keep}` };
}

export function storageAnswer(world: World, me: number): Answer {
  const s = storesOf(world, me);
  const share = s.cap ? s.held / s.cap : 1;
  const hints: Hint[] = [];
  if (s.full || share > 0.85) {
    if (s.most) {
      const g = GOODS[s.most.good];
      const h = sell(world, me, s.most.good, 100, `${g.name} takes the most room (${n0(s.most.amount)}). Selling it brings about ${money(Math.max(0, s.most.amount - 100) * worth(world, me).sell(s.most.good))} and frees that room.`);
      hints.push(h ?? { text: `${g.name} takes the most room (${n0(s.most.amount)}).`, act: { kind: 'panel', panel: `good:${s.most.good}` }, label: `${g.icon} ${g.name}` });
    }
    hints.push({ text: 'A Warehouse holds 400 more, of anything, and brings 3 trucks.', act: { kind: 'build', type: 'warehouse' }, label: 'Build Warehouse' });
  }
  const where = 'Your Town Hall, warehouses and trade ports share this room between all goods.';
  return s.full
    ? { tone: 'down', title: 'Your stores are full', text: `${where} What makes goods stops once nobody can take them.`, hints }
    : { tone: 'fit', title: `Stores ${n0(share * 100)}% full: ${n0(s.held)} of ${s.cap}`, text: `${where}${share > 0.85 ? ' When they are full, what makes goods stops.' : ''}`, hints };
}

// ---------------------------------------------------------------------------
// Goods

export interface GoodUse {
  name: string;
  count: number;
  /** Working now, and why the others are not. */
  running: number;
  trouble: string;
  at?: { x: number; y: number };
}

/** What stops a building, as a hint that leads to the page about it. */
function whyStopped(b: Building): { text: string; act?: AdviceAction; label?: string } | null {
  const s = b.city!.status;
  if (/^Needs /.test(s) && b.def.econ?.recipe) {
    const g = (Object.keys(b.def.econ.recipe.in) as GoodId[]).find((x) => get(b.city!.stock, x) < b.def.econ!.recipe!.in[x]!);
    return g ? { text: `waiting for ${GOODS[g].name.toLowerCase()}`, act: { kind: 'panel', panel: `good:${g}` }, label: `${GOODS[g].icon} ${GOODS[g].name}` } : null;
  }
  if (/^No (workers|staff)/.test(s)) return { text: 'without workers', act: { kind: 'panel', panel: 'jobs' }, label: '👷 Jobs' };
  if (/^No power/.test(s)) return { text: 'without power', act: { kind: 'panel', panel: 'power' }, label: '⚡ Power' };
  if (/^(No road|Cut off)/.test(s)) return { text: 'without a road', act: { kind: 'goto', x: b.x, y: b.y }, label: 'Show' };
  if (/^Storage full/.test(s)) return { text: 'full: nobody takes what it makes', act: { kind: 'panel', panel: 'goods' }, label: '📦 Stores' };
  if (/^Empty/.test(s)) return { text: 'with nothing to sell' };
  return null;
}

/** Your buildings of these kinds, one line each. */
function uses(list: Building[]): GoodUse[] {
  const by = new Map<string, Building[]>();
  for (const b of list) by.set(b.type, [...(by.get(b.type) ?? []), b]);
  return [...by.values()].map((bs) => {
    const stuck = bs.filter((b) => b.complete).map((b) => ({ b, why: whyStopped(b) })).filter((x) => x.why);
    const sites = bs.filter((b) => !b.complete).length;
    const reasons = new Map<string, number>();
    for (const { why } of stuck) reasons.set(why!.text, (reasons.get(why!.text) ?? 0) + 1);
    const trouble = [...reasons].map(([t, n]) => `${n} ${t}`);
    if (sites) trouble.push(`${sites} being built`);
    const bad = bs.filter((b) => b.complete && b.def.econ?.extract && b.city!.yield < 0.5).length;
    if (bad) trouble.push(`${bad} on poor land`);
    const at = stuck[0]?.b ?? bs[0]!;
    return { name: bs[0]!.def.name, count: bs.length, running: bs.length - stuck.length - sites, trouble: trouble.join(', '), at: { x: at.x, y: at.y } };
  });
}

export interface GoodPage extends Answer {
  flow: Flow;
  stores: Stores;
  /** Where the stock lies: in store, with who makes it, and with who uses or sells it. */
  store: number;
  atMakers: number;
  atUsers: number;
  makers: GoodUse[];
  users: GoodUse[];
}

export function goodPage(world: World, me: number, good: GoodId): GoodPage {
  const pc = world.city!.players[me]!;
  const f = flow(world, me, good);
  const g = GOODS[good];
  const low = g.name.toLowerCase();
  const mine = world.buildings.filter((b) => b.owner === me && b.city && b.type !== 'house');
  const makers = mine.filter((b) => recipeMakes(b.def, good));
  const shops = good === 'food' || good === 'goods' || good === 'electronics' || good === 'pharma';
  const users = mine.filter((b) => turnsInto(b.def, good) || (b.def.econ?.supplies?.[good] ?? 0) > 0 || (shops && b.def.econ?.service?.kind === 'market'));
  const lie = (list: Building[]) => list.reduce((t, b) => t + get(b.city!.stock, good), 0);
  const store = lie(mine.filter((b) => b.complete && b.def.econ?.storage));
  const stores = storesOf(world, me);
  const price = worth(world, me);
  const rule = pc.trade[good] ?? { import: 0, export: -1 };
  const deal = Object.values(pc.deals).some((d) => (d[good]?.export ?? -1) >= 0);
  const hints: Hint[] = [];
  // Building sites wait for materials too, which "needed a minute" does not count.
  const sites = mine.reduce((t, b) => t + (b.complete ? 0 : Math.max(0, (b.def.econ?.materials?.[good] ?? 0) - get(b.city!.delivered, good) - get(b.city!.incoming, good))), 0);
  const waiting = sites > f.stock;
  // Nothing made and nothing used looks calm, but not to the factory that waits for it.
  const starved = f.tone === 'idle' ? users.filter((b) => b.complete && whyStopped(b)?.text === `waiting for ${low}`) : [];
  const poor = makers.filter((b) => b.complete && b.def.econ?.extract && b.city!.yield < 0.5);

  /** The first thing that holds up buildings of a list, most common cause first. */
  const holdUp = (list: Building[], what: string, skip?: RegExp) => {
    const stuck = list.filter((b) => b.complete).map(whyStopped).filter((w) => w && !(skip && skip.test(w.text))) as Hint[];
    const count = new Map<string, number>();
    for (const w of stuck) count.set(w.text, (count.get(w.text) ?? 0) + 1);
    const top = [...count].sort((p, q) => q[1] - p[1])[0];
    if (!top) return;
    const w = stuck.find((x) => x.text === top[0])!;
    const all = list.filter((b) => b.complete);
    const who = all.every((b) => b.def === all[0]!.def) ? `${all[0]!.def.name}${all.length > 1 ? 's' : ''}` : `buildings that ${what} it`;
    hints.push({ text: all.length === 1 ? `Your ${who} is ${top[0]} right now.` : `${top[1]} of your ${all.length} ${who} ${top[1] === 1 ? 'is' : 'are'} ${top[0]} right now.`, act: w.act, label: w.label });
  };

  let title: string;
  let text = '';
  let tone = f.tone;
  const rates = `${n0(f.made)} made, ${n0(f.need)} needed a minute`;
  if (f.tone === 'down' || waiting || starved.length) {
    tone = 'down';
    const s = supplyOf(world, me, f);
    title = f.tone === 'down' ? `Too little ${low}: ${rates}` : starved.length ? `Your ${starved[0]!.def.name} stands still: it has no ${low}` : `Building sites wait for ${n0(sites - f.stock)} more ${low}`;
    text = f.tone === 'down' && f.lasts !== null ? (f.stock < 20 ? 'Almost nothing is left in stock.' : `Your stock lasts ${yearsText(f.lasts)}.`) : '';
    if (rule.export >= 0) hints.push({ text: `You sell it above ${rule.export} while you are short of it.`, act: { kind: 'trade', good, import: rule.import, export: -1 }, label: '🚢 Stop selling' });
    else if (deal) hints.push({ text: 'A deal with a city-state sells it while you are short of it.', act: { kind: 'panel', panel: 'diplomacy' }, label: '🤝 Deals' });
    holdUp(makers, 'make');
    if (poor.length) hints.push({ text: `Your ${poor[0]!.def.name} stands on poor land and gives ${n0(poor[0]!.city!.yield * 100)}% of what it could: a better spot is worth more.`, act: { kind: 'goto', x: poor[0]!.x, y: poor[0]!.y }, label: 'Show' });
    if (s.coming) hints.push({ text: `A ${s.coming.def.name} is being built.`, act: { kind: 'goto', x: s.coming.x, y: s.coming.y }, label: 'Show' });
    // More buildings don't help while the ones you have stand still.
    const enough = f.tone === 'down' && f.soon !== null && f.soon.tone !== 'down';
    if (enough) hints.push({ text: `Once what is being built works: ${n0(f.soon!.made)} made, ${n0(f.soon!.need)} needed. That should be enough.` });
    if (s.def && !enough && (!s.held || poor.length)) {
      hints.push({ text: `Build ${moreText(s)}.`, act: { kind: 'build', type: s.def.id }, label: `Build ${s.def.name}` });
      if (s.feed) hints.push({ text: `${s.more > 1 ? 'They need' : 'It needs'} more ${GOODS[s.feed].name.toLowerCase()} too: there is none to spare.`, act: { kind: 'panel', panel: `good:${s.feed}` }, label: `${GOODS[s.feed].icon} ${GOODS[s.feed].name}` });
    }
    const gap = Math.max(0, f.need - f.made);
    if (rule.import < 100) hints.push({ text: gap ? `Or buy the gap: about ${money(gap * PER_YEAR * price.buy(good))} a year.` : `Or buy it: about ${money(price.buy(good))} each.`, act: { kind: 'trade', good, import: 100, export: -1 }, label: '🚢 Import up to 100' });
    else hints.push({ text: `You import it up to ${rule.import}, but that does not keep up.`, act: { kind: 'panel', panel: 'trade' }, label: '🚢 Trade' });
  } else if (f.tone === 'up') {
    const net = f.made - f.need;
    title = `More ${low} than you use: ${rates}`;
    const room = stores.cap - stores.held;
    const selling = rule.export >= 0 || deal;
    text = selling ? 'You sell it, but slower than it piles up.' : stores.full ? 'Your stores are full: what makes it will stop.' : `It fills the room left in your stores (${n0(room)}) in ${yearsText(room / net / PER_YEAR)}.`;
    holdUp(users, 'use');
    const ways = defs.filter((d) => turnsInto(d, good) && Object.keys(d.econ!.recipe!.out).length && AGES[d.age].index <= pc.age);
    const have = ways.find((d) => users.some((b) => b.def === d));
    const could = users.filter((b) => b.complete && turnsInto(b.def, good)).reduce((t, b) => t + (b.def.econ!.recipe!.in[good]! * 60) / b.def.econ!.recipe!.seconds, 0);
    const def = have ?? ways[0];
    if (rule.import > 0) hints.push({ text: `You still import it up to ${rule.import}.`, act: { kind: 'trade', good, import: 0, export: rule.export }, label: '🚢 Stop importing' });
    // Worth it once there is enough over to keep a good part of one busy.
    if (def && f.made - could > (def.econ!.recipe!.in[good]! * 60 * 0.3) / def.econ!.recipe!.seconds) {
      const makes = GOODS[(Object.keys(def.econ!.recipe!.out) as GoodId[])[0]!].name.toLowerCase();
      hints.push({ text: `A${have ? 'nother' : /^[AEIOU]/.test(def.name) ? 'n' : ''} ${def.name} turns it into ${makes}.`, act: { kind: 'build', type: def.id }, label: `Build ${def.name}` });
    }
    const s = sell(world, me, good, 50, `Selling the extra brings about ${money(net * PER_YEAR * price.sell(good))} a year.`);
    if (s && !deal && (net * PER_YEAR * price.sell(good) >= 50 || stores.full)) hints.push(s);
  } else if (f.tone === 'fit') {
    title = f.trend === 'down' ? `Imports cover the ${low} you lack: ${rates}` : f.trend === 'up' ? `You sell the ${low} you don't need: ${rates}` : `${g.name} is in balance: ${rates}`;
    if (f.trend === 'down') text = `That costs about ${money((f.need - f.made) * PER_YEAR * price.buy(good))} a year.`;
    holdUp(makers, 'make', /full/);
  } else {
    title = f.stock >= 1 ? `${n0(f.stock)} ${low} in stock, not moving` : `You have no ${low}`;
    text = g.description;
    if (makers.length) holdUp(makers, 'make');
  }
  if (stores.full) hints.push({ text: 'Your stores are full, so nothing more can be put away.', act: { kind: 'panel', panel: 'goods' }, label: '📦 Stores' });
  // The good's own makers full while there is room elsewhere: trucks, not storage.
  else if (makers.some((b) => /^Storage full/.test(b.city!.status)) && !hints.some((h) => /full/.test(h.text))) hints.push({ text: 'Makers fill up although your stores have room: trucks fetch it too slowly. Click one to buy it another truck, or look for long or worn roads.', act: { kind: 'heat', overlay: 'roads' }, label: '🗺 Roads' });
  else hints.forEach((h) => {
    if (/full: nobody/.test(h.text)) Object.assign(h, { text: h.text.replace('full: nobody takes what it makes', 'full although your stores have room: trucks fetch it too slowly'), act: { kind: 'heat', overlay: 'roads' }, label: '🗺 Roads' });
  });
  return { tone, title, text, hints, flow: f, stores, store, atMakers: lie(makers), atUsers: Math.max(0, f.stock - store - lie(makers)), makers: uses(makers), users: uses(users) };
}

// ---------------------------------------------------------------------------
// People and jobs

/** A workplace worth building now: what makes the good you are shortest of, or a plain one. */
function workplace(world: World, me: number): { type: string; why: string } {
  for (const f of flows(world, me)) {
    if (f.tone !== 'down' || imported(world, me, f.good)) continue;
    const s = supplyOf(world, me, f);
    if (s.def?.econ?.jobs && !s.held && !s.coming) return { type: s.def.id, why: `${GOODS[f.good].name} is short, and a ${s.def.name} employs ${s.def.econ.jobs.count}.` };
  }
  const pc = world.city!.players[me]!;
  const has = (t: string) => world.buildings.some((b) => b.owner === me && b.type === t);
  // Technicians want skilled jobs.
  if (pc.workforce[1] - pc.employed[1] > (sumTiers(pc.workforce) - sumTiers(pc.employed)) / 2) {
    const type = has('research_institute') ? 'steel_mill' : 'research_institute';
    return { type, why: `Most of them are technicians: a ${buildName(type)} has skilled jobs.` };
  }
  const type = has('sawmill') ? 'quarry' : 'sawmill';
  return { type, why: `A ${buildName(type)} gives work, and you can sell what it makes.` };
}

export function jobsAnswer(world: World, me: number): Answer {
  const pc = world.city!.players[me]!;
  const force = sumTiers(pc.workforce);
  const at = sumTiers(pc.employed);
  const idle = force - at;
  const open = sumTiers(pc.jobs) - at;
  const cap = capacity(world, me);
  const soon = cap.jobsSoon ? ` ${plural(cap.jobsSoon, 'job')} more once your building sites are done.` : '';
  if (!force && !open) return { tone: 'idle', title: 'Nobody works yet', text: 'About half of your people work. They need houses and workplaces on the same roads.', hints: [] };
  if (idle > Math.max(2, force * 0.05) && open > Math.max(2, force * 0.05)) {
    const list = towns(world, me);
    // What could be filled today first: people and jobs that only lack a link.
    const worst = list.find((t) => t.cause.includes('roads')) ?? list.find((t) => t.cause.includes('skill')) ?? list.find((t) => t.text);
    return { tone: 'down', title: `${idle} people without work, though ${plural(open, 'job')} ${open === 1 ? 'is' : 'are'} open`, text: `${worst?.text ? `${worst.name}: ${worst.text}.` : ''} How far people live does not matter, only whether the roads join up.`, hints: [...(worst?.join ? [{ text: 'The two towns come closest here.', act: { kind: 'goto', ...worst.join } as AdviceAction, label: 'Show' }] : worst?.cause.includes('skill') ? [{ text: 'What houses need to raise more skilled people.', act: { kind: 'panel', panel: 'people' } as AdviceAction, label: '👥 People' }] : []), { text: 'The map shows each town and what its workplaces lack.', act: { kind: 'heat', overlay: 'work' }, label: '🗺 Map' }] };
  }
  if (idle > Math.max(2, force * SETTLERS_IDLE)) {
    const w = workplace(world, me);
    return { tone: 'up', title: `${idle} people are out of work`, text: `More than ${n0(SETTLERS_IDLE * 100)}% of your ${force} workers are idle: nobody moves in until there is work.${soon}`, hints: [{ text: w.why, act: { kind: 'build', type: w.type }, label: `Build ${buildName(w.type)}` }] };
  }
  if (open > Math.max(2, sumTiers(pc.jobs) * 0.05)) {
    const s = settlers(world, me);
    const hint: Hint = s.stop === 'unhappy' ? { text: `${s.text}.`, act: { kind: 'panel', panel: 'mood' }, label: 'See why' }
      : s.room > open * 2 ? { text: `Your houses have room for ${s.room} more people: they are on their way.` }
      : { text: 'Your houses are too full for the people you need.', act: { kind: 'build', type: 'house' }, label: 'Build Houses' };
    return { tone: 'down', title: `${plural(open, 'job')} unfilled`, text: 'Workplaces that lack people run slower.', hints: [hint] };
  }
  return { tone: 'fit', title: 'Work for nearly everyone', text: `${at} of ${force} workers have a job, and ${open ? plural(open, 'job') : 'no job'} ${open === 1 ? 'is' : 'are'} open.${soon} To grow, add houses and workplaces together.`, hints: [] };
}

/** Workplaces short of people, worst first. */
export function understaffed(world: World, me: number): Array<{ name: string; count: number; workers: number; jobs: number; at: { x: number; y: number } }> {
  const by = new Map<string, { name: string; count: number; workers: number; jobs: number; at: { x: number; y: number } }>();
  for (const b of world.buildings) {
    if (b.owner !== me || !b.complete || !b.city || !b.def.econ?.jobs || b.city.workers >= jobsOf(b)) continue;
    const r = by.get(b.type) ?? { name: b.def.name, count: 0, workers: 0, jobs: 0, at: { x: b.x, y: b.y } };
    r.count++;
    r.workers += b.city.workers;
    r.jobs += jobsOf(b);
    by.set(b.type, r);
  }
  return [...by.values()].sort((p, q) => q.jobs - q.workers - (p.jobs - p.workers));
}

export function peopleAnswer(world: World, me: number): Answer {
  const pc = world.city!.players[me]!;
  const pop = sumTiers(pc.population);
  const s = settlers(world, me);
  const cap = capacity(world, me);
  if (s.stop === 'jobs') {
    const w = workplace(world, me);
    return { tone: 'up', title: 'Nobody moves in: there is no work', text: `Your houses have room for ${s.room} more people. Build workplaces, not houses.`, hints: [{ text: w.why, act: { kind: 'build', type: w.type }, label: `Build ${buildName(w.type)}` }, { text: 'How many work, and where people are missing.', act: { kind: 'panel', panel: 'jobs' }, label: '👷 Jobs' }] };
  }
  if (s.stop === 'unhappy') return { tone: 'down', title: s.text, text: s.why, hints: [{ text: 'What weighs on them, and the maps that show it.', act: { kind: 'panel', panel: 'mood' }, label: '😟 See why' }] };
  if (s.stop === 'full' || !cap.places) {
    const soon = cap.placesSoon ? ` ${cap.placesSoon} more places are being built.` : '';
    return { tone: cap.placesSoon ? 'fit' : 'down', title: cap.places ? 'Your houses are full' : 'Nobody lives here yet', text: `${cap.places ? s.why : 'Settlers move into houses along your roads.'}${soon}`, hints: [{ text: 'More houses.', act: { kind: 'build', type: 'house' }, label: 'Build Houses' }, ...(cap.places ? [{ text: 'Or help the ones you have grow: houses that have what they need hold more people.', act: { kind: 'panel', panel: 'mood' } as AdviceAction, label: 'What they lack' }] : [])] };
  }
  return { tone: 'fit', title: `People are moving in: ${pop} of ${cap.places} places taken`, text: `Your jobs attract about ${cap.jobsFor} people.`, hints: [] };
}

// ---------------------------------------------------------------------------
// Power

export function powerAnswer(world: World, me: number): Answer {
  const pc = world.city!.players[me]!;
  const made = pc.powerSupply;
  const need = pc.powerDemand;
  const dark = pc.powerDark ?? 0;
  const plants = world.buildings.filter((b) => b.owner === me && b.complete && b.city && (b.def.econ?.power ?? 0) < 0);
  const type = powerChoice(world, me);
  const build: Hint = { text: 'Add power.', act: { kind: 'build', type }, label: `Build ${buildName(type)}` };
  const hints: Hint[] = [];
  const stuck = plants.map(whyStopped).filter((w) => w?.act);
  if (stuck.length) hints.push({ text: `${plural(stuck.length, 'power plant')} ${stuck.length === 1 ? 'is' : 'are'} ${stuck[0]!.text} right now.`, act: stuck[0]!.act, label: stuck[0]!.label });
  const map: Hint = { text: 'The map shows who is without.', act: { kind: 'heat', overlay: 'power' }, label: '🗺 Map' };
  let a: Answer;
  if (!made && !need) a = { tone: 'idle', title: 'No power yet', text: 'Houses with food and water grow, and then want power; so does heavy industry.', hints: [build] };
  else if (dark > 0.5 && made >= need) a = { tone: 'down', title: `${n0(dark)} MW of buildings have no power`, text: 'You make enough, but not on their roads: power travels along roads. Join them to the roads of a power plant.', hints: [map, ...hints] };
  else if (dark > 0.5) a = { tone: 'down', title: `Too little power: ${n0(made)} MW made, ${n0(need)} needed`, text: 'Houses without power shrink, and factories stop.', hints: [...hints, build, map] };
  else if (need > made + 0.5) {
    const secs = (pc.storeLevel ?? 0) / (need - made);
    a = { tone: 'down', title: `Running on stored power: ${n0(made)} MW made, ${n0(need)} needed`, text: `At this rate storage lasts ${secs < 60 ? `${n0(secs)} seconds` : `${(secs / 60).toFixed(1)} minutes`} of game time. Fine for a night or a calm spell.`, hints: [...hints, build] };
  } else if (need > made * 0.85) a = { tone: 'fit', title: `Nearly all your power is used: ${n0(need)} of ${n0(made)} MW`, text: 'Add some before the next houses grow.', hints: [...hints, build] };
  else a = { tone: 'fit', title: `Enough power: ${n0(need)} of ${n0(made)} MW used`, text: `There is room for ${n0(made - need)} MW more.`, hints };
  const smog = smogIndex(world, me);
  if (smog > 0.3) a.hints.push({ text: `Burning oil makes smog: it costs about ${n0(Math.min(1.5, smog) * 10)}% happiness, and lives. Hydro and wind are clean.`, act: { kind: 'panel', panel: 'policy' }, label: '📜 Energy' });
  return a;
}

/** Where your power comes from: made now and at best, per kind of plant. */
export function powerSources(world: World, me: number): Array<{ name: string; count: number; now: number; best: number }> {
  const by = new Map<string, { name: string; count: number; now: number; best: number }>();
  for (const b of world.buildings) {
    const mw = -(b.def.econ?.power ?? 0);
    if (b.owner !== me || !b.complete || !b.city || mw <= 0) continue;
    const r = by.get(b.type) ?? { name: b.def.name, count: 0, now: 0, best: 0 };
    r.count++;
    r.now += b.city.powerOut;
    r.best += mw;
    by.set(b.type, r);
  }
  return [...by.values()].sort((p, q) => q.now - p.now);
}

// ---------------------------------------------------------------------------
// Money

/** Income less running costs (without construction) a year: last year's, or this one's so far scaled up. */
export function runningBalance(world: World, me: number): { earned: number; spent: number; net: number } {
  const pc = world.city!.players[me]!;
  const last = pc.lastYear.taxes + pc.lastYear.upkeep > 0;
  const share = (world.time % YEAR_SECONDS) / YEAR_SECONDS;
  const y: Budget = last ? pc.lastYear : pc.year;
  const k = last ? 1 : share > 0.05 ? 1 / share : 0;
  const earned = (y.taxes + y.trade) * k;
  const spent = (y.imports + y.upkeep + y.roads + y.military) * k;
  return { earned, spent, net: earned - spent };
}

export function moneyAnswer(world: World, me: number): Answer {
  const pc = world.city!.players[me]!;
  const { earned, spent, net } = runningBalance(world, me);
  const hints: Hint[] = [];
  const costs = ([['Imports', pc.lastYear.imports, 'trade'], ['Building upkeep', pc.lastYear.upkeep, ''], ['Road upkeep', pc.lastYear.roads, ''], ['The military', pc.lastYear.military, '']] as Array<[string, number, string]>).sort((p, q) => q[1] - p[1])[0]!;
  if (net < 0) {
    if (costs[1] > 0) hints.push({ text: `${costs[0]} cost${costs[0] === 'Imports' ? '' : 's'} the most: ${money(costs[1])} last year.`, ...(costs[2] ? { act: { kind: 'panel', panel: costs[2] } as AdviceAction, label: '🚢 Trade' } : {}) });
    const extra = flows(world, me).filter((f) => f.tone === 'up').sort((p, q) => (q.made - q.need) * worth(world, me).sell(q.good) - (p.made - p.need) * worth(world, me).sell(p.good))[0];
    if (extra) {
      const h = sell(world, me, extra.good, 50, `${GOODS[extra.good].name} piles up: selling the extra brings about ${money((extra.made - extra.need) * PER_YEAR * worth(world, me).sell(extra.good))} a year.`);
      if (h) hints.push(h);
    }
    hints.push({ text: 'Raising taxes brings money at once, but costs happiness.' });
    const years = pc.credits / -net;
    return { tone: 'down', title: `You lose ${money(-net)} a year`, text: `${money(earned)} comes in and ${money(spent)} goes out, before construction. ${pc.credits > 0 ? `Your ${money(pc.credits)} last ${yearsText(years)}.` : 'You are in debt.'}`, hints };
  }
  if (pc.credits > 15000 && pc.credits > net * 3) {
    const w = workplace(world, me);
    hints.push({ text: `Money is not what holds you back. ${w.why}`, act: { kind: 'build', type: w.type }, label: `Build ${buildName(w.type)}` });
    return { tone: 'up', title: `${money(pc.credits)} lies unused, and you gain ${money(net)} a year`, text: 'Put it to work: buildings that make what you lack, more land, or research.', hints };
  }
  return { tone: 'fit', title: `You gain ${money(net)} a year`, text: `${money(earned)} comes in and ${money(spent)} goes out, before construction.`, hints };
}
