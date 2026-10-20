/**
 * Scope = configuration of what the agent can see and operate.
 * The agent's tool schemas (type / widget / metric enums) are generated
 * from the active scope, so switching scope changes its action space
 * without code changes.
 */

import { ENTITY_TYPES, type EntityType } from './entity.ts';

export type WidgetKind = 'table' | 'calculation' | 'kpi' | 'breakdown';

export interface Scope {
  id: string;
  label: string;
  entityTypes: string[];
  widgets: WidgetKind[];
  /** Metric names add_widget('calculation') accepts, with the entity type each needs. */
  metrics: { name: string; entityType: string; describe: string }[];
  /** Domain notes added to the agent's standing instructions. */
  rules: string;
}

export const DESK_SCOPE: Scope = {
  id: 'desk',
  label: 'Monitoring desk',
  entityTypes: ['issue', 'treaty', 'section', 'policy'],
  widgets: ['table', 'calculation', 'kpi', 'breakdown'],
  metrics: [
    { name: 'residual_share', entityType: 'section', describe: 'Due ÷ ITD on a section' },
    { name: 'rate_on_line', entityType: 'policy', describe: 'GWP ÷ limit on a policy' },
  ],
  rules: `- "Residual" is the unreconciled Due amount on a section after the statement tie-out. Tolerance is €1.
- Issues are the attention list. Opening a treaty that has an issue opens that issue's case desk.
- The prototype's today is 9 Feb 2025; "this quarter" ends 2025-03-31. Dates are ISO YYYY-MM-DD in filters.`,
};

/** Declared to show scope is config only — not wired into the UI. */
export const UNDERWRITING_SCOPE: Scope = {
  id: 'underwriting',
  label: 'Underwriting',
  entityTypes: ['policy'],
  widgets: ['kpi', 'breakdown', 'calculation'],
  metrics: [{ name: 'rate_on_line', entityType: 'policy', describe: 'GWP ÷ limit on a policy' }],
  rules: '- The prototype\'s today is 9 Feb 2025. Dates are ISO YYYY-MM-DD in filters.',
};

export const ACTIVE_SCOPE: Scope = DESK_SCOPE;

export function scopeTypes(scope: Scope): EntityType[] {
  return scope.entityTypes.map((id) => ENTITY_TYPES[id]!).filter(Boolean);
}
