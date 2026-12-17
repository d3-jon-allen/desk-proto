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

import { ATTENTION } from '../data.ts';
import { residualCalc, type CalcPart, type CalculationBlock } from '../insight.ts';
import { CLAIMS, MEMBERS, POLICIES, REFERRALS, REINSURERS } from './book.ts';
import {
  BROKERS,
  CARRIERS,
  CONTRACTS,
  PARTICIPATIONS,
  REINSURER_VIEW,
  SECTIONS,
  STATEMENTS,
  STATEMENT_LINES,
  TRANSACTIONS,
  TREATIES2,
  latestStatement,
  waterfall,
} from './reinsurance.ts';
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

// ---------------------------------------------------------------------------
// Raw records (stored fields only), indexed by type and id.
// ---------------------------------------------------------------------------

const REINSURER_NAME = new Map(REINSURERS.map((r) => [r.id, r.name]));
/** Legacy case view id → reinsurer (issues point at a view). */
const VIEW_REINSURER = new Map(Object.entries(REINSURER_VIEW).map(([r, v]) => [v, r]));

function rawRecords(): Record<string, EntityRecord[]> {
  const rec = (type: string, id: string, title: string, values: Record<string, string | number>): EntityRecord => ({ type, id, title, values });
  const sectionName = (id: string) => SECTIONS.find((x) => x.id === id)?.name.replace(' - ', ' – ') ?? id;
  return {
    issue: ATTENTION.map((a) => {
      const reinsurer = a.objectId ? VIEW_REINSURER.get(a.objectId) : undefined;
      return rec('issue', a.id, a.title, {
        id: a.id,
        kind: a.kind,
        title: a.title,
        detail: a.detail,
        statement: reinsurer ? (latestStatement(reinsurer) ?? '') : '',
      });
    }),
    broker: BROKERS.map((b) => rec('broker', b.id, b.name, { ...b })),
    carrier: CARRIERS.map((c) => rec('carrier', c.id, c.name, { ...c })),
    reinsurer: REINSURERS.map((r) => rec('reinsurer', r.id, r.name, { id: r.id, name: r.name })),
    treaty: TREATIES2.map((t) => rec('treaty', t.id, t.name, { ...t })),
    contract: CONTRACTS.map((c) => rec('contract', c.id, c.name, { ...c })),
    section: SECTIONS.map((x) =>
      rec('section', x.id, `${CONTRACTS.find((c) => c.id === x.contract)?.name ?? x.contract} · ${sectionName(x.id)}`, { ...x, title: sectionName(x.id), _sym: '€' }),
    ),
    participation: PARTICIPATIONS.map((p) =>
      rec('participation', p.id, `${REINSURER_NAME.get(p.reinsurer) ?? p.reinsurer} · ${sectionName(p.section)}`, {
        ...p,
        title: `${REINSURER_NAME.get(p.reinsurer) ?? p.reinsurer} · ${sectionName(p.section)}`,
        _sym: '€',
      }),
    ),
    statement: STATEMENTS.map((x) => rec('statement', x.id, x.name, { ...x })),
    'statement-line': STATEMENT_LINES.map((l) => {
      const title = `${STATEMENTS.find((x) => x.id === l.statement)?.name ?? l.statement} · ${sectionName(l.section)}`;
      return rec('statement-line', l.id, title, { ...l, title, _sym: l.sym });
    }),
    transaction: TRANSACTIONS.map((t) => rec('transaction', t.code, t.code, { ...t })),
    member: MEMBERS.map((m) => rec('member', m.id, m.name, { ...m })),
    policy: POLICIES.map((p) => rec('policy', p.policyNumber, p.insured, { ...p })),
    claim: CLAIMS.map((c) => rec('claim', c.claimNumber, c.claimNumber, { ...c })),
    referral: REFERRALS.map((r) => rec('referral', r.referralKey, r.insured, { ...r })),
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
  // Waterfall per participation first: reinsurer / section / contract totals build on it.
  for (const r of RECORDS.participation!) {
    const p = PARTICIPATIONS.find((x) => x.id === r.id)!;
    Object.assign(r.values, waterfall(p));
  }
  for (const r of RECORDS.section!) {
    const parts = rel('section', r.id, 'participation');
    r.values.cededPremium = Number(r.values.subjectPremium) * (Number(r.values.cessionRate) / 100);
    r.values.participations = parts.size;
  }
  for (const r of RECORDS.contract!) {
    const sections = rel('contract', r.id, 'section');
    const subject = sumOf('section', sections, 'subjectPremium');
    const panelSubject = sumOf('participation', rel('contract', r.id, 'participation'), 'subjectPremium');
    r.values.subjectPremium = subject;
    r.values.sections = sections.size;
    // Blended signed line: the panel's share of the contract's subject premium.
    r.values.signedLineBlended = subject ? (panelSubject / subject) * 100 : 0;
  }
  for (const r of RECORDS.treaty!) r.values.contracts = rel('treaty', r.id, 'contract').size;
  for (const r of RECORDS.broker!) r.values.treaties = rel('broker', r.id, 'treaty').size;
  for (const r of RECORDS.carrier!) {
    r.values.sections = rel('carrier', r.id, 'section').size;
    r.values.members = rel('carrier', r.id, 'member').size;
  }
  for (const r of RECORDS.reinsurer!) {
    const parts = rel('reinsurer', r.id, 'participation');
    r.values.participations = parts.size;
    r.values.openTieOuts = [...rel('reinsurer', r.id, 'statement-line')].filter((l) => getRaw('statement-line', l)?.values.tieOut === 'Open').length;
    r.values.cededPremium = sumOf('participation', parts, 'cededPremium');
    r.values.netCash = sumOf('participation', parts, 'netCash');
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
  if (format === 'usd' || format === 'eur' || format === 'money') {
    const n = Number(value);
    if (n === 0) return '—';
    const sym = format === 'usd' ? '$' : format === 'eur' ? '€' : String(rec?.values._sym ?? '');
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
    if (name === 'residual_share' && type === 'statement-line') {
      const sym = String(rec.values._sym);
      const due = Number(rec.values.due);
      const itd = Number(rec.values.itd);
      const share = itd ? `${((due / itd) * 100).toFixed(1)}%` : '—';
      return { label: 'Residual / ITD', value: share, calc: residualCalc(shortMoney(sym, due), shortMoney(sym, itd), share) };
    }
    if (name === 'net_cash' && ['participation', 'section', 'reinsurer', 'contract'].includes(type)) {
      // The premium waterfall: ceded premium less deductions = net cash to reinsurer(s).
      const parts = type === 'participation' ? new Set([id]) : relatedIds(type, id, 'participation').ids;
      const sum = (f: string) => sumOf('participation', parts, f);
      const net = sum('netCash');
      const term = (label: string, v: number, role: 'input' | 'output' = 'input') => ({ kind: 'term' as const, label, value: shortMoney('€', v), role });
      const minus: CalcPart = { kind: 'op', symbol: '−' };
      return {
        label: 'Net cash to reinsurer',
        value: shortMoney('€', net),
        calc: {
          type: 'calculation',
          parts: [
            term('Ceded premium', sum('cededPremium')),
            minus,
            term('Ceding commission', sum('cedingCommission')),
            minus,
            term('Brokerage', sum('brokerage')),
            minus,
            term('FET', sum('fet')),
            minus,
            term('Funds withheld', sum('fundsWithheld')),
            { kind: 'op', symbol: '=' } as CalcPart,
            term('Net cash', net, 'output'),
          ],
        },
      };
    }
    if (name === 'rate_on_line' && type === 'policy') {
      return ratioCalc('GWP', Number(rec.values.gwp), 'Limit', Number(rec.values.limit), 'Rate on line');
    }
    if (name === 'loss_ratio' && ['policy', 'member', 'carrier'].includes(type)) {
      const policies = type === 'policy' ? new Set([id]) : relatedIds(type, id, 'policy').ids;
      const claims = relatedIds(type, id, 'claim').ids;
      return ratioCalc('Incurred', sumOf('claim', claims, 'incurred'), 'GWP', sumOf('policy', policies, 'gwp'), 'Loss ratio');
    }
    throw new Error(
      `Metric "${name}" is not available for ${type}. Available: residual_share (statement-line), net_cash (participation, section, reinsurer, contract), rate_on_line (policy), loss_ratio (policy, member, carrier).`,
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
