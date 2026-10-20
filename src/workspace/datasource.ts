/**
 * DataSource — the only place entity values come from. Templates and agent
 * tools ask it for records, lists and computed metrics; the agent passes
 * types, ids and parameters, never numbers. In-memory over data.ts + the
 * seeded policy book; a real API would implement the same interface.
 */

import { ATTENTION, TREATIES, type TreatyObject } from '../data.ts';
import { residualCalc, type CalculationBlock } from '../insight.ts';
import { entityField, entityType, type EntityField } from './entity.ts';
import { POLICIES } from './policies.ts';

export type FilterOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'contains';

export interface Filter {
  field: string;
  op: FilterOp;
  value: string | number;
}

export interface Sort {
  field: string;
  dir: 'asc' | 'desc';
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
  list(type: string, filters?: Filter[], sort?: Sort, limit?: number): EntityRecord[];
  metric(name: string, type: string, id: string): MetricResult;
  aggregate(type: string, measure: string, agg: 'sum' | 'count' | 'avg', filters: Filter[], segmentBy?: string): BreakdownRow[];
}

export const REINSURER_BY_TREATY: Record<string, string> = {
  'tor-qs-2025': 'Torgus Re',
  'art-qs-2025': 'ART',
  'allianz-qs-2025': 'Allianz',
};

/** '€1,240,000' → 1240000; '0' → 0. Currency symbol kept separately. */
function parseMoney(s: string): number {
  const n = Number(s.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function currencyOf(s: string): string {
  const m = s.match(/^[^\d-]+/);
  return m ? m[0] : '';
}

function treatyRecord(t: TreatyObject): EntityRecord {
  return {
    type: 'treaty',
    id: t.id,
    title: t.label,
    values: {
      id: t.id,
      reinsurer: REINSURER_BY_TREATY[t.id] ?? '',
      label: t.label,
      period: t.period,
      settlement: t.settlement,
      signedLineBlended: t.signedLineBlended,
      openSections: t.sections.filter((s) => s.status === 'Open').length,
    },
  };
}

function sectionRecords(): EntityRecord[] {
  return Object.values(TREATIES).flatMap((t) =>
    t.sections.map((s) => ({
      type: 'section',
      id: `${t.id}/${s.section}`,
      title: `${REINSURER_BY_TREATY[t.id] ?? t.label} · ${s.section.replace(' - ', ' – ')}`,
      values: {
        reinsurer: REINSURER_BY_TREATY[t.id] ?? '',
        treatyId: t.id,
        section: s.section,
        status: s.status,
        itd: parseMoney(s.itd),
        previous: parseMoney(s.previous),
        due: parseMoney(s.due),
        currency: currencyOf(s.itd),
      },
    })),
  );
}

function allRecords(type: string): EntityRecord[] {
  switch (type) {
    case 'issue':
      return ATTENTION.map((a) => ({
        type,
        id: a.id,
        title: a.title,
        values: { id: a.id, kind: a.kind, title: a.title, detail: a.detail, treatyId: a.objectId ?? '' },
      }));
    case 'treaty':
      return Object.values(TREATIES).map(treatyRecord);
    case 'section':
      return sectionRecords();
    case 'policy':
      return POLICIES.map((p) => ({ type, id: p.policyNumber, title: p.insured, values: { ...p } }));
    default:
      entityType(type);
      return [];
  }
}

function matches(rec: EntityRecord, filter: Filter, field: EntityField): boolean {
  const raw = rec.values[filter.field];
  if (raw === undefined) return false;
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
  switch (filter.op) {
    case 'contains': return a.includes(b);
    case '!=': return a !== b;
    // ISO dates and plain strings compare lexically.
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    default: return a === b;
  }
}

export function formatValue(
  type: string,
  key: string,
  value: string | number | undefined,
  rec?: EntityRecord,
  opts: { compact?: boolean } = {},
): string {
  if (value === undefined || value === '') return '—';
  const field = entityType(type).fields.find((x) => x.key === key);
  const format = field?.format ?? 'text';
  if (format === 'usd' || format === 'money') {
    const n = Number(value);
    if (n === 0) return '—';
    const sym = format === 'usd' ? '$' : String(rec?.values.currency ?? '');
    if (opts.compact) return shortMoney(sym, n);
    return `${sym}${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  if (format === 'date') {
    const d = new Date(`${value}T00:00:00Z`);
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }
  if (format === 'pct') return `${Number(value).toFixed(1)}%`;
  return String(value);
}

function shortMoney(sym: string, n: number): string {
  if (n >= 1_000_000) return `${sym}${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 1_000) return `${sym}${(n / 1_000).toFixed(0)}K`;
  return `${sym}${n}`;
}

export const dataSource: DataSource = {
  get(type, id) {
    return allRecords(type).find((r) => r.id === id) ?? null;
  },

  list(type, filters = [], sort, limit) {
    const fields = filters.map((fl) => entityField(type, fl.field));
    let rows = allRecords(type).filter((r) => filters.every((fl, i) => matches(r, fl, fields[i]!)));
    if (sort) {
      entityField(type, sort.field);
      const dir = sort.dir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        const x = a.values[sort.field] ?? '';
        const y = b.values[sort.field] ?? '';
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
      });
    }
    return limit ? rows.slice(0, limit) : rows;
  },

  metric(name, type, id) {
    const rec = this.get(type, id);
    if (!rec) throw new Error(`No ${type} "${id}".`);
    if (name === 'residual_share' && type === 'section') {
      const sym = String(rec.values.currency);
      const due = Number(rec.values.due);
      const itd = Number(rec.values.itd);
      const share = itd ? `${((due / itd) * 100).toFixed(1)}%` : '—';
      return {
        label: 'Residual / ITD',
        value: share,
        calc: residualCalc(shortMoney(sym, due), shortMoney(sym, itd), share),
      };
    }
    if (name === 'rate_on_line' && type === 'policy') {
      const gwp = Number(rec.values.gwp);
      const limit = Number(rec.values.limit);
      const rol = `${((gwp / limit) * 100).toFixed(2)}%`;
      return {
        label: 'Rate on line',
        value: rol,
        calc: {
          type: 'calculation',
          parts: [
            { kind: 'term', label: 'GWP', value: shortMoney('$', gwp), role: 'input' },
            { kind: 'op', symbol: '÷' },
            { kind: 'term', label: 'Limit', value: shortMoney('$', limit), role: 'input' },
            { kind: 'op', symbol: '=' },
            { kind: 'term', label: 'Rate on line', value: rol, role: 'output' },
          ],
        },
      };
    }
    throw new Error(`Metric "${name}" is not available for ${type}. Available: residual_share (section), rate_on_line (policy).`);
  },

  aggregate(type, measure, agg, filters, segmentBy) {
    if (agg !== 'count') {
      const m = entityField(type, measure);
      if (m.role !== 'measure') throw new Error(`"${measure}" is not a measure on ${type}.`);
    }
    if (segmentBy) entityField(type, segmentBy);
    const rows = this.list(type, filters);
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      const key = segmentBy ? String(r.values[segmentBy] ?? '—') : 'All';
      const list = groups.get(key) ?? [];
      list.push(agg === 'count' ? 1 : Number(r.values[measure] ?? 0));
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
