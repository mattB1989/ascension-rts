// Dev server only (vite.config.ts): lets tools/inspect.ts read the game open in the browser, and keeps
// code changes from reloading that page (a reload starts a new game). Nothing of this is in the build.
//
//   GET /__inspect   asks the open page for its game and answers with it (src/sim/codec.ts format)
//   POST /__inspect  the page's reply

import type { ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const WAIT_MS = 8000;
const MAX_BYTES = 256 * 1024 * 1024;

export function devInspect(): Plugin {
  return {
    name: 'ascension-inspect',
    apply: 'serve',
    // Code changes wait until the player reloads the page.
    handleHotUpdate: () => [],
    configureServer(server) {
      let asking: ServerResponse[] = [];
      const answer = (status: number, body: string | Buffer) => {
        for (const r of asking) {
          r.statusCode = status;
          r.setHeader('content-type', 'application/json');
          r.end(body);
        }
        asking = [];
      };
      server.middlewares.use('/__inspect', (req, res) => {
        // Only this page and local tools: other sites open in the browser get nothing.
        const origin = req.headers.origin;
        if (origin && origin !== `http://${req.headers.host}`) {
          res.statusCode = 403;
          res.end();
          return;
        }
        if (req.method === 'POST') {
          const parts: Buffer[] = [];
          let size = 0;
          req.on('data', (d: Buffer) => {
            size += d.length;
            if (size > MAX_BYTES) req.destroy();
            else parts.push(d);
          });
          req.on('end', () => {
            answer(200, Buffer.concat(parts));
            res.statusCode = 204;
            res.end();
          });
          return;
        }
        asking.push(res);
        res.on('close', () => (asking = asking.filter((r) => r !== res)));
        if (asking.length === 1) server.ws.send('ascension:inspect', {});
        setTimeout(() => {
          if (asking.includes(res)) answer(504, '{"error":"no game answered"}');
        }, WAIT_MS);
      });
    },
  };
}
