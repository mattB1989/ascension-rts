// The advisor: looks at your nation and says what matters most right now, in
// plain words, with one button to act on it. A handful of rules, ranked by how
// urgent they are; the HUD shows the top three.

import { HOUSE_LEVELS, VICTORY } from '../data/city.ts';
import { GOODS, sumTiers, type GoodId } from '../data/goods.ts';
import { nextAge } from '../sim/city/ages.ts';
import { latestReport } from '../sim/city/intel.ts';
import { ATTACK_OPINION, attackForce } from '../ai/cityBot.ts';
import { atWar, unsupplied } from '../sim/city/military.ts';
import { hasTreaty, opinionOf } from '../sim/city/treaties.ts';
import { unlockProblem } from '../sim/city/unlocks.ts';
import { victoryProgress, VICTORY_NAMES } from '../sim/city/victory.ts';
import { get } from '../sim/city/state.ts';
import type { World } from '../sim/world.ts';
import { buildName, landSuits, powerChoice } from './buildGuide.ts';
import { moodCauses, type Mood } from './mood.ts';
import type { OverlayKind } from './overlays.ts';
import { settlers } from './population.ts';
import { recentRoadWear, upkeepText } from './roadWear.ts';
import { nextTier, skillPath } from './skills.ts';

export type AdviceAction = { kind: 'build'; type: string } | { kind: 'trade'; good: GoodId; import: number; export: number } | { kind: 'heat'; overlay: OverlayKind; good?: GoodId } | { kind: 'panel'; panel: string } | { kind: 'goto'; x: number; y: number } | { kind: 'buildAt'; type: string; tx: number; ty: number } | { kind: 'connect'; building: number };

export interface Advice {
  /** 3 urgent, 2 important, 1 a good idea. */
  severity: 1 | 2 | 3;
  icon: string;
  text: string;
  why: string;
  action?: AdviceAction;
  label?: string;
}

/** What builds each material. */
const MAKER: Partial<Record<GoodId, string>> = { lumber: 'sawmill', concrete: 'cement_works', steel: 'steel_mill', food: 'food_plant', goods: 'goods_factory', fuel: 'oil_refinery', electronics: 'electronics_plant' };

/** A nation that would attack `me`, or nearly could: the rule its AI goes by. */
function couldAttack(world: World, nation: number, me: number, army: number): boolean {
  const bot = world.city!.bots.find((b) => b.player === nation && b.nation);
  if (!bot || hasTreaty(world, nation, me, 'peace') || opinionOf(world, nation, me) >= ATTACK_OPINION) return false;
  return army >= attackForce(world, bot, me) * 0.75;
}

/** A way to win that a rival is well on its way to (60%, in an age that counts), or null. */
export function rivalThreat(world: World, player: number): { name: string; text: string } | null {
  if (world.buildings.some((b) => b.owner === player && b.type === 'space_elevator')) {
    const p = victoryProgress(world, player).find((g) => g.kind === 'space')!;
    return { name: VICTORY_NAMES.space, text: p.text };
  }
  if (world.city!.players[player]!.age < VICTORY.minAge) return null;
  const best = victoryProgress(world, player).filter((g) => g.kind !== 'conquest').sort((a, b) => b.frac - a.frac)[0];
  return best && best.frac >= 0.6 ? { name: VICTORY_NAMES[best.kind], text: best.text } : null;
}

/** The causes that weigh most, in a line. */
function moodWhy(mood: Mood): string {
  const top = mood.causes.filter((c) => c.points <= -1).slice(0, 3);
  return top.length ? `Mostly: ${top.map((c) => `${c.text.toLowerCase()} (−${Math.round(-c.points)}%)`).join(', ')}.` : 'Click 😊 at the top to see what weighs on them.';
}

export function advise(world: World, me: number, mood: Mood = moodCauses(world, me)): Advice[] {
  const city = world.city!;
  const pc = city.players[me]!;
  const out: Advice[] = [];
  const mine = world.buildings.filter((b) => b.owner === me);
  const has = (t: string) => mine.some((b) => b.type === t);
  const houses = mine.filter((b) => b.type === 'house' && b.complete && b.city);
  const pop = sumTiers(pc.population);
  const army = world.units.filter((u) => u.owner === me && !u.def.builder).length;

  // War and threats.
  const nations = world.players.filter((p) => p.id !== me && !p.defeated && (p.role === 'nation' || p.role === 'human'));
  for (const n of nations) {
    const theirs = world.units.filter((u) => u.owner === n.id && !u.def.builder).length;
    const war = atWar(world, me, n.id);
    if (war && army < theirs * 0.8) {
      const barracks = mine.find((b) => b.type === 'barracks' && b.complete);
      out.push({
        severity: 3, icon: '⚔', text: `${n.name} is at war with you: ${theirs} units against your ${army}`,
        why: barracks ? 'Train troops at your Barracks (click it), and garrison infantry in your Town Hall.' : 'Build a Barracks (Military) and train riflemen; garrisoned infantry defend a seat.',
        action: barracks ? { kind: 'goto', x: barracks.x, y: barracks.y } : { kind: 'build', type: 'barracks' }, label: barracks ? 'Show Barracks' : 'Build Barracks',
      });
    } else if (!war && couldAttack(world, n.id, me, theirs)) {
      out.push({ severity: 2, icon: '🛡', text: `${n.name} may attack: ${theirs} units to your ${army}`, why: 'They go for neighbours they are not fond of who look weak. More troops, or a peace pact (🤝), keeps them away.', action: { kind: 'build', type: has('barracks') ? 'bunker' : 'barracks' }, label: has('barracks') ? 'Build Bunker' : 'Build Barracks' });
    }
    if ((war || opinionOf(world, n.id, me) < -20) && !latestReport(world, me, n.id)) {
      out.push({ severity: war ? 2 : 1, icon: '🕵', text: `Find ${n.name}'s weak points`, why: 'A spy report shows what to bomb or sabotage: their key power plant, their only steel mill, undefended seats.', action: { kind: 'panel', panel: 'intel' }, label: 'Intelligence' });
    }
  }

  const cut = unsupplied(world, me);
  if (cut.length) {
    out.push({ severity: 3, icon: '🚚', text: `${cut.length} unit${cut.length > 1 ? 's are' : ' is'} out of supply and losing health`, why: 'Away from home, troops need a Supply Depot, Town Hall or Regional Office of yours within 30 tiles. Pull them back, or build a depot nearer.', action: { kind: 'goto', x: cut[0]!.x, y: cut[0]!.y }, label: 'Show' });
  }

  // A rival close to winning.
  if (city.victory.on && city.victory.winner < 0) {
    for (const n of nations) {
      const best = rivalThreat(world, n.id);
      if (best) out.push({ severity: 2, icon: '🏆', text: `${n.name} is close to a ${best.name}`, why: `${best.text}. Embargo them, win over city-states before they do, or take their land.`, action: { kind: 'panel', panel: 'ages' }, label: 'Progress' });
    }
  }

  // Power.
  const plant = powerChoice(world, me);
  const more = { action: { kind: 'build', type: plant } as AdviceAction, label: `Build ${buildName(plant)}` };
  const dark = pc.powerDark ?? Math.max(0, pc.powerDemand - pc.powerSupply);
  if (dark > 0.5 && pc.powerSupply >= pc.powerDemand) {
    out.push({ severity: 3, icon: '⚡', text: `${Math.round(dark)} MW of buildings have no power`, why: 'Enough is made, but not on their roads: power travels along roads, so join them to a power plant\'s.' });
  } else if (dark > 0.5) {
    out.push({ severity: 3, icon: '⚡', text: `Power shortage: ${Math.round(pc.powerDemand)} MW needed, ${Math.round(pc.powerSupply)} MW made`, why: 'Houses without power lose a level and their technicians. Build a power plant (it burns oil) or a hydro plant on a river.', ...more });
  } else if (pc.powerDemand > pc.powerSupply + 0.5) {
    out.push({ severity: 1, icon: '🔋', text: `Running on stored power (${Math.round(pc.powerDemand)} MW used, ${Math.round(pc.powerSupply)} MW made)`, why: 'Fine for a calm spell or a night. If it goes on, storage runs out: add power.', ...more });
  } else if (pc.powerSupply > 0 && pc.powerDemand > pc.powerSupply * 0.85) {
    out.push({ severity: 1, icon: '⚡', text: `Power nearly maxed out (${Math.round(pc.powerDemand)} of ${Math.round(pc.powerSupply)} MW)`, why: 'Add power before the next houses grow.', ...more });
  }

  // Worn roads.
  if (!unlockProblem(world, me, 'maintenance_depot')) {
    const wear = recentRoadWear(world, me);
    if (wear.lacks) {
      const why = `Worn roads slow every truck, so factories and shops run short: yours are at ${Math.round(wear.condition * 100)}% and trucks run at ${Math.round(wear.speed * 100)}% of full speed.`;
      out.push({
        severity: wear.speed < 0.8 ? 2 : 1, icon: '🛣', text: upkeepText(wear),
        ...(wear.lacks === 'depots'
          ? { why: `${why} A depot helps all your roads, wherever it stands.`, action: { kind: 'build', type: 'maintenance_depot' } as AdviceAction, label: 'Build a depot' }
          : { why: `${why} Your depots lack workers: people from houses on their roads.`, action: { kind: 'build', type: 'house' } as AdviceAction, label: 'Build houses' }),
      });
    }
  }

  // Energy mix: wind and sun need storage or firm power; smoke kills.
  if ((pc.variableShare ?? 0) > 0.35 && (pc.storeCapacity ?? 0) < 400) {
    out.push({ severity: 2, icon: '🌬', text: `${Math.round((pc.variableShare ?? 0) * 100)}% of your power is wind and sun, with little storage`, why: 'At night and in calm, cloudy spells they give almost nothing: a dam (hydro plant), grid batteries or nuclear keep the lights on.', action: { kind: 'build', type: pc.age >= 1 ? 'battery_storage' : 'hydro_plant' }, label: pc.age >= 1 ? 'Build Battery' : 'Build Hydro' });
  }
  if ((pc.smogDeaths ?? 0) >= 5) {
    out.push({ severity: 2, icon: '🏭', text: `Smog from oil power killed ${pc.smogDeaths} people last year`, why: 'Cleaner power saves lives: hydro, nuclear (Digital age), or wind backed by storage. Clinics and hospitals halve the toll.', action: { kind: 'panel', panel: 'policy' }, label: 'Energy' });
  }
  if (world.time < (city.oilShockUntil ?? 0) && mine.some((b) => b.def.econ?.powerKind === 'fossil')) {
    out.push({ severity: 1, icon: '🛢', text: 'Oil shock: imported oil is dear', why: 'Pump your own (oil wells), or shift power to hydro, wind or nuclear.' });
  }
  if (mood.happiness < 45 && pop > 100) {
    out.push({ severity: 2, icon: '✊', text: `People are unhappy (${Math.round(mood.happiness)}%): strikes are likely`, why: moodWhy(mood), action: { kind: 'panel', panel: 'mood' }, label: 'See why' });
  }

  // Money.
  const ly = pc.lastYear;
  const net = ly.taxes + ly.trade - ly.imports - ly.upkeep - ly.roads - ly.construction - ly.military;
  if (pc.credits < 1500 && net < 0) {
    out.push({ severity: 3, icon: '₡', text: `Nearly broke: ₡${Math.round(pc.credits)} and losing money`, why: 'Raise taxes a little, export a surplus at the Trade Port, or demolish idle buildings (they cost upkeep).', action: { kind: 'panel', panel: 'budget' }, label: 'Budget' });
  }

  // Needs of houses: what most stop them growing (or keep them at their level).
  if (houses.length >= 4) {
    const lacking: Record<string, number> = {};
    for (const h of houses) {
      const c = h.city!;
      const next = HOUSE_LEVELS[Math.min(HOUSE_LEVELS.length - 1, c.level + 1)]!;
      const cur = HOUSE_LEVELS[c.level]!;
      for (const n of new Set([...cur.needs, ...next.needs])) if (!c.needs[n as keyof typeof c.needs]) lacking[n] = (lacking[n] ?? 0) + 1;
    }
    const share = (n: string) => (lacking[n] ?? 0) / houses.length;
    const food = get(pc.stockpile, 'food');
    if (share('food') > 0.25) {
      if (food < 30) out.push({ severity: share('food') > 0.5 ? 3 : 2, icon: '🍞', text: `Food is running out (${Math.floor(food)} in stock)`, why: 'Farms grow crops on fertile land, a Food Plant turns them into food; a Fishing Harbour makes food on its own.', action: { kind: 'build', type: has('farm') && !has('food_plant') ? 'food_plant' : 'farm' }, label: has('farm') && !has('food_plant') ? 'Build Food Plant' : 'Build Farm' });
      else out.push({ severity: 2, icon: '🧺', text: `${lacking.food} houses can't reach a stocked market`, why: 'Markets serve houses within a few road tiles: build one among those houses.', action: { kind: 'build', type: 'market' }, label: 'Build Market' });
    }
    if (share('water') > 0.25) {
      // Cottages live without water: it is what they need to grow. Houses above that lose a level.
      const losing = houses.filter((h) => !h.city!.needs.water && (HOUSE_LEVELS[h.city!.level]!.needs as readonly string[]).includes('water')).length;
      const source = mine.filter((b) => b.type === 'pumping_station' || b.type === 'water_well');
      const pump = landSuits(world, me, 'pumping_station') && !unlockProblem(world, me, 'pumping_station');
      const dry = mine.some((b) => b.type === 'water_tower' && /^(No|Not enough) water/.test(b.city?.status ?? ''));
      const fix: Pick<Advice, 'why' | 'action' | 'label'> = dry && !source.some((b) => !b.complete)
        ? { why: 'Your Water Towers have room, but your pumps give all they can: a Water Well serves 200 people, a Pumping Station 600.', action: { kind: 'build', type: pump ? 'pumping_station' : 'water_well' }, label: pump ? 'Build Pumping Station' : 'Build Water Well' }
        : source.some((b) => b.complete)
        ? { why: 'Water Towers spread water to the houses near them; check that pumps share their roads.', action: { kind: 'build', type: 'water_tower' }, label: 'Build Water Tower' }
        : source.length
          ? { why: `The ${source[0]!.def.name} is being built. Then place a Water Tower near the houses, on the same roads.` }
          : pump
            ? { why: 'A Pumping Station on a river or lake (or a Water Well anywhere), then Water Towers near the houses.', action: { kind: 'build', type: 'pumping_station' }, label: 'Build Pumping Station' }
            : { why: 'A Water Well works anywhere and serves 200 people; then Water Towers near the houses.', action: { kind: 'build', type: 'water_well' }, label: 'Build Water Well' };
      out.push({ severity: losing > houses.length / 2 ? 3 : losing ? 2 : 1, icon: '💧', text: losing ? `${losing} houses have no water and will shrink` : `${lacking.water} houses need water to grow`, ...fix });
    }
    const service: Array<[string, string, string]> = [['police', 'police_station', 'Police Station'], ['health', 'clinic', 'Clinic'], ['school', 'school', 'School'], ['goods', 'goods_factory', 'Goods Factory']];
    for (const [need, type, label] of service) {
      if (share(need) > 0.3) out.push({ severity: 1, icon: '🏘', text: `${lacking[need]} houses need ${need === 'goods' ? 'goods' : `a ${label.toLowerCase()}`} to grow`, why: need === 'goods' ? 'Goods come from a Goods Factory (plastics from a Refinery) through markets.' : `A ${label} covers the houses within its reach along the roads.`, action: { kind: 'build', type }, label: `Build ${label}` });
    }
  }

  // Jobs and workers.
  // Only part of the people work (the workforce); settlers stop coming once 12% of it is idle.
  const workforce = sumTiers(pc.workforce);
  const unemployed = workforce - sumTiers(pc.employed);
  const vacancies = sumTiers(pc.jobs) - sumTiers(pc.employed);
  const techIdle = pc.workforce[1] - pc.employed[1];
  const coming = settlers(world, me);
  if (coming.stop === 'jobs') out.push({ severity: 3, icon: '🏭', text: coming.text, why: coming.why, action: { kind: 'build', type: has('farm') && !has('food_plant') ? 'food_plant' : 'farm' }, label: 'Build a workplace' });
  else if (coming.stop === 'unhappy') out.push({ severity: 3, icon: '🏚', text: coming.text, why: coming.why, action: { kind: 'panel', panel: 'mood' }, label: 'See why' });
  if (coming.stop !== 'jobs' && pop > 60 && unemployed > Math.max(5, workforce * 0.12)) {
    if (techIdle > unemployed / 2) out.push({ severity: 2, icon: '🏭', text: `${unemployed} people are out of work, mostly technicians`, why: 'Technicians want skilled jobs: steel mills, refineries, power plants, research institutes, schools and clinics.', action: { kind: 'build', type: has('steel_mill') ? 'research_institute' : 'steel_mill' }, label: has('steel_mill') ? 'Build Institute' : 'Build Steel Mill' });
    else out.push({ severity: 2, icon: '🏭', text: `${unemployed} people are out of work`, why: 'Jobless people are unhappy and pay less: build industry (a sawmill, a quarry, a food plant) near the houses.', action: { kind: 'build', type: has('sawmill') ? 'quarry' : 'sawmill' }, label: has('sawmill') ? 'Build Quarry' : 'Build Sawmill' });
  }
  else if (coming.room < vacancies && vacancies > Math.max(12, sumTiers(pc.jobs) * 0.25)) out.push({ severity: 2, icon: '🏠', text: `${vacancies} jobs unfilled`, why: 'Farms and factories run short-handed: line more streets with houses.', action: { kind: 'build', type: 'house' }, label: 'Build Houses' });

  // Construction waiting for a material nobody makes enough of.
  const waiting: Record<string, number> = {};
  for (const b of mine) {
    if (b.complete || !b.city || b.type === 'house') continue;
    for (const [g, n] of Object.entries(b.def.econ?.materials ?? {}) as Array<[GoodId, number]>) if (get(b.city.delivered, g) < n && get(pc.stockpile, g) < n) waiting[g] = (waiting[g] ?? 0) + 1;
  }
  for (const [g, n] of Object.entries(waiting) as Array<[GoodId, number]>) {
    const maker = MAKER[g];
    out.push({ severity: n >= 3 ? 2 : 1, icon: '🚧', text: `${n} building site${n > 1 ? 's' : ''} short of ${GOODS[g].name.toLowerCase()}`, why: maker ? `More ${GOODS[g].name.toLowerCase()}: another ${maker.replace('_', ' ')} (and what feeds it), or import it at the Trade Port.` : 'Import it at the Trade Port.', action: maker ? { kind: 'build', type: maker } : { kind: 'panel', panel: 'trade' }, label: maker ? `Build ${maker.replace('_', ' ')}` : 'Trade' });
  }
  const roadless = mine.filter((b) => b.city && b.type !== 'town_hall' && b.city.access < 0 && !b.city.comp);
  if (roadless.length) {
    const names = [...new Set(roadless.map((b) => b.def.name))];
    out.push({ severity: 2, icon: '🛣', text: roadless.length > 1 ? `${roadless.length} buildings have no road` : `Your ${names[0]} has no road`, why: `${roadless.length > 1 ? `${names.join(', ')}: n` : 'N'}othing can reach them until a road runs along their edge.${roadless.length > 1 ? ' The button does one at a time.' : ''}`, action: { kind: 'connect', building: roadless[0]!.id }, label: '✨ Lay the road' });
  }
  if (mine.some((b) => !b.complete && b.city?.status.startsWith('Cut off'))) out.push({ severity: 2, icon: '🛣', text: 'A building site is cut off from your roads', why: 'Connect its road to the Town Hall (or a warehouse), or join both ends by track between two Rail Stations, so trucks and crews can reach it.' });

  // Skilled people: they come with better houses, not with a hiring button.
  if (pc.age >= 1) {
    const p = skillPath(world, me, nextTier(world, me));
    if (!p.age && p.people < p.goal && p.first) {
      out.push({ severity: 2, icon: '🎓', text: `${p.name}: ${p.people} of ${p.goal}`, why: `They live in ${p.home}s. ${p.first.coming ? `More ${p.first.need} is on its way.` : `What holds your houses back first is ${p.first.need}: ${p.first.have} of ${p.houses} have it.`}`, action: { kind: 'panel', panel: 'people' }, label: `How to get ${p.name.toLowerCase()}` });
    }
  }

  // The next age.
  const next = nextAge(world, me);
  if (next?.ready) out.push({ severity: 2, icon: '🔬', text: `Ready for the ${next.name}`, why: 'Everything it needs is in place: advance to unlock new buildings, people and units.', action: { kind: 'panel', panel: 'ages' }, label: 'Ages' });
  else if (next && pc.population[1] >= 100 && !has('research_institute')) out.push({ severity: 1, icon: '🔬', text: 'Start research towards the next age', why: 'A Research Institute, staffed by technicians, earns the research points the next age needs.', action: { kind: 'build', type: 'research_institute' }, label: 'Build Institute' });

  // Room to grow.
  const regions = Array.from(city.regionOwner).filter((o) => o === me).length;
  if (pc.credits > 15000 && net > 0 && regions < 4) out.push({ severity: 1, icon: '🗺', text: 'Claim more land', why: 'A Regional Office in a free neighbouring region claims it: more land, deposits and room for towns.', action: { kind: 'build', type: 'regional_office' }, label: 'Build Regional Office' });
  if (!latestReport(world, me, me) && pop > 400) out.push({ severity: 1, icon: '🕵', text: 'Know your own weak points', why: 'A report on yourself (half price) lists what an enemy would hit first.', action: { kind: 'panel', panel: 'intel' }, label: 'Intelligence' });

  if (!out.length) out.push({ severity: 1, icon: '👍', text: 'All is well', why: 'Grow: more houses on serviced streets, then save up for the next age (🔬).' });
  return out.sort((a, b) => b.severity - a.severity);
}
