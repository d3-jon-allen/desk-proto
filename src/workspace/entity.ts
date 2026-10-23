/**
 * Entity types — the typed catalog the agent and the templates share.
 * A type declares its fields (role + display format), which fields link to
 * other types (the join graph), and which template renders it. Data never
 * lives here; see datasource.ts.
 */

import type { FieldDef } from '../schema.ts';

export type FieldFormat = 'text' | 'money' | 'usd' | 'date' | 'pct' | 'count';

export interface EntityField extends FieldDef {
  format?: FieldFormat;
  /** Link: this field holds the id of an entity of that type. Paths use the field key (`member.name`). */
  link?: string;
  /** Computed by the data source from related entities (not stored on the row). */
  derived?: boolean;
}

/** Which page template opens an entity of this type. */
export type TemplateId =
  /** Attention roster card → existing case desk. */
  | 'issue-case'
  /** Existing treaty table (sections / signed lines / contracts / statements tabs). */
  | 'treaty-table'
  /** Existing section focus card (measure strip). */
  | 'section-card'
  /** Generic object-detail shell: context band + key-value body + related. */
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
  /** Columns for the list template (paths allowed). */
  listColumns: string[];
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

const link = (key: string, label: string, to: string): EntityField => ({ key, label, role: 'id', link: to, defaultOn: true });

const derived = (key: string, label: string, format: FieldFormat = 'count'): EntityField => ({
  key,
  label,
  role: 'measure',
  format,
  derived: true,
  defaultOn: true,
});

const LOBS = ['Property', 'Casualty', 'Cyber', 'Marine', 'Professional'];

export const ENTITY_TYPES: Record<string, EntityType> = {
  issue: {
    id: 'issue',
    label: 'Issue',
    plural: 'Issues',
    describe: 'An item on the attention list (the case layer). Opening one restores its parked desk. Ids like "tor-fix".',
    titleField: 'title',
    template: 'issue-case',
    listColumns: ['kind', 'title', 'detail'],
    fields: [
      f('id', 'Id', 'id'),
      f('kind', 'Kind', 'dimension', 'text', ['resolve', 'chase', 'review', 'watch', 'wait']),
      f('title', 'Title', 'id'),
      f('detail', 'Detail', 'id'),
      link('treaty', 'Treaty', 'treaty'),
    ],
  },
  reinsurer: {
    id: 'reinsurer',
    label: 'Reinsurer',
    plural: 'Reinsurers',
    describe: 'A reinsurer on the panel. Ids like "torgus-re", "art", "allianz".',
    titleField: 'name',
    template: 'record',
    listColumns: ['name', 'treaties', 'openSections', 'members', 'policies'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      derived('treaties', 'Treaties'),
      derived('openSections', 'Open sections'),
      derived('members', 'Members ceding'),
      derived('policies', 'Policies ceded'),
      derived('cededGwp', 'Ceded GWP', 'usd'),
    ],
  },
  treaty: {
    id: 'treaty',
    label: 'Treaty',
    plural: 'Treaties',
    describe: 'A reinsurance treaty with tabs for sections, signed lines, contracts and statements. Ids like "tor-qs-2025".',
    titleField: 'label',
    template: 'treaty-table',
    listColumns: ['reinsurer', 'label', 'period', 'openSections'],
    fields: [
      f('id', 'Id', 'id'),
      link('reinsurer', 'Reinsurer', 'reinsurer'),
      f('label', 'Treaty', 'id'),
      f('period', 'Period', 'id'),
      f('settlement', 'Settlement', 'dimension', 'text', ['Funds withheld', 'Cash']),
      f('signedLineBlended', 'Signed line (blended)', 'id'),
      derived('openSections', 'Open sections'),
    ],
  },
  section: {
    id: 'section',
    label: 'Section',
    plural: 'Sections',
    describe: 'One section of a treaty with its statement tie-out (ITD, previously reported, Due). Ids are "<treatyId>/<section>", e.g. "tor-qs-2025/A - EU".',
    titleField: 'title',
    template: 'section-card',
    listColumns: ['treaty.reinsurer', 'section', 'status', 'itd', 'due'],
    fields: [
      link('treaty', 'Treaty', 'treaty'),
      f('section', 'Section', 'dimension'),
      f('status', 'Status', 'dimension', 'text', ['Open', 'Tied']),
      f('itd', 'ITD', 'measure', 'money'),
      f('previous', 'Previously reported', 'measure', 'money'),
      f('due', 'Due', 'measure', 'money'),
    ],
  },
  contract: {
    id: 'contract',
    label: 'Contract',
    plural: 'Contracts',
    describe: 'A cedant × section × currency line on a treaty, with subject premium, ceding commission and loss ratio. Ids like "tor-qs-2025/c3".',
    titleField: 'title',
    template: 'record',
    contextFields: ['treaty', 'section', 'currency'],
    listColumns: ['treaty.reinsurer', 'reinsured', 'section', 'currency', 'subjectPremium', 'lossRatio'],
    fields: [
      link('treaty', 'Treaty', 'treaty'),
      f('reinsured', 'Cedant entity', 'dimension'),
      f('section', 'Section', 'dimension'),
      f('currency', 'Currency', 'dimension'),
      f('signedLine', 'Signed line', 'measure', 'pct'),
      f('subjectPremium', 'Subject premium', 'measure', 'money'),
      f('cedingCommission', 'Ceding commission', 'measure', 'money'),
      f('lossRatio', 'Loss ratio', 'measure', 'pct'),
    ],
  },
  member: {
    id: 'member',
    label: 'Member',
    plural: 'Members',
    describe: 'An MGA / program member writing policies. Its program cedes to one treaty. Ids like "northbridge", "summit".',
    titleField: 'name',
    template: 'record',
    contextFields: ['region', 'treaty'],
    listColumns: ['name', 'region', 'treaty.reinsurer', 'policies', 'gwp', 'openClaims'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      f('region', 'Region', 'dimension'),
      f('programs', 'Programs', 'id'),
      link('treaty', 'Cedes to treaty', 'treaty'),
      derived('policies', 'Policies'),
      derived('gwp', 'GWP', 'usd'),
      derived('openClaims', 'Open claims'),
      derived('incurred', 'Claims incurred', 'usd'),
    ],
  },
  policy: {
    id: 'policy',
    label: 'Policy',
    plural: 'Policies',
    describe: 'An insurance policy written by a member and ceded to that member\'s treaty. Ids are policy numbers like "PL-24100".',
    titleField: 'insured',
    template: 'record',
    contextFields: ['member', 'lob', 'status', 'expiry'],
    listColumns: ['policyNumber', 'insured', 'lob', 'status', 'expiry', 'gwp', 'limit'],
    fields: [
      f('policyNumber', 'Policy number', 'id'),
      f('insured', 'Insured', 'id'),
      link('member', 'Member', 'member'),
      link('treaty', 'Ceded to', 'treaty'),
      f('program', 'Program', 'dimension'),
      f('product', 'Product', 'dimension'),
      f('lob', 'Line of business', 'dimension', 'text', LOBS),
      f('state', 'State', 'dimension'),
      f('status', 'Status', 'dimension', 'text', ['Active', 'Pending renewal', 'Expired', 'Cancelled']),
      f('inception', 'Inception', 'date', 'date'),
      f('expiry', 'Expiry', 'date', 'date'),
      f('gwp', 'GWP', 'measure', 'usd'),
      f('limit', 'Limit', 'measure', 'usd'),
      f('deductible', 'Deductible', 'measure', 'usd'),
      f('tiv', 'TIV', 'measure', 'usd'),
      f('premiumType', 'Premium type', 'dimension', 'text', ['New business', 'Renewal']),
      f('renewalOutcome', 'Renewal outcome', 'dimension', 'text', ['Renewed', 'Lost', 'Pending']),
      link('renewalOf', 'Renews', 'policy'),
      derived('claims', 'Claims'),
      derived('incurred', 'Claims incurred', 'usd'),
    ],
  },
  claim: {
    id: 'claim',
    label: 'Claim',
    plural: 'Claims',
    describe: 'A claim against a policy, with incurred / paid / reserve. Ids like "CLM-2001".',
    titleField: 'claimNumber',
    template: 'record',
    contextFields: ['policy', 'status', 'reported'],
    listColumns: ['claimNumber', 'policy', 'causeOfLoss', 'status', 'reported', 'incurred', 'reserve'],
    fields: [
      f('claimNumber', 'Claim number', 'id'),
      link('policy', 'Policy', 'policy'),
      f('causeOfLoss', 'Cause of loss', 'dimension'),
      f('tpa', 'TPA', 'dimension', 'text', ['Crawford', 'Sedgwick', 'Gallagher Bassett', 'In-house']),
      f('status', 'Status', 'dimension', 'text', ['New', 'Open', 'Closed']),
      f('cat', 'Cat status', 'dimension', 'text', ['Cat', 'Non-cat']),
      f('watchlist', 'Watchlist', 'dimension', 'text', ['Yes', 'No']),
      f('reported', 'Reported', 'date', 'date'),
      f('incurred', 'Incurred', 'measure', 'usd'),
      f('paid', 'Paid', 'measure', 'usd'),
      f('reserve', 'Reserve', 'measure', 'usd'),
    ],
  },
  referral: {
    id: 'referral',
    label: 'Referral',
    plural: 'Referrals',
    describe: 'An underwriting referral from a member asking for approval; may link to the policy it renews, endorses or bound. Ids like "REF-1040".',
    titleField: 'insured',
    template: 'record',
    contextFields: ['member', 'state', 'referralType', 'requiresReinsurance'],
    listColumns: ['referralKey', 'insured', 'member', 'referralType', 'state', 'submitted', 'totalSumsInsured'],
    fields: [
      f('referralKey', 'Referral', 'id'),
      f('insured', 'Insured', 'id'),
      link('member', 'Member', 'member'),
      link('policy', 'Policy', 'policy'),
      f('referralType', 'Type', 'dimension', 'text', ['New business', 'Renewal', 'Endorsement']),
      f('state', 'State', 'dimension', 'text', ['Submitted', 'In review', 'Approved', 'Declined', 'Member editing']),
      f('lob', 'Line of business', 'dimension', 'text', LOBS),
      f('requiresReinsurance', 'Requires reinsurance', 'dimension', 'text', ['Yes', 'No', 'Unsure']),
      f('submitted', 'Submitted', 'date', 'date'),
      f('inception', 'Proposed inception', 'date', 'date'),
      f('totalSumsInsured', 'Total sums insured', 'measure', 'usd'),
    ],
  },
};

export function entityType(id: string): EntityType {
  const t = ENTITY_TYPES[id];
  if (!t) throw new Error(`Unknown entity type "${id}".`);
  return t;
}

/** Resolve a field or a dotted link path (`member.treaty.reinsurer`) to its final field and type. */
export function resolveFieldPath(type: string, path: string): { type: string; field: EntityField; hops: { from: string; field: EntityField }[] } {
  const parts = path.split('.');
  const hops: { from: string; field: EntityField }[] = [];
  let cur = type;
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i]!;
    const field = entityType(cur).fields.find((x) => x.key === key);
    if (!field) {
      const keys = entityType(cur).fields.map((x) => (x.link ? `${x.key} (→ ${x.link})` : x.key)).join(', ');
      throw new Error(`Unknown field "${key}" on ${cur}${i > 0 ? ` (in path "${path}")` : ''}. Fields: ${keys}.`);
    }
    if (i === parts.length - 1) return { type: cur, field, hops };
    if (!field.link) throw new Error(`"${key}" on ${cur} is not a link, so "${path}" can't continue past it.`);
    hops.push({ from: cur, field });
    cur = field.link;
  }
  throw new Error(`Empty field path.`);
}

/** Back-compat: a direct field (or path) on a type. */
export function entityField(type: string, key: string): EntityField {
  return resolveFieldPath(type, key).field;
}

/** One-hop links between types, both directions — the join graph. */
export interface LinkEdge {
  from: string;
  to: string;
  /** Field on `owner` holding the other side's id. */
  field: string;
  owner: string;
}

export function linkEdges(types: string[]): LinkEdge[] {
  const set = new Set(types);
  const out: LinkEdge[] = [];
  for (const t of types) {
    for (const fld of entityType(t).fields) {
      if (!fld.link || !set.has(fld.link)) continue;
      out.push({ from: t, to: fld.link, field: fld.key, owner: t });
      out.push({ from: fld.link, to: t, field: fld.key, owner: t });
    }
  }
  return out;
}

/** Shortest join path between two types over the link graph (BFS). */
export function joinPath(types: string[], from: string, to: string): LinkEdge[] | null {
  if (from === to) return [];
  const edges = linkEdges(types);
  const prev = new Map<string, LinkEdge>();
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of edges.filter((x) => x.from === cur)) {
      if (seen.has(e.to)) continue;
      seen.add(e.to);
      prev.set(e.to, e);
      if (e.to === to) {
        const path: LinkEdge[] = [];
        let n = to;
        while (n !== from) {
          const step = prev.get(n)!;
          path.unshift(step);
          n = step.from;
        }
        return path;
      }
      queue.push(e.to);
    }
  }
  return null;
}
