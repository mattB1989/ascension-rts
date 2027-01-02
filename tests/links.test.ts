import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BuildingTypeId } from '../src/data/buildings.ts';
import { createCity } from '../src/sim/city/index.ts';
import { addCityBuilding, cityPlacementProblem, stockUp } from '../src/sim/city/place.ts';
import { dockOnWater } from '../src/sim/city/links.ts';
import { railProblem, setRail, stationDemand, waterBeside } from '../src/sim/city/rail.ts';
import { findAccess } from '../src/sim/city/roads.ts';
import { waterBody } from '../src/sim/city/water.ts';
import type { Building } from '../src/sim/types.ts';
import type { World } from '../src/sim/world.ts';

type At = [number, number];
const ok = (w: World, type: BuildingTypeId, x: number, y: number) => cityPlacementProblem(w, 0, type, x, y) === null;

/** The shortest way for track between two tiles, clear of roads; null: none. */
function way(world: World, from: At, to: At): At[] | null {
  const W = world.map.width;
  const prev = new Map<number, number>([[from[1] * W + from[0], -1]]);
  const goal = to[1] * W + to[0];
  const free = (x: number, y: number) => railProblem(world, 0, x, y) === null && !world.city!.road[y * W + x];
  if (!free(...from) || !free(...to)) return null;
  for (const i of prev.keys()) {
    if (i === goal) break;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const x = (i % W) + dx;
      const y = Math.floor(i / W) + dy;
      if (!prev.has(y * W + x) && free(x, y)) prev.set(y * W + x, i);
    }
  }
  if (!prev.has(goal)) return null;
  const out: At[] = [];
  for (let i = goal; i >= 0; i = prev.get(i)!) out.push([i % W, Math.floor(i / W)]);
  return out.reverse();
}

/**
 * A home town with a station on its street, and track to a free neighbouring region.
 * `spot` is a place for an office there that touches the track; no road leads that way.
 */
function line(nations = 0) {
  const world = createCity({ seed: 7, size: 256, biome: 'temperate', cityStates: 0, nations });
  const city = world.city!;
  const map = world.map;
  const W = map.width;
  const hall = world.buildings[0]!;
  const row = hall.ty + 6;
  city.players[0]!.credits = 100000;
  world.step([{ kind: 'road', player: 0, tiles: [...Array(41).keys()].map((k) => [hall.tx - 20 + k, row] as At) }]);
  const near = map.regions.filter((r) => city.regionOwner[r.id] === -1 && r.siteX >= 0 && r.neighbors.some((n) => city.regionOwner[n] === 0));
  for (const r of near) {
    for (let sx = hall.tx - 18; sx < hall.tx + 18; sx++) {
      // The station stands on the street's far side, its track behind it.
      if (!city.road[row * W + sx] || !ok(world, 'warehouse', sx, row + 1)) continue;
      const track = way(world, [sx, row + 3], [r.siteX, r.siteY + 3]);
      if (!track || track.some(([x, y]) => x >= sx && x < sx + 4 && y < row + 3 && y > row)) continue;
      const tiles = new Set(track.map(([x, y]) => y * W + x));
      if ([0, 1, 2].some((dy) => [0, 1, 2].some((dx) => tiles.has((r.siteY + dy) * W + r.siteX + dx)))) continue;
      if (!ok(world, 'regional_office', r.siteX, r.siteY)) continue;
      world.step([{ kind: 'rail', player: 0, tiles: track }]);
      if (!ok(world, 'rail_station', sx, row + 1)) throw new Error('no station at home');
      const home = addCityBuilding(world, 'rail_station', 0, sx, row + 1, true);
      stockUp(hall, { lumber: 200, concrete: 200, steel: 100 });
      return { world, city, hall, home, track, region: r, spot: [r.siteX, r.siteY] as At, row };
    }
  }
  throw new Error('no line on this map');
}
const run = (world: World, seconds: number, until: () => boolean = () => false) => {
  for (let t = 0; t < seconds * 15 && !until(); t++) world.step();
};
const cutTrack = (world: World, at: At) => setRail(world, at[0], at[1], false);

/** A station in a claimed region, touching the track, with a street of its own. */
function farStation(l: ReturnType<typeof line>): { far: Building; street: At[] } {
  const { world, city, region, track } = l;
  city.regionOwner[region.id] = 0;
  const W = world.map.width;
  for (const [x, y] of track.slice().reverse()) {
    for (const [sx, sy, road] of [[x, y + 1, y + 3], [x, y - 2, y - 3]] as const) {
      const street = [...Array(12).keys()].map((k) => [sx + k, road] as At);
      if (!ok(world, 'rail_station', sx, sy)) continue;
      if (street.some(([a, b]) => world.occupancy[b * W + a] || city.rail[b * W + a] || world.map.region[b * W + a] !== region.id)) continue;
      const had = city.roadCount;
      world.step([{ kind: 'road', player: 0, tiles: street }]);
      if (city.roadCount < had + 12) continue;
      return { far: addCityBuilding(world, 'rail_station', 0, sx, sy, true), street };
    }
  }
  throw new Error('no far station');
}

test('a region is claimed by rail alone: crews ride the track to an office with no road', () => {
  const { world, city, region, spot } = line();
  run(world, 2);
  world.step([{ kind: 'place', player: 0, building: 'regional_office', tx: spot[0], ty: spot[1] }]);
  const office = world.buildings.find((b) => b.type === 'regional_office')!;
  let onTrack = false;
  run(world, 400, () => {
    onTrack ||= city.trucks.some((t) => t.kind === 'crew' && !city.road[t.path[Math.floor(t.pos)]!]);
    return office.complete;
  });
  assert.ok(office.complete, office.city!.status);
  assert.ok(onTrack, 'a crew was on the track');
  assert.equal(office.city!.access, -1);
  assert.equal(city.regionOwner[region.id], 0);
  run(world, 120, () => city.trucks.every((t) => t.kind !== 'crew'));
  assert.ok(city.trucks.every((t) => t.kind !== 'crew'), 'and they came home');
});

test('stations at both ends share workers and power, and crews drive on to build there; cutting the track ends it', () => {
  const l = line();
  const { world, city, hall, home, track, row } = l;
  const { far, street } = farStation(l);
  run(world, 2);
  assert.equal(far.city!.comp, home.city!.comp);
  assert.equal(home.city!.comp, hall.city!.comp);
  const homes: Building[] = [];
  for (let x = hall.tx - 20; x < hall.tx + 20 && homes.length < 5; x++) if (ok(world, 'house', x, row - 2) && city.road[row * world.map.width + x]) homes.push(addCityBuilding(world, 'house', 0, x, row - 2, true));
  const side = street[0]![1] < far.ty ? -1 : 1;
  const place = (type: BuildingTypeId, h: number): At => {
    for (const [x, y] of street) for (const ty of side < 0 ? [y - h] : [y + 1]) if (ok(world, type, x, ty)) return [x, ty];
    throw new Error(`no spot for ${type}`);
  };
  world.step([{ kind: 'place', player: 0, building: 'maintenance_depot', tx: place('maintenance_depot', 2)[0], ty: place('maintenance_depot', 2)[1] }]);
  const depot = world.buildings.find((b) => b.type === 'maintenance_depot')!;
  run(world, 400, () => {
    for (const h of homes) h.city!.residents = 8;
    return depot.complete && depot.city!.workers > 0;
  });
  assert.ok(depot.complete, depot.city!.status);
  assert.ok(depot.city!.workers > 0, 'people from home work there');
  // Power made at home lights a house at the far end.
  const lit = addCityBuilding(world, 'house', 0, ...place('house', 2), true);
  let plant: Building | null = null;
  for (let x = hall.tx - 20; x < hall.tx + 20 && !plant; x++) for (const y of [row + 1, row - 3, row - 4]) if (!plant && ok(world, 'power_plant', x, y)) {
    plant = addCityBuilding(world, 'power_plant', 0, x, y, true);
    if (plant.city!.access >= 0) stockUp(plant, { oil: 30 });
  }
  const live = () => {
    for (const h of homes) h.city!.residents = 8;
    Object.assign(lit.city!, { level: 1, residents: 8 });
  };
  run(world, 10, () => (live(), false));
  assert.ok(plant!.city!.powerOut > 0, plant!.city!.status);
  assert.ok(lit.city!.powered, 'powered from home');
  cutTrack(world, track[Math.floor(track.length / 2)]!);
  run(world, 3, () => (live(), false));
  assert.ok(!lit.city!.powered, 'dark once cut off');
  assert.notEqual(far.city!.comp, home.city!.comp);
  assert.equal(depot.city!.workers, 0);
});

test('track cut under a crew sends it home, and the site says why it waits', () => {
  const { world, city, hall, track, spot } = line();
  run(world, 2);
  world.step([{ kind: 'place', player: 0, building: 'regional_office', tx: spot[0], ty: spot[1] }]);
  const office = world.buildings.find((b) => b.type === 'regional_office')!;
  const riding = () => city.trucks.some((t) => t.kind === 'crew' && t.phase === 'out' && !city.road[t.path[Math.floor(t.pos)]!]);
  run(world, 300, riding);
  assert.ok(riding());
  cutTrack(world, track[track.length - 4]!);
  run(world, 120);
  assert.equal(hall.city!.crewsOut, 0);
  assert.match(office.city!.status, /^Cut off: its track/);
  world.step([{ kind: 'rail', player: 0, tiles: track }]);
  run(world, 400, () => office.complete);
  assert.ok(office.complete, 'built once the track is mended');
});

test('a station of another nation on the same track joins nothing of yours', () => {
  const l = line(1);
  const { world, home, hall } = l;
  const { far } = farStation(l);
  far.owner = 1;
  world.city!.regionOwner[l.region.id] = 1;
  run(world, 1);
  assert.equal(home.city!.comp, hall.city!.comp);
  assert.notEqual(far.city!.comp, home.city!.comp);
});

/** Two free shores of one water: a dock at home and an office spot far from any road. */
function shores() {
  for (const seed of [7, 11, 3, 5, 9]) {
    const world = createCity({ seed, size: 256, biome: 'lakeland', cityStates: 0, nations: 0 });
    const city = world.city!;
    const { map } = world;
    const hall = world.buildings[0]!;
    city.players[0]!.credits = 100000;
    stockUp(hall, { lumber: 300, concrete: 200 });
    const docks: At[] = [];
    for (let y = 0; y < 250; y++) for (let x = 0; x < 250; x++) if (ok(world, 'river_dock', x, y)) docks.push([x, y]);
    docks.sort((a, b) => Math.hypot(a[0] - hall.x, a[1] - hall.y) - Math.hypot(b[0] - hall.x, b[1] - hall.y));
    for (const at of docks.slice(0, 40)) {
      const road = way(world, [hall.tx + 2, hall.ty + 6], [at[0] + 1, at[1] + 3]);
      if (!road) continue;
      const dock = addCityBuilding(world, 'river_dock', 0, ...at, true);
      const spots: At[] = [];
      for (let y = 0; y < 250; y += 2) for (let x = 0; x < 250; x += 2) if (dockOnWater(world, 0, { tx: x, ty: y, w: 3, h: 3 }) && ok(world, 'regional_office', x, y)) spots.push([x, y]);
      spots.sort((a, b) => Math.hypot(a[0] - at[0], a[1] - at[1]) - Math.hypot(b[0] - at[0], b[1] - at[1]));
      if (spots.length) {
        world.step([{ kind: 'road', player: 0, tiles: [[hall.tx + 2, hall.ty + 5], ...road] }]);
        if (findAccess(world, dock) >= 0) return { world, city, map, hall, dock, spot: spots[0]! };
      }
      world.removeBuilding(dock);
    }
  }
  throw new Error('no shores');
}

test('a region is claimed by water alone: crews go by boat from a dock at home', () => {
  const { world, city, map, dock, spot } = shores();
  run(world, 2);
  world.step([{ kind: 'place', player: 0, building: 'regional_office', tx: spot[0], ty: spot[1] }]);
  const office = world.buildings.find((b) => b.type === 'regional_office')!;
  let afloat = false;
  run(world, 500, () => {
    afloat ||= city.trucks.some((t) => t.kind === 'crew' && !city.road[t.path[Math.floor(t.pos)]!]);
    return office.complete;
  });
  assert.ok(office.complete, office.city!.status);
  assert.ok(afloat, 'a crew went by boat');
  assert.equal(office.city!.access, -1);
  assert.equal(office.city!.comp, dock.city!.comp);
  assert.equal(city.regionOwner[map.region[spot[1] * map.width + spot[0]]!], 0);
});

test('track that leads to no station says what to build', () => {
  const { world, home, spot } = line();
  world.removeBuilding(home);
  world.step([{ kind: 'place', player: 0, building: 'regional_office', tx: spot[0], ty: spot[1] }]);
  run(world, 2);
  assert.match(world.buildings.find((b) => b.type === 'regional_office')!.city!.status, /Build one where the track meets your roads/);
});

test('docks on different waters are not one network', () => {
  for (const seed of [7, 11, 3, 5]) {
    const world = createCity({ seed, size: 256, biome: 'lakeland', cityStates: 0, nations: 0 });
    const { map } = world;
    world.city!.regionOwner.fill(0);
    const byWater = new Map<number, At>();
    for (let y = 0; y < 250; y++) for (let x = 0; x < 250; x++) {
      const t = waterBeside(world, { tx: x, ty: y, w: 3, h: 3 });
      if (t >= 0 && !byWater.has(waterBody(map, t)) && ok(world, 'river_dock', x, y)) byWater.set(waterBody(map, t), [x, y]);
    }
    if (byWater.size < 2) continue;
    const [a, b] = [...byWater.values()].map((at) => addCityBuilding(world, 'river_dock', 0, ...at, true));
    b!.city!.wants = { steel: 50 };
    assert.equal(stationDemand(world, a!, 'steel'), 0, 'collects nothing it could never ship');
    b!.city!.wants = {};
    return;
  }
  assert.fail('no map with two waters');
});
