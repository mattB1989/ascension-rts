// Labels over the deposits (economy game): a round pin with the resource's icon,
// the same size at any zoom, so it is clear what is in the ground and where a
// quarry, mine or well can go. Deposits outside the player's land are fainter;
// ones already built on, or not yet explored, have none.

import * as THREE from 'three';
import { Deposit, groundHeight, Terrain } from '../sim/map.ts';
import type { World } from '../sim/world.ts';

const LOOK: Record<number, { icon: string; ring: string }> = {
  [Deposit.Ore]: { icon: '⛏', ring: '#e0653a' },
  [Deposit.Oil]: { icon: '🛢', ring: '#1c1c22' },
  [Deposit.Stone]: { icon: '🪨', ring: '#8d8574' },
  [Deposit.Rare]: { icon: '🧲', ring: '#3fd6a0' },
  [Deposit.Uranium]: { icon: '☢', ring: '#c6ec3c' },
};

/** Pin height as a share of the screen's. */
const SIZE = 0.036;

interface Pin {
  sprite: THREE.Sprite;
  kind: number;
  tile: number;
  tiles: number[];
}

function pinTexture(icon: string, ring: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 120;
  const x = c.getContext('2d')!;
  x.fillStyle = ring;
  x.beginPath();
  x.moveTo(26, 80);
  x.lineTo(48, 118);
  x.lineTo(70, 80);
  x.fill();
  x.beginPath();
  x.arc(48, 48, 46, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#f6f1e4';
  x.beginPath();
  x.arc(48, 48, 38, 0, Math.PI * 2);
  x.fill();
  x.font = '46px sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = '#18222e';
  x.fillText(icon, 48, 51);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class DepositPins {
  readonly group = new THREE.Group();
  private readonly pins: Pin[] = [];
  private readonly mats = new Map<number, [THREE.SpriteMaterial, THREE.SpriteMaterial]>();
  private readonly world: World;
  private kinds: ReadonlySet<number> | null = null;
  private lastTick = -1;

  constructor(world: World) {
    this.world = world;
    this.group.visible = false;
  }

  /** Label these kinds of deposit (null: none). */
  show(kinds: ReadonlySet<number> | null): void {
    if (kinds && !this.pins.length) this.build();
    this.kinds = kinds;
    this.group.visible = !!kinds;
    this.lastTick = -1;
  }

  /** Follow what the viewer has explored, owns and has built. */
  update(viewer: number, fogOn: boolean): void {
    const { kinds, world } = this;
    // Twice a second of game time is plenty.
    if (!kinds || (this.lastTick >= 0 && Math.abs(world.tick - this.lastTick) < 8)) return;
    this.lastTick = world.tick;
    const explored = world.players[viewer]?.explored;
    const owner = world.city!.regionOwner;
    for (const p of this.pins) {
      const seen = !fogOn || !explored || !!explored[p.tile];
      p.sprite.visible = kinds.has(p.kind) && seen && !p.tiles.some((i) => world.occupancy[i]);
      p.sprite.material = this.mats.get(p.kind)![owner[world.map.region[p.tile]!] === viewer ? 0 : 1];
    }
  }

  /** One pin per patch: touching deposit tiles of the same kind. */
  private build(): void {
    const map = this.world.map;
    const W = map.width;
    const seen = new Uint8Array(map.deposit.length);
    for (let s = 0; s < seen.length; s++) {
      const kind = map.deposit[s]!;
      // Wells, mines and quarries stand on land: nothing to label out at sea.
      if (!kind || seen[s] || map.terrain[s] === Terrain.Shallow || map.terrain[s] === Terrain.Deep) continue;
      const tiles = [s];
      seen[s] = 1;
      let sx = 0;
      let sy = 0;
      for (let q = 0; q < tiles.length; q++) {
        const tx = tiles[q]! % W;
        const ty = (tiles[q]! - tx) / W;
        sx += tx;
        sy += ty;
        for (let y = Math.max(0, ty - 1); y <= Math.min(map.height - 1, ty + 1); y++) {
          for (let x = Math.max(0, tx - 1); x <= Math.min(W - 1, tx + 1); x++) {
            const j = y * W + x;
            if (seen[j] || map.deposit[j] !== kind) continue;
            seen[j] = 1;
            tiles.push(j);
          }
        }
      }
      const cx = sx / tiles.length + 0.5;
      const cy = sy / tiles.length + 0.5;
      const sprite = new THREE.Sprite(this.material(kind)[0]);
      sprite.center.set(0.5, 0);
      sprite.scale.set(SIZE * 0.8, SIZE, 1);
      sprite.position.set(cx, Math.max(0, groundHeight(map, cx, cy)) + 0.6, cy);
      sprite.renderOrder = 20;
      this.pins.push({ sprite, kind, tile: tiles[0]!, tiles });
      this.group.add(sprite);
    }
  }

  private material(kind: number): [THREE.SpriteMaterial, THREE.SpriteMaterial] {
    let m = this.mats.get(kind);
    if (!m) {
      const map = pinTexture(LOOK[kind]!.icon, LOOK[kind]!.ring);
      const mk = (opacity: number) => new THREE.SpriteMaterial({ map, opacity, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false });
      this.mats.set(kind, (m = [mk(1), mk(0.5)]));
    }
    return m;
  }
}
