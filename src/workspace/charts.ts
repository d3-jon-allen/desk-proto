/**
 * Chart renderers (SVG strings) for the ledger widgets — the shapes of
 * ap-ui's ea-trends-mvp / ea-retention-trends-mvp / ea-premium-distribution-mvp,
 * fed from the desk's own data source.
 *
 * Marks: thin bars with a rounded data end anchored to the baseline, 2px
 * lines, one y-axis, hairline grid. Colors come from --series-* tokens in
 * style.css (validated categorical slots, dark surface). Every mark group
 * carries a data-tip for the hover tooltip; each chart ships a data table.
 */

import { esc } from '../util.ts';
import { monthLabel, TREND_MEASURES, type PremiumBand, type RetentionRow, type TrendResult } from './ledger.ts';

const W = 640;
const H = 220;
const M = { l: 52, r: 14, t: 14, b: 26 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

export type ValueFormat = 'money' | 'count' | 'pct';

export function fmt(v: number, format: ValueFormat): string {
  if (format === 'pct') return `${(v * 100).toFixed(v > 0 && v * 100 < 10 ? 1 : 0)}%`;
  const abs = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (format === 'count') return `${sign}${Math.round(abs).toLocaleString('en-US')}`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}K`;
  return `${sign}$${Math.round(abs)}`;
}

/** Round "nice" ticks from lo to hi (lo ≤ 0 ≤ hi). */
function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = Math.max(hi - lo, 1e-9);
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const out: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

/** Bar with a 3px rounded end at the value side; the baseline side stays square. */
function bar(x: number, y0: number, y1: number, w: number, cls: string): string {
  const top = Math.min(y0, y1);
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return '';
  const r = Math.min(3, w / 2, h);
  const up = y1 < y0; // grows upward from the baseline
  const d = up
    ? `M${x},${y0}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
  return `<path class="${cls}" d="${d}"/>`;
}

function axisY(ticks: number[], y: (v: number) => number, format: ValueFormat): string {
  return ticks
    .map(
      (t) => `<line class="chart-grid${t === 0 ? ' is-zero' : ''}" x1="${M.l}" x2="${W - M.r}" y1="${y(t)}" y2="${y(t)}"/>
      <text class="chart-tick" x="${M.l - 8}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t, format))}</text>`,
    )
    .join('');
}

function axisX(labels: string[], xCenter: (i: number) => number, every: number): string {
  return labels
    .map((l, i) => (i % every === 0 || i === labels.length - 1 ? `<text class="chart-tick" x="${xCenter(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>` : ''))
    .join('');
}

/** Transparent full-height column per x position — hit target larger than the mark. */
function hitColumn(x: number, w: number, tip: string): string {
  return `<rect class="chart-hit" x="${x}" y="${M.t}" width="${w}" height="${PH}" data-tip="${esc(tip)}"/>`;
}

function legend(items: { label: string; cls: string; line?: boolean }[]): string {
  if (items.length < 2) return '';
  return `<div class="chart-legend">${items
    .map((it) => `<span class="chart-legend-item"><span class="chart-swatch ${it.cls}${it.line ? ' is-line' : ''}"></span>${esc(it.label)}</span>`)
    .join('')}</div>`;
}

function table(head: string[], rows: string[][]): string {
  return `<details class="chart-data"><summary>Data table</summary><div class="table-scroll"><table class="data-table">
    <thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ''}><span class="cell-text">${esc(c)}</span></td>`).join('')}</tr>`).join('')}</tbody>
  </table></div></details>`;
}

function svg(body: string, label: string): string {
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${body}</svg>`;
}

// ---------------------------------------------------------------------------
// Monthly trend — stacked bars (monthly) or one 2px line per segment (cumulative)
// ---------------------------------------------------------------------------

export function renderTrend(t: TrendResult, title: string): string {
  const format: ValueFormat = TREND_MEASURES[t.measure].money ? 'money' : 'count';
  const n = t.months.length;
  const step = PW / n;
  const bw = Math.max(2, Math.min(28, step * 0.6)); // thin marks; the gap between months is the surface
  const xAt = (i: number) => M.l + i * step + (step - bw) / 2;
  const xc = (i: number) => M.l + i * step + step / 2;
  const totals = t.months.map((_, i) => t.series.reduce((s, sr) => s + sr.values[i]!, 0));
  const max = t.cumulative ? Math.max(...t.series.flatMap((s) => s.values), 1) : Math.max(...totals, 1);
  const ticks = niceTicks(0, max);
  const top = ticks[ticks.length - 1]!;
  const y = (v: number) => M.t + PH - (v / top) * PH;
  const cls = (i: number) => (t.series[i]!.key === 'Other' ? 'series-other' : `series-${i + 1}`);

  let marks = '';
  if (t.cumulative) {
    marks = t.series
      .map((sr, si) => {
        const pts = sr.values.map((v, i) => `${xc(i)},${y(v)}`).join(' ');
        const last = sr.values.length - 1;
        return `<polyline class="chart-line ${cls(si)}" points="${pts}"/><circle class="chart-dot ${cls(si)}" cx="${xc(last)}" cy="${y(sr.values[last]!)}" r="4"/>`;
      })
      .join('');
  } else {
    marks = t.months
      .map((_, i) => {
        let acc = 0;
        return t.series
          .map((sr, si) => {
            const v = sr.values[i]!;
            const isTop = t.series.slice(si + 1).every((s2) => s2.values[i] === 0);
            const y0 = y(acc);
            acc += v;
            const y1 = y(acc) + (t.series.length > 1 && !isTop && v > 0 ? 1 : 0); // 2px gap between stacked segments
            return isTop ? bar(xAt(i), y0, y1, bw, cls(si)) : `<rect class="${cls(si)}" x="${xAt(i)}" y="${Math.min(y0, y1)}" width="${bw}" height="${Math.max(0, Math.abs(y0 - y1) - 1)}"/>`;
          })
          .join('');
      })
      .join('');
  }

  const tips = t.months
    .map((m, i) => {
      const lines = [monthLabel(m, true), ...t.series.map((s) => `${s.label}: ${fmt(s.values[i]!, format)}`)];
      if (t.series.length > 1 && !t.cumulative) lines.push(`Total: ${fmt(totals[i]!, format)}`);
      return hitColumn(M.l + i * step, step, lines.join('\n'));
    })
    .join('');

  const body = `${axisY(ticks, y, format)}${marks}${axisX(t.months.map((m) => monthLabel(m)), xc, 3)}${tips}`;
  const head = ['Month', ...t.series.map((s) => s.label)];
  const rows = t.months.map((m, i) => [monthLabel(m, true), ...t.series.map((s) => fmt(s.values[i]!, format))]);
  return `${legend(t.series.map((s, i) => ({ label: s.label, cls: cls(i), line: t.cumulative })))}${svg(body, title)}${table(head, rows)}`;
}

// ---------------------------------------------------------------------------
// Retention — new + retained stacked above zero, lost below
// ---------------------------------------------------------------------------

export function renderRetention(rows: RetentionRow[], title: string): string {
  const n = rows.length;
  const step = PW / n;
  const bw = Math.max(2, Math.min(28, step * 0.6));
  const xAt = (i: number) => M.l + i * step + (step - bw) / 2;
  const xc = (i: number) => M.l + i * step + step / 2;
  const maxUp = Math.max(...rows.map((r) => r.newPremium + r.retainedPremium), 1);
  const maxDown = Math.max(...rows.map((r) => r.lostPremium), 0);
  const ticks = niceTicks(-maxDown, maxUp);
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const y = (v: number) => M.t + PH - ((v - lo) / (hi - lo)) * PH;
  const y0 = y(0);

  const marks = rows
    .map((r, i) => {
      const yr = y(r.retainedPremium);
      const retained =
        r.newPremium > 0
          ? `<rect class="series-1" x="${xAt(i)}" y="${yr + 1}" width="${bw}" height="${Math.max(0, y0 - yr - 1)}"/>`
          : bar(xAt(i), y0, yr, bw, 'series-1');
      const fresh = r.newPremium > 0 ? bar(xAt(i), yr, y(r.retainedPremium + r.newPremium), bw, 'series-3') : '';
      const lost = bar(xAt(i), y0, y(-r.lostPremium), bw, 'series-2');
      return retained + fresh + lost;
    })
    .join('');
  const tips = rows
    .map((r, i) =>
      hitColumn(
        M.l + i * step,
        step,
        [monthLabel(r.month, true), `New: ${fmt(r.newPremium, 'money')}`, `Retained: ${fmt(r.retainedPremium, 'money')}`, `Lost: ${fmt(r.lostPremium, 'money')}`].join('\n'),
      ),
    )
    .join('');
  const body = `${axisY(ticks, y, 'money')}${marks}${axisX(rows.map((r) => monthLabel(r.month)), xc, 3)}${tips}`;
  return `${legend([
    { label: 'Retained', cls: 'series-1' },
    { label: 'New', cls: 'series-3' },
    { label: 'Lost', cls: 'series-2' },
  ])}${svg(body, title)}${table(
    ['Month', 'New', 'Retained', 'Lost'],
    rows.map((r) => [monthLabel(r.month, true), fmt(r.newPremium, 'money'), fmt(r.retainedPremium, 'money'), fmt(r.lostPremium, 'money')]),
  )}`;
}

// ---------------------------------------------------------------------------
// Premium bands — bars per band; in share mode a cumulative-share line on the same 0–100% axis
// ---------------------------------------------------------------------------

export type BandMetric = 'pct_gwp' | 'gwp' | 'count';

export function renderPremiumBands(bands: PremiumBand[], metric: BandMetric, title: string): string {
  const format: ValueFormat = metric === 'pct_gwp' ? 'pct' : metric === 'gwp' ? 'money' : 'count';
  const val = (b: PremiumBand) => (metric === 'pct_gwp' ? b.pct : metric === 'gwp' ? b.gwp : b.count);
  const n = bands.length;
  const step = PW / n;
  const bw = Math.min(56, step * 0.62);
  const xAt = (i: number) => M.l + i * step + (step - bw) / 2;
  const xc = (i: number) => M.l + i * step + step / 2;
  const ticks = metric === 'pct_gwp' ? [0, 0.25, 0.5, 0.75, 1] : niceTicks(0, Math.max(...bands.map(val), 1));
  const top = ticks[ticks.length - 1]!;
  const y = (v: number) => M.t + PH - (v / top) * PH;
  const marks = bands.map((b, i) => bar(xAt(i), y(0), y(val(b)), bw, 'series-1')).join('');
  const line =
    metric === 'pct_gwp'
      ? `<polyline class="chart-line series-2" points="${bands.map((b, i) => `${xc(i)},${y(b.cumPct)}`).join(' ')}"/>${bands
          .map((b, i) => `<circle class="chart-dot series-2" cx="${xc(i)}" cy="${y(b.cumPct)}" r="4"/>`)
          .join('')}`
      : '';
  const tips = bands
    .map((b, i) =>
      hitColumn(
        M.l + i * step,
        step,
        [`Band ${b.band}`, `Policies: ${b.count}`, `GWP: ${fmt(b.gwp, 'money')}`, `Share of GWP: ${fmt(b.pct, 'pct')}`, `Cumulative: ${fmt(b.cumPct, 'pct')}`].join('\n'),
      ),
    )
    .join('');
  const body = `${axisY(ticks, y, format)}${marks}${line}${axisX(bands.map((b) => b.band), xc, 1)}${tips}`;
  const legendItems =
    metric === 'pct_gwp'
      ? [
          { label: 'Share of GWP', cls: 'series-1' },
          { label: 'Cumulative share', cls: 'series-2', line: true },
        ]
      : [];
  return `${legend(legendItems)}${svg(body, title)}${table(
    ['Band', 'Policies', 'GWP', 'Share', 'Cumulative'],
    bands.map((b) => [b.band, String(b.count), fmt(b.gwp, 'money'), fmt(b.pct, 'pct'), fmt(b.cumPct, 'pct')]),
  )}`;
}
