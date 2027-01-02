// Goods on the map: arcs from where things leave to where they arrive, with arrowheads that move
// along them, and a small histogram over every building that holds something.

import * as THREE from 'three';
import { GOODS } from '../data/goods.ts';
import { groundHeight } from '../sim/map.ts';
import type { World } from '../sim/world.ts';
import type { Arrow, Pile } from '../ui/transport.ts';

const SEGMENTS = 20;
/** Tiles between two arrowheads, and how fast they move. */
const SPACING = 10;
const SPEED = 3;
/** World height of a histogram, in tiles. */
const CARD_H = 3.4;

interface Arc {
  a: THREE.Vector3;
  c: THREE.Vector3;
  b: THREE.Vector3;
  length: number;
  color: THREE.Color;
  size: number;
}

const at = (arc: Arc, t: number, out: THREE.Vector3): THREE.Vector3 => {
  const u = 1 - t;
  return out.set(0, 0, 0).addScaledVector(arc.a, u * u).addScaledVector(arc.c, 2 * u * t).addScaledVector(arc.b, t * t);
};

function chart(p: Pile): THREE.CanvasTexture {
  const n = p.bars.length;
  const c = document.createElement('canvas');
  c.width = 20 + n * 40;
  c.height = 132;
  const x = c.getContext('2d')!;
  x.fillStyle = 'rgba(14, 20, 28, 0.86)';
  x.strokeStyle = p.stuck ? '#ff6a5a' : 'rgba(255, 255, 255, 0.35)';
  x.lineWidth = p.stuck ? 6 : 2;
  x.beginPath();
  x.roundRect(3, 3, c.width - 6, c.height - 6, 10);
  x.fill();
  x.stroke();
  x.textAlign = 'center';
  p.bars.forEach((b, i) => {
    const left = 13 + i * 40;
    x.fillStyle = 'rgba(255, 255, 255, 0.12)';
    x.fillRect(left, 26, 34, 62);
    const h = Math.max(3, 62 * b.full);
    x.fillStyle = GOODS[b.good].color;
    x.fillRect(left, 88 - h, 34, h);
    // Dark goods (oil) need an edge to be seen.
    x.strokeStyle = b.out && b.full >= 0.95 ? '#ff6a5a' : 'rgba(255, 255, 255, 0.5)';
    x.lineWidth = b.out && b.full >= 0.95 ? 4 : 1;
    x.strokeRect(left, 88 - h, 34, h);
    x.fillStyle = '#ffffff';
    x.font = 'bold 17px system-ui, sans-serif';
    x.fillText(String(Math.floor(b.amount)), left + 17, 21);
    x.font = '24px sans-serif';
    x.fillText(GOODS[b.good].icon, left + 17, 116);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class FlowView {
  readonly group = new THREE.Group();
  private readonly world: World;
  private lines: THREE.Mesh | null = null;
  private readonly lineMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  private readonly headGeo = new THREE.ConeGeometry(0.5, 1.2, 8).rotateX(Math.PI / 2);
  private readonly headMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  private heads: THREE.InstancedMesh | null = null;
  private arcs: Arc[] = [];
  private arrowsKey = '';
  private readonly cards = new Map<number, { key: string; sprite: THREE.Sprite }>();

  constructor(world: World) {
    this.world = world;
  }

  private height(x: number, y: number): number {
    return Math.max(0, groundHeight(this.world.map, x, y)) + 1;
  }

  /** Show these and nothing else. */
  show(arrows: readonly Arrow[], piles: readonly Pile[]): void {
    const key = arrows.map((a) => `${a.x1},${a.y1},${a.x2},${a.y2},${a.good},${a.by},${Math.round(a.rate)}`).join('|');
    if (key !== this.arrowsKey) {
      this.arrowsKey = key;
      this.setArrows(arrows);
    }
    this.setPiles(piles);
  }

  private setArrows(arrows: readonly Arrow[]): void {
    if (this.lines) {
      this.group.remove(this.lines);
      this.lines.geometry.dispose();
      this.lines = null;
    }
    if (this.heads) {
      this.group.remove(this.heads);
      this.heads.dispose();
      this.heads = null;
    }
    // Several goods between the same two places fan out.
    const lanes = new Map<string, number>();
    this.arcs = arrows.flatMap((w) => {
      const flat = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
      if (flat < 0.5) return [];
      const k = `${w.x1},${w.y1},${w.x2},${w.y2}`;
      const lane = lanes.get(k) ?? 0;
      lanes.set(k, lane + 1);
      // Always to the right of its own direction, so there and back stay apart.
      const side = 0.06 * flat + 0.8 + lane * 1.2;
      const a = new THREE.Vector3(w.x1, this.height(w.x1, w.y1), w.y1);
      const b = new THREE.Vector3(w.x2, this.height(w.x2, w.y2), w.y2);
      const c = new THREE.Vector3((w.x1 + w.x2) / 2 - ((w.y2 - w.y1) / flat) * side, Math.max(a.y, b.y) + 2 + flat * 0.25, (w.y1 + w.y2) / 2 + ((w.x2 - w.x1) / flat) * side);
      // Dark goods would vanish against the ground.
      const color = new THREE.Color(w.color);
      if (color.getHSL({ h: 0, s: 0, l: 0 }).l < 0.35) color.offsetHSL(0, 0, 0.3);
      return [{ a, b, c, color, length: a.distanceTo(c) * 0.5 + c.distanceTo(b) * 0.5 + flat * 0.5, size: 0.07 + Math.min(0.28, Math.sqrt(w.rate) * 0.04) }];
    });
    if (!this.arcs.length) return;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const p = new THREE.Vector3();
    for (const arc of this.arcs) {
      const dx = arc.b.x - arc.a.x;
      const dz = arc.b.z - arc.a.z;
      const n = Math.hypot(dx, dz);
      const base = pos.length / 3;
      for (let i = 0; i <= SEGMENTS; i++) {
        at(arc, i / SEGMENTS, p);
        const w = arc.size;
        pos.push(p.x - (dz / n) * w, p.y, p.z + (dx / n) * w, p.x + (dz / n) * w, p.y, p.z - (dx / n) * w);
        col.push(arc.color.r, arc.color.g, arc.color.b, arc.color.r, arc.color.g, arc.color.b);
        if (i < SEGMENTS) {
          const k = base + i * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.lines = new THREE.Mesh(g, this.lineMat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 18;
    this.heads = new THREE.InstancedMesh(this.headGeo, this.headMat, this.arcs.reduce((t, a) => t + this.headsOn(a), 0));
    this.heads.frustumCulled = false;
    this.heads.renderOrder = 19;
    let i = 0;
    for (const arc of this.arcs) for (let k = 0; k < this.headsOn(arc); k++) this.heads.setColorAt(i++, arc.color);
    this.group.add(this.lines, this.heads);
  }

  private headsOn(arc: Arc): number {
    return Math.max(1, Math.round(arc.length / SPACING));
  }

  private setPiles(piles: readonly Pile[]): void {
    const keep = new Set(piles.map((p) => p.building));
    for (const [id, c] of this.cards) if (!keep.has(id)) this.drop(id, c.sprite);
    for (const p of piles) {
      const b = this.world.getBuilding(p.building);
      if (!b) continue;
      const key = `${p.stuck}${p.bars.map((x) => `${x.good}${Math.floor(x.amount)}`).join()}`;
      const had = this.cards.get(p.building);
      if (had?.key === key) continue;
      if (had) this.drop(p.building, had.sprite);
      const map = chart(p);
      const img = map.image as HTMLCanvasElement;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      s.center.set(0.5, 0);
      s.scale.set((CARD_H * img.width) / img.height, CARD_H, 1);
      s.position.set(b.x, this.height(b.x, b.y) + Math.max(b.w, b.h) * 0.3, b.y);
      s.renderOrder = p.stuck ? 21 : 20;
      this.cards.set(p.building, { key, sprite: s });
      this.group.add(s);
    }
  }

  private drop(id: number, s: THREE.Sprite): void {
    this.group.remove(s);
    s.material.map?.dispose();
    s.material.dispose();
    this.cards.delete(id);
  }

  /** Move the arrowheads along. */
  update(time: number): void {
    if (!this.heads) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const z = new THREE.Vector3(0, 0, 1);
    const p = new THREE.Vector3();
    const ahead = new THREE.Vector3();
    const size = new THREE.Vector3();
    let i = 0;
    for (const arc of this.arcs) {
      const n = this.headsOn(arc);
      for (let k = 0; k < n; k++) {
        const t = ((time * SPEED) / arc.length + k / n) % 1;
        at(arc, t, p);
        at(arc, Math.min(1, t + 0.01), ahead).sub(p);
        if (ahead.lengthSq() > 1e-9) q.setFromUnitVectors(z, ahead.normalize());
        this.heads.setMatrixAt(i++, m.compose(p, q, size.setScalar(0.45 + arc.size * 2)));
      }
    }
    this.heads.instanceMatrix.needsUpdate = true;
  }
}
