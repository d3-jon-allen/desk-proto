/**
 * Generic templates — object-detail shell, list and aggregate widgets.
 * Zones follow ac-exploration's ObjectDetailShell: breadcrumb, context band
 * of label/value items, body, plus a "Connected" strip from the join graph.
 * Every value comes from the data source.
 */

import type { ListDeskObject, RecordDeskObject, WidgetDeskObject } from '../desk.ts';
import { renderCalculationBlock } from '../insight-render.ts';
import type { CalculationBlock } from '../insight.ts';
import { esc } from '../util.ts';
import { dataSource, formatValue, type EntityRecord, type Filter, type Related } from './datasource.ts';
import { entityType, resolveFieldPath } from './entity.ts';
import { renderPremiumBands, renderRetention, renderTrend } from './charts.ts';
import { monthLabel, premiumBands, retention, trend, windowOf, type TrendMeasure } from './ledger.ts';
import { headerSlot, labelSlot, modelRows, modelView, ph, phField } from './model-view.ts';
import { ACTIVE_SCOPE } from './scope.ts';

/** A calculation with each value replaced by its slot ("[measure]"), labels kept. */
export function slotCalc(calc: CalculationBlock): CalculationBlock {
  return { ...calc, parts: calc.parts.map((p) => (p.kind === 'term' ? { ...p, value: '[measure]' } : p)) };
}

/** Lists page at this many rows. */
export const LIST_PAGE_SIZE = 20;

export interface TemplateOptions {
  flash?: boolean;
}

function removeBtn(id: string): string {
  return `<button type="button" class="icon-btn" data-action="request-remove" data-table-id="${esc(id)}" aria-label="Remove panel">✕</button>`;
}

function pathLabel(type: string, path: string): string {
  try {
    const { hops, field } = resolveFieldPath(type, path);
    return [...hops.map((h) => h.field.label), field.label].join(' · ');
  } catch {
    return path;
  }
}

/** Display a value at a field path, keeping the record that owns the final field for currency. */
function cell(rec: EntityRecord, path: string, compact = false): string {
  return formatValue(rec.type, path, dataSource.value(rec, path), rec, { compact });
}

/** A link value renders as a button that opens its target entity. */
function linkedValue(rec: EntityRecord, path: string, compact = false): string {
  const text = esc(cell(rec, path, compact));
  let field;
  try {
    field = resolveFieldPath(rec.type, path).field;
  } catch {
    return text;
  }
  const id = dataSource.value(rec, path);
  if (!field.link || id === undefined || id === '') return text;
  return `<button type="button" class="link-value" data-entity-open="${esc(field.link)}" data-entity-id="${esc(String(id))}">${text}</button>`;
}

function filterLabel(type: string, fl: Filter): string {
  const value = formatValue(type, fl.field, fl.value);
  const label = pathLabel(type, fl.field);
  return fl.op === '=' ? `${label}: ${value}` : `${label} ${fl.op} ${value}`;
}

function relatedLabel(related: Related | undefined): string {
  if (!related) return '';
  const rec = dataSource.get(related.type, related.id);
  return `<span class="pill pill--related">Joined to ${esc(entityType(related.type).label.toLowerCase())}: ${esc(rec?.title ?? related.id)}</span>`;
}

function renderConnected(rec: EntityRecord): string {
  const chips = ACTIVE_SCOPE.entityTypes
    .filter((t) => t !== rec.type && t !== 'issue')
    .map((t) => {
      try {
        const r = dataSource.related(rec.type, rec.id, t);
        return r.records.length ? { t, n: r.records.length, via: r.path } : null;
      } catch {
        return null;
      }
    })
    .filter((x): x is { t: string; n: number; via: string } => !!x)
    .map(
      (x) =>
        `<button type="button" class="connected-chip" data-related-list="${esc(x.t)}" data-related-type="${esc(rec.type)}" data-related-id="${esc(rec.id)}" title="${esc(x.via)}">
          <span>${esc(entityType(x.t).plural)}</span><span class="connected-count num">${modelView.on ? '→' : x.n}</span>
        </button>`,
    )
    .join('');
  return chips ? `<div class="connected"><span class="context-label">Connected</span><div class="connected-chips">${chips}</div></div>` : '';
}

export function renderRecord(obj: RecordDeskObject, opts: TemplateOptions = {}): string {
  const type = entityType(obj.entityType);
  const rec = dataSource.get(obj.entityType, obj.entityId);
  if (!rec) {
    return `<section class="section-object"><p class="residual">No ${esc(type.label.toLowerCase())} “${esc(obj.entityId)}”.</p></section>`;
  }
  const context = (type.contextFields ?? [])
    .map((k) => {
      const field = type.fields.find((x) => x.key === k)!;
      return `<div class="context-item${obj.highlight === k ? ' is-highlight' : ''}">
        <span class="context-label">${labelSlot(field.label)}</span>
        <span class="context-value">${modelView.on ? phField(type.id, k) : linkedValue(rec, k)}</span>
      </div>`;
    })
    .join('');
  const kv = type.fields
    .filter((x) => !(type.contextFields ?? []).includes(x.key) && x.key !== type.titleField && x.key !== 'id')
    .map(
      (x) => `<div class="kv${obj.highlight === x.key ? ' is-highlight' : ''}" data-field="${esc(x.key)}">
        <dt>${labelSlot(x.label)}</dt>
        <dd class="${x.role === 'measure' ? 'num' : ''}">${modelView.on ? phField(type.id, x.key) : linkedValue(rec, x.key)}</dd>
      </div>`,
    )
    .join('');
  return `<section class="section-object record-object${opts.flash ? ' agent-touched' : ''}" data-table-id="${esc(obj.id)}">
    <div class="section-object-head">
      <div>
        <div class="record-crumb">${esc(type.plural)} / ${modelView.on ? ph('identity', `${type.label.toLowerCase()} id`, `${type.label} · id · identity`) : esc(rec.id)}</div>
        <h3>${modelView.on ? phField(type.id, type.titleField) : esc(rec.title)}</h3>
      </div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>
    ${context ? `<div class="context-band">${context}</div>` : ''}
    <dl class="kv-grid">${kv}</dl>
    ${renderConnected(rec)}
  </section>`;
}

export function renderList(obj: ListDeskObject, opts: TemplateOptions = {}): string {
  const type = entityType(obj.entityType);
  const all = dataSource.list(obj.entityType, obj.filters, obj.sort, undefined, obj.related);
  const shown = obj.limit ? all.slice(0, obj.limit) : all;
  const pages = Math.max(1, Math.ceil(shown.length / LIST_PAGE_SIZE));
  const page = Math.min(Math.max(obj.page ?? 0, 0), pages - 1);
  const rows = shown.slice(page * LIST_PAGE_SIZE, (page + 1) * LIST_PAGE_SIZE);
  const cols = type.listColumns.map((path) => {
    const { field } = resolveFieldPath(type.id, path);
    return { path, label: path.includes('.') ? pathLabel(type.id, path).split(' · ').pop()! : field.label, measure: field.role === 'measure' };
  });
  const chips =
    relatedLabel(obj.related) + obj.filters.map((fl) => `<span class="pill">${esc(filterLabel(type.id, fl))}</span>`).join('');
  const sortNote = obj.sort
    ? `<span class="pill">Sorted by ${esc(pathLabel(type.id, obj.sort.field))} ${obj.sort.dir === 'desc' ? '↓' : '↑'}</span>`
    : '';
  const body =
    rows.length === 0
      ? `<tr><td colspan="${cols.length}" class="empty-cell">No ${esc(type.plural.toLowerCase())} match these filters.</td></tr>`
      : rows
          .map(
            (r) => `<tr class="is-clickable" data-entity-open="${esc(type.id)}" data-entity-id="${esc(r.id)}">
        ${cols
          .map((c) => `<td${c.measure ? ' class="num"' : ''}><span class="cell-text">${modelView.on ? phField(type.id, c.path) : esc(cell(r, c.path, true))}</span></td>`)
          .join('')}
      </tr>`,
          )
          .join('');
  return `<section class="display-object${opts.flash ? ' agent-touched' : ''}" data-table-id="${esc(obj.id)}">
    <div class="display-head">
      <div>
        <h3>${esc(type.plural)} <span class="list-count">${obj.limit && all.length > shown.length ? `${shown.length} of ${all.length}` : shown.length}</span></h3>
        ${chips || sortNote ? `<div class="pills">${chips}${sortNote}</div>` : ''}
      </div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.measure ? ' class="num"' : ''}>${headerSlot(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${modelRows(body, cols.length)}</tbody>
      </table>
    </div>
    ${
      pages > 1 && !modelView.on
        ? `<div class="list-pager">
      <span class="list-pager-range num">${page * LIST_PAGE_SIZE + 1}–${page * LIST_PAGE_SIZE + rows.length} of ${shown.length}</span>
      <button type="button" class="btn btn-outline" data-list-page="${esc(obj.id)}" data-page="${page - 1}" ${page === 0 ? 'disabled' : ''} aria-label="Previous page">Previous</button>
      <button type="button" class="btn btn-outline" data-list-page="${esc(obj.id)}" data-page="${page + 1}" ${page >= pages - 1 ? 'disabled' : ''} aria-label="Next page">Next</button>
    </div>`
        : ''
    }
  </section>`;
}

function fmtAgg(type: string, measure: string | undefined, agg: string, n: number): string {
  if (agg === 'count' || !measure) return Math.round(n).toLocaleString('en-US');
  if (agg === 'avg' && resolveFieldPath(type, measure).field.format === 'pct') return formatValue(type, measure, n);
  return formatValue(type, measure, Math.round(n), undefined, { compact: true });
}

export function renderWidget(obj: WidgetDeskObject, opts: TemplateOptions = {}): string {
  const flash = opts.flash ? ' agent-touched' : '';
  const pills = relatedLabel(obj.related) + (obj.filters ?? []).map((fl) => `<span class="pill">${esc(filterLabel(obj.entityType, fl))}</span>`).join('');
  const head = `<div class="display-head">
      <div><h3>${esc(obj.title)}</h3>${pills ? `<div class="pills">${pills}</div>` : ''}</div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>`;

  if (obj.widget === 'trend' || obj.widget === 'retention' || obj.widget === 'distribution') {
    const scope = { filters: obj.filters ?? [], related: obj.related, from: obj.from, to: obj.to };
    const months = windowOf(scope);
    const span = `${monthLabel(months[0]!, true)} – ${monthLabel(months[months.length - 1]!, true)}`;
    let chart: string;
    let note: string;
    if (obj.widget === 'trend') {
      chart = renderTrend(trend(obj.measure as TrendMeasure, { ...scope, segmentBy: obj.segmentBy, cumulative: obj.cumulative }), obj.title);
      note = `${span} · ${obj.cumulative ? 'cumulative' : 'by month'}`;
    } else if (obj.widget === 'retention') {
      chart = renderRetention(retention(scope), obj.title);
      note = `${span} · new and retained by inception month, lost at expiry`;
    } else {
      const { asOf, bands } = premiumBands(scope);
      chart = renderPremiumBands(bands, obj.bandMetric ?? 'pct_gwp', obj.title);
      note = `Policies in force at end of ${monthLabel(asOf, true)}, by GWP per policy`;
    }
    // Model view: say what the chart plots, as slots, above the (real-data) chart.
    const modelNote =
      obj.widget === 'trend'
        ? `${ph('measure', obj.measure ?? 'measure')} per ${ph('attribute', 'month')}${obj.segmentBy ? ` split by ${phField('policy', obj.segmentBy)}` : ''} · summed over ${ph('identity', 'policy')}${obj.related ? ` joined to ${ph('relationship', `→ ${entityType(obj.related.type).label.toLowerCase()}`)}` : ''}`
        : obj.widget === 'retention'
          ? `${phField('policy', 'gwp')} by ${phField('policy', 'premiumType')} and ${phField('policy', 'renewalOutcome')} per ${ph('attribute', 'month')}`
          : `${phField('policy', 'gwp')} share per ${ph('attribute', 'premium band')} over in-force ${ph('identity', 'policy')}`;
    return `<section class="display-object widget-object chart-object${flash}" data-table-id="${esc(obj.id)}">
      ${head}
      <p class="chart-note">${modelView.on ? modelNote : esc(note)}</p>
      ${chart}
    </section>`;
  }

  if (obj.widget === 'calculation') {
    const m = dataSource.metric(obj.metric!, obj.entityType, obj.entityId!);
    return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
      ${head}
      <div class="chat-calc-chip widget-calc">${renderCalculationBlock(modelView.on ? slotCalc(m.calc) : m.calc, { compact: true })}</div>
    </section>`;
  }

  const agg = obj.agg ?? 'sum';
  const rows = dataSource.aggregate(
    obj.entityType,
    obj.measure ?? '',
    agg,
    obj.filters ?? [],
    obj.widget === 'breakdown' ? obj.segmentBy : undefined,
    obj.related,
  );

  if (obj.widget === 'kpi') {
    const total = agg === 'avg' && rows[0] ? rows[0].value : rows.reduce((s, r) => s + r.value, 0);
    return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
      ${head}
      <div class="kpi-value num">${modelView.on ? (obj.measure ? phField(obj.entityType, obj.measure) : ph('measure', 'count')) : esc(fmtAgg(obj.entityType, obj.measure, agg, total))}</div>
    </section>`;
  }

  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  const bars = rows
    .map(
      (r) => `<div class="bar-row">
        <span class="bar-label" title="${esc(r.label)}">${modelView.on && obj.segmentBy ? phField(obj.entityType, obj.segmentBy) : esc(r.label)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${((Math.abs(r.value) / max) * 100).toFixed(1)}%"></span></span>
        <span class="bar-value num">${modelView.on ? (obj.measure ? phField(obj.entityType, obj.measure) : ph('measure', 'count')) : esc(fmtAgg(obj.entityType, obj.measure, agg, r.value))}</span>
      </div>`,
    )
    .join('');
  return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
    ${head}
    <div class="bar-list">${bars || '<p class="empty-cell">Nothing to show.</p>'}</div>
  </section>`;
}
