/**
 * Generic agent tools, generated from the active scope. Tool schemas carry
 * the scope's entity types, widget kinds and metrics as enums; the tools
 * call WorkspaceOps (implemented by the desk) and the data source.
 */

import type { MessagePart } from '../message.ts';
import { dataSource, formatValue, type EntityRecord, type Filter, type FilterOp, type Related, type Sort } from '../workspace/datasource.ts';
import { entityType } from '../workspace/entity.ts';
import type { ArrangeChanges, Placement } from '../workspace/layout.ts';
import type { Scope, WidgetKind } from '../workspace/scope.ts';
import type { SampleTool } from './claude.ts';

export interface WidgetConfigInput {
  entity_type?: string;
  entity_id?: string;
  view?: string;
  metric?: string;
  measure?: string;
  agg?: 'sum' | 'count' | 'avg';
  segment_by?: string;
  filters?: Filter[];
  related?: Related;
  title?: string;
  placement?: 'desk' | 'chat';
  /** Where the panel goes on the desk grid. */
  layout?: Placement;
  /** trend / retention / distribution */
  from?: string;
  to?: string;
  cumulative?: boolean;
  band_metric?: 'pct_gwp' | 'gwp' | 'count';
}

/** What the desk can do — the agent's action space is the user's. */
export interface WorkspaceOps {
  deskState(): unknown;
  showEntity(type: string, id: string, placement?: Placement): string;
  showField(type: string, id: string, field: string): string;
  listEntities(type: string, filters: Filter[], sort?: Sort, related?: Related, limit?: number, placement?: Placement): string;
  addWidget(kind: WidgetKind, config: WidgetConfigInput, chatParts: MessagePart[]): string;
  setFilter(field: string, op: FilterOp | 'clear', value?: string | number): string;
  draftMessage(body: string): string;
  nextIssue(): string;
  arrangeDesk(changes: ArrangeChanges): string;
  removePanel(panel: string): string;
}

const FILTER_OPS: FilterOp[] = ['=', '!=', '>', '>=', '<', '<=', 'contains'];

function requireType(scope: Scope, type: unknown): string {
  const t = String(type ?? '');
  if (!scope.entityTypes.includes(t)) {
    throw new Error(`"${t}" is not an entity type in this scope. Use one of: ${scope.entityTypes.join(', ')}.`);
  }
  return t;
}

function toFilters(raw: unknown): Filter[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => {
    const r = x as Record<string, unknown>;
    const op = FILTER_OPS.includes(r.op as FilterOp) ? (r.op as FilterOp) : '=';
    const value = typeof r.value === 'number' ? r.value : String(r.value ?? '');
    return { field: String(r.field ?? ''), op, value };
  });
}

function toPlacement(input: Record<string, unknown>): Placement | undefined {
  const size = input.size === 's' || input.size === 'm' || input.size === 'l' ? input.size : undefined;
  const beside = input.beside ? String(input.beside) : undefined;
  const position = input.position === 'top' || input.position === 'end' ? input.position : undefined;
  return size || beside || position ? { size, beside, position } : undefined;
}

function toSort(raw: unknown): Sort | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!r.field) return undefined;
  return { field: String(r.field), dir: r.dir === 'asc' ? 'asc' : 'desc' };
}

function toRelated(scope: Scope, raw: unknown): Related | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!r.type || !r.id) return undefined;
  return { type: requireType(scope, r.type), id: String(r.id) };
}

/** Agent-readable row: id, title, raw values, and the titles behind link fields. */
function rowFor(rec: EntityRecord): Record<string, unknown> {
  const out: Record<string, unknown> = { id: rec.id, title: rec.title };
  for (const f of entityType(rec.type).fields) {
    const v = rec.values[f.key];
    if (v === undefined || v === '') continue;
    out[f.key] = v;
    if (f.link) out[`${f.key}_name`] = formatValue(rec.type, f.key, v);
  }
  return out;
}

/** Small, agent-readable result: count, first rows, and the join path when related_to was used. */
function summarize(type: string, filters: Filter[], sort?: Sort, related?: Related, limit = 15): unknown {
  const all = dataSource.list(type, filters, sort, undefined, related);
  return {
    count: all.length,
    ...(related ? { joinedVia: dataSource.related(related.type, related.id, type).path } : {}),
    rows: all.slice(0, limit).map(rowFor),
    truncated: all.length > limit,
  };
}

export function buildTools(scope: Scope, ops: WorkspaceOps, chatParts: MessagePart[]): SampleTool[] {
  const typeEnum = { type: 'string', enum: scope.entityTypes };
  const filterSchema = {
    type: 'array',
    description: 'Field filters. field is a field key or a link path like "member.region" or "treaty.reinsurer.name". Dates are ISO YYYY-MM-DD; measures are plain numbers. A link field matches its target id or name.',
    items: {
      type: 'object',
      properties: {
        field: { type: 'string' },
        op: { type: 'string', enum: FILTER_OPS },
        value: { type: 'string', description: 'Text, ISO date, or a plain number like "500000".' },
      },
      required: ['field', 'op', 'value'],
    },
  };
  const relatedSchema = {
    type: 'object',
    description: 'Only entities joined to this one entity. The join path between the two types is found automatically (e.g. policy → treaty → reinsurer).',
    properties: { type: typeEnum, id: { type: 'string' } },
    required: ['type', 'id'],
  };
  // Desk grid placement, shared by show_entity, list_entities and add_widget.
  const layoutProps = {
    size: { type: 'string', enum: ['s', 'm', 'l'], description: 's small, m half width, l full width. Omit for the default.' },
    beside: { type: 'string', description: 'Panel id (from the desk note) to sit right after and beside.' },
    position: { type: 'string', enum: ['top', 'end'] },
  };
  const sortSchema = {
    type: 'object',
    properties: { field: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } },
  };

  return [
    {
      name: 'get_desk_state',
      description: 'Returns what is on the desk now: mode (roster, focus on an issue, or browse), the open issue, and each panel with its entity type, id and view.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => ops.deskState(),
    },
    {
      name: 'get_entity',
      description:
        'Reads one entity from the data source without changing the desk: its values, the names behind its links, and how many entities of each other type are joined to it (with the join path).',
      inputSchema: { type: 'object', properties: { type: typeEnum, id: { type: 'string' } }, required: ['type', 'id'] },
      execute: (input) => {
        const type = requireType(scope, input.type);
        const rec = dataSource.get(type, String(input.id));
        if (!rec) throw new Error(`No ${type} "${String(input.id)}". Use find_entities to find ids.`);
        const connected: Record<string, { count: number; via: string }> = {};
        for (const other of scope.entityTypes) {
          if (other === type || other === 'issue') continue;
          try {
            const r = dataSource.related(type, rec.id, other);
            if (r.records.length) connected[other] = { count: r.records.length, via: r.path };
          } catch {
            /* no path */
          }
        }
        return { ...rowFor(rec), connected };
      },
    },
    {
      name: 'find_entities',
      description:
        'Looks up entities of one type with optional filters, sort and related_to, WITHOUT changing the desk. Use it to answer a question or find an id. Returns the count and the first rows.',
      inputSchema: {
        type: 'object',
        properties: { type: typeEnum, filters: filterSchema, sort: sortSchema, related_to: relatedSchema },
        required: ['type'],
      },
      execute: (input) =>
        summarize(requireType(scope, input.type), toFilters(input.filters), toSort(input.sort), toRelated(scope, input.related_to)),
    },
    {
      name: 'list_entities',
      description:
        'Shows a filtered, sorted list of one entity type on the desk, replacing any list of that type. Use it when the user asks to see, show or list entities. type "issue" with no filters returns the desk to the attention roster. Returns the count and the first rows.',
      inputSchema: {
        type: 'object',
        properties: {
          type: typeEnum,
          filters: filterSchema,
          sort: sortSchema,
          related_to: relatedSchema,
          limit: { type: 'integer', description: 'Show only the first N rows after sorting, e.g. 5 for "the five newest".' },
          ...layoutProps,
        },
        required: ['type'],
      },
      execute: (input) => {
        const type = requireType(scope, input.type);
        const limit = Number(input.limit) > 0 ? Math.floor(Number(input.limit)) : undefined;
        const filters = toFilters(input.filters);
        const sort = toSort(input.sort);
        const related = toRelated(scope, input.related_to);
        const result = summarize(type, filters, sort, related, limit ?? 15);
        ops.listEntities(type, filters, sort, related, limit, toPlacement(input));
        return result;
      },
    },
    {
      name: 'show_entity',
      description: 'Opens the detail template for one entity on the desk. Opening a treaty or section that has an issue opens that issue\'s case desk.',
      inputSchema: { type: 'object', properties: { type: typeEnum, id: { type: 'string' }, ...layoutProps }, required: ['type', 'id'] },
      execute: (input) => ops.showEntity(requireType(scope, input.type), String(input.id), toPlacement(input)),
    },
    {
      name: 'show_field',
      description: 'Opens the entity if needed and highlights one field in its detail view, e.g. a section\'s due or a policy\'s limit.',
      inputSchema: {
        type: 'object',
        properties: { type: typeEnum, id: { type: 'string' }, field: { type: 'string' } },
        required: ['type', 'id', 'field'],
      },
      execute: (input) => ops.showField(requireType(scope, input.type), String(input.id), String(input.field)),
    },
    {
      name: 'add_widget',
      description: `Adds a widget the data source fills. table: a treaty view (entity_type "treaty", entity_id, view); view sections is the context for a tie-out break. calculation: metric on entity_type + entity_id; placement "chat" attaches it to your reply. kpi: measure + agg over entity_type, with filters / related_to. breakdown: kpi plus segment_by (dimension or link path). trend: monthly policy-book series, measure gwp_written | premium_earned | policies_in_force | claims_incurred | claims_reported, optional segment_by (policy dimension or link), cumulative, from / to (YYYY-MM). retention: new / retained / lost premium by month. distribution: premium-per-policy bands, band_metric. trend, retention and distribution chart policies; filters and related_to choose which. Metrics: ${scope.metrics.map((m) => `${m.name} (${m.entityTypes.join(', ')})`).join('; ')}.`,
      inputSchema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: scope.widgets },
          entity_type: typeEnum,
          entity_id: { type: 'string' },
          view: { type: 'string', enum: ['sections', 'signed-lines', 'contracts', 'statements'] },
          metric: { type: 'string', enum: scope.metrics.map((m) => m.name) },
          measure: { type: 'string' },
          agg: { type: 'string', enum: ['sum', 'count', 'avg'] },
          segment_by: { type: 'string' },
          filters: filterSchema,
          related_to: relatedSchema,
          title: { type: 'string' },
          placement: { type: 'string', enum: ['desk', 'chat'] },
          cumulative: { type: 'boolean' },
          from: { type: 'string', description: 'First month, YYYY-MM. Default 2024-02; history starts 2023-02.' },
          to: { type: 'string', description: 'Last month, YYYY-MM (history ends 2025-01).' },
          band_metric: { type: 'string', enum: ['pct_gwp', 'gwp', 'count'] },
          ...layoutProps,
        },
        required: ['type'],
      },
      execute: (input) => {
        const kind = String(input.type) as WidgetKind;
        if (!scope.widgets.includes(kind)) throw new Error(`Widget "${kind}" is not available. Use: ${scope.widgets.join(', ')}.`);
        const cfg = { ...input, ...((input.config ?? {}) as Record<string, unknown>) };
        const config: WidgetConfigInput = {
          entity_type: cfg.entity_type ? requireType(scope, cfg.entity_type) : undefined,
          entity_id: cfg.entity_id ? String(cfg.entity_id) : undefined,
          view: cfg.view ? String(cfg.view) : undefined,
          metric: cfg.metric ? String(cfg.metric) : undefined,
          measure: cfg.measure ? String(cfg.measure) : undefined,
          agg: cfg.agg === 'count' || cfg.agg === 'avg' ? cfg.agg : cfg.agg === 'sum' ? 'sum' : undefined,
          segment_by: cfg.segment_by ? String(cfg.segment_by) : undefined,
          filters: toFilters(cfg.filters),
          related: toRelated(scope, cfg.related_to),
          title: cfg.title ? String(cfg.title) : undefined,
          placement: cfg.placement === 'chat' ? 'chat' : 'desk',
          from: cfg.from ? String(cfg.from) : undefined,
          to: cfg.to ? String(cfg.to) : undefined,
          cumulative: cfg.cumulative === true,
          layout: toPlacement(cfg),
          band_metric: cfg.band_metric === 'gwp' || cfg.band_metric === 'count' ? cfg.band_metric : cfg.band_metric === 'pct_gwp' ? 'pct_gwp' : undefined,
        };
        if (config.metric) {
          const m = scope.metrics.find((x) => x.name === config.metric);
          if (!m) throw new Error(`Unknown metric "${config.metric}".`);
          if (!config.entity_type && m.entityTypes.length === 1) config.entity_type = m.entityTypes[0];
          if (config.entity_type && !m.entityTypes.includes(config.entity_type)) {
            throw new Error(`${m.name} works on ${m.entityTypes.join(', ')}, not ${config.entity_type}.`);
          }
        }
        if (config.entity_type) entityType(config.entity_type);
        return ops.addWidget(kind, config, chatParts);
      },
    },
    {
      name: 'set_filter',
      description:
        'Operates a filter on the current view: the most recent list on the desk, or the focused treaty table. op "clear" removes the filter on that field (or all filters on a treaty table).',
      inputSchema: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          op: { type: 'string', enum: [...FILTER_OPS, 'clear'] },
          value: { type: 'string', description: 'Text, ISO date, or a plain number like "500000".' },
        },
        required: ['field', 'op'],
      },
      execute: (input) => {
        const op = input.op === 'clear' ? 'clear' : FILTER_OPS.includes(input.op as FilterOp) ? (input.op as FilterOp) : '=';
        const value = typeof input.value === 'number' ? input.value : input.value === undefined ? undefined : String(input.value);
        return ops.setFilter(String(input.field), op, value);
      },
    },
    {
      name: 'draft_message',
      description: 'Opens a message draft on the desk with the body you write, for the user to edit and send. Nothing is sent.',
      inputSchema: { type: 'object', properties: { body: { type: 'string' } }, required: ['body'] },
      execute: (input) => ops.draftMessage(String(input.body ?? '')),
    },
    {
      name: 'arrange_desk',
      description:
        'Rearranges panels already on the desk: order lists panel ids to put first, in that order (the rest keep their order after them); sizes sets s / m / l per panel. Returns every panel\'s new position.',
      inputSchema: {
        type: 'object',
        properties: {
          order: { type: 'array', items: { type: 'string' } },
          sizes: {
            type: 'array',
            items: {
              type: 'object',
              properties: { panel: { type: 'string' }, size: { type: 'string', enum: ['s', 'm', 'l'] } },
              required: ['panel', 'size'],
            },
          },
        },
      },
      execute: (input) => {
        const order = Array.isArray(input.order) ? input.order.map(String) : undefined;
        const sizes = Array.isArray(input.sizes)
          ? input.sizes
              .map((x) => x as Record<string, unknown>)
              .filter((x) => x.size === 's' || x.size === 'm' || x.size === 'l')
              .map((x) => ({ panel: String(x.panel), size: x.size as 's' | 'm' | 'l' }))
          : undefined;
        return ops.arrangeDesk({ order, sizes });
      },
    },
    {
      name: 'remove_panel',
      description: 'Removes one panel from the desk by its panel id (from the desk note).',
      inputSchema: { type: 'object', properties: { panel: { type: 'string' } }, required: ['panel'] },
      execute: (input) => ops.removePanel(String(input.panel)),
    },
    {
      name: 'next_issue',
      description: 'Parks the current issue in the drawer and opens the next one on the attention list.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => ops.nextIssue(),
    },
  ];
}
