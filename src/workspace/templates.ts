/**
 * Generic templates — object-detail shell, list and aggregate widgets.
 * Zones follow ac-exploration's ObjectDetailShell: breadcrumb, context band
 * of label/value items, actions, body. Every value comes from the data source.
 */

import type { ListDeskObject, RecordDeskObject, WidgetDeskObject } from '../desk.ts';
import { renderCalculationBlock } from '../insight-render.ts';
import { esc } from '../util.ts';
import { dataSource, formatValue, type Filter } from './datasource.ts';
import { entityType } from './entity.ts';

export interface TemplateOptions {
  flash?: boolean;
}

function removeBtn(id: string): string {
  return `<button type="button" class="icon-btn" data-action="request-remove" data-table-id="${esc(id)}" aria-label="Remove panel">✕</button>`;
}

function filterLabel(type: string, fl: Filter): string {
  const field = entityType(type).fields.find((x) => x.key === fl.field);
  const label = field?.label ?? fl.field;
  const value = formatValue(type, fl.field, fl.value);
  return fl.op === '=' ? `${label}: ${value}` : `${label} ${fl.op} ${value}`;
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
        <span class="context-label">${esc(field.label)}</span>
        <span class="context-value">${esc(formatValue(type.id, k, rec.values[k], rec))}</span>
      </div>`;
    })
    .join('');
  const kv = type.fields
    .filter((x) => !(type.contextFields ?? []).includes(x.key) && x.key !== type.titleField)
    .map(
      (x) => `<div class="kv${obj.highlight === x.key ? ' is-highlight' : ''}" data-field="${esc(x.key)}">
        <dt>${esc(x.label)}</dt>
        <dd class="${x.role === 'measure' ? 'num' : ''}">${esc(formatValue(type.id, x.key, rec.values[x.key], rec))}</dd>
      </div>`,
    )
    .join('');
  return `<section class="section-object record-object${opts.flash ? ' agent-touched' : ''}" data-table-id="${esc(obj.id)}">
    <div class="section-object-head">
      <div>
        <div class="record-crumb">${esc(type.plural)} / ${esc(rec.id)}</div>
        <h3>${esc(rec.title)}</h3>
      </div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>
    ${context ? `<div class="context-band">${context}</div>` : ''}
    <dl class="kv-grid">${kv}</dl>
  </section>`;
}

const LIST_COLUMNS: Record<string, string[]> = {
  policy: ['policyNumber', 'insured', 'lob', 'status', 'expiry', 'gwp', 'limit'],
  section: ['reinsurer', 'section', 'status', 'itd', 'due'],
  treaty: ['reinsurer', 'label', 'period', 'openSections'],
  issue: ['kind', 'title', 'detail'],
};

export function renderList(obj: ListDeskObject, opts: TemplateOptions = {}): string {
  const type = entityType(obj.entityType);
  const rows = dataSource.list(obj.entityType, obj.filters, obj.sort);
  const keys = LIST_COLUMNS[type.id] ?? type.fields.slice(0, 6).map((x) => x.key);
  const cols = keys.map((k) => type.fields.find((x) => x.key === k)!).filter(Boolean);
  const chips = obj.filters
    .map((fl) => `<span class="pill">${esc(filterLabel(type.id, fl))}</span>`)
    .join('');
  const sortNote = obj.sort
    ? `<span class="pill">Sorted by ${esc(type.fields.find((x) => x.key === obj.sort!.field)?.label ?? obj.sort.field)} ${obj.sort.dir === 'desc' ? '↓' : '↑'}</span>`
    : '';
  const body =
    rows.length === 0
      ? `<tr><td colspan="${cols.length}" class="empty-cell">No ${esc(type.plural.toLowerCase())} match these filters.</td></tr>`
      : rows
          .map(
            (r) => `<tr class="is-clickable" data-entity-open="${esc(type.id)}" data-entity-id="${esc(r.id)}">
        ${cols
          .map(
            (c) =>
              `<td${c.role === 'measure' ? ' class="num"' : ''}><span class="cell-text">${esc(formatValue(type.id, c.key, r.values[c.key], r, { compact: true }))}</span></td>`,
          )
          .join('')}
      </tr>`,
          )
          .join('');
  return `<section class="display-object${opts.flash ? ' agent-touched' : ''}" data-table-id="${esc(obj.id)}">
    <div class="display-head">
      <div>
        <h3>${esc(type.plural)} <span class="list-count">${rows.length}</span></h3>
        ${chips || sortNote ? `<div class="pills">${chips}${sortNote}</div>` : ''}
      </div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.role === 'measure' ? ' class="num"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  </section>`;
}

function fmtAgg(type: string, measure: string | undefined, agg: string, n: number): string {
  if (agg === 'count' || !measure) return Math.round(n).toLocaleString('en-US');
  return formatValue(type, measure, Math.round(n), undefined, { compact: true });
}

export function renderWidget(obj: WidgetDeskObject, opts: TemplateOptions = {}): string {
  const flash = opts.flash ? ' agent-touched' : '';
  const head = `<div class="display-head">
      <div><h3>${esc(obj.title)}</h3>${
        obj.filters?.length
          ? `<div class="pills">${obj.filters.map((fl) => `<span class="pill">${esc(filterLabel(obj.entityType, fl))}</span>`).join('')}</div>`
          : ''
      }</div>
      <div class="display-head-actions">${removeBtn(obj.id)}</div>
    </div>`;

  if (obj.widget === 'calculation') {
    const m = dataSource.metric(obj.metric!, obj.entityType, obj.entityId!);
    return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
      ${head}
      ${renderCalculationBlock(m.calc)}
    </section>`;
  }

  const agg = obj.agg ?? 'sum';
  const rows = dataSource.aggregate(obj.entityType, obj.measure ?? '', agg, obj.filters ?? [], obj.widget === 'breakdown' ? obj.segmentBy : undefined);

  if (obj.widget === 'kpi') {
    const total = rows.reduce((s, r) => s + r.value, 0);
    return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
      ${head}
      <div class="kpi-value num">${esc(fmtAgg(obj.entityType, obj.measure, agg, total))}</div>
    </section>`;
  }

  const max = Math.max(...rows.map((r) => r.value), 1);
  const bars = rows
    .map(
      (r) => `<div class="bar-row">
        <span class="bar-label">${esc(r.label)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${((r.value / max) * 100).toFixed(1)}%"></span></span>
        <span class="bar-value num">${esc(fmtAgg(obj.entityType, obj.measure, agg, r.value))}</span>
      </div>`,
    )
    .join('');
  return `<section class="display-object widget-object${flash}" data-table-id="${esc(obj.id)}">
    ${head}
    <div class="bar-list">${bars || '<p class="empty-cell">Nothing to show.</p>'}</div>
  </section>`;
}
