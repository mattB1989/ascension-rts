// Fixed-timestep driver around the simulation. Player input becomes commands,
// which are applied on the next tick and logged (for replays later).

import type { Command, TimedCommand } from './sim/commands.ts';
import { DT, type GameEvent, type World } from './sim/world.ts';

/** Orders Ctrl+Z takes back (sim/city/undo.ts). */
const UNDOABLE = new Set<Command['kind']>(['road', 'rail', 'pipe', 'unroad', 'place', 'placeMany', 'demolish']);

export class Game {
  readonly world: World;
  readonly humanPlayer: number;
  readonly log: TimedCommand[] = [];
  timeScale = 1;
  paused = false;
  private pending: Command[] = [];
  /** Replay mode: the recorded orders, played back at their ticks (your own orders are ignored). */
  private replay: TimedCommand[] | null = null;
  private cursor = 0;
  private events: GameEvent[] = [];
  private acc = 0;

  constructor(world: World, humanPlayer: number) {
    this.world = world;
    this.humanPlayer = humanPlayer;
  }

  issue(cmd: Command): void {
    if (!this.replay) this.pending.push(cmd);
  }

  /**
   * Take back the latest building order. One still waiting for the next tick (the game is paused)
   * is simply dropped; otherwise the simulation undoes it.
   */
  undo(): 'dropped' | 'ordered' {
    let last = this.pending.length - 1;
    while (last >= 0 && !UNDOABLE.has(this.pending[last]!.kind)) last--;
    if (last >= 0) {
      this.pending.splice(last, 1);
      return 'dropped';
    }
    this.issue({ kind: 'undo', player: this.humanPlayer });
    return 'ordered';
  }

  /** Play back a recorded game: `world` must be freshly created from the same setup. */
  playBack(log: TimedCommand[]): void {
    this.replay = log;
    this.cursor = 0;
  }

  get replaying(): boolean {
    return !!this.replay;
  }

  /** Events raised since the last call (UI notifications). */
  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Advance by real elapsed time. Returns the interpolation factor for rendering.
   * At most `budgetMs` of simulation per frame: when a big late-game world can't keep up with the
   * speed asked for, it runs as fast as it can and the screen stays smooth.
   */
  update(frameDt: number, budgetMs = 14): number {
    if (this.paused) return 1;
    this.acc += Math.min(frameDt, 0.25) * this.timeScale;
    let steps = 0;
    const start = performance.now();
    while (this.acc >= DT && steps < 16 && (steps === 0 || performance.now() - start < budgetMs)) {
      let cmds = this.pending;
      this.pending = [];
      if (this.replay) {
        cmds = [];
        const r = this.replay;
        while (this.cursor < r.length && r[this.cursor]!.tick <= this.world.tick) {
          if (r[this.cursor]!.tick === this.world.tick) cmds.push(r[this.cursor]!.cmd);
          this.cursor++;
        }
      }
      for (const cmd of cmds) {
        this.log.push({ tick: this.world.tick, cmd });
        this.world.city?.log?.push({ tick: this.world.tick, cmd });
      }
      this.world.step(cmds);
      if (this.world.events.length) this.events.push(...this.world.events);
      this.acc -= DT;
      steps++;
    }
    if (this.acc >= DT) this.acc = 0; // too far behind (slow frame, or the tab was in the background): drop the backlog
    return this.acc / DT;
  }
}
