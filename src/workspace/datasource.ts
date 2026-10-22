/**
 * DataSource — the only place entity values come from. Templates and agent
 * tools ask it for records, lists, joins and computed metrics; the agent
 * passes types, ids and parameters, never numbers. In-memory over data.ts +
 * the seeded book; a real API would implement the same interface.
 *
 * Joins: filters, sorts and segments accept link paths (`member.region`,
 * `treaty.reinsurer.name`), and `related` walks the link graph between any
 * two types (shortest path, either direction).
 */

import { ATTENTION, TREATIES } from '../data.ts';
import { residualCalc, type CalculationBlock } from '../insight.ts';
import { CLAIMS, MEMBERS, POLICIES, REFERRALS, REINSURERS, TREATY_REINSURER } from './book.ts';
import { ENTITY_TYPES, entityType, joinPath, resolveFieldPath, type LinkEdge } from './entity.ts';

export type FilterOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';

export interface Filter {
  /** Field key or link path, e.g. "lob" or "member.region". */
  field: string;
  op: FilterOp;
  value: string | number;
}

export interface Sort {
  field: string;
  dir: 'asc' | 'desc';
}

/** Restrict to entities joined to one specific entity (any direction, shortest path). */
export interface Related {
  type: string;
  id: string;
}

export interface EntityRecord {
  type: string;
  id: string;
  title: string;
  values: Record<string, string | number>;
}

export interface MetricResult {
  label: string;
  value: string;
  calc: CalculationBlock;
}

export interface BreakdownRow {
  label: string;
  value: number;
}

export interface DataSource {
  get(type: string, id: string): EntityRecord | null;
  list(type: string, filters?: Filter[], sort?: Sort, limit?: number, related?: Related): EntityRecord[];
  /** Entities of `targetType` joined to one entity, plus the path used. */
  related(type: string, id: string, targetType: string): { records: EntityRecord[]; path: string };
  /** Field value, following link paths. Link fields return the target id. */
  value(rec: EntityRecord, path: string): string | number | undefined;
  metric(name: string, type: string, id: string): MetricResult;
  aggregate(type: string, measure: string, agg: 'sum' | 'count' | 'avg', filters: Filter[], segmentBy?: string, related?: Related): BreakdownRow[];
}

/** '€1,240,000' → 1240000; '€12.3M' → 12300000; '0' → 0. */
function parseMoney(s: string): number {
  const m = s.replace(/,/g, '').match(/(-|−)?[^\d]*([\d.]+)\s*([KkMm])?/);
  if (!m) return 0;
  const n = Number(m[2]) * (m[3]?.toUpperCase() === 'M' ? 1e6 : m[3]?.toUpperCase() === 'K' ? 1e3 : 1);
  return m[1] ? -n : n;
}

function currencySymbol(s: string): string {
  const m = s.match(/^[−-]?([^\d\s]+)/);
  return m ? m[1]! : '';
}

// ---------------------------------------------------------------------------
// Raw records (stored fields only), indexed by type and id.
// ---------------------------------------------------------------------------

function rawRecords(): Record<string, EntityRecord[]> {
  const treaties = Object.values(TREATIES);
  return {
    issue: ATTENTION.map((a) => ({
      type: 'issue',
      id: a.id,
      title: a.title,
      values: { id: a.id, kind: a.kind, title: a.title, detail: a.detail, treaty: a.objectId ?? '' },
    })),
    reinsurer: REINSURERS.map((r) => ({ type: 'reinsurer', id: r.id, title: r.name, values: { id: r.id, name: r.name } })),
    treaty: treaties.map((t) => ({
      type: 'treaty',
      id: t.id,
      title: t.label,
      values: {
        id: t.id,
        reinsurer: TREATY_REINSURER[t.id] ?? '',
        label: t.label,
        period: t.period,
        settlement: t.settlement,
        signedLineBlended: t.signedLineBlended,
      },
    })),
    section: treaties.flatMap((t) =>
      t.sections.map((s) => ({
        type: 'section',
        id: `${t.id}/${s.section}`,
        title: `${REINSURERS.find((r) => r.id === TREATY_REINSURER[t.id])?.name ?? t.label} · ${s.section.replace(' - ', ' – ')}`,
        values: {
          treaty: t.id,
          section: s.section,
          status: s.status,
          itd: parseMoney(s.itd),
          previous: parseMoney(s.previous),
          due: parseMoney(s.due),
          _sym: currencySymbol(s.itd),
        },
      })),
    ),
    contract: treaties.flatMap((t) =>
      t.contracts.map((c, i) => ({
        type: 'contract',
        id: `${t.id}/c${i + 1}`,
        title: `${c.reinsured} · ${c.section}`,
        values: {
          treaty: t.id,
          reinsured: c.reinsured,
          section: c.section,
          currency: c.currency,
          signedLine: Number(c.signedLine.replace('%', '')),
          subjectPremium: parseMoney(c.subjectPremium),
          cedingCommission: parseMoney(c.cedingCommission),
          lossRatio: c.lossRatioPct,
          _sym: currencySymbol(c.subjectPremium),
        },
      })),
    ),
    member: MEMBERS.map((m) => ({ type: 'member', id: m.id, title: m.name, values: { ...m } })),
    policy: POLICIES.map((p) => ({ type: 'policy', id: p.policyNumber, title: p.insured, values: { ...p } })),
    claim: CLAIMS.map((c) => ({ type: 'claim', id: c.claimNumber, title: c.claimNumber, values: { ...c } })),
    referral: REFERRALS.map((r) => ({ type: 'referral', id: r.referralKey, title: r.insured, values: { ...r } })),
  };
}

const RECORDS = rawRecords();
const INDEX: Record<string, Map<string, EntityRecord>> = Object.fromEntries(
  Object.entries(RECORDS).map(([t, rows]) => [t, new Map(rows.map((r) => [r.id, r]))]),
);
const ALL_TYPES = Object.keys(ENTITY_TYPES);

function recordsOf(type: string): EntityRecord[] {
  entityType(type);
  return RECORDS[type] ?? [];
}

function getRaw(type: string, id: string): EntityRecord | null {
  return INDEX[type]?.get(id) ?? null;
}

/** Walk the join path from one entity to a set of ids of the target type. */
function walk(path: LinkEdge[], startIds: Set<string>): Set<string> {
  let ids = startIds;
  for (const e of path) {
    if (e.owner === e.from) {
      // Forward: current rows hold the link to the next type.
      ids = new Set(
        [...ids].map((id) => String(getRaw(e.from, id)?.values[e.field] ?? '')).filter(Boolean),
      );
    } else {
      // Reverse: next type's rows hold a link back to the current ids.
      ids = new Set(recordsOf(e.to).filter((r) => ids.has(String(r.values[e.field] ?? ''))).map((r) => r.id));
    }
  }
  return ids;
}

function describePath(from: string, path: LinkEdge[]): string {
  return [from, ...path.map((e) => e.to)].join(' → ');
}

function relatedIds(type: string, id: string, targetType: string): { ids: Set<string>; path: string } {
  const path = joinPath(ALL_TYPES, type, targetType);
  if (!path) throw new Error(`No link path between ${type} and ${targetType}.`);
  return { ids: walk(path, new Set([id])), path: describePath(type, path) };
}

// ---------------------------------------------------------------------------
// Derived fields — computed from related entities, filled once.
// ---------------------------------------------------------------------------

function sumOf(type: string, ids: Set<string>, field: string): number {
  let s = 0;
  for (const id of ids) s += Number(getRaw(type, id)?.values[field] ?? 0);
  return s;
}

function fillDerived(): void {
  const rel = (t: string, id: string, target: string) => relatedIds(t, id, target).ids;
  for (const r of RECORDS.reinsurer!) {
    const policies = rel('reinsurer', r.id, 'policy');
    r.values.treaties = rel('reinsurer', r.id, 'treaty').size;
    r.values.openSections = [...rel('reinsurer', r.id, 'section')].filter((s) => getRaw('section', s)?.values.status === 'Open').length;
    r.values.members = rel('reinsurer', r.id, 'member').size;
    r.values.policies = policies.size;
    r.values.cededGwp = sumOf('policy', policies, 'gwp');
  }
  for (const t of RECORDS.treaty!) {
    t.values.openSections = [...rel('treaty', t.id, 'section')].filter((s) => getRaw('section', s)?.values.status === 'Open').length;
  }
  for (const m of RECORDS.member!) {
    const policies = rel('member', m.id, 'policy');
    const claims = rel('member', m.id, 'claim');
    m.values.policies = policies.size;
    m.values.gwp = sumOf('policy', policies, 'gwp');
    m.values.openClaims = [...claims].filter((c) => getRaw('claim', c)?.values.status !== 'Closed').length;
    m.values.incurred = sumOf('claim', claims, 'incurred');
  }
  for (const p of RECORDS.policy!) {
    const claims = rel('policy', p.id, 'claim');
    p.values.claims = claims.size;
    p.values.incurred = sumOf('claim', claims, 'incurred');
  }
}
fillDerived();

// ---------------------------------------------------------------------------
// Values, filters, formatting
// ---------------------------------------------------------------------------

function valueAt(rec: EntityRecord, path: string): string | number | undefined {
  const { hops, field } = resolveFieldPath(rec.type, path);
  let cur: EntityRecord | null = rec;
  for (const hop of hops) {
    const id: string = String(cur?.values[hop.field.key] ?? '');
    cur = id ? getRaw(hop.field.link!, id) : null;
    if (!cur) return undefined;
  }
  return cur?.values[field.key];
}

function matches(rec: EntityRecord, filter: Filter): boolean {
  const { field } = resolveFieldPath(rec.type, filter.field);
  const raw = valueAt(rec, filter.field);
  if (raw === undefined || raw === '') return filter.op === '!=';
  if (field.role === 'measure') {
    const a = Number(raw);
    const b = Number(filter.value);
    switch (filter.op) {
      case '>': return a > b;
      case '>=': return a >= b;
      case '<': return a < b;
      case '<=': return a <= b;
      case '!=': return a !== b;
      default: return a === b;
    }
  }
  const a = String(raw).toLowerCase();
  const b = String(filter.value).toLowerCase();
  // A link compares by id, but accept the target's title too ("Torgus Re" for "torgus-re").
  const title = field.link ? (getRaw(field.link, String(raw))?.title.toLowerCase() ?? '') : '';
  switch (filter.op) {
    case 'contains': return a.includes(b) || title.includes(b);
    case '!=': return a !== b && title !== b;
    // ISO dates and plain strings compare lexically.
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    default: return a === b || title === b;
  }
}

function shortMoney(sym: string, n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(0)}K`;
  return `${sign}${sym}${abs}`;
}

export function formatValue(
  type: string,
  key: string,
  value: string | number | undefined,
  rec?: EntityRecord,
  opts: { compact?: boolean } = {},
): string {
  if (value === undefined || value === '') return '—';
  let field;
  try {
    field = resolveFieldPath(type, key).field;
  } catch {
    field = undefined;
  }
  if (field?.link) return getRaw(field.link, String(value))?.title ?? String(value);
  const format = field?.format ?? 'text';
  if (format === 'usd' || format === 'money') {
    const n = Number(value);
    if (n === 0) return '—';
    const sym = format === 'usd' ? '$' : String(rec?.values._sym ?? '');
    if (opts.compact) return shortMoney(sym, n);
    return `${n < 0 ? '−' : ''}${sym}${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  if (format === 'date') {
    const d = new Date(`${value}T00:00:00Z`);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  if (format === 'pct') return `${Number(value).toFixed(Number(value) < 10 ? 2 : 1)}%`;
  if (format === 'count') return Number(value).toLocaleString('en-US');
  return String(value);
}

function ratioCalc(numLabel: string, num: number, denLabel: string, den: number, outLabel: string, sym = '$'): MetricResult {
  const value = den ? `${((num / den) * 100).toFixed(1)}%` : '—';
  return {
    label: outLabel,
    value,
    calc: {
      type: 'calculation',
      parts: [
        { kind: 'term', label: numLabel, value: shortMoney(sym, num), role: 'input' },
        { kind: 'op', symbol: '÷' },
        { kind: 'term', label: denLabel, value: shortMoney(sym, den), role: den ? 'input' : 'muted' },
        { kind: 'op', symbol: '=' },
        { kind: 'term', label: outLabel, value, role: 'output' },
      ],
    },
  };
}

export const dataSource: DataSource = {
  get(type, id) {
    entityType(type);
    return getRaw(type, id);
  },

  value: valueAt,

  related(type, id, targetType) {
    if (!getRaw(type, id)) throw new Error(`No ${type} "${id}".`);
    const { ids, path } = relatedIds(type, id, targetType);
    return { records: recordsOf(targetType).filter((r) => ids.has(r.id)), path };
  },

  list(type, filters = [], sort, limit, related) {
    for (const fl of filters) resolveFieldPath(type, fl.field);
    let rows = recordsOf(type);
    if (related) {
      const { ids } = relatedIds(related.type, related.id, type);
      rows = rows.filter((r) => ids.has(r.id));
    }
    rows = rows.filter((r) => filters.every((fl) => matches(r, fl)));
    if (sort) {
      resolveFieldPath(type, sort.field);
      const dir = sort.dir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const x = valueAt(a, sort.field) ?? '';
        const y = valueAt(b, sort.field) ?? '';
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
      });
    }
    return limit ? rows.slice(0, limit) : rows;
  },

  metric(name, type, id) {
    const rec = getRaw(type, id);
    if (!rec) throw new Error(`No ${type} "${id}".`);
    if (name === 'residual_share' && type === 'section') {
      const sym = String(rec.values._sym);
      const due = Number(rec.values.due);
      const itd = Number(rec.values.itd);
      const share = itd ? `${((due / itd) * 100).toFixed(1)}%` : '—';
      return { label: 'Residual / ITD', value: share, calc: residualCalc(shortMoney(sym, due), shortMoney(sym, itd), share) };
    }
    if (name === 'rate_on_line' && type === 'policy') {
      return ratioCalc('GWP', Number(rec.values.gwp), 'Limit', Number(rec.values.limit), 'Rate on line');
    }
    if (name === 'loss_ratio' && ['policy', 'member', 'treaty', 'reinsurer'].includes(type)) {
      const policies = type === 'policy' ? new Set([id]) : relatedIds(type, id, 'policy').ids;
      const claims = relatedIds(type, id, 'claim').ids;
      return ratioCalc('Incurred', sumOf('claim', claims, 'incurred'), 'GWP', sumOf('policy', policies, 'gwp'), 'Loss ratio');
    }
    throw new Error(
      `Metric "${name}" is not available for ${type}. Available: residual_share (section), rate_on_line (policy), loss_ratio (policy, member, treaty, reinsurer).`,
    );
  },

  aggregate(type, measure, agg, filters, segmentBy, related) {
    if (agg !== 'count') {
      const m = resolveFieldPath(type, measure).field;
      if (m.role !== 'measure') throw new Error(`"${measure}" is not a measure on ${type}.`);
    }
    const seg = segmentBy ? resolveFieldPath(type, segmentBy).field : undefined;
    const rows = this.list(type, filters, undefined, undefined, related);
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      let key = 'All';
      if (segmentBy) {
        const v = valueAt(r, segmentBy);
        key = v === undefined || v === '' ? '—' : seg?.link ? (getRaw(seg.link, String(v))?.title ?? String(v)) : String(v);
      }
      const list = groups.get(key) ?? [];
      list.push(agg === 'count' ? 1 : Number(valueAt(r, measure) ?? 0));
      groups.set(key, list);
    }
    return [...groups.entries()]
      .map(([label, xs]) => ({
        label,
        value: agg === 'avg' ? xs.reduce((s, x) => s + x, 0) / xs.length : xs.reduce((s, x) => s + x, 0),
      }))
      .sort((a, b) => b.value - a.value);
  },
};
