// Where goods are, where they go, and what holds them up: the piles at each building, the arrows
// between them, whether each station and dock does its job, and the whole chain behind a building,
// down to the link at fault. Reads the world only; the map draws it and the pages list it.

import { BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { AGES } from '../data/ages.ts';
import type { BuildingDef } from '../data/types.ts';
import { GOOD_IDS, GOODS, TRUCK_LOAD, type GoodId } from '../data/goods.ts';
import { OUTPUT_CAP, stockTotal, storageSpace } from '../sim/city/logistics.ts';
import { hubs, isHub, network, railAccess, waterBeside } from '../sim/city/rail.ts';
import { findAccess } from '../sim/city/roads.ts';
import { dockOnWater } from '../sim/city/links.ts';
import { get } from '../sim/city/state.ts';
import { CAPACITY, hauled, trafficOn, trucksOf, type Haul, type LinkKind } from '../sim/city/traffic.ts';
import { dockTile, seaRoute } from '../sim/city/trade.ts';
import { unlockProblem } from '../sim/city/unlocks.ts';
import { isWaterTile } from '../sim/city/water.ts';
import type { Building } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { a, defs, recipeMakes, type Bottleneck } from './bottlenecks.ts';
import { flow, imported } from './flows.ts';
import type { OverlayMark, OverlayResult } from './overlays.ts';

const SHOPPING: readonly GoodId[] = ['food', 'goods', 'electronics', 'pharma'];
const low = (g: GoodId) => GOODS[g].name.toLowerCase();
const mineOf = (world: World, me: number) => world.buildings.filter((b) => b.owner === me && b.city && b.type !== 'house');

/** What a building takes in: its recipe, what it sells, and its supplies. */
export function takesIn(def: BuildingDef): GoodId[] {
  const e = def.econ;
  return [...new Set([...(Object.keys(e?.recipe?.in ?? {}) as GoodId[]), ...(e?.service?.kind === 'market' ? SHOPPING : []), ...(Object.keys(e?.supplies ?? {}) as GoodId[])])];
}

// --- Piles: a small histogram over each building that holds goods.

export interface Pile {
  building: number;
  /** Each good held, and how full that is (0..1). `out`: made here and waiting to leave. */
  bars: Array<{ good: GoodId; amount: number; full: number; out: boolean }>;
  /** Share of all its room that is taken (stores), or of its output room (makers). */
  full: number;
  /** Goods wait here because the trucks can't keep up, or nobody takes them. */
  stuck: boolean;
}

/** Most good bars shown over one building: the biggest piles. */
const BARS = 6;

export function piles(world: World, me: number, only?: ReadonlySet<GoodId>): Pile[] {
  const out: Pile[] = [];
  for (const b of mineOf(world, me)) {
    const c = b.city!;
    const e = b.def.econ!;
    if (!b.complete) continue;
    const held = GOOD_IDS.filter((g) => get(c.stock, g) >= 1 && (!only || only.has(g)));
    if (!held.length) continue;
    const makes = (g: GoodId) => !e.storage && recipeMakes(b.def, g);
    const bars = held.map((good) => {
      const amount = get(c.stock, good);
      const room = e.storage ?? (makes(good) ? OUTPUT_CAP : e.service?.kind === 'market' ? 60 : Math.max(TRUCK_LOAD, (e.recipe?.in[good] ?? 0) * 4, e.supplies?.[good] ?? 0));
      return { good, amount, full: Math.min(1, amount / room), out: makes(good) };
    }).sort((p, q) => q.amount - p.amount).slice(0, BARS);
    const full = e.storage ? Math.min(1, stockTotal(c.stock) / e.storage) : Math.max(0, ...bars.filter((x) => x.out).map((x) => x.full));
    out.push({ building: b.id, bars, full, stuck: full >= 0.95 });
  }
  return out;
}

// --- Arrows: what went where lately.

export interface Arrow {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  /** Units a minute. */
  rate: number;
  by: Haul['by'];
  good: GoodId;
}

/** Arrows shown at once, the biggest flows first: more would hide the town. */
const ARROWS = 60;

/** `of`: only these goods. `at`: only what goes to or from this building. */
export function arrows(world: World, me: number, of?: ReadonlySet<GoodId>, at = 0): Arrow[] {
  const W = world.map.width;
  const place = (id: number, other: number): { x: number; y: number } | null => {
    if (id) return world.getBuilding(id) ?? null;
    // Overseas: where the ships come from.
    const port = world.getBuilding(other);
    const route = port && dockTile(world.map, port.tx, port.ty, port.w, port.h) >= 0 ? seaRoute(world, port) : null;
    return route ? { x: Math.min(W - 1, route[0]!), y: route[1]! } : null;
  };
  const out: Arrow[] = [];
  const list = (world.city!.hauls ?? []).filter((h) => h.owner === me && h.rate >= 0.5 && (!of || of.has(h.good)) && (!at || h.from === at || h.to === at));
  for (const h of list.sort((p, q) => q.rate - p.rate).slice(0, ARROWS)) {
    const from = place(h.from, h.to);
    const to = place(h.to, h.from);
    if (from && to) out.push({ x1: from.x, y1: from.y, x2: to.x, y2: to.y, color: GOODS[h.good].color, rate: h.rate, by: h.by, good: h.good });
  }
  return out;
}

/** How crowded a tile is, as a share of what it carries (null: nothing goes there). */
export function load(world: World, tile: number): { kind: LinkKind; share: number } | null {
  const city = world.city!;
  const kind: LinkKind | null = city.road[tile] ? 'road' : city.rail[tile] ? (city.rail[tile] === 2 ? 'maglev' : 'rail') : isWaterTile(world.map, tile) ? 'water' : null;
  if (!kind) return null;
  const n = trafficOn(city, tile);
  return kind === 'water' && n < 0.3 ? null : { kind, share: n / CAPACITY[kind] };
}

/** The ground under the flow map: every link by how busy it is. */
export function flowGround(world: World): OverlayResult {
  const map = world.map;
  const W = map.width;
  const tiles = new Uint8Array(W * map.height * 4);
  const stops: Array<[number, readonly [number, number, number]]> = [[0, [150, 150, 160]], [0.1, [150, 190, 170]], [0.4, [60, 210, 110]], [0.85, [250, 190, 40]], [1.1, [235, 50, 40]]];
  const color = (share: number): [number, number, number] => {
    const k = Math.max(1, stops.findIndex(([s]) => s >= share));
    if (share >= stops[stops.length - 1]![0]) return [...stops[stops.length - 1]![1]] as [number, number, number];
    const [s0, c0] = stops[k - 1]!;
    const [s1, c1] = stops[k]!;
    return [0, 1, 2].map((i) => Math.round(c0[i]! + ((c1[i]! - c0[i]!) * (share - s0)) / (s1 - s0))) as [number, number, number];
  };
  for (let i = 0; i < W * map.height; i++) {
    const l = load(world, i);
    if (!l) continue;
    const [r, g, b] = color(l.share);
    const x0 = i % W;
    for (const j of [i, x0 > 0 ? i - 1 : i, x0 < W - 1 ? i + 1 : i, i - W, i + W]) {
      if (j < 0 || j >= W * map.height) continue;
      const a = j === i ? 235 : 110;
      if (tiles[j * 4 + 3]! < a) tiles.set([r, g, b, a], j * 4);
    }
  }
  return { tiles, marks: [] };
}

const STATE = { ok: 0x3ecf6e, slow: 0xffb020, stopped: 0xf0483a, missing: 0xf0483a, imported: 0x5aa8ff } as const;

/** The ground under a chain: its buildings by how they do, those at fault framed in white, the rest of the map dimmed. */
export function chainGround(world: World, chain: readonly ChainNode[]): OverlayResult {
  const W = world.map.width;
  const tiles = new Uint8Array(W * world.map.height * 4);
  for (let i = 3; i < tiles.length; i += 4) tiles[i] = 95;
  const marks: OverlayMark[] = [];
  for (const n of chain) for (const b of n.buildings) {
    const c = STATE[n.state];
    marks.push({ x: b.tx, y: b.ty, w: b.w, h: b.h, color: c });
    for (let y = Math.max(0, b.ty - 1); y <= Math.min(world.map.height - 1, b.ty + b.h); y++) for (let x = Math.max(0, b.tx - 1); x <= Math.min(W - 1, b.tx + b.w); x++) {
      tiles.set(n.culprit ? [255, 255, 255, 245] : [(c >> 16) & 255, (c >> 8) & 255, c & 255, 200], (y * W + x) * 4);
    }
  }
  return { tiles, marks };
}

// --- Stations, docks and airports: do they work?

export interface HubReport {
  building: number;
  ok: boolean;
  /** One line: what it does, or why it does nothing. */
  text: string;
  fix: string;
  /** Units a minute brought to it and sent off by train, barge or plane. */
  carried: number;
  arrived: number;
  held: number;
  room: number;
}

const VEHICLE: Record<string, string> = { rail_station: 'train', river_dock: 'barge', airport: 'plane' };
const LINE: Record<string, string> = { rail_station: 'track', river_dock: 'water', airport: 'air network' };
const LINKED: readonly Haul['by'][] = ['rail', 'water', 'air'];

export function hubReport(world: World, b: Building): HubReport {
  const c = b.city!;
  const moved = (side: 'from' | 'to') => (world.city!.hauls ?? []).reduce((t, h) => t + (h[side] === b.id && LINKED.includes(h.by) ? h.rate : 0), 0);
  const carried = moved('from');
  const arrived = moved('to');
  const base = { building: b.id, carried, arrived, held: Math.floor(stockTotal(c.stock)), room: b.def.econ!.storage ?? 0 };
  const no = (text: string, fix: string): HubReport => ({ ...base, ok: false, text, fix });
  const kind = b.def.name;
  const van = VEHICLE[b.type]!;
  if (!b.complete) return no('Being built', c.status);
  const net = network(world, b);
  if (!net) return no(`Not on any ${LINE[b.type]}`, b.type === 'rail_station' ? 'Lay track that touches it.' : 'It must stand beside water.');
  const others = hubs(world, b.owner).filter((o) => o !== b && network(world, o) === net);
  if (!others.length) return no(`Nowhere to go: it is your only ${kind} on this ${LINE[b.type]}`, `It takes two: build another ${kind} on the same ${LINE[b.type]}, where goods are needed.`);
  if (c.workers <= 0) return no(`No workers, so its ${van} stays in`, 'Build houses on roads linked to it.');
  if ((b.def.econ!.power ?? 0) > 0 && !c.powered) return no('No power', 'Add power on its network.');
  if (c.access < 0) return no('No road: trucks can neither bring nor fetch goods', 'Join it to the streets around it by road.');
  if (carried >= 0.5 || arrived >= 0.5 || (c.trainsOut ?? 0) > 0) return { ...base, ok: true, text: `Sends ${Math.round(carried)} and gets ${Math.round(arrived)} a minute`, fix: '' };
  const wants = (o: Building) => GOOD_IDS.filter((g) => get(o.city!.wants ?? {}, g) >= 1);
  const wanted = [...new Set(others.flatMap(wants))];
  if (!wanted.length && !wants(b).length) return { ...base, ok: true, text: 'Ready, but idle: nothing is short around any of them', fix: 'It carries goods only when workplaces, markets or sites within 40 road tiles of another stop are short of them.' };
  const has = wanted.filter((g) => get(c.stock, g) >= 1);
  if (wanted.length && !has.length) return no(`Empty: the others want ${wanted.slice(0, 3).map(low).join(', ')}, and none has been brought here`, 'Trucks bring it from stores and makers on its own roads, when those have some to spare. Make more, or add trucks there.');
  if (has.length) return { ...base, ok: true, text: `Loading ${has.slice(0, 3).map(low).join(', ')}`, fix: `Its ${van} leaves once there is a fair load.` };
  return { ...base, ok: true, text: `Waiting for ${wants(b).slice(0, 3).map(low).join(', ')} from the others`, fix: 'They send it once they have some.' };
}

export const hubReports = (world: World, me: number): HubReport[] => mineOf(world, me).filter(isHub).map((b) => hubReport(world, b));

// --- The fleet, and where goods wait for it.

export interface Waiting {
  building: number;
  name: string;
  x: number;
  y: number;
  good: GoodId;
  amount: number;
  /** Its trucks: out, of how many. */
  out: number;
  trucks: number;
  why: string;
  /** Another truck here would help. */
  helps: boolean;
}

export interface Fleet {
  trucks: number;
  out: number;
  /** Road tiles over what they carry, and the worst of them. */
  crowded: number;
  worst: { x: number; y: number; share: number } | null;
  waiting: Waiting[];
}

export function fleet(world: World, me: number): Fleet {
  const city = world.city!;
  const W = world.map.width;
  const out: Fleet = { trucks: 0, out: 0, crowded: 0, worst: null, waiting: [] };
  const mine = mineOf(world, me).filter((b) => b.complete);
  for (const b of mine) {
    const n = trucksOf(b);
    if (!n) continue;
    out.trucks += n;
    out.out += b.city!.trucksOut;
    if (b.def.econ!.storage) continue;
    for (const good of GOOD_IDS) {
      const amount = get(b.city!.stock, good);
      if (!recipeMakes(b.def, good) || amount < OUTPUT_CAP * 0.6) continue;
      const busy = b.city!.trucksOut >= n;
      const room = mine.some((o) => o.def.econ!.storage && o.city!.comp === b.city!.comp && storageSpace(o) >= TRUCK_LOAD);
      const why = b.city!.access < 0 ? 'no road' : busy ? `${n > 1 ? `all ${n} trucks are` : 'its only truck is'} on the road` : room ? 'its truck is about to leave' : 'every store it can reach is full';
      out.waiting.push({ building: b.id, name: b.def.name, x: b.x, y: b.y, good, amount, out: b.city!.trucksOut, trucks: n, why, helps: busy });
    }
  }
  out.waiting.sort((p, q) => q.amount - p.amount || p.building - q.building);
  const t = city.traffic;
  if (t) for (let i = 0; i < t.length; i++) {
    const share = city.road[i] ? t[i]! / CAPACITY.road : 0;
    if (share <= 1 || city.regionOwner[world.map.nearRegion[i]!] !== me) continue;
    out.crowded++;
    if (!out.worst || share > out.worst.share) out.worst = { x: i % W, y: Math.floor(i / W), share };
  }
  return out;
}

// --- The chain behind a building.

export interface ChainNode {
  def: BuildingDef;
  /** The good it gives the one above (none for the building asked about). */
  good?: GoodId;
  depth: number;
  buildings: Building[];
  state: 'ok' | 'slow' | 'stopped' | 'missing' | 'imported';
  text: string;
  /** The trouble starts here. */
  culprit: boolean;
  fix: string;
  /** What to do about it with one click: build one, or buy a truck for this building. */
  build?: BuildingTypeId;
  truckFor?: number;
}

/** Everything behind a kind of building, nearest first, with the links where its trouble starts. */
export function chainOf(world: World, me: number, type: string, problems: readonly Bottleneck[] = []): ChainNode[] {
  const pc = world.city!.players[me]!;
  const mine = mineOf(world, me);
  const trouble = new Map(problems.filter((p) => !p.easing).map((p) => [p.building, p]));
  const out: ChainNode[] = [];
  const been = new Set<string>();

  /** Adds the node and what feeds it; says whether the trouble is there or behind it. */
  const visit = (def: BuildingDef, good: GoodId | undefined, depth: number): ChainNode => {
    const list = mine.filter((b) => b.def === def);
    const done = list.filter((b) => b.complete);
    const node: ChainNode = { def, good, depth, buildings: list, state: 'ok', text: '', culprit: false, fix: '' };
    out.push(node);
    been.add(def.id);
    if (!list.length) {
      const locked = AGES[def.age].index > pc.age ? `needs the ${AGES[def.age].name}` : unlockProblem(world, me, def.id);
      Object.assign(node, { state: 'missing', text: `you have none${good ? `: nothing makes ${low(good)}` : ''}`, culprit: true, fix: locked ? `${locked.charAt(0).toUpperCase()}${locked.slice(1)}.` : `Build ${a(def.id)}${good ? ', or import what it makes (🚢)' : ''}.`, build: locked ? undefined : def.id });
      return node;
    }
    const stopped = done.filter((b) => /^(No |Needs|Storage full|Empty|Cut off|Flooded|Strike|Out of)/.test(b.city!.status) && !/^No road$/.test(b.city!.status) || (b.city!.access < 0 && !!b.def.econ!.recipe));
    const bad = list.filter((b) => trouble.has(b.id));
    const first = bad[0] ?? stopped[0];
    if (!done.length) Object.assign(node, { state: 'slow', text: 'being built', fix: list[0]!.city!.status });
    else if (first) {
      const all = stopped.length >= done.length;
      const p = trouble.get(first.id);
      const why = p ? p.text.replace(`${def.name}: `, '') : first.city!.status.charAt(0).toLowerCase() + first.city!.status.slice(1);
      Object.assign(node, { state: all ? 'stopped' : 'slow', text: done.length > 1 ? `${Math.max(stopped.length, bad.length)} of ${done.length}: ${why}` : why, fix: p?.fix ?? '' });
    }
    const f = good ? flow(world, me, good) : null;
    if (f && done.length && node.state === 'ok') {
      node.text = `${Math.round(f.made)} ${low(good!)} made, ${Math.round(f.need)} needed a minute`;
      if (f.tone === 'down') Object.assign(node, { state: 'slow', fix: f.soon && f.soon.tone !== 'down' ? 'More is being built: that should be enough.' : `Too few of them: build another ${def.name}, or import ${low(good!)} (🚢).`, build: f.soon && f.soon.tone !== 'down' ? undefined : def.id });
    } else if (node.state === 'ok') node.text = 'working';

    // What it lacks, and whether that is made but not brought.
    const behind: ChainNode[] = [];
    let haul = false;
    for (const g of takesIn(def)) {
      const isShop = def.econ?.service?.kind === 'market';
      const makers = defs.filter((d) => recipeMakes(d, g));
      if (isShop && g !== 'food' && !mine.some((b) => recipeMakes(b.def, g)) && flow(world, me, g).need < 0.5) continue;
      const own = makers.filter((d) => mine.some((b) => b.def === d));
      const lacks = done.some((b) => get(b.city!.stock, g) < Math.max(1, def.econ!.recipe?.in[g] ?? 1));
      const ways = own.length ? own : [...makers].sort((p, q) => AGES[p.age].index - AGES[q.age].index).slice(0, 1);
      if (!own.length && imported(world, me, g)) {
        const there = get(pc.stockpile, g) >= 1;
        out.push({ def: ways[0] ?? def, good: g, depth: depth + 1, buildings: [], state: 'imported', text: there ? 'you import it' : 'you import it, but none has arrived', culprit: lacks && !there, fix: there ? '' : 'Ships or carts bring it in a while, if you have the money: see 🚢 Trade.' });
        if (lacks && !there) behind.push(out[out.length - 1]!);
        continue;
      }
      const before = behind.length;
      for (const d of ways) if (!been.has(d.id)) {
        const n = visit(d, g, depth + 1);
        if (lacks && (n.state !== 'ok' || n.culprit)) behind.push(n);
      }
      // Plenty about, yet none here: it is the trucks.
      const source = mine.filter((b) => b.complete && (b.def.econ!.storage || recipeMakes(b.def, g)) && get(b.city!.stock, g) >= TRUCK_LOAD).sort((p, q) => get(q.city!.stock, g) - get(p.city!.stock, g))[0];
      if (lacks && source && done.some((b) => get(b.city!.incoming, g) < 1 && get(b.city!.stock, g) < 1)) {
        const busy = source.city!.trucksOut >= trucksOf(source);
        const apart = !done.some((b) => b.city!.comp === source.city!.comp);
        behind.length = before;
        // On its way any moment: nobody's fault.
        if (!busy && !apart) continue;
        haul = true;
        node.culprit = true;
        node.fix = `${Math.floor(get(source.city!.stock, g))} ${low(g)} lie at your ${source.def.name}, ${apart ? 'but no road, track or water links the two' : 'whose trucks are all out: buy it another'}.`;
        if (!apart) node.truckFor = source.id;
      }
    }
    const inputOnly = !first || /needs|waiting for|running out|out of|empty|no food/i.test(node.text);
    if (node.state !== 'ok' && !haul && (!behind.length || !inputOnly)) node.culprit = true;
    return node;
  };
  const def = (BUILDINGS as Record<string, BuildingDef | undefined>)[type];
  if (def) visit(def, undefined, 0);
  return out;
}

/** Goods that move along a chain. */
export const chainGoods = (chain: readonly ChainNode[]): Set<GoodId> => new Set(chain.flatMap((n) => (n.good ? [n.good] : [])));

/** Buildings worth looking at the chain of: anything that takes something in. */
export const hasChain = (def: BuildingDef): boolean => takesIn(def).length > 0 && !def.econ?.storage;

// --- Linking a new region.

/** Whether a Regional Office (or a stop) here could be reached by your builders, and how. */
export function linkNote(world: World, me: number, type: string, tx: number, ty: number): { ok: boolean; text: string; build?: BuildingTypeId } | null {
  if (type !== 'regional_office' && type !== 'rail_station' && type !== 'river_dock') return null;
  const city = world.city!;
  const [w, h] = BUILDINGS[type].size;
  const at = { tx, ty, w, h };
  const road = findAccess(world, at);
  const homes = new Set(world.buildings.filter((b) => b.owner === me && b.complete && b.city?.comp && b.def.econ?.crews).map((b) => b.city!.comp));
  // (A network joined by rail or water has one id for its buildings; the road's own id is in `comp`.)
  const nets = new Set(world.buildings.filter((b) => b.owner === me && b.city && b.city.access >= 0 && homes.has(b.city.comp)).map((b) => city.comp[b.city!.access]!));
  if (road >= 0 && nets.has(city.comp[road]!)) return { ok: true, text: 'Linked to your towns by road.' };
  const stops = world.buildings.filter((b) => b.owner === me && b.type === 'rail_station' && (b.city?.rail ?? -1) >= 0);
  const rail = type === 'river_dock' ? -1 : railAccess(world, at);
  if (rail >= 0) {
    const on = stops.filter((b) => city.railComp[b.city!.rail!] === city.railComp[rail]);
    if (on.some((b) => b.complete && homes.has(b.city!.comp))) return { ok: true, text: 'Linked by rail: builders and goods come by train.' };
    if (on.some((b) => !b.complete)) return { ok: true, text: 'Linked by rail once the Rail Station at the other end is finished.' };
    if (type === 'regional_office') return { ok: false, text: 'This track has no Rail Station of yours in town: builders cannot get on. Build one where the track meets your roads.', build: 'rail_station' };
  }
  if (type !== 'rail_station' && waterBeside(world, at) >= 0) {
    if (dockOnWater(world, me, at)) return { ok: true, text: 'Linked by water: builders and goods come by boat from your River Dock.' };
    if (type === 'regional_office') return { ok: false, text: 'No road or track here. It stands by the water: a River Dock in town on the same water would link it.', build: 'river_dock' };
  }
  if (type !== 'regional_office') return null;
  return { ok: false, text: 'Nothing links this to your towns yet: bring a road here, track from a Rail Station, or put it on water where you have a River Dock.' };
}

/** Everything going in and out of a building, in units a minute. */
export const inAndOut = (world: World, id: number) => ({ in: hauled(world, id, 'to'), out: hauled(world, id, 'from') });
