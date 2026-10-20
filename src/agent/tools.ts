/**
 * Generic agent tools, generated from the active scope. Tool schemas carry
 * the scope's entity types, widget kinds and metrics as enums; the tools
 * call WorkspaceOps (implemented by the desk) and the data source.
 */

import type { MessagePart } from '../message.ts';
import { dataSource, type Filter, type FilterOp, type Sort } from '../workspace/datasource.ts';
import { entityType } from '../workspace/entity.ts';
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
  title?: string;
  placement?: 'desk' | 'chat';
}

/** What the desk can do — the agent's action space is the user's. */
export interface WorkspaceOps {
  deskState(): unknown;
  showEntity(type: string, id: string): string;
  showField(type: string, id: string, field: string): string;
  listEntities(type: string, filters: Filter[], sort?: Sort): string;
  addWidget(kind: WidgetKind, config: WidgetConfigInput, chatParts: MessagePart[]): string;
  setFilter(field: string, op: FilterOp | 'clear', value?: string | number): string;
  draftMessage(body: string): string;
  nextIssue(): string;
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

function toSort(raw: unknown): Sort | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!r.field) return undefined;
  return { field: String(r.field), dir: r.dir === 'asc' ? 'asc' : 'desc' };
}

/** Small, agent-readable rows: id, title and raw values. */
function summarize(type: string, filters: Filter[], sort?: Sort, limit = 15): unknown {
  const all = dataSource.list(type, filters, sort);
  return {
    count: all.length,
    rows: all.slice(0, limit).map((r) => ({ id: r.id, title: r.title, ...r.values })),
    truncated: all.length > limit,
  };
}

export function buildTools(scope: Scope, ops: WorkspaceOps, chatParts: MessagePart[]): SampleTool[] {
  const typeEnum = { type: 'string', enum: scope.entityTypes };
  const filterSchema = {
    type: 'array',
    description: 'Field filters. Dates are ISO YYYY-MM-DD; measures are plain numbers.',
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
      description: 'Reads one entity\'s values from the data source without changing the desk.',
      inputSchema: { type: 'object', properties: { type: typeEnum, id: { type: 'string' } }, required: ['type', 'id'] },
      execute: (input) => {
        const type = requireType(scope, input.type);
        const rec = dataSource.get(type, String(input.id));
        if (!rec) throw new Error(`No ${type} "${String(input.id)}". Use find_entities to find ids.`);
        return { id: rec.id, title: rec.title, ...rec.values };
      },
    },
    {
      name: 'find_entities',
      description:
        'Looks up entities of one type with optional filters and sort, WITHOUT changing the desk. Use it to answer a question or find an id. Returns the count and the first rows.',
      inputSchema: {
        type: 'object',
        properties: { type: typeEnum, filters: filterSchema, sort: sortSchema },
        required: ['type'],
      },
      execute: (input) => summarize(requireType(scope, input.type), toFilters(input.filters), toSort(input.sort)),
    },
    {
      name: 'list_entities',
      description:
        'Shows a filtered, sorted list of one entity type on the desk, replacing any list of that type. Use it when the user asks to see, show or list entities. type "issue" with no filters returns the desk to the attention roster. Returns the count and the first rows.',
      inputSchema: {
        type: 'object',
        properties: { type: typeEnum, filters: filterSchema, sort: sortSchema },
        required: ['type'],
      },
      execute: (input) => {
        const type = requireType(scope, input.type);
        const filters = toFilters(input.filters);
        const sort = toSort(input.sort);
        const result = summarize(type, filters, sort);
        ops.listEntities(type, filters, sort);
        return result;
      },
    },
    {
      name: 'show_entity',
      description: 'Opens the detail template for one entity on the desk. Opening a treaty or section that has an issue opens that issue\'s case desk.',
      inputSchema: { type: 'object', properties: { type: typeEnum, id: { type: 'string' } }, required: ['type', 'id'] },
      execute: (input) => ops.showEntity(requireType(scope, input.type), String(input.id)),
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
      description: `Adds a widget the data source fills. Types: table (a treaty view: entity_type "treaty", entity_id, view sections | signed-lines | contracts | statements); calculation (metric, entity_type, entity_id; placement "chat" attaches it to your reply instead of the desk); kpi (entity_type, measure, agg sum | count | avg, filters); breakdown (kpi plus segment_by, a dimension).`,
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
          title: { type: 'string' },
          placement: { type: 'string', enum: ['desk', 'chat'] },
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
          title: cfg.title ? String(cfg.title) : undefined,
          placement: cfg.placement === 'chat' ? 'chat' : 'desk',
        };
        if (config.metric) {
          const m = scope.metrics.find((x) => x.name === config.metric);
          if (!m) throw new Error(`Unknown metric "${config.metric}".`);
          config.entity_type ??= m.entityType;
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
      name: 'next_issue',
      description: 'Parks the current issue in the drawer and opens the next one on the attention list.',
      inputSchema: { type: 'object', properties: {} },
      execute: () => ops.nextIssue(),
    },
  ];
}
