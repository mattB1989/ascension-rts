// Owns the three.js scene: lights, terrain, water, units, effects, camera.

import * as THREE from 'three';
import { surfaceHeight } from '../sim/map.ts';
import type { World } from '../sim/world.ts';
import { CameraRig } from './camera.ts';
import { OverlayMarks, PipesView, RailsView, RegionBorders, RoadsView, ShipsView, TrainsView, TrucksView } from './cityView.ts';
import { DepositPins } from './depositPins.ts';
import { FlowView } from './flowView.ts';
import { FindPins } from './findPins.ts';
import { ProblemPins } from './problemPins.ts';
import { Effects } from './effects.ts';
import { BuildingsView } from './buildingsView.ts';
import { applyFowTree, initFog, initOverlay, updateFogTexture } from './fog.ts';
import { PlacementGhost } from './ghost.ts';
import { ResourcesView } from './resourcesView.ts';
import { TerrainView } from './terrain.ts';
import { UnitsView } from './unitsView.ts';
import { Water } from './water.ts';
import { CarsView, StreetLights } from './ambient.ts';
import { windowMaterial } from './cityModels.ts';
import { detailUniforms } from './textures.ts';
import { kitUniforms } from './kit.ts';

const SKY = 0x9cc4e4;
/** Day and night: real seconds per day (independent of game speed). */
const DAY_SECONDS = 360;
const C_SKY = new THREE.Color(SKY);
const C_SKY_NIGHT = new THREE.Color(0x141d33);
const C_DUSK = new THREE.Color(0xe8946a);
const C_SUN = new THREE.Color(0xfff1d6);
const C_MOON = new THREE.Color(0x8ea6ff);
const C_SUN_DUSK = new THREE.Color(0xffa05a);
const C_HEMI = new THREE.Color(0xdcefff);
const C_HEMI_NIGHT = new THREE.Color(0x6a7fb8);

/** Night (0 day .. 1 night) and dusk glow (0..1) at a point of the day (0..1, 0 = morning). */
export function dayPhase(p: number): { night: number; dusk: number } {
  const ramp = (a: number, b: number) => {
    const t = Math.min(1, Math.max(0, (p - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const bump = (a: number, b: number) => (p >= a && p <= b ? Math.sin(((p - a) / (b - a)) * Math.PI) : 0);
  // Day until 0.55, dusk to 0.65, night to 0.88, dawn to 0.98.
  const night = p < 0.75 ? ramp(0.55, 0.65) : 1 - ramp(0.88, 0.98);
  return { night, dusk: Math.max(bump(0.53, 0.67), bump(0.86, 0.99)) };
}

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly terrain: TerrainView;
  readonly units: UnitsView;
  readonly buildings: BuildingsView;
  readonly resources: ResourcesView;
  readonly ghost: PlacementGhost;
  readonly effects = new Effects();
  /** Economy game only. */
  readonly roads: RoadsView | null = null;
  readonly trucks: TrucksView | null = null;
  readonly rails: RailsView | null = null;
  readonly pipes: PipesView | null = null;
  readonly trains: TrainsView | null = null;
  readonly ships: ShipsView | null = null;
  readonly cars: CarsView | null = null;
  readonly lamps: StreetLights | null = null;
  private night = 0;
  /** Day and night cycle on (it can be turned off in the game menu). */
  dayNight = true;
  private clock = 0;
  private lastNight = -1;
  private readonly hemi: THREE.HemisphereLight;
  readonly borders: RegionBorders | null = null;
  /** Labels over the deposits (economy game). */
  readonly pins: DepositPins | null = null;
  readonly problems: ProblemPins | null = null;
  readonly found: FindPins | null = null;
  /** Arrows and small charts of the goods maps. */
  readonly flow: FlowView | null = null;
  readonly marks: OverlayMarks;
  /** Whose eyes we see the world through (fog of war). */
  viewer: number;
  private lastFogTick = -1;
  private readonly water: Water;
  private readonly sun: THREE.DirectionalLight;
  private readonly sunDir = new THREE.Vector3(-0.45, 0.8, -0.35).normalize();
  private readonly canvas: HTMLCanvasElement;
  private readonly world: World;
  private readonly raycaster = new THREE.Raycaster();
  private readonly lowPower: boolean;
  private readonly fogOn: boolean;

  constructor(canvas: HTMLCanvasElement, world: World, viewer: number, fogOn = true) {
    this.canvas = canvas;
    this.world = world;
    this.viewer = viewer;
    this.fogOn = fogOn;
    const map = world.map;
    initFog(map.width, map.height, fogOn);
    initOverlay(map.width, map.height);
    this.lowPower = matchMedia('(pointer: coarse)').matches;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: window.devicePixelRatio < 2, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.lowPower ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 80, 250);

    this.hemi = new THREE.HemisphereLight(0xdcefff, 0x55603f, 1.5);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    this.sun.castShadow = true;
    const size = this.lowPower ? 1024 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    const sc = this.sun.shadow.camera;
    sc.left = -45;
    sc.right = 45;
    sc.top = 45;
    sc.bottom = -45;
    sc.near = 1;
    sc.far = 200;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.terrain = new TerrainView(map);
    applyFowTree(this.terrain.group);
    this.scene.add(this.terrain.group);
    this.water = new Water(map, this.sunDir);
    this.scene.add(this.water.mesh);
    this.resources = new ResourcesView(world);
    this.scene.add(this.resources.group);
    this.buildings = new BuildingsView(world);
    this.buildings.onCreate = (b) => this.terrain.clearTrees(b.tx, b.ty, b.w, b.h);
    this.units = new UnitsView(world);
    this.ghost = new PlacementGhost(map);
    this.scene.add(this.buildings.group, this.units.group, this.effects.group, this.ghost.group);
    if (world.city) {
      this.roads = new RoadsView(world);
      this.roads.onRoad = (x, y) => this.terrain.clearTrees(x, y, 1, 1);
      this.trucks = new TrucksView(world);
      this.rails = new RailsView(world);
      this.rails.onRail = (x, y) => this.terrain.clearTrees(x, y, 1, 1);
      this.trains = new TrainsView(world);
      this.pipes = new PipesView(world);
      this.pipes.onPipe = (x, y) => this.terrain.clearTrees(x, y, 1, 1);
      this.scene.add(this.pipes.group);
      this.scene.add(this.rails.group, this.trains.group);
      this.ships = new ShipsView(world);
      this.scene.add(this.roads.group, this.trucks.group, this.ships.group);
      this.cars = new CarsView(world);
      this.lamps = new StreetLights(world);
      this.pins = new DepositPins(world);
      this.problems = new ProblemPins(world);
      this.found = new FindPins(world);
      this.flow = new FlowView(world);
      this.scene.add(this.cars.group, this.lamps.group, this.pins.group, this.problems.group, this.found.group, this.flow.group);
    }
    this.marks = new OverlayMarks(map);
    this.scene.add(this.marks.group);
    if (map.regions.length) {
      this.borders = new RegionBorders(world);
      this.scene.add(this.borders.group);
    }

    let maxE = 0;
    for (const v of map.vsurf) if (v > maxE) maxE = v;
    this.maxElevation = maxE;
    this.rig = new CameraRig(1, map.width, map.height);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.rig.update(w / h);
  }

  get viewportHeight(): number {
    return this.canvas.clientHeight || window.innerHeight;
  }

  render(alpha: number, time: number, frameDt: number, selected: ReadonlySet<number>, inspect: { entity: number; resource: number } = { entity: 0, resource: -1 }): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.rig.update(w / h);
    const t = this.rig.target;
    // Shadows follow the camera; snap to texel steps to avoid shimmering.
    const step = 90 / this.sun.shadow.mapSize.x;
    const tx = Math.round(t.x / step) * step;
    const tz = Math.round(t.y / step) * step;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * 90, this.sunDir.y * 90, tz + this.sunDir.z * 90);
    const extent = Math.min(this.lowPower ? 50 : 80, 20 + this.rig.distance * 0.75);
    const sc = this.sun.shadow.camera;
    if (sc.right !== extent) {
      sc.left = -extent;
      sc.right = extent;
      sc.top = extent;
      sc.bottom = -extent;
      sc.updateProjectionMatrix();
    }
    const fog = this.scene.fog as THREE.Fog;
    fog.near = this.rig.distance * 1.6;
    fog.far = this.rig.distance * 4.5 + 60;
    this.clock += frameDt;
    this.updateDaylight();

    if (this.world.tick !== this.lastFogTick) {
      this.lastFogTick = this.world.tick;
      updateFogTexture(this.world, this.viewer);
    }
    this.terrain.update(this.rig.camera);
    this.roads?.update();
    this.rails?.update();
    this.pipes?.update();
    this.trucks?.update(alpha);
    this.cars?.update();
    this.lamps?.update(this.night);
    this.trains?.update(alpha);
    this.flow?.update(time);
    this.ships?.update(alpha, time);
    this.borders?.update(this.viewer);
    this.pins?.update(this.viewer, this.fogOn);
    this.water.update(time);
    this.resources.update(inspect.resource, time);
    this.buildings.update(time, frameDt, selected, this.viewer, inspect.entity, this.rig.camera);
    this.units.update(alpha, time, frameDt, selected, this.viewer, inspect.entity, this.rig.camera);
    this.effects.viewer = this.viewer;
    this.effects.update(frameDt, this.world, alpha);
    this.renderer.render(this.scene, this.rig.camera);
  }

  /** Graphics quality: 'high' (textures, shadows, sharp on high-DPI screens) or 'low' (faster on weak devices). */
  setQuality(q: 'high' | 'low'): void {
    const high = q === 'high';
    this.sun.castShadow = high;
    detailUniforms.uDetailOn.value = high ? 1 : 0;
    this.renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio, this.lowPower ? 1.5 : 2) : 1);
    this.resize();
  }

  /** Light, sky and lit windows for the time of day (economy game only; the skirmish stays in daylight). */
  private updateDaylight(): void {
    const on = this.dayNight && !!this.world.city;
    const { night, dusk } = on ? dayPhase(((this.clock / DAY_SECONDS) % 1 + 1) % 1) : { night: 0, dusk: 0 };
    this.night = night;
    const key = Math.round(night * 200) * 1000 + Math.round(dusk * 200);
    if (key === this.lastNight) return;
    this.lastNight = key;
    const sky = C_SKY.clone().lerp(C_SKY_NIGHT, night).lerp(C_DUSK, dusk * 0.55);
    (this.scene.background as THREE.Color).copy(sky);
    (this.scene.fog as THREE.Fog).color.copy(sky);
    this.sun.color.copy(C_SUN).lerp(C_MOON, night).lerp(C_SUN_DUSK, dusk * 0.6);
    this.sun.intensity = 3 - 2.25 * night;
    this.hemi.color.copy(C_HEMI).lerp(C_HEMI_NIGHT, night);
    this.hemi.intensity = 1.2 - 0.55 * night;
    windowMaterial().emissiveIntensity = 0.6 + 4 * night;
    kitUniforms.uGlow.value = 0.45 + 2.6 * night;
    const l = 1 - 0.62 * night;
    this.water.setLight(new THREE.Color(l * (1 - 0.1 * night), l * (1 - 0.05 * night), l).lerp(C_DUSK, dusk * 0.2), sky);
  }

  /** Ground (or water surface) point under a screen position, in world coords (x, y = map y). */
  pickGround(clientX: number, clientY: number): { x: number; y: number; h: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    const ray = this.raycaster.ray;
    let point = this.marchHeightfield(ray);
    if (!point || point.y < 0) {
      // Under water (or off the terrain): use the water surface instead.
      if (Math.abs(ray.direction.y) < 1e-6) return null;
      const t = -ray.origin.y / ray.direction.y;
      if (t < 0) return null;
      point = ray.origin.clone().addScaledVector(ray.direction, t);
    }
    const m = this.world.map;
    if (point.x < 0 || point.z < 0 || point.x > m.width || point.z > m.height) return null;
    return { x: point.x, y: point.z, h: point.y };
  }

  /** Where a ray first meets the ground (bridge decks included): march along it, then refine by bisection. */
  private marchHeightfield(ray: THREE.Ray): THREE.Vector3 | null {
    const m = this.world.map;
    const o = ray.origin;
    const d = ray.direction;
    if (d.y >= -1e-4) return null;
    // Start where the ray comes down to the highest possible ground, stop below sea level.
    const top = this.maxElevation + 0.5;
    let t = o.y > top ? (o.y - top) / -d.y : 0;
    const tEnd = (o.y + 4) / -d.y;
    const step = 0.4;
    const h = (tt: number) => {
      const x = o.x + d.x * tt;
      const z = o.z + d.z * tt;
      if (x < 0 || z < 0 || x > m.width || z > m.height) return -99;
      return surfaceHeight(m, x, z);
    };
    let prev = t;
    for (; t <= tEnd; t += step) {
      if (o.y + d.y * t <= h(t)) {
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (o.y + d.y * mid <= h(mid)) hi = mid;
          else lo = mid;
        }
        return o.clone().addScaledVector(d, hi);
      }
      prev = t;
    }
    return null;
  }

  private readonly maxElevation: number;

  /** Screen position (CSS pixels relative to the canvas) of a world point. */
  toScreen(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = v.clone().project(this.rig.camera);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((p.x + 1) / 2) * rect.width,
      y: ((1 - p.y) / 2) * rect.height,
      visible: p.z < 1 && p.x >= -1.1 && p.x <= 1.1 && p.y >= -1.1 && p.y <= 1.1,
    };
  }

  /** Ground footprint of the view (4 corners), for the minimap. */
  viewFootprint(): Array<{ x: number; y: number }> {
    const cam = this.rig.camera;
    const out: Array<{ x: number; y: number }> = [];
    for (const [nx, ny] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
      this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), cam);
      const r = this.raycaster.ray;
      let t = r.direction.y < -1e-3 ? -r.origin.y / r.direction.y : 400;
      t = Math.min(t, 400);
      const p = r.origin.clone().addScaledVector(r.direction, t);
      out.push({ x: p.x, y: p.z });
    }
    return out;
  }
}
