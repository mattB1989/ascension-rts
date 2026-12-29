// Name tags and frames for the buildings the player is looking for. Drawn over everything, so
// they show behind other buildings too, and the tags are the same size at any zoom.

import * as THREE from 'three';
import { groundHeight } from '../sim/map.ts';
import type { World } from '../sim/world.ts';

export interface FoundBuilding {
  building: number;
  /** Name tag ('': only the frame). */
  label: string;
  /** The one being looked at. */
  current: boolean;
  /** A problem pin stands on it: the tag goes above. */
  raised: boolean;
}

/** Tag height as a share of the screen's. */
const SIZE = 0.03;
const COLOR = '#ffe14a';

function tag(text: string, current: boolean): THREE.SpriteMaterial {
  const c = document.createElement('canvas');
  const x = c.getContext('2d')!;
  const font = 'bold 34px system-ui, sans-serif';
  x.font = font;
  c.width = Math.ceil(x.measureText(text).width) + 36;
  c.height = 72;
  x.font = font; // resizing cleared it
  x.fillStyle = current ? COLOR : 'rgba(16, 21, 28, 0.92)';
  x.strokeStyle = COLOR;
  x.lineWidth = 4;
  x.beginPath();
  x.roundRect(3, 3, c.width - 6, 52, 14);
  x.fill();
  x.stroke();
  x.fillStyle = COLOR;
  x.beginPath();
  x.moveTo(c.width / 2 - 10, 55);
  x.lineTo(c.width / 2, 71);
  x.lineTo(c.width / 2 + 10, 55);
  x.fill();
  x.fillStyle = current ? '#10151c' : '#ffffff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, c.width / 2, 31);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false });
}

export class FindPins {
  readonly group = new THREE.Group();
  private readonly world: World;
  private readonly frameMat = new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, fog: false, toneMapped: false });
  private readonly bar = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private frames: THREE.InstancedMesh | null = null;
  private tags: THREE.Sprite[] = [];

  constructor(world: World) {
    this.world = world;
  }

  /** Mark these buildings, and no others. */
  show(list: readonly FoundBuilding[]): void {
    for (const s of this.tags) {
      this.group.remove(s);
      s.material.map?.dispose();
      s.material.dispose();
    }
    this.tags = [];
    if (this.frames) {
      this.group.remove(this.frames);
      this.frames.dispose();
      this.frames = null;
    }
    if (!list.length) return;
    const frames = new THREE.InstancedMesh(this.bar, this.frameMat, list.length * 4);
    const m = new THREE.Matrix4();
    let n = 0;
    for (const f of list) {
      const b = this.world.getBuilding(f.building);
      if (!b) continue;
      const base = Math.max(0, groundHeight(this.world.map, b.x, b.y));
      const t = f.current ? 0.3 : 0.16;
      const side = (w: number, h: number, x: number, y: number) => frames.setMatrixAt(n++, m.makeScale(w, 1, h).setPosition(x, base + 0.15, y));
      side(b.w + t, t, b.x, b.ty);
      side(b.w + t, t, b.x, b.ty + b.h);
      side(t, b.h - t, b.tx, b.y);
      side(t, b.h - t, b.tx + b.w, b.y);
      if (!f.label) continue;
      const mat = tag(f.label, f.current);
      const img = mat.map!.image as HTMLCanvasElement;
      const s = new THREE.Sprite(mat);
      s.center.set(0.5, f.raised ? -1.8 : 0);
      s.scale.set((SIZE * img.width) / img.height, SIZE, 1);
      s.position.set(b.x, base + 1.2 + Math.max(b.w, b.h) * 0.35, b.y);
      s.renderOrder = f.current ? 25 : 24;
      this.tags.push(s);
      this.group.add(s);
    }
    frames.count = n;
    frames.renderOrder = 20;
    frames.frustumCulled = false;
    this.frames = frames;
    this.group.add(frames);
  }
}
