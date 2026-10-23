/**
 * Monthly ledger — time series behind the trend, retention and premium-band
 * widgets. Same idea as ac-exploration's generate-ledger (a denormalised
 * month × policy / claim fact table), computed on demand from the seeded book.
 *
 * Every series is scoped by the policies a widget selects (filters on policy
 * fields or link paths, and/or related_to); claims follow their policy.
 */

import { CLAIMS, TODAY_ISO, type PolicyRow } from './book.ts';
import { dataSource, type Filter, type Related } from './datasource.ts';
import { resolveFieldPath } from './entity.ts';

/** Ledger history: the 24 complete months before the prototype's today. */
export const LEDGER_FROM = '2023-02';
export const LEDGER_TO = '2025-01';
/** Default chart window: the last 12 months. The first year is the seeded book ramping up
 * (no prior terms to lose, in-force still filling), so it only shows on request. */
export const DEFAULT_FROM = '2024-02';

export const TREND_MEASURES = {
  gwp_written: { label: 'Written GWP', money: true },
  premium_earned: { label: 'Earned premium', money: true },
  policies_in_force: { label: 'Policies in force', money: false },
  claims_incurred: { label: 'Claims incurred', money: true },
  claims_reported: { label: 'Claims reported', money: false },
} as const;
export type TrendMeasure = keyof typeof TREND_MEASURES;

export interface PolicyScope {
  filters?: Filter[];
  related?: Related;
  from?: string;
  to?: string;
}

export interface Series {
  key: string;
  label: string;
  values: number[];
}

export interface TrendResult {
  months: string[];
  series: Series[];
  measure: TrendMeasure;
  cumulative: boolean;
}

export interface RetentionRow {
  month: string;
  newPremium: number;
  retainedPremium: number;
  lostPremium: number;
}

export interface PremiumBand {
  band: string;
  gwp: number;
  count: number;
  /** Share of total GWP, 0–1. */
  pct: number;
  /** Cumulative share up to and including this band, 0–1. */
  cumPct: number;
}

/** At most this many segments; the rest fold into "Other" (one categorical slot each). */
const MAX_SEGMENTS = 5;

const ym = (iso: string) => iso.slice(0, 7);

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function clampMonth(v: string | undefined, fallback: string): string {
  if (!v || !/^\d{4}-\d{2}$/.test(v)) return fallback;
  return v < LEDGER_FROM ? LEDGER_FROM : v > LEDGER_TO ? LEDGER_TO : v;
}

export function windowOf(scope: PolicyScope): string[] {
  const from = clampMonth(scope.from, DEFAULT_FROM);
  const to = clampMonth(scope.to, LEDGER_TO);
  return monthsBetween(from <= to ? from : to, from <= to ? to : from);
}

function scopedPolicies(scope: PolicyScope): PolicyRow[] {
  return dataSource
    .list('policy', scope.filters ?? [], undefined, undefined, scope.related)
    .map((r) => r.values as unknown as PolicyRow);
}

/** In force at any point in the month (cancelled terms count until their expiry, as in the demo source). */
function inForce(p: PolicyRow, month: string): boolean {
  return ym(p.inception) <= month && ym(p.expiry) > month;
}

function segmentKey(p: PolicyRow, segmentBy: string | undefined): string {
  if (!segmentBy) return 'All';
  const rec = dataSource.get('policy', p.policyNumber)!;
  const v = dataSource.value(rec, segmentBy);
  const field = resolveFieldPath('policy', segmentBy).field;
  if (v === undefined || v === '') return '—';
  return field.link ? (dataSource.get(field.link, String(v))?.title ?? String(v)) : String(v);
}

export function trend(measure: TrendMeasure, scope: PolicyScope & { segmentBy?: string; cumulative?: boolean }): TrendResult {
  if (!(measure in TREND_MEASURES)) {
    throw new Error(`Unknown trend measure "${measure}". Use: ${Object.keys(TREND_MEASURES).join(', ')}.`);
  }
  if (scope.segmentBy) {
    const f = resolveFieldPath('policy', scope.segmentBy).field;
    if (f.role === 'measure' || f.role === 'date') throw new Error(`segment_by must be a dimension or link on policy, not "${scope.segmentBy}".`);
  }
  const months = windowOf(scope);
  const idx = new Map(months.map((m, i) => [m, i]));
  const policies = scopedPolicies(scope);
  const byPolicy = new Map(policies.map((p) => [p.policyNumber, p]));
  const sums = new Map<string, number[]>();
  const add = (key: string, month: string, v: number) => {
    const i = idx.get(month);
    if (i === undefined) return;
    const arr = sums.get(key) ?? months.map(() => 0);
    arr[i] += v;
    sums.set(key, arr);
  };

  for (const p of policies) {
    const key = segmentKey(p, scope.segmentBy);
    if (measure === 'gwp_written') add(key, ym(p.inception), p.gwp);
    if (measure === 'premium_earned' || measure === 'policies_in_force') {
      for (const m of months) if (inForce(p, m)) add(key, m, measure === 'premium_earned' ? p.gwp / 12 : 1);
    }
  }
  if (measure === 'claims_incurred' || measure === 'claims_reported') {
    for (const c of CLAIMS) {
      const p = byPolicy.get(c.policy);
      if (!p) continue;
      add(segmentKey(p, scope.segmentBy), ym(c.reported), measure === 'claims_incurred' ? c.incurred : 1);
    }
  }

  // Largest segments keep their own slot; the rest fold into "Other".
  let series: Series[] = [...sums.entries()]
    .map(([key, values]) => ({ key, label: key, values }))
    .sort((a, b) => b.values.reduce((s, x) => s + x, 0) - a.values.reduce((s, x) => s + x, 0));
  if (series.length > MAX_SEGMENTS) {
    const keep = series.slice(0, MAX_SEGMENTS - 1);
    const rest = series.slice(MAX_SEGMENTS - 1);
    keep.push({ key: 'Other', label: `Other (${rest.length})`, values: months.map((_, i) => rest.reduce((s, r) => s + r.values[i]!, 0)) });
    series = keep;
  }
  if (series.length === 0) series = [{ key: 'All', label: 'All', values: months.map(() => 0) }];
  if (scope.cumulative && measure !== 'policies_in_force') {
    series = series.map((sr) => {
      let run = 0;
      return { ...sr, values: sr.values.map((v) => (run += v)) };
    });
  }
  return { months, series, measure, cumulative: !!scope.cumulative && measure !== 'policies_in_force' };
}

/** New / retained / lost premium per month (by inception month; lost at the expiry month of terms that didn't renew). */
export function retention(scope: PolicyScope): RetentionRow[] {
  const months = windowOf(scope);
  const rows = new Map(months.map((m) => [m, { month: m, newPremium: 0, retainedPremium: 0, lostPremium: 0 }]));
  for (const p of scopedPolicies(scope)) {
    const start = rows.get(ym(p.inception));
    if (start) {
      if (p.premiumType === 'New business') start.newPremium += p.gwp;
      else start.retainedPremium += p.gwp;
    }
    if (p.renewalOutcome === 'Lost') {
      const end = rows.get(ym(p.expiry));
      if (end) end.lostPremium += p.gwp;
    }
  }
  return [...rows.values()];
}

/** Premium-per-policy bands (Pareto view) over policies in force at the end of the window. */
export const PREMIUM_BANDS: { band: string; max: number }[] = [
  { band: '<25K', max: 25_000 },
  { band: '25–50K', max: 50_000 },
  { band: '50–100K', max: 100_000 },
  { band: '100–250K', max: 250_000 },
  { band: '250–500K', max: 500_000 },
  { band: '500K–1M', max: 1_000_000 },
  { band: '1M+', max: Infinity },
];

export function premiumBands(scope: PolicyScope): { asOf: string; bands: PremiumBand[] } {
  const months = windowOf(scope);
  const asOf = months[months.length - 1]!;
  const policies = scopedPolicies(scope).filter((p) => p.status !== 'Cancelled' && inForce(p, asOf));
  const total = policies.reduce((s, p) => s + p.gwp, 0);
  let run = 0;
  const bands = PREMIUM_BANDS.map((b, i) => {
    const min = i === 0 ? 0 : PREMIUM_BANDS[i - 1]!.max;
    const inBand = policies.filter((p) => p.gwp >= min && p.gwp < b.max);
    const gwp = inBand.reduce((s, p) => s + p.gwp, 0);
    run += gwp;
    return { band: b.band, gwp, count: inBand.length, pct: total ? gwp / total : 0, cumPct: total ? run / total : 0 };
  });
  return { asOf, bands };
}

/** "2024-03" → "Mar 24" (axis) / "March 2024" (tooltip). */
export function monthLabel(month: string, long = false): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit', timeZone: 'UTC' });
}

export { TODAY_ISO };
