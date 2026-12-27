// The small menu a right click opens on land that suits some buildings.

import type { LandChoice } from './buildGuide.ts';

export interface LandItem extends LandChoice {
  name: string;
  /** Price, or why it is locked. */
  note: string;
  locked: boolean;
}

export class LandMenu {
  private readonly el = document.createElement('div');
  private readonly choose: (c: LandChoice) => void;

  constructor(root: HTMLElement, choose: (c: LandChoice) => void) {
    this.choose = choose;
    this.el.className = 'land-menu hidden';
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    root.appendChild(this.el);
    // Any click elsewhere, zoom or Escape closes it.
    window.addEventListener('pointerdown', (e) => {
      if (!this.el.contains(e.target as Node)) this.hide();
    }, true);
    window.addEventListener('wheel', () => this.hide(), { capture: true, passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.el.classList.contains('hidden')) return;
      e.stopPropagation();
      this.hide();
    }, true);
  }

  show(x: number, y: number, items: LandItem[]): void {
    this.el.replaceChildren(...items.map((it) => {
      const b = document.createElement('button');
      b.className = `cmd ${it.locked ? 'locked' : ''}`;
      const name = document.createElement('span');
      name.className = 'cmd-name';
      name.textContent = it.name;
      const note = document.createElement('span');
      note.className = 'cmd-cost';
      note.textContent = it.note;
      b.append(name, note);
      b.addEventListener('click', () => {
        this.hide();
        this.choose(it);
      });
      return b;
    }));
    this.el.classList.remove('hidden');
    // Keep it on the screen.
    const r = this.el.getBoundingClientRect();
    this.el.style.left = `${Math.max(4, Math.min(x + 6, window.innerWidth - r.width - 4))}px`;
    this.el.style.top = `${Math.max(4, Math.min(y + 6, window.innerHeight - r.height - 4))}px`;
  }

  hide(): void {
    this.el.classList.add('hidden');
  }
}
