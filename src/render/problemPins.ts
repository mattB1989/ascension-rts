// Pins over buildings that have stopped (red) or can't keep up (amber): an icon for the
// cause and an exclamation mark, the same size at any zoom.

import * as THREE from 'three';
import { groundHeight } from '../sim/map.ts';
import type { World } from '../sim/world.ts';

export interface ProblemPin {
  building: number;
  icon: string;
  stopped: boolean;
  /** Getting better: shown as a tick. */
  easing?: boolean;
}

/** Pin height as a share of the screen's. */
const SIZE = 0.05;

function texture(icon: string, stopped: boolean, easing: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 112;
  c.height = 128;
  const x = c.getContext('2d')!;
  const color = easing ? '#2fae5b' : stopped ? '#e2412f' : '#f0a020';
  x.fillStyle = color;
  x.beginPath();
  x.moveTo(30, 92);
  x.lineTo(50, 126);
  x.lineTo(70, 92);
  x.fill();
  x.beginPath();
  x.arc(50, 58, 44, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#f6f1e4';
  x.beginPath();
  x.arc(50, 58, 35, 0, Math.PI * 2);
  x.fill();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '42px sans-serif';
  x.fillStyle = '#18222e';
  x.fillText(icon, 50, 61);
  x.fillStyle = color;
  x.strokeStyle = '#ffffff';
  x.lineWidth = 4;
  x.beginPath();
  x.arc(88, 24, 20, 0, Math.PI * 2);
  x.fill();
  x.stroke();
  x.fillStyle = '#ffffff';
  x.font = 'bold 32px sans-serif';
  x.fillText(easing ? '✓' : '!', 88, 26);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ProblemPins {
  readonly group = new THREE.Group();
  private readonly sprites = new Map<number, THREE.Sprite>();
  private readonly mats = new Map<string, THREE.SpriteMaterial>();
  private readonly world: World;

  constructor(world: World) {
    this.world = world;
  }

  /** Mark these buildings, and no others. */
  show(pins: readonly ProblemPin[]): void {
    const keep = new Set(pins.map((p) => p.building));
    for (const [id, s] of this.sprites) {
      if (keep.has(id)) continue;
      this.group.remove(s);
      this.sprites.delete(id);
    }
    for (const p of pins) {
      const b = this.world.getBuilding(p.building);
      if (!b) continue;
      const mat = this.material(p.icon, p.stopped, !!p.easing);
      let s = this.sprites.get(p.building);
      if (!s) {
        s = new THREE.Sprite(mat);
        s.center.set(0.45, 0);
        s.scale.set(SIZE * 0.875, SIZE, 1);
        s.position.set(b.x, Math.max(0, groundHeight(this.world.map, b.x, b.y)) + 1.2 + Math.max(b.w, b.h) * 0.35, b.y);
        this.sprites.set(p.building, s);
        this.group.add(s);
      }
      s.material = mat;
      s.renderOrder = p.stopped ? 22 : 21;
    }
  }

  private material(icon: string, stopped: boolean, easing: boolean): THREE.SpriteMaterial {
    const key = `${icon}${easing || stopped}${easing}`;
    let m = this.mats.get(key);
    if (!m) this.mats.set(key, (m = new THREE.SpriteMaterial({ map: texture(icon, stopped, easing), transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false })));
    return m;
  }
}
