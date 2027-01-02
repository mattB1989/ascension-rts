// Saves beyond this browser: as a file, or on a computer of yours that runs "npm run saves" (tools/saves.ts),
// which your other devices can reach. With an address set, every save and autosave is sent there too.

import { pack, unpack } from '../sim/pack.ts';
import { snapshot, type SaveFile } from '../sim/save.ts';
import type { World } from '../sim/world.ts';
import { putSave } from './saves.ts';

export interface RemoteSave {
  id: string;
  name: string;
  device: string;
  slot: string;
  savedAt: number;
}

const KEY = 'ascension.share';
const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // Private mode: it lasts as long as the page.
  }
};

/** Address of the computer that keeps the saves ('' : none). The game it serves itself uses that one without asking. */
export function shareAddress(): string {
  return read(KEY) ?? (/^(localhost|127\.0\.0\.1)$|\.ts\.net$/.test(location.hostname) && !(import.meta as { env?: { DEV?: boolean } }).env?.DEV ? location.origin : '');
}

/** Returns what is wrong with it, or null once it is kept. */
export function setShareAddress(text: string): string | null {
  const t = text.trim();
  if (!t) {
    write(KEY, '');
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//.test(t) ? t : `https://${t}`);
  } catch {
    return 'That is not an address';
  }
  if (location.protocol === 'https:' && url.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) return 'It has to start with https:// (tailscale serve gives you one)';
  write(KEY, url.origin);
  return null;
}

/** This device, so that two don't overwrite each other. */
function device(): { id: string; name: string } {
  let id = read('ascension.device');
  if (!id) write('ascension.device', (id = Math.random().toString(36).slice(2, 8)));
  const ua = navigator.userAgent;
  const name = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Linux';
  return { id, name };
}

const through = async (data: Uint8Array<ArrayBuffer> | Blob, by: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(by)).arrayBuffer());
/** (Packs at once, before the game moves on; squeezing it takes its time.) */
const toBytes = (world: World, name: string) => through(pack(snapshot(world, name)), new CompressionStream('gzip'));
const fromBytes = async (data: Blob): Promise<SaveFile> => {
  const file = unpack(await through(data, new DecompressionStream('gzip'))) as SaveFile;
  if (typeof file?.version !== 'number' || !file.world) throw new Error('This is not an Ascension save');
  return file;
};

const ask = async (path: string, init?: RequestInit): Promise<Response> => {
  const r = await fetch(shareAddress() + path, { ...init, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`it answered ${r.status}`);
  return r;
};

/** Send the game to your computer, if an address is set. */
export async function sendSave(world: World, slot: string, name: string): Promise<boolean> {
  if (!shareAddress()) return false;
  const me = device();
  const q = new URLSearchParams({ name, device: me.name, slot });
  await ask(`/saves/${me.id}-${slot}?${q}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: await toBytes(world, name) });
  return true;
}

export async function remoteSaves(): Promise<RemoteSave[]> {
  const list = (await (await ask('/saves')).json()) as RemoteSave[];
  return list.filter((s) => typeof s.id === 'string' && typeof s.savedAt === 'number').sort((a, b) => b.savedAt - a.savedAt);
}

/** Bring a save over; it is then in this browser's slot "shared". */
export async function fetchSave(id: string): Promise<void> {
  await putSave(await fromBytes(await (await ask(`/saves/${encodeURIComponent(id)}`)).blob()), 'shared');
}

export async function saveAsFile(world: World, name: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([await toBytes(world, name)], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\w-]+/g, '-')}.ascension`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function openFile(file: Blob): Promise<void> {
  await putSave(await fromBytes(file), 'shared');
}
