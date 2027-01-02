// Interface for the economy game: top bar (money, people, mood, power, date,
// game speed), build palette, an info panel for whatever is selected or being
// placed, and the goods, budget and game panels.

import { buildingDef, BUILDINGS, type BuildingTypeId } from '../data/buildings.ts';
import { AGES } from '../data/ages.ts';
import type { ArmorClass, BuildingDef } from '../data/types.ts';
import { DAMAGE, weaponsOf, type TargetKind } from '../data/weapons.ts';
import { AGE_STEPS, CAPTURE, CITY_PALETTE, HOUSE_LEVELS, houseLevelAge, OVERSEAS, ROAD, econTrainedAt, UNIT_ECON } from '../data/city.ts';
import { nextAge } from '../sim/city/ages.ts';
import { RAIL } from '../sim/city/rail.ts';
import { PIPE } from '../sim/city/pipes.ts';
import { binding, WITH_STATES, canTrade, EMBARGO, hasEmbargo, honouredEmbargo, opinionOf, peaceProblem, researchBonus, TREATIES, treatyProblem, type TreatyKind } from '../sim/city/treaties.ts';
import { VICTORY_NAMES, victoryProgress, type VictoryKind } from '../sim/city/victory.ts';
import { scenarioById } from '../sim/city/scenarios.ts';
import { advise, type Advice, type AdviceAction } from './advisor.ts';
import { buildName, firstStep, landChoices, searchBuildings, type LandChoice } from './buildGuide.ts';
import { LandMenu } from './landMenu.ts';
import { unlockProblem } from '../sim/city/unlocks.ts';
import { buildPrice } from '../sim/city/place.ts';
import { POLICIES, policyCost, policyOf, policyProblem, type PolicyArea } from '../sim/city/policies.ts';
import { drought, smogIndex, sunlight, weather } from '../sim/city/energy.ts';
import { INTEL, latestReport, reportPrice, reportProblem, sabotageProblem, type IntelReport } from '../sim/city/intel.ts';
import type { Sound } from './sound.ts';
import { PERSONALITIES, suggestRoad, suggestSites, suggestStreets } from '../ai/cityBot.ts';
import { UNITS, type UnitTypeId } from '../data/units.ts';
import { armyCap, atWar, recruitPrice, recruitProblem, unsupplied } from '../sim/city/military.ts';
import { GOOD_IDS, GOODS, sumTiers, TIERS, type GoodId } from '../data/goods.ts';
import type { Game } from '../game.ts';
import { houseCapacity, gameMonth, gameYear, settlersWanted } from '../sim/city/economy.ts';
import { stockTotal } from '../sim/city/logistics.ts';
import { automated, get, jobsOf } from '../sim/city/state.ts';
import { buyPrice, OVERLAND, sellPrice } from '../sim/city/trade.ts';
import { dependence, DIPLO, marketOf, purchasePrice, stateOffers, stateValue, stateWants, theyCharge, theyPay } from '../sim/city/diplomacy.ts';
import { DEPOSIT_NAMES, TERRAIN_NAMES, type TerrainId } from '../sim/map.ts';
import type { Building, GameEvent, World } from '../sim/world.ts';
import { materialsText, type PlaceType } from './cityTools.ts';
import type { InputController } from './input.ts';
import type { Minimap } from './minimap.ts';
import type { Selection } from './selection.ts';
import { setOverlay } from '../render/fog.ts';
import { computeOverlay, depositFor, needsSite, OVERLAYS, overlayFor, siteKey, siteOverlay, type OverlayKind, type OverlayMark, type OverlayResult } from './overlays.ts';
import { firstStreet, guide, type Guide, type GuideAct } from './guide.ts';
import { capacity } from './population.ts';
import { MoodAverage, moodCauses, type Mood } from './mood.ts';
import { nextTier, skillPath } from './skills.ts';
import { countOf, depositsSeen, landTypes, overlayTypes, owned, relatedTypes } from './finder.ts';
import type { FoundBuilding } from '../render/findPins.ts';
import { recentRoadWear, upkeepText } from './roadWear.ts';
import { CARD, economyGraph } from './economyGraph.ts';
import { goodPage, jobsAnswer, moneyAnswer, peopleAnswer, powerAnswer, powerSources, runningBalance, storageAnswer, storesOf, understaffed, type Answer, type GoodUse } from './answers.ts';
import { CHART, curveSvg, LINE, readCurve, recent, smooth, yearsOf, type CurveChart } from './curves.ts';
import { TREND_EVERY, type TrendPoint } from '../sim/city/trends.ts';
import { BottleneckWatch, type Bottleneck } from './bottlenecks.ts';
import { flow, flows, RUNNING_OUT, TONE_MARK, yearsText, type Flow } from './flows.ts';
import { arrows, chainGoods, chainGround, chainOf, fleet, flowGround, hasChain, hubReport, hubReports, inAndOut, linkNote, piles, type Arrow, type ChainNode, type Pile } from './transport.ts';
import { CAPACITY, trainProblem, TRAINS, trainsOf, TRUCKS, truckProblem, trucksOf } from '../sim/city/traffic.ts';
import { mayMine, ROYALTY } from '../sim/city/rights.ts';
import { isHub } from '../sim/city/rail.ts';
import { shortOf, towns } from './towns.ts';
import { shareAddress } from './share.ts';
import { expansion, type ExpandOption } from './expand.ts';
import { balances, lackFinder, pairings, wholeChain, type Lack } from './ratios.ts';
import { SURVEY } from '../sim/city/survey.ts';
import { reachOf, reachPreview, type ReachPreview } from './reach.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DEPOSIT_ICONS: Record<number, string> = { 1: '⛏', 2: '🛢', 3: '🪨', 4: '🧲', 5: '☢' };
const SPEEDS = [1, 2, 4, 8, 16];
const NEED_LABEL: Record<string, string> = {
  food: '🍞 Food', water: '💧 Water', goods: '📦 Goods', power: '⚡ Power', police: '🚓 Police', health: '🏥 Health', school: '🎓 School',
  electronics: '💾 Electronics', data: '📡 Data', pharma: '💊 Pharma', university: '🏛 University',
};
const AGE_NAMES = ['Modern Age', 'Digital Age', 'Nano Age', 'Space Age'] as const;

const TOOL_INFO: Record<string, { name: string; text: string }> = {
  road: { name: 'Road', text: `Drag to draw a road (₡${ROAD.cost} a tile, ₡${ROAD.bridgeCost} over shallow water). Every building needs one.` },
  maglev: { name: 'Maglev', text: `Lay over existing track, or new (₡${RAIL.maglevCost} a tile): trains run ${RAIL.maglevSpeed}× as fast on it, and it carries ${CAPACITY.maglev / CAPACITY.rail}× as many.` },
  pipe: { name: 'Pipeline', text: `Drag to lay a pipeline (₡${PIPE.cost} a tile). Oil wells, refineries, power plants and launch sites touching it share oil and fuel, no trucks needed.` },
  rail: { name: 'Railway', text: `Drag to lay track (₡${RAIL.cost} a tile). It crosses roads, and water on road bridges. It links two places as a road does, once a Rail Station of yours stands where it meets your streets.` },
  bulldoze: { name: 'Bulldozer', text: 'Drag over roads and railways to remove them, or click a building to demolish it. No refunds; Ctrl+Z puts it back.' },
};

type PanelKind = 'expand' | 'ratios' | 'transport' | 'chain' | 'advice' | 'economy' | 'good' | 'people' | 'jobs' | 'power' | 'history' | 'mood' | 'goods' | 'budget' | 'trade' | 'diplomacy' | 'intel' | 'policy' | 'ages' | 'menu' | 'help' | 'welcome';

const fmt = (n: number) => (Math.abs(n) >= 10000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`);
const sign = (n: number) => (n >= 0 ? `+${fmt(n)}` : `−${fmt(-n)}`);

/** What a button that opens a page says. */
function pageName(page: string): string {
  const good = GOODS[page.split(':')[1] as GoodId];
  return good ? `${good.icon} ${good.name}` : { budget: '₡ Budget', policy: '📜 Policies', jobs: '👷 Jobs', power: '⚡ Power', people: '👥 People' }[page] ?? '📊 Economy';
}

export class CityHud {
  private readonly world: World;
  private readonly game: Game;
  private readonly selection: Selection;
  private readonly input: InputController;
  private readonly topRes: HTMLDivElement;
  private readonly goodsBar = el('div', 'goodsbar');
  private lastGoods = '';
  private readonly speedBtns: HTMLButtonElement[] = [];
  private readonly info: HTMLDivElement;
  private readonly palette: HTMLDivElement;
  private readonly searchBox: HTMLInputElement;
  /** Tabs and items (re-rendered; the search box beside them keeps its focus). */
  private readonly palBody: HTMLDivElement;
  private readonly landMenu: LandMenu;
  /** A locked building the player asked for: the info panel shows the way to it. */
  private wanted: string | null = null;
  private readonly toastsEl: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private tab = 0;
  /** Overlay picked by the player (null: automatic while placing). */
  private overlay: OverlayKind | null = null;
  private shownOverlay: OverlayKind | null = null;
  private overlayAt = 0;
  /** Milliseconds between overlay refreshes (longer when one is slow to work out). */
  private overlayEvery = 1000;
  /** The building the site overlay is showing, and how many places it could go. */
  private siteType = '';
  private siteSpots = 0;
  private siteState = '';
  /** The overlay as last worked out, and what the building being placed would reach, drawn over it. */
  private ground: OverlayResult | null = null;
  private reach: ReachPreview | null = null;
  private reachKey = '';
  /** Guide steps passed over in this session. */
  private readonly skipped = new Set<string>();
  /** Declare war was pressed once, on whom and when. */
  private warAsk = { on: '', at: 0 };
  private reachAt = 0;
  private pinsKey = '';
  private readonly overlayBar: HTMLDivElement;
  private panelKind: PanelKind | null = null;
  /** The good its page is about, and the one the goods overlay follows. */
  private good: GoodId = 'food';
  /** Game years the curves show. */
  private span = 2;
  private readonly charts = new Map<string, CurveChart>();
  /** What the pointer reads off a curve. */
  private readonly readout = el('div', 'curve-tip hidden');
  /** City-state whose deals are open in the diplomacy panel (0: none). */
  private dealsWith = 0;
  private lastTop = '';
  private lastInfo = '';
  private lastPanel = '';
  private panelHeld = false;
  private wornTold = false;
  private lastPalette = '';
  private paletteAge = 0;
  private refreshAt = 0;
  /** Sound settings (set by main). */
  sound: Sound | null = null;
  /** Save / load / new game, provided by main. */
  onSave: () => void = () => {};
  onLoad: () => void = () => {};
  onSaveFile: () => void = () => {};
  onNew: () => void = () => {};
  hasSave: () => boolean = () => false;
  /** Replays: whether this game can be replayed, and how. */
  canReplay: () => boolean = () => false;
  /** Graphics: the day and night cycle. */
  dayNight = true;
  onDayNight: (on: boolean) => void = () => {};
  quality: 'high' | 'low' = 'high';
  /** Advisor mode: the top priorities instead of (or after) the starter checklist. */
  advisorOn = (() => {
    try {
      return localStorage.getItem('ascension.advisor') !== '0';
    } catch {
      return true;
    }
  })();
  private advice: { second: number; list: Advice[]; guide: Guide | null } = { second: -1, list: [], guide: null };
  onQuality: (q: 'high' | 'low') => void = () => {};
  onReplay: () => void = () => {};
  /** Tint buildings for the current overlay (set by main: renderer.marks.set). */
  onMarks: (marks: OverlayMark[]) => void = () => {};
  /** Label these kinds of deposit on the map (null: none). Set by main: renderer.pins.show. */
  onPins: (kinds: ReadonlySet<number> | null) => void = () => {};
  /** Mark buildings that are stuck on the map. Set by main: renderer.problems.show. */
  onProblems: (list: readonly Bottleneck[]) => void = () => {};
  /** Arrows and small charts on the map (none: take them off). Set by main. */
  onFlow: (arrows: readonly Arrow[], piles: readonly Pile[]) => void = () => {};
  private flowShown = false;
  /** The good the flow map follows (null: all), and the building whose chain is shown. */
  private flowGood: GoodId | null = null;
  private chainType = '';
  private chain: ChainNode[] = [];
  /** Mark the buildings being looked for, on the map and the minimap. Set by main. */
  onFound: (list: readonly FoundBuilding[]) => void = () => {};
  /** Buildings the player asked to see: their types, the one being looked at, and the page to go back to. */
  private find: { types: string[]; at: number; back: string } | null = null;
  private depositAt = { kind: 0, i: 0 };
  private depositCounts = { at: -1, html: '' };
  private readonly findBar = el('div', 'find-bar hidden');
  private lastFind = '';
  private lastFindBar = '';
  private lastOverlayBar = '';
  private readonly watch = new BottleneckWatch();
  private problems: Bottleneck[] = [];
  private problemsAt = -1;
  private readonly moods = new MoodAverage();
  private mood: Mood | null = null;

  constructor(root: HTMLElement, game: Game, selection: Selection, input: InputController, minimap: Minimap) {
    this.world = game.world;
    this.game = game;
    this.selection = selection;
    this.input = input;

    const top = el('div', 'topbar');
    this.topRes = el('div', 'resbar city-res');
    // On press, not click: the bar is redrawn all the time, and a click needs the same element at both ends.
    const openFrom = (e: Event) => {
      const kind = (e.target as HTMLElement).closest<HTMLElement>('[data-panel]')?.dataset.panel;
      if (!kind) return;
      e.stopPropagation();
      this.togglePanel(kind);
    };
    for (const part of [this.topRes, this.goodsBar]) {
      part.addEventListener('pointerdown', openFrom);
      part.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') openFrom(e);
      });
    }
    const speed = el('div', 'speedbar');
    const pause = this.btn('❚❚', 'Pause (Space)', () => this.setSpeed(0), 'btn speed');
    this.speedBtns.push(pause);
    speed.append(pause);
    for (const s of SPEEDS) {
      const b = this.btn(`${s}×`, `Game speed ${s}× (${SPEEDS.indexOf(s) + 1})`, () => this.setSpeed(s), `btn speed x${s}`);
      this.speedBtns.push(b);
      speed.append(b);
    }
    const right = el('div', 'top-actions');
    right.append(
      this.btn('🧭', 'Advice: everything worth doing now, most urgent first', () => this.togglePanel('advice')),
      this.btn('🗺', 'Overlays: land, water, power, services, happiness, pollution', () => this.overlayBar.classList.toggle('hidden')),
      this.btn('📊', 'Economy: how goods flow from raw materials to your people, and where they get stuck', () => this.togglePanel('economy')),
      this.btn('🔭', 'Explore and expand: which regions have the minerals you need, and how to get them', () => this.togglePanel('expand')),
      this.btn('🚚', 'Transport: trucks, stations and docks, and where goods wait for them', () => this.togglePanel('transport')),
      this.btn('📦', 'Goods: stock, made and used', () => this.togglePanel('goods')),
      this.btn('🔬', 'Ages, research and ways to win', () => this.togglePanel('ages')),
      this.btn('🤝', 'Diplomacy: alliances, mining rights and trade with other countries', () => this.togglePanel('diplomacy')),
      this.btn('📜', 'Policies and energy', () => this.togglePanel('policy')),
      this.btn('🕵', 'Intelligence: spy reports and sabotage', () => this.togglePanel('intel')),
      this.btn('🚢', 'Trade with the overseas market', () => this.togglePanel('trade')),
      this.btn('₡', 'Budget and taxes', () => this.togglePanel('budget')),
      this.btn('☰', 'Save, load, new game', () => this.togglePanel('menu')),
      this.btn('?', 'How to play', () => this.togglePanel('help')),
    );
    // Your goods, with what is piling up and what is running down: each opens its own page.
    top.append(this.topRes, speed, this.goodsBar, right);
    // The bar wraps when it is wider than the window: what hangs below it follows.
    new ResizeObserver(() => root.style.setProperty('--bar', `${top.offsetHeight}px`)).observe(top);

    this.toastsEl = el('div', 'toasts');

    const bottom = el('div', 'bottombar city-bottom');
    const mm = el('div', 'minimap-wrap');
    mm.appendChild(minimap.el);
    this.info = el('div', 'selpanel city-info');
    this.palette = el('div', 'palette');
    this.searchBox = el('input', 'pal-search');
    this.searchBox.type = 'search';
    this.searchBox.placeholder = input.touchDevice ? '🔍 Find a building' : '🔍 Find a building ( / )';
    this.searchBox.setAttribute('aria-label', 'Find a building');
    this.searchBox.autocomplete = 'off';
    this.searchBox.spellcheck = false;
    this.palBody = el('div');
    this.palette.append(this.searchBox, this.palBody);
    bottom.append(mm, this.info, this.palette);

    this.panel = el('div', 'city-panel hidden');
    this.overlayBar = el('div', 'overlay-bar hidden');

    root.append(top, this.overlayBar, this.findBar, this.toastsEl, bottom, this.panel, this.readout);
    this.renderOverlayBar();

    // Clicks inside re-rendered areas use data-action attributes.
    for (const area of [this.info, this.palette, this.panel, this.overlayBar, this.findBar]) {
      area.addEventListener('pointerdown', (e) => e.stopPropagation());
      area.addEventListener('click', (e) => {
        const t = (e.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
        if (t) {
          e.stopPropagation();
          this.action(t.dataset.action!, t.dataset.arg ?? '');
        }
      });
    }
    // Not redrawn under a finger or button held down, or the click would be lost.
    this.panel.addEventListener('pointerdown', () => (this.panelHeld = true));
    for (const up of ['pointerup', 'pointercancel']) window.addEventListener(up, () => (this.panelHeld = false), true);
    // Pointing at a curve reads its values there.
    this.panel.addEventListener('pointermove', (e) => this.readCurveAt(e));
    for (const gone of ['pointerleave', 'scroll']) this.panel.addEventListener(gone, () => this.readout.classList.add('hidden'));
    this.panel.addEventListener('input', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.dataset.volume && this.sound) {
        this.sound.settings.volume = Number(r.value) / 100;
        this.sound.apply();
      }
    });
    this.searchBox.addEventListener('input', () => this.renderPalette());
    this.searchBox.addEventListener('keydown', (e) => {
      // Typing is not a game shortcut (R would start a road).
      e.stopPropagation();
      if (e.key === 'Escape') {
        this.clearSearch();
      } else if (e.key === 'Enter') {
        const first = searchBuildings(this.searchBox.value)[0];
        if (first) this.action('build', first.type);
      }
    });
    // A click on the map leaves the box (the canvas keeps the browser from doing it).
    window.addEventListener('pointerdown', (e) => {
      if (e.target !== this.searchBox) this.searchBox.blur();
    }, true);
    this.landMenu = new LandMenu(root, (c) => this.chooseLand(c));
    input.onLand = (choices, x, y) => this.landMenu.show(x, y, choices.map((c) => ({ ...c, ...this.landLabel(c.type) })));
    input.toast = (t) => this.toast(t);
    input.cityKeys = (e) => this.onKey(e);
    selection.onChange(() => {
      this.lastInfo = '';
      this.wanted = null;
    });
    this.renderPalette();

    try {
      if (!localStorage.getItem('ascension.helpSeen.guide')) {
        this.togglePanel('welcome');
        localStorage.setItem('ascension.helpSeen.guide', '1');
      }
    } catch {
      // No storage: don't auto-show.
    }
  }

  private btn(label: string, title: string, onClick: () => void, cls = 'btn'): HTMLButtonElement {
    const b = el('button', cls, label);
    b.title = title;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    return b;
  }

  private setSpeed(s: number): void {
    if (s === 0) this.game.paused = !this.game.paused;
    else {
      this.game.paused = false;
      this.game.timeScale = s;
    }
    this.lastTop = '';
  }

  private onKey(e: KeyboardEvent): boolean {
    if (e.key === 'Escape' && this.find && !this.input.placing) {
      this.action('find-stop', '');
      this.selection.clear();
      return true;
    }
    if (e.key === 'Escape' && this.wanted && !this.input.placing) {
      this.wanted = null;
      this.lastInfo = '';
      return true;
    }
    if (e.key === '/') {
      e.preventDefault();
      this.searchBox.focus();
      this.searchBox.select();
      return true;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      this.setSpeed(0);
      return true;
    }
    const d = /^Digit([1-5])$/.exec(e.code);
    if (d) {
      this.setSpeed(SPEEDS[Number(d[1]) - 1]!);
      return true;
    }
    return false;
  }

  /** Open a page, or close it if it is open. `good:food` is the page about food. */
  private togglePanel(page: string): void {
    const [name, good] = page.split(':') as [PanelKind, GoodId | undefined];
    const same = this.panelKind === name && (!good || good === this.good);
    if (good && good !== this.good) {
      this.good = good;
      // The goods map follows the page.
      if (this.overlay === 'goods') {
        this.overlayAt = 0;
        this.overlayEvery = 0;
        this.renderOverlayBar();
      }
    }
    this.panelKind = same ? null : name;
    this.readout.classList.add('hidden');
    this.panel.scrollTop = 0;
    this.panel.classList.toggle('hidden', this.panelKind === null);
    this.panel.classList.toggle('wide', this.panelKind === 'economy');
    this.panel.scrollLeft = 0;
    this.lastPanel = '';
    this.renderPanel();
  }

  private action(a: string, arg: string): void {
    switch (a) {
      case 'tab':
        this.tab = Number(arg);
        this.clearSearch();
        break;
      case 'overlay':
        this.overlay = this.overlay === arg ? null : (arg as OverlayKind);
        this.overlayAt = 0;
        this.renderOverlayBar();
        break;
      case 'chain': {
        // The building, what feeds it and what feeds that: on the map, with the list beside it.
        this.chainType = arg;
        this.chain = chainOf(this.world, this.game.humanPlayer, arg, this.problems);
        this.overlay = 'chain';
        this.overlayAt = 0;
        this.overlayEvery = 0;
        this.overlayBar.classList.remove('hidden');
        this.renderOverlayBar();
        if (this.panelKind !== 'chain') this.togglePanel('chain');
        this.lastPanel = '';
        break;
      }
      case 'flow-good':
        this.flowGood = (arg || null) as GoodId | null;
        this.overlay = 'flow';
        this.overlayAt = 0;
        this.overlayEvery = 0;
        this.overlayBar.classList.remove('hidden');
        this.renderOverlayBar();
        break;
      case 'hauler':
      case 'unhauler':
        this.game.issue({ kind: 'hauler', player: this.game.humanPlayer, building: Number(arg), more: a === 'hauler' });
        this.lastInfo = '';
        this.lastPanel = '';
        break;
      case 'survey':
        this.game.issue({ kind: 'survey', player: this.game.humanPlayer, region: Number(arg) });
        this.expandAt = -1;
        this.lastPanel = '';
        this.lastInfo = '';
        break;
      case 'office': {
        // At this very spot: the page has checked it.
        const [x, y] = arg.split(',').map(Number);
        this.action('build', 'regional_office');
        if (this.input.placing?.type !== 'regional_office') break;
        this.input.holdPlacement(x!, y!);
        this.input.lookAt(x!, y!);
        this.toast('Click to build here, or move the mouse to choose another spot');
        break;
      }
      case 'look': {
        const [x, y] = arg.split(',').map(Number);
        this.input.lookAt(x!, y!);
        this.onAlert(x!, y!);
        break;
      }
      case 'truck':
      case 'untruck':
        this.game.issue({ kind: 'truck', player: this.game.humanPlayer, building: Number(arg), more: a === 'truck' });
        this.lastInfo = '';
        this.lastPanel = '';
        break;
      case 'heat': {
        // From a panel: show this overlay, with the bar that explains it and turns it off.
        const [kind, x, y] = arg.split(',');
        this.overlay = kind as OverlayKind;
        this.overlayAt = 0;
        this.lastPanel = '';
        this.overlayBar.classList.remove('hidden');
        this.renderOverlayBar();
        if (x) this.input.lookAt(Number(x), Number(y));
        // On a small screen the panel would cover the map.
        if (window.innerWidth < 900) this.action('close', '');
        break;
      }
      case 'build-at': {
        const [type, tx, ty] = arg.split(',');
        this.action('build', type!);
        if (this.input.placing?.type !== type) break;
        const near = suggestSites(this.world, this.game.humanPlayer, type as BuildingTypeId, 200).sort((a, b) => Math.hypot(a[0] - Number(tx), a[1] - Number(ty)) - Math.hypot(b[0] - Number(tx), b[1] - Number(ty)))[0];
        if (near) this.input.holdPlacement(near[0], near[1]);
        this.input.lookAt(near?.[0] ?? Number(tx), near?.[1] ?? Number(ty));
        this.toast('Click to build here, or move the mouse to choose another spot');
        break;
      }
      case 'build': {
        const lock = this.ageLock(arg);
        if (lock) {
          this.toast(lock.startsWith('Needs the') ? `${lock}: see 🔬 Ages` : `🔒 ${lock}`);
          // Show the way to it in the info panel.
          this.input.cancelPlacement();
          this.selection.clear();
          this.wanted = arg;
          this.lastInfo = '';
          break;
        }
        this.clearSearch();
        this.selection.clear();
        this.wanted = null;
        this.input.startPlacement(arg as PlaceType);
        // The ones you have already are marked while you choose a place.
        this.find = null;
        this.updateFind();
        this.lastInfo = '';
        break;
      }
      case 'land': {
        const [type, tx, ty] = arg.split(',');
        this.chooseLand({ type: type as BuildingTypeId, tx: Number(tx), ty: Number(ty) });
        break;
      }
      case 'guide-show': {
        this.action('build', arg);
        const spot = this.input.placing?.type === arg ? suggestSites(this.world, this.game.humanPlayer, arg as BuildingTypeId)[0] : undefined;
        if (spot) {
          this.input.holdPlacement(spot[0], spot[1]);
          this.input.lookAt(spot[0], spot[1]);
          this.toast('A good spot: click to build here, or move the mouse to choose another');
        } else if (this.input.placing) this.toast(arg === 'trade_port' ? 'Pick a stretch of coast: the preview says if ships can reach it' : 'No good spot found on your land: try one yourself, or skip this step');
        break;
      }
      case 'guide-skip':
        this.skipped.add(arg);
        this.advice.second = -1;
        this.lastInfo = '';
        break;
      case 'guide-do':
        this.guideDo(arg);
        break;
      case 'forget':
        this.wanted = null;
        this.lastInfo = '';
        break;
      case 'advance':
        this.game.issue({ kind: 'advanceAge', player: this.game.humanPlayer });
        this.lastPanel = '';
        break;
      case 'confirm':
        this.input.confirmPlacement();
        break;
      case 'cancel':
        if (this.input.placing) this.input.cancelPlacement();
        else this.selection.clear();
        this.lastInfo = '';
        break;
      case 'demolish': {
        const b = this.world.getBuilding(Number(arg));
        if (b) this.game.issue({ kind: 'demolish', player: this.game.humanPlayer, building: b.id });
        this.selection.clear();
        break;
      }
      case 'trade': {
        const [g, field, delta] = arg.split(':') as [GoodId, 'import' | 'export', string];
        const pc = this.world.city!.players[this.game.humanPlayer]!;
        const rule = pc.trade[g] ?? { import: 0, export: -1 };
        let imp = rule.import;
        let exp = rule.export;
        const steps = [0, 20, 50, 100, 200, 400];
        const move = (v: number, list: number[], d: number) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))) + d))]!;
        if (field === 'import') imp = move(imp, steps, Number(delta));
        else exp = move(exp, [-1, ...steps], Number(delta));
        this.game.issue({ kind: 'tradeRule', player: this.game.humanPlayer, good: g, import: imp, export: exp });
        this.lastPanel = '';
        break;
      }
      case 'deals':
        this.dealsWith = this.dealsWith === Number(arg) ? 0 : Number(arg);
        this.lastPanel = '';
        break;
      case 'deal': {
        const [st, g, field, delta] = arg.split(':') as [string, GoodId, 'import' | 'export', string];
        const state = Number(st);
        const pc = this.world.city!.players[this.game.humanPlayer]!;
        const rule = pc.deals[state]?.[g] ?? { import: 0, export: -1 };
        const steps = [0, 20, 50, 100, 200, 400];
        const move = (v: number, list: number[], d: number) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))) + d))]!;
        const imp = field === 'import' ? move(rule.import, steps, Number(delta)) : rule.import;
        const exp = field === 'export' ? move(rule.export, [-1, ...steps], Number(delta)) : rule.export;
        this.game.issue({ kind: 'deal', player: this.game.humanPlayer, state, good: g, import: imp, export: exp });
        this.lastPanel = '';
        break;
      }
      case 'union':
        this.game.issue({ kind: 'acceptUnion', player: this.game.humanPlayer, state: Number(arg) });
        break;
      case 'recruit': {
        const [bid, unit] = arg.split(':');
        this.game.issue({ kind: 'recruit', player: this.game.humanPlayer, building: Number(bid), unit: unit as UnitTypeId });
        this.lastInfo = '';
        break;
      }
      case 'war':
        // Asked twice: it costs opinion and every treaty with them.
        if (this.warAsk.on !== arg || performance.now() - this.warAsk.at > 6000) {
          this.warAsk = { on: arg, at: performance.now() };
          this.lastPanel = '';
          break;
        }
        this.warAsk = { on: '', at: 0 };
        this.game.issue({ kind: 'declareWar', player: this.game.humanPlayer, target: Number(arg) });
        this.lastPanel = '';
        break;
      case 'embargo':
      case 'unembargo':
        this.game.issue({ kind: 'embargo', player: this.game.humanPlayer, target: Number(arg), on: a === 'embargo' });
        this.lastPanel = '';
        break;
      case 'peace':
        this.game.issue({ kind: 'makePeace', player: this.game.humanPlayer, target: Number(arg) });
        this.lastPanel = '';
        break;
      case 'treaty':
      case 'untreaty': {
        const [t, k] = arg.split(':');
        this.game.issue({ kind: a === 'treaty' ? 'proposeTreaty' : 'cancelTreaty', player: this.game.humanPlayer, target: Number(t), treaty: k as TreatyKind });
        this.lastPanel = '';
        break;
      }
      case 'explore':
        this.input.exploreSelected();
        this.toast('🧭 Off to explore');
        this.lastInfo = '';
        break;
      case 'stop':
        this.input.stopSelected();
        break;
      case 'buy':
        this.game.issue({ kind: 'buyState', player: this.game.humanPlayer, state: Number(arg) });
        break;
      case 'tax': {
        const pc = this.world.city!.players[this.game.humanPlayer]!;
        this.game.issue({ kind: 'taxRate', player: this.game.humanPlayer, rate: pc.taxRate + Number(arg) });
        this.lastPanel = '';
        break;
      }
      case 'sound':
        this.sound?.toggle(arg as 'sfx' | 'music');
        this.lastPanel = '';
        break;
      case 'close':
        this.panelKind = null;
        this.panel.classList.add('hidden');
        this.readout.classList.add('hidden');
        break;
      case 'save':
        this.onSave();
        this.lastPanel = '';
        break;
      case 'save-file':
        this.onSaveFile();
        break;
      case 'load':
        this.onLoad();
        break;
      case 'new':
        this.onNew();
        break;
      case 'replay':
        this.onReplay();
        break;
      case 'quality':
        this.quality = this.quality === 'high' ? 'low' : 'high';
        this.onQuality(this.quality);
        this.lastPanel = '';
        break;
      case 'panel':
        this.togglePanel(arg);
        break;
      case 'span':
        this.span = Number(arg);
        this.lastPanel = '';
        break;
      case 'rule': {
        // An answer carried out: buy up to so much, sell above so much, or stop selling.
        const [g, imp, exp] = arg.split(':') as [GoodId, string, string];
        const low = GOODS[g].name.toLowerCase();
        this.game.issue({ kind: 'tradeRule', player: this.game.humanPlayer, good: g, import: Number(imp), export: Number(exp) });
        this.toast(Number(imp) > 0 && Number(exp) < 0 ? `Importing ${low} up to ${imp}` : Number(exp) >= 0 ? `Selling ${low} above ${exp}` : `${low.charAt(0).toUpperCase()}${low.slice(1)}: no more trade`);
        this.lastPanel = '';
        break;
      }
      case 'policy': {
        const [area, option] = arg.split(':');
        this.game.issue({ kind: 'setPolicy', player: this.game.humanPlayer, area: area as PolicyArea, option: option! });
        this.lastPanel = '';
        break;
      }
      case 'spy':
        this.game.issue({ kind: 'spyReport', player: this.game.humanPlayer, target: Number(arg) });
        this.lastPanel = '';
        break;
      case 'sabotage':
        this.game.issue({ kind: 'sabotage', player: this.game.humanPlayer, building: Number(arg) });
        this.lastPanel = '';
        break;
      case 'advisor':
        this.advisorOn = !this.advisorOn;
        try {
          localStorage.setItem('ascension.advisor', this.advisorOn ? '1' : '0');
        } catch {
          // Settings are a convenience only.
        }
        this.lastPanel = '';
        this.lastInfo = '';
        break;
      case 'daynight':
        this.dayNight = !this.dayNight;
        this.onDayNight(this.dayNight);
        this.lastPanel = '';
        break;
      case 'goto': {
        // One of your buildings: mark it, and the others like it.
        const [x, y] = arg.split(',').map(Number);
        const b = this.buildingAt(x!, y!);
        if (b) this.lookFor([b.type], b.id);
        else this.input.lookAt(x!, y!);
        break;
      }
      case 'find': {
        const [types, at] = arg.split('@');
        const [x, y] = (at ?? '').split(',').map(Number);
        this.lookFor(types!.split('+'), at ? this.buildingAt(x!, y!)?.id : undefined);
        break;
      }
      case 'find-step': {
        if (!this.find) break;
        const list = owned(this.world, this.game.humanPlayer, this.find.types);
        const i = list.findIndex((b) => b.id === this.find!.at);
        const next = list[(Math.max(0, i) + Number(arg) + list.length) % list.length];
        if (next) this.lookFor(this.find.types, next.id);
        break;
      }
      case 'deposit': {
        // The nearest one first; asked again, the next.
        const kind = Number(arg);
        const list = depositsSeen(this.world, this.game.humanPlayer, kind);
        const name = DEPOSIT_NAMES[kind as 1];
        if (!list.length) {
          this.toast(`No free ${name.toLowerCase()} on the land you have explored: have a region surveyed (🔭), or send a unit to 🧭 Explore`);
          break;
        }
        this.depositAt = { kind, i: this.depositAt.kind === kind ? (this.depositAt.i + 1) % list.length : 0 };
        const p = list[this.depositAt.i] ?? list[0]!;
        const me = this.game.humanPlayer;
        this.overlay = 'land';
        this.overlayAt = 0;
        this.overlayBar.classList.remove('hidden');
        this.renderOverlayBar();
        this.input.lookAt(p.x, p.y);
        this.onAlert(p.x, p.y);
        this.toast(`${name} ${this.depositAt.i + 1} of ${list.length}, in ${p.region}: ${p.owner === me ? 'your land, ready to build on' : p.owner >= 0 ? `belongs to ${this.world.players[p.owner]?.name ?? 'someone else'}${mayMine(this.world, me, p.owner) ? ', where you have mining rights' : ': ask for mining rights (🤝)'}` : 'free land, claim it with a Regional Office'}`);
        break;
      }
      case 'find-back': {
        const back = this.find?.back;
        this.action('find-stop', '');
        if (back) this.togglePanel(back);
        break;
      }
      case 'find-stop':
        this.find = null;
        this.updateFind();
        break;
    }
  }

  private buildingAt(x: number, y: number): Building | undefined {
    const b = this.world.getBuilding(this.world.occupancy[Math.floor(y) * this.world.map.width + Math.floor(x)] ?? 0);
    return b?.city && b.owner === this.game.humanPlayer ? b : undefined;
  }

  /** Go to one of these buildings and mark them all. Asked again: the next one. */
  private lookFor(types: string[], id?: number): void {
    const list = owned(this.world, this.game.humanPlayer, types);
    if (!list.length) {
      this.toast('You have none of these yet');
      return;
    }
    const same = this.find?.types.join() === types.join();
    let to = list.find((b) => b.id === id);
    if (!to && same) to = list[(list.findIndex((b) => b.id === this.find!.at) + 1) % list.length];
    if (!to) {
      const v = this.input.viewCentre;
      to = list.reduce((a, b) => (Math.hypot(b.x - v.x, b.y - v.y) < Math.hypot(a.x - v.x, a.y - v.y) ? b : a));
    }
    // The economy chart fills the screen, and so does any page on a small one: step aside, with a way back.
    let back = this.find?.back ?? '';
    if (this.panelKind) {
      back = '';
      if (this.panelKind === 'economy' || window.innerWidth < 900) {
        back = this.panelKind === 'good' ? `good:${this.good}` : this.panelKind;
        this.action('close', '');
      }
    }
    this.find = { types, at: to.id, back };
    this.input.lookAt(to.x, to.y);
    if (!this.input.placing) this.selection.set([to.id]);
    this.updateFind();
  }

  /** Mark what the player looks for or, while placing a building, the ones like it. */
  private updateFind(): void {
    const placing = this.input.placing?.type;
    const types = this.find?.types ?? (placing && !TOOL_INFO[placing] ? [placing] : []);
    const list = types.length ? owned(this.world, this.game.humanPlayer, types) : [];
    if (this.find && !list.length) this.find = null;
    const at = this.find?.at ?? 0;
    const stuck = new Set(this.problems.map((p) => p.building));
    const sameName = new Map<string, number>();
    const found = list.map((b): FoundBuilding => {
      const n = (sameName.get(b.type) ?? 0) + 1;
      sameName.set(b.type, n);
      // A whole town of name tags would hide the town: frames say enough.
      const label = list.length <= 40 || b.id === at ? `${b.def.name} ${n}${b.complete ? '' : ' 🚧'}` : '';
      return { building: b.id, label, current: b.id === at, raised: stuck.has(b.id) };
    });
    const key = found.map((f) => `${f.building}${f.label}${f.current}${f.raised}`).join('|');
    if (key !== this.lastFind) {
      this.lastFind = key;
      this.onFound(found);
    }
    const i = list.findIndex((b) => b.id === at);
    const now = list[i];
    const html = this.find
      ? `<b>📍 ${esc(now ? now.def.name : countOf(list.length, list[0]!.def.name))}</b><span>${now ? i + 1 : '–'} of ${list.length}</span>${list.length > 1 ? '<button class="mini" data-action="find-step" data-arg="-1" title="The one before">◀</button><button class="mini" data-action="find-step" data-arg="1" title="The next one">▶</button>' : ''}${this.find.back ? '<button class="mini" data-action="find-back">↩ Back</button>' : ''}<button class="mini" data-action="find-stop" title="Stop marking them (Esc)">✕</button>`
      : '';
    if (html !== this.lastFindBar) {
      this.lastFindBar = html;
      this.findBar.innerHTML = html;
      this.findBar.classList.toggle('hidden', !html);
    }
    if (!html) return;
    // Below the maps bar, and beside an open page.
    const maps = this.overlayBar.getBoundingClientRect();
    this.findBar.style.top = maps.height ? `${maps.bottom + 6}px` : '';
    const page = this.panelKind && window.innerWidth >= 900 ? this.panel.offsetWidth : 0;
    // On a phone held upright the buttons run down the right edge.
    const side = window.innerWidth <= 700 && window.innerHeight > window.innerWidth ? 48 : 0;
    this.findBar.style.left = `${(window.innerWidth - page - side) / 2}px`;
  }

  /** Buttons that lead to deposits on explored land (counted anew every few seconds). */
  private depositButtons(): string {
    if (this.depositCounts.at < 0 || this.world.tick - this.depositCounts.at > 75) {
      const html = [1, 2, 3, 4, 5].map((k) => {
        const n = depositsSeen(this.world, this.game.humanPlayer, k).length;
        return `<button class="mini ${n ? '' : 'disabled'}" data-action="deposit" data-arg="${k}" title="${n ? 'Go to the nearest free one; click again for the next' : 'None on the land you have explored'}">${DEPOSIT_ICONS[k]} ${DEPOSIT_NAMES[k as 1]} ${n}</button>`;
      }).join('');
      this.depositCounts = { at: this.world.tick, html };
    }
    return `<div class="find-row"><span class="muted">Free deposits</span>${this.depositCounts.html}</div>`;
  }

  /** Buttons that find your buildings of these types on the map, one for each type you have. */
  private findButtons(types: readonly string[], most = 8): string {
    const count = new Map<string, number>();
    for (const b of owned(this.world, this.game.humanPlayer, types)) count.set(b.type, (count.get(b.type) ?? 0) + 1);
    return types.filter((t) => count.has(t)).slice(0, most).map((t) => `<button class="mini ${this.find?.types.join() === t ? 'on' : ''}" data-action="find" data-arg="${t}" title="Show on the map; click again for the next one">📍 ${esc(countOf(count.get(t)!, buildName(t)))}</button>`).join('');
  }

  /** The others like this building, who supplies it and who uses what it makes. */
  private relatedHtml(type: string): string {
    const like = this.findButtons([type]);
    const linked = this.findButtons(relatedTypes(type), 6);
    return like || linked ? `<div class="find-row">${like}${linked ? `<span class="muted">Works with</span>${linked}` : ''}</div>` : '';
  }

  toast(text: string): void {
    const last = this.toastsEl.lastElementChild as HTMLElement | null;
    if (last && last.dataset.text === text) {
      last.classList.remove('fade');
      void last.offsetWidth;
      last.classList.add('fade');
      return;
    }
    const t = el('div', 'toast fade', text);
    t.dataset.text = text;
    this.toastsEl.appendChild(t);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstElementChild?.remove();
    setTimeout(() => t.remove(), 3200);
  }

  handleEvents(events: readonly GameEvent[]): void {
    const me = this.game.humanPlayer;
    for (const e of events) {
      if (e.kind === 'defeated' && e.player === me) {
        this.showDefeat(this.world.players[e.by]?.name ?? 'the enemy');
        continue;
      }
      if (e.kind === 'victory' && e.how === 'scenario') {
        const sc = scenarioById(this.world.city!.victory.scenario);
        if (e.player === me) this.showEnd('Scenario complete!', 'win', `${sc?.name ?? 'Scenario'}: ${sc?.goal ?? ''} You can keep playing.`, 'Keep playing');
        else this.showEnd('Scenario failed', 'lose', `${sc?.name ?? 'Scenario'}: ${sc?.goal ?? ''} ${this.world.players[me]?.defeated || !this.world.buildings.some((b) => b.owner === me && b.type === 'town_hall') ? 'Your capital has fallen.' : 'Time ran out.'}`, 'Keep playing');
        continue;
      }
      if (e.kind === 'victory') {
        const how = VICTORY_NAMES[e.how as VictoryKind] ?? 'Victory';
        if (e.player === me) this.showEnd('Victory!', 'win', `${how}. Your nation leads the world. You can keep playing.`, 'Keep playing');
        else this.showEnd('Defeat', 'lose', `${this.world.players[e.player]?.name ?? 'A rival'} has won: ${how.toLowerCase()}.`, 'Keep playing');
        continue;
      }
      if (e.kind === 'underAttack' && e.player === me) {
        this.onAlert(e.x, e.y);
        continue;
      }
      if (!('player' in e) || (e.player !== me && e.player !== -1)) continue;
      if (e.kind === 'unitLost' && e.reason === 'attrition') this.toast('💀 A unit died far from home: it ran out of supplies. 🧭 Explore brings units back in time');
      if (e.kind === 'notify') this.toast(e.text);
      else if (e.kind === 'buildingComplete') {
        const b = this.world.getBuilding(e.building);
        if (b && b.type !== 'house') this.toast(`${b.def.name} complete`);
      }
    }
  }

  // -------------------------------------------------------------------------

  /** Called with the location of an attack (the minimap pings it). */
  onAlert: (x: number, y: number) => void = () => {};

  private showDefeat(by: string): void {
    this.showEnd('Defeat', 'lose', `Your last seat of government has fallen to ${by}.`, 'Keep watching');
  }

  private showEnd(title: string, cls: string, text: string, stay: string): void {
    const o = el('div', 'gameover');
    const card = el('div', 'gameover-card');
    card.append(el('h1', cls, title), el('p', 'muted', text));
    const report = el('div', 'end-report');
    report.innerHTML = this.reportHtml();
    card.append(report);
    const again = el('button', 'btn primary', 'New game');
    again.addEventListener('click', () => this.onNew());
    const look = el('button', 'btn', stay);
    look.addEventListener('click', () => o.remove());
    const row = el('div', 'gameover-actions');
    row.append(again, look);
    if (this.canReplay()) {
      const watch = el('button', 'btn', '🎬 Watch the replay');
      watch.addEventListener('click', () => this.onReplay());
      row.append(watch);
    }
    card.append(row);
    o.appendChild(card);
    o.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.getElementById('ui')!.appendChild(o);
  }

  private renderOverlayBar(): void {
    const active = this.overlay;
    const info = OVERLAYS.find((o) => o.id === (active ?? this.shownOverlay));
    const shown = active ?? this.shownOverlay;
    const find = shown ? this.findButtons(overlayTypes(this.world, this.game.humanPlayer, shown, this.good)) : '';
    let html = `<div class="ov-btns">${OVERLAYS.filter((o) => o.id !== 'chain' || active === 'chain').map((o) => `<button class="ov ${o.id === active ? 'on' : ''}" data-action="overlay" data-arg="${o.id}" title="${o.name}">${o.icon}<span>${o.name}</span></button>`).join('')}</div>${info ? `<div class="ov-legend">${info.id === 'goods' ? `<b>${GOODS[this.good].icon} ${GOODS[this.good].name}.</b> ` : ''}${info.legend}</div>` : ''}${find ? `<div class="find-row">${find}</div>` : ''}`;
    if (shown === 'flow') {
      const moving = [...new Set((this.world.city!.hauls ?? []).filter((h) => h.owner === this.game.humanPlayer && h.rate >= 0.5).map((h) => h.good))].sort((p, q) => GOOD_IDS.indexOf(p) - GOOD_IDS.indexOf(q));
      if (this.flowGood && !moving.includes(this.flowGood)) moving.push(this.flowGood);
      html += `<div class="find-row"><button class="mini ${this.flowGood ? '' : 'on'}" data-action="flow-good" data-arg="">All goods</button>${moving.map((g) => `<button class="mini ${this.flowGood === g ? 'on' : ''}" data-action="flow-good" data-arg="${g}" title="Follow only ${esc(GOODS[g].name.toLowerCase())}">${GOODS[g].icon}</button>`).join('')}<button class="mini" data-action="panel" data-arg="transport">🚚 Transport</button></div>`;
    }
    if (shown === 'land') html += `${this.depositButtons()}<div class="find-row"><button class="mini" data-action="panel" data-arg="expand">🔭 Where to expand</button></div>`;
    if (html === this.lastOverlayBar) return;
    this.lastOverlayBar = html;
    this.overlayBar.innerHTML = html;
  }

  /**
   * Show the chosen overlay, or the one that fits what is being placed (refreshed once a
   * second), and over it what the building would reach from where it is held.
   */
  private updateOverlay(now: number): void {
    this.updateFlow(now);
    const pl = this.input.placing;
    const placing = pl?.type;
    const auto = placing ? overlayFor(placing) : null;
    // The land overlay gives way to the more useful "where can this go".
    const want = this.overlay && !(this.overlay === 'land' && auto === 'site') ? this.overlay : auto;
    const siteType = want === 'site' ? placing! : '';
    const me = this.game.humanPlayer;
    let redraw = false;
    this.updatePins(placing ?? '');
    if (want !== this.shownOverlay || siteType !== this.siteType) {
      this.shownOverlay = want;
      this.showPins();
      this.siteType = siteType;
      this.overlayAt = 0;
      this.overlayEvery = 0;
      this.siteState = '';
      this.ground = null;
      redraw = true;
      this.renderOverlayBar();
    }
    if (want && now - this.overlayAt > this.overlayEvery) {
      this.overlayAt = now;
      const state = want === 'site' ? siteKey(this.world) : '';
      if (!state || state !== this.siteState) {
        this.siteState = state;
        const site = want === 'site' ? siteOverlay(this.world, siteType as BuildingTypeId, me) : null;
        if (site) this.siteSpots = site.spots;
        this.ground = site ?? (want === 'flow' ? flowGround(this.world) : want === 'chain' ? chainGround(this.world, this.chain) : computeOverlay(this.world, want, me, this.good));
        this.overlayEvery = Math.max(1000, (performance.now() - now) * 25);
        redraw = true;
      }
    }
    const key = pl && reachOf(this.world, pl.type, me) ? `${pl.type}|${pl.tx}|${pl.ty}` : '';
    if (key !== this.reachKey || (key && now - this.reachAt > 1000)) redraw = true;
    if (!redraw) return;
    this.reachKey = key;
    this.reachAt = now;
    this.reach = key ? reachPreview(this.world, pl!.type as BuildingTypeId, me, pl!.tx, pl!.ty, this.ground, want === 'site') : null;
    const shown = this.reach ?? this.ground;
    setOverlay(shown?.tiles ?? null);
    this.onMarks(shown?.marks ?? []);
  }

  /** The charts of the flow map say which buildings are full; pins would hide them. A chain shows its own only. */
  private showPins(): void {
    const chain = this.shownOverlay === 'chain' ? new Set(this.chain.flatMap((n) => n.buildings.map((b) => b.id))) : null;
    this.onProblems(this.shownOverlay === 'flow' ? [] : chain ? this.problems.filter((p) => chain.has(p.building)) : this.problems);
  }

  private flowAt = 0;
  private flowKey = '';

  /** Arrows and charts for the goods maps; with a building selected, only what it sends and gets. */
  private updateFlow(now: number): void {
    const on = this.shownOverlay === 'flow' || this.shownOverlay === 'chain';
    if (!on) {
      if (this.flowShown) this.onFlow([], []);
      this.flowShown = false;
      this.flowKey = '';
      return;
    }
    const me = this.game.humanPlayer;
    const ids = this.selection.ids;
    const one = [...ids][0];
    const b = one !== undefined && [...ids].length === 1 ? this.world.getBuilding(one) : undefined;
    const at = b?.city && b.owner === me ? b.id : 0;
    const key = `${this.shownOverlay} ${this.flowGood} ${this.chainType} ${at}`;
    if (key === this.flowKey && now - this.flowAt < 1000) return;
    this.flowAt = now;
    this.flowKey = key;
    this.flowShown = true;
    const chain = this.shownOverlay === 'chain';
    const of = chain ? chainGoods(this.chain) : this.flowGood ? new Set([this.flowGood]) : undefined;
    this.onFlow(arrows(this.world, me, of, at), piles(this.world, me, of));
  }

  /** Name the deposits on the map: the one being built on, or all of them with the Raw tab or land overlay open. */
  private updatePins(placing: string): void {
    const one = depositFor(placing);
    const all = !placing && (this.overlay === 'land' || CITY_PALETTE[this.tab]?.tab === 'Raw');
    const key = one ? String(one) : all ? 'all' : '';
    if (key === this.pinsKey) return;
    this.pinsKey = key;
    this.onPins(one ? new Set([one]) : all ? new Set([1, 2, 3, 4, 5]) : null);
  }

  /** Colour key while placing something the land decides (or what to do when there is no room for it). */
  private siteKeyHtml(type: string): string {
    if (this.shownOverlay !== 'site' || !needsSite(type)) return '';
    const dot = (c: string, t: string) => `<span class="site-key"><i style="background:${c}"></i>${t}</span>`;
    const away = depositFor(type) ? dot('#468cff', 'deposit outside your land') : '';
    if (!this.siteSpots) return `<div class="info-problem">Nowhere in your territory${depositFor(type) ? `: claim a region with a deposit (Regional Office) <button class="mini wide" data-action="deposit" data-arg="${depositFor(type)}">${DEPOSIT_ICONS[depositFor(type)]} Show the nearest</button>` : ''}</div>${away ? `<div class="site-keys">${away}</div>` : ''}`;
    return `<div class="site-keys">${dot('#1ee650', 'best spots')}${dot('#ffaa1e', 'poor yield')}${away}</div>`;
  }

  /** What the building being placed would reach from here. */
  private reachHtml(): string {
    const r = this.reach;
    if (!r) return '';
    const keys = r.keys.map((k) => `<span class="site-key"><i style="background:${k.color}"></i>${k.text}</span>`).join('');
    return `<div class="info-text">🎯 ${esc(r.note)}</div>${keys ? `<div class="site-keys">${keys}</div>` : ''}`;
  }

  update(): void {
    const now = performance.now();
    this.updateOverlay(now);
    if (now - this.refreshAt < 250) return;
    this.refreshAt = now;
    // Once a second of game time.
    if (Math.abs(this.world.tick - this.problemsAt) >= 15) {
      this.problemsAt = this.world.tick;
      this.problems = this.watch.update(this.world, this.game.humanPlayer);
      if (this.chainType && (this.shownOverlay === 'chain' || this.panelKind === 'chain')) this.chain = chainOf(this.world, this.game.humanPlayer, this.chainType, this.problems);
      this.showPins();
      this.mood = this.moods.update(this.world, this.game.humanPlayer);
      // Said once; the guide card keeps saying it while there is room.
      if (!this.wornTold && this.world.tick % 150 < 15 && !unlockProblem(this.world, this.game.humanPlayer, 'maintenance_depot') && recentRoadWear(this.world, this.game.humanPlayer).lacks === 'depots') {
        this.wornTold = true;
        this.toast('🛣 Your roads are wearing out and slow your trucks: a Maintenance Depot, anywhere on them, helps all of them (see 📊)');
      }
    }
    this.renderTop();
    this.renderGoods();
    this.renderInfo();
    this.renderPanel();
    this.renderPaletteState();
    // The buildings it lists come and go.
    if (!this.overlayBar.classList.contains('hidden')) this.renderOverlayBar();
    this.updateFind();
  }

  private arrow(f: Flow): string {
    // The second one: once what is being built works.
    const soon = f.soon && f.soon.tone !== f.tone ? `<i class="soon ${f.soon.tone}">⇢${TONE_MARK[f.soon.tone]}</i>` : '';
    return `${f.tone === 'idle' ? '' : `<i class="${f.tone}">${TONE_MARK[f.tone]}</i>`}${soon}`;
  }

  private renderGoods(): void {
    const html = flows(this.world, this.game.humanPlayer).map((f) => {
      const g = GOODS[f.good];
      const how = f.trend === 'up' ? 'piling up' : f.lasts !== null ? `lasts ${yearsText(f.lasts)}` : 'steady';
      const low = f.lasts !== null && f.lasts <= RUNNING_OUT;
      return `<span class="gflow ${low ? 'low' : ''}" role="button" tabindex="0" data-panel="good:${f.good}" title="${esc(g.name)}: ${Math.floor(f.stock)} in stock, ${Math.round(f.made)} made and ${Math.round(f.need)} needed a minute: ${how}.${f.soon ? ` Once what is being built works: ${Math.round(f.soon.made)} made, ${Math.round(f.soon.need)} needed.` : ''} Click for the curves and what to do">${g.icon} ${fmt(Math.floor(f.stock))}${this.arrow(f)}</span>`;
    }).join('');
    if (html === this.lastGoods) return;
    this.lastGoods = html;
    this.goodsBar.innerHTML = html;
  }

  private renderTop(): void {
    const pc = this.world.city!.players[this.game.humanPlayer]!;
    const y = pc.lastYear;
    const cur = pc.year;
    const src = y.taxes + y.upkeep > 0 ? y : null;
    const { net } = runningBalance(this.world, this.game.humanPlayer);
    const pop = sumTiers(pc.population);
    const happy = Math.round(this.mood?.happiness ?? pc.happiness * 100);
    const date = `${MONTHS[gameMonth(this.world)]} ${gameYear(this.world)}`;
    // What storage covers is not short; what no plant or storage reaches is.
    const powerShort = (pc.powerDark ?? 0) > 0.5;
    const onStore = !powerShort && pc.powerDemand > pc.powerSupply + 0.5;
    const spent = src ? src.construction : cur.construction;
    const wf = sumTiers(pc.workforce);
    const work = `Workforce ${wf}: ${sumTiers(pc.employed)} employed, ${wf - sumTiers(pc.employed)} looking for work. Jobs open: ${TIERS.map((t) => [t.name, pc.jobs[t.id] - pc.employed[t.id]] as const).filter(([, n]) => n > 0).map(([n, k]) => `${k} for ${n.toLowerCase()}`).join(', ') || 'none'}`;
    const cap = capacity(this.world, this.game.humanPlayer);
    const employed = sumTiers(pc.employed);
    const soon = (n: number, what: string) => (n ? ` (+${n} ${what} being built)` : '');
    const room = `Your houses hold ${cap.places} people as they are now${soon(cap.placesSoon, 'in houses')}; they hold more once they grow. Your jobs attract about ${cap.jobsFor}. ${cap.places + cap.placesSoon > cap.jobsFor ? 'To grow, build workplaces, not houses.' : 'To grow, build houses.'}`;
    const noJobs = !settlersWanted(pc);
    const wars = this.world.players.filter((p) => p.id !== this.game.humanPlayer && atWar(this.world, this.game.humanPlayer, p.id)).map((p) => p.name);
    const next = nextAge(this.world, this.game.humanPlayer);
    const s = [wars.join(','), Math.round(pc.weariness * 100), pc.age, next?.ready, Math.floor(pc.credits), Math.round(net), pop, pc.population.join(','), happy, Math.round(pc.powerSupply), Math.round(pc.powerDemand), powerShort, onStore, work, room, cap.jobs, cap.jobsSoon, Math.round(spent), date, this.game.paused, this.game.timeScale].join('|');
    if (s === this.lastTop) return;
    this.lastTop = s;
    const open = (page: PanelKind) => `role="button" tabindex="0" data-panel="${page}"`;
    this.topRes.innerHTML = `
      <span class="res" ${open('budget')} title="Credits. Running balance: ${sign(net)} a year before construction. Construction ${src ? 'last year' : 'so far this year'}: ₡${fmt(spent)} Click for the curves and the budget"><b class="c-credit">₡</b> ${fmt(pc.credits)} <small class="${net >= 0 ? 'pos' : 'neg'}">${sign(net)}/yr running</small></span>
      <span class="res" ${open('people')} title="Population: ${TIERS.map((t) => `${t.name} ${pc.population[t.id]}`).join(', ')}. ${esc(room)}"><b>👥</b> ${fmt(pop)}/${fmt(cap.places)} <small>${TIERS.filter((t) => t.id <= 1 || pc.population[t.id] > 0 || pc.age >= t.id - 1).map((t) => `${pc.population[t.id]}${t.short}`).join(' · ')}</small></span>
      <span class="res ${noJobs ? 'neg' : ''}" ${open('jobs')} title="Jobs filled / jobs you have${soon(cap.jobsSoon, 'jobs')}. ${esc(work)}"><b>👷</b> ${fmt(employed)}/${fmt(cap.jobs)}<small> jobs</small></span>
      <span class="res ${happy < 40 ? 'neg' : ''}" title="Happiness over the last minute: click to see what weighs on it" ${open('mood')}><b>${happy >= 60 ? '😊' : happy >= 40 ? '😐' : '😟'}</b> ${happy}%</span>
      <span class="res ${powerShort ? 'neg' : ''}" ${open('power')} title="Power made / needed (MW)${powerShort ? `. ${Math.round(pc.powerDark ?? 0)} MW of buildings are without power` : onStore ? '. Storage covers the difference for now' : ''}"><b class="c-energy">${onStore ? '🔋' : '⚡'}</b> ${Math.round(pc.powerSupply)}<small>/${Math.round(pc.powerDemand)} MW</small></span>
      <span class="res res-age ${next?.ready ? 'pos' : ''}" ${open('ages')} title="${esc(AGE_NAMES[pc.age]!)}${next ? `: ${next.ready ? 'the next age is ready (🔬)' : 'see 🔬 for the next age'}` : ''}">🔬 ${esc(AGE_NAMES[pc.age]!.replace(' Age', ''))}${next?.ready ? ' ⬆' : ''}</span>
      <span class="res res-date" ${open('history')} title="Click for your history next to your rivals'">📅 ${date}</span>${wars.length || pc.weariness > 0.01 ? `<span class="res neg" ${open('diplomacy')} title="${wars.length ? `At war with ${esc(wars.join(', '))}. ` : ''}War weariness: people are ${Math.round(pc.weariness * 100)}% less happy (it fades in peace)">⚔ ${wars.length ? 'War' : 'Weary'}${pc.weariness > 0.01 ? ` <small>−${Math.round(pc.weariness * 100)}%</small>` : ''}</span>` : ''}`;
    this.speedBtns.forEach((b, i) => b.classList.toggle('active', i === 0 ? this.game.paused : !this.game.paused && this.game.timeScale === SPEEDS[i - 1]));
  }

  // -------------------------------------------------------------------------
  // Build palette

  /** What is in the search box, if anything. */
  private get query(): string {
    return this.searchBox.value.trim();
  }

  private clearSearch(): void {
    this.searchBox.value = '';
    this.searchBox.blur();
    this.renderPalette();
  }

  private renderPalette(): void {
    const query = this.query;
    const tabs = CITY_PALETTE.map((t, i) => `<button class="pal-tab ${i === this.tab && !query ? 'on' : ''}" data-action="tab" data-arg="${i}" title="${t.tab}">${t.icon}<span>${t.tab}</span></button>`).join('');
    const pc = this.world.city!.players[this.game.humanPlayer]!;
    let items: string;
    if (query) {
      // Search looks through every tab, hidden and locked buildings included.
      items = searchBuildings(query).map(({ type, tab }) => this.paletteItem(type, tab)).join('') || '<div class="muted pal-none">No building matches. Try what it makes, like “steel”, or what it does, like “power”.</div>';
    } else {
      // Gradual unlocks: show what is open plus the next two to come, not the whole catalogue.
      let lockedShown = 0;
      items = CITY_PALETTE[this.tab]!.items.filter((id) => {
        if (!pc.gradual || id === 'road' || id === 'maglev') return true;
        const lock = this.ageLock(id);
        if (!lock) return true;
        if (lock.startsWith('Needs the')) return false;
        return lockedShown++ < 2;
      }).flatMap((id) => (id === 'road' ? ['road', 'bulldoze'] : [id])).map((id) => this.paletteItem(id)).join('');
    }
    const html = `<div class="pal-tabs">${tabs}</div><div class="cmd-grid pal-items ${query ? 'pal-found' : ''}">${items}</div>`;
    this.paletteAge = pc.age;
    this.paletteUnlocks = pc.unlocked?.length ?? 0;
    if (html !== this.lastPalette) {
      this.lastPalette = html;
      this.palBody.innerHTML = html;
    }
    this.renderPaletteState();
  }

  /** One button of the build bar (`tab`: say which tab it lives in, for search results). */
  private paletteItem(id: string, tab?: number): string {
    const where = tab === undefined ? '' : `<span class="pal-where">${CITY_PALETTE[tab]!.icon} ${CITY_PALETTE[tab]!.tab}</span>`;
    const lock = this.ageLock(id);
    const button = (name: string, cost: string, title: string) => `<button class="cmd pal-item ${lock ? 'locked' : ''}" data-action="build" data-arg="${id}" data-id="${id}" title="${esc(title)}"><span class="cmd-name">${name}</span><span class="cmd-cost">${cost}</span>${where}</button>`;
    const locked = lock ? `🔒 ${esc(lock.replace('Unlocks with ', '').replace('Needs the ', ''))}` : '';
    switch (id) {
      case 'road': return button('🛣 Road', `₡${ROAD.cost}/tile · R`, TOOL_INFO.road!.text);
      case 'bulldoze': return button('🚜 Bulldozer', 'B', TOOL_INFO.bulldoze!.text);
      case 'maglev': return button('🚄 Maglev', locked || `₡${RAIL.maglevCost}/tile`, `Nano age: lay over track (or new) for trains ${RAIL.maglevSpeed}× as fast`);
      case 'pipe': return button('🛢 Pipeline', locked || `₡${PIPE.cost}/tile`, lock ?? 'Oil and fuel flow along pipelines from wells and refineries to the buildings that use them, no trucks needed');
      case 'rail': return button('🚆 Railway', locked || `₡${RAIL.cost}/tile`, lock ?? 'Trains carry 60 units fast between Rail Stations (Logistics) on the same line');
    }
    const def = buildingDef(id as BuildingTypeId);
    const mats = materialsText(id as BuildingTypeId);
    return button(esc(def.name), locked || `₡${buildPrice(this.world, this.game.humanPlayer, id as BuildingTypeId)}${mats ? ` ${mats}` : ''}`, lock ? `${lock}. ${def.description}` : def.description);
  }

  /** Why a building is locked for now (a later age), or null. */
  private paletteUnlocks = 0;

  private ageLock(id: string): string | null {
    if (id === 'maglev') return this.world.city!.players[this.game.humanPlayer]!.age < 2 ? 'Needs the Nano Age' : null;
    if (id === 'road' || id === 'bulldoze') return null;
    if (id === 'rail' || id === 'pipe') return unlockProblem(this.world, this.game.humanPlayer, id);
    const def = buildingDef(id as BuildingTypeId);
    if (AGES[def.age].index > this.world.city!.players[this.game.humanPlayer]!.age) return `Needs the ${AGES[def.age].name}`;
    return unlockProblem(this.world, this.game.humanPlayer, id);
  }

  /** Grey out what can't be afforded; highlight the active tool. */
  private renderPaletteState(): void {
    const pcNow = this.world.city!.players[this.game.humanPlayer]!;
    if (pcNow.age !== this.paletteAge || (pcNow.unlocked?.length ?? 0) !== this.paletteUnlocks) this.renderPalette();
    const credits = pcNow.credits;
    const active = this.input.placing?.type;
    for (const b of this.palette.querySelectorAll<HTMLElement>('.pal-item')) {
      const id = b.dataset.id!;
      const price = id === 'road' ? ROAD.cost : id === 'rail' ? RAIL.cost : id === 'maglev' ? RAIL.maglevCost : id === 'pipe' ? PIPE.cost : id === 'bulldoze' ? 0 : buildingDef(id as BuildingTypeId).econ?.credits ?? 0;
      b.classList.toggle('disabled', price > credits);
      // Open, but no use yet: dimmed, with what is missing. It can still be built.
      const lacks = b.classList.contains('locked') ? [] : this.lacks(id);
      const marks = lacks.map((l) => l.icon).join('');
      if ((b.dataset.lacks ?? '') !== marks) {
        b.dataset.lacks = marks;
        b.classList.toggle('lacking', !!marks);
        const tag = b.querySelector('.pal-lack') ?? b.appendChild(Object.assign(document.createElement('span'), { className: 'pal-lack' }));
        tag.textContent = marks ? `needs ${marks}` : '';
        b.title = `${lacks.map((l) => `${l.text}.`).join(' ')} ${buildingDef(id as BuildingTypeId)?.description ?? ''}`.trim();
      }
      b.classList.toggle('on', id === active);
    }
  }

  // -------------------------------------------------------------------------
  // Info panel

  private renderInfo(): void {
    const html = this.infoHtml();
    if (html === this.lastInfo) return;
    this.lastInfo = html;
    this.info.innerHTML = html;
  }

  private infoHtml(): string {
    const pl = this.input.placing;
    if (pl) return this.placingHtml(pl.type, pl.problem, this.input.lineInfo);
    const sel = this.selection.list();
    const unitIds = sel.filter((x) => this.world.getUnit(x));
    if (unitIds.length) return this.unitsHtml(unitIds);
    const id = sel[0] ?? (this.selection.inspect?.kind === 'entity' ? this.selection.inspect.id : 0);
    const b = id ? this.world.getBuilding(id) : undefined;
    if (b?.city) return this.buildingHtml(b);
    const ins = this.selection.inspect;
    if (ins?.kind === 'ground') return this.groundHtml(ins.x, ins.y);
    if (this.wanted) return this.wantedHtml(this.wanted);
    return this.nextStepsHtml();
  }

  /** How a building offered by the land is labelled: its price, or why not yet. */
  private landLabel(type: string): { name: string; note: string; locked: boolean } {
    const lock = this.ageLock(type);
    return { name: buildName(type), note: lock ? `🔒 ${lock}` : `₡${buildPrice(this.world, this.game.humanPlayer, type as BuildingTypeId)}`, locked: !!lock };
  }

  /** Place what the land offered, starting at the spot it was offered for (a locked one: show the way to it). */
  private chooseLand(c: LandChoice): void {
    this.action('build', c.type);
    if (this.input.placing?.type === c.type) this.input.holdPlacement(c.tx, c.ty);
  }

  /** The way to a locked building, with a button for the first step. */
  private wayHtml(type: string): string {
    const step = firstStep(this.world, this.game.humanPlayer, type);
    if (!step) return '';
    return `<div class="way">${esc(step.chain)}</div><div class="muted">${esc(step.note)}</div>`;
  }

  private wantedHtml(type: string): string {
    const step = firstStep(this.world, this.game.humanPlayer, type);
    const name = esc(buildName(type));
    const go = step?.build ?? (step ? null : type);
    return `<div class="card-head"><div class="card-title">${step ? '🔒' : '🔓'} ${name}</div><div class="card-status">${step ? 'locked' : 'ready to build'}</div></div>
      ${this.wayHtml(type)}<div class="info-actions">${go ? `<button class="cmd primary" data-action="build" data-arg="${go}">Build ${esc(buildName(go))}</button>` : ''}<button class="cmd" data-action="forget">✕ Close</button></div>`;
  }

  /** With nothing selected: the one thing to do now, what is on its way, and what else needs attention. */
  private nextStepsHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const second = Math.floor(performance.now() / 1000);
    if (second !== this.advice.second) this.advice = { second, list: this.advisorOn ? advise(w, me, this.mood ?? undefined) : [], guide: guide(w, me, this.skipped) };
    const { list, guide: g } = this.advice;
    if (!g) return '';
    const v = w.city!.victory;
    const sc = scenarioById(v.scenario);
    const goal = sc && !v.scenarioDone ? `<div class="scenario-goal">🎯 <b>${esc(sc.name)}</b>: ${esc(sc.progress(w).text)} · by the end of ${sc.by}</div>` : '';
    const urgent = list.filter((x) => x.severity >= 3).slice(0, 2);
    const other = list.filter((x) => x.severity <= 2).slice(0, 2 - urgent.length);
    const rest = list.length - urgent.length - other.length;
    const slow = !this.game.paused && this.game.timeScale < 4;
    const wait = g.waiting.map((t) => `<div class="guide-wait">⏳ ${esc(t)}</div>`).join('');
    const now = g.now
      ? `<div class="guide-now"><b>${urgent.length ? 'Then' : 'Now'}: ${esc(g.now.title)}</b><div class="muted">${esc(g.now.why)}</div><div class="guide-btns">${this.guideButtons(g.now.act)}${g.now.more ? `<button class="mini" data-action="panel" data-arg="people">👥 How to get ${g.now.more.toLowerCase()}</button>` : ''}${g.now.step ? `<button class="mini" data-action="guide-skip" data-arg="${esc(g.now.step)}" title="Pass over this step">Skip</button>` : ''}</div></div>`
      : `<div class="guide-now"><b>Nothing to order right now</b><div class="muted">${this.game.paused ? 'The game is paused: press Space to carry on.' : `What you started is on its way.${slow ? ' Speed the game up (▶ 4×, top right) while you wait.' : ''}`}</div></div>`;
    return `${goal}<div class="card-head"><div class="card-title">🧭 ${esc(g.chapter)}</div><div class="card-status">step ${Math.min(g.done + 1, g.steps)} of ${g.steps} · chapter ${g.at} of ${g.of}</div></div>
      ${urgent.map((x) => this.adviceHtml(x)).join('')}${now}${this.problemsHtml()}${wait}
      ${g.next.length ? `<div class="muted guide-next">Next: ${g.next.map(esc).join(' · ')}</div>` : ''}${other.map((x) => this.adviceHtml(x)).join('')}${rest > 0 ? `<div class="find-row"><button class="mini" data-action="panel" data-arg="advice">🧭 All advice (${rest} more)</button></div>` : ''}`;
  }

  /** Everything worth doing now: the guide's next step, then all advice, whatever is selected. */
  private adviceListHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const g = guide(w, me, this.skipped);
    const now = g.now ? `<div class="guide-now"><b>${esc(g.now.title)}</b><div class="muted">${esc(g.now.why)}</div><div class="guide-btns">${this.guideButtons(g.now.act)}${g.now.step ? `<button class="mini" data-action="guide-skip" data-arg="${esc(g.now.step)}">Skip</button>` : ''}</div></div>` : '';
    const wait = g.waiting.map((t) => `<div class="guide-wait">⏳ ${esc(t)}</div>`).join('');
    const groups = ([[3, 'Urgent'], [2, 'Important'], [1, 'Good ideas']] as const).map(([sev, title]) => {
      const rows = advise(w, me, this.mood ?? undefined).filter((x) => x.severity === sev);
      return rows.length ? `<h4>${title}</h4>${rows.map((x) => this.adviceHtml(x)).join('')}` : '';
    }).join('');
    return `<h3>🧭 Advice</h3><p class="muted">${esc(g.chapter)}: step ${Math.min(g.done + 1, g.steps)} of ${g.steps}</p>${now}${wait}${groups}${this.problemsHtml(6)}`;
  }

  /** The way to skilled people: the house they live in, and what your houses lack for it. */
  private skillsHtml(): string {
    const p = skillPath(this.world, this.game.humanPlayer, nextTier(this.world, this.game.humanPlayer));
    const low = p.name.toLowerCase();
    const rows = p.rows.map((r) => `<tr class="${r === p.first ? 'skill-first' : ''}"><td>${r.ok ? '<i class="fit">●</i>' : '<i class="down">▼</i>'} ${NEED_LABEL[r.need]}</td><td>${r.have} of ${p.houses}</td><td>${r.ok ? '<span class="muted">enough for now</span>' : `${esc(r.fix)}${r.coming ? ' <span class="pos">🚧 One is being built.</span>' : ` ${this.actButton(r.act, r.act?.kind === 'trade' ? (r.act.import > 0 ? `✨ Import up to ${r.act.import}` : `✨ Sell above ${r.act.export}`) : undefined)}`}`}</td></tr>`).join('');
    const lead = p.age ? `They come with the ${esc(p.age)} (🔬).` : p.first ? `Start with <b>${NEED_LABEL[p.first.need]}</b>. A house grows once it has everything below at the same time, one level after another.` : 'Your houses have what they need: they are growing into it now.';
    return `<h4 id="skills">🎓 How to get ${low}: ${p.people} of ${p.goal}</h4>
      <p>You don't hire ${low}: they live in <b>${esc(p.home)}s</b>, houses that have grown to the top. Each holds ${p.holds}, so ${p.goal} ${low} take about ${p.homes} of them. ${lead}</p>
      <table class="goods skills"><tr><th>A ${esc(p.home)} needs</th><th>Houses with it</th><th>What to do</th></tr>${rows}</table>`;
  }

  /** A workplace whose kind of people you lack: say so, and where they come from. */
  /** What it would stand still without (people are said by staffHtml). */
  private lackHtml(type: string): string {
    return this.lacks(type).filter((l) => l.icon !== '👷').map((l) => `<div class="info-problem">${l.icon} ${esc(l.text)}. ${l.build ? this.buildButton(l.build) : ''}${l.good ? ` <button class="mini inline" data-action="panel" data-arg="trade">🚢 Import</button>` : ''}</div>`).join('');
  }

  private lacksAt = -1;
  private lacksOf: (type: string) => Lack[] = () => [];
  private readonly lacksKnown = new Map<string, Lack[]>();

  /** What a building lacks, looked up once a second of game time. */
  private lacks(type: string): Lack[] {
    const at = Math.floor(this.world.tick / 15);
    if (at !== this.lacksAt) {
      this.lacksAt = at;
      this.lacksKnown.clear();
      this.lacksOf = lackFinder(this.world, this.game.humanPlayer);
    }
    let list = this.lacksKnown.get(type);
    if (!list) this.lacksKnown.set(type, (list = this.lacksOf(type)));
    return list;
  }

  private staffHtml(type: string): string {
    const j = (BUILDINGS as Record<string, BuildingDef | undefined>)[type]?.econ?.jobs;
    const have = j ? Math.floor(this.world.city!.players[this.game.humanPlayer]!.population[j.tier]) : 0;
    if (!j || !j.tier || have >= j.count) return '';
    const name = TIERS[j.tier]!.name.toLowerCase();
    return `<div class="info-problem">Needs ${j.count} ${name}, you have ${have} <button class="mini wide" data-action="panel" data-arg="people">👥 How to get people</button></div>`;
  }

  private chainButton(id: number): string {
    const b = this.world.getBuilding(id);
    return b && hasChain(b.def) ? `<button class="mini" data-action="chain" data-arg="${b.type}" title="Everything behind it, on the map">🔗 Chain</button>` : '';
  }

  /** The worst bottlenecks, one line for each kind of trouble. */
  private problemsHtml(most = 3): string {
    if (!this.problems.some((p) => !p.easing)) return '';
    const kinds = new Map<string, Bottleneck[]>();
    for (const p of this.problems) if (!p.easing) kinds.set(p.text, [...(kinds.get(p.text) ?? []), p]);
    const rows = [...kinds.values()].slice(0, most).map((l) => {
      const p = l[0]!;
      return `<div class="advice sev${p.stopped ? 3 : 2}"><div class="advice-head"><span>${p.icon}</span><b>${esc(p.text)}${l.length > 1 ? ` (${l.length})` : ''}</b><button class="mini" data-action="goto" data-arg="${p.x},${p.y}">Show</button>${this.chainButton(p.building)}</div><div class="muted">${esc(p.fix)}</div></div>`;
    });
    const more = kinds.size - rows.length;
    return `<div class="muted">❗ Bottlenecks</div>${rows.join('')}${more > 0 ? `<div class="muted">and ${more} more, marked on the map</div>` : ''}`;
  }

  /** Raw materials, industry, services and people, with what flows between them. */
  private economyHtml(): string {
    const g = economyGraph(this.world, this.game.humanPlayer, this.problems);
    const heads = g.sectors.map((s) => {
      const trouble = [s.stopped ? `<span class="neg">${s.stopped} stopped</span>` : '', s.slow ? `<span class="warn">${s.slow} slowed</span>` : ''].filter(Boolean).join(', ');
      return `<div class="eco-sector" style="left:${s.x}px;width:${s.width}px"><b>${s.name}</b>${s.about ? ` <span class="muted">${s.about}</span>` : ''}<div class="muted">${s.sector === 'people' ? '' : `👷 ${s.workers}/${s.jobs}${trouble ? ` · ${trouble}` : ''}`}</div></div>`;
    }).join('');
    // Links in trouble on top.
    const order = { idle: 0, fit: 1, up: 2, down: 3 };
    const lines = [...g.links].sort((a, b) => order[a.state] - order[b.state]).map((l) => {
      const [first, ...rest] = l.path;
      let d = `M${first![0]} ${first![1].toFixed(1)}`;
      let [px, py] = first!;
      for (const [x, y] of rest) {
        const m = (px + x) / 2;
        d += `C${m} ${py.toFixed(1)} ${m} ${y.toFixed(1)} ${x} ${y.toFixed(1)}`;
        [px, py] = [x, y];
      }
      const w = l.rate > 0 ? Math.min(10, 1.5 + l.rate / 6) : 1.5;
      return `<g class="eco-link ${l.state} ${l.rate > 0 ? '' : 'thin'}"${l.good ? ` data-action="panel" data-arg="good:${l.good}"` : ''}><title>${esc(l.text)}</title><path d="${d}" stroke-width="${w.toFixed(1)}"/>${l.soon && l.soon !== l.state ? `<path class="soon ${l.soon}" d="${d}" stroke-width="${Math.max(3, w * 0.6).toFixed(1)}"/>` : ''}<path class="hit" d="${d}"/></g>`;
    }).join('');
    const cards = g.nodes.map((n) => {
      const act = n.build ? `data-action="build" data-arg="${n.build}"` : n.at ? `data-action="${n.types ? 'find' : 'goto'}" data-arg="${n.types ? `${n.types.join('+')}@` : ''}${n.at.x},${n.at.y}"` : '';
      const mark = n.health === 'stopped' ? '⛔ ' : n.health === 'slow' ? '⚠ ' : '';
      return `<${act ? 'button' : 'div'} class="eco-card ${n.health}" ${act} title="${esc([n.title, n.note, n.fix].filter(Boolean).join('. '))}" style="left:${n.x}px;top:${n.y.toFixed(0)}px;width:${CARD}px;height:${n.h}px"><b>${n.icon} ${esc(n.title)}</b>${n.lines.map((t) => `<span>${esc(t).replace(/▲/g, '<i class="up">▲</i>').replace(/▼/g, '<i class="down">▼</i>').replace(/●/g, '<i class="fit">●</i>')}</span>`).join('')}${n.note ? `<em>${mark}${esc(n.note)}</em>` : ''}</${act ? 'button' : 'div'}>`;
    }).join('');
    return `<h3>Economy</h3>
      <div class="find-row"><button class="mini" data-action="panel" data-arg="ratios">⚖ How many of what</button></div>
      <div class="eco-legend muted"><span><i class="down"></i>▼ too little: add what makes it</span><span><i class="fit"></i>● in balance</span><span><i class="up"></i>▲ too much: add what uses it, or sell it</span><span><i></i>not moving yet</span><span>Thicker: more a minute. Thin dashes: not measured. Dashes in a second colour, and ⇢: how it will stand once what is being built works. Click a line for the page about that good, a card to see it on the map.</span> <button class="mini" data-action="panel" data-arg="goods">📦 As a table</button></div>
      <div class="eco" style="width:${g.width}px;height:${g.height}px">${heads}<svg width="${g.width}" height="${g.height}">${lines}</svg>${cards}</div>
      <div class="eco-problems">${this.roadsHtml()}${this.problemsHtml(6) || '<p class="muted">✓ No bottlenecks right now.</p>'}</div>`;
  }

  /** Trucks, stations and docks: who is busy, who stands idle and why, and where goods wait. */
  private transportHtml(): string {
    const f = fleet(this.world, this.game.humanPlayer);
    const hubs = hubReports(this.world, this.game.humanPlayer);
    const share = f.trucks ? f.out / f.trucks : 0;
    const show = (b: { x: number; y: number }) => `<button class="mini" data-action="goto" data-arg="${b.x},${b.y}">Show</button>`;
    const waiting = f.waiting.slice(0, 8).map((w) => `<div class="use-row"><b>${GOODS[w.good].icon} ${esc(w.name)}</b><span class="${w.helps ? 'warn' : 'muted'}">${Math.floor(w.amount)} waiting: ${esc(w.why)}</span>${w.helps && w.trucks ? `<button class="mini" data-action="truck" data-arg="${w.building}" title="₡${TRUCKS.price}, then ₡${TRUCKS.upkeep} a year">+ Truck ₡${TRUCKS.price}</button>` : ''}${show(w)}</div>`).join('');
    const rows = hubs.map((r) => {
      const b = this.world.getBuilding(r.building)!;
      return `<div class="advice sev${r.ok ? 1 : 2}"><div class="advice-head"><span>${b.type === 'river_dock' ? '⛴' : b.type === 'airport' ? '✈' : '🚆'}</span><b>${esc(b.def.name)}: ${esc(r.text)}</b>${show(b)}</div><div class="muted">${r.fix ? `${esc(r.fix)} ` : ''}Holds ${r.held} of ${r.room}.</div></div>`;
    }).join('');
    return `<h3>🚚 Transport</h3>
      <div class="answer is-${share > 0.85 ? 'down' : 'fit'}"><b>${f.out} of ${f.trucks} trucks on the road${share > 0.85 ? ': hardly any left to send' : ''}</b><p>Trucks belong to buildings: most makers have 1, the Town Hall 2, a Warehouse 3. For more, click a building and press + Truck (up to ${TRUCKS.most} extra), or build a Warehouse close to where goods wait, so each trip is short.</p></div>
      <div class="answer-maps"><button class="mini ${this.overlay === 'flow' ? 'on' : ''}" data-action="heat" data-arg="flow">🗺 Show flows and piles</button>${this.mapButton('roads', 'Road wear')}</div>
      <h4>Roads</h4><p class="${f.crowded ? 'warn' : 'muted'}">${f.crowded && f.worst ? `${f.crowded} road tiles carry more than ${CAPACITY.road} vehicles a minute, so everyone on them slows down. ${show(f.worst)} Move some of it by rail or water, or make things closer to where they are used.` : `No road is too crowded (each carries ${CAPACITY.road} vehicles a minute at full speed).`}</p><p class="muted">At most, in goods a minute: road ${CAPACITY.road * 10}, water ${CAPACITY.water * 40}, track ${CAPACITY.rail * 60}, maglev ${CAPACITY.maglev * 60}. What a line really carries is up to its trains and barges: one comes with each station or dock, and its card sells more.</p>${this.roadsHtml()}
      <h4>Where goods wait</h4>${waiting || '<p class="muted">✓ Nothing is piling up where it is made.</p>'}
      <h4>Stations, docks and airports</h4>${rows || '<p class="muted">None yet. A pair of them, on the same track or water, moves big loads without using the roads, and links towns as a road does.</p>'}`;
  }

  private expandAt = -1;
  private expandList: ReturnType<typeof expansion> | null = null;

  /** Regions to go for: what lies there, what you lack, and the next step for each. */
  private expandHtml(): string {
    const me = this.game.humanPlayer;
    const at = Math.floor(this.world.tick / 45);
    if (at !== this.expandAt || !this.expandList) {
      this.expandAt = at;
      this.expandList = expansion(this.world, me);
    }
    const { lacking, options } = this.expandList;
    const row = (o: ExpandOption) => {
      const has = [...o.minerals.map((m) => `<span class="${m.lacking ? 'pos' : ''}" title="${m.tiles} free tiles${m.lacking ? ': you have none on your land' : ''}">${m.icon} ${m.name}${m.tiles >= 40 ? ' (plenty)' : m.tiles < 12 ? ' (little)' : ''}</span>`), o.fertile >= 40 ? '🌾 farmland' : '', o.river ? '〰 river' : '', o.coast ? '🌊 coast' : ''].filter(Boolean).join(' · ');
      const who = o.owner >= 0 ? `belongs to ${esc(this.world.players[o.owner]!.name)}` : o.next ? 'free, next to you' : 'free';
      const acts = [`<button class="mini" data-action="look" data-arg="${o.x},${o.y}">Show</button>`];
      if (o.survey !== undefined) acts.push(`<button class="mini ${o.survey ? 'disabled' : ''}" data-action="survey" data-arg="${o.region}" title="${esc(o.survey ?? 'Surveyors map the whole region')}">🔭 Survey ₡${SURVEY.price}</button>`);
      if (o.spot) acts.push(this.ageLock('regional_office') ? this.buildButton('regional_office') : `<button class="mini primary" data-action="office" data-arg="${o.spot[0]},${o.spot[1]}">Claim it</button>`);
      else if (o.owner >= 0 && o.minerals.length && !o.rights) acts.push(this.treatyButton(o.owner, 'mining', '⛏ Ask for mining rights'));
      return `<div class="advice sev${o.minerals.some((m) => m.lacking) ? 2 : 1}"><div class="advice-head"><b>${esc(o.name)}</b><span class="muted">${who}${o.seen < 0.97 ? ` · ${Math.round(o.seen * 100)}% explored` : ''}${o.rights ? ' · ⛏ you may dig here' : ''}</span></div>
        <div>${has || `<span class="muted">${o.seen < 0.5 ? 'Not explored enough to tell' : 'No free minerals'}</span>`}</div>${o.link ? `<div class="muted">${esc(o.link)}</div>` : ''}<div class="find-row">${acts.join('')}</div></div>`;
    };
    return `<h3>🔭 Explore and expand</h3>
      <div class="answer is-${lacking.length ? 'down' : 'fit'}"><b>${lacking.length ? `No free ${esc(lacking.join(', '))} on your land` : 'Your land has every mineral'}</b><p>Best regions first; what you lack is in green. To uncover more: <b>survey</b> a region next to what you know, or train a unit (⚔ Military, Barracks) and press <b>🧭 Explore</b> on its card: it scouts by itself for free.</p></div>
      <div class="answer-maps">${this.mapButton('land', 'Deposits on the map')}</div>
      ${options.slice(0, 14).map(row).join('') || '<p class="muted">No other regions known.</p>'}`;
  }

  /** What goes with what, in whole buildings, and whether yours add up. */
  private ratiosHtml(): string {
    const me = this.game.humanPlayer;
    const pc = this.world.city!.players[me]!;
    const mine = balances(this.world, me).map((b) => `<tr><td><button class="mini inline" data-action="panel" data-arg="good:${b.good}">${GOODS[b.good].icon} ${esc(GOODS[b.good].name)}</button></td><td>${Math.round(b.could)}</td><td>${Math.round(b.wants)}</td><td>${b.more && b.maker ? `<span class="warn">${esc(countOf(b.more, b.maker.name).replace(' ', b.makers ? ' more ' : ' '))}</span>` : b.wants < 0.5 ? `<span class="muted">${b.good === 'lumber' || b.good === 'concrete' || b.good === 'steel' ? 'only building sites' : 'nobody uses it'}</span>` : '✓'}</td></tr>`).join('');
    const rows = CITY_PALETTE.flatMap((t) => t.items).filter((id) => {
      const d = (BUILDINGS as Record<string, BuildingDef | undefined>)[id];
      return d?.econ?.recipe && Object.keys(d.econ.recipe.in).length && AGES[d.age].index <= pc.age;
    }).map((id) => `<div class="advice sev1"><div class="advice-head"><b>${esc(buildName(id))}</b></div><div>${pairings(this.world, me, id).map(esc).join('<br>')}</div><div class="muted">All that stands behind one: ${wholeChain(this.world, me, id).map(([d, n]) => `${n < 0.95 ? n.toFixed(1) : Math.round(n * 10) / 10} ${esc(d.name)}`).join(', ')}</div></div>`).join('');
    return `<h3>⚖ How many of what</h3><p class="muted">At full staff, with power and trucks to match, and mines and farms as good as the ones you have (on good land where you have none yet).</p>
      <h4>Yours, sites included</h4><table class="goods"><tr><th></th><th>Could make</th><th>Could use</th><th>Build</th></tr>${mine}</table>
      <h4>What goes with what</h4>${rows}`;
  }

  /** The chain behind a building, as an indented list: where the trouble starts comes first. */
  private chainHtml(): string {
    if (!this.chain.length) return '<p class="muted">Pick a building and press 🔗 Whole chain.</p>';
    const top = this.chain[0]!;
    const mark = { ok: '✓', slow: '⚠', stopped: '⛔', missing: '➕', imported: '🚢' } as const;
    const acts = (n: ChainNode) => `${n.buildings[0] ? `<button class="mini" data-action="find" data-arg="${n.def.id}">Show</button>` : ''}${n.culprit && n.build ? this.buildButton(n.build) : ''}${n.culprit && n.truckFor ? `<button class="mini" data-action="truck" data-arg="${n.truckFor}">+ Truck ₡${TRUCKS.price}</button>` : ''}`;
    const faults = this.chain.filter((n) => n.culprit);
    const head = faults.length
      ? `<div class="answer is-down"><b>The trouble starts here</b><ol>${faults.slice(0, 4).map((n) => `<li><span><b>${esc(n.def.name)}</b>: ${esc(n.text)}. ${esc(n.fix)}</span>${acts(n)}</li>`).join('')}</ol></div>`
      : '<div class="answer is-fit"><b>✓ The whole chain works</b></div>';
    const rows = this.chain.map((n) => `<div class="chain-row ${n.state} ${n.culprit ? 'culprit' : ''}" style="margin-left:${n.depth * 18}px"><span>${mark[n.state]}</span><div><b>${n.good ? `${GOODS[n.good].icon} ` : ''}${esc(n.def.name)}${n.buildings.length > 1 ? ` ×${n.buildings.length}` : ''}</b><div class="muted">${esc(n.text)}</div></div>${acts(n)}</div>`).join('');
    const others = [...new Set(this.world.buildings.filter((b) => b.owner === this.game.humanPlayer && b.complete && b.city && hasChain(b.def)).map((b) => b.type))].filter((t) => t !== top.def.id);
    return `<h3>🔗 ${esc(top.def.name)}: the whole chain</h3>${head}${rows}<h4>Other chains</h4><div class="find-row">${others.map((t) => `<button class="mini" data-action="chain" data-arg="${t}">${esc(buildName(t))}</button>`).join('')}</div>`;
  }

  /** How well your roads are kept up, and what it takes. */
  private roadsHtml(): string {
    const r = recentRoadWear(this.world, this.game.humanPlayer);
    if (!r.tiles) return '';
    const map = '<button class="mini" data-action="heat" data-arg="roads">🗺 Map</button>';
    const depot = r.lacks === 'depots' ? '<button class="mini" data-action="build" data-arg="maintenance_depot">Build a depot</button>' : '';
    return `<div class="advice sev${r.lacks ? 2 : 1}"><div class="advice-head"><span>🛣</span><b>${upkeepText(r)}</b>${map}${depot}</div><div class="muted">Roads at ${Math.round(r.condition * 100)}% condition: trucks run at ${Math.round(r.speed * 100)}% speed.</div></div>`;
  }

  /** What takes happiness away, worst first, with the map that shows it and what helps. */
  private moodHtml(): string {
    const { happiness, best, causes } = this.mood ?? moodCauses(this.world, this.game.humanPlayer);
    const pts = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(n) < 1 ? '<1' : Math.round(Math.abs(n))}%`;
    const top = Math.max(10, ...causes.map((c) => Math.abs(c.points)));
    const heat = (kind: OverlayKind, label: string, at?: { x: number; y: number }) => `<button class="mini ${this.overlay === kind ? 'on' : ''}" data-action="heat" data-arg="${kind}${at ? `,${at.x},${at.y}` : ''}">🗺 ${label}</button>`;
    const rows = causes.map((c) => {
      const btns = [
        c.overlay ? heat(c.overlay, 'Map', c.at) : '',
        c.build ? this.buildButton(c.build) : '',
        c.panel ? `<button class="mini" data-action="panel" data-arg="${c.panel}">${pageName(c.panel)}</button>` : '',
      ].join('');
      return `<div class="mood-row"><div class="mood-head"><b>${c.icon} ${esc(c.text)}</b><span class="mood-bar"><i class="${c.points < 0 ? 'neg' : 'pos'}" style="width:${Math.max(3, (Math.abs(c.points) / top) * 100).toFixed(0)}%"></i></span><b class="${c.points < 0 ? 'neg' : 'pos'}">${pts(c.points)}</b></div>
        <div class="mood-sub"><span class="muted">${c.houses ? `${c.houses} house${c.houses > 1 ? 's' : ''}${(c.share ?? 1) < 0.9 ? `, on and off (${Math.round((c.share ?? 1) * 100)}% of the time)` : ''}. ` : 'Everyone. '}${esc(c.fix)}</span>${btns}</div></div>`;
    }).join('');
    return `<h3>${happiness >= 60 ? '😊' : happiness >= 40 ? '😐' : '😟'} Happiness ${Math.round(happiness)}%</h3>
      <p class="muted">People are ${best}% happy when nothing is wrong. This is what changed that over the last game minute:</p>
      ${this.curves('mood', [{ curves: [['Happiness', LINE.have, (p) => p.happy * 100, true]], max: 100, unit: '%' }])}
      ${rows || '<p>👍 Nothing weighs on them.</p>'}
      <div class="mood-maps">${heat('happiness', 'Which houses are unhappy')}${heat('pollution', 'Smoke')}</div>
      <p class="muted">Below 45% strikes are likely in a town of more than 100; below 35% nobody moves in. Houses want what the next level needs, so growing raises the bar.</p>`;
  }

  private guideButtons(act: GuideAct): string {
    const b = (action: string, arg: string, label: string, main = false) => `<button class="mini ${main ? 'primary' : ''}" data-action="${action}" data-arg="${arg}">${label}</button>`;
    switch (act.kind) {
      case 'street': return b('guide-do', 'street', '✨ Lay it for me', true) + b('build', 'road', 'Draw it myself');
      case 'houses': return b('guide-do', 'houses', '✨ Build 4 for me', true) + b('build', 'house', 'Place them myself');
      case 'streets': return b('guide-do', 'streets', '✨ Lay them for me', true) + b('build', 'road', 'Draw them myself');
      case 'connect': return b('guide-do', `connect:${act.building}`, '✨ Lay the road', true) + b('build', 'road', 'Draw it myself');
      case 'trade': return b('guide-do', `trade:${act.good}:${act.import}:${act.export}`, act.import > 0 ? `✨ Import up to ${act.import}` : `✨ Sell above ${act.export}`, true) + b('panel', 'trade', 'Open trade');
      case 'panel': return b('panel', act.panel, 'Open', true);
      case 'build': return act.type === 'road' ? b('build', 'road', 'Draw a road', true) : b('guide-show', act.type, '✨ Show me where', true) + b('build', act.type, 'Choose a spot myself');
    }
  }

  /** Carry out the guide's suggestion: a street, some houses, or a road to a building. */
  private guideDo(arg: string): void {
    const w = this.world;
    const player = this.game.humanPlayer;
    const [what, id, imp, exp] = arg.split(':');
    if (what === 'trade') {
      this.game.issue({ kind: 'tradeRule', player, good: id as GoodId, import: Number(imp), export: Number(exp) });
    } else if (what === 'houses') {
      const spots = suggestSites(w, player, 'house', 4);
      if (!spots.length) this.toast('No room along your streets: draw another one (R)');
      else {
        this.game.issue({ kind: 'placeMany', player, building: 'house', spots });
        this.input.lookAt(spots[0]![0], spots[0]![1]);
      }
    } else {
      const b = id ? w.getBuilding(Number(id)) : undefined;
      const tiles = what === 'street' ? firstStreet(w, player) : what === 'streets' ? suggestStreets(w, player) : b ? suggestRoad(w, player, b) : null;
      if (!tiles?.length) this.toast('No way found: draw the road yourself (R)');
      else this.game.issue({ kind: 'road', player, tiles });
      const at = b ?? w.buildings.find((x) => x.owner === player && x.type === 'town_hall');
      if (at) this.input.lookAt(at.x, at.y);
    }
    this.advice.second = -1;
  }

  /** Build `type`, or if it is locked the first step towards it. */
  private buildButton(type: string, label = `Build ${buildName(type)}`): string {
    const step = firstStep(this.world, this.game.humanPlayer, type);
    if (step && !step.build) return `<button class="mini disabled" data-action="build" data-arg="${type}" title="${esc(`${step.chain}. ${step.note}`)}">🔒 ${esc(label)}</button>`;
    return `<button class="mini" data-action="build" data-arg="${step?.build ?? type}" title="${esc(step?.chain ?? '')}">${esc(step ? `Build ${buildName(step.build!)}` : label)}</button>`;
  }

  private adviceHtml(a: Advice): string {
    // Locked: the way there says more than the general advice.
    const why = (a.action?.kind === 'build' && this.wayHtml(a.action.type)) || `<div class="muted">${esc(a.why)}</div>`;
    return `<div class="advice sev${a.severity}"><div class="advice-head"><span>${a.icon}</span><b>${esc(a.text)}</b>${this.actButton(a.action, a.label)}</div>${why}</div>`;
  }

  /** The one button that carries out a piece of advice. */
  private actButton(act: AdviceAction | undefined, label?: string): string {
    const b = (action: string, arg: string, text: string) => `<button class="mini" data-action="${action}" data-arg="${arg}">${esc(label ?? text)}</button>`;
    switch (act?.kind) {
      case undefined: return '';
      case 'build': return this.buildButton(act.type, label);
      case 'buildAt': return b('build-at', `${act.type},${act.tx},${act.ty}`, 'Build');
      case 'trade': return b('rule', `${act.good}:${act.import}:${act.export}`, 'Trade');
      case 'heat': return b('heat', act.overlay, '🗺 Map');
      case 'panel': return b('panel', act.panel, 'Open');
      case 'goto': return b('goto', `${act.x},${act.y}`, 'Show');
      case 'connect': return b('guide-do', `connect:${act.building}`, '✨ Lay the road');
    }
  }

  // -------------------------------------------------------------------------
  // The pages behind the top bar: the answer, the curves, then the details

  private answerHtml(a: Answer, map = ''): string {
    const hints = a.hints.map((h) => `<li><span>${esc(h.text)}</span>${this.actButton(h.act, h.label)}</li>`).join('');
    return `<div class="answer is-${a.tone}"><b>${a.tone === 'idle' ? '' : `<i class="${a.tone}">${TONE_MARK[a.tone]}</i> `}${esc(a.title)}</b>${a.text ? `<p>${esc(a.text)}</p>` : ''}${hints ? `<ol>${hints}</ol>` : ''}</div>${map ? `<div class="answer-maps">${map}</div>` : ''}`;
  }

  private mapButton(kind: OverlayKind, label: string): string {
    return `<button class="mini ${this.overlay === kind ? 'on' : ''}" data-action="heat" data-arg="${kind}">🗺 ${label}</button>`;
  }

  /** Curves of the last years. Each line: its name, colour, value at a point, and whether to even it out over a minute. */
  private curves(id: string, list: Array<Pick<CurveChart, 'unit' | 'gap' | 'max' | 'atLeast'> & { title?: string; curves: Array<[string, string, (p: TrendPoint) => number, boolean?, number?]> }>): string {
    const points = this.world.city!.players[this.game.humanPlayer]!.trends?.points ?? [];
    const shown = recent(points, this.span);
    const years = yearsOf(shown);
    const html = list.map(({ title, curves, ...rest }, k) => {
      const chart: CurveChart = {
        ...rest, id: `${id}-${k}`, years,
        // Evened out first, so that a longer or shorter span does not change the line.
        curves: curves.map(([name, color, value, even, hope]) => ({ name, color, hope, values: (even ? smooth(points.map(value)) : points.map(value)).slice(points.length - shown.length) })),
      };
      this.charts.set(chart.id, chart);
      return `${title ? `<h4>${title}</h4>` : ''}${curveSvg(chart)}`;
    }).join('');
    const spans = [2, 10].map((n) => `<button class="mini ${this.span === n ? 'on' : ''}" data-action="span" data-arg="${n}">${n} years</button>`).join('');
    return `<div class="curves"><div class="curve-span">${spans}</div>${html}</div>`;
  }

  private readCurveAt(e: PointerEvent): void {
    const svg = (e.target as Element).closest<SVGSVGElement>('svg.curve');
    const chart = svg && this.charts.get(svg.dataset.curve ?? '');
    const box = svg?.getBoundingClientRect();
    const at = chart && box ? readCurve(chart, (e.clientX - box.left) / box.width) : null;
    this.readout.classList.toggle('hidden', !at);
    if (!at || !box) return;
    const x = box.left + at.x * box.width;
    Object.assign(this.readout.style, { left: `${x}px`, top: `${box.top}px`, height: `${(box.height * (CHART.H - CHART.B)) / CHART.H}px` });
    // The text stays on the screen near its edges.
    this.readout.classList.toggle('left', x > window.innerWidth - 230);
    this.readout.innerHTML = `<span>${esc(at.text)}</span>`;
  }

  private goodHtml(): string {
    const g = this.good;
    const p = goodPage(this.world, this.game.humanPlayer, g);
    const list = (title: string, rows: GoodUse[], none: string) => `<h4>${title}</h4>${rows.map((r) => `<div class="use-row"><b>${esc(countOf(r.count, r.name))}</b><span class="${r.trouble ? 'warn' : 'muted'}">${esc(r.trouble || 'working')}</span>${r.at ? `<button class="mini" data-action="goto" data-arg="${r.at.x},${r.at.y}">Show</button>` : ''}</div>`).join('') || `<p class="muted">${none}</p>`}`;
    const val = (k: 0 | 1 | 2 | 3) => (t: TrendPoint) => t.goods[g]?.[k] ?? 0;
    return `<h3>${GOODS[g].icon} ${esc(GOODS[g].name)}</h3>
      ${this.answerHtml(p, `${this.mapButton('goods', 'Who makes and uses it')}<button class="mini" data-action="flow-good" data-arg="${g}">🚚 Where it goes</button><button class="mini" data-action="panel" data-arg="goods">📦 All goods</button><button class="mini" data-action="panel" data-arg="economy">📊 Economy</button>`)}
      ${this.curves('good', [
        { title: 'Made and needed, a minute', gap: true, atLeast: 10, curves: [['Made', LINE.have, val(0), false, p.flow.soon?.made], ['Needed', LINE.want, val(1), false, p.flow.soon?.need]] },
        { title: 'Stock', atLeast: 20, curves: [['In store', LINE.have, val(2)], ['With makers, users and markets', LINE.want, val(3)]] },
      ])}
      <p class="muted">Now: ${Math.round(p.store)} in store, ${Math.round(p.atMakers)} waiting where it is made, ${Math.round(p.atUsers)} where it is used or sold. Your stores hold ${Math.round(p.stores.held)} of ${p.stores.cap} in all, shared by every good. Sales, purchases and building sites move the stock too, but do not count as made or needed.</p>
      ${list('Who makes it', p.makers, 'Nobody.')}${list('Who uses or sells it', p.users, 'Nobody but building sites and trade.')}`;
  }

  private peopleHtml(): string {
    const cap = capacity(this.world, this.game.humanPlayer);
    const pc = this.world.city!.players[this.game.humanPlayer]!;
    return `<h3>👥 People</h3>${this.answerHtml(peopleAnswer(this.world, this.game.humanPlayer), this.mapButton('happiness', 'Happy and unhappy houses'))}
      ${this.skillsHtml()}
      ${this.curves('people', [{ atLeast: 20, curves: [['People', LINE.have, (p) => p.people], ['Places in houses', LINE.want, (p) => p.places, false, cap.placesSoon ? cap.places + cap.placesSoon : undefined]] }])}
      <table class="goods"><tr><th></th><th>People</th></tr>${TIERS.filter((t) => t.id <= 1 || pc.population[t.id] > 0).map((t) => `<tr><td>${t.name}</td><td>${fmt(pc.population[t.id])}</td></tr>`).join('')}</table>`;
  }

  private jobsHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const pc = w.city!.players[me]!;
    const soon = capacity(w, me);
    const rows = understaffed(w, me).slice(0, 6).map((r) => `<div class="use-row"><b>${esc(countOf(r.count, r.name))}</b><span class="warn">${r.workers} of ${r.jobs} workers</span><button class="mini" data-action="goto" data-arg="${r.at.x},${r.at.y}">Show</button></div>`).join('');
    return `<h3>👷 Jobs</h3>${this.answerHtml(jobsAnswer(w, me), this.mapButton('work', 'Where workers are missing'))}
      ${this.curves('jobs', [{ gap: true, atLeast: 10, curves: [['Workers', LINE.have, (p) => p.workforce], ['Jobs', LINE.want, (p) => p.jobs, false, soon.jobsSoon ? soon.jobs + soon.jobsSoon : undefined]] }])}
      <p class="muted">Blue: more workers than jobs. Red: more jobs than workers.</p>
      <table class="goods"><tr><th></th><th>Workers</th><th>Employed</th><th>Jobs</th></tr>${TIERS.filter((t) => t.id <= 1 || pc.workforce[t.id] > 0 || pc.jobs[t.id] > 0).map((t) => `<tr><td>${t.name}</td><td>${pc.workforce[t.id]}</td><td>${pc.employed[t.id]}</td><td>${pc.jobs[t.id]}</td></tr>`).join('')}</table>
      <h4>Town by town</h4><p class="muted">A town is everything on roads that join up, or that stations or docks link. People work anywhere in theirs, however far, and nowhere else.</p>${towns(w, me).slice(0, 8).map((t) => `<div class="use-row"><b>${esc(t.name)}</b><span class="${t.cause.some((k) => k === 'roads') ? 'neg' : t.text ? 'warn' : 'muted'}">${esc(t.text || 'People and jobs match')}</span><button class="mini" data-action="look" data-arg="${t.at.x},${t.at.y}">Show</button>${t.join ? `<button class="mini" data-action="look" data-arg="${t.join.x},${t.join.y}">Gap</button>` : ''}</div>`).join('')}
      ${rows ? `<h4>Short of workers</h4>${rows}` : ''}`;
  }

  private powerHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const pc = w.city!.players[me]!;
    const cap = pc.storeCapacity ?? 0;
    // At their best: wind and sun give less much of the time.
    const more = { made: 0, need: 0 };
    for (const b of w.buildings) {
      const mw = b.owner === me && b.city && !b.complete ? b.def.econ?.power ?? 0 : 0;
      if (mw < 0) more.made -= mw;
      else more.need += mw;
    }
    return `<h3>⚡ Power</h3>${this.answerHtml(powerAnswer(w, me), `${this.mapButton('power', 'Who has power')}<button class="mini" data-action="panel" data-arg="policy">📜 Energy policy</button>`)}
      ${this.curves('power', [
        { title: 'Made and needed, MW', gap: true, atLeast: 10, curves: [['Made', LINE.have, (p) => p.power, false, more.made || more.need ? pc.powerSupply + more.made : undefined], ['Needed', LINE.want, (p) => p.demand, false, more.made || more.need ? pc.powerDemand + more.need : undefined]] },
        ...(cap ? [{ title: `Stored, of ${fmt(cap)}`, max: cap, curves: [['Stored', LINE.have, (p: TrendPoint) => p.stored]] as Array<[string, string, (p: TrendPoint) => number]> }] : []),
      ])}
      ${cap ? '' : '<p class="muted">You have no power storage. Dams and grid batteries keep what is left over for nights and calm spells.</p>'}
      <table class="goods"><tr><th></th><th>Now</th><th>At best</th></tr>${powerSources(w, me).map((r) => `<tr><td>${r.count} ${esc(r.name)}</td><td>${Math.round(r.now)} MW</td><td>${r.best} MW</td></tr>`).join('')}</table>`;
  }

  /** Policies by area, and the energy mix that the energy policy shapes. */
  private policyHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const pc = w.city!.players[me]!;
    const cost = policyCost(w, me);
    const areas = (Object.keys(POLICIES) as PolicyArea[]).map((area) => {
      const def = POLICIES[area];
      const cur = policyOf(w, me, area);
      const opts = def.options.map((o) => {
        const why = o.id === cur ? null : policyProblem(w, me, area, o.id);
        return `<div class="advice ${o.id === cur ? 'sev1 policy-on' : ''}"><div class="advice-head"><b>${esc(o.name)}</b>${o.id === cur ? '<span class="pos">in force</span>' : `<button class="mini ${why ? 'disabled' : ''}" data-action="policy" data-arg="${area}:${o.id}" title="${esc(why ?? `Costs ₡${fmt(cost)}`)}">Adopt</button>`}</div><div class="muted">${esc(o.text)}</div></div>`;
      }).join('');
      return `<h3>${def.icon} ${esc(def.name)}</h3>${opts}`;
    }).join('');
    // Energy mix.
    const kinds: Record<string, number> = {};
    for (const b of w.buildings) {
      const k = b.def.econ?.powerKind;
      if (b.owner !== me || !k || !b.complete || !b.city || k === 'battery') continue;
      kinds[k] = (kinds[k] ?? 0) + b.city.powerOut;
    }
    const names: Record<string, string> = { fossil: '🛢 Oil', hydro: '💧 Hydro', nuclear: '☢ Nuclear', wind: '🌬 Wind', solar: '☀ Solar', clean: '✨ Fusion/orbital' };
    const mix = Object.entries(kinds).map(([k, mw]) => `${names[k] ?? k} ${Math.round(mw)} MW`).join(' · ') || 'No power plants yet';
    const wx = weather(w);
    const lull = w.time < wx.lullUntil;
    const smog = smogIndex(w, me);
    const crises = [w.time < (w.city!.oilShockUntil ?? 0) ? '🛢 Oil shock: oil, fuel and plastics prices more than doubled' : '', w.time < (w.city!.recessionUntil ?? 0) ? '📉 Recession: taxes −20%, exports −15%' : '', drought(w) ? '☀ Drought: hydro and pumps weaker' : ''].filter(Boolean);
    return `<h3>📜 Policies</h3><p class="muted">One choice per area. A change costs ₡${fmt(cost)} and can't be repeated in the same area for a year.</p>${areas}
      <h3>⚡ Energy</h3>
      <div class="state-row">${mix}</div>
      <div class="state-row">Demand ${Math.round(pc.powerDemand)} MW of ${Math.round(pc.powerSupply)} MW made${(pc.powerDark ?? 0) > 0.5 ? ` <span class="neg">— ${Math.round(pc.powerDark!)} MW without power</span>` : pc.powerDemand > pc.powerSupply + 0.5 ? ' — 🔋 storage covers the rest' : ''}</div>
      <div class="state-row">Storage ${pc.storeCapacity ? `${Math.round(((pc.storeLevel ?? 0) / pc.storeCapacity) * 100)}% of ${fmt(pc.storeCapacity)} MW·s` : '<span class="muted">none (dams and grid batteries store surplus)</span>'} · wind and sun ${Math.round((pc.variableShare ?? 0) * 100)}% of capacity</div>
      <div class="state-row">Weather: wind ${Math.round(wx.wind * 100)}% · sun ${Math.round(sunlight(w) * 100)}%${lull ? ' · <span class="neg">calm, overcast spell</span>' : ''}</div>
      <div class="state-row ${smog > 0.6 ? 'neg' : ''}">Air: smog ${smog < 0.2 ? 'low' : smog < 0.6 ? 'moderate' : 'bad'}${pc.smogDeaths ? ` · ${pc.smogDeaths} deaths last year` : ''}</div>
      ${crises.map((c) => `<div class="state-row neg">${c}</div>`).join('')}
      <p class="muted">Oil plants run whenever needed but their smoke kills; wind and sun are free and clean but come and go (none at night, little in calm, cloudy spells), so they need storage (dams, batteries) or firm power (nuclear) behind them; nuclear is firm and clean but needs uranium and engineers, and an understaffed plant risks an accident.</p>`;
  }

  /** Intelligence: buy reports, read them, act on them. */
  private intelHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const nations = w.players.filter((p) => p.id !== me && !p.defeated && (p.role === 'nation' || p.role === 'human'));
    const block = (target: number, label: string) => {
      const r = latestReport(w, me, target);
      const why = reportProblem(w, me, target);
      const price = reportPrice(w, me, target);
      const buy = `<button class="mini wide ${why ? 'disabled' : 'primary'}" data-action="spy" data-arg="${target}" title="${esc(why ?? '')}">${r ? 'New report' : 'Buy report'} ₡${fmt(price)}</button>`;
      return `<div class="state"><div class="state-head"><b>${esc(label)}</b>${buy}</div>${r ? this.intelReportHtml(r) : `<p class="muted">No report yet.</p>`}</div>`;
    };
    return `<h3>🕵 Intelligence</h3><p class="muted">Spies find a nation's weak points: the plant that makes most of its power, its only steel mill, undefended seats. With a recent report you can sabotage a building (₡${fmt(INTEL.sabotageCost)}): it stops for half a year, but agents are caught ${Math.round(INTEL.caughtChance * 100)}% of the time, and the victim won't forget.</p>
      ${block(me, 'Your own weak points (half price)')}
      ${nations.map((n) => block(n.id, n.name)).join('') || '<p class="muted">No rival nations to spy on.</p>'}`;
  }

  private intelReportHtml(r: IntelReport): string {
    const w = this.world;
    const age = (w.time - r.time) / 120;
    const s = r.summary;
    const rows = r.items.map((i) => {
      const b = i.building ? w.getBuilding(i.building) : undefined;
      const show = i.x !== undefined ? `<button class="mini" data-action="goto" data-arg="${i.x},${i.y}">Show</button>` : '';
      const sab = !r.self && b ? (() => {
        const why = sabotageProblem(w, this.game.humanPlayer, b);
        return `<button class="mini ${why ? 'disabled' : 'danger'}" data-action="sabotage" data-arg="${b.id}" title="${esc(why ?? `Knock it out for half a year (₡${INTEL.sabotageCost})`)}">Sabotage</button>`;
      })() : '';
      return `<div class="advice sev${i.severity}"><div class="advice-head"><b>${esc(i.text)}</b>${show}${sab}</div><div class="muted">${r.self ? 'Fix' : 'Plan'}: ${esc(i.plan)}</div></div>`;
    }).join('');
    return `<div class="muted">${age < 0.1 ? 'Just now' : `${age.toFixed(1)} years ago`} · 👥 ${fmt(s.population)} · GDP ₡${fmt(s.gdp)} · ₡${fmt(s.credits)} (${s.net >= 0 ? '+' : ''}${fmt(s.net)}/yr) · ⚔ ${s.army} · ${Math.round(s.happiness * 100)}% happy</div>${rows || '<p class="muted">No weak points found.</p>'}`;
  }

  private placingHtml(type: PlaceType, problem: string | null, info: string): string {
    const tool = TOOL_INFO[type];
    const def = tool ? null : buildingDef(type as BuildingTypeId);
    const name = tool?.name ?? def!.name;
    const text = tool?.text ?? def!.description;
    const touch = this.input.touchDevice;
    const extra = def?.econ ? econSummary(type as BuildingTypeId) : '';
    const hint = touch
      ? type === 'road' || type === 'rail' || type === 'maglev' || type === 'pipe' || type === 'bulldoze' || type === 'house' ? 'Tap the start, then the end, then ✓.' : 'Tap the map to position it, then ✓.'
      : type === 'road' || type === 'rail' || type === 'maglev' || type === 'pipe' || type === 'bulldoze' || type === 'house' ? 'Drag to draw. Right click or Esc to stop.' : 'Click to place (Shift: keep placing). Right click or Esc to cancel.';
    const btns = `${touch ? `<button class="cmd primary ${problem ? 'disabled' : ''}" data-action="confirm">✓ Build</button>` : ''}<button class="cmd" data-action="cancel">✕ ${touch ? 'Cancel' : 'Stop'}</button>`;
    return `<div class="card-head"><div class="card-title">${esc(name)}</div><div class="card-status">${esc(info)}</div></div>
      <div class="info-text">${esc(text)}</div>${extra}${def ? this.staffHtml(type) + this.lackHtml(type) + this.pairHtml(type) + this.relatedHtml(type) : ''}${this.siteKeyHtml(type)}${this.reachHtml()}${this.linkHtml(type)}
      ${problem ? `<div class="info-problem">${esc(problem)}</div>` : ''}
      <div class="card-hint">${hint}</div><div class="info-actions">${btns}</div>`;
  }

  /** Placing something that opens up new land: how your builders would get there. */
  private linkHtml(type: PlaceType): string {
    const pl = this.input.placing;
    const l = pl && !TOOL_INFO[type] ? linkNote(this.world, this.game.humanPlayer, type, pl.tx, pl.ty) : null;
    if (!l) return '';
    return l.ok ? `<div class="info-text">✓ ${esc(l.text)}</div>` : `<div class="info-problem">${esc(l.text)}${l.build ? ` ${this.buildButton(l.build)}` : ''}</div>`;
  }

  /** What goes in and out of a building, its trucks, and for stations and docks whether they work. */
  private movesHtml(b: Building): string {
    const c = b.city!;
    const rows: string[] = [];
    if (isHub(b)) {
      const r = hubReport(this.world, b);
      rows.push(`<div class="${r.ok ? '' : 'info-problem'}">${r.ok ? '✓' : '❗'} ${esc(r.text)}</div>${r.fix ? `<div class="muted">${esc(r.fix)}</div>` : ''}`);
    }
    const { in: got, out: sent } = inAndOut(this.world, b.id);
    const list = (s: Partial<Record<GoodId, number>>) => (Object.entries(s) as Array<[GoodId, number]>).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([g, n]) => `${GOODS[g].icon}${Math.max(1, Math.round(n))}`).join(' ');
    if (Object.keys(got).length || Object.keys(sent).length) rows.push(`<div class="muted">A minute: ${[list(got) && `in ${list(got)}`, list(sent) && `out ${list(sent)}`].filter(Boolean).join(' · ')}</div>`);
    const n = trucksOf(b);
    if (n) {
      const why = truckProblem(this.world, b.owner, b);
      rows.push(`<div class="find-row">🚚 ${c.trucksOut}/${n} out <button class="mini ${why ? 'disabled' : ''}" data-action="truck" data-arg="${b.id}" title="${esc(why ?? `Another truck for this building: ₡${TRUCKS.price}, then ₡${TRUCKS.upkeep} a year`)}">+ Truck ₡${TRUCKS.price}</button>${c.moreTrucks ? `<button class="mini" data-action="untruck" data-arg="${b.id}" title="Let one of the ${c.moreTrucks} extra go: saves ₡${TRUCKS.upkeep} a year">−</button>` : ''}</div>`);
    }
    const maps = [`<button class="mini ${this.overlay === 'flow' ? 'on' : ''}" data-action="heat" data-arg="flow">🚚 Where it goes</button>`];
    if (hasChain(b.def)) maps.push(`<button class="mini ${this.overlay === 'chain' && this.chainType === b.type ? 'on' : ''}" data-action="chain" data-arg="${b.type}">🔗 Whole chain</button>`);
    if (n || hasChain(b.def)) rows.push(`<div class="find-row">${maps.join('')}</div>`);
    return rows.join('');
  }

  private haulerHtml(b: Building): string {
    const t = TRAINS[b.type];
    if (!t) return '';
    const why = trainProblem(this.world, b.owner, b);
    const name = b.type === 'river_dock' ? 'Barge' : b.type === 'airport' ? 'Plane' : 'Train';
    const more = b.city!.moreTrains;
    return ` <button class="mini inline ${why ? 'disabled' : ''}" data-action="hauler" data-arg="${b.id}" title="${esc(why ?? `One more for ₡${t.price}, then ₡${t.upkeep} a year (up to ${t.most})`)}">+ ${name} ₡${t.price}</button>${more ? `<button class="mini inline" data-action="unhauler" data-arg="${b.id}" title="Let one go: saves ₡${t.upkeep} a year">−</button>` : ''}`;
  }

  /** How many of what goes with it. */
  private pairHtml(type: string): string {
    const list = pairings(this.world, this.game.humanPlayer, type);
    return list.length ? `<div class="muted" title="At full staff; mines and farms as good as the ones you have">⚖ ${list.slice(0, 4).map(esc).join(' · ')} <button class="mini inline" data-action="panel" data-arg="ratios">All</button></div>` : '';
  }

  private buildingHtml(b: Building): string {
    const c = b.city!;
    const e = b.def.econ!;
    const own = b.owner === this.game.humanPlayer;
    const rows: string[] = [];
    let title = b.def.name;
    if (b.type === 'house') {
      const lvl = HOUSE_LEVELS[c.level]!;
      title = `${lvl.name}`;
      if (b.complete) {
        rows.push(`<div>👥 ${Math.floor(c.residents)}/${houseCapacity(b)} ${TIERS[lvl.tier]!.name.toLowerCase()} · ${Math.round(c.happiness * 100)}% happy${c.pollution > 0.15 ? ` · 🏭 pollution ${Math.round(c.pollution * 100)}%` : ''}</div>`);
        const why = own ? moodCauses(this.world, b.owner, [b]).causes.filter((x) => x.points <= -1).slice(0, 4) : [];
        if (why.length) rows.push(`<div class="muted">${why.map((x) => `${x.icon} ${esc(x.text.toLowerCase())} −${Math.round(-x.points)}%`).join(' · ')}</div>`);
        const later = HOUSE_LEVELS[c.level + 1];
        const age = this.world.city!.players[b.owner]!.age;
        const next = later && houseLevelAge(c.level + 1) <= age ? later : undefined;
        const needs = (next ?? lvl).needs as readonly string[];
        if (later && !next) rows.push(`<div class="muted">${esc(later.name)}s come with the ${esc(AGE_NAMES[houseLevelAge(c.level + 1)]!)}</div>`);
        if (needs.length) {
          rows.push(`<div class="needs">${next ? `To become ${next.name.toLowerCase()}: ` : 'Keeps: '}${needs.map((n) => `<span class="need ${c.needs[n as keyof typeof c.needs] ? 'ok' : 'no'}">${NEED_LABEL[n]}</span>`).join('')}</div>`);
        }
        if (c.downFor > 5) rows.push(`<div class="info-problem">Missing what a ${lvl.name.toLowerCase()} needs: it will shrink</div>`);
      }
    }
    if (b.type === 'maintenance_depot' && b.complete) {
      const r = recentRoadWear(this.world, this.game.humanPlayer);
      if (own) rows.push(`<div>🛣 ${upkeepText(r)}. All your roads: ${Math.round(r.condition * 100)}% condition <button class="mini wide" data-action="heat" data-arg="roads">🗺 Map</button></div>`);
    }
    const stuck = own ? this.problems.find((p) => p.building === b.id) : undefined;
    if (stuck) rows.push(`<div class="info-problem">❗ ${esc(stuck.text)}</div><div class="muted">${esc(stuck.fix)}</div>`);
    const status = c.status;
    if (!b.complete) {
      rows.push(`<div class="progress"><div style="width:${Math.round(b.progress * 100)}%"></div></div>`);
      const mats = Object.entries(e.materials) as Array<[GoodId, number]>;
      if (mats.length) rows.push(`<div class="stock">${mats.map(([g, n]) => chip(g, `${Math.floor(get(c.delivered, g))}/${n}`)).join('')}</div>`);
    } else {
      if (e.jobs) rows.push(`<div>👷 ${c.workers}/${jobsOf(b)} ${TIERS[e.jobs.tier]!.name.toLowerCase()}${automated(b) ? ' · 🤖 automated' : ''}${e.recipe ? ` · ${Math.round(c.efficiency * 100)}% output` : ''}${e.extract ? ` · land ${Math.round(c.yield * 100)}%` : ''}</div>`);
      const short = own && e.jobs && c.workers < jobsOf(b) ? shortOf(towns(this.world, b.owner), b) : null;
      if (short) rows.push(`<div class="info-problem">${{ roads: 'Those who could work here live on other roads', skill: 'The people out of work here lack the skill', people: 'Nobody free to work here' }[short.cause]} <button class="mini inline" data-action="heat" data-arg="work">🗺 Jobs map</button><button class="mini inline" data-action="panel" data-arg="jobs">👷 Why</button></div>`);
      if (e.recipe) rows.push(`<div class="recipe">${recipeText(b.type)}</div>`);
      if ((e.power ?? 0) < 0) rows.push(`<div>⚡ ${Math.round(c.powerOut)} of ${-e.power!} MW</div>`);
      else if ((e.power ?? 0) > 0) rows.push(`<div>⚡ needs ${e.power} MW: ${c.powered ? 'powered' : '<span class="neg">no power</span>'}</div>`);
      if (e.research) rows.push(`<div>🔬 ${(e.research * c.efficiency).toFixed(1)} research a second (${Math.floor(this.world.city!.players[b.owner]!.research)} so far)</div>`);
      if (e.service) rows.push(`<div>Serves ${Math.floor(c.served)}/${e.service.capacity} residents within ${e.service.radius} road tiles</div>`);
      if (e.waterSupply) rows.push(`<div>💧 water for ${e.waterSupply} residents</div>`);
      if (e.storage) rows.push(`<div>Stored ${Math.floor(stockTotal(c.stock))}/${e.storage}</div>`);
      const held = GOOD_IDS.filter((g) => get(c.stock, g) >= 0.5);
      if (held.length) rows.push(`<div class="stock">${held.map((g) => chip(g, `${Math.floor(get(c.stock, g))}`)).join('')}</div>`);
      if (c.pipe) rows.push(`<div class="muted">🛢 On a pipeline: oil and fuel flow without trucks</div>`);
      if (e.trains) {
        const wanted = GOOD_IDS.filter((g) => get(c.wants ?? {}, g) >= 1).map((g) => GOODS[g].icon).join(' ');
        const van = b.type === 'river_dock' ? '⛴ barge' : b.type === 'airport' ? '✈ plane' : '🚆 train';
        rows.push(`<div>${van} ${c.trainsOut ?? 0}/${trainsOf(b)} out${own ? this.haulerHtml(b) : ''}${wanted ? ` · needed around here: ${wanted}` : ''}</div>`);
      }
      if (e.crews) rows.push(`<div class="muted">👷 ${c.crewsOut}/${e.crews} crews out</div>`);
      if (own) rows.push(this.movesHtml(b) + this.pairHtml(b.type));
      if (b.garrison.length) rows.push(`<div>🛡 ${b.garrison.length} garrisoned</div>`);
      if (c.capture > 0) rows.push(`<div class="info-problem">Being taken by ${esc(this.world.players[c.captureBy]?.name ?? 'the enemy')}: ${Math.round(c.capture * 100)}%</div>`);
      if (own && Object.keys(UNIT_ECON).some((u) => econTrainedAt(u as UnitTypeId) === b.type)) rows.push(this.recruitHtml(b));
    }
    if (!own) title = `${this.world.players[b.owner]?.name ?? 'Foreign'} · ${title}`;
    const head = `<div class="card-head"><div class="card-title">${esc(title)}</div><div class="card-status ${status && status !== '' ? 'warn' : ''}">${esc(status || (b.complete ? 'Working' : ''))}</div></div>`;
    const actions = own && b.type !== 'town_hall' ? `<div class="info-actions"><button class="cmd danger" data-action="demolish" data-arg="${b.id}">🗑 Demolish</button></div>` : '';
    return head + rows.join('') + (own ? this.staffHtml(b.type) + this.relatedHtml(b.type) : '') + actions;
  }

  private recruitHtml(b: Building): string {
    const me = this.game.humanPlayer;
    const units = (Object.keys(UNIT_ECON) as UnitTypeId[]).filter((u) => econTrainedAt(u) === b.type);
    const army = this.world.units.filter((u) => u.owner === me).reduce((s, u) => s + u.def.pop, 0);
    const btns = units.map((u) => {
      const cost = UNIT_ECON[u]!;
      const why = recruitProblem(this.world, me, b, u);
      const good = goodAgainst(u);
      const goods = Object.entries(cost.goods).map(([g, n]) => `${GOODS[g as GoodId].icon}${n}`).join(' ');
      return `<button class="cmd ${why ? 'disabled' : ''}" data-action="recruit" data-arg="${b.id}:${u}" title="${esc(UNITS[u].description)}${why ? `
${esc(why)}` : ''}"><span class="cmd-name">${esc(UNITS[u].name)}</span><span class="cmd-cost">₡${recruitPrice(this.world, me, u)} ${goods}</span><span class="cmd-sub">₡${cost.upkeep}/yr${good ? ` · beats ${good}` : ''}</span>${why ? `<span class="cmd-lock">${esc(why)}</span>` : ''}</button>`;
    }).join('');
    const queue = b.queue.map((q) => (q.kind === 'unit' ? `${UNITS[q.unit].name} ${Math.floor((q.progress / q.total) * 100)}%` : '')).join(', ');
    return `<div class="muted">Army ${army}/${armyCap(this.world, me)} · upkeep ₡${fmt(this.world.units.reduce((s, u) => s + (u.owner === me ? UNIT_ECON[u.type]?.upkeep ?? 0 : 0), 0))} a year${queue ? ` · training: ${esc(queue)}` : ''}</div><div class="cmd-grid recruit">${btns}</div>`;
  }

  private unitsHtml(ids: number[]): string {
    const counts = new Map<string, number>();
    for (const id of ids) {
      const u = this.world.getUnit(id);
      if (u) counts.set(u.def.name, (counts.get(u.def.name) ?? 0) + 1);
    }
    const units = ids.map((id) => this.world.getUnit(id)).filter((u) => u !== undefined);
    const cut = new Set(unsupplied(this.world, this.game.humanPlayer).map((u) => u.id));
    const health = units.reduce((s, u) => s + u.hp, 0) / Math.max(1, units.reduce((s, u) => s + u.maxHp, 0));
    const doing = units.every((u) => u.scouting) ? (units.every((u) => u.parked) ? 'refuelling, then exploring' : units.every((u) => u.task?.kind === 'explore' && u.task.home) ? 'going home to mend, then exploring' : 'exploring') : '';
    const state = `<div class="muted">❤ ${Math.round(health * 100)}% health${doing ? ` · 🧭 ${doing}` : ''}</div>${units.some((u) => cut.has(u.id)) ? `<div class="info-problem">Out of supply and losing health${units.every((u) => u.scouting) ? ': it turns back in time' : ': bring them within 30 tiles of a Town Hall, Regional Office or Supply Depot'}</div>` : ''}`;
    const list = [...counts].map(([n, k]) => `${esc(n)} ×${k}`).join(', ');
    const hint = this.input.touchDevice ? 'Tap the map to move, an enemy to attack, a tower or seat to garrison.' : 'Right click: move, attack an enemy, garrison a tower or seat. F: attack-move.';
    return `<div class="card-head"><div class="card-title">${ids.length} unit${ids.length > 1 ? 's' : ''}</div></div><div>${list}</div>${state}<div class="card-hint">${hint}</div>
      <div class="info-actions"><button class="cmd" data-action="explore" title="Uncovers the map by itself, and comes home to mend or refuel in time">🧭 Explore</button><button class="cmd" data-action="stop">■ Stop</button><button class="cmd" data-action="cancel">✕ Deselect</button></div>`;
  }

  private groundHtml(x: number, y: number): string {
    const map = this.world.map;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return '';
    const i = ty * map.width + tx;
    const reg = map.region[i]!;
    const r = reg ? map.regions[reg - 1] : undefined;
    const owner = reg ? this.world.city!.regionOwner[reg]! : -1;
    const dep = map.deposit[i]!;
    const ownerName = owner >= 0 ? this.world.players[owner]?.name ?? 'Claimed' : '';
    const lines = [`<div class="card-head"><div class="card-title">${esc(r?.name ?? TERRAIN_NAMES[map.terrain[i] as TerrainId])}</div><div class="card-status">${r ? (owner === this.game.humanPlayer ? 'Your region' : owner >= 0 ? `${this.world.players[owner]?.role === 'cityState' ? 'City-state of' : 'Territory of'} ${esc(ownerName)}` : 'Unclaimed') : ''}</div></div>`];
    lines.push(`<div>${TERRAIN_NAMES[map.terrain[i] as TerrainId]}${dep ? ` · ${DEPOSIT_NAMES[dep as 1]} deposit` : ''}${map.fresh[i] ? ' · fresh water' : ''}</div>`);
    if (r) {
      const offers = [r.fertile ? `🌾 ${r.fertile} fertile` : '', r.forest ? `🌲 ${r.forest} forest` : '', r.ore ? `⛏ ore` : '', r.stone ? `🪨 stone` : '', r.oil ? `🛢 oil` : '', r.rare ? `🧲 rare earths` : '', r.uranium ? `☢ uranium` : '', r.coast ? '🌊 coast' : '', r.river ? '〰 river' : ''].filter(Boolean);
      lines.push(`<div class="muted">${offers.join(' · ')}</div>`);
      if (owner === -1) lines.push(`<div class="muted">Build a Regional Office here to claim it. Link it by road, by track from a Rail Station of yours, or by water from a River Dock of yours. <button class="mini inline" data-action="panel" data-arg="expand">🔭 Compare regions</button></div>`);
      else if (owner !== this.game.humanPlayer) lines.push(mayMine(this.world, this.game.humanPlayer, owner)
        ? `<div class="pos">⛏ You have mining rights here: mines, wells and quarries, with roads, track and stops to them.</div>`
        : `<div class="find-row"><span class="muted">To dig here, no war needed:</span>${this.treatyButton(owner, 'mining', '⛏ Ask for mining rights')}<button class="mini" data-action="panel" data-arg="diplomacy">🤝 Diplomacy</button></div>`);
    }
    const users = this.findButtons(landTypes(this.world, i));
    if (users) lines.push(`<div class="find-row"><span class="muted">Yours that live off this</span>${users}</div>`);
    if (this.input.touchDevice) {
      // No right click on a touch screen: the same choices as buttons.
      const choices = landChoices(this.world, this.game.humanPlayer, x, y);
      if (choices.length) lines.push(`<div class="info-actions">${choices.map((c) => `<button class="mini ${this.ageLock(c.type) ? 'disabled' : ''}" data-action="land" data-arg="${c.type},${c.tx},${c.ty}">${esc(buildName(c.type))}</button>`).join('')}</div>`);
    }
    return lines.join('');
  }

  // -------------------------------------------------------------------------
  // Panels

  private signedWith(id: number) {
    const me = this.game.humanPlayer;
    return this.world.city!.treaties.filter((t) => (t.a === me && t.b === id) || (t.b === me && t.a === id));
  }

  /** Treaties in force with someone. */
  private signedHtml(id: number): string {
    return this.signedWith(id).map((t) => `<div class="state-row">📜 ${esc(TREATIES[t.kind].name)} · ${Math.max(0, (t.until - this.world.time) / 120).toFixed(1)} years left <button class="mini" data-action="untreaty" data-arg="${id}:${t.kind}" title="End it early${binding(t.kind) ? ': everyone will trust you less' : t.kind === 'mining' ? ': your mines there stop' : ''}">End</button></div>`).join('');
  }

  private treatyButton(id: number, kind: TreatyKind, label = 'Propose'): string {
    const why = treatyProblem(this.world, this.game.humanPlayer, id, kind);
    return `<button class="mini ${why ? 'disabled' : 'primary'}" data-action="treaty" data-arg="${id}:${kind}" title="${esc(why ?? 'They will sign')}">${esc(label)}</button>`;
  }

  /** Treaties you could sign with someone: what each does, and what stands in the way. */
  private offersHtml(id: number, kinds: readonly TreatyKind[]): string {
    const has = new Set(this.signedWith(id).map((t) => t.kind));
    return kinds.filter((k) => !has.has(k)).map((k) => {
      const why = treatyProblem(this.world, this.game.humanPlayer, id, k);
      return `<div class="treaty-row"><div><b>${esc(TREATIES[k].name)}</b> <span class="muted">${esc(TREATIES[k].text)}</span>${why ? `<div class="warn">${esc(why)}</div>` : ''}</div>${this.treatyButton(id, k)}</div>`;
    }).join('');
  }

  private nationsHtml(): string {
    const me = this.game.humanPlayer;
    const w = this.world;
    const nations = w.players.filter((p) => p.role === 'nation' && !p.defeated);
    if (!nations.length) return '';
    return `<h3>Rival nations</h3>${nations.map((p) => {
      const pc = w.city!.players[p.id]!;
      const war = atWar(w, me, p.id);
      const color = '#' + p.color.toString(16).padStart(6, '0');
      const army = w.units.filter((u) => u.owner === p.id).length;
      const regions = Array.from(w.city!.regionOwner).filter((o) => o === p.id).length;
      const hall = w.buildings.find((b) => b.owner === p.id && b.type === 'town_hall');
      const op = Math.round(opinionOf(w, p.id, me));
      const treaties = this.signedHtml(p.id);
      const offers = war ? '' : this.offersHtml(p.id, Object.keys(TREATIES) as TreatyKind[]);
      const offered = war && w.city!.peaceOffers.some((o) => o.from === p.id && o.to === me);
      const peaceWhy = war && !offered ? peaceProblem(w, me, p.id) : null;
      const trade = canTrade(w, me, p.id);
      const mine = hasEmbargo(w, me, p.id);
      const theirs = hasEmbargo(w, p.id, me);
      const embargo = mine || theirs ? `<div class="state-row neg">⛔ ${mine && theirs ? 'Embargoes both ways' : mine ? 'Under your embargo' : 'Their embargo on you'}: no trade; city-states that like ${mine && !theirs ? 'you' : 'them'} (${EMBARGO.honourOpinion}+) follow it</div>` : '';
      const persona = w.city!.bots.find((b) => b.player === p.id)?.personality;
      const trait = persona ? PERSONALITIES[persona] : null;
      return `<div class="state"><div class="state-head"><span class="dot" style="background:${color}"></span><b>${esc(p.name)}</b>${trait ? ` <span class="persona" title="${esc(trait.blurb)}">${esc(trait.name)}</span>` : ''}
        <span class="muted">👥 ${sumTiers(pc.population)} · ⚔ ${army} · ${regions} region${regions === 1 ? '' : 's'} · ${esc(AGE_NAMES[pc.age]!.replace(' Age', ''))}</span></div>
        <div class="state-row">Opinion of you ${bar(op, -100, 100, op >= 20 ? 'good' : op < 0 ? 'bad' : '')} ${op}</div>
        <div class="state-row ${war ? 'neg' : 'pos'}">${war ? '⚔ At war with you' : 'At peace'}</div>${embargo}${treaties}
        ${offers}
        <div class="state-actions">${hall ? `<button class="mini wide" data-action="goto" data-arg="${hall.x},${hall.y}">Show</button>` : ''}
        ${trade ? `<button class="mini wide ${this.dealsWith === p.id ? 'on' : ''}" data-action="deals" data-arg="${p.id}">Deals</button>` : ''}
        <button class="mini wide" data-action="${mine ? 'unembargo' : 'embargo'}" data-arg="${p.id}" title="${esc(mine ? 'Trade again (they will like you a little more)' : 'Stop all trade with them; city-states that like you more than them stop too. They will like you less.')}">${mine ? 'Lift embargo' : 'Embargo'}</button>
        ${war ? `<button class="mini wide ${offered ? 'primary' : peaceWhy ? 'disabled' : ''}" data-action="peace" data-arg="${p.id}" title="${esc(offered ? 'They asked for peace' : peaceWhy ?? 'They will accept')}">${offered ? 'Accept their peace offer' : 'Offer peace'}</button>` : `${this.warButton(p.id, 'It ends every treaty with them, and they will like you much less')}`}</div>
        ${this.dealsWith === p.id && trade ? this.dealsHtml(p.id) : ''}</div>`;
    }).join('')}<p class="muted">Nations sign treaties when they like you enough: trade with them, sign pacts, and don't break your word.</p>`;
  }

  /** Per-good deals with a trading partner (city-state, or a nation with a trade agreement). */
  private dealsHtml(state: number): string {
    const w = this.world;
    const pc = w.city!.players[this.game.humanPlayer]!;
    const wants = (g: GoodId) => Math.floor(stateWants(w, state, g));
    const rows = GOOD_IDS.map((g) => {
      const r = pc.deals[state]?.[g] ?? { import: 0, export: -1 };
      const step = (field: string, d: number, label: string) => `<button class="mini" data-action="deal" data-arg="${state}:${g}:${field}:${d}">${label}</button>`;
      return `<tr><td>${GOODS[g].icon} ${GOODS[g].name}</td><td class="${wants(g) ? 'pos' : 'muted'}">₡${theyPay(w, state, g).toFixed(1)}</td><td class="neg">₡${theyCharge(w, state, g).toFixed(1)}</td><td>${wants(g) || '<span class="muted">–</span>'}</td><td>${Math.floor(stateOffers(w, state, g))}</td>
        <td class="rule">${step('import', -1, '−')}<span>${r.import > 0 ? `up to ${r.import}` : '—'}</span>${step('import', 1, '+')}</td><td class="rule">${step('export', -1, '−')}<span>${r.export >= 0 ? `above ${r.export}` : '—'}</span>${step('export', 1, '+')}</td></tr>`;
    }).join('');
    return `<table class="goods trade"><tr><th></th><th>They pay</th><th>They charge</th><th title="How much more they will buy now">Will buy</th><th title="How much they can sell now">Can sell</th><th>Import</th><th>Export</th></tr>${rows}</table>
      <p class="muted">Your trucks carry the goods from your Town Hall, warehouses and ports along the roads to their town hall.</p>`;
  }

  private diplomacyHtml(): string {
    const me = this.game.humanPlayer;
    const w = this.world;
    const states = w.players.filter((p) => p.role === 'cityState' && !p.defeated);
    if (!states.length) return `<p class="muted">No city-states left: every one has joined a nation.</p>${this.nationsHtml()}`;
    const pc = w.city!.players[me]!;
    const mine = w.buildings.filter((b) => b.owner === me && b.complete && b.def.econ?.storage && b.city!.access >= 0);
    return states.map((p) => {
      const rel = w.city!.players[p.id]!.relations!;
      const hall = marketOf(w, p.id);
      const v = stateValue(w, p.id);
      const op = Math.round(rel.opinion[me] ?? 0);
      const dep = dependence(w, p.id, me);
      // Connected if one of our storage buildings shares a road network with their town hall.
      const connected = !!hall?.city && hall.city.access >= 0 && mine.some((b) => w.city!.comp[b.city!.access] === w.city!.comp[hall.city!.access]);
      const color = '#' + p.color.toString(16).padStart(6, '0');
      const price = purchasePrice(w, p.id);
      const offer = rel.offer === me;
      const honours = honouredEmbargo(w, p.id, me);
      const actions = [
        hall ? `<button class="mini wide" data-action="goto" data-arg="${hall.x},${hall.y}">Show</button>` : '',
        `<button class="mini wide ${this.dealsWith === p.id ? 'on' : ''}" data-action="deals" data-arg="${p.id}">Deals</button>`,
        offer ? `<button class="mini wide primary" data-action="union" data-arg="${p.id}">Accept union</button>` : '',
        `<button class="mini wide ${op >= DIPLO.buyOpinion && pc.credits >= price ? '' : 'disabled'}" data-action="buy" data-arg="${p.id}" title="${op >= DIPLO.buyOpinion ? '' : `They sell only to friends (opinion ${DIPLO.buyOpinion}+)`}">Buy ₡${fmt(price)}</button>`,
        atWar(w, me, p.id) ? `<button class="mini wide" data-action="peace" data-arg="${p.id}">Make peace</button>` : `${this.warButton(p.id, 'Take their town hall by force: every city-state will like you less')}`,
      ].join('');
      const deals = this.dealsWith === p.id ? this.dealsHtml(p.id) : '';
      return `<div class="state"><div class="state-head"><span class="dot" style="background:${color}"></span><b>${esc(p.name)}</b>
        <span class="muted">👥 ${v.population} · ₡${fmt(w.city!.players[p.id]!.credits)}</span></div>
        <div class="state-row">Opinion ${bar(op, -100, 100, op >= 40 ? 'good' : op < 0 ? 'bad' : '')} ${op} · Dependence ${bar(dep, 0, 1, dep >= DIPLO.unionDependence ? 'good' : '')} ${Math.round(dep * 100)}%</div>
        <div class="state-row ${connected ? 'pos' : 'neg'}">${connected ? 'Connected by road' : 'Not connected: build a road to their town hall to trade'}${offer ? ' · <b>They ask to join you!</b>' : ''}</div>
        ${honours >= 0 ? `<div class="state-row neg">⛔ They honour ${esc(w.players[honours]!.name)}'s embargo on you: no trade until they like you more</div>` : ''}
        ${atWar(w, me, p.id) ? '' : this.raiseHtml(p.id, op, connected)}${this.signedHtml(p.id)}${atWar(w, me, p.id) ? '' : this.offersHtml(p.id, WITH_STATES)}
        <div class="state-actions">${actions}</div>${deals}</div>`;
    }).join('') + this.nationsHtml() + `<p class="muted">Trade raises their opinion of you. When a city-state likes you (${DIPLO.unionOpinion}+) and most of its economy is trade with you (${Math.round(DIPLO.unionDependence * 100)}%+), it asks to join your nation. Friends (${DIPLO.buyOpinion}+) can also be bought.</p>`;
  }

  /** What it takes to be liked better here. */
  private raiseHtml(state: number, op: number, connected: boolean): string {
    const goals = [[TREATIES.mining.opinion, 'mining rights'], [DIPLO.buyOpinion, 'to be bought'], [DIPLO.unionOpinion, 'to want to join you']] as const;
    const next = goals.find(([n]) => op < n);
    if (!next) return '';
    const pc = this.world.city!.players[this.game.humanPlayer]!;
    const wants = GOOD_IDS.map((g) => ({ g, n: Math.floor(stateWants(this.world, state, g)), pay: theyPay(this.world, state, g) }))
      .filter((w) => w.n >= 5).sort((p, q) => Number(get(pc.stockpile, q.g) >= 20) - Number(get(pc.stockpile, p.g) >= 20) || q.n * q.pay - p.n * p.pay).slice(0, 4);
    const sells = wants.map((w) => `${GOODS[w.g].icon} ${w.n} (₡${Math.round(w.n * w.pay)})`).join(' ');
    return `<div class="muted">❤ Trade wins them over: every ₡${Math.round(1 / DIPLO.opinionPerCredit)} bought or sold is +1. About ₡${fmt((next[0] - op) / DIPLO.opinionPerCredit)} more for ${next[1]} (${next[0]}). ${connected ? (sells ? `They would buy ${sells}: set an export under Deals.` : 'They need nothing just now: buy from them under Deals.') : 'First link your roads to their town hall.'}</div>`;
  }

  private warButton(target: number, title: string): string {
    const asked = this.warAsk.on === String(target) && performance.now() - this.warAsk.at <= 6000;
    return `<button class="mini wide danger" data-action="war" data-arg="${target}" title="${esc(title)}">${asked ? 'Really declare war?' : 'Declare war'}</button>`;
  }

  private agesHtml(): string {
    const me = this.game.humanPlayer;
    const pc = this.world.city!.players[me]!;
    const next = nextAge(this.world, me);
    const labs = this.world.buildings.filter((b) => b.owner === me && b.complete && b.def.econ?.research);
    const rate = labs.reduce((s, b) => s + b.def.econ!.research! * b.city!.efficiency, 0) * researchBonus(this.world, me);
    const rows = next
      ? next.checks.map((c) => `<tr><td>${esc(c.label)}</td><td>${bar(Math.min(c.have, c.need), 0, c.need, c.ok ? 'good' : '')}</td><td class="${c.ok ? 'pos' : ''}">${fmt(c.have)} / ${fmt(c.need)}</td></tr>`).join('')
      : '';
    const ladder = AGE_NAMES.map((n, i) => `<span class="age-step ${i < pc.age ? 'done' : i === pc.age ? 'now' : ''}">${esc(n.replace(' Age', ''))}</span>`).join('<span class="age-arrow">›</span>');
    const research = `🔬 ${Math.floor(pc.research)} research · ${labs.length ? `${rate.toFixed(1)}/s from ${labs.length} institute${labs.length > 1 ? 's' : ''}` : 'build a Research Institute (Services) to research'}`;
    const later = AGE_STEPS[pc.age + 1] && !next ? `<p class="muted">The ${esc(AGE_STEPS[pc.age + 1]!.name)} ${esc(AGE_STEPS[pc.age + 1]!.unlocks)}.</p>` : '';
    return `<h3>Ages</h3><div class="age-ladder">${ladder}</div><p>${research}</p>${labs.length ? `<div class="find-row">${this.findButtons([...new Set(labs.map((b) => b.type))])}</div>` : ''}
      ${next ? `<h3>Next: ${esc(next.name)}</h3><table class="age-req">${rows}</table>
      ${next.checks.some((c) => c.label.startsWith('👥') && !c.ok) ? '<div class="find-row"><button class="mini" data-action="panel" data-arg="people">👥 How to get these people</button></div>' : ''}  <p class="muted">Unlocks ${esc(next.unlocks)}.</p>
      <button class="btn ${next.ready ? 'primary' : 'disabled'} wide" data-action="advance">${next.ready ? `⬆ Enter the ${esc(next.name)}` : 'Not ready yet'}</button>` : later}
      <p class="muted">Research comes from Research Institutes staffed by technicians (and universities, by engineers). GDP is the value of everything your nation made last year.</p>
      ${this.goalsHtml()}`;
  }

  /** Post-game report: the year, your nation in numbers, and the history graphs. */
  private reportHtml(): string {
    const w = this.world;
    const me = this.game.humanPlayer;
    const pc = w.city!.players[me]!;
    const regions = Array.from(w.city!.regionOwner).filter((o) => o === me).length;
    const peak = pc.history.reduce((m, h) => Math.max(m, h.population), sumTiers(pc.population));
    const stats = [
      ['Year', `${gameYear(w)}`],
      ['Age', AGE_NAMES[pc.age]!],
      ['Population', `${fmt(sumTiers(pc.population))} (peak ${fmt(peak)})`],
      ['Regions', `${regions} of ${w.map.regions.length}`],
      ['GDP last year', `₡${fmt(pc.lastGdp)}`],
      ['Treasury', `₡${fmt(pc.credits)}`],
    ];
    return `<table class="end-stats">${stats.map(([k, v]) => `<tr><td>${esc(k!)}</td><td>${esc(v!)}</td></tr>`).join('')}</table>${this.historyHtml()}`;
  }

  /** Yearly population and GDP: you and the rival nations. */
  private historyHtml(): string {
    const w = this.world;
    const who = w.players.filter((p) => p.id === this.game.humanPlayer || p.role === 'nation');
    const series = (key: 'population' | 'gdp') =>
      who.map((p) => ({ name: p.name, color: '#' + p.color.toString(16).padStart(6, '0'), values: w.city!.players[p.id]!.history.map((h) => h[key]) }));
    const years = w.city!.players[this.game.humanPlayer]!.history.map((h) => h.year);
    if (years.length < 2) return `<h3>History</h3><p class="muted">Graphs of population and GDP appear after two game years.</p>`;
    const persona = (id: number) => {
      const t = w.city!.bots.find((b) => b.player === id && b.nation)?.personality;
      return t ? ` <span class="muted">${esc(PERSONALITIES[t].name)}</span>` : '';
    };
    const legend = `<div class="chart-legend">${who.map((p) => `<span style="--c:#${p.color.toString(16).padStart(6, '0')}">${esc(p.name)}${persona(p.id)}</span>`).join('')}</div>`;
    return `<h3>History</h3>${legend}<div class="muted">Population</div>${lineChart(series('population'), years)}<div class="muted">GDP per year</div>${lineChart(series('gdp'), years)}`;
  }

  private goalsHtml(): string {
    const v = this.world.city!.victory;
    const sc = scenarioById(v.scenario);
    let scenario = '';
    if (sc) {
      const pr = sc.progress(this.world);
      const state = v.scenarioDone === 'won' ? '<span class="pos">✔ Complete</span>' : v.scenarioDone === 'lost' ? '<span class="neg">✘ Failed</span>' : `<span class="muted">by the end of ${sc.by}</span>`;
      scenario = `<h3>Scenario: ${esc(sc.name)}</h3><div class="goal"><div class="goal-head"><b>🎯 ${esc(sc.goal)}</b>${bar(pr.frac, 0, 1, pr.frac >= 1 ? 'good' : '')}</div><div class="muted">${esc(pr.text)} · ${state}</div></div>`;
    }
    if (!v.on) return `${scenario}<h3>Ways to win</h3><p class="muted">Sandbox game: nobody wins, play as long as you like.</p>`;
    if (!v.on) return `<h3>Ways to win</h3><p class="muted">Sandbox game: nobody wins, play as long as you like.</p>`;
    const me = this.game.humanPlayer;
    const rows = victoryProgress(this.world, me).map((g) => `<div class="goal"><div class="goal-head"><b>${esc(VICTORY_NAMES[g.kind])}</b>${bar(g.frac, 0, 1, g.frac >= 1 ? 'good' : '')}</div><div class="muted">${esc(g.text)}</div></div>`).join('');
    const won = v.winner >= 0 ? `<p class="${v.winner === me ? 'pos' : 'neg'}">🏆 ${esc(this.world.players[v.winner]?.name ?? '')} won: ${esc(VICTORY_NAMES[v.how as VictoryKind] ?? '')}</p>` : '';
    const rivals = this.world.players.filter((p) => p.id !== me && p.role !== 'cityState' && !p.defeated).map((p) => {
      const best = victoryProgress(this.world, p.id).sort((a, b) => b.frac - a.frac)[0]!;
      return `<div class="goal"><div class="goal-head"><b>${esc(p.name)}</b>${bar(best.frac, 0, 1, best.frac >= 0.6 ? 'bad' : '')}</div><div class="muted">${esc(AGE_NAMES[this.world.city!.players[p.id]!.age]!)} · closest: ${esc(VICTORY_NAMES[best.kind])}, ${esc(best.text)}</div></div>`;
    }).join('');
    return `${scenario}<h3>Ways to win</h3>${won}${rows}${rivals ? `<h3>Your rivals</h3>${rivals}` : ''}`;
  }

  private renderPanel(): void {
    if (!this.panelKind || this.panelHeld) return;
    this.charts.clear();
    const html = this.panelHtml();
    if (html === this.lastPanel) return;
    this.lastPanel = html;
    this.panel.innerHTML = html;
  }

  private panelHtml(): string {
    const close = `<button class="btn panel-close" data-action="close">✕</button>`;
    const pc = this.world.city!.players[this.game.humanPlayer]!;
    switch (this.panelKind) {
      case 'mood':
        return close + this.moodHtml();
      case 'economy':
        return close + this.economyHtml();
      case 'transport':
        return close + this.transportHtml();
      case 'chain':
        return close + this.chainHtml();
      case 'expand':
        return close + this.expandHtml();
      case 'ratios':
        return close + this.ratiosHtml();
      case 'good':
        return close + this.goodHtml();
      case 'people':
        return close + this.peopleHtml();
      case 'advice':
        return close + this.adviceListHtml();
      case 'jobs':
        return close + this.jobsHtml();
      case 'power':
        return close + this.powerHtml();
      case 'history':
        return close + this.historyHtml();
      case 'goods': {
        const stored: Record<string, number> = {};
        const sites: Record<string, number> = {};
        for (const b of this.world.buildings) {
          if (b.owner !== this.game.humanPlayer || !b.city) continue;
          for (const g of GOOD_IDS) stored[g] = (stored[g] ?? 0) + get(b.city.stock, g);
          if (!b.complete) for (const [g, n] of Object.entries(b.def.econ?.materials ?? {}) as Array<[GoodId, number]>) sites[g] = (sites[g] ?? 0) + Math.max(0, n - get(b.city.delivered, g));
        }
        const rows = GOOD_IDS.map((g) => {
          const made = get(pc.made, g);
          const f = flow(this.world, this.game.humanPlayer, g);
          const used = f.need;
          const bal = made - used;
          const need = sites[g] ?? 0;
          return `<tr><td><button class="link" data-action="panel" data-arg="good:${g}">${GOODS[g].icon} ${GOODS[g].name}</button></td><td>${Math.floor(stored[g] ?? 0)}</td><td>${made ? made.toFixed(0) : '–'}</td><td>${used ? used.toFixed(0) : '–'}</td><td class="gap ${f.tone}">${made || used ? `${sign(bal)} ${this.arrow(f)}` : ''}</td><td class="${f.lasts !== null && f.lasts <= RUNNING_OUT ? 'neg' : ''}">${f.lasts === null ? '' : yearsText(f.lasts).replace('about ', '')}</td><td class="${need > (stored[g] ?? 0) ? 'neg' : ''}">${need ? Math.ceil(need) : ''}</td></tr>`;
        }).join('');
        const room = Math.max(1, storesOf(this.world, this.game.humanPlayer).cap);
        return `${close}<h3>📦 Goods and stores</h3>${this.answerHtml(storageAnswer(this.world, this.game.humanPlayer))}${this.curves('stores', [{ title: `All goods in your stores, of ${room} at most`, max: room, curves: [['In store', LINE.have, (p) => Object.values(p.goods).reduce((t, v) => t + v![2], 0)]] }])}<table class="goods"><tr><th></th><th>Stored</th><th>Made/min</th><th title="What is used, or would be if there were enough">Needed/min</th><th>Gap</th><th title="How long your stock covers the gap">Lasts</th><th title="What your building sites are still waiting for">Sites need</th></tr>${rows}</table>
          <p class="muted">Click a good for its curves and what to do. Made and used over the last game minute; needed is what is used, or would be if there were enough: hungry homes count. It leaves out building sites, recruits and exports. Trucks carry goods from producers to whoever needs them, or into the Town Hall and warehouses.</p>`;
      }
      case 'trade': {
        const ports = this.world.buildings.filter((b) => b.owner === this.game.humanPlayer && b.type === 'trade_port');
        // As you would trade now: your policies count, and without a port so does the haul overland.
        const over = ports.some((b) => b.complete) ? { buy: 1, sell: 1 } : OVERLAND;
        const rows = GOOD_IDS.map((g) => {
          const r = pc.trade[g] ?? { import: 0, export: -1 };
          const imp = r.import > 0 ? `up to ${r.import}` : '—';
          const exp = r.export >= 0 ? `above ${r.export}` : '—';
          const step = (field: string, d: number, label: string) => `<button class="mini" data-action="trade" data-arg="${g}:${field}:${d}">${label}</button>`;
          return `<tr><td>${GOODS[g].icon} ${GOODS[g].name}</td><td>${Math.floor(get(pc.stockpile, g))}</td><td class="pos">₡${(sellPrice(this.world, g, this.game.humanPlayer) * over.sell).toFixed(1)}</td><td class="neg">₡${(buyPrice(this.world, g, this.game.humanPlayer) * over.buy).toFixed(1)}</td>
            <td class="rule">${step('import', -1, '−')}<span>${imp}</span>${step('import', 1, '+')}</td><td class="rule">${step('export', -1, '−')}<span>${exp}</span>${step('export', 1, '+')}</td></tr>`;
        }).join('');
        const ships = this.world.city!.ships.filter((s) => s.owner === this.game.humanPlayer).length;
        const portLine = ports.length
          ? `${ports.length} trade port${ports.length > 1 ? 's' : ''} · ${ships} ship${ships === 1 ? '' : 's'} at sea${ports.some((p) => p.city!.status) ? ` · ${esc(ports.find((p) => p.city!.status)!.city!.status)}` : ''}`
          : '<span class="neg">No trade port: trade goes overland through the Town Hall, at worse prices (shown below), a cart-load at a time. A Trade Port on the coast (Logistics) trades by ship.</span>';
        return `${close}<h3>Overseas trade</h3><p class="muted">${portLine}</p>
          <table class="goods trade"><tr><th></th><th>You have</th><th>Sell</th><th>Buy</th><th>Import</th><th>Export</th></tr>${rows}</table>
          <p class="muted">Import tops your stock up to the amount; export ships out everything above it. Ships carry ${OVERSEAS.capacity} each way. World prices drift over time. This year: exports ₡${fmt(pc.year.trade)}, imports ₡${fmt(pc.year.imports)}.</p>`;
      }
      case 'diplomacy':
        return `${close}<h3>🤝 Diplomacy</h3><p class="muted">Agreements with other countries, no war needed. <b>Mining rights</b>: your mines on their land, for ${ROYALTY * 100}% of the value. <b>Alliance</b> (nations): whoever attacks one fights both. They sign once they like you enough.</p><p class="muted"><b>To be liked</b>: trade. Every ₡${Math.round(1 / DIPLO.opinionPerCredit)} you buy or sell is +1, every treaty signed +10, a mine on their land pays them too. It fades by ${DIPLO.decay * 12} a year back to ${DIPLO.baseline}, so keep deals running. Wars, broken pacts, embargoes and agents caught cost a lot, with everyone.</p><h3>City-states</h3>${this.diplomacyHtml()}<p class="muted">War: troops that hold an enemy town hall or regional office for ${CAPTURE.seconds} seconds, with no defenders near, take its region. Garrisoned infantry defend a seat.</p>`;
      case 'ages':
        return close + this.agesHtml();
      case 'intel':
        return close + this.intelHtml();
      case 'policy':
        return close + this.policyHtml();
      case 'budget': {
        const y = pc.year;
        const l = pc.lastYear;
        const row = (name: string, a: number, b: number, neg = false) => `<tr><td>${name}</td><td class="${neg ? 'neg' : 'pos'}">${neg ? '−' : ''}${fmt(a)}</td><td class="${neg ? 'neg' : 'pos'}">${neg ? '−' : ''}${fmt(b)}</td></tr>`;
        const net = (x: typeof y) => x.taxes + x.trade - x.imports - x.upkeep - x.roads - x.construction - x.military;
        return `${close}<h3>₡ Budget</h3>${this.answerHtml(moneyAnswer(this.world, this.game.humanPlayer))}
          ${this.curves('money', [{ title: 'Money', atLeast: 1000, unit: '₡', curves: [['Credits', LINE.have, (p) => p.credits]] }, { title: 'Income and running costs, a year', gap: true, atLeast: 100, unit: '₡', curves: [['Income', LINE.have, (p) => p.earned * (120 / TREND_EVERY), true], ['Running costs', LINE.want, (p) => p.spent * (120 / TREND_EVERY), true]] }])}<table class="goods"><tr><th></th><th>This year</th><th>Last year</th></tr>
          ${row('Taxes', y.taxes, l.taxes)}${row('Exports', y.trade, l.trade)}${row('Imports', y.imports, l.imports, true)}${row('Building upkeep', y.upkeep, l.upkeep, true)}${row('Road upkeep', y.roads, l.roads, true)}${row('Military', y.military, l.military, true)}
          <tr class="total"><td>Running balance</td><td>${sign(net(y) + y.construction)}</td><td>${sign(net(l) + l.construction)}</td></tr>
          ${row('Construction', y.construction, l.construction, true)}${y.freight || l.freight ? row('<span class="muted">of which hired freight</span>', y.freight ?? 0, l.freight ?? 0, true) : ''}
          <tr class="total"><td>Net</td><td>${sign(net(y))}</td><td>${sign(net(l))}</td></tr></table>
          <div class="tax-row">Taxes <button class="btn" data-action="tax" data-arg="-0.1">−</button><b>${Math.round(pc.taxRate * 100)}%</b><button class="btn" data-action="tax" data-arg="0.1">+</button>
          <span class="muted">Higher taxes bring money but make people unhappy.</span></div>
          <p class="muted">GDP (goods made, at reference prices): this year ₡${fmt(pc.gdp)}, last year ₡${fmt(pc.lastGdp)}.</p>
          <button class="mini wide" data-action="panel" data-arg="history">📅 Your history next to your rivals'</button>`;
      }
      case 'menu':
        return `${close}<h3>Game</h3><div class="menu-col">
          <button class="btn" data-action="save">💾 Save</button>
          <button class="btn" data-action="save-file" title="To keep, or to open on another device">📄 Save to a file</button>
          <button class="btn ${this.hasSave() ? '' : 'disabled'}" data-action="load">📂 Load last save</button>
          <button class="btn" data-action="new">✨ New game…</button>
          ${this.canReplay() ? '<button class="btn" data-action="replay" title="Watch this game again from the first day, at any speed">🎬 Watch the replay</button>' : ''}</div>
          <h3>Sound</h3><div class="menu-col">
          <button class="btn ${this.sound?.settings.sfx ? 'active' : ''}" data-action="sound" data-arg="sfx">🔊 Sound effects: ${this.sound?.settings.sfx ? 'on' : 'off'}</button>
          <button class="btn ${this.sound?.settings.music ? 'active' : ''}" data-action="sound" data-arg="music">🎵 Music: ${this.sound?.settings.music ? 'on' : 'off'}</button>
          <div class="vol-row">Volume <input type="range" min="0" max="100" value="${Math.round((this.sound?.settings.volume ?? 0.7) * 100)}" data-volume="1"></div></div>
          <h3>Graphics</h3><div class="menu-col"><button class="btn ${this.advisorOn ? 'active' : ''}" data-action="advisor" title="Shows your top priorities and what to build next">🧭 Advisor: ${this.advisorOn ? 'on' : 'off'}</button>
          <button class="btn ${this.dayNight ? 'active' : ''}" data-action="daynight">🌗 Day and night: ${this.dayNight ? 'on' : 'off'}</button>
          <button class="btn ${this.quality === 'high' ? 'active' : ''}" data-action="quality" title="Low: no textures or shadows, for slower devices">🎨 Quality: ${this.quality === 'high' ? 'high (textures, shadows)' : 'low (faster)'}</button></div>
          <p class="muted">The game also saves itself every game year. ${shareAddress() ? `Each save also goes to ${esc(shareAddress())}, for your other devices.` : 'Saves stay in this browser. To carry on with them on another device, see 💻 on the start page (✨ New game…).'}</p>`;
      case 'welcome':
        return `${close}${WELCOME}<button class="btn primary" data-action="close">Start</button>`;
      case 'help':
        return `${close}${CITY_HELP}<button class="btn primary" data-action="close">Got it</button>`;
      default:
        return '';
    }
  }
}

const ARMOR_NAMES: Partial<Record<ArmorClass, string>> = { inf: 'infantry', lt: 'light vehicles', hv: 'tanks', mech: 'mechs', ship: 'ships', sub: 'submarines', air: 'aircraft', str: 'buildings' };
const ARMOR_KIND: Partial<Record<ArmorClass, TargetKind>> = { inf: 'land', lt: 'land', hv: 'land', mech: 'land', ship: 'sea', sub: 'sub', air: 'air', str: 'building' };

/** What a unit's weapons do full damage or better to (at most two kinds, best first). */
function goodAgainst(type: string): string {
  const best = new Map<ArmorClass, number>();
  for (const w of weaponsOf(type)) {
    for (const a of Object.keys(ARMOR_NAMES) as ArmorClass[]) if (w.targets.includes(ARMOR_KIND[a]!)) best.set(a, Math.max(best.get(a) ?? 0, DAMAGE[w.type][a]));
  }
  return [...best].filter(([, k]) => k >= 1).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([a]) => ARMOR_NAMES[a]!).join(', ');
}

/** A small SVG line chart: one line per series over the years. */
function lineChart(series: Array<{ name: string; color: string; values: number[] }>, years: number[]): string {
  const W = 300;
  const H = 90;
  const L = 34;
  const n = Math.max(...series.map((s) => s.values.length), 2);
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i: number) => L + ((W - L - 4) * i) / (n - 1);
  const y = (v: number) => H - 12 - ((H - 18) * v) / max;
  const lines = series
    .filter((s) => s.values.length > 1)
    .map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="1.8" points="${s.values.map((v, i) => `${x(i + n - s.values.length).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`)
    .join('');
  const grid = [0, 0.5, 1].map((k) => `<line x1="${L}" x2="${W - 4}" y1="${y(max * k)}" y2="${y(max * k)}" stroke="rgba(255,255,255,0.08)"/><text x="${L - 4}" y="${y(max * k) + 3}" text-anchor="end">${fmt(max * k)}</text>`).join('');
  const ticks = `<text x="${L}" y="${H - 1}">${years[0]}</text><text x="${W - 4}" y="${H - 1}" text-anchor="end">${years[years.length - 1]}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${grid}${lines}${ticks}</svg>`;
}

function bar(v: number, min: number, max: number, cls: string): string {
  const k = Math.max(0, Math.min(1, (v - min) / (max - min)));
  return `<span class="bar ${cls}"><span style="width:${Math.round(k * 100)}%"></span></span>`;
}

function chip(g: GoodId, text: string): string {
  return `<span class="gchip" style="--gc:${GOODS[g].color}" title="${GOODS[g].name}">${GOODS[g].icon} ${text}</span>`;
}

function recipeText(type: BuildingTypeId): string {
  const r = buildingDef(type).econ?.recipe;
  if (!r) return '';
  const side = (s: Readonly<Partial<Record<GoodId, number>>>) => Object.entries(s).map(([g, n]) => `${n} ${GOODS[g as GoodId].icon}`).join(' + ');
  const ins = side(r.in);
  const outs = side(r.out) || '⚡';
  return `${ins ? `${ins} → ` : ''}${outs} every ${r.seconds}s at full staff`;
}

function econSummary(type: BuildingTypeId): string {
  const e = buildingDef(type).econ!;
  const parts: string[] = [];
  if (e.jobs) parts.push(`👷 ${e.jobs.count} ${TIERS[e.jobs.tier]!.name.toLowerCase()}`);
  if (e.recipe) parts.push(recipeText(type));
  if ((e.power ?? 0) > 0) parts.push(`⚡ ${e.power} MW`);
  if ((e.power ?? 0) < 0) parts.push(`⚡ +${-e.power!} MW`);
  if (e.upkeep) parts.push(`₡${e.upkeep}/yr upkeep`);
  return parts.length ? `<div class="muted">${parts.join(' · ')}</div>` : '';
}

const WELCOME = `
  <h2>Welcome</h2>
  <p>You run a small town and grow it into a nation, from 1950 to the space age.</p>
  <p><b>Follow the 🧭 card at the bottom left.</b> It gives you one thing to do at a time, says why, and
  <b>✨ Show me where</b> picks a good spot: click to build there. You can always do something else instead.</p>
  <p class="muted">Drag with the right mouse button or use WASD to move, the wheel to zoom. Space pauses, 1–5 set the speed.
  Click any building to see how it is doing. <b>?</b> at the top right has the full rules.</p>
`;

const CITY_HELP = `
  <h2>How to play</h2>
  <p>Grow a town into a nation. Everything is connected: houses supply workers, workers run farms and
  industry, trucks carry goods along roads, markets feed households, taxes pay for it all.</p>
  <ol class="howto">
    <li><b>Roads first</b> (🛣, <b>R</b>): every building needs one along its edge. Trucks and crews use them.</li>
    <li><b>Houses</b>: settlers move in on their own while people are happy and there are jobs. At the top, 👥 shows people / places in your houses and 👷 jobs filled / jobs you have: if houses stand empty, build workplaces.</li>
    <li><b>Wood</b>: a Logging Camp near forest and a Sawmill make lumber, the basic building material.
      Construction needs materials delivered by truck, then a crew from the Town Hall.</li>
    <li><b>Food</b>: a Farm (fertile river banks are best) and a Food Plant, or a Fishing Harbour; then a
      <b>Market</b> near the houses. Houses with food and water become bigger houses.</li>
    <li><b>Water</b>: a Water Well (from the start) or, from 30 people, a Pumping Station on a river or lake; and Water Towers near houses, on the same roads.</li>
    <li><b>Stone, steel, oil</b>: Quarry → Cement Works (concrete); Iron Mine → Steel Mill; Oil Well → Power Plant
      (power) or Refinery → fuel and plastics → Goods Factory. Technicians (from terraces) run the heavy industry.</li>
    <li><b>Grow</b>: a Regional Office in a neighbouring region claims it. A Trade Port trades overseas (🚢;
      a Coast Guard keeps pirates away). Railways, river docks and airports move big loads between distant
      towns; pipelines carry oil and fuel.</li>
    <li><b>Neighbours</b> (🤝): trade with city-states by road until they ask to join you; ask them or a rival nation for mining rights to dig
      on their land; sign treaties and alliances with nations, or defend yourself (⚔ Military) when they come.</li>
    <li><b>Ages</b> (🔬): a Research Institute and enough technicians, GDP and money take you to the Digital, Nano
      and Space ages, with new people, goods, power and units.</li>
    <li><b>Win</b> by the economy, by federation, by the Space Elevator or by conquest (progress in 🔬).</li>
  </ol>
  <p class="muted">A ❗ pin marks a building in trouble: red has stopped, amber can't keep up, has goods piling up or is running out of them. <b>Click anything in the top bar</b> for its page: what is wrong and what to do, curves of the last years, and the map that shows it. The stocks there: red ▼ used faster than made, green ● in balance (or evened out by trade), blue ▲ made faster than used. Roads wear out and slow your trucks: Maintenance Depots repair them (🗺 → 🛣). 📊 draws your economy from raw materials to industry, services and homes: red lines are short, green ones in balance, blue ones more than you use. 📦 shows goods made and used, ₡ the budget, taxes and
  history. <b>Space</b> pauses, <b>1–5</b> set the speed (16× runs as fast as the computer allows once the cities are big), <b>B</b> bulldozes, <b>Ctrl+Z</b> takes back your last building, road or demolition (up to 20; unfinished buildings are refunded in full), <b>/</b> finds a building by name. Right click a deposit, shore, farmland or forest to build what belongs there. Power and water reach buildings
  along the roads. Sound and music: ☰.</p>
`;
