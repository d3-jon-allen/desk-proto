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
  entityTypes: ['policy', 'member', 'treaty', 'reinsurer'],
  describe: 'claims incurred ÷ policy GWP across everything joined to the entity',
};

export const DESK_SCOPE: Scope = {
  id: 'desk',
  label: 'Monitoring desk',
  entityTypes: ['issue', 'reinsurer', 'treaty', 'section', 'contract', 'member', 'policy', 'claim', 'referral'],
  widgets: ['table', 'calculation', 'kpi', 'breakdown', 'trend', 'retention', 'distribution'],
  metrics: [
    { name: 'residual_share', entityTypes: ['section'], describe: 'Due ÷ ITD on a section' },
    { name: 'rate_on_line', entityTypes: ['policy'], describe: 'GWP ÷ limit on a policy' },
    LOSS_RATIO,
  ],
  rules: `- "Residual" is the unreconciled Due amount on a section after the statement tie-out. Tolerance is €1.
- Issues are the attention list. Opening a treaty that has an issue opens that issue's case desk.
- "More context" on a tie-out break or a section = the treaty's sections table under the section (add_widget table, view sections) so the peer sections show beside the break. On a record, context = list_entities of what's Connected to it.
- Underwriting and reinsurance connect through members: each member's program cedes to one treaty, so policy.treaty and member.treaty lead to treaty.reinsurer. Phrases like "Torgus policies", "claims for this member" or "referrals ceded to Allianz" are joins: use related_to (or a link path filter) rather than a text search.
- Treaty loss ratios by cedant and section live on contract.lossRatio; underwriting loss ratios come from the loss_ratio metric.
- The prototype's today is 9 Feb 2025; "this quarter" ends 2025-03-31. Dates are ISO YYYY-MM-DD in filters.
- Monthly history (trend, retention, distribution widgets) defaults to the last 12 months, 2024-02 to 2025-01; pass from "2023-02" for the full two years (the first year is the book ramping up). Policies are new business or renewals; terms that didn't renew show as lost premium in their expiry month.`,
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
