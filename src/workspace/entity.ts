/**
 * Entity types — the typed catalog the agent and the templates share.
 * A type declares its fields (role + display format) and which template
 * renders it. Data never lives here; see datasource.ts.
 */

import type { FieldDef } from '../schema.ts';

export type FieldFormat = 'text' | 'money' | 'usd' | 'date' | 'pct';

export interface EntityField extends FieldDef {
  format?: FieldFormat;
}

/** Which page template opens an entity of this type. */
export type TemplateId =
  /** Attention roster card → existing case desk. */
  | 'issue-case'
  /** Existing treaty table (sections / signed lines / contracts / statements tabs). */
  | 'treaty-table'
  /** Existing section focus card (measure strip). */
  | 'section-card'
  /** Generic object-detail shell: context band + key-value body. */
  | 'record';

export interface EntityType {
  id: string;
  label: string;
  plural: string;
  /** One line for the agent: what it is and what an id looks like. */
  describe: string;
  /** Field used as the display title. */
  titleField: string;
  /** Fields shown in the record context band (detail template). */
  contextFields?: string[];
  fields: EntityField[];
  template: TemplateId;
}

const f = (
  key: string,
  label: string,
  role: FieldDef['role'],
  format: FieldFormat = 'text',
  values?: string[],
): EntityField => ({ key, label, role, format, values, defaultOn: true });

export const ENTITY_TYPES: Record<string, EntityType> = {
  issue: {
    id: 'issue',
    label: 'Issue',
    plural: 'Issues',
    describe: 'An item on the attention list (the case layer). Opening one restores its parked desk. Ids like "tor-fix".',
    titleField: 'title',
    template: 'issue-case',
    fields: [
      f('id', 'Id', 'id'),
      f('kind', 'Kind', 'dimension', 'text', ['resolve', 'chase', 'review', 'watch', 'wait']),
      f('title', 'Title', 'id'),
      f('detail', 'Detail', 'id'),
      f('treatyId', 'Treaty', 'id'),
    ],
  },
  treaty: {
    id: 'treaty',
    label: 'Treaty',
    plural: 'Treaties',
    describe: 'A reinsurance treaty with tabs for sections, signed lines, contracts and statements. Ids like "tor-qs-2025".',
    titleField: 'label',
    template: 'treaty-table',
    fields: [
      f('id', 'Id', 'id'),
      f('reinsurer', 'Reinsurer', 'dimension'),
      f('label', 'Treaty', 'id'),
      f('period', 'Period', 'id'),
      f('settlement', 'Settlement', 'dimension', 'text', ['Funds withheld', 'Cash']),
      f('signedLineBlended', 'Signed line (blended)', 'id'),
      f('openSections', 'Open sections', 'measure'),
    ],
  },
  section: {
    id: 'section',
    label: 'Section',
    plural: 'Sections',
    describe: 'One section of a treaty with its statement tie-out (ITD, previously reported, Due). Ids are "<treatyId>/<section>", e.g. "tor-qs-2025/A - EU".',
    titleField: 'title',
    template: 'section-card',
    fields: [
      f('reinsurer', 'Reinsurer', 'dimension'),
      f('treatyId', 'Treaty', 'id'),
      f('section', 'Section', 'dimension'),
      f('status', 'Status', 'dimension', 'text', ['Open', 'Tied']),
      f('itd', 'ITD', 'measure', 'money'),
      f('previous', 'Previously reported', 'measure', 'money'),
      f('due', 'Due', 'measure', 'money'),
    ],
  },
  policy: {
    id: 'policy',
    label: 'Policy',
    plural: 'Policies',
    describe: 'An insurance policy written by a program member. Ids are policy numbers like "PL-24100".',
    titleField: 'insured',
    template: 'record',
    contextFields: ['member', 'lob', 'status', 'expiry'],
    fields: [
      f('policyNumber', 'Policy number', 'id'),
      f('insured', 'Insured', 'id'),
      f('member', 'Member', 'dimension'),
      f('product', 'Product', 'dimension'),
      f('lob', 'Line of business', 'dimension', 'text', ['Property', 'Casualty', 'Cyber', 'Marine', 'Professional']),
      f('state', 'State', 'dimension'),
      f('status', 'Status', 'dimension', 'text', ['Active', 'Pending renewal', 'Expired', 'Cancelled']),
      f('inception', 'Inception', 'date', 'date'),
      f('expiry', 'Expiry', 'date', 'date'),
      f('gwp', 'GWP', 'measure', 'usd'),
      f('limit', 'Limit', 'measure', 'usd'),
      f('deductible', 'Deductible', 'measure', 'usd'),
    ],
  },
};

export function entityType(id: string): EntityType {
  const t = ENTITY_TYPES[id];
  if (!t) throw new Error(`Unknown entity type "${id}".`);
  return t;
}

export function entityField(type: string, key: string): EntityField {
  const field = entityType(type).fields.find((x) => x.key === key);
  if (!field) {
    const keys = entityType(type).fields.map((x) => x.key).join(', ');
    throw new Error(`Unknown field "${key}" on ${type}. Fields: ${keys}.`);
  }
  return field;
}
