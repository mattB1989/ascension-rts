// Line charts of the recent past, as SVG text: one or two lines, and the gap between them filled in the
// colour that says what it means (red too little, blue more than needed). Pointing at one reads its values.

import { TREND_EVERY, type TrendPoint } from '../sim/city/trends.ts';
import { START_YEAR, YEAR_SECONDS } from '../data/goods.ts';

/** Line colours. Red, green and blue are taken: they say how things stand. Checked for colour-blind readers. */
export const LINE = { have: '#c98500', want: '#9085e9' } as const;

export interface Curve {
  name: string;
  color: string;
  values: number[];
  /** Where it should end up once what is being built works: a dashed line to there. */
  hope?: number;
}

export interface CurveChart {
  id: string;
  /** Game years, one per value. */
  years: number[];
  curves: Curve[];
  unit?: string;
  /** Fill between the first line and the second: red where the first is below, blue where it is above. */
  gap?: boolean;
  /** Top of the scale at least this high. */
  atLeast?: number;
  /** Fixed top (percentages). */
  max?: number;
}

export const CHART = { W: 460, H: 128, L: 42, R: 8, T: 8, B: 18 } as const;

export const short = (n: number) => (Math.abs(n) >= 10000 ? `${Math.round(n / 1000)}k` : Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n * 10) / 10 >= 10 || Number.isInteger(n) ? Math.round(n) : Math.round(n * 10) / 10}`);

/** A value with its unit: ₡ goes in front. */
const say = (n: number, unit?: string) => (unit === '₡' ? `₡${short(n)}` : `${short(n)}${unit === '%' ? '' : unit ? ' ' : ''}${unit ?? ''}`);

/** The points of the last `years` game years. */
export function recent(points: readonly TrendPoint[], years: number): TrendPoint[] {
  const last = points[points.length - 1];
  return last ? points.filter((p) => p.t > last.t - years * YEAR_SECONDS - 1) : [];
}

export const yearsOf = (points: readonly TrendPoint[]) => points.map((p) => START_YEAR + p.t / YEAR_SECONDS);

/** Mean over the last game minute at each point: what comes in batches, or jumps, reads as a line. */
export function smooth(values: readonly number[], over = Math.round(60 / TREND_EVERY)): number[] {
  return values.map((_, i) => {
    const part = values.slice(Math.max(0, i - over + 1), i + 1);
    return part.reduce((a, b) => a + b, 0) / part.length;
  });
}

/** A round number at or above n. */
export function niceTop(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((k) => k >= n - 1e-9)!;
}

export function scaleOf(c: CurveChart): { x: (i: number) => number; y: (v: number) => number; top: number; low: number } {
  const all = c.curves.flatMap((s) => (s.hope === undefined ? s.values : [...s.values, s.hope]));
  const top = c.max ?? niceTop(Math.max(c.atLeast ?? 1, ...all));
  const least = Math.min(0, ...all);
  const low = least < 0 ? -niceTop(-least) : 0;
  const { W, H, L, T, B } = CHART;
  const R = rightOf(c);
  const n = Math.max(2, c.years.length);
  return { x: (i) => L + ((W - L - R) * i) / (n - 1), y: (v) => H - B - ((H - T - B) * (Math.max(low, Math.min(top, v)) - low)) / (top - low), top, low };
}

/** Room on the right for the dashed lines to what is hoped for. */
const rightOf = (c: CurveChart): number => CHART.R + (c.curves.some((s) => s.hope !== undefined) ? 74 : 0);

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

export function curveSvg(c: CurveChart): string {
  if (c.years.length < 2) return '<p class="muted">The game has just begun to note this: the curve appears in a few seconds.</p>';
  const { W, H, L, T, B } = CHART;
  const R = rightOf(c);
  const { x, y, top, low } = scaleOf(c);
  const grid = (low < 0 ? [low, 0, top] : [0, top / 2, top]).map((v) => `<line x1="${L}" x2="${W - CHART.R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid${v === 0 ? ' zero' : ''}"/><text x="${L - 5}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${short(v)}</text>`).join('');
  const line = (v: number[]) => v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join('');
  let fill = '';
  const [a, b] = c.curves;
  if (c.gap && a && b) {
    // The area between both lines, seen only where the first is above (blue) or below (red) the second.
    const back = b.values.map((n, i) => `L${x(i).toFixed(1)} ${y(n).toFixed(1)}`).reverse().join('');
    const until = (v: number[], edge: number) => `${line(v)}L${x(v.length - 1).toFixed(1)} ${edge}L${x(0).toFixed(1)} ${edge}Z`;
    fill = `<clipPath id="${c.id}-up"><path d="${until(b.values, T)}"/></clipPath><clipPath id="${c.id}-down"><path d="${until(b.values, H - B)}"/></clipPath>
      <path d="${line(a.values)}${back}Z" class="gap-up" clip-path="url(#${c.id}-up)"/><path d="${line(a.values)}${back}Z" class="gap-down" clip-path="url(#${c.id}-down)"/>`;
  }
  const lines = c.curves.map((s) => `<path d="${line(s.values)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>`).join('');
  const hoped = c.curves.filter((s) => s.hope !== undefined);
  const edge = W - CHART.R - 4;
  const hopes = hoped.map((s) => {
    const from = s.values[s.values.length - 1]!;
    return `<path d="M${(W - R).toFixed(1)} ${y(from).toFixed(1)}L${edge} ${y(s.hope!).toFixed(1)}" class="hope" stroke="${s.color}"/><circle cx="${edge}" cy="${y(s.hope!).toFixed(1)}" r="3.5" fill="${s.color}"/>`;
  }).join('') + (hoped.length ? `<line x1="${W - R}" x2="${W - R}" y1="${T}" y2="${H - B}" class="grid zero"/><text x="${W - CHART.R}" y="${H - 4}" text-anchor="end">once built</text>` : '');
  const first = c.years[0]!;
  const last = c.years[c.years.length - 1]!;
  const span = last - first;
  const step = [1, 2, 5].find((k) => span / k <= 5) ?? 10;
  let ticks = '';
  for (let t = Math.ceil(first / step) * step; t <= last; t += step) {
    const at = L + ((W - L - R) * (t - first)) / span;
    ticks += `<line x1="${at.toFixed(1)}" x2="${at.toFixed(1)}" y1="${H - B}" y2="${H - B + 3}" class="grid zero"/><text x="${at.toFixed(1)}" y="${H - 4}" text-anchor="${at > W - R - 12 ? 'end' : 'middle'}">${t}</text>`;
  }
  const legend = `<div class="chart-legend">${c.curves.map((s) => `<span style="--c:${s.color}">${esc(s.name)} <b>${say(s.values[s.values.length - 1]!, c.unit)}${s.hope === undefined ? '' : ` ⇢ ${say(s.hope, c.unit)}`}</b></span>`).join('')}</div>`;
  return `${legend}<svg class="curve" data-curve="${c.id}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.curves.map((s) => `${s.name}: now ${say(s.values[s.values.length - 1]!, c.unit)}`).join(', '))}">${grid}${fill}${lines}${hopes}${ticks}</svg>`;
}

/** What to show with the pointer at `share` (0..1) of the drawing's width: the nearest point and its values. */
export function readCurve(c: CurveChart, share: number): { x: number; text: string } | null {
  const n = c.years.length;
  if (n < 2) return null;
  const { W, L } = CHART;
  const R = rightOf(c);
  const i = Math.max(0, Math.min(n - 1, Math.round(((share * W - L) / (W - L - R)) * (n - 1))));
  const year = c.years[i]!;
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Math.floor((year % 1) * 12)]!;
  return { x: scaleOf(c).x(i) / W, text: `${month} ${Math.floor(year)}: ${c.curves.map((s) => `${s.name.toLowerCase()} ${say(s.values[i]!, c.unit)}`).join(', ')}` };
}
