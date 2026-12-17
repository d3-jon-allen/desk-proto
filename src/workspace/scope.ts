/**
 * Scope = configuration of what the agent can see and operate.
 * The agent's tool schemas (type / widget / metric enums) are generated
 * from the active scope, so switching scope changes its action space
 * without code changes.
 */

import { ENTITY_TYPES, type EntityType } from './entity.ts';

export type WidgetKind = 'table' | 'calculation' | 'kpi' | 'breakdown' | 'trend' | 'retention' | 'distribution';

export interface Scope {
  id: string;
  label: string;
  entityTypes: string[];
  widgets: WidgetKind[];
  /** Metric names add_widget('calculation') accepts, with the entity types each works on. */
  metrics: { name: string; entityTypes: string[]; describe: string }[];
  /** Domain notes added to the agent's standing instructions. */
  rules: string;
}

const LOSS_RATIO = {
  name: 'loss_ratio',
  entityTypes: ['policy', 'member', 'carrier'],
  describe: 'claims incurred ÷ policy GWP across the underwriting book joined to the entity',
};

const NET_CASH = {
  name: 'net_cash',
  entityTypes: ['participation', 'section', 'reinsurer', 'contract'],
  describe: 'the premium waterfall: ceded premium − ceding commission − brokerage − FET − funds withheld = net cash to reinsurer',
};

export const DESK_SCOPE: Scope = {
  id: 'desk',
  label: 'Monitoring desk',
  entityTypes: [
    'issue',
    'broker',
    'carrier',
    'reinsurer',
    'treaty',
    'contract',
    'section',
    'participation',
    'statement',
    'statement-line',
    'transaction',
    'member',
    'policy',
    'claim',
    'referral',
  ],
  widgets: ['table', 'calculation', 'kpi', 'breakdown', 'trend', 'retention', 'distribution'],
  metrics: [
    { name: 'residual_share', entityTypes: ['statement-line'], describe: 'Due ÷ ITD on a statement line' },
    NET_CASH,
    { name: 'rate_on_line', entityTypes: ['policy'], describe: 'GWP ÷ limit on a policy' },
    LOSS_RATIO,
  ],
  rules: `- Reinsurance model: broker arranges a treaty; a treaty holds contracts by year (WAQS = whole-account quota share); a contract has sections (section = signed line, one per cedant entity / carrier) and per-reinsurer statements; a participation is one reinsurer's share of one section; a statement (contract × period × reinsurer) contains transactions and has one statement line per section.
- Premium waterfall per participation: subject premium × cession rate × share = ceded premium; ceded − ceding commission − brokerage − FET − funds withheld = net cash to reinsurer (net_cash metric).
- Tie-out is a check, not a stored object: per statement line, ITD reported less previously reported should leave nothing; what's left is Due ("residual"), and the line is Open. Tolerance is €1. A statement's residual is the sum of its open lines.
- Issues are the attention list. Opening a reinsurer's latest statement (or its issue) opens the case view: section cards are that statement's lines.
- "More context" on a tie-out break = the statement's tie-out tab under the card (add_widget table, view tie-out) so peer sections show beside the break. On a record, context = list_entities of what's Connected to it.
- Underwriting connects through carriers: a member writes on one carrier's paper and that carrier is the cedant entity on sections, so policy → member → carrier → section → participation → reinsurer (or section → statement line → statement). Phrases like "Torgus policies" or "claims for this member" are joins: use related_to (or a link path filter) rather than a text search.
- Loss ratio is a section measure on the reinsurance side; underwriting loss ratios come from the loss_ratio metric.
- The prototype's today is 9 Feb 2025; "this quarter" ends 2025-03-31. Dates are ISO YYYY-MM-DD in filters.
- Trend, retention and distribution widgets chart policies (filters / related_to choose which). Monthly history defaults to the last 12 months, 2024-02 to 2025-01; pass from "2023-02" for the full two years (the first year is the book ramping up). Policies are new business or renewals; terms that didn't renew show as lost premium in their expiry month.`,
};

/** Declared to show scope is config only — not wired into the UI. */
export const UNDERWRITING_SCOPE: Scope = {
  id: 'underwriting',
  label: 'Underwriting',
  entityTypes: ['member', 'policy', 'claim', 'referral'],
  widgets: ['kpi', 'breakdown', 'calculation', 'trend', 'retention', 'distribution'],
  metrics: [
    { name: 'rate_on_line', entityTypes: ['policy'], describe: 'GWP ÷ limit on a policy' },
    { ...LOSS_RATIO, entityTypes: ['policy', 'member'] },
  ],
  rules: '- The prototype\'s today is 9 Feb 2025. Dates are ISO YYYY-MM-DD in filters.',
};

export const ACTIVE_SCOPE: Scope = DESK_SCOPE;

export function scopeTypes(scope: Scope): EntityType[] {
  return scope.entityTypes.map((id) => ENTITY_TYPES[id]!).filter(Boolean);
}
