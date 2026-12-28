// Look at the game being played in the browser on the local dev server (npm run dev).
// Reads only: the game goes on as before.
//
//   npm run inspect            a report: people, money, power, goods, what is stuck, what the guide says
//   npm run inspect -- --save game.json   also keep the whole game (decode + revive it to play on from there)
//   PORT=5174 npm run inspect  another port

import { writeFileSync } from 'node:fs';
import { sumTiers } from '../src/data/goods.ts';
import { decode } from '../src/sim/codec.ts';
import { revive, type SaveFile } from '../src/sim/save.ts';
import { advise } from '../src/ui/advisor.ts';
import { guide } from '../src/ui/guide.ts';
import { settlers } from '../src/ui/population.ts';

const url = `http://localhost:${process.env.PORT ?? 5173}/__inspect`;
const reply = await fetch(url).catch(() => null);
if (!reply) fail(`No dev server at ${url}: start it with "npm run dev".`);
if (reply.status === 504) fail('No game answered: open one in the browser (and reload the page if it was open before the dev server started).');
if (!reply.ok || !reply.headers.get('content-type')?.includes('json')) fail(`The dev server at ${url} has no inspection (status ${reply.status}): restart it.`);
const text = await reply.text();
const at = process.argv.indexOf('--save');
if (at > 0) writeFileSync(process.argv[at + 1] ?? 'game.json', text);

const world = revive(decode(text) as SaveFile);
const city = world.city;
if (!city) fail('That is a skirmish, not a city game.');

const list = (o: object) => Object.entries(o).filter(([, n]) => typeof n !== 'number' || Math.abs(n) >= 0.5).map(([k, n]) => `${k} ${typeof n === 'number' ? Math.round(n) : JSON.stringify(n)}`).join(', ') || 'none';
const tally = (names: string[]) => list(names.reduce<Record<string, number>>((m, n) => ({ ...m, [n]: (m[n] ?? 0) + 1 }), {}));

console.log(`${world.map.name}, year ${(1950 + world.time / 120).toFixed(1)}, map ${world.map.width}, seed ${city.setup?.seed ?? '?'}, ${city.setup?.difficulty ?? 'normal'}`);
for (const p of world.players) {
  const pc = city.players[p.id]!;
  if (p.id && p.role !== 'nation') continue;
  const mine = world.buildings.filter((b) => b.owner === p.id);
  console.log(`\n== ${p.id ? p.name : 'YOU'}${p.defeated ? ' (defeated)' : ''}`);
  console.log(`people ${sumTiers(pc.population)} (${pc.population.join('/')}), happy ${Math.round(pc.happiness * 100)}%, tax ${Math.round(pc.taxRate * 100)}%`);
  console.log(`work   ${sumTiers(pc.employed)} employed of ${sumTiers(pc.workforce)}, ${sumTiers(pc.jobs)} jobs (${pc.jobs.join('/')})`);
  console.log(`money  ₡${Math.round(pc.credits)}, GDP last year ${Math.round(pc.history.at(-1)?.gdp ?? 0)}; this year ${list(pc.year)}`);
  console.log(`power  ${Math.round(pc.powerSupply)} MW made, ${Math.round(pc.powerDemand)} needed, ${Math.round(pc.powerDark ?? 0)} dark`);
  console.log(`built  ${tally(mine.filter((b) => b.complete).map((b) => b.type))}`);
  console.log(`sites  ${tally(mine.filter((b) => !b.complete).map((b) => b.type))}`);
  if (p.id) continue;
  console.log(`stock  ${list(pc.stockpile)}\nmade   ${list(pc.made)} (a minute)\nused   ${list(pc.used)}\ntrade  ${list(pc.trade)}`);
  console.log(`stuck  ${tally(mine.filter((b) => b.city?.status).map((b) => `${b.type}: ${b.city!.status} ×`))}`);
  const homes = mine.filter((b) => b.type === 'house' && b.complete && b.city);
  const lack: Record<string, number> = {};
  for (const h of homes) for (const [n, ok] of Object.entries(h.city!.needs)) if (!ok) lack[n] = (lack[n] ?? 0) + 1;
  console.log(`homes  ${homes.length}: levels ${tally(homes.map((h) => `L${h.city!.level}:`))}; lacking ${list(lack)}; no road ${homes.filter((h) => h.city!.access < 0).length}; under 35% happy ${homes.filter((h) => h.city!.happiness < 0.35).length}`);
  const s = settlers(world, 0);
  console.log(`settlers ${s.stop ? `STOPPED (${s.stop}): ${s.text}. ${s.why}` : 'coming'}; room for ${s.room}`);
  const g = guide(world, 0);
  console.log(`guide  ${g.chapter} ${g.done}/${g.steps}: ${g.now ? `${g.now.title} (${g.now.why})` : 'nothing to order'}; waiting: ${g.waiting.join(' | ') || 'nothing'}`);
  for (const a of advise(world, 0)) console.log(`advice [${a.severity}] ${a.text}`);
}

function fail(why: string): never {
  console.error(why);
  process.exit(1);
}
