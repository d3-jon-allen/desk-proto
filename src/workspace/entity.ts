/**
 * Entity types — the typed catalog the agent and the templates share.
 * A type declares its fields (role + display format), which fields link to
 * other types (the join graph), and which template renders it. Data never
 * lives here; see datasource.ts.
 */

import type { FieldDef } from '../schema.ts';

export type FieldFormat = 'text' | 'money' | 'usd' | 'eur' | 'date' | 'pct' | 'count';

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
  /** A reinsurer's statement case view (tabs: tie-out, sections, participations, transactions). */
  | 'statement-case'
  /** Tie-out card for one section of a reinsurer's latest statement (measure strip); older lines render as records. */
  | 'tie-out-card'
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
      link('statement', 'Statement', 'statement'),
    ],
  },
  broker: {
    id: 'broker',
    label: 'Broker',
    plural: 'Brokers',
    describe: 'The reinsurance broker that arranges a treaty. Ids like "calder-re".',
    titleField: 'name',
    template: 'record',
    listColumns: ['name', 'treaties'],
    fields: [f('id', 'Id', 'id'), f('name', 'Name', 'id'), derived('treaties', 'Treaties arranged')],
  },
  carrier: {
    id: 'carrier',
    label: 'Carrier',
    plural: 'Carriers',
    describe: 'An Accelerant risk-bearing entity (the cedant entity on a section); members write policies on its paper. Ids like "asic", "aiel".',
    titleField: 'name',
    template: 'record',
    contextFields: ['code', 'domicile'],
    listColumns: ['code', 'name', 'domicile', 'sections', 'members'],
    fields: [
      f('id', 'Id', 'id'),
      f('code', 'Code', 'id'),
      f('name', 'Name', 'id'),
      f('domicile', 'Domicile', 'dimension', 'text', ['US', 'EU', 'UK', 'CA', 'Non-US']),
      derived('sections', 'Sections'),
      derived('members', 'Members writing'),
    ],
  },
  reinsurer: {
    id: 'reinsurer',
    label: 'Reinsurer',
    plural: 'Reinsurers',
    describe: 'A reinsurer on the panel; it participates in contract sections. Ids like "torgus-re", "art", "allianz".',
    titleField: 'name',
    template: 'record',
    listColumns: ['name', 'participations', 'openTieOuts', 'cededPremium', 'netCash'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      derived('participations', 'Participations'),
      derived('openTieOuts', 'Open tie-outs'),
      derived('cededPremium', 'Ceded premium', 'eur'),
      derived('netCash', 'Net cash to reinsurer', 'eur'),
    ],
  },
  treaty: {
    id: 'treaty',
    label: 'Treaty',
    plural: 'Treaties',
    describe: 'The reinsurance arrangement for a cedant group, arranged by a broker; holds contracts by year. Ids like "acc-waqs".',
    titleField: 'name',
    template: 'record',
    contextFields: ['cedantGroup', 'broker', 'status'],
    listColumns: ['name', 'cedantGroup', 'broker', 'status', 'contracts'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      f('year', 'Year', 'id'),
      f('cedantGroup', 'Cedant group', 'dimension'),
      link('broker', 'Broker', 'broker'),
      f('status', 'Status', 'dimension', 'text', ['Active', 'Expired', 'Renewed']),
      f('inuringOrder', 'Inuring order', 'id'),
      f('linesOfBusiness', 'Lines of business', 'id'),
      derived('contracts', 'Contracts'),
    ],
  },
  contract: {
    id: 'contract',
    label: 'Contract',
    plural: 'Contracts',
    describe: 'A treaty-year contract of one type (WAQS = whole-account quota share, XOL, …) with sections and per-reinsurer statements. Ids like "WAQS-2025".',
    titleField: 'name',
    template: 'record',
    contextFields: ['treaty', 'type', 'status', 'period'],
    listColumns: ['name', 'type', 'status', 'period', 'subjectPremium', 'signedLineBlended'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      link('treaty', 'Treaty', 'treaty'),
      f('year', 'Year', 'id'),
      f('umr', 'UMR', 'id'),
      f('type', 'Type', 'dimension', 'text', ['WAQS', 'XOL', 'Facultative', 'Bolt-on']),
      f('status', 'Status', 'dimension', 'text', ['Draft', 'Firm order terms', 'Signed', 'Active', 'Run-off', 'Commuted', 'Terminated', 'Novated']),
      f('period', 'Reporting period', 'id'),
      f('settlementBasis', 'Settlement basis', 'dimension'),
      f('settlementCurrency', 'Settlement currency', 'dimension'),
      f('reportingFrequency', 'Reporting frequency', 'dimension'),
      f('inuringPosition', 'Inuring position', 'id'),
      f('premiumCap', 'Premium cap', 'measure', 'eur'),
      f('lossRatioCap', 'Loss ratio cap', 'measure', 'pct'),
      f('expectedUnlr', 'Expected UNLR', 'measure', 'pct'),
      f('brokerageRate', 'Brokerage rate', 'measure', 'pct'),
      derived('subjectPremium', 'Subject premium', 'eur'),
      derived('signedLineBlended', 'Signed line (blended)', 'pct'),
      derived('sections', 'Sections'),
    ],
  },
  section: {
    id: 'section',
    label: 'Section',
    plural: 'Sections',
    describe: 'A signed line of a contract: one cedant entity (carrier) and line of business, with cession and commission terms. Ids are "<contract>/<name>", e.g. "WAQS-2025/A - EU".',
    titleField: 'title',
    template: 'record',
    contextFields: ['contract', 'carrier', 'lob', 'commissionType'],
    listColumns: ['name', 'carrier', 'lob', 'subjectPremium', 'cessionRate', 'cedingCommissionRate', 'lossRatio'],
    fields: [
      f('name', 'Section', 'dimension'),
      link('contract', 'Contract', 'contract'),
      link('carrier', 'Cedant entity', 'carrier'),
      f('lob', 'Line of business', 'dimension'),
      f('euUs', 'EU/US', 'dimension', 'text', ['EU', 'US', 'Other']),
      f('commissionType', 'Commission type', 'dimension', 'text', ['Sliding scale', 'Provisional', 'Fixed']),
      f('commissionNote', 'Commission note', 'id'),
      f('lossCorridor', 'Loss corridor', 'id'),
      f('subjectPremium', 'Subject premium', 'measure', 'eur'),
      f('cessionRate', 'Cession rate', 'measure', 'pct'),
      f('cedingCommissionRate', 'Ceding commission rate', 'measure', 'pct'),
      f('fetRate', 'FET rate', 'measure', 'pct'),
      f('lossRatio', 'Loss ratio', 'measure', 'pct'),
      derived('cededPremium', 'Ceded premium', 'eur'),
      derived('participations', 'Participations'),
    ],
  },
  participation: {
    id: 'participation',
    label: 'Participation',
    plural: 'Participations',
    describe: 'One reinsurer\'s share of one section, with its annual premium waterfall. No tie-out here: that is per statement (statement-line). Ids are "<section id>/<reinsurer>", e.g. "WAQS-2025/A - EU/torgus-re".',
    titleField: 'title',
    template: 'record',
    contextFields: ['section', 'reinsurer', 'leadFollow', 'share'],
    listColumns: ['reinsurer', 'section', 'leadFollow', 'share', 'cededPremium', 'netCash'],
    fields: [
      link('section', 'Section', 'section'),
      link('reinsurer', 'Reinsurer', 'reinsurer'),
      f('leadFollow', 'Lead / follow', 'dimension', 'text', ['Lead', 'Follow']),
      f('commuted', 'Commuted', 'dimension', 'text', ['Yes', 'No']),
      f('share', 'Signed line', 'measure', 'pct'),
      f('fundsWithheldRate', 'Funds withheld rate', 'measure', 'pct'),
      derived('subjectPremium', 'Subject premium (share)', 'eur'),
      derived('cededPremium', 'Ceded premium', 'eur'),
      derived('cedingCommission', 'Ceding commission', 'eur'),
      derived('brokerage', 'Brokerage', 'eur'),
      derived('fet', 'FET', 'eur'),
      derived('fundsWithheld', 'Funds withheld', 'eur'),
      derived('netCash', 'Net cash to reinsurer', 'eur'),
    ],
  },
  'statement-line': {
    id: 'statement-line',
    label: 'Statement line',
    plural: 'Statement lines',
    describe: 'One section on one statement (statement × section), carrying its tie-out: ITD reported, previously reported, and Due (the unexplained amount; Open when Due ≠ 0). A line on a reinsurer\'s latest statement opens as a tie-out card on its case. Ids are "<statement id>/<section name>", e.g. "STMT-TOR-2026Q1/A - EU".',
    titleField: 'title',
    template: 'tie-out-card',
    contextFields: ['statement', 'section', 'participation', 'tieOut'],
    listColumns: ['statement', 'section', 'tieOut', 'itd', 'previous', 'due'],
    fields: [
      link('statement', 'Statement', 'statement'),
      link('section', 'Section', 'section'),
      link('participation', 'Participation', 'participation'),
      f('tieOut', 'Tie-out', 'dimension', 'text', ['Open', 'Tied']),
      f('itd', 'ITD', 'measure', 'money'),
      f('previous', 'Previously reported', 'measure', 'money'),
      f('due', 'Due', 'measure', 'money'),
    ],
  },
  statement: {
    id: 'statement',
    label: 'Statement',
    plural: 'Statements',
    describe: 'A reinsurer\'s statement on a contract for one reporting period; contains transactions. Its statement lines carry the tie-out by section. The latest one per reinsurer opens its case view. Ids like "STMT-TOR-2026Q1".',
    titleField: 'name',
    template: 'statement-case',
    contextFields: ['reinsurer', 'period', 'stage', 'agreed'],
    listColumns: ['name', 'period', 'stage', 'balanceDue', 'residual'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      link('contract', 'Contract', 'contract'),
      link('reinsurer', 'Reinsurer', 'reinsurer'),
      f('umr', 'UMR', 'id'),
      f('period', 'Reporting period', 'dimension'),
      f('stage', 'Stage', 'dimension', 'text', ['Pending review', 'Notes pending', 'Complete']),
      f('version', 'Version', 'id'),
      f('deliveryState', 'Delivery state', 'dimension', 'text', ['Delivered', 'Awaited']),
      f('agreed', 'Agreed vs. draft', 'dimension', 'text', ['Agreed', 'Draft']),
      f('treatyYear', 'Treaty year', 'id'),
      f('latest', 'Latest', 'dimension', 'text', ['Yes', 'No']),
      f('subjectPremium', 'Subject gross net premium', 'measure', 'eur'),
      f('cedingCommission', 'Ceding commission', 'measure', 'eur'),
      f('claimsSettled', 'Claims settled', 'measure', 'eur'),
      f('claimsOutstanding', 'Claims outstanding', 'measure', 'eur'),
      f('fet', 'FET', 'measure', 'eur'),
      f('fundsWithheld', 'Funds withheld', 'measure', 'eur'),
      f('brokerage', 'Brokerage', 'measure', 'eur'),
      f('balanceFromCedant', 'Balance from cedant', 'measure', 'eur'),
      f('balanceDue', 'Balance due to reinsurer', 'measure', 'eur'),
      f('residual', 'Tie-out residual (sum of open lines\' Due)', 'measure', 'eur'),
    ],
  },
  transaction: {
    id: 'transaction',
    label: 'Transaction',
    plural: 'Transactions',
    describe: 'A premium, claim or commission line on a statement. Ids like "TX-0001".',
    titleField: 'code',
    template: 'record',
    contextFields: ['statement', 'section', 'type', 'status'],
    listColumns: ['code', 'statement', 'section', 'type', 'status', 'date', 'amount'],
    fields: [
      f('code', 'Transaction code', 'id'),
      link('statement', 'Statement', 'statement'),
      link('section', 'Section', 'section'),
      f('type', 'Type', 'dimension', 'text', ['Premium', 'Claim', 'Commission']),
      f('status', 'Status', 'dimension', 'text', ['Paid', 'Case reserve', 'IBNR']),
      f('currency', 'Currency', 'dimension'),
      f('date', 'Date', 'date', 'date'),
      f('premiumBasis', 'Premium basis', 'dimension', 'text', ['Written', 'Earned', 'Sliding', 'Provisional']),
      f('amount', 'Amount', 'measure', 'eur'),
    ],
  },
  member: {
    id: 'member',
    label: 'Member',
    plural: 'Members',
    describe: 'An MGA / program member writing policies on a carrier\'s paper. Ids like "northbridge", "summit".',
    titleField: 'name',
    template: 'record',
    contextFields: ['region', 'carrier'],
    listColumns: ['name', 'region', 'carrier', 'policies', 'gwp', 'openClaims'],
    fields: [
      f('id', 'Id', 'id'),
      f('name', 'Name', 'id'),
      f('region', 'Region', 'dimension'),
      f('programs', 'Programs', 'id'),
      link('carrier', 'Writes on carrier', 'carrier'),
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
    describe: 'An insurance policy written by a member on its carrier\'s paper; reaches reinsurers through member → carrier → section → participation. Ids are policy numbers like "PL-24100".',
    titleField: 'insured',
    template: 'record',
    contextFields: ['member', 'lob', 'status', 'expiry'],
    listColumns: ['policyNumber', 'insured', 'lob', 'status', 'expiry', 'gwp', 'limit'],
    fields: [
      f('policyNumber', 'Policy number', 'id'),
      f('insured', 'Insured', 'id'),
      link('member', 'Member', 'member'),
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
