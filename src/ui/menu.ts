// Start screen: continue, a new nation (map size, landscape, seed), or the
// skirmish modes. Choosing reloads the page with the settings in the URL, so
// every game starts from a clean slate (and the URL can be shared).

import { BIOMES, type GenBiome } from '../sim/mapgen.ts';
import { saveInfo } from './saves.ts';
import { fetchSave, openFile, remoteSaves, setShareAddress, shareAddress } from './share.ts';
import { SCENARIOS } from '../sim/city/scenarios.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function go(params: Record<string, string | number>): void {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, String(v));
  location.search = q.toString();
}

/** Games from a file, or from the computer that keeps saves for your devices. */
function otherDevices(): HTMLElement {
  const box = el('details', 'menu-share');
  box.appendChild(el('summary', '', '💻 Games from another device'));
  const note = el('p', 'muted');
  const say = (text: string) => (note.textContent = text);
  const list = el('div', 'menu-row');
  const open = async (get: () => Promise<void>) => {
    say('Fetching…');
    try {
      await get();
      go({ load: 'shared' });
    } catch (e) {
      say(`That did not work: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const row = el('div', 'menu-row');
  const address = el('input', 'seed share-address') as HTMLInputElement;
  address.placeholder = 'https://computer.tailnet.ts.net:8443';
  address.value = shareAddress();
  address.setAttribute('aria-label', 'Address of the computer that keeps your saves');
  const connect = el('button', 'btn', 'Connect');
  let asked = 0;
  const refresh = async () => {
    const mine = ++asked;
    list.replaceChildren();
    if (!shareAddress()) return say('On your computer run “npm run saves”, and “tailscale serve” as it says. Enter that address here, on each device: saves and autosaves then go there too, and every device can carry on with them.');
    say('Looking…');
    try {
      const saves = await remoteSaves();
      if (mine !== asked) return;
      for (const s of saves) {
        const b = el('button', 'btn menu-btn');
        const small = el('small');
        small.textContent = `${s.device} · ${s.slot === 'auto' ? 'autosave' : 'save'} · ${s.name} · ${new Date(s.savedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })}`;
        b.append('▶ Continue ', small);
        b.addEventListener('click', () => void open(() => fetchSave(s.id)));
        list.appendChild(b);
      }
      say(saves.length ? 'Your games are sent here too, at every save and autosave.' : 'Connected. Nothing there yet: games you save from now on will be.');
    } catch {
      if (mine === asked) say(`No answer from ${shareAddress()}. Is “npm run saves” running there, and is this device on your tailnet? The browser may also ask leave to reach your local network.`);
    }
  };
  connect.addEventListener('click', () => {
    const wrong = setShareAddress(address.value);
    if (wrong) say(wrong);
    else void refresh();
  });
  row.append(address, connect);

  const file = el('input') as HTMLInputElement;
  file.type = 'file';
  file.hidden = true;
  file.addEventListener('change', () => file.files?.[0] && void open(() => openFile(file.files![0]!)));
  const pick = el('button', 'btn', '📂 Open a saved file…');
  pick.addEventListener('click', () => file.click());
  row.append(pick, file);
  box.append(row, note, list);
  box.addEventListener('toggle', () => box.open && void refresh());
  box.open = !!shareAddress();
  return box;
}

export function showMenu(root: HTMLElement): void {
  const wrap = el('div', 'menu');
  const card = el('div', 'menu-card');
  wrap.appendChild(card);
  card.appendChild(el('h1', 'menu-title', 'ASCENSION'));
  card.appendChild(el('p', 'muted menu-sub', 'Build a nation from 1950 to the stars. Trade, grow, and fight when you must.'));

  const saves = ['manual', 'auto'].map((slot) => ({ slot, info: saveInfo(slot) })).filter((s) => s.info).sort((a, b) => b.info!.savedAt - a.info!.savedAt);
  if (saves.length) {
    const row = el('div', 'menu-row');
    for (const s of saves) {
      const when = new Date(s.info!.savedAt).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
      const b = el('button', 'btn primary menu-btn', `▶ Continue <small>${s.slot === 'auto' ? 'autosave' : 'save'} · ${s.info!.name} · ${when}</small>`);
      b.addEventListener('click', () => go({ load: s.slot }));
      row.appendChild(b);
    }
    card.appendChild(row);
  }
  const rec = saveInfo('replay');
  if (rec) {
    const b = el('button', 'btn menu-btn', `🎬 Watch the replay <small>${rec.name}</small>`);
    b.addEventListener('click', () => go({ replay: 'replay' }));
    card.appendChild(b);
  }

  card.appendChild(otherDevices());

  card.appendChild(el('h2', '', 'New nation'));
  let size = 512;
  let biome: GenBiome = 'temperate';
  const sizes = el('div', 'seg');
  for (const [label, v, hint] of [['Small', 256, '256 × 256'], ['Standard', 512, '512 × 512']] as const) {
    const b = el('button', `btn ${v === size ? 'active' : ''}`, `${label} <small>${hint}</small>`);
    b.addEventListener('click', () => {
      size = v;
      for (const c of sizes.children) c.classList.remove('active');
      b.classList.add('active');
    });
    sizes.appendChild(b);
  }
  card.append(el('div', 'menu-label', 'Map size'), sizes);

  const biomes = el('div', 'biomes');
  for (const [id, info] of Object.entries(BIOMES) as Array<[GenBiome, { name: string; blurb: string }]>) {
    const b = el('button', `biome ${id === biome ? 'active' : ''}`, `<b>${info.name}</b><span>${info.blurb}</span>`);
    b.addEventListener('click', () => {
      biome = id;
      for (const c of biomes.children) c.classList.remove('active');
      b.classList.add('active');
    });
    biomes.appendChild(b);
  }
  card.append(el('div', 'menu-label', 'Landscape'), biomes);

  let difficulty = 'normal';
  const diff = el('div', 'seg');
  for (const [label, v, hint] of [['Easy', 'easy', 'rivals never attack'], ['Normal', 'normal', 'war when they are strong'], ['Hard', 'hard', 'early, aggressive rivals']] as const) {
    const b = el('button', `btn ${v === difficulty ? 'active' : ''}`, `${label} <small>${hint}</small>`);
    b.addEventListener('click', () => {
      difficulty = v;
      for (const c of diff.children) c.classList.remove('active');
      b.classList.add('active');
    });
    diff.appendChild(b);
  }
  let rivals = -1;
  const riv = el('div', 'seg');
  for (const [label, v] of [['Auto', -1], ['None', 0], ['1', 1], ['2', 2], ['3', 3]] as const) {
    const b = el('button', `btn ${v === rivals ? 'active' : ''}`, label);
    b.addEventListener('click', () => {
      rivals = v;
      for (const c of riv.children) c.classList.remove('active');
      b.classList.add('active');
    });
    riv.appendChild(b);
  }
  card.append(el('div', 'menu-label', 'Rival nations'), diff, riv);

  let victory = true;
  const vic = el('div', 'seg');
  for (const [label, v, hint] of [['Ways to win', true, 'economy, federation, space, conquest'], ['Sandbox', false, 'endless, nobody wins']] as const) {
    const b = el('button', `btn ${v === victory ? 'active' : ''}`, `${label} <small>${hint}</small>`);
    b.addEventListener('click', () => {
      victory = v;
      for (const c of vic.children) c.classList.remove('active');
      b.classList.add('active');
    });
    vic.appendChild(b);
  }
  let gradual = true;
  const grad = el('div', 'seg');
  for (const [label, v, hint] of [['Gradual', true, 'buildings unlock as you grow, for rivals too'], ['Everything', false, 'all Modern buildings at once']] as const) {
    const b = el('button', `btn ${v === gradual ? 'active' : ''}`, `${label} <small>${hint}</small>`);
    b.addEventListener('click', () => {
      gradual = v;
      for (const c of grad.children) c.classList.remove('active');
      b.classList.add('active');
    });
    grad.appendChild(b);
  }
  card.append(el('div', 'menu-label', 'Game'), vic, grad);

  const seedRow = el('div', 'menu-row');
  const seed = el('input', 'seed') as HTMLInputElement;
  seed.type = 'number';
  seed.value = String(1 + Math.floor(Math.random() * 99999));
  seed.title = 'Map seed: the same seed gives the same map';
  const start = el('button', 'btn primary', 'Found the nation →');
  start.addEventListener('click', () => go({ mode: 'city', size, biome, seed: Number(seed.value) || 1, difficulty, ...(rivals >= 0 ? { rivals } : {}), ...(victory ? {} : { victory: 0 }), ...(gradual ? {} : { gradual: 0 }) }));
  seedRow.append(el('span', 'menu-label', 'Seed'), seed, start);
  card.appendChild(seedRow);

  card.appendChild(el('h2', '', 'Scenarios'));
  const scen = el('div', 'biomes scenarios');
  for (const sc of SCENARIOS) {
    const b = el('button', 'biome', `<b>${sc.name}</b><span>${sc.blurb}</span><span class="goal-line">🎯 ${sc.goal}</span>`);
    b.addEventListener('click', () => go({ mode: 'city', scenario: sc.id }));
    scen.appendChild(b);
  }
  card.appendChild(scen);

  card.appendChild(el('h2', '', 'Other games'));
  const sk = el('div', 'menu-row');
  const twin = el('button', 'btn', 'Twin Shores <small>the original RTS map</small>');
  twin.addEventListener('click', () => go({ mode: 'skirmish' }));
  const sand = el('button', 'btn', 'Battle sandbox <small>two armies, navies and air forces</small>');
  sand.addEventListener('click', () => go({ mode: 'sandbox' }));
  const watch = el('button', 'btn', 'Watch the AI <small>AI nations play every seat</small>');
  watch.addEventListener('click', () => go({ mode: 'city', size: 256, biome, seed: Number(seed.value) || 1, difficulty, spectate: 1, fog: 0 }));
  sk.append(twin, sand, watch);
  card.appendChild(sk);
  card.appendChild(el('p', 'muted menu-foot', 'Works offline. Desktop and touch. City-states are neutral neighbours you can trade with, buy, or unite with; rival nations grow, expand and, above Easy, go to war.'));

  wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.appendChild(wrap);
}
