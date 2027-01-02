// Keeps saved games for your other devices, and serves the game itself. Play on the tablet, go on at the desktop.
//
//   npm run saves                 serves http://localhost:8787 (this computer only)
//   tailscale serve --bg --https=8443 8787      ...and, privately, your tailnet: https://<computer>.<tailnet>.ts.net:8443
//
// Then give that address under "Your other devices" on the game's start page, on every device.
// PORT, and DIR for where saves go (default ~/.local/share/ascension-saves). One file for each device and slot.

import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 64 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

export interface SaveServerOptions {
  dir: string;
  /** The built game, if there is one. */
  site?: string;
  /** Other sites that may use the saves (the game's public page). */
  origins: readonly string[];
}

/** Only names this computer really goes by: another site can't point its own name here to read the saves. */
const ownHost = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net)(:\d+)?$/i.test(host);

export function saveServer({ dir, site, origins }: SaveServerOptions): Server {
  mkdirSync(dir, { recursive: true });
  return createServer((req, res) => {
    const end = (status: number, body = '', type = 'text/plain') => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    const host = req.headers.host ?? '';
    if (!ownHost(host)) return end(403);
    const origin = req.headers.origin;
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/saves' || url.pathname.startsWith('/saves/')) {
      const local = !!origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      if (origin && origin !== `https://${host}` && origin !== `http://${host}` && !local && !origins.includes(origin)) return end(403);
      if (origin) {
        res.setHeader('access-control-allow-origin', origin);
        res.setHeader('vary', 'origin');
      }
      if (req.method === 'OPTIONS') {
        res.setHeader('access-control-allow-methods', 'GET, PUT');
        res.setHeader('access-control-allow-headers', 'content-type');
        res.setHeader('access-control-allow-private-network', 'true');
        return end(204);
      }
      if (url.pathname === '/saves') {
        const list = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => {
          try {
            return [JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown];
          } catch {
            return [];
          }
        });
        return end(200, JSON.stringify(list), 'application/json');
      }
      const id = url.pathname.slice('/saves/'.length);
      if (!ID.test(id)) return end(400, 'Bad name');
      const file = join(dir, `${id}.save`);
      if (req.method === 'GET') {
        if (!existsSync(file)) return end(404);
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': 'no-store' });
        createReadStream(file).pipe(res);
        return;
      }
      if (req.method !== 'PUT') return end(405);
      const parts: Buffer[] = [];
      let size = 0;
      req.on('data', (d: Buffer) => {
        size += d.length;
        if (size > MAX_BYTES) {
          end(413);
          req.destroy();
        } else parts.push(d);
      });
      req.on('end', () => {
        if (size > MAX_BYTES) return;
        const text = (k: string) => (url.searchParams.get(k) ?? '').slice(0, 80);
        try {
          // Whole or not at all: a connection lost halfway leaves the last save as it was.
          writeFileSync(`${file}.part`, Buffer.concat(parts));
          renameSync(`${file}.part`, file);
          writeFileSync(join(dir, `${id}.json`), JSON.stringify({ id, name: text('name'), device: text('device'), slot: text('slot'), savedAt: Date.now(), size }));
        } catch (e) {
          console.error(e);
          return end(500);
        }
        end(204);
      });
      return;
    }
    if (!site || (req.method !== 'GET' && req.method !== 'HEAD')) return end(404, 'Saves only: build the game with "npm run build" to play it from here.');
    let path: string;
    try {
      path = resolve(site, `.${decodeURIComponent(url.pathname)}`);
    } catch {
      return end(400);
    }
    if (path !== site && !path.startsWith(site + sep)) return end(403);
    if (path === site) path = join(site, 'index.html');
    if (!existsSync(path) || !statSync(path).isFile()) return end(404);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(path).pipe(res);
  });
}

/** Where GitHub Pages serves this project, going by its remote. */
function pagesOrigin(root: string): string[] {
  try {
    const owner = /github\.com[:/]([^/]+)\//.exec(execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))?.[1];
    return owner ? [`https://${owner.toLowerCase()}.github.io`] : [];
  } catch {
    return [];
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), '../..');
  const port = Number(process.env.PORT ?? 8787);
  const dir = process.env.DIR ?? join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'), 'ascension-saves');
  const built = join(root, 'dist');
  const site = existsSync(join(built, 'index.html')) ? built : undefined;
  const origins = pagesOrigin(root);
  saveServer({ dir, site, origins }).listen(port, '127.0.0.1', () => {
    console.log(`Saves from your devices: ${dir}`);
    console.log(site ? `The game: http://localhost:${port}` : 'To play the game from here as well: npm run build, then start this again.');
    console.log(`Also usable from: ${origins.join(', ') || 'no other site'}`);
    console.log(`For your tailnet:  tailscale serve --bg --https=8443 ${port}`);
  });
}
