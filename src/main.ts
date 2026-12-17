import './style.css';
import {
  ATTENTION,
  KIND_LABEL,
  TODAY,
  TREATIES,
  USER_NAME,
  defaultViewState,
  dimensionValues,
  sortAttention,
  thresholdAllows,
  type AttentionItem,
  type AttentionSort,
  type ContractRow,
  type DeskTab,
  type DimFilterMap,
  type MeasureThreshold,
  type SignedLineRow,
  type StatementRow,
  type TreatyObject,
  type ViewState,
} from './data.ts';
import {
  INSIGHT_RESIDUAL_ID,
  createSectionObject,
  createTableObject,
  residualInsightTor,
  type DeskLayout,
  type DeskObject,
  type DeskOp,
  type InsightDeskObject,
  type ListDeskObject,
  type RecordDeskObject,
  type SectionDeskObject,
  type TableDeskObject,
  type WidgetDeskObject,
} from './desk.ts';
import { renderCalculationBlock, renderInsightWidget } from './insight-render.ts';
import { renderSectionObject } from './section-render.ts';
import {
  TREATY_VIEW_CATALOG,
  activeFilterFields,
  isDateField,
  isDimension,
  recipe,
  type FieldDef,
  type FieldRole,
  type ViewId,
} from './schema.ts';
import { esc } from './util.ts';
import { renderGallery } from './gallery.ts';
import type { Message, MessagePart } from './message.ts';
import { PERMANENT_SAMPLE_ERRORS, agentRules, loadSample, type SampleError, type SampleFn, type SampleTool, type SampleTurn } from './agent/claude.ts';
import { buildTools, type WorkspaceOps } from './agent/tools.ts';
import { dataSource, formatValue, type Filter, type Related, type Sort } from './workspace/datasource.ts';
import { entityField, entityType, resolveFieldPath } from './workspace/entity.ts';
import { TODAY_ISO } from './workspace/book.ts';
import { REINSURER_VIEW, latestStatement } from './workspace/reinsurance.ts';
import { ACTIVE_SCOPE } from './workspace/scope.ts';
import { renderList, renderRecord, renderWidget, slotCalc } from './workspace/templates.ts';
import { caseSlot, headerSlot, labelSlot, modelRows, modelView, ph, phField, filterBarSlots, renderModelLegend, tabSlot, ui } from './workspace/model-view.ts';
import { describePosition, packRows, PANEL_SIZES, type PanelSize, type Placement, type Row } from './workspace/layout.ts';
import { premiumBands, retention, trend, TREND_MEASURES, type TrendMeasure } from './workspace/ledger.ts';

/** roster = attention list; focus = one issue's case desk; browse = free desk (entities, no case). */
type DeskMode = 'roster' | 'focus' | 'browse';
type ModalKind = 'settings' | 'confirm-remove' | null;
type DrawerRange = 'today' | 'week' | 'last-week' | 'month' | 'custom';


/** One parked issue’s working set — desk objects + draft + demo progress. */
interface DrawerCluster {
  caseId: string;
  title: string;
  detail: string;
  kind: AttentionItem['kind'];
  desk: DeskObject[];
  layout: DeskLayout;
  focusTableId: string | null;
  draftOpen: boolean;
  draftSent: boolean;
  draftBody: string;
  demo: AppState['demo'];
  updatedAt: number;
}

interface AppState {
  /** Roster (all open issues) or one focused issue — same desk, chat never leaves. */
  deskMode: DeskMode;
  caseId: string | null;
  desk: DeskObject[];
  layout: DeskLayout;
  /** Table object targeted by settings / mutations. */
  focusTableId: string | null;
  messages: Message[];
  draftOpen: boolean;
  /** Draft stays visible after send with a sent affordance. */
  draftSent: boolean;
  draftBody: string;
  fullRecord: boolean;
  flash: string | null;
  compose: string;
  modal: ModalKind;
  settingsFocus: ViewId;
  settingsQuery: string;
  /** Typeahead list open (Slack-style: show on focus). */
  settingsSearchOpen: boolean;
  /** Panel pending removal confirmation. */
  pendingRemoveId: string | null;
  chatCollapsed: boolean;
  homeSort: AttentionSort;
  /** Open chip action menu in the thread (msg index + part index). */
  chipMenu: { msg: number; part: number } | null;
  /** Transient toast (e.g. dismiss draft with undo). */
  toast: { id: number; message: string } | null;
  /** Snapshot for undo after dismissing the draft widget. */
  draftUndo: { body: string; sent: boolean } | null;
  /** Parked issue clusters (metal tray). */
  drawer: DrawerCluster[];
  /** Drawer dropdown open under the toggle. */
  drawerOpen: boolean;
  /** Time filter for drawer list. */
  drawerRange: DrawerRange;
  drawerCustomFrom: string;
  drawerCustomTo: string;
  /** Multi-select for bulk clear. */
  drawerSelected: string[];
  /** Show each value as its object-model slot instead of sample data. */
  modelView: boolean;
  demo: {
    sawResidualPct: boolean;
    sawZoomOut: boolean;
    sawDraft: boolean;
    sawPortfolio: boolean;
  };
}

const SUGGEST_OPEN_TOR = 'Open the TOR resolve item';
const SUGGEST_RESIDUAL_PCT = 'What % of section ITD is the residual?';
const SUGGEST_CONTEXT = 'Can you give me more context on this?';
const SUGGEST_DRAFT = 'Draft a query for the residual';
const SUGGEST_ALL_ISSUES = 'Show me all open issues';
const SUGGEST_NEXT = 'Next issue';
const SUGGEST_PORTFOLIO = 'Do any other reinsurers have an open residual?';
const SUGGEST_JUST_TELL = 'Don’t change the desk — just tell me the residual %';
const SUGGEST_POLICIES_EXPIRING = 'Show policies expiring this quarter';
const SUGGEST_LARGEST_POLICY = 'Open the largest policy and highlight the limit';
const SUGGEST_GWP_BY_LOB = 'Break down GWP by line of business';
const SUGGEST_BACK_TO_TOR = 'Go back to the TOR break';

const DEFAULT_DRAFT_BODY =
  'Please review the €40,000 residual on Due for section A - EU on the Q1 2026 statement. Internal tie-out does not reconcile within tolerance (€1). Kindly confirm or provide a corrected bordereaux.';

const RVI_CHASE_DRAFT_BODY =
  'RVI Q1 2026 statement was due 28 May 2026 and remains outstanding (18 days overdue). Please confirm the expected delivery date, or advise if a revised bordereaux lag applies.';

function msg(role: Message['role'], text: string, extras: MessagePart[] = []): Message {
  return { role, parts: [{ type: 'text', text }, ...extras] };
}

function userText(m: Message): string {
  return m.parts
    .filter((p): p is Extract<MessagePart, { type: 'text' }> => p.type === 'text')
    .map((p) => p.text)
    .join(' ');
}

function activeSuggestions(): string[] {
  if (state.deskMode === 'roster') return [SUGGEST_OPEN_TOR, SUGGEST_POLICIES_EXPIRING];
  if (state.deskMode === 'browse') return [SUGGEST_LARGEST_POLICY, SUGGEST_GWP_BY_LOB, SUGGEST_BACK_TO_TOR];
  if (!caseTreatyId()) return [SUGGEST_ALL_ISSUES, SUGGEST_NEXT];
  const d = state.demo;
  const out: string[] = [];
  // Investigation story: materiality → situate → query → back to roster / next → optional portfolio.
  if (!d.sawResidualPct) out.push(SUGGEST_RESIDUAL_PCT);
  else if (!d.sawZoomOut) out.push(SUGGEST_CONTEXT);
  else if (!d.sawDraft) out.push(SUGGEST_DRAFT);
  else {
    out.push(SUGGEST_ALL_ISSUES, SUGGEST_NEXT);
    if (!d.sawPortfolio) out.push(SUGGEST_PORTFOLIO);
    else out.push(SUGGEST_JUST_TELL, SUGGEST_POLICIES_EXPIRING);
  }
  return out;
}

function emptyDemo(): AppState['demo'] {
  return {
    sawResidualPct: false,
    sawZoomOut: false,
    sawDraft: false,
    sawPortfolio: false,
  };
}

const state: AppState = {
  deskMode: 'roster',
  caseId: null,
  desk: [],
  layout: 'stack',
  focusTableId: null,
  messages: [
    msg('agent', 'Here are the items that need your attention today.'),
  ],
  draftOpen: false,
  draftSent: false,
  draftBody: DEFAULT_DRAFT_BODY,
  fullRecord: false,
  flash: null,
  compose: '',
  modal: null,
  settingsFocus: 'sections',
  settingsQuery: '',
  settingsSearchOpen: false,
  pendingRemoveId: null,
  chatCollapsed: true,
  homeSort: 'urgency',
  chipMenu: null,
  toast: null,
  draftUndo: null,
  drawer: [],
  drawerOpen: false,
  drawerRange: 'today',
  drawerCustomFrom: '',
  drawerCustomTo: '',
  drawerSelected: [],
  modelView: false,
  demo: emptyDemo(),
};

let toastTimer: number | null = null;
let toastSeq = 0;
let pendingDeskScroll = false;
/** Panel to bring into view after the next render; null = the latest panel. */
let pendingScrollTarget: string | null = null;

function markDeskScroll(targetId?: string): void {
  pendingDeskScroll = true;
  pendingScrollTarget = targetId ?? null;
}

function showToast(message: string): void {
  if (toastTimer != null) window.clearTimeout(toastTimer);
  const id = ++toastSeq;
  state.toast = { id, message };
  render();
  toastTimer = window.setTimeout(() => {
    if (state.toast?.id === id) {
      state.toast = null;
      state.draftUndo = null;
      render();
    }
  }, 5000);
}

function dismissDraftWidget(): void {
  if (!state.draftOpen) return;
  const ta = app.querySelector<HTMLTextAreaElement>('[data-draft-body]');
  if (ta && !state.draftSent) state.draftBody = ta.value;
  state.draftUndo = { body: state.draftBody, sent: state.draftSent };
  state.draftOpen = false;
  state.draftSent = false;
  showToast('Widget dismissed');
}

function undoDismissDraft(): void {
  if (!state.draftUndo) return;
  state.draftBody = state.draftUndo.body;
  state.draftSent = state.draftUndo.sent;
  state.draftOpen = true;
  state.draftUndo = null;
  state.toast = null;
  if (toastTimer != null) {
    window.clearTimeout(toastTimer);
    toastTimer = null;
  }
  markDeskScroll();
  render();
}

function scrollDeskToLatest(targetId: string | null = null): void {
  const scroller = app.querySelector('.desk-scroll');
  if (!scroller) return;
  const target = targetId
    ? scroller.querySelector<HTMLElement>(`.desk-composition [data-table-id="${CSS.escape(targetId)}"]`)
    : null;
  if (target) {
    requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' }));
    return;
  }
  const widgets = scroller.querySelectorAll(
    '.desk-composition > *, .draft-panel',
  );
  const last = widgets[widgets.length - 1] as HTMLElement | undefined;
  if (!last) return;
  requestAnimationFrame(() => {
    last.scrollIntoView({ behavior: 'smooth', block: 'end', inline: 'nearest' });
  });
}

function iconPanelSidebar(): string {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.5" y="4.5" width="17" height="15" rx="2"/>
    <path d="M15.5 4.5v15"/>
  </svg>`;
}

function iconSortUrgency(): string {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4 7h10"/>
    <path d="M4 12h7"/>
    <path d="M4 17h4"/>
    <path d="M17 6v12"/>
    <path d="M14 15l3 3 3-3"/>
  </svg>`;
}

function iconSortDate(): string {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="8"/>
    <path d="M12 8v4.5l2.5 1.5"/>
  </svg>`;
}

/** Desk organizer tray — box with shelf lines. */
function iconDrawer(): string {
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="5" width="16" height="14" rx="1.5"/>
    <path d="M4 10.5h16"/>
    <path d="M4 15h16"/>
  </svg>`;
}


const app = document.querySelector<HTMLDivElement>('#app')!;

function currentItem(): AttentionItem | null {
  return ATTENTION.find((a) => a.id === state.caseId) ?? null;
}

function primaryTable(): TableDeskObject | null {
  const focused = state.desk.find(
    (o): o is TableDeskObject => o.kind === 'table' && o.id === state.focusTableId,
  );
  if (focused) return focused;
  return state.desk.find((o): o is TableDeskObject => o.kind === 'table' && !o.title) ?? null;
}

function primarySection(): SectionDeskObject | null {
  return state.desk.find((o): o is SectionDeskObject => o.kind === 'section') ?? null;
}

function caseTreatyId(): string | null {
  // Prefer the case section (first section on desk) over any expanded table.
  return primarySection()?.treatyId ?? primaryTable()?.treatyId ?? null;
}

function tableById(id: string | undefined): TableDeskObject | null {
  if (!id) return primaryTable();
  return state.desk.find((o): o is TableDeskObject => o.kind === 'table' && o.id === id) ?? null;
}

function treatyFor(table: TableDeskObject): TreatyObject | null {
  return TREATIES[table.treatyId] ?? null;
}

/** Patch fields on the case section card without rebuilding the desk. */
function patchCaseSection(
  patch: Partial<Pick<SectionDeskObject, 'highlightDue' | 'residualShare' | 'section'>>,
): void {
  const cur = primarySection();
  if (!cur) return;
  state.desk = state.desk.map((o) =>
    o.kind === 'section' && o.id === cur.id ? { ...o, ...patch } : o,
  );
}

/** Case focus section — owns the primary desk slot (optionally keep an added treaty table). */
function focusSectionOnDesk(
  treatyId: string,
  section: string,
  opts?: {
    highlightDue?: boolean;
    residualShare?: string;
    keepTables?: boolean;
  },
): SectionDeskObject {
  const sectionObj = createSectionObject(treatyId, section, {
    highlightDue: opts?.highlightDue ?? true,
    residualShare: opts?.residualShare,
  });
  const tables = opts?.keepTables
    ? state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !o.title)
    : [];
  const insights = state.desk.filter((o): o is InsightDeskObject => o.kind === 'insight');
  const panes = state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !!o.title);
  // Keep the residual pin beside its section: both half width, insights straight after the card.
  const paired = insights.some((o) => o.id === INSIGHT_RESIDUAL_ID);
  state.desk = [paired ? { ...sectionObj, size: 'm' as PanelSize } : sectionObj, ...insights, ...tables, ...panes, ...genericObjects()];
  state.focusTableId = tables[0]?.id ?? null;
  state.layout = 'stack';
  return sectionObj;
}

/**
 * Add (or refresh) the treaty sections table under the case section card.
 * Keeps the section focus object so both are visible for now.
 */
function addTreatyTableBesideSection(
  treatyId: string,
  viewPatch?: Partial<ViewState>,
): TableDeskObject {
  const caseSection =
    primarySection() ?? focusSectionOnDesk(treatyId, 'A - EU', { highlightDue: true });

  const base = defaultViewState(treatyId);
  const view = {
    ...base,
    ...viewPatch,
    tab: 'sections' as ViewId,
    section: null,
    highlightDue: true,
    exploredPeers: true,
  };

  let table = primaryTable();
  if (table && table.treatyId === treatyId) {
    patchTable(table.id, { view: { ...table.view, ...view } });
  } else {
    table = createTableObject(treatyId, { id: `table-${treatyId}-sections`, view });
  }

  const insights = state.desk.filter((o): o is InsightDeskObject => o.kind === 'insight');
  const panes = state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !!o.title);
  // Only this treaty's case section + its collection table (drop foreign peer sections).
  state.desk = [caseSection, ...insights, table, ...panes, ...genericObjects()];
  state.focusTableId = table.id;
  state.layout = 'stack';
  markDeskScroll();
  return table;
}

/** Replace section focus with the treaty collection (used when an intent needs a table-only desk). */
function expandToTreatyTable(
  treatyId: string,
  viewPatch?: Partial<ViewState>,
): TableDeskObject {
  const existing = primaryTable();
  if (existing) {
    if (viewPatch) patchTable(existing.id, { view: { ...existing.view, ...viewPatch } });
    state.desk = state.desk.filter((o) => o.kind !== 'section');
    state.focusTableId = existing.id;
    return existing;
  }
  const base = defaultViewState(treatyId);
  const table = createTableObject(treatyId, {
    view: viewPatch ? { ...base, ...viewPatch } : base,
  });
  const insights = state.desk.filter((o): o is InsightDeskObject => o.kind === 'insight');
  const panes = state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !!o.title);
  state.desk = [table, ...insights, ...panes];
  state.focusTableId = table.id;
  return table;
}

/** Table for agent intents — expands section focus when the op needs a collection. */
function requireTreatyTable(viewPatch?: Partial<ViewState>): TableDeskObject | null {
  const tid = caseTreatyId();
  if (!tid) return null;
  if (primaryTable()) {
    const t = primaryTable()!;
    if (viewPatch) patchTable(t.id, { view: { ...t.view, ...viewPatch } });
    return t;
  }
  return expandToTreatyTable(tid, viewPatch);
}

function patchTable(tableId: string, patch: Partial<TableDeskObject>): void {
  state.desk = state.desk.map((o) =>
    o.kind === 'table' && o.id === tableId ? { ...o, ...patch, view: patch.view ?? o.view } : o,
  );
}

function patchTableView(tableId: string | undefined, viewPatch: Partial<ViewState>, flash?: string): void {
  const table = tableById(tableId);
  if (!table) return;
  patchTable(table.id, { view: { ...table.view, ...viewPatch } });
  state.focusTableId = table.id;
  state.flash = flash ?? null;
  render();
  if (flash) {
    window.setTimeout(() => {
      state.flash = null;
      render();
    }, 900);
  }
}

/** Pin Residual / ITD beside the section card; keep the treaty table below. */
function placeResidualInsightBesideSection(): void {
  const tid = caseTreatyId() ?? 'tor-qs-2025';
  const section =
    primarySection() ??
    focusSectionOnDesk(tid, 'A - EU', { highlightDue: true, keepTables: true });
  patchCaseSection({ highlightDue: true });
  const insight = residualInsightTor();
  const tables = state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !o.title);
  const panes = state.desk.filter((o): o is TableDeskObject => o.kind === 'table' && !!o.title);
  const otherInsights = state.desk.filter(
    (o): o is InsightDeskObject => o.kind === 'insight' && o.id !== INSIGHT_RESIDUAL_ID,
  );
  // Section and its residual pin share a row, half width each.
  state.desk = [{ ...section, size: 'm' }, { ...insight, size: 'm' }, ...otherInsights, ...tables, ...panes, ...genericObjects()];
  state.layout = 'split';
  markDeskScroll();
}

function applyDeskOp(op: DeskOp): void {
  if (op.type === 'focus-section') {
    focusSectionOnDesk(op.treatyId, op.section, {
      highlightDue: op.highlightDue ?? true,
      keepTables: true,
    });
    state.flash = 'residual';
    render();
    window.setTimeout(() => {
      state.flash = null;
      render();
    }, 900);
    return;
  }

  if (op.type === 'highlight-residual') {
    const tid = tableById(op.tableId)?.treatyId ?? caseTreatyId();
    if (!tid) return;
    focusSectionOnDesk(tid, 'A - EU', {
      highlightDue: true,
      keepTables: true,
    });
    state.flash = 'residual';
    render();
    window.setTimeout(() => {
      state.flash = null;
      render();
    }, 900);
    return;
  }

  if (op.type === 'add-metric-widget') {
    state.chipMenu = null;
    ops.addWidget('calculation', { metric: op.metric, entity_type: op.entityType, entity_id: op.entityId, placement: 'desk' }, []);
    return;
  }

  if (op.type === 'show-residual-insight') {
    placeResidualInsightBesideSection();
    state.chipMenu = null;
    state.flash = 'residual';
    render();
    window.setTimeout(() => {
      state.flash = null;
      render();
    }, 900);
    return;
  }

  if (op.type === 'add-peer-section') {
    state.chipMenu = null;
    render();
    return;
  }

  const table = tableById(op.tableId) ?? requireTreatyTable();
  if (!table) return;
  const obj = treatyFor(table);
  if (op.type === 'clear-filters' || op.type === 'show-all') {
    if (!obj) return;
    const filtersByView = { ...table.view.filtersByView };
    for (const viewId of Object.keys(filtersByView) as ViewId[]) {
      const dims = filtersByView[viewId];
      const next: DimFilterMap = {};
      for (const key of Object.keys(dims)) {
        next[key] = new Set(dimensionValues(viewId, key, obj));
      }
      filtersByView[viewId] = next;
    }
    const clearedThresholds = { ...table.view.thresholdsByView };
    for (const k of Object.keys(clearedThresholds) as ViewId[]) {
      clearedThresholds[k] = [];
    }
    patchTableView(table.id, {
      section: null,
      filtersByView,
      thresholdsByView: clearedThresholds,
    });
    return;
  }
  if (op.type === 'set-threshold') {
    const list = [...(table.view.thresholdsByView[op.viewId] ?? [])].filter((t) => t.key !== op.key);
    list.push({ key: op.key, op: op.op, value: op.value });
    const enabled = new Set(table.view.enabledViews);
    enabled.add(op.viewId);
    const cols = new Set(table.view.columnsByView[op.viewId]);
    cols.add(op.key);
    patchTableView(table.id, {
      tab: op.viewId,
      enabledViews: enabled,
      columnsByView: { ...table.view.columnsByView, [op.viewId]: cols },
      thresholdsByView: { ...table.view.thresholdsByView, [op.viewId]: list },
      exploredPeers: true,
    }, 'threshold');
  }
}

/** Snapshot the focused issue into the drawer (upsert by caseId). */
function parkCurrentCluster(): void {
  if (state.deskMode !== 'focus' || !state.caseId) return;
  const item = currentItem();
  const ta = app.querySelector<HTMLTextAreaElement>('[data-draft-body]');
  if (ta && state.draftOpen && !state.draftSent) state.draftBody = ta.value;
  const cluster: DrawerCluster = {
    caseId: state.caseId,
    title: item?.title ?? state.caseId,
    detail: item?.detail ?? '',
    kind: item?.kind ?? 'resolve',
    desk: structuredClone(state.desk),
    layout: state.layout,
    focusTableId: state.focusTableId,
    draftOpen: state.draftOpen,
    draftSent: state.draftSent,
    draftBody: state.draftBody,
    demo: { ...state.demo },
    updatedAt: Date.now(),
  };
  const idx = state.drawer.findIndex((c) => c.caseId === cluster.caseId);
  if (idx >= 0) state.drawer = state.drawer.map((c, i) => (i === idx ? cluster : c));
  else state.drawer = [cluster, ...state.drawer];
}

function clearFocusSurface(): void {
  state.caseId = null;
  state.desk = [];
  state.focusTableId = null;
  state.layout = 'stack';
  state.draftOpen = false;
  state.draftSent = false;
  state.draftBody = DEFAULT_DRAFT_BODY;
  state.demo = emptyDemo();
  state.fullRecord = false;
  state.flash = null;
  state.modal = null;
  state.settingsFocus = 'sections';
  state.settingsQuery = '';
  state.settingsSearchOpen = false;
  state.pendingRemoveId = null;
  state.chipMenu = null;
  state.draftUndo = null;
}

/** Put the issue roster back on the desk; park whatever was in focus. */
function showRoster(opts?: { quiet?: boolean }): void {
  parkCurrentCluster();
  state.deskMode = 'roster';
  clearFocusSurface();
  if (!opts?.quiet) {
    state.messages = [
      ...state.messages,
      msg(
        'agent',
        state.drawer.length > 0
          ? `Back to the open issues. ${state.drawer.length} parked from earlier work.`
          : 'Back to the open issues.',
      ),
    ];
  }
  render();
}

function seedArtCommissionTable(): TableDeskObject {
  const base = defaultViewState('art-qs-2025');
  const enabledViews = new Set(base.enabledViews);
  enabledViews.add('signed-lines');
  enabledViews.add('contracts');
  const view: ViewState = {
    ...base,
    tab: 'signed-lines',
    section: null,
    highlightDue: false,
    enabledViews,
    exploredPeers: false,
  };
  return createTableObject('art-qs-2025', {
    id: 'table-art-commission',
    view,
  });
}

function seedFreshFocus(item: AttentionItem): string {
  state.layout = 'stack';
  state.focusTableId = null;
  state.draftSent = false;
  state.demo = emptyDemo();

  if (item.id === 'rvi-chase') {
    state.desk = [];
    state.draftOpen = true;
    state.draftBody = RVI_CHASE_DRAFT_BODY;
    return 'RVI statement is 18 days overdue. Draft chase ready.';
  }

  if (item.id === 'art-review') {
    const table = seedArtCommissionTable();
    state.desk = [table];
    state.focusTableId = table.id;
    state.draftOpen = false;
    state.draftBody = DEFAULT_DRAFT_BODY;
    return 'ART commission true-up on the signed-line object — 43.70% → 44.20% at 50% LR (~$1.15M).';
  }

  if (item.objectId) {
    state.desk = [createSectionObject(item.objectId, 'A - EU', { highlightDue: true })];
    state.draftOpen = false;
    state.draftBody = DEFAULT_DRAFT_BODY;
    return 'Opened on section A – EU. Tie-out break sits on Due.';
  }

  state.desk = [];
  state.draftOpen = false;
  state.draftBody = DEFAULT_DRAFT_BODY;
  return `Opened “${item.title}”. No projected desk object yet in this prototype.`;
}

function applyFreshFocus(item: AttentionItem, opts?: { announce?: string }): void {
  state.deskMode = 'focus';
  state.caseId = item.id;
  state.fullRecord = false;
  state.flash = null;
  state.modal = null;
  state.settingsFocus = item.id === 'art-review' ? 'signed-lines' : 'sections';
  state.settingsQuery = '';
  state.settingsSearchOpen = false;
  state.pendingRemoveId = null;
  state.chipMenu = null;
  state.draftUndo = null;
  state.drawerOpen = false;

  const parked = state.drawer.find((c) => c.caseId === item.id);
  let announce = opts?.announce ?? null;

  if (parked) {
    state.desk = structuredClone(parked.desk);
    state.layout = parked.layout;
    state.focusTableId = parked.focusTableId;
    state.draftOpen = parked.draftOpen;
    state.draftSent = parked.draftSent;
    state.draftBody = parked.draftBody;
    state.demo = { ...parked.demo };
    announce = announce ?? `Back on “${item.title}”.`;
    markDeskScroll();
  } else {
    const seeded = seedFreshFocus(item);
    announce = announce ?? seeded;
  }

  if (announce) state.messages = [...state.messages, msg('agent', announce)];
}

/** Focus one issue: park current work, restore cluster or start fresh. */
function focusIssue(item: AttentionItem): void {
  if (state.deskMode === 'focus' && state.caseId === item.id) {
    render();
    return;
  }
  parkCurrentCluster();
  applyFreshFocus(item);
  render();
}

function sortedAttention(): AttentionItem[] {
  return sortAttention(ATTENTION, state.homeSort);
}

/** Park current, open the next attention item after this one (wraps). */
function focusNextIssue(): void {
  const list = sortedAttention();
  if (list.length === 0) return;
  const cur = state.caseId ? list.findIndex((a) => a.id === state.caseId) : -1;
  const next = list[(cur + 1) % list.length]!;
  if (state.deskMode === 'focus' && next.id === state.caseId && list.length === 1) {
    state.messages = [
      ...state.messages,
      msg('agent', 'That’s the only open issue on the roster right now.'),
    ];
    render();
    return;
  }
  parkCurrentCluster();
  applyFreshFocus(next, {
    announce: `Next up: ${next.title}.`,
  });
  render();
}

function removeDrawerCluster(caseId: string): void {
  state.drawer = state.drawer.filter((c) => c.caseId !== caseId);
  state.drawerSelected = state.drawerSelected.filter((id) => id !== caseId);
  render();
}

function clearSelectedDrawerClusters(): void {
  if (state.drawerSelected.length === 0) return;
  const drop = new Set(state.drawerSelected);
  state.drawer = state.drawer.filter((c) => !drop.has(c.caseId));
  state.drawerSelected = [];
  showToast(
    drop.size === 1 ? 'Cleared 1 item from drawer' : `Cleared ${drop.size} items from drawer`,
  );
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function filteredDrawerClusters(): DrawerCluster[] {
  const now = new Date();
  const todayStart = startOfLocalDay(now);
  const dayMs = 24 * 60 * 60 * 1000;
  let from = 0;
  let to = Number.POSITIVE_INFINITY;

  switch (state.drawerRange) {
    case 'today':
      from = todayStart;
      to = todayStart + dayMs;
      break;
    case 'week': {
      const dow = (now.getDay() + 6) % 7; // Mon=0
      from = todayStart - dow * dayMs;
      to = from + 7 * dayMs;
      break;
    }
    case 'last-week': {
      const dow = (now.getDay() + 6) % 7;
      const thisWeekStart = todayStart - dow * dayMs;
      from = thisWeekStart - 7 * dayMs;
      to = thisWeekStart;
      break;
    }
    case 'month':
      from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
      break;
    case 'custom': {
      if (state.drawerCustomFrom) {
        const [y, m, d] = state.drawerCustomFrom.split('-').map(Number);
        from = new Date(y!, m! - 1, d!).getTime();
      }
      if (state.drawerCustomTo) {
        const [y, m, d] = state.drawerCustomTo.split('-').map(Number);
        to = new Date(y!, m! - 1, d!).getTime() + dayMs;
      }
      break;
    }
  }

  return state.drawer.filter((c) => c.updatedAt >= from && c.updatedAt < to);
}

function requestRemovePanel(objectId: string): void {
  const target = state.desk.find((o) => o.id === objectId);
  if (!target) return;
  state.pendingRemoveId = objectId;
  state.modal = 'confirm-remove';
  render();
}

function confirmRemovePanel(): void {
  const id = state.pendingRemoveId;
  if (!id || !state.desk.some((o) => o.id === id)) {
    state.modal = null;
    state.pendingRemoveId = null;
    render();
    return;
  }
  state.desk = state.desk.filter((o) => o.id !== id);
  if (state.focusTableId === id) {
    state.focusTableId = primaryTable()?.id ?? null;
  }
  const panes = state.desk.filter((o) => o.kind === 'table' && o.title);
  state.layout = panes.length >= 2 ? 'split' : 'stack';
  state.modal = null;
  state.pendingRemoveId = null;
  render();
}

function ensureDimFilter(table: TableDeskObject, viewId: ViewId, key: string): ViewState {
  const map = { ...table.view.filtersByView[viewId] };
  if (!map[key]?.size) {
    map[key] = new Set(dimensionValues(viewId, key, treatyFor(table)));
  }
  return {
    ...table.view,
    filtersByView: { ...table.view.filtersByView, [viewId]: map },
  };
}

function toggleColumn(viewId: ViewId, key: string): void {
  const table = primaryTable();
  if (!table) return;
  const next = new Set(table.view.columnsByView[viewId]);
  const field = recipe(viewId).columns.find((c) => c.key === key);
  let view = table.view;
  if (next.has(key)) next.delete(key);
  else {
    next.add(key);
    if (field && isDimension(field)) view = ensureDimFilter({ ...table, view }, viewId, key);
  }
  patchTableView(table.id, {
    ...view,
    columnsByView: { ...view.columnsByView, [viewId]: next },
  });
}

function toggleDimValue(viewId: ViewId, dim: string, value: string): void {
  const table = primaryTable();
  if (!table) return;
  const prev = table.view.filtersByView[viewId][dim] ?? new Set<string>();
  const next = new Set(prev);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  patchTableView(table.id, {
    filtersByView: {
      ...table.view.filtersByView,
      [viewId]: { ...table.view.filtersByView[viewId], [dim]: next },
    },
  });
}

function toggleViewEnabled(viewId: ViewId): void {
  const table = primaryTable();
  if (!table) return;
  const enabled = new Set(table.view.enabledViews);
  if (enabled.has(viewId)) {
    if (enabled.size <= 1) return;
    enabled.delete(viewId);
    const deskTab = enabled.has(table.view.tab) ? table.view.tab : ([...enabled][0] as ViewId);
    patchTableView(table.id, { enabledViews: enabled, tab: deskTab });
    state.settingsFocus = viewId;
  } else {
    enabled.add(viewId);
    patchTableView(table.id, { enabledViews: enabled });
    state.settingsFocus = viewId;
  }
}

function facetAllows(filters: DimFilterMap, dim: string, value: string, columnOn: boolean): boolean {
  if (!columnOn) return true;
  const selected = filters[dim];
  if (!selected) return true;
  return selected.has(value);
}

/** Offline replies (no Claude): keyword intents, routed through the same workspace ops. */
function scriptedReply(userTextIn: string): void {
  const q = userTextIn.trim().toLowerCase();
  state.messages = [...state.messages, msg('user', userTextIn.trim())];
  const say = (text: string, parts: MessagePart[] = []) => {
    state.messages = [...state.messages, msg('agent', text, parts)];
    render();
  };

  // --- Entity intents (generic): resolve what the user points at, then join from it. ---
  const records = genericObjects().filter((o): o is RecordDeskObject => o.kind === 'record');
  /** What "this" can mean on the desk: a record (by type word if given), else the case participation, else the case statement. */
  const deskAnchor = (): Related | null => {
    const rec = records.find((o) => q.includes(`this ${entityType(o.entityType).label.toLowerCase()}`)) ?? records[0];
    if (rec) return { type: rec.entityType, id: rec.entityId };
    const sec = primarySection();
    if (sec) return { type: 'statement-line', id: lineIdFor(sec.treatyId, sec.section) };
    const tid = caseTreatyId();
    const reinsurer = tid ? VIEW_REINSURER.get(tid) : undefined;
    const stmt = reinsurer ? latestStatement(reinsurer) : undefined;
    return stmt ? { type: 'statement', id: stmt } : null;
  };
  const named = [...dataSource.list('reinsurer'), ...dataSource.list('member')].find((r) =>
    new RegExp(`\\b${r.title.toLowerCase().split(' ')[0]}\\b`).test(q),
  );
  let anchor: Related | null = named ? { type: named.type, id: named.id } : q.includes('this') ? deskAnchor() : null;
  // "the insurer represented in this section" → hop from the desk entity to its reinsurer.
  if (anchor && !named && /\b(re)?insurer\b/.test(q) && anchor.type !== 'reinsurer') {
    const re = dataSource.related(anchor.type, anchor.id, 'reinsurer').records[0];
    if (re) anchor = { type: 'reinsurer', id: re.id };
  }
  const titleOf = (r: Related) => dataSource.get(r.type, r.id)?.title ?? r.id;
  const joinTarget = (
    [
      ['claim', 'claims'],
      ['referral', 'referrals'],
      ['member', 'members'],
      ['statement-line', 'statement lines'],
      ['participation', 'participations'],
      ['transaction', 'transactions'],
      ['statement', 'statements'],
      ['policy', 'policies'],
    ] as const
  ).find(([, word]) => q.includes(word))?.[0];

  // Loss ratio per section → the contract's sections (section = signed line, LR is a section measure).
  if (q.includes('loss ratio') || /\blr\b/.test(q)) {
    const contractId =
      (caseTreatyId() ? 'WAQS-2025' : undefined) ??
      (anchor ? dataSource.related(anchor.type, anchor.id, 'contract').records[0]?.id : undefined);
    if (contractId && (q.includes('section') || q.includes('treaty') || q.includes('contract'))) {
      ops.addWidget('breakdown', { entity_type: 'section', measure: 'lossRatio', agg: 'avg', segment_by: 'name', filters: [], related: { type: 'contract', id: contractId } }, []);
      say(`Loss ratio by section for ${dataSource.get('contract', contractId)!.title} is on the desk.`);
      return;
    }
    if (anchor && ['policy', 'member', 'carrier'].includes(anchor.type)) {
      const m = dataSource.metric('loss_ratio', anchor.type, anchor.id);
      say(`Loss ratio for ${titleOf(anchor)}.`, [
        { type: 'calc', calc: m.calc, apply: { type: 'add-metric-widget', metric: 'loss_ratio', entityType: anchor.type, entityId: anchor.id } },
      ]);
      return;
    }
  }

  // Ledger charts: trend / retention / premium bands, optionally scoped to a named or on-desk entity.
  const wantsRetention = q.includes('retention') || q.includes('retained') || (q.includes('lost') && q.includes('premium'));
  const wantsBands = q.includes('distribution') || q.includes('band') || q.includes('policy size');
  const wantsTrend = q.includes('trend') || q.includes('over time') || q.includes('by month') || q.includes('monthly');
  if (wantsRetention || wantsBands || wantsTrend) {
    const related = anchor && anchor.type !== 'policy' ? anchor : undefined;
    const scoped = related ? ` for ${titleOf(related)}` : ' for the whole book';
    if (wantsRetention) {
      ops.addWidget('retention', { related, filters: [] }, []);
      say(`New, retained and lost premium by month${scoped} is on the desk.`);
      return;
    }
    if (wantsBands) {
      ops.addWidget('distribution', { related, filters: [], band_metric: q.includes('count') ? 'count' : 'pct_gwp' }, []);
      say(`Premium distribution by policy size${scoped} is on the desk.`);
      return;
    }
    const measure: TrendMeasure = q.includes('claim')
      ? q.includes('count') || q.includes('number') || q.includes('reported')
        ? 'claims_reported'
        : 'claims_incurred'
      : q.includes('earned')
        ? 'premium_earned'
        : q.includes('in force') || q.includes('policy count') || q.includes('policies')
          ? 'policies_in_force'
          : 'gwp_written';
    const segment = q.includes('line of business') || q.includes('by lob') ? 'lob' : q.includes('by member') ? 'member' : q.includes('by carrier') ? 'member.carrier' : undefined;
    ops.addWidget('trend', { related, filters: [], measure, segment_by: segment, cumulative: q.includes('cumulative') }, []);
    say(`${TREND_MEASURES[measure].label} by month${segment ? `, split by ${segment === 'lob' ? 'line of business' : segment === 'member' ? 'member' : 'carrier'},` : ''}${scoped} is on the desk.`);
    return;
  }

  // "What can you show me about X" → X's record, which lists everything joined to it.
  if (anchor && !joinTarget && /\b(about|regarding)\b/.test(q)) {
    ops.showEntity(anchor.type, anchor.id);
    const connected = ACTIVE_SCOPE.entityTypes
      .filter((t) => t !== anchor!.type && t !== 'issue')
      .map((t) => {
        try {
          const n = dataSource.related(anchor!.type, anchor!.id, t).records.length;
          return n ? `${n} ${(n === 1 ? entityType(t).label : entityType(t).plural).toLowerCase()}` : null;
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    say(`${titleOf(anchor)} is on the desk. Joined to it: ${connected.join(', ')}. Click any of them under Connected to list them.`);
    return;
  }

  // Joins: "<plural> for <reinsurer | member | this …>" → list joined through the link graph.
  if (joinTarget && anchor && anchor.type !== joinTarget) {
    const dateField = { policy: 'inception', claim: 'reported', referral: 'submitted' }[joinTarget as string];
    const newest = q.includes('newest') || q.includes('latest') || q.includes('recent');
    const sort: Sort | undefined = newest && dateField ? { field: dateField, dir: 'desc' } : undefined;
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
    const n = q.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/)?.[1];
    const limit = n ? (words[n] ?? Number(n)) : undefined;
    ops.listEntities(joinTarget, [], sort, anchor, limit);
    const r = dataSource.related(anchor.type, anchor.id, joinTarget);
    const plural = entityType(joinTarget).plural.toLowerCase();
    say(
      limit && r.records.length > limit
        ? `The ${limit} ${newest ? 'newest ' : ''}of ${r.records.length} ${plural} joined to ${titleOf(anchor)} (${r.path}).`
        : `${r.records.length} ${plural} joined to ${titleOf(anchor)} (${r.path}).`,
    );
    return;
  }

  // Policies — same ops, another entity type.
  const policyOnDesk = state.desk.find((o): o is RecordDeskObject => o.kind === 'record' && o.entityType === 'policy');
  const listOnDesk = state.desk.find((o): o is ListDeskObject => o.kind === 'list' && o.entityType === 'policy');
  const policyContext = !caseTreatyId() && (!!policyOnDesk || !!listOnDesk);
  if (q.includes('draft') && !policyOnDesk && (q.includes('polic') || q.includes('renewal')) && !caseTreatyId()) {
    say('Open a policy first, then ask for the draft.');
    return;
  }
  if (q.includes('draft') && policyOnDesk && !caseTreatyId()) {
    const p = dataSource.get('policy', policyOnDesk.entityId)!;
    const v = p.values;
    ops.draftMessage(
      `Renewal for ${p.title} (${p.id}), ${v.product}: the policy expires ${formatValue('policy', 'expiry', v.expiry)}. ` +
        `Please confirm renewal intent and any changes to the ${formatValue('policy', 'limit', v.limit, p, { compact: true })} limit ` +
        `or ${formatValue('policy', 'deductible', v.deductible, p, { compact: true })} deductible.`,
    );
    say(`Renewal draft for ${p.id} is on the desk — edit if needed, then send.`);
    return;
  }

  const wantsOpenOne = q.includes('open') && (q.includes('largest') || q.includes('biggest') || q.includes('top'));
  if (q.includes('polic') || (q.includes('gwp') && q.includes('line of business')) || (policyContext && wantsOpenOne)) {
    const wantsBreakdown = q.includes('break') || q.includes('by line');

    if (wantsBreakdown) {
      ops.addWidget('breakdown', { entity_type: 'policy', measure: 'gwp', agg: 'sum', segment_by: 'lob', filters: [] }, []);
      say('GWP by line of business is on the desk.');
      return;
    }
    if (wantsOpenOne) {
      const top = dataSource.list('policy', listOnDesk?.filters ?? [], { field: 'gwp', dir: 'desc' }, 1)[0];
      if (!top) {
        say('No policies match the list on the desk.');
        return;
      }
      if (q.includes('limit')) ops.showField('policy', top.id, 'limit');
      else ops.showEntity('policy', top.id);
      say(`${top.title} (${top.id}) is the largest by GWP${listOnDesk?.filters.length ? ' in this list' : ''}${q.includes('limit') ? '. Limit highlighted.' : '.'}`);
      return;
    }

    // "property policies over $500K, largest first", "policies expiring this quarter"
    const filters: Filter[] = [];
    const lob = ['property', 'casualty', 'cyber', 'marine', 'professional'].find((l) => q.includes(l));
    if (lob) filters.push({ field: 'lob', op: '=', value: lob[0]!.toUpperCase() + lob.slice(1) });
    const amount = q.match(/(over|above|more than|under|below|less than)\s*\$?\s*([\d.,]+)\s*(k|m|million)?/);
    if (amount) {
      const n = Number(amount[2]!.replace(/,/g, '')) * (amount[3] === 'k' ? 1e3 : amount[3] ? 1e6 : 1);
      const over = ['over', 'above', 'more than'].includes(amount[1]!);
      filters.push({ field: 'gwp', op: over ? '>' : '<', value: n });
    }
    const expiring = q.includes('expir');
    if (expiring) {
      filters.push(
        { field: 'expiry', op: '>=', value: TODAY_ISO },
        { field: 'expiry', op: '<=', value: '2025-03-31' },
        { field: 'status', op: '!=', value: 'Cancelled' },
      );
    }
    const sort: Sort = expiring && !q.includes('largest') ? { field: 'expiry', dir: 'asc' } : { field: 'gwp', dir: 'desc' };
    ops.listEntities('policy', filters, sort);
    const count = dataSource.list('policy', filters).length;
    say(
      expiring
        ? `${count} policies expire before the end of the quarter.`
        : `${count} ${count === 1 ? 'policy matches' : 'policies match'}${filters.length ? '' : ' (the whole book)'}, largest first.`,
    );
    return;
  }

  const wantsRoster =
    (q.includes('all') && (q.includes('issue') || q.includes('open'))) ||
    q.includes('show me all') ||
    q.includes('back to the list') ||
    q.includes('attention list') ||
    q.includes('roster');
  const wantsNext =
    q.includes('next issue') ||
    (q.includes('next') && (q.includes('case') || q.includes('item')));
  const wantsOpenTor =
    q.includes('open the tor') ||
    q.includes('tor resolve') ||
    q.includes('tor break') ||
    (q.includes('open') && q.includes('tor'));

  if (wantsRoster) {
    showRoster();
    return;
  }
  if (wantsNext) {
    focusNextIssue();
    return;
  }
  if (wantsOpenTor || (state.deskMode === 'roster' && (q.includes('open') || q.includes('tor')))) {
    const tor = ATTENTION.find((a) => a.id === 'tor-fix')!;
    const alreadyOpen = state.deskMode === 'focus' && state.caseId === tor.id;
    focusIssue(tor);
    // "Open the TOR break and …": keep going so the follow-up ask is handled too.
    const alsoAsks = ['residual', '%', 'percent', 'context', 'draft', 'query', 'signed line'].some((k) => q.includes(k));
    if (!alsoAsks) {
      if (alreadyOpen) say(`Already on “${tor.title}”.`);
      return;
    }
  }

  if (state.deskMode === 'roster') {
    say('Open an issue from the list, or say which one you want.');
    return;
  }

  const tid = caseTreatyId();

  if (!tid || !TREATIES[tid]) {
    say(
      state.deskMode === 'browse'
        ? 'Not sure what you need — try one of the suggestions below.'
        : 'This issue has no projected display object yet.',
    );
    return;
  }

  const sectionId = lineIdFor(tid, 'A - EU');
  const residualCalcPart = (): MessagePart => ({
    type: 'calc',
    calc: dataSource.metric('residual_share', 'statement-line', sectionId).calc,
    apply: { type: 'show-residual-insight' },
  });

  if (
    (q.includes('just tell') || q.includes("don't change") || q.includes('don’t change')) &&
    (q.includes('residual') || q.includes('%') || q.includes('percent'))
  ) {
    state.demo.sawResidualPct = true;
    say('Desk left as-is.', [residualCalcPart()]);
    return;
  }

  if (
    (q.includes('residual') && (q.includes('%') || q.includes('percent') || q.includes('itd'))) ||
    q.includes('what % of section')
  ) {
    state.demo.sawResidualPct = true;
    if (primarySection()) {
      patchCaseSection({ highlightDue: true });
      flashDesk('residual');
    } else {
      ops.showField('statement-line', sectionId, 'due');
    }
    say('Material enough to chase (tolerance €1).', [residualCalcPart()]);
    return;
  }

  if (
    q.includes('other reinsurer') ||
    q.includes('open residual') ||
    (q.includes('portfolio') && q.includes('residual')) ||
    (q.includes('allianz') && (q.includes('residual') || q.includes('open') || q.includes('compare')))
  ) {
    state.demo.sawPortfolio = true;
    const open = dataSource.list('statement-line', [{ field: 'tieOut', op: '=', value: 'Open' }]);
    say(`Open tie-outs on the panel: ${open.map((r) => r.title).join(', ')}. Allianz is tied.`, [
      { type: 'chip', label: 'Open tie-outs · panel', value: String(open.length) },
    ]);
    return;
  }

  const wantsContext =
    q.includes('more context') ||
    q.includes('give me context') ||
    (q.includes('context') && q.includes('this'));
  const wantsPeerSections =
    q.includes('other section') ||
    q.includes('against other') ||
    q.includes('peer') ||
    (q.includes('open too') && q.includes('section'));

  if (wantsContext || wantsPeerSections) {
    ops.addWidget('table', { entity_type: 'statement', entity_id: latestStatement(VIEW_REINSURER.get(tid)!) ?? '', view: 'tie-out' }, []);
    say(
      wantsContext
        ? 'Here’s the rest of the treaty around this break — A – EU is the only open section; Due is the outlier.'
        : 'Added the treaty’s sections under your A – EU card. Only A – EU is Open — the break is localized.',
    );
    return;
  }

  if (q.includes('signed line') && !q.includes('contract')) {
    ops.addWidget('table', { entity_type: 'statement', entity_id: latestStatement(VIEW_REINSURER.get(tid)!) ?? '', view: 'sections' }, []);
    say("I've turned on the Sections tab (signed lines) for this statement.");
    return;
  }

  if (q.includes('draft') || q.includes('query')) {
    ops.draftMessage(state.draftBody);
    say('Draft is ready — edit if needed, then send.');
    return;
  }

  if (q.includes('section') && (q.includes('a -') || q.includes('a–') || q.includes('eu'))) {
    ops.showField('statement-line', sectionId, 'due');
    say('Back on section A – EU.');
    return;
  }

  say('Not sure what you need on this one — try one of the suggestions below.');
}

// ---------------------------------------------------------------------------
// Workspace ops — the generic action space. Claude's tools (agent/tools.ts)
// and the scripted replies both drive the desk through these.
// ---------------------------------------------------------------------------

function isGeneric(o: DeskObject): o is RecordDeskObject | ListDeskObject | WidgetDeskObject {
  return o.kind === 'record' || o.kind === 'list' || o.kind === 'widget';
}

function genericObjects(): (RecordDeskObject | ListDeskObject | WidgetDeskObject)[] {
  return state.desk.filter(isGeneric);
}

function flashDesk(kind: string): void {
  state.flash = kind;
  render();
  window.setTimeout(() => {
    state.flash = null;
    render();
  }, 900);
}

/** Leave the roster / park the case, and work on a free desk. */
function enterBrowse(): void {
  if (state.deskMode === 'browse') return;
  if (state.deskMode === 'focus') parkCurrentCluster();
  clearFocusSurface();
  state.deskMode = 'browse';
}

/** Put a treaty's context on screen: its issue's case desk, or a browse desk. */
function openTreatyContext(treatyId: string): void {
  if (!TREATIES[treatyId]) throw new Error(`No treaty "${treatyId}".`);
  const item = ATTENTION.find((a) => a.objectId === treatyId);
  if (item) {
    if (!(state.deskMode === 'focus' && state.caseId === item.id)) {
      parkCurrentCluster();
      applyFreshFocus(item);
    }
    return;
  }
  const onDesk = state.desk.some(
    (o) => (o.kind === 'table' || o.kind === 'section') && o.treatyId === treatyId,
  );
  if (!onDesk) {
    enterBrowse();
    state.desk = state.desk.filter((o) => o.kind !== 'table' && o.kind !== 'section');
  }
}

// --- Reinsurance model ↔ case views. A case view (data.ts TREATIES key) shows one
// reinsurer's latest statement on the contract; its section cards are that
// statement's lines (statement × section), where the tie-out lives.
const VIEW_REINSURER = new Map(Object.entries(REINSURER_VIEW).map(([r, v]) => [v, r]));

/** Statement line id → the case view and section name its card renders from; undefined when its statement isn't the latest. */
function lineCase(id: string): { view: string; section: string } | undefined {
  const rec = dataSource.get('statement-line', id);
  if (!rec) throw new Error(`No statement line "${id}". Ids look like "STMT-TOR-2026Q1/A - EU".`);
  const view = statementView(String(rec.values.statement));
  if (!view) return undefined;
  const section = dataSource.get('section', String(rec.values.section))!.values.name as string;
  return { view, section };
}

/** Case view + section name → the statement line on that reinsurer's latest statement (the inverse of lineCase). */
function lineIdFor(view: string, section: string): string {
  return `${latestStatement(VIEW_REINSURER.get(view) ?? view) ?? view}/${section}`;
}

/** The case view a statement opens, if it is its reinsurer's latest. */
function statementView(id: string): string | undefined {
  const rec = dataSource.get('statement', id);
  return rec && rec.values.latest === 'Yes' ? REINSURER_VIEW[String(rec.values.reinsurer)] : undefined;
}

/** Agent-facing tab names → internal case view tabs. */
const AGENT_VIEW: Record<string, ViewId> = {
  'tie-out': 'sections',
  sections: 'signed-lines',
  participations: 'contracts',
  transactions: 'statements',
};

/** Entity types that belong on a statement case desk; anything else parks the case. */
const CASE_ENTITY_TYPES = new Set(['statement', 'statement-line', 'participation', 'section', 'transaction', 'contract', 'treaty', 'reinsurer']);

/** "member.region" → "Member · Region" (labels along a link path). */
function fieldPathLabel(type: string, path: string): string {
  const { hops, field } = resolveFieldPath(type, path);
  return [...hops.map((h) => h.field.label), field.label].join(' · ');
}

/** What a desk change did, in words the agent can repeat truthfully. */
function panelName(o: DeskObject): string {
  if (o.kind === 'record') return `the ${entityType(o.entityType).label.toLowerCase()} ${o.entityId} record`;
  if (o.kind === 'list') return `the ${entityType(o.entityType).plural.toLowerCase()} list`;
  if (o.kind === 'widget' || o.kind === 'insight') return `the "${o.title}" panel`;
  if (o.kind === 'section') return `the section ${o.section} card`;
  return 'a treaty table';
}

/**
 * Put a generic panel on the desk. Same id → replaced in place. A record replaces
 * the open record (one focus record at a time), also in place. Returns a sentence
 * saying exactly what happened, for tool results.
 */
function placeGeneric(obj: RecordDeskObject | ListDeskObject | WidgetDeskObject, placement: Placement = {}): string {
  if (state.deskMode === 'roster') enterBrowse();
  if (state.deskMode === 'focus' && !CASE_ENTITY_TYPES.has(obj.entityType)) enterBrowse();
  if (placement.size) obj.size = placement.size;
  const sameIdx = state.desk.findIndex((o) => o.id === obj.id);
  const recordIdx = obj.kind === 'record' ? state.desk.findIndex((o) => o.kind === 'record') : -1;
  const idx = sameIdx >= 0 ? sameIdx : recordIdx;
  let outcome: string;
  if (idx >= 0 && !placement.beside && !placement.position) {
    const old = state.desk[idx]!;
    if (!obj.size && old.size) obj.size = old.size; // a replacement keeps the slot's size
    const before = panelName(old);
    const after = panelName(obj);
    outcome =
      old.id !== obj.id
        ? `Replaced ${before} with ${after} in the same spot.`
        : before === after
          ? `Updated ${before} in place.`
          : `Changed ${before} to ${after} in place (the earlier version is no longer on the desk).`;
    state.desk = state.desk.map((o, i) => (i === idx ? obj : o));
  } else {
    const replaced = idx >= 0 ? state.desk[idx]! : null;
    let desk = replaced ? state.desk.filter((_, i) => i !== idx) : [...state.desk];
    let at = obj.kind === 'record' && !placement.position && !placement.beside ? 0 : desk.length;
    if (placement.position === 'top') at = 0;
    if (placement.beside) {
      const anchorIdx = desk.findIndex((o) => o.id === placement.beside);
      if (anchorIdx < 0) throw new Error(`No panel "${placement.beside}" on the desk. Panel ids are in the desk note.`);
      at = anchorIdx + 1;
      // Two panels can only sit side by side if neither takes a full row.
      if (panelSize(desk[anchorIdx]!) === 'l') desk = desk.map((o, i) => (i === anchorIdx ? { ...o, size: 'm' as PanelSize } : o));
      if (panelSize(obj) === 'l') obj.size = 'm';
    }
    desk.splice(at, 0, obj);
    state.desk = desk;
    outcome = replaced ? `Moved and replaced ${panelName(replaced)} with ${panelName(obj)}.` : `Added ${panelName(obj)}.`;
  }
  outcome += ` It sits at ${describePosition(deskRows(), obj.id, shortName)}.`;
  markDeskScroll(obj.id);
  flashDesk(obj.id);
  return outcome;
}

/** Short label for position sentences ("beside Premium retention"). */
function shortName(id: string): string {
  const o = state.desk.find((x) => x.id === id);
  if (!o) return id;
  if (o.kind === 'record') return dataSource.get(o.entityType, o.entityId)?.title ?? o.entityId;
  if (o.kind === 'list') return `${entityType(o.entityType).plural} list`;
  if (o.kind === 'widget' || o.kind === 'insight') return o.title;
  if (o.kind === 'section') return `Section ${o.section.replace(' - ', ' – ')}`;
  return o.title ?? TREATIES[o.treatyId]?.label ?? 'Treaty table';
}

function describePanel(o: DeskObject): Record<string, unknown> {
  if (o.kind === 'table') {
    const reinsurer = VIEW_REINSURER.get(o.treatyId);
    const tab = Object.entries(AGENT_VIEW).find(([, v]) => v === o.view.tab)?.[0] ?? o.view.tab;
    return { kind: 'statement case table', statement: reinsurer ? latestStatement(reinsurer) : o.treatyId, tab };
  }
  if (o.kind === 'section') return { kind: 'tie-out card', statementLine: lineIdFor(o.treatyId, o.section), highlightDue: !!o.highlightDue };
  if (o.kind === 'insight') return { kind: 'insight', title: o.title };
  if (o.kind === 'record') return { kind: 'record', entity: o.entityType, id: o.entityId, highlight: o.highlight ?? null };
  if (o.kind === 'list') return { kind: 'list', entity: o.entityType, filters: o.filters, sort: o.sort ?? null, relatedTo: o.related ?? null, limit: o.limit ?? null };
  return { kind: o.widget, entity: o.entityType, title: o.title };
}

const ops: WorkspaceOps = {
  deskState: () => ({
    mode: state.deskMode,
    openIssue: state.deskMode === 'focus' ? (currentItem()?.title ?? null) : null,
    // Panel ids, sizes and positions let the agent place and arrange panels precisely.
    panels: state.desk.map((o) => ({ panel: o.id, size: panelSize(o), at: describePosition(deskRows(), o.id, shortName), ...describePanel(o) })),
    draft: state.draftOpen ? (state.draftSent ? 'sent' : 'open') : 'none',
    parkedInDrawer: state.drawer.length,
  }),

  showEntity(type, id, placement) {
    const t = entityType(type);
    const rec = dataSource.get(type, id);
    if (!rec) throw new Error(`No ${type} "${id}". Use list_entities to find ids.`);
    if (t.template === 'issue-case') {
      focusIssue(ATTENTION.find((a) => a.id === id)!);
      return `Opened issue: ${rec.title}`;
    }
    const view = t.template === 'statement-case' ? statementView(id) : undefined;
    if (view) {
      openTreatyContext(view);
      if (state.deskMode === 'browse' && !state.desk.some((o) => o.kind === 'table' && o.treatyId === view)) {
        const table = createTableObject(view);
        state.desk = [table, ...state.desk];
        state.focusTableId = table.id;
      }
      render();
      return `Opened statement ${rec.title}${state.deskMode === 'focus' ? ` (case: ${currentItem()?.title})` : ''}.`;
    }
    const line = t.template === 'tie-out-card' ? lineCase(id) : undefined;
    if (line) {
      openTreatyContext(line.view);
      focusSectionOnDesk(line.view, line.section, { highlightDue: false, keepTables: true });
      flashDesk('residual');
      return `Tie-out card for ${rec.title} is on the desk.`;
    }
    const outcome = placeGeneric({ id: `record-${type}-${id}`, kind: 'record', entityType: type, entityId: id }, placement);
    return `${outcome} (${rec.title})`;
  },

  showField(type, id, field) {
    const t = entityType(type);
    entityField(type, field);
    const line = t.template === 'tie-out-card' ? lineCase(id) : undefined;
    if (line) {
      openTreatyContext(line.view);
      focusSectionOnDesk(line.view, line.section, { highlightDue: field === 'due', keepTables: true });
      flashDesk('residual');
      return field === 'due' ? `Highlighted Due on ${id}.` : `Tie-out card for ${id} is on the desk; only Due can be highlighted on it.`;
    }
    const asRecord = t.template === 'record' || t.template === 'tie-out-card' || (t.template === 'statement-case' && !statementView(id));
    if (!asRecord) {
      throw new Error(`Fields on ${type} can't be highlighted. Use show_entity, or show_field on a statement line or record.`);
    }
    if (!dataSource.get(type, id)) throw new Error(`No ${type} "${id}".`);
    const outcome = placeGeneric({ id: `record-${type}-${id}`, kind: 'record', entityType: type, entityId: id, highlight: field });
    return `${outcome} Highlighted ${field}.`;
  },

  listEntities(type, filters, sort, related, limit, placement) {
    if (type === 'issue' && filters.length === 0 && !related) {
      showRoster({ quiet: true });
      return 'Attention roster shown.';
    }
    return placeGeneric({ id: `list-${type}`, kind: 'list', entityType: type, filters, sort, related, limit }, placement);
  },

  addWidget(kind, cfg, chatParts) {
    if (kind === 'table') {
      // A case table is a reinsurer's latest statement, shown by tab.
      const treatyId =
        cfg.entity_type === 'statement' && cfg.entity_id
          ? statementView(cfg.entity_id)
          : cfg.entity_type === 'reinsurer' && cfg.entity_id
            ? REINSURER_VIEW[cfg.entity_id]
            : undefined;
      if (!treatyId) {
        throw new Error('table needs entity_type "statement" (a reinsurer\'s latest statement) or "reinsurer", and entity_id.');
      }
      const view = AGENT_VIEW[cfg.view ?? 'tie-out'];
      if (!view) throw new Error(`Unknown view "${cfg.view}". Use ${Object.keys(AGENT_VIEW).join(', ')}.`);
      openTreatyContext(treatyId);
      let table = state.desk.find((o): o is TableDeskObject => o.kind === 'table' && !o.title && o.treatyId === treatyId);
      if (!table) {
        if (view === 'sections' && primarySection()?.treatyId === treatyId) {
          table = addTreatyTableBesideSection(treatyId, { section: null, tab: 'sections', highlightDue: true, exploredPeers: true });
        } else {
          table = createTableObject(treatyId);
          state.desk = [...state.desk, table];
        }
      }
      if (view === 'sections') state.demo.sawZoomOut = true;
      const enabled = new Set(table.view.enabledViews);
      enabled.add(view);
      patchTableView(table.id, { tab: view, section: null, exploredPeers: true, enabledViews: enabled }, view === 'sections' ? 'section' : 'tab');
      markDeskScroll();
      return `${recipe(view).label} tab of ${shortName(table.id)} is on the desk.`;
    }

    if (kind === 'calculation') {
      if (!cfg.metric || !cfg.entity_type || !cfg.entity_id) throw new Error('calculation needs metric, entity_type and entity_id.');
      const m = dataSource.metric(cfg.metric, cfg.entity_type, cfg.entity_id);
      const torResidual = cfg.metric === 'residual_share' && cfg.entity_id === lineIdFor('tor-qs-2025', 'A - EU');
      if (cfg.metric === 'residual_share') state.demo.sawResidualPct = true;
      if (cfg.placement === 'chat') {
        chatParts.push({
          type: 'calc',
          calc: m.calc,
          apply: torResidual
            ? { type: 'show-residual-insight' }
            : { type: 'add-metric-widget', metric: cfg.metric, entityType: cfg.entity_type, entityId: cfg.entity_id },
        });
        return `${m.label} = ${m.value}. Calculation chip attached to your reply.`;
      }
      if (torResidual) {
        openTreatyContext('tor-qs-2025');
        applyDeskOp({ type: 'show-residual-insight' });
        return `${m.label} = ${m.value}, pinned beside the section.`;
      }
      const lineView = cfg.entity_type === 'statement-line' ? lineCase(cfg.entity_id)?.view : undefined;
      if (lineView) openTreatyContext(lineView);
      const outcome = placeGeneric({
        id: `calc-${cfg.metric}-${cfg.entity_id}`,
        kind: 'widget',
        widget: 'calculation',
        entityType: cfg.entity_type,
        entityId: cfg.entity_id,
        metric: cfg.metric,
        title: `${m.label} · ${dataSource.get(cfg.entity_type, cfg.entity_id)?.title ?? cfg.entity_id}`,
      }, cfg.layout);
      return `${m.label} = ${m.value}. ${outcome}`;
    }

    // Ledger charts — always over policies, scoped by filters / related_to.
    if (kind === 'trend' || kind === 'retention' || kind === 'distribution') {
      const filters = cfg.filters ?? [];
      for (const fl of filters) resolveFieldPath('policy', fl.field);
      const scopeTitle = cfg.related ? ` · ${dataSource.get(cfg.related.type, cfg.related.id)?.title ?? cfg.related.id}` : '';
      let title: string;
      let measure: string | undefined;
      if (kind === 'trend') {
        measure = cfg.measure ?? 'gwp_written';
        if (!(measure in TREND_MEASURES)) {
          throw new Error(`trend measure must be one of ${Object.keys(TREND_MEASURES).join(', ')}.`);
        }
        // Validate the segment and scope now so a bad call errors instead of rendering an empty chart.
        trend(measure as TrendMeasure, { filters, related: cfg.related, segmentBy: cfg.segment_by });
        const label = TREND_MEASURES[measure as TrendMeasure].label;
        const lowerFirst = /^[A-Z][a-z]/.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label;
        title = `${cfg.cumulative ? `Cumulative ${lowerFirst}` : label}${cfg.segment_by ? ` by ${fieldPathLabel('policy', cfg.segment_by).split(' · ').pop()!.toLowerCase()}` : ''}`;
      } else if (kind === 'retention') {
        retention({ filters, related: cfg.related });
        title = 'Premium retention';
      } else {
        premiumBands({ filters, related: cfg.related });
        title = 'Premium distribution by policy size';
      }
      title = (cfg.title ?? title) + (cfg.title ? '' : scopeTitle);
      return placeGeneric({
        id: `${kind}-${measure ?? kind}-${cfg.segment_by ?? 'all'}-${cfg.related?.id ?? 'book'}`,
        kind: 'widget',
        widget: kind,
        entityType: 'policy',
        title,
        measure,
        segmentBy: cfg.segment_by,
        filters,
        related: cfg.related,
        from: cfg.from,
        to: cfg.to,
        cumulative: cfg.cumulative,
        bandMetric: cfg.band_metric,
      }, cfg.layout);
    }

    // kpi / breakdown
    const type = cfg.entity_type;
    if (!type) throw new Error(`${kind} needs entity_type.`);
    const agg = cfg.agg ?? (cfg.measure ? 'sum' : 'count');
    if (kind === 'breakdown' && !cfg.segment_by) throw new Error('breakdown needs segment_by (a dimension field).');
    const rows = dataSource.aggregate(type, cfg.measure ?? '', agg, cfg.filters ?? [], kind === 'breakdown' ? cfg.segment_by : undefined, cfg.related);
    const t = entityType(type);
    // Titles use the last label on a path ("policy.member" → "member"); keep acronyms like GWP.
    const lastLabel = (path: string) => fieldPathLabel(type, path).split(' · ').pop()!;
    const lower = (x: string) => (/^[A-Z][a-z]/.test(x) ? x[0]!.toLowerCase() + x.slice(1) : x);
    const measureLabel = cfg.measure ? lastLabel(cfg.measure) : t.plural;
    const segLabel = cfg.segment_by ? lastLabel(cfg.segment_by) : '';
    const relatedTitle = cfg.related ? dataSource.get(cfg.related.type, cfg.related.id)?.title : undefined;
    const title =
      cfg.title ??
      (kind === 'breakdown'
        ? `${agg === 'count' ? `${t.plural} count` : agg === 'avg' ? `Average ${lower(measureLabel)}` : measureLabel} by ${lower(segLabel)}`
        : `${agg === 'count' ? `${t.plural} count` : `${agg === 'avg' ? 'Average' : 'Total'} ${lower(measureLabel)}`}`) +
      (relatedTitle && !cfg.title ? ` · ${relatedTitle}` : '');
    const outcome = placeGeneric({
      id: `${kind}-${type}-${cfg.measure ?? 'count'}-${cfg.segment_by ?? 'all'}-${cfg.related?.id ?? 'all'}`,
      kind: 'widget',
      widget: kind,
      entityType: type,
      title,
      measure: cfg.measure,
      agg,
      segmentBy: cfg.segment_by,
      filters: cfg.filters ?? [],
      related: cfg.related,
    }, cfg.layout);
    return `${outcome} (${rows.length} ${kind === 'breakdown' ? 'groups' : 'value'})`;
  },

  setFilter(field, op, value) {
    const lists = state.desk.filter((o): o is ListDeskObject => o.kind === 'list');
    const table = primaryTable();
    const tableField = table ? recipe(table.view.tab).columns.find((c) => c.key === field) : undefined;
    if (table && tableField && (lists.length === 0 || state.focusTableId === table.id)) {
      const tab = table.view.tab;
      if (op === 'clear') {
        applyDeskOp({ type: 'clear-filters', tableId: table.id });
        return `Cleared filters on the ${recipe(tab).label} table.`;
      }
      if (tableField.role === 'measure') {
        if (op === '=' || op === '!=' || op === 'contains') throw new Error('Use >, >=, < or <= on a measure.');
        applyDeskOp({ type: 'set-threshold', viewId: tab, key: field, op, value: Number(value), tableId: table.id });
        return `Filtered ${recipe(tab).label} to ${tableField.label} ${op} ${value}.`;
      }
      if (op !== '=') throw new Error(`Dimension "${field}" on a treaty table takes op "=".`);
      const cols = new Set(table.view.columnsByView[tab]);
      cols.add(field);
      patchTableView(
        table.id,
        {
          columnsByView: { ...table.view.columnsByView, [tab]: cols },
          filtersByView: { ...table.view.filtersByView, [tab]: { ...table.view.filtersByView[tab], [field]: new Set([String(value)]) } },
        },
        field,
      );
      return `Filtered ${recipe(tab).label} to ${tableField.label} = ${value}.`;
    }
    const list = lists[lists.length - 1];
    if (!list) throw new Error('There is no list or treaty table on the desk to filter. Call list_entities first.');
    entityField(list.entityType, field);
    const others = list.filters.filter((x) => x.field !== field);
    const filters = op === 'clear' ? others : [...others, { field, op, value: value ?? '' }];
    placeGeneric({ ...list, filters, page: 0 });
    return `Updated the ${entityType(list.entityType).plural.toLowerCase()} list in place; it now has ${dataSource.list(list.entityType, filters).length} rows.`;
  },

  draftMessage(body) {
    if (state.deskMode === 'roster') throw new Error('Open an issue or an entity first; drafts sit on the desk.');
    if (!body.trim()) throw new Error('The draft body is empty.');
    state.draftBody = body.trim();
    state.demo.sawDraft = true;
    state.draftOpen = true;
    state.draftSent = false;
    markDeskScroll();
    render();
    return 'Draft is on the desk for the user to review and send.';
  },

  arrangeDesk(changes) {
    const ids = new Set(state.desk.map((o) => o.id));
    const check = (id: string) => {
      if (!ids.has(id)) throw new Error(`No panel "${id}" on the desk. Panels: ${[...ids].join(', ')}.`);
    };
    let desk = [...state.desk];
    if (changes.order?.length) {
      changes.order.forEach(check);
      const first = changes.order.map((id) => desk.find((o) => o.id === id)!);
      desk = [...first, ...desk.filter((o) => !changes.order!.includes(o.id))];
    }
    for (const { panel, size } of changes.sizes ?? []) {
      check(panel);
      if (!PANEL_SIZES.includes(size)) throw new Error(`Size must be one of ${PANEL_SIZES.join(', ')}.`);
      desk = desk.map((o) => (o.id === panel ? { ...o, size } : o));
    }
    if (changes.move) {
      check(changes.move.panel);
      const i = desk.findIndex((o) => o.id === changes.move!.panel);
      const j = i + changes.move.dir;
      if (j >= 0 && j < desk.length) [desk[i], desk[j]] = [desk[j]!, desk[i]!];
    }
    state.desk = desk;
    render();
    const rows = deskRows();
    return `Desk arranged. ${state.desk.map((o) => `${shortName(o.id)}: ${describePosition(rows, o.id, shortName)}`).join('; ')}.`;
  },

  removePanel(panel) {
    const o = state.desk.find((x) => x.id === panel);
    if (!o) throw new Error(`No panel "${panel}" on the desk.`);
    state.desk = state.desk.filter((x) => x.id !== panel);
    if (state.focusTableId === panel) state.focusTableId = primaryTable()?.id ?? null;
    render();
    return `Removed ${panelName(o)}.`;
  },

  nextIssue() {
    const keep = state.messages;
    focusNextIssue();
    state.messages = keep;
    render();
    return `Now on: ${currentItem()?.title ?? 'roster'}`;
  },
};

// Dev only: drive the same ops from the console.
if (import.meta.env.DEV) (window as unknown as { __deskOps: WorkspaceOps }).__deskOps = ops;

// ---------------------------------------------------------------------------
// Claude-backed chat (agent/claude.ts). Absent outside a Claude artifact,
// where the scripted replies above keep the prototype working.
// ---------------------------------------------------------------------------

let claudeSample: SampleFn | null = null;
let claudeBusy = false;
let pendingText = '';

let sampleChecked = false;
loadSample((fn) => {
  claudeSample = fn;
  sampleChecked = true;
  render();
});
// Outside a Claude artifact there is no window.claude and the callback never runs.
if (!(window as unknown as { claude?: unknown }).claude) sampleChecked = true;

function renderChatMode(): string {
  if (!sampleChecked) return '';
  return claudeSample
    ? `<div class="chat-mode is-live">Claude is operating the desk</div>`
    : `<div class="chat-mode" title="Claude runs only in the published claude.ai artifact">Scripted replies · Claude runs in the artifact</div>`;
}

function pendingBubble(): string {
  if (!claudeBusy) return '';
  return `<div class="bubble agent is-pending"><span class="bubble-text" data-pending-text>${esc(pendingText || 'Thinking…')}</span></div>`;
}

/** Tools must not leave their own chat messages — the agent's reply is the message. */
function quietOps(): WorkspaceOps {
  const wrap =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (...args: A): R => {
      const keep = state.messages;
      try {
        return fn(...args);
      } finally {
        state.messages = keep;
      }
    };
  return Object.fromEntries(
    Object.entries(ops).map(([k, fn]) => [k, wrap(fn as (...a: unknown[]) => unknown)]),
  ) as unknown as WorkspaceOps;
}

/** Log each tool call and its result, so a misfire shows exactly what the agent did. */
function traced(tools: SampleTool[]): SampleTool[] {
  return tools.map((t) => ({
    ...t,
    execute: (input: Record<string, unknown>) => {
      try {
        const out = t.execute(input);
        console.info('[desk agent] tool', t.name, input, '→', out);
        return out;
      } catch (e) {
        console.warn('[desk agent] tool', t.name, input, '→ error:', (e as Error).message);
        throw e;
      }
    },
  }));
}

async function claudeReply(userTextIn: string): Promise<void> {
  if (!claudeSample || claudeBusy) return;
  const text = userTextIn.trim();
  const history: SampleTurn[] = state.messages.slice(-12).map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    content: userText(m) || '(chip)',
  }));
  state.messages = [...state.messages, msg('user', text)];
  claudeBusy = true;
  pendingText = '';
  render();
  const parts: MessagePart[] = [];
  try {
    const { text: answer } = await claudeSample(
      [
        { role: 'user', content: agentRules(ACTIVE_SCOPE, USER_NAME, TODAY) },
        ...history,
        { role: 'user', content: `${text}\n\n[Desk now: ${JSON.stringify(ops.deskState())}]` },
      ],
      {
        cache: false,
        modelTier: 'quick',
        tools: traced(buildTools(ACTIVE_SCOPE, quietOps(), parts)),
        onText: ({ text: t }) => {
          pendingText = t;
          const el = app.querySelector('[data-pending-text]');
          if (el) el.textContent = t;
        },
      },
    );
    state.messages = [...state.messages, msg('agent', answer.trim(), parts)];
  } catch (e) {
    const err = e as SampleError & { message?: string };
    console.error('[desk agent] sample failed', err.code, err.message, err);
    if (err.code === 'cancelled') {
      // keep whatever the tools already did
    } else if (err.code && PERMANENT_SAMPLE_ERRORS.includes(err.code)) {
      claudeSample = null;
      state.messages = state.messages.slice(0, -1);
      claudeBusy = false;
      scriptedReply(text);
      return;
    } else {
      const note =
        err.code === 'rate_limited'
          ? 'Claude is rate-limited right now. Try again in a moment.'
          : `That didn’t go through (${err.code ?? 'unknown error'}). Try sending it again.`;
      state.messages = [...state.messages, msg('agent', err.text ? `${err.text.trim()} …(interrupted)` : note, parts)];
    }
  } finally {
    claudeBusy = false;
    pendingText = '';
    render();
  }
}

function agentReply(userTextIn: string): void {
  if (claudeSample) void claudeReply(userTextIn);
  else scriptedReply(userTextIn);
}

function sendCompose(): void {
  const text = state.compose.trim();
  if (!text) return;
  state.compose = '';
  agentReply(text);
}

function renderTopnav(): string {
  const drawerCount = state.drawer.length;
  const chatLabel = state.chatCollapsed ? 'Expand chat' : 'Collapse chat';
  return `<nav class="topnav">
    <a href="#gallery/issue">Gallery</a>
    <a href="#">Marketplace</a>
    <a href="#">Community</a>
    <a href="#">Ask AI</a>
    <div class="avatars"><span class="avatar"></span><span class="avatar"></span></div>
    <div class="topnav-tools">
      <button type="button" class="model-toggle${state.modelView ? ' is-on' : ''}" data-action="toggle-model" aria-pressed="${state.modelView}" title="Show each value as the object-model slot it comes from">Model view</button>
      <button type="button" class="icon-btn drawer-toggle${state.drawerOpen ? ' is-open' : ''}${drawerCount > 0 ? ' has-items' : ''}" data-action="toggle-drawer" aria-expanded="${state.drawerOpen}" aria-haspopup="dialog" aria-label="Drawer${drawerCount > 0 ? `, ${drawerCount} items` : ''}" title="Drawer">
        ${iconDrawer()}
        ${drawerCount > 0 ? `<span class="drawer-count">${drawerCount}</span>` : ''}
      </button>
      <button type="button" class="icon-btn chat-rail-btn${state.chatCollapsed ? '' : ' is-open'}" data-action="${state.chatCollapsed ? 'expand-chat' : 'collapse-chat'}" aria-label="${esc(chatLabel)}" title="${esc(chatLabel)}">
        ${iconPanelSidebar()}
      </button>
    </div>
  </nav>`;
}

function renderCompose(opts: { placeholder?: string; variant?: 'home' | 'chat' } = {}): string {
  const placeholder = opts.placeholder ?? 'Write a message…';
  const variant = opts.variant ?? 'home';
  return `<div class="compose-bar compose-bar--${variant}">
    <form class="compose-inner" data-action="compose">
      <button type="button" class="plus" aria-label="Add">+</button>
      <input name="message" type="text" placeholder="${esc(placeholder)}" value="${esc(state.compose)}" autocomplete="off" />
      <button type="submit" class="send" aria-label="Send">↑</button>
    </form>
  </div>`;
}

function renderRosterCards(): string {
  return sortedAttention()
    .map((item) => {
      const kind = KIND_LABEL[item.kind];
      const parked = state.drawer.some((c) => c.caseId === item.id);
      return `<button type="button" class="attention-card${kind ? '' : ' no-kind'}${parked ? ' is-parked' : ''}" data-open="${esc(item.id)}">
      ${kind ? `<span class="kind">${esc(kind)}</span>` : ''}
      <span class="attention-copy">
        <h2>${esc(item.title)}</h2>
        <p>${esc(item.detail)}</p>
        ${parked ? `<span class="parked-tag">In drawer</span>` : ''}
      </span>
      <span class="arrow-btn" aria-hidden="true">→</span>
    </button>`;
    })
    .join('');
}

function renderDrawerDropdown(): string {
  if (!state.drawerOpen) return '';
  const ranges: { id: DrawerRange; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'week', label: 'This week' },
    { id: 'last-week', label: 'Last week' },
    { id: 'month', label: 'This month' },
    { id: 'custom', label: 'Custom' },
  ];
  const rangeTabs = ranges
    .map(
      (r) =>
        `<button type="button" class="drawer-range${state.drawerRange === r.id ? ' is-active' : ''}" data-action="drawer-range" data-range="${r.id}">${esc(r.label)}</button>`,
    )
    .join('');

  const custom =
    state.drawerRange === 'custom'
      ? `<div class="drawer-custom">
          <label>From <input type="date" data-drawer-from value="${esc(state.drawerCustomFrom)}" /></label>
          <label>To <input type="date" data-drawer-to value="${esc(state.drawerCustomTo)}" /></label>
        </div>`
      : '';

  const visible = filteredDrawerClusters();
  const selectedCount = state.drawerSelected.filter((id) =>
    visible.some((c) => c.caseId === id),
  ).length;
  const allVisibleSelected =
    visible.length > 0 && visible.every((c) => state.drawerSelected.includes(c.caseId));

  const rows =
    visible.length === 0
      ? `<p class="drawer-empty">${
          state.drawer.length === 0
            ? 'Drawer’s empty — focused work parks here when you leave an issue.'
            : 'Nothing in this time range.'
        }</p>`
      : visible
          .map((c) => {
            const checked = state.drawerSelected.includes(c.caseId);
            const widgetCount = c.desk.length + (c.draftOpen ? 1 : 0);
            const draftNote = c.draftOpen && c.desk.length > 0 ? ' · draft' : '';
            return `<div class="drawer-row">
              <label class="drawer-check">
                <input type="checkbox" data-drawer-select="${esc(c.caseId)}" ${checked ? 'checked' : ''} />
                <span class="visually-hidden">Select</span>
              </label>
              <button type="button" class="drawer-open" data-open="${esc(c.caseId)}">
                <span class="kind">${esc(KIND_LABEL[c.kind] || 'Case')}</span>
                <span class="drawer-title">${esc(c.title)}</span>
                <span class="drawer-meta">${widgetCount} widget${widgetCount === 1 ? '' : 's'}${draftNote}</span>
              </button>
            </div>`;
          })
          .join('');

  const bulk =
    visible.length > 0
      ? `<div class="drawer-bulk">
          <label class="drawer-check drawer-check--all">
            <input type="checkbox" data-action="drawer-select-all" ${allVisibleSelected ? 'checked' : ''} />
            <span>Select all</span>
          </label>
          <button type="button" class="btn btn-outline" data-action="drawer-clear-selected" ${selectedCount === 0 ? 'disabled' : ''}>
            Clear selected${selectedCount > 0 ? ` (${selectedCount})` : ''}
          </button>
        </div>`
      : '';

  return `<div class="drawer-backdrop" data-action="close-drawer" aria-hidden="true"></div>
    <div class="drawer-dropdown" role="dialog" aria-label="Drawer" data-stop>
      <div class="drawer-head">
        <div class="drawer-ranges" role="tablist">${rangeTabs}</div>
        <button type="button" class="icon-btn drawer-close" data-action="close-drawer" aria-label="Close drawer">✕</button>
      </div>
      ${custom}
      <div class="drawer-list">${rows}</div>
      ${bulk}
    </div>`;
}

function sectionCell(r: TreatyObject['sections'][0], key: string): string {
  if (key === 'section') return esc(r.section);
  if (key === 'status') return esc(r.status);
  if (key === 'itd') return esc(r.itd);
  if (key === 'previous') return esc(r.previous);
  if (key === 'due') return esc(r.due);
  return '';
}

function signedCell(r: SignedLineRow, key: string): string {
  const v = r[key as keyof SignedLineRow];
  return esc(typeof v === 'string' ? v : '—');
}

function renderEmptyState(colspan: number, tableId: string, noun: string): string {
  return `<tr><td colspan="${colspan}" class="empty-cell">
    <div class="empty-state">
      <p class="empty-title">Nothing here matches those filters.</p>
      <p class="empty-copy">No ${esc(noun)} made it through. Clear your filters to reset the view, or show everything and start fresh.</p>
      <div class="empty-actions">
        <button type="button" class="btn" data-empty-op="clear-filters" data-table-id="${esc(tableId)}">Clear filters</button>
        <button type="button" class="btn primary" data-empty-op="show-all" data-table-id="${esc(tableId)}">Show all</button>
      </div>
    </div>
  </td></tr>`;
}

function roleHint(role: FieldRole): string {
  if (role === 'dimension') return 'dimension';
  if (role === 'date') return 'date';
  if (role === 'measure') return 'measure';
  return 'id';
}

function renderSettingsTypeahead(view: ViewState, focus: ViewId, disabled: boolean): string {
  const focused = recipe(focus);
  const selected = view.columnsByView[focus];
  const q = state.settingsQuery.trim().toLowerCase();
  const thresholds = view.thresholdsByView[focus] ?? [];

  const selectedRows = focused.columns
    .filter((c) => selected.has(c.key))
    .map(
      (c) => `<div class="selected-chip">
      <span>${esc(c.label)}</span>
      <button type="button" class="selected-chip-x" data-column-view="${esc(focus)}" data-key="${esc(c.key)}" ${disabled ? 'disabled' : ''} aria-label="Remove ${esc(c.label)}">✕</button>
    </div>`,
    )
    .join('');

  const thresholdChips = thresholds
    .map(
      (t) => `<div class="selected-chip selected-chip--threshold">
      <span>${esc(t.key)} ${esc(t.op)} ${t.value}</span>
      <button type="button" class="selected-chip-x" data-remove-threshold="${esc(focus)}" data-threshold-key="${esc(t.key)}" ${disabled ? 'disabled' : ''} aria-label="Remove threshold">✕</button>
    </div>`,
    )
    .join('');

  const addable = focused.columns.filter((c) => {
    if (selected.has(c.key)) return false;
    if (!q) return true;
    return c.label.toLowerCase().includes(q) || c.key.toLowerCase().includes(q);
  });

  const thresholdHint =
    focus === 'contracts' &&
    (!q || q.includes('loss') || q.includes('lr') || q.includes('threshold') || q.includes('10'))
      ? `<button type="button" class="typeahead-item" data-add-threshold="${esc(focus)}" data-threshold-key="lossRatio" data-threshold-op=">" data-threshold-value="10" ${disabled ? 'disabled' : ''}>
        <span>Filter: Loss ratio &gt; 10%</span>
        <span class="typeahead-meta">threshold</span>
      </button>`
      : '';

  const items =
    addable
      .map(
        (c) => `<button type="button" class="typeahead-item" data-column-view="${esc(focus)}" data-key="${esc(c.key)}" data-add-column="1" ${disabled ? 'disabled' : ''}>
        <span>${esc(c.label)}</span>
        <span class="typeahead-meta">${esc(roleHint(c.role))}</span>
      </button>`,
      )
      .join('') + thresholdHint;

  const list =
    state.settingsSearchOpen && !disabled
      ? `<div class="typeahead-list" data-typeahead-list>${items || `<p class="typeahead-empty">No matches</p>`}</div>`
      : '';

  return `<div class="settings-selected">${selectedRows}${thresholdChips || ''}</div>
    <div class="typeahead${state.settingsSearchOpen ? ' is-open' : ''}">
      <label class="typeahead-label">
        <span class="visually-hidden">Add column or filter</span>
        <input type="search" class="typeahead-input" data-settings-query placeholder="Add column or filter…" value="${esc(state.settingsQuery)}" ${disabled ? 'disabled' : ''} autocomplete="off" />
      </label>
      ${list}
    </div>`;
}

function renderConfirmRemoveModal(): string {
  if (state.modal !== 'confirm-remove' || !state.pendingRemoveId) return '';
  const panel = state.desk.find((o) => o.id === state.pendingRemoveId);
  const label =
    panel?.kind === 'table'
      ? (panel.title ?? treatyFor(panel)?.label ?? 'this panel')
      : panel?.kind === 'section'
        ? `Section: ${panel.section.replace(' - ', ' – ')}`
        : panel?.kind === 'insight' || panel?.kind === 'widget'
          ? panel.title
          : panel?.kind === 'record'
            ? `${entityType(panel.entityType).label} ${panel.entityId}`
            : panel?.kind === 'list'
              ? `${entityType(panel.entityType).plural} list`
              : 'this panel';
  return `<div class="modal-backdrop" data-action="close-modal">
    <div class="modal-card modal-card--confirm" data-stop role="dialog" aria-label="Remove panel">
      <div class="modal-head">
        <h3>Remove panel?</h3>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <p class="confirm-copy">Remove <strong>${esc(label)}</strong> from the desk? You can always ask the agent to bring it back.</p>
      <div class="modal-foot">
        <button type="button" class="btn" data-action="close-modal">Cancel</button>
        <button type="button" class="btn primary" data-action="confirm-remove">Remove</button>
      </div>
    </div>
  </div>`;
}

function renderActiveModal(table: TableDeskObject, obj: TreatyObject): string {
  if (state.modal === 'confirm-remove') return renderConfirmRemoveModal();
  if (state.modal !== 'settings') return '';
  const view = table.view;
  const focus = state.settingsFocus;
  const focusEnabled = view.enabledViews.has(focus);
  const tabChips = TREATY_VIEW_CATALOG.map((v) => {
    const on = view.enabledViews.has(v.id);
    const selected = focus === v.id;
    return `<div class="catalog-tab${selected ? ' selected' : ''}${on ? '' : ' is-off'}" data-settings-focus="${esc(v.id)}">
      <input type="checkbox" data-enable-view="${esc(v.id)}" ${on ? 'checked' : ''} ${on && view.enabledViews.size <= 1 ? 'disabled' : ''} aria-label="Show ${esc(v.label)} on desk" />
      <button type="button" class="catalog-tab-label" data-settings-focus="${esc(v.id)}">${esc(v.label)}</button>
    </div>`;
  }).join('');

  return `<div class="modal-backdrop" data-action="close-modal">
    <div class="modal-card modal-card--settings" data-stop role="dialog" aria-label="${esc(obj.label)} settings">
      <div class="modal-head">
        <h3>${esc(obj.label)}</h3>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close">✕</button>
      </div>
      <div class="catalog-tabs">${tabChips}</div>
      <div class="settings-body${focusEnabled ? '' : ' is-disabled'}">
        <h4 class="check-group-title">Columns & filters</h4>
        ${renderSettingsTypeahead(view, focus, !focusEnabled)}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn primary" data-action="close-modal">Apply</button>
      </div>
    </div>
  </div>`;
}

function facetChipLabel(field: FieldDef, selected: Set<string> | undefined, all: string[]): string {
  if (!selected || selected.size === 0) return `${field.label}: None`;
  if (selected.size === all.length) return `${field.label}: All`;
  if (selected.size === 1) return `${field.label}: ${[...selected][0]}`;
  return `${field.label}: ${selected.size} of ${all.length}`;
}

function renderDimFacet(viewId: ViewId, field: FieldDef, view: ViewState, obj: TreatyObject): string {
  const all = dimensionValues(viewId, field.key, obj);
  const selected = view.filtersByView[viewId][field.key] ?? new Set(all);
  const checks = all
    .map(
      (v) => `<label class="facet-option">
      <input type="checkbox" data-facet-view="${esc(viewId)}" data-facet-dim="${esc(field.key)}" data-facet-value="${esc(v)}" ${selected.has(v) ? 'checked' : ''} />
      <span>${esc(v)}</span>
    </label>`,
    )
    .join('');
  return `<details class="facet-chip${state.flash === field.key ? ' agent-touched' : ''}">
    <summary>
      <span class="facet-chip-label">${esc(facetChipLabel(field, selected, all))}</span>
      <span class="facet-chip-caret" aria-hidden="true">▾</span>
    </summary>
    <div class="facet-menu" role="group" aria-label="${esc(field.label)} filter">${checks}</div>
  </details>`;
}

function renderDateFacet(viewId: ViewId, field: FieldDef, view: ViewState): string {
  const range = view.dateRangeByView[viewId];
  return `<div class="date-chip">
    <span class="date-chip-label">${esc(field.label)}</span>
    <input type="date" data-date-view="${esc(viewId)}" data-date-bound="from" value="${esc(range?.from ?? '')}" aria-label="${esc(field.label)} from" />
    <span class="date-chip-sep">–</span>
    <input type="date" data-date-view="${esc(viewId)}" data-date-bound="to" value="${esc(range?.to ?? '')}" aria-label="${esc(field.label)} to" />
  </div>`;
}

function renderSectionPin(obj: TreatyObject, view: ViewState): string {
  if (!view.columnsByView.sections.has('section')) return '';
  const sectionLabel = view.section
    ? `Section: ${view.section.replace(' - ', ' – ')}`
    : 'Section: All';
  const options = [
    `<option value="">All sections</option>`,
    ...obj.sections.map(
      (s) =>
        `<option value="${esc(s.section)}"${view.section === s.section ? ' selected' : ''}>${esc(s.section)}</option>`,
    ),
  ].join('');
  return `<label class="section-chip${state.flash === 'section' ? ' agent-touched' : ''}">
    <span class="section-chip-label">${modelView.on ? phField('section', 'name') : esc(sectionLabel)}</span>
    <span class="section-chip-caret" aria-hidden="true">▾</span>
    <select data-action="section" aria-label="Section focus">${options}</select>
  </label>`;
}

function renderThresholdChips(viewId: ViewId, view: ViewState): string {
  const list = view.thresholdsByView[viewId] ?? [];
  return list
    .map(
      (t) =>
        `<span class="threshold-chip${state.flash === 'threshold' ? ' agent-touched' : ''}">${esc(t.key)} ${esc(t.op)} ${t.value}${t.key === 'lossRatio' ? '%' : ''}</span>`,
    )
    .join('');
}

function renderFilterToolbar(viewId: ViewId, view: ViewState, obj: TreatyObject): string {
  if (modelView.on) return filterBarSlots();
  const fields = activeFilterFields(viewId, view.columnsByView[viewId]);
  const parts: string[] = [];
  if (viewId === 'sections') {
    const pin = renderSectionPin(obj, view);
    if (pin) parts.push(pin);
  }
  for (const field of fields) {
    if (viewId === 'sections' && field.key === 'section') continue;
    if (isDateField(field)) parts.push(renderDateFacet(viewId, field, view));
    else if (isDimension(field)) parts.push(renderDimFacet(viewId, field, view, obj));
  }
  parts.push(renderThresholdChips(viewId, view));
  if (parts.length === 0) return '';
  return `<div class="table-toolbar">${parts.join('')}</div>`;
}

function tdCell(html: string, className?: string): string {
  const cls = className ? ` class="${esc(className)}"` : '';
  return `<td${cls}><span class="cell-text">${html}</span></td>`;
}

function cellClass(role: FieldRole, extra?: string): string | undefined {
  const parts = [role === 'measure' ? 'num' : '', extra ?? ''].filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}

function renderSectionsTable(obj: TreatyObject, view: ViewState, tableId: string): string {
  const colDefs = recipe('sections').columns;
  const cols = colDefs.filter((c) => view.columnsByView.sections.has(c.key));
  const filters = view.filtersByView.sections;
  const statusCol = view.columnsByView.sections.has('status');
  const rows = obj.sections.filter((r) => {
    if (view.section && r.section !== view.section) return false;
    return facetAllows(filters, 'status', r.status, statusCol);
  });

  const body =
    rows.length === 0
      ? renderEmptyState(Math.max(cols.length, 1), tableId, 'sections')
      : rows
          .map(
            (r) => `<tr class="${r.status === 'Open' ? 'open' : ''}">
      ${cols
        .map((c) => {
          const em = c.key === 'due' && r.dueEmphasis && view.highlightDue ? 'em' : undefined;
          return tdCell(caseSlot('sections', c.key, sectionCell(r, c.key)), cellClass(c.role, em));
        })
        .join('')}
    </tr>`,
          )
          .join('');

  return `${renderFilterToolbar('sections', view, obj)}
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.role === 'measure' ? ' class="num"' : ''}>${headerSlot(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${modelRows(body, cols.length)}</tbody>
      </table>
    </div>`;
}

function contractCell(r: ContractRow, key: string): string {
  if (key === 'lossRatioPct') return esc(r.lossRatio);
  return esc(r[key as keyof ContractRow]?.toString() ?? '');
}

function statementCell(r: StatementRow, key: string): string {
  if (key === 'dateIso') return esc(r.date);
  return esc(r[key as keyof StatementRow] ?? '');
}

function renderContracts(obj: TreatyObject, view: ViewState, tableId: string): string {
  const colDefs = recipe('contracts').columns;
  const cols = colDefs.filter((c) => view.columnsByView.contracts.has(c.key));
  const filters = view.filtersByView.contracts;
  const visible = view.columnsByView.contracts;
  const thresholds = view.thresholdsByView.contracts ?? [];
  const rows = obj.contracts.filter((r) => {
    if (!facetAllows(filters, 'reinsured', r.reinsured, visible.has('reinsured'))) return false;
    if (!facetAllows(filters, 'section', r.section, visible.has('section'))) return false;
    if (!facetAllows(filters, 'currency', r.currency, visible.has('currency'))) return false;
    if (!thresholdAllows(thresholds, 'lossRatio', r.lossRatioPct)) return false;
    return true;
  });

  const body =
    rows.length === 0
      ? renderEmptyState(Math.max(cols.length, 1), tableId, 'contracts')
      : rows
          .map(
            (r) =>
              `<tr>${cols.map((c) => tdCell(caseSlot('contracts', c.key, contractCell(r, c.key)), cellClass(c.role))).join('')}</tr>`,
          )
          .join('');

  return `${renderFilterToolbar('contracts', view, obj)}
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.role === 'measure' ? ' class="num"' : ''}>${headerSlot(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${modelRows(body, cols.length)}</tbody>
      </table>
    </div>`;
}

function inDateRange(iso: string, range: { from: string; to: string } | null): boolean {
  if (!range) return true;
  if (range.from && iso < range.from) return false;
  if (range.to && iso > range.to) return false;
  return true;
}

function renderStatements(obj: TreatyObject, view: ViewState, tableId: string): string {
  const colDefs = recipe('statements').columns;
  const cols = colDefs.filter((c) => view.columnsByView.statements.has(c.key));
  const filters = view.filtersByView.statements;
  const visible = view.columnsByView.statements;
  const range = visible.has('date') ? view.dateRangeByView.statements : null;
  const rows = obj.statements.filter((r) => {
    if (!facetAllows(filters, 'type', r.type, visible.has('type'))) return false;
    if (!facetAllows(filters, 'section', r.section, visible.has('section'))) return false;
    if (!facetAllows(filters, 'currency', r.currency, visible.has('currency'))) return false;
    if (
      r.premiumBasis !== '—' &&
      !facetAllows(filters, 'premiumBasis', r.premiumBasis, visible.has('premiumBasis'))
    ) {
      return false;
    }
    if (!facetAllows(filters, 'status', r.status, visible.has('status'))) return false;
    if (!inDateRange(r.dateIso, range)) return false;
    return true;
  });

  const body =
    rows.length === 0
      ? renderEmptyState(Math.max(cols.length, 1), tableId, 'statements')
      : rows
          .map(
            (r) =>
              `<tr>${cols.map((c) => tdCell(caseSlot('statements', c.key, statementCell(r, c.key)), cellClass(c.role))).join('')}</tr>`,
          )
          .join('');

  return `${renderFilterToolbar('statements', view, obj)}
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.role === 'measure' ? ' class="num"' : ''}>${headerSlot(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${modelRows(body, cols.length)}</tbody>
      </table>
    </div>`;
}

function renderSignedLines(obj: TreatyObject, view: ViewState, tableId: string): string {
  const colDefs = recipe('signed-lines').columns;
  const cols = colDefs.filter((c) => view.columnsByView['signed-lines'].has(c.key));
  const filters = view.filtersByView['signed-lines'];
  const visible = view.columnsByView['signed-lines'];
  const rows = obj.signedLines.filter((r) => {
    if (!facetAllows(filters, 'section', r.section, visible.has('section'))) return false;
    if (!facetAllows(filters, 'entity', r.entity, visible.has('entity'))) return false;
    if (!facetAllows(filters, 'commType', r.commType, visible.has('commType'))) return false;
    return true;
  });

  const body =
    rows.length === 0
      ? renderEmptyState(Math.max(cols.length, 1), tableId, 'signed lines')
      : rows
          .map(
            (r) =>
              `<tr>${cols.map((c) => tdCell(caseSlot('signed-lines', c.key, signedCell(r, c.key)), cellClass(c.role))).join('')}</tr>`,
          )
          .join('');

  return `${renderFilterToolbar('signed-lines', view, obj)}
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr>${cols.map((c) => `<th${c.role === 'measure' ? ' class="num"' : ''}>${headerSlot(c.label)}</th>`).join('')}</tr></thead>
        <tbody>${modelRows(body, cols.length)}</tbody>
      </table>
    </div>`;
}

function renderTableObject(table: TableDeskObject): string {
  const obj = treatyFor(table);
  if (!obj) {
    return `<section class="display-object"><p class="residual">Unknown treaty.</p></section>`;
  }
  const view = table.view;
  const tab = view.tab;
  const heading = table.title ?? obj.label;
  const showChrome = !table.title;

  const tableBody =
    tab === 'sections'
      ? renderSectionsTable(obj, view, table.id)
      : tab === 'signed-lines'
        ? renderSignedLines(obj, view, table.id)
        : tab === 'contracts'
          ? renderContracts(obj, view, table.id)
          : renderStatements(obj, view, table.id);

  return `<section class="display-object${state.flash === 'tab' || state.flash === 'residual' ? ' agent-touched' : ''}${table.title ? ' is-pane' : ''}" data-table-id="${esc(table.id)}">
    <div class="display-head">
      <div>
        <h3>${modelView.on ? phField('contract', 'name') : esc(heading)}</h3>
        ${
          showChrome
            ? `<div class="pills">
          <span class="pill">${labelSlot('Signed line (blended)')} <span class="pill--num">${modelView.on ? phField('contract', 'signedLineBlended') : esc(obj.signedLineBlended)}</span></span>
          <span class="pill">${modelView.on ? `${ui('label', 'Settlement')} ${phField('contract', 'settlementBasis')}` : `Settlement: ${esc(obj.settlement)}`}</span>
          <span class="pill">${modelView.on ? `${ui('label', 'Period')} ${phField('contract', 'period')}` : esc(obj.period)}</span>
        </div>`
            : `<div class="pills"><span class="pill">${esc(obj.label)}</span></div>`
        }
      </div>
      <div class="display-head-actions">
        <button type="button" class="icon-btn" data-action="open-settings" data-table-id="${esc(table.id)}" aria-label="Table settings">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.2 7.2 0 0 0-1.62-.94l-.36-2.54A.48.48 0 0 0 14 2h-4a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.56-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.65 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.13.23.4.32.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.25.41.48.41h4c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.09.48 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.03-1.58ZM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2Z"/>
          </svg>
        </button>
        <button type="button" class="icon-btn" data-action="request-remove" data-table-id="${esc(table.id)}" aria-label="Remove panel">✕</button>
      </div>
    </div>
    ${
      showChrome
        ? `<div class="residual${state.flash === 'residual' ? ' agent-touched' : ''}">
      <strong>${modelView.on ? ui('summary', obj.residualNote) : esc(obj.residualNote)}</strong>
      ${modelView.on ? '' : `<span class="scale">${esc(obj.residualScale)}</span>`}
    </div>`
        : ''
    }
    ${
      !table.title && view.enabledViews.size > 1
        ? `<div class="view-tabs" role="tablist">
      ${TREATY_VIEW_CATALOG.filter((v) => view.enabledViews.has(v.id))
        .map(
          (v) =>
            `<button type="button" role="tab" class="view-tab${tab === v.id ? ' active' : ''}" data-tab="${esc(v.id)}" data-table-id="${esc(table.id)}" aria-selected="${tab === v.id}">${tabSlot(v.id, v.label)}</button>`,
        )
        .join('')}
    </div>`
        : ''
    }
    ${tableBody}
  </section>`;
}

function renderSectionDeskObject(sectionObj: SectionDeskObject): string {
  const treaty = TREATIES[sectionObj.treatyId];
  if (!treaty) {
    return `<section class="section-object"><p class="residual">Unknown treaty.</p></section>`;
  }
  const row = treaty.sections.find((r) => r.section === sectionObj.section);
  if (!row) {
    return `<section class="section-object"><p class="residual">Unknown section.</p></section>`;
  }
  return renderSectionObject(sectionObj, treaty, row, {
    flash: state.flash === 'residual',
    showRemove: true,
    // The card is a statement line: one section of the reinsurer's latest statement.
    slots: modelView.on
      ? {
          title: phField('statement-line', 'section.name'),
          parent: `${phField('statement', 'name')} · ${phField('statement', 'period')}`,
          status: phField('statement-line', 'tieOut'),
          itd: phField('statement-line', 'itd'),
          previous: phField('statement-line', 'previous'),
          due: phField('statement-line', 'due'),
        }
      : undefined,
  });
}

function renderDeskObject(o: DeskObject): string {
  if (o.kind === 'table') return renderTableObject(o);
  if (o.kind === 'section') return renderSectionDeskObject(o);
  if (isGeneric(o)) return renderGenericObject(o);
  return renderInsightWidget(modelView.on ? slotInsight(o) : o, {
    flash: state.flash === 'residual',
    showRemove: true,
    interactiveLinks: true,
  });
}

/** Model view of an insight pin: subject and status become slots, calculation values become [measure]. */
function slotInsight(o: InsightDeskObject): InsightDeskObject {
  const blocks = (bs: InsightDeskObject['blocks']) => bs.map((b) => (b.type === 'calculation' ? slotCalc(b) : b));
  return {
    ...o,
    subjects: o.subjects?.map((sub) => ({ ...sub, label: '[reinsurer]', status: sub.status ? '[status] · [section]' : undefined, blocks: blocks(sub.blocks) })),
    blocks: blocks(o.blocks),
  };
}

function renderGenericObject(o: RecordDeskObject | ListDeskObject | WidgetDeskObject): string {
  const opts = { flash: state.flash === o.id };
  if (o.kind === 'record') return renderRecord(o, opts);
  if (o.kind === 'list') return renderList(o, opts);
  return renderWidget(o, opts);
}

/** Size class a panel renders at: its own choice, else its kind's default. */
function panelSize(o: DeskObject): PanelSize {
  if (o.size) return o.size;
  switch (o.kind) {
    case 'table':
      return o.title ? 'm' : 'l';
    case 'section':
      return 'l';
    case 'insight':
      return 'm';
    case 'record':
      return 'm';
    case 'list':
      return 'l';
    case 'widget':
      return o.widget === 'calculation' || o.widget === 'kpi' ? 's' : 'm';
  }
}

function deskRows(): Row[] {
  return packRows(state.desk.map((o) => ({ id: o.id, size: panelSize(o) })));
}

const SIZE_LABEL: Record<PanelSize, string> = { s: 'Small', m: 'Half width', l: 'Full width' };

/** Size + move controls, shared with the agent's arrange_desk. */
function renderPanelTools(o: DeskObject, idx: number): string {
  const size = panelSize(o);
  const sizes = PANEL_SIZES.map(
    (sz) =>
      `<button type="button" class="panel-tool${sz === size ? ' is-on' : ''}" data-panel-size="${esc(o.id)}" data-size="${sz}" aria-pressed="${sz === size}" title="${SIZE_LABEL[sz]}">${sz.toUpperCase()}</button>`,
  ).join('');
  return `<div class="panel-tools" role="group" aria-label="Arrange panel">
    <button type="button" class="panel-tool" data-panel-move="${esc(o.id)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Move earlier" aria-label="Move earlier">‹</button>
    <button type="button" class="panel-tool" data-panel-move="${esc(o.id)}" data-dir="1" ${idx === state.desk.length - 1 ? 'disabled' : ''} title="Move later" aria-label="Move later">›</button>
    <span class="panel-tools-sep" aria-hidden="true"></span>
    ${sizes}
  </div>`;
}

function renderDesk(): string {
  if (state.desk.length === 0) return '';
  const byId = new Map(state.desk.map((o, i) => [o.id, { o, i }]));
  const cell = (id: string) => {
    const { o, i } = byId.get(id)!;
    return `<div class="desk-cell size-${panelSize(o)}" data-cell="${esc(id)}">${renderPanelTools(o, i)}${renderDeskObject(o)}</div>`;
  };
  const rows = deskRows()
    .map((row) => {
      if (row.kind === 'full') return `<div class="desk-row is-full">${row.slots.map((sl) => (sl.kind === 'panel' ? cell(sl.id) : '')).join('')}</div>`;
      if (row.kind === 'quarters') return `<div class="desk-row is-quarters">${row.slots.map((sl) => (sl.kind === 'panel' ? cell(sl.id) : '')).join('')}</div>`;
      return `<div class="desk-row is-halves">${row.slots
        .map((sl) => (sl.kind === 'panel' ? cell(sl.id) : `<div class="desk-stack">${sl.ids.map(cell).join('')}</div>`))
        .join('')}</div>`;
    })
    .join('');
  return `<div class="desk-composition">${rows}</div>`;
}

function renderMessage(m: Message): string {
  const msgIdx = state.messages.indexOf(m);
  const inner = m.parts
    .map((p, partIdx) => {
      if (p.type === 'text') return `<span class="bubble-text">${esc(p.text)}</span>`;
      if (p.type === 'calc') {
        const menuOpen =
          !!p.apply && state.chipMenu?.msg === msgIdx && state.chipMenu.part === partIdx;
        const menu =
          menuOpen
            ? `<div class="chip-menu" role="menu">
                <button type="button" class="chip-menu-item" role="menuitem" data-chip-add-desk data-chip-msg="${msgIdx}" data-chip-part="${partIdx}">Add to desk</button>
              </div>`
            : '';
        if (!p.apply) {
          return `<div class="chat-calc-chip" aria-label="Calculation">
            ${renderCalculationBlock(p.calc, { compact: true })}
          </div>`;
        }
        return `<span class="readout-chip-wrap chat-calc-wrap">
          <button type="button" class="chat-calc-chip${menuOpen ? ' is-open' : ''}" data-chip-msg="${msgIdx}" data-chip-part="${partIdx}" aria-haspopup="menu" aria-expanded="${menuOpen}" title="Actions">
            ${renderCalculationBlock(p.calc, { compact: true })}
          </button>
          ${menu}
        </span>`;
      }
      if (!p.apply) {
        return `<span class="readout-chip readout-chip--static" title="${esc(p.label)}">
          <span class="readout-chip-label">${esc(p.label)}</span>
          <span class="readout-chip-value">${esc(p.value)}</span>
        </span>`;
      }
      const menuOpen =
        state.chipMenu?.msg === msgIdx && state.chipMenu.part === partIdx;
      const menu = menuOpen
        ? `<div class="chip-menu" role="menu">
            <button type="button" class="chip-menu-item" role="menuitem" data-chip-add-desk data-chip-msg="${msgIdx}" data-chip-part="${partIdx}">Add to desk</button>
          </div>`
        : '';
      return `<span class="readout-chip-wrap">
        <button type="button" class="readout-chip${menuOpen ? ' is-open' : ''}" data-chip-msg="${msgIdx}" data-chip-part="${partIdx}" aria-haspopup="menu" aria-expanded="${menuOpen}" title="Actions">
          <span class="readout-chip-label">${esc(p.label)}</span>
          <span class="readout-chip-value">${esc(p.value)}</span>
        </button>
        ${menu}
      </span>`;
    })
    .join(' ');
  return `<div class="bubble ${m.role}">${inner}</div>`;
}

function renderDraftPanel(): string {
  if (!state.draftOpen) return '';
  const sent = state.draftSent;
  const title = sent
    ? `<span class="draft-status-pill">Query sent</span>`
    : `<strong>Draft query</strong>`;
  const actions = sent
    ? `<button type="button" class="btn" data-action="review-draft">Review</button>`
    : `<button type="button" class="btn primary" data-action="send-draft">Send</button>
       <button type="button" class="btn" data-action="cancel-draft">Cancel</button>`;
  return `<div class="draft-panel${sent ? ' is-sent' : ''}" data-desk-widget="draft">
    <div class="draft-panel-head">
      ${title}
      <button type="button" class="icon-btn" data-action="cancel-draft" aria-label="Dismiss draft">✕</button>
    </div>
    <textarea class="draft-body" data-draft-body maxlength="2000" rows="3" ${sent ? 'readonly' : ''}>${esc(state.draftBody)}</textarea>
    <div class="draft-footer">${actions}</div>
  </div>`;
}

function renderToast(): string {
  if (!state.toast) return '';
  const undo = state.draftUndo
    ? `<button type="button" class="toast-undo" data-action="undo-dismiss">Undo</button>`
    : '';
  return `<div class="desk-toast" role="status">
    <span>${esc(state.toast.message)}</span>
    ${undo}
  </div>`;
}

function renderThread(): string {
  if (state.chatCollapsed) return '';

  const msgs = state.messages.map(renderMessage).join('');
  const used = new Set(
    state.messages.filter((m) => m.role === 'user').map((m) => userText(m).toLowerCase()),
  );
  const suggestions = activeSuggestions()
    .filter((s) => !used.has(s.toLowerCase()))
    .map((s) => `<button type="button" class="suggestion" data-suggest="${esc(s)}">${esc(s)}</button>`)
    .join('');

  return `<aside class="chat">
    <div class="chat-panel">
      ${renderChatMode()}
      <div class="thread-messages">${msgs}${pendingBubble()}</div>
      ${suggestions ? `<div class="suggestions">${suggestions}</div>` : ''}
    </div>
    ${renderCompose({ variant: 'chat' })}
  </aside>`;
}

function renderDeskSurface(): string {
  if (state.deskMode === 'roster') {
    const sortByUrgency = state.homeSort === 'urgency';
    const sortLabel = sortByUrgency
      ? 'Sorted by urgency — click to sort by date added'
      : 'Sorted by date added — click to sort by urgency';
    return `<div class="desk-roster">
      <header class="roster-hero">
        <h1>Good morning, ${esc(USER_NAME)}</h1>
        <div class="date">${esc(TODAY)}</div>
      </header>
      <div class="home-lead-row">
        <p class="home-lead">Open issues</p>
        <button type="button" class="icon-btn home-sort-btn" data-action="toggle-home-sort" aria-label="${esc(sortLabel)}" title="${esc(sortLabel)}">
          ${sortByUrgency ? iconSortUrgency() : iconSortDate()}
        </button>
      </div>
      <div class="attention-list">${renderRosterCards()}</div>
    </div>`;
  }

  const legend = state.modelView ? renderModelLegend() : '';
  if (state.deskMode === 'browse') {
    const desk = renderDesk();
    return `${legend}${desk || `<p class="home-lead">Nothing on the desk. Ask for a list or an entity.</p>`}
    ${renderDraftPanel()}`;
  }

  const item = currentItem();
  if (!item) {
    state.deskMode = 'roster';
    return renderDeskSurface();
  }
  const draft = renderDraftPanel();
  return `${legend}<div class="case-banner">
      <span class="kind">${esc(KIND_LABEL[item.kind] || 'Case')}</span>
      <div class="case-banner-copy">
        <h2>${modelView.on ? phField('issue', 'title') : esc(item.title)}</h2>
        <span class="meta">${modelView.on ? `${phField('issue', 'detail')} · ${ph('relationship', '→ statement', 'Issue · Statement · relationship')}` : esc(item.detail)}</span>
      </div>
    </div>
    ${renderDesk()}
    ${draft}`;
}

function renderCaseActions(): string {
  if (state.deskMode === 'browse') {
    return `<div class="case-actions">
    <button type="button" class="btn btn-outline btn-outline-bright" data-action="all-issues">All issues</button>
  </div>`;
  }
  if (state.deskMode !== 'focus') return '';
  return `<div class="case-actions">
    <button type="button" class="btn btn-outline btn-outline-bright" data-action="all-issues">All issues</button>
    <div class="case-actions-end">
      <button type="button" class="btn btn-outline btn-outline-bright" data-action="next-issue">Next issue</button>
      <button type="button" class="btn btn-outline btn-outline-bright" data-action="full-record">View full statement</button>
      <button type="button" class="btn primary" data-action="draft">Draft query</button>
    </div>
  </div>`;
}

function renderApp(): string {
  const table = primaryTable();
  const tid = caseTreatyId();
  const obj = tid ? TREATIES[tid] ?? null : null;

  const full = state.fullRecord
    ? `<div class="full-record" data-action="close-full">
        <div class="full-record-card" data-stop>
          <h2>${esc(obj?.label ?? 'Record')}</h2>
          <p>Canonical host for this data object — same tabs and tables, full chrome.</p>
          <button type="button" class="btn primary" data-action="close-full">Back to desk</button>
        </div>
      </div>`
    : '';

  const modals =
    state.modal === 'confirm-remove'
      ? renderConfirmRemoveModal()
      : table && obj
        ? renderActiveModal(table, obj)
        : '';

  return `<div class="case-page${state.chatCollapsed ? ' chat-collapsed' : ''}">${renderTopnav()}
    <main class="case-body">
      <div class="desk-stage">
        <section class="desk" aria-label="Desk">
          <div class="desk-scroll">
            ${renderDeskSurface()}
          </div>
          ${renderCaseActions()}
        </section>
      </div>
    </main>
    ${renderThread()}
    ${renderDrawerDropdown()}
    ${modals}
    ${full}
    ${renderToast()}
  </div>`;
}

// The component gallery is bundled into the desk (the Claude artifact is a single page), routed by hash.
const GALLERY_MOUNT = { base: 'gallery/', backHref: '#' };
window.addEventListener('hashchange', () => render());

function render(): void {
  modelView.set(state.modelView);
  if (location.hash.startsWith('#gallery')) {
    app.innerHTML = renderGallery(GALLERY_MOUNT);
    return;
  }
  app.innerHTML = renderApp();
  bind();
  if (pendingDeskScroll && state.deskMode !== 'roster') {
    pendingDeskScroll = false;
    scrollDeskToLatest(pendingScrollTarget);
    pendingScrollTarget = null;
  }
}

function bind(): void {
  app.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = ATTENTION.find((a) => a.id === btn.dataset.open);
      if (item) {
        state.drawerOpen = false;
        focusIssue(item);
      }
    });
  });

  app.querySelectorAll<HTMLInputElement>('[data-drawer-select]').forEach((input) => {
    input.addEventListener('change', () => {
      const id = input.dataset.drawerSelect!;
      if (input.checked) {
        if (!state.drawerSelected.includes(id)) state.drawerSelected = [...state.drawerSelected, id];
      } else {
        state.drawerSelected = state.drawerSelected.filter((x) => x !== id);
      }
      render();
    });
  });

  app.querySelectorAll<HTMLInputElement>('[data-drawer-from]').forEach((input) => {
    input.addEventListener('change', () => {
      state.drawerCustomFrom = input.value;
      render();
    });
  });
  app.querySelectorAll<HTMLInputElement>('[data-drawer-to]').forEach((input) => {
    input.addEventListener('change', () => {
      state.drawerCustomTo = input.value;
      render();
    });
  });

  app.querySelectorAll<HTMLElement>('[data-action]').forEach((el) => {
    const action = el.dataset.action!;
    if (action === 'compose' && el instanceof HTMLFormElement) {
      el.addEventListener('submit', (e) => {
        e.preventDefault();
        const input = el.querySelector('input');
        state.compose = input?.value ?? '';
        sendCompose();
      });
      const input = el.querySelector('input');
      input?.addEventListener('input', () => {
        state.compose = input.value;
      });
      return;
    }
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (action === 'close-modal') {
        if (el.hasAttribute('data-stop')) return;
        if (target.closest('[data-stop]') && target.closest('[data-action="close-modal"]') !== el) {
          return;
        }
        if (el.classList.contains('modal-backdrop') && target !== el) return;
        state.modal = null;
        state.settingsQuery = '';
        state.settingsSearchOpen = false;
        state.pendingRemoveId = null;
        render();
        return;
      }
      if (action === 'open-settings') {
        const tid = el.dataset.tableId;
        if (tid) state.focusTableId = tid;
        state.modal = 'settings';
        const t = primaryTable();
        if (t) state.settingsFocus = t.view.tab;
        state.settingsQuery = '';
        state.settingsSearchOpen = false;
        render();
        return;
      }
      if (action === 'request-remove') {
        e.stopPropagation();
        const id = el.dataset.tableId;
        if (id) requestRemovePanel(id);
        return;
      }
      if (action === 'confirm-remove') {
        confirmRemovePanel();
        return;
      }
      if (action === 'collapse-chat') {
        state.chatCollapsed = true;
        render();
        return;
      }
      if (action === 'expand-chat') {
        state.chatCollapsed = false;
        render();
        return;
      }
      if (action === 'toggle-model') {
        state.modelView = !state.modelView;
        render();
        return;
      }
      if (action === 'toggle-home-sort') {
        state.homeSort = state.homeSort === 'urgency' ? 'added' : 'urgency';
        render();
        return;
      }
      if (action === 'all-issues' || action === 'home') {
        showRoster();
        return;
      }
      if (action === 'next-issue') {
        focusNextIssue();
        return;
      }
      if (action === 'toggle-drawer') {
        state.drawerOpen = !state.drawerOpen;
        if (!state.drawerOpen) state.drawerSelected = [];
        render();
        return;
      }
      if (action === 'close-drawer') {
        state.drawerOpen = false;
        state.drawerSelected = [];
        render();
        return;
      }
      if (action === 'drawer-range') {
        const range = el.dataset.range as DrawerRange;
        if (range) state.drawerRange = range;
        render();
        return;
      }
      if (action === 'drawer-select-all') {
        const visible = filteredDrawerClusters();
        const allOn = visible.every((c) => state.drawerSelected.includes(c.caseId));
        if (allOn) {
          const drop = new Set(visible.map((c) => c.caseId));
          state.drawerSelected = state.drawerSelected.filter((id) => !drop.has(id));
        } else {
          const merge = new Set([...state.drawerSelected, ...visible.map((c) => c.caseId)]);
          state.drawerSelected = [...merge];
        }
        render();
        return;
      }
      if (action === 'drawer-clear-selected') {
        clearSelectedDrawerClusters();
        return;
      }
      if (action === 'drawer-remove') {
        const id = el.dataset.caseId;
        if (id) removeDrawerCluster(id);
        return;
      }
      if (action === 'full-record') {
        state.fullRecord = true;
        render();
      }
      if (action === 'close-full') {
        if (target.closest('[data-stop]') && !target.closest('[data-action="close-full"]')) return;
        state.fullRecord = false;
        render();
      }
      if (action === 'draft') {
        state.demo.sawDraft = true;
        state.draftOpen = true;
        state.draftSent = false;
        markDeskScroll();
        render();
      }
      if (action === 'cancel-draft') {
        dismissDraftWidget();
        return;
      }
      if (action === 'undo-dismiss') {
        undoDismissDraft();
        return;
      }
      if (action === 'review-draft') {
        state.draftSent = false;
        render();
        const ta = app.querySelector<HTMLTextAreaElement>('[data-draft-body]');
        ta?.focus();
        return;
      }
      if (action === 'send-draft') {
        const ta = app.querySelector<HTMLTextAreaElement>('[data-draft-body]');
        if (ta) state.draftBody = ta.value;
        state.demo.sawDraft = true;
        state.draftOpen = true;
        state.draftSent = true;
        state.messages = [
          ...state.messages,
          msg('user', 'Sent the query draft.'),
          msg(
            'agent',
            'Query sent — marked under query.',
          ),
        ];
        markDeskScroll();
        render();
      }
      if (action === 'section' && el instanceof HTMLSelectElement) {
        /* handled below */
      }
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tid = btn.dataset.tableId;
      if (tid) state.focusTableId = tid;
      patchTableView(tid, { tab: btn.dataset.tab as DeskTab });
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-insight-op]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const op = btn.dataset.insightOp;
      const table = primaryTable();
      if (op === 'reveal-source' && table) {
        applyDeskOp({ type: 'highlight-residual', tableId: table.id });
        return;
      }
      if (op === 'draft-from-narrative') {
        state.draftOpen = true;
        render();
      }
    });
  });

  const sectionSelect = app.querySelector<HTMLSelectElement>('[data-action="section"]');
  sectionSelect?.addEventListener('change', () => {
    patchTableView(undefined, { section: sectionSelect.value || null });
  });

  app.querySelectorAll<HTMLInputElement>('[data-facet-view]').forEach((input) => {
    input.addEventListener('change', () => {
      toggleDimValue(
        input.dataset.facetView as ViewId,
        input.dataset.facetDim!,
        input.dataset.facetValue!,
      );
    });
  });

  app.querySelectorAll<HTMLInputElement>('[data-date-view]').forEach((input) => {
    input.addEventListener('change', () => {
      const table = primaryTable();
      if (!table) return;
      const viewId = input.dataset.dateView as ViewId;
      const bound = input.dataset.dateBound as 'from' | 'to';
      const prev = table.view.dateRangeByView[viewId] ?? { from: '', to: '' };
      const next = { ...prev, [bound]: input.value };
      patchTableView(table.id, {
        dateRangeByView: { ...table.view.dateRangeByView, [viewId]: next },
      });
    });
  });

  app.querySelectorAll<HTMLElement>('[data-add-column]').forEach((el) => {
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      const viewId = el.getAttribute('data-column-view') as ViewId;
      const key = el.getAttribute('data-key')!;
      const table = primaryTable();
      if (!table || table.view.columnsByView[viewId].has(key)) return;
      toggleColumn(viewId, key);
      state.settingsSearchOpen = true;
    });
  });

  app.querySelectorAll<HTMLButtonElement>('.selected-chip-x[data-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const viewId = btn.dataset.columnView as ViewId;
      const key = btn.dataset.key!;
      const table = primaryTable();
      if (!table || !table.view.columnsByView[viewId].has(key)) return;
      toggleColumn(viewId, key);
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-add-threshold]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      applyDeskOp({
        type: 'set-threshold',
        viewId: btn.dataset.addThreshold as ViewId,
        key: btn.dataset.thresholdKey!,
        op: (btn.dataset.thresholdOp as MeasureThreshold['op']) ?? '>',
        value: Number(btn.dataset.thresholdValue ?? 10),
      });
      state.modal = null;
      state.settingsQuery = '';
      state.settingsSearchOpen = false;
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-remove-threshold]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const table = primaryTable();
      if (!table) return;
      const viewId = btn.dataset.removeThreshold as ViewId;
      const key = btn.dataset.thresholdKey!;
      const list = (table.view.thresholdsByView[viewId] ?? []).filter((t) => t.key !== key);
      patchTableView(table.id, {
        thresholdsByView: { ...table.view.thresholdsByView, [viewId]: list },
      });
    });
  });

  const settingsQuery = app.querySelector<HTMLInputElement>('[data-settings-query]');
  settingsQuery?.addEventListener('focus', () => {
    if (!state.settingsSearchOpen) {
      state.settingsSearchOpen = true;
      const pos = settingsQuery.selectionStart;
      render();
      const again = app.querySelector<HTMLInputElement>('[data-settings-query]');
      again?.focus();
      if (pos != null) again?.setSelectionRange(pos, pos);
    }
  });
  settingsQuery?.addEventListener('input', () => {
    state.settingsQuery = settingsQuery.value;
    state.settingsSearchOpen = true;
    const pos = settingsQuery.selectionStart;
    render();
    const again = app.querySelector<HTMLInputElement>('[data-settings-query]');
    again?.focus();
    if (pos != null) again?.setSelectionRange(pos, pos);
  });
  settingsQuery?.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (!state.settingsSearchOpen) return;
      // Keep open if focus moved into the list (mousedown on item).
      const active = document.activeElement;
      if (active?.closest?.('[data-typeahead-list]')) return;
      state.settingsSearchOpen = false;
      render();
    }, 120);
  });

  app.querySelectorAll<HTMLInputElement>('[data-enable-view]').forEach((input) => {
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('change', (e) => {
      e.stopPropagation();
      toggleViewEnabled(input.dataset.enableView as ViewId);
    });
  });

  app.querySelectorAll<HTMLElement>('[data-settings-focus]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if ((e.target as HTMLElement).closest('input[data-enable-view]')) return;
      const id = el.dataset.settingsFocus as ViewId;
      if (state.settingsFocus === id) return;
      state.settingsFocus = id;
      state.settingsQuery = '';
      render();
    });
  });

  app.querySelector('.modal-card')?.addEventListener('click', (e) => e.stopPropagation());

  app.querySelectorAll<HTMLButtonElement>('[data-panel-move]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      ops.arrangeDesk({ move: { panel: btn.dataset.panelMove!, dir: btn.dataset.dir === '-1' ? -1 : 1 } });
      app.querySelector<HTMLElement>(`[data-panel-move="${CSS.escape(btn.dataset.panelMove!)}"][data-dir="${btn.dataset.dir}"]`)?.focus();
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-panel-size]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      ops.arrangeDesk({ sizes: [{ panel: btn.dataset.panelSize!, size: btn.dataset.size as PanelSize }] });
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-list-page]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.listPage!;
      const page = Number(btn.dataset.page);
      state.desk = state.desk.map((o) => (o.kind === 'list' && o.id === id ? { ...o, page } : o));
      render();
    });
  });

  app.querySelectorAll<HTMLElement>('[data-related-list]').forEach((chip) => {
    chip.addEventListener('click', () => {
      ops.listEntities(chip.dataset.relatedList!, [], undefined, {
        type: chip.dataset.relatedType!,
        id: chip.dataset.relatedId!,
      });
    });
  });

  app.querySelectorAll<HTMLElement>('[data-entity-open]').forEach((row) => {
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        ops.showEntity(row.dataset.entityOpen!, row.dataset.entityId!);
      } catch {
        /* stale row */
      }
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-suggest]').forEach((btn) => {
    btn.addEventListener('click', () => {
      agentReply(btn.dataset.suggest!);
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-chip-msg]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const mi = Number(btn.dataset.chipMsg);
      const pi = Number(btn.dataset.chipPart);
      if (state.chipMenu?.msg === mi && state.chipMenu.part === pi) {
        state.chipMenu = null;
      } else {
        state.chipMenu = { msg: mi, part: pi };
      }
      render();
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-chip-add-desk]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const mi = Number(btn.dataset.chipMsg);
      const pi = Number(btn.dataset.chipPart);
      const part = state.messages[mi]?.parts[pi];
      if ((part?.type === 'chip' || part?.type === 'calc') && part.apply) {
        applyDeskOp(part.apply);
      } else {
        state.chipMenu = null;
        render();
      }
    });
  });

  if (state.chipMenu) {
    const closeMenu = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.readout-chip-wrap')) return;
      state.chipMenu = null;
      render();
    };
    window.setTimeout(() => {
      document.addEventListener('click', closeMenu, { once: true });
    }, 0);
  }

  app.querySelectorAll<HTMLButtonElement>('[data-empty-op]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const op = btn.dataset.emptyOp as 'clear-filters' | 'show-all';
      applyDeskOp({ type: op, tableId: btn.dataset.tableId });
    });
  });

  app.querySelectorAll<HTMLElement>('[data-table-id].display-object').forEach((el) => {
    el.addEventListener('click', () => {
      const tid = el.getAttribute('data-table-id');
      if (tid && tid !== state.focusTableId) {
        state.focusTableId = tid;
        render();
      }
    });
  });
}

// Chart hover tooltip — one floating element driven by data-tip on chart hit targets.
const chartTip = document.createElement('div');
chartTip.className = 'chart-tip';
chartTip.hidden = true;
document.body.append(chartTip);
document.addEventListener('mousemove', (e) => {
  const hit = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | SVGElement | null;
  const tip = hit?.getAttribute('data-tip');
  if (!tip) {
    chartTip.hidden = true;
    return;
  }
  const [head, ...rest] = tip.split('\n');
  chartTip.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = head ?? '';
  chartTip.append(strong, rest.join('\n'));
  chartTip.hidden = false;
  const pad = 14;
  const { innerWidth: vw, innerHeight: vh } = window;
  const r = chartTip.getBoundingClientRect();
  chartTip.style.left = `${Math.min(e.clientX + pad, vw - r.width - 8)}px`;
  chartTip.style.top = `${Math.min(e.clientY + pad, vh - r.height - 8)}px`;
});


render();
