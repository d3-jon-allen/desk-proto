/**
 * Model view — renders each value as the object-model slot it comes from
 * instead of sample data, using the diagram's field categories:
 *   identity · type · stage · status · attribute · measure · relationship
 *
 *   "WAQS 2025 · Torgus Re"   → [contract] · [reinsurer]
 *   "Settlement: Funds withheld" → Settlement: [attribute]
 *   ITD / Previously reported → [measure]
 *
 * Templates call ph() / phField() when `modelView.on`; labels stay as they are.
 */

import { esc } from '../util.ts';
import type { ViewId } from '../schema.ts';
import { entityType, resolveFieldPath, type EntityField } from './entity.ts';

export type ModelCategory = 'identity' | 'type' | 'stage' | 'status' | 'attribute' | 'measure' | 'relationship';

export const MODEL_CATEGORIES: ModelCategory[] = ['identity', 'type', 'stage', 'status', 'attribute', 'measure', 'relationship'];

let on = false;
export const modelView = {
  get on(): boolean {
    return on;
  },
  set(value: boolean): void {
    on = value;
  },
};

/** Fields whose category isn't implied by role (type.key → category), per the object-model diagram. */
const OVERRIDES: Record<string, ModelCategory> = {
  'contract.period': 'attribute',
  'section.name': 'identity',
  'carrier.code': 'identity',
  'contract.type': 'type',
  'contract.status': 'status',
  'treaty.status': 'status',
  'statement.period': 'identity',
  'statement.stage': 'stage',
  'statement.latest': 'status',
  'transaction.type': 'type',
  'transaction.status': 'status',
  'statement-line.tieOut': 'status',
  'policy.status': 'status',
  'policy.premiumType': 'type',
  'policy.renewalOutcome': 'status',
  'claim.status': 'status',
  'referral.state': 'stage',
  'referral.referralType': 'type',
  'issue.kind': 'type',
};

export function categoryOf(type: string, field: EntityField): ModelCategory {
  const o = OVERRIDES[`${type}.${field.key}`];
  if (o) return o;
  if (field.link) return 'relationship';
  if (field.role === 'id') return 'identity';
  if (field.role === 'measure') return 'measure';
  return 'attribute';
}

/** Page copy that isn't data: field labels, column headers, one-line summaries. */
export type UiSlot = 'label' | 'header' | 'summary' | 'filter';
export const UI_SLOTS: UiSlot[] = ['label', 'header', 'summary', 'filter'];

/** A copy chip ("[label]"); `title` keeps the real text on hover. */
export function ui(kind: UiSlot, title?: string): string {
  return `<span class="ph ph-ui" title="${esc(title ? `${kind}: ${title}` : kind)}">[${kind}]</span>`;
}

/** Model view of a table's filter bar: a few [filter] chips, whatever filters the tab has. */
export function filterBarSlots(count = 3): string {
  return `<div class="table-toolbar">${Array.from({ length: count }, () => `<span class="filter-slot">${ui('filter', 'a facet, section focus or threshold')}</span>`).join('')}</div>`;
}

/**
 * Model view of a table body: always five rows. Rows are all slots, so the shape is the
 * point: cut longer tables, and repeat the last row (minus focus emphasis) to fill shorter ones.
 * An empty-state row stays as it is.
 */
export function modelRows(body: string, _colspan: number): string {
  if (!on) return body;
  const rows = body.match(/<tr[\s\S]*?<\/tr>/g) ?? [];
  if (rows.length === 0 || body.includes('empty-cell')) return body;
  if (rows.length >= 5) return rows.slice(0, 5).join('');
  const filler = rows[rows.length - 1]!.replace(/\b(is-active|is-focus|is-selected|agent-touched|em)\b/g, '');
  return [...rows, ...Array.from({ length: 5 - rows.length }, () => filler)].join('');
}

/** A field label: the text itself, or [label] in model view. */
export function labelSlot(text: string): string {
  return modelView.on ? ui('label', text) : esc(text);
}

/** A column header: the text itself, or [header] in model view. */
export function headerSlot(text: string): string {
  return modelView.on ? ui('header', text) : esc(text);
}

/** A placeholder chip. `text` is what shows inside the brackets; `title` explains it on hover. */
export function ph(category: ModelCategory, text: string = category, title?: string): string {
  return `<span class="ph ph-${category}" title="${esc(title ?? category)}">[${esc(text)}]</span>`;
}

/**
 * Placeholder for one field of an entity type (paths allowed). Identity reads as the field
 * ("[contract]", "[contract year]"); relationships name their target ("[→ carrier]");
 * everything else shows its category ("[measure]").
 */
export function phField(type: string, path: string): string {
  let resolved;
  try {
    resolved = resolveFieldPath(type, path);
  } catch {
    // A computed display title (not a declared field) still names the object itself.
    const t = entityType(type);
    if (path === t.titleField) return ph('identity', 'identity', `${t.label} · title · identity`);
    return ph('attribute');
  }
  const { field, type: ownerType } = resolved;
  const owner = entityType(ownerType);
  const cat = categoryOf(ownerType, field);
  const title = `${owner.label} · ${field.label} · ${cat}${field.derived ? ' (computed)' : ''}`;
  if (cat === 'relationship') return ph(cat, `→ ${entityType(field.link!).label.toLowerCase()}`, title);
  return ph(cat, cat, title);
}

/** Case-tab column → the canonical field it shows (entity type, field path), for model view. */
export const CASE_TAB_SLOTS: Record<ViewId, Record<string, [string, string]>> = {
  sections: {
    section: ['section', 'name'],
    status: ['statement-line', 'tieOut'],
    itd: ['statement-line', 'itd'],
    previous: ['statement-line', 'previous'],
    due: ['statement-line', 'due'],
  },
  'signed-lines': {
    section: ['section', 'name'],
    entity: ['section', 'carrier'],
    line: ['participation', 'share'],
    commType: ['section', 'commissionType'],
    commRate: ['section', 'cedingCommissionRate'],
    fwMargin: ['participation', 'fundsWithheldRate'],
    fet: ['section', 'fetRate'],
    brokerage: ['contract', 'brokerageRate'],
    asic: ['section', 'carrier'],
    anic: ['section', 'carrier'],
    aiel: ['section', 'carrier'],
    aiuk: ['section', 'carrier'],
    aicc: ['section', 'carrier'],
  },
  contracts: {
    reinsured: ['section', 'carrier'],
    section: ['section', 'name'],
    currency: ['contract', 'settlementCurrency'],
    signedLine: ['participation', 'share'],
    subjectPremium: ['participation', 'subjectPremium'],
    cedingCommission: ['participation', 'cedingCommission'],
    lossRatio: ['section', 'lossRatio'],
  },
  statements: {
    code: ['transaction', 'code'],
    type: ['transaction', 'type'],
    section: ['transaction', 'section'],
    currency: ['transaction', 'currency'],
    date: ['transaction', 'date'],
    premiumBasis: ['transaction', 'premiumBasis'],
    amount: ['transaction', 'amount'],
    status: ['transaction', 'status'],
  },
};

/**
 * Case tabs are collections reached from the statement. A child entity belongs to it
 * (no statement, no line); a related entity exists on its own and is reached by a join.
 */
const CASE_TAB_ENTITY: Record<ViewId, { kind: 'child' | 'related'; path: string }> = {
  sections: { kind: 'child', path: 'Statement → Statement lines' },
  statements: { kind: 'child', path: 'Statement → Transactions' },
  'signed-lines': { kind: 'related', path: 'Statement → Contract → Sections' },
  contracts: { kind: 'related', path: 'Statement → Reinsurer + Contract → Participations' },
};

/** A case tab's label: the text itself, or [child entity] / [related entity] in model view. */
export function tabSlot(view: string, label: string): string {
  if (!modelView.on) return esc(label);
  const t = CASE_TAB_ENTITY[view as ViewId];
  if (!t) return ui('label', label);
  return ph('relationship', `${t.kind} entity`, `${t.path} · ${t.kind} entity · tab: ${label}`);
}

/** A case-tab cell: its value, or in model view the slot it comes from. */
export function caseSlot(view: ViewId, key: string, html: string): string {
  if (!modelView.on) return html;
  const slot = CASE_TAB_SLOTS[view]?.[key];
  return slot ? phField(slot[0], slot[1]) : ph('attribute');
}

/** Legend strip shown above the desk while model view is on. */
export function renderModelLegend(): string {
  return `<div class="model-legend" role="note" aria-label="Model view legend">
    ${MODEL_CATEGORIES.map((c) => ph(c, c, `Field category: ${c}`)).join('')}
    ${ph('relationship', 'child entity', 'Tab: entities the object contains')}${ph('relationship', 'related entity', 'Tab: entities reached by a join')}
  </div>`;
}
