// The whole economy on one page: raw materials, industry, services and people, with what flows between
// them. Works out who feeds whom and lays it out in columns; the 📊 panel draws it. Reads the world only.

import { AGES } from '../data/ages.ts';
import { BUILDINGS } from '../data/buildings.ts';
import { CONSUMPTION, HOUSE_LEVELS, houseLevelAge, type HouseNeed } from '../data/city.ts';
import { GOODS, GOOD_IDS, sumTiers, type GoodId } from '../data/goods.ts';
import type { BuildingDef, ServiceKind } from '../data/types.ts';
import { get, jobsOf } from '../sim/city/state.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { PILE, type Bottleneck } from './bottlenecks.ts';
import { flow, imported, TONE_MARK, yearsText, type Flow } from './flows.ts';
import { capacity } from './population.ts';

export type Sector = 'primary' | 'secondary' | 'tertiary' | 'people';
export type Health = 'ok' | 'slow' | 'stopped' | 'missing';

export interface EcoNode {
  id: string;
  sector: Sector;
  col: number;
  icon: string;
  title: string;
  lines: string[];
  health: Health;
  /** What is wrong, in a few words, and what to do about it. */
  note: string;
  fix: string;
  /** Where to look on the map, and the kinds of building the card stands for. */
  at?: { x: number; y: number };
  types?: string[];
  /** Building to order, for a missing link. */
  build?: string;
  x: number;
  y: number;
  h: number;
}

export interface EcoLink {
  from: string;
  to: string;
  /** Units a minute (0: not measured, or nothing moved). */
  rate: number;
  /** down: short of it. fit: in balance. up: more than is used. idle: nothing moving, or not there yet. */
  state: Flow['tone'];
  text: string;
  /** What the state will be once what is being built works, when that is known to change something. */
  soon?: Flow['tone'];
  /** The good that flows along it, if it is one. */
  good?: GoodId;
  /** Points it runs through, left to right. */
  path: Array<[number, number]>;
}

export interface SectorSummary {
  sector: Sector;
  name: string;
  about: string;
  workers: number;
  jobs: number;
  stopped: number;
  slow: number;
  x: number;
  width: number;
}

export interface EconomyGraph {
  nodes: EcoNode[];
  links: EcoLink[];
  sectors: SectorSummary[];
  width: number;
  height: number;
}

export const CARD = 184;
const GAP = 64;
const ROW = 14;
const TOP = 58;

const defs = Object.values(BUILDINGS) as BuildingDef[];
const goodsOf = (s: Partial<Record<GoodId, number>> | undefined) => Object.keys(s ?? {}) as GoodId[];
const makes = (d: BuildingDef) => goodsOf(d.econ?.recipe?.out);
const takes = (d: BuildingDef) => goodsOf(d.econ?.recipe?.in);
const isPower = (d: BuildingDef) => !!d.econ?.powerKind;
const SHOPPING = ['food', 'goods', 'electronics', 'pharma'] as const;
const SERVICES: Record<ServiceKind, [string, string]> = {
  water: ['💧', 'water'], market: ['🍞', 'a market'], police: ['🚓', 'police'], health: ['🏥', 'a clinic'], school: ['🎓', 'a school'], data: ['📡', 'data'], university: ['🏛', 'a university'],
} as Record<ServiceKind, [string, string]>;

/** Steps from raw material: 0 dug, grown or caught, 1 made from that, and so on. */
function stage(d: BuildingDef): number {
  if (d.econ?.extract) return 0;
  return 1 + Math.max(0, ...takes(d).map((g) => Math.min(...defs.filter((m) => makes(m).includes(g)).map(stage))));
}

function sectorOf(d: BuildingDef): Sector {
  if (d.econ?.extract) return 'primary';
  return makes(d).length || isPower(d) || d.econ?.waterSupply ? 'secondary' : 'tertiary';
}

export function economyGraph(world: World, me: number, problems: readonly Bottleneck[]): EconomyGraph {
  const pc = world.city!.players[me]!;
  const mine = world.buildings.filter((b) => b.owner === me && b.city && b.def.econ);
  const houses = mine.filter((b) => b.type === 'house' && b.complete);
  const nodes = new Map<string, EcoNode>();
  const links: EcoLink[] = [];
  const flowOf = new Map<GoodId, Flow>(GOOD_IDS.map((g) => [g, flow(world, me, g)]));
  const rules = [pc.trade, ...Object.values(pc.deals)];
  const exported = (g: GoodId) => rules.some((r) => (r[g]?.export ?? -1) >= 0);

  const stateOf = (g: GoodId) => flowOf.get(g)!.tone;
  const soonOf = (g: GoodId) => flowOf.get(g)!.soon;
  const arrow = (g: GoodId) => ` ${TONE_MARK[stateOf(g)]}${soonOf(g) && soonOf(g)!.tone !== stateOf(g) ? ` ⇢ ${TONE_MARK[soonOf(g)!.tone]}` : ''}`;
  const goodText = (g: GoodId) => {
    const f = flowOf.get(g)!;
    return `${GOODS[g].name}: ${Math.round(f.made)} made and ${Math.round(f.need)} needed a minute, ${Math.floor(f.stock)} in stock${f.lasts !== null ? `, lasts ${yearsText(f.lasts)}` : ''}${f.soon ? `. Once what is being built works: ${Math.round(f.soon.made)} made, ${Math.round(f.soon.need)} needed` : ''}`;
  };
  const add = (n: Pick<EcoNode, 'id' | 'sector' | 'icon' | 'title'> & Partial<EcoNode>): EcoNode => {
    const node: EcoNode = { col: 0, lines: [], health: 'ok', note: '', fix: '', x: 0, y: 0, h: 0, ...n };
    nodes.set(node.id, node);
    return node;
  };
  const link = (from: string, to: string, rate: number, state: EcoLink['state'], text: string, good?: GoodId) => {
    const there = nodes.get(from)?.health !== 'missing' && nodes.get(to)?.health !== 'missing';
    if (nodes.has(from) && nodes.has(to)) links.push({ from, to, rate, state: there || state === 'down' ? state : 'idle', text, good, soon: good && soonOf(good)?.tone, path: [] });
  };
  /** A link of the chain you don't have yet. */
  const missing = (d: BuildingDef, note: string) => {
    if (!nodes.has(d.id)) add({ id: d.id, sector: sectorOf(d), icon: '➕', title: d.name, health: 'missing', note, fix: `Build one: ${d.description}`, build: d.id });
  };

  // One card for each kind of building; power stations share one.
  const groups = new Map<string, Building[]>();
  for (const b of mine) {
    const d = b.def;
    if (!(makes(d).length || isPower(d) || d.econ!.waterSupply || d.econ!.service)) continue;
    const id = isPower(d) ? 'power' : b.type;
    groups.set(id, [...(groups.get(id) ?? []), b]);
  }
  const problemOf = new Map(problems.map((p) => [p.building, p]));
  /** What each kind could turn out or take a minute, to share the measured total between kinds. */
  const could = (id: string, g: GoodId, side: 'in' | 'out') =>
    (groups.get(id) ?? []).reduce((t, b) => {
      const e = b.def.econ!;
      if (!b.complete || !e.recipe) return t;
      return t + (((e.recipe[side][g] ?? 0) * 60) / e.recipe.seconds) * (e.extract ? b.city!.yield : 1) * (e.jobs ? Math.min(1, b.city!.workers / e.jobs.count) : 1);
    }, 0);
  const makersOf = (g: GoodId) => [...groups].filter(([, l]) => l.some((b) => makes(b.def).includes(g))).map(([id]) => id);
  const usersOf = (g: GoodId) => [...groups].filter(([, l]) => l.some((b) => takes(b.def).includes(g))).map(([id]) => id);
  const share = (id: string, all: string[], g: GoodId, side: 'in' | 'out') => {
    const total = all.reduce((t, x) => t + could(x, g, side), 0);
    return total > 0 ? could(id, g, side) / total : 1 / all.length;
  };

  for (const [id, list] of groups) {
    const done = list.filter((b) => b.complete);
    const d = list[0]!.def;
    const node = add({ id, sector: sectorOf(d), icon: id === 'power' ? '⚡' : '🏭', title: id === 'power' ? 'Power' : d.name, at: { x: list[0]!.x, y: list[0]!.y }, types: [...new Set(list.map((b) => b.type))] });
    if (done.length > 1) node.title += ` ×${done.length}`;
    if (list.length > done.length) {
      const more = makes(d).map((g) => [g, list.reduce((t, b) => t + (b.complete ? 0 : ((b.def.econ!.recipe!.out[g] ?? 0) * 60 * (b.def.econ!.extract ? b.city!.yield : 1)) / b.def.econ!.recipe!.seconds), 0)] as const).filter(([, n]) => n > 0);
      node.lines.push(`🚧 ${list.length - done.length} being built${more.length ? `: +${more.map(([g, n]) => `${Math.round(n)} ${GOODS[g].icon}`).join(' ')}` : ''}`);
    }
    if (id === 'power') {
      node.lines.push(`${Math.round(pc.powerSupply)} MW made, ${Math.round(pc.powerDemand)} needed`);
      const dry = done.find((b) => b.city!.status.startsWith('Needs'));
      if (dry) Object.assign(node, { health: 'slow', note: `${dry.def.name} ${dry.city!.status.replace('Needs', 'is out of')}`, fix: 'Fuel comes by truck, and one truck on a long or worn road is too slow. Import more of it (it comes to your Town Hall), or repair the roads with a Maintenance Depot.', at: { x: dry.x, y: dry.y } });
      else if (done.length && (pc.powerDark ?? 0) > 0) Object.assign(node, { health: 'slow', note: `${Math.round(pc.powerDark!)} MW without power`, fix: 'Build more power, or connect the roads of the dark buildings to a power station.' });
    }
    if (done.length) {
      for (const g of makes(d)) {
        const f = flowOf.get(g)!;
        const all = makersOf(g);
        const out = f.made * share(id, all, g, 'out');
        node.lines.push(`${GOODS[g].icon} makes ${Math.round(out)}${all.length > 1 ? ` of ${Math.round(f.made)}` : ''}, ${f.need > f.used + 1 ? `needed ${Math.round(f.need)}` : `used ${Math.round(f.used)}`}`, `${Math.floor(f.stock)} in stock${arrow(g)}`);
      }
      const svc = d.econ!.service;
      if (svc) node.lines.push(`serves ${Math.round(done.reduce((t, b) => t + b.city!.served, 0))} of ${done.length * svc.capacity}`);
      if (d.econ!.waterSupply) node.lines.push(`pumps for ${done.length * d.econ!.waterSupply} people`);
    }
    node.icon = makes(d)[0] ? GOODS[makes(d)[0]!].icon : d.econ!.waterSupply ? '💧' : svcIcon(d) ?? node.icon;
    // The worst trouble at any of them.
    const bad = list.map((b) => problemOf.get(b.id)).filter((p) => p !== undefined).sort((p, q) => Number(q.stopped) - Number(p.stopped));
    if (bad.length) {
      const p = bad[0]!;
      const n = bad.filter((q) => q.stopped === p.stopped).length;
      const text = p.text.startsWith(`${d.name}: `) ? p.text.slice(d.name.length + 2) : p.text;
      // One of several stopped slows the kind down; all of them stop it.
      Object.assign(node, { health: p.stopped && n >= done.length ? 'stopped' : 'slow', note: n < done.length && done.length > 1 ? `${n} of ${done.length}: ${text}` : text, fix: p.fix, at: { x: p.x, y: p.y } });
    }
  }

  // People.
  const cap = capacity(world, me);
  const lacking = (kind: string, level: 'now' | 'next') =>
    houses.filter((h) => {
      const l = h.city!.level + (level === 'next' ? 1 : 0);
      return houseLevelAge(l) <= pc.age && ((HOUSE_LEVELS[l]?.needs ?? []) as readonly string[]).includes(kind) && !h.city!.needs[kind as HouseNeed];
    }).length;
  const homes = add({ id: 'homes', sector: 'people', icon: '👥', title: 'Homes', at: houses[0], types: ['house'] });
  homes.lines.push(`${sumTiers(pc.population)} people, ${cap.places} places`, `${sumTiers(pc.employed)} at work, ${Math.max(0, sumTiers(pc.workforce) - sumTiers(pc.employed))} without`, `${Math.round(pc.happiness * 100)}% happy`);
  /** Houses that lack something to keep their level (hurt), or to reach the next. */
  const wants = new Map<string, number>();
  const hurt = new Set<string>();
  for (const k of ['food', 'water', 'power', 'police', 'goods', 'health', 'school', 'electronics', 'data', 'pharma', 'university']) {
    const n = Math.max(lacking(k, 'now'), lacking(k, 'next'));
    if (n) wants.set(k, n);
    if (lacking(k, 'now')) hurt.add(k);
    if (lacking(k, 'now')) Object.assign(homes, { health: 'slow', note: `${homes.note ? `${homes.note}, ` : 'lack '}${k} (${lacking(k, 'now')})`, fix: 'Houses that lack what their level needs shrink.' });
  }

  // Services and utilities to homes.
  for (const kind of ['water', 'market', 'police', 'health', 'school', 'data', 'university'] as ServiceKind[]) {
    const types = [...groups].filter(([, l]) => l[0]!.def.econ!.service?.kind === kind).map(([id]) => id);
    const what = kind === 'market' ? 'food' : kind;
    const short = wants.get(what) ?? 0;
    if (!types.length && short) {
      const d = defs.find((x) => x.econ?.service?.kind === kind && AGES[x.age].index <= pc.age);
      if (d) missing(d, `${short} houses want ${SERVICES[kind][1]}${hurt.has(what) ? '' : ' to grow'}`), types.push(d.id);
    }
    for (const t of types) if (kind !== 'market') link(t, 'homes', 0, hurt.has(what) ? 'down' : 'fit', short ? `${short} houses go without ${kind}` : `Every house that needs ${kind} has it`);
  }
  if (!nodes.has('power') && (wants.has('power') || pc.powerDemand > 0)) {
    const d = defs.find((x) => x.id === 'power_plant')!;
    missing(d, `${Math.round(pc.powerDemand)} MW needed, none made`);
  }
  const power = nodes.has('power') ? 'power' : 'power_plant';
  link(power, 'homes', 0, hurt.has('power') ? 'down' : 'fit', wants.has('power') ? `${wants.get('power')} houses go without power` : 'Every house that needs power has it');
  const pumps = [...groups].filter(([, l]) => l[0]!.def.econ!.waterSupply).map(([id]) => id);
  if (nodes.has('water_tower') && !pumps.length) {
    const d = defs.find((x) => x.id === 'water_well')!;
    missing(d, 'nothing pumps water');
    pumps.push(d.id);
  }
  for (const p of pumps) link(p, 'water_tower', 0, nodes.get('water_tower')?.note.includes('water') || nodes.get(p)!.health === 'missing' ? 'down' : 'fit', 'Water for the towers');

  // Building sites and trade.
  const sites = mine.filter((b) => !b.complete && b.type !== 'house');
  const need = new Map<GoodId, number>();
  for (const b of sites) for (const g of goodsOf(b.def.econ!.materials)) need.set(g, (need.get(g) ?? 0) + Math.max(0, b.def.econ!.materials[g]! - get(b.city!.delivered, g)));
  if (sites.length) {
    const short = [...need].filter(([g, n]) => n > get(pc.stockpile, g));
    const s = add({ id: 'sites', sector: 'tertiary', icon: '🚧', title: `Building sites ×${sites.length}`, at: sites[0], lines: [[...need].filter(([, n]) => n > 0).map(([g, n]) => `${GOODS[g].icon} ${Math.ceil(n)}`).join('  ') || 'all materials there'] });
    if (short.length) Object.assign(s, { health: 'slow', note: `short of ${short.map(([g]) => GOODS[g].name.toLowerCase()).join(', ')}`, fix: 'Make more of it, or import it (🚢).' });
  }
  const sold = GOOD_IDS.filter(exported);
  const bought = GOOD_IDS.filter((g) => imported(world, me, g));
  if (sold.length) add({ id: 'exports', sector: 'tertiary', icon: '🚢', title: 'Exports', lines: [sold.map((g) => GOODS[g].icon).join(' '), `₡${Math.round(pc.year.trade)} this year`] });
  if (bought.length) add({ id: 'imports', sector: 'primary', icon: '🚢', title: 'Imports', lines: [bought.map((g) => GOODS[g].icon).join(' '), `₡${Math.round(pc.year.imports)} this year`] });

  // Goods, from who makes them to who uses them.
  for (const g of GOOD_IDS) {
    const f = flowOf.get(g)!;
    const makers = makersOf(g);
    const users = usersOf(g);
    const shops = (SHOPPING as readonly string[]).includes(g) && nodes.has('market') && (f.used > 0 || g === 'food' || wants.has(g));
    if (bought.includes(g)) makers.push('imports');
    if (!makers.length && (users.length || (shops && wants.has(g)))) {
      const d = defs.filter((x) => makes(x).includes(g) && AGES[x.age].index <= pc.age).sort((p, q) => stage(p) - stage(q))[0];
      if (d) missing(d, `nothing makes ${GOODS[g].name.toLowerCase()}${users.length || hurt.has(g) ? '' : ', which houses want to grow'}`), makers.push(d.id);
    }
    if (!makers.length) continue;
    const state = makers.every((m) => nodes.get(m)!.health === 'missing') ? (users.length || hurt.has(g) ? 'down' : 'fit') : stateOf(g);
    if (!users.length && !shops && f.made > 0 && !exported(g)) {
      const d = defs.find((x) => takes(x).includes(g) && makes(x).length && AGES[x.age].index <= pc.age);
      if (d && defs.some((x) => x.econ?.extract && makes(x).includes(g))) missing(d, `nothing uses your ${GOODS[g].name.toLowerCase()}`), users.push(d.id);
    }
    // Building materials nobody is waiting for.
    if (!users.length && !shops && !exported(g) && f.stock >= PILE * 2 && f.trend === 'up') {
      for (const m of makers) {
        const n = nodes.get(m)!;
        if (n.health === 'ok') Object.assign(n, { health: 'slow', note: `more ${GOODS[g].name.toLowerCase()} than you use`, fix: 'Build with it, or sell what you can spare (🚢).' });
      }
    }
    // Who used how much is known only in total: shared by what each could use.
    const perYear = shops ? (sumTiers(pc.population) * CONSUMPTION[g as (typeof SHOPPING)[number]]) / 2 : 0;
    const total = users.reduce((t, u) => t + could(u, g, 'in'), 0) + perYear;
    const own = makers.filter((m) => m !== 'imports');
    for (const m of makers) {
      const part = m === 'imports' ? (own.length ? 0 : 1) : share(m, own, g, 'out');
      for (const u of users) link(m, u, total > 0 ? (f.used * part * could(u, g, 'in')) / total : 0, state, goodText(g), g);
      if (shops) link(m, 'market', total > 0 ? (f.used * part * perYear) / total : 0, state, goodText(g), g);
      if ((need.get(g) ?? 0) > 0) link(m, 'sites', 0, need.get(g)! > f.stock ? 'down' : 'fit', `${GOODS[g].name}: building sites need ${Math.ceil(need.get(g)!)}, ${Math.floor(f.stock)} in stock`, g);
      if (exported(g) && m !== 'imports') link(m, 'exports', 0, 'fit', `${GOODS[g].name}: what you don't need is sold`, g);
    }
    if (shops) link('market', 'homes', total > 0 ? (f.used * perYear) / total : 0, hurt.has(g) ? 'down' : 'fit', wants.has(g) ? `${wants.get(g)} houses go without ${GOODS[g].name.toLowerCase()}` : goodText(g), g);
  }

  return layout(world, me, [...nodes.values()], links, problemOf);
}

function svcIcon(d: BuildingDef): string | undefined {
  const k = d.econ!.service?.kind;
  return k && SERVICES[k]?.[0];
}

type Slot = { id: string; h: number; y: number; node?: EcoNode };

/** Columns by sector and stage; a link that passes a column gets a lane of its own, so it never runs behind a card. */
function layout(world: World, me: number, nodes: EcoNode[], links: EcoLink[], problemOf: Map<number, Bottleneck>): EconomyGraph {
  const stages = [...new Set(nodes.filter((n) => n.sector === 'secondary').map(stageOf))].sort((p, q) => p - q);
  const service = 1 + Math.max(1, stages.length);
  const cols: Slot[][] = Array.from({ length: service + 2 }, () => []);
  const colOf = new Map<string, number>();
  for (const n of nodes) {
    n.col = n.sector === 'primary' ? 0 : n.sector === 'secondary' ? 1 + stages.indexOf(stageOf(n)) : n.sector === 'tertiary' ? service : service + 1;
    n.h = 28 + (n.lines.length + (n.note ? 2 : 0)) * 16 + 8;
    colOf.set(n.id, n.col);
    cols[n.col]!.push({ id: n.id, h: n.h, y: 0, node: n });
  }
  // The same route is drawn once for each good, side by side.
  const edges: Array<{ link: EcoLink; route: string[] }> = links.map((l, i) => {
    const route = [l.from];
    for (let c = colOf.get(l.from)! + 1; c < colOf.get(l.to)!; c++) {
      const id = `lane ${i} ${c}`;
      cols[c]!.push({ id, h: 6, y: 0 });
      route.push(id);
    }
    return { link: l, route: [...route, l.to] };
  });
  const slot = new Map(cols.flat().map((s) => [s.id, s]));
  const near = new Map<string, { left: string[]; right: string[] }>([...slot.keys()].map((id) => [id, { left: [], right: [] }]));
  for (const { route } of edges) for (let i = 1; i < route.length; i++) {
    near.get(route[i]!)!.left.push(route[i - 1]!);
    near.get(route[i - 1]!)!.right.push(route[i]!);
  }
  const mid = (id: string) => slot.get(id)!.y + slot.get(id)!.h / 2;
  const pack = (c: Slot[]) => c.reduce((y, s) => ((s.y = y), y + s.h + ROW), TOP);
  for (const c of cols) pack(c);
  for (let sweep = 0; sweep < 6; sweep++) {
    const side = sweep % 2 ? 'right' : 'left';
    for (const c of sweep % 2 ? [...cols].reverse() : cols) {
      const want = new Map(c.map((s) => [s.id, near.get(s.id)![side].length ? near.get(s.id)![side].reduce((t, id) => t + mid(id), 0) / near.get(s.id)![side].length : mid(s.id)]));
      c.sort((p, q) => want.get(p.id)! - want.get(q.id)!);
      pack(c);
    }
  }
  const height = Math.max(...cols.map((c) => c.reduce((y, s) => Math.max(y, s.y + s.h), TOP))) + 12;
  for (const c of cols) for (const s of c) if (s.node) Object.assign(s.node, { x: s.node.col * (CARD + GAP), y: s.y });

  // Where links meet a card: spread down its side, in the order of where they come from.
  const port = new Map<string, number>();
  for (const s of slot.values()) {
    if (!s.node) continue;
    for (const side of ['in', 'out'] as const) {
      const at = edges.map((e, i) => ({ e, i })).filter(({ e }) => (side === 'in' ? e.link.to : e.link.from) === s.id);
      at.sort((p, q) => mid(side === 'in' ? p.e.route.at(-2)! : p.e.route[1]!) - mid(side === 'in' ? q.e.route.at(-2)! : q.e.route[1]!));
      at.forEach(({ i }, k) => port.set(`${side} ${i}`, s.y + ((k + 1) * s.h) / (at.length + 1)));
    }
  }
  edges.forEach(({ link, route }, i) => {
    link.path = [];
    route.forEach((id, k) => {
      const c = colOf.get(link.from)! + k;
      const x = c * (CARD + GAP);
      if (k === 0) link.path.push([x + CARD, port.get(`out ${i}`)!]);
      else if (k === route.length - 1) link.path.push([x, port.get(`in ${i}`)!]);
      else link.path.push([x, mid(id)], [x + CARD, mid(id)]);
    });
  });

  const span = (from: number, to: number) => ({ x: from * (CARD + GAP), width: (to - from) * (CARD + GAP) + CARD });
  const names: Array<[Sector, string, string, { x: number; width: number }]> = [
    ['primary', 'Primary', 'raw materials', span(0, 0)],
    ['secondary', 'Secondary', 'industry, power, water', span(1, service - 1)],
    ['tertiary', 'Tertiary', 'services, trade', span(service, service)],
    ['people', 'People', '', span(service + 1, service + 1)],
  ];
  const sectors = names.map(([sector, name, about, at]): SectorSummary => {
    const s: SectorSummary = { sector, name, about, ...at, workers: 0, jobs: 0, stopped: 0, slow: 0 };
    for (const b of world.buildings) {
      if (b.owner !== me || !b.city || !b.def.econ || b.type === 'house' || sectorOf(b.def) !== sector) continue;
      if (b.complete) {
        s.workers += b.city.workers;
        s.jobs += b.def.econ.jobs ? jobsOf(b) : 0;
      }
      const p = problemOf.get(b.id);
      if (p) s[p.stopped ? 'stopped' : 'slow']++;
    }
    return s;
  });
  return { nodes, links, sectors, width: (service + 1) * (CARD + GAP) + CARD, height };
}

const stageOf = (n: EcoNode): number => {
  const d = (BUILDINGS as Record<string, BuildingDef>)[n.id];
  return !d || isPower(d) || d.econ?.waterSupply ? 1 : stage(d);
};
