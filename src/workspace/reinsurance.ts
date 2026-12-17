/**
 * Canonical reinsurance model — follows the "Object Model — Reinsurance"
 * diagram and the treaty premium waterfall:
 *
 *   Broker ─arranges→ Treaty ─contains→ Contract (WAQS 2025)
 *     Contract ─contains→ Section (= signed line; one per cedant entity / carrier)
 *       Section ─contains→ Participation (one reinsurer's share of the section)
 *     Contract ─contains→ Statement (contract × period × reinsurer)
 *       Statement ─contains→ Transaction
 *
 * Waterfall per participation (subject premium grid → reinsurer column):
 *   ceded = section subject premium × cession rate × participation share
 *   ceded − ceding commission − brokerage − FET − funds withheld = net cash to reinsurer
 *
 * The legacy case tabs in data.ts (one view per reinsurer) are rebuilt from
 * this model at load (applyToLegacyViews), so both read the same numbers.
 * All values are seeded fake data.
 */

import { TREATIES, type ContractRow, type SignedLineRow, type StatementRow } from '../data.ts';

export interface BrokerRow {
  id: string;
  name: string;
}

export interface CarrierRow {
  id: string;
  name: string;
  code: string;
  domicile: string;
}

export interface TreatyRow {
  id: string;
  name: string;
  year: number;
  cedantGroup: string;
  /** Link → broker */
  broker: string;
  status: 'Active' | 'Expired' | 'Renewed';
  inuringOrder: number;
  linesOfBusiness: string;
}

export interface ContractRow2 {
  id: string;
  name: string;
  /** Link → treaty */
  treaty: string;
  year: number;
  umr: string;
  type: 'WAQS' | 'XOL' | 'Facultative' | 'Bolt-on';
  status: 'Draft' | 'Firm order terms' | 'Signed' | 'Active' | 'Run-off' | 'Commuted' | 'Terminated' | 'Novated';
  period: string;
  settlementBasis: string;
  settlementCurrency: string;
  reportingFrequency: string;
  inuringPosition: number;
  premiumCap: number;
  lossRatioCap: number;
  expectedUnlr: number;
  brokerageRate: number;
}

export interface SectionRow2 {
  id: string;
  /** Link → contract */
  contract: string;
  name: string;
  /** Link → carrier (the cedant entity) */
  carrier: string;
  lob: string;
  euUs: 'EU' | 'US' | 'Other';
  commissionType: 'Sliding scale' | 'Provisional' | 'Fixed';
  /** Free text shown next to the rate, e.g. a true-up. */
  commissionNote: string;
  lossCorridor: string;
  subjectPremium: number;
  cessionRate: number;
  cedingCommissionRate: number;
  fetRate: number;
  lossRatio: number;
}

export interface ParticipationRow {
  id: string;
  /** Link → section */
  section: string;
  /** Link → reinsurer */
  reinsurer: string;
  leadFollow: 'Lead' | 'Follow';
  share: number;
  fundsWithheldRate: number;
  commuted: 'Yes' | 'No';
}

/**
 * One section on one statement (statement × section): where the tie-out lives.
 * A tie-out isn't stored business data; it's the check that ITD reported less
 * previously reported leaves nothing unexplained. Due is the unexplained amount.
 */
export interface StatementLineRow {
  id: string;
  /** Link → statement */
  statement: string;
  /** Link → section */
  section: string;
  /** Link → participation (the statement's reinsurer on this section) */
  participation: string;
  tieOut: 'Open' | 'Tied';
  itd: number;
  previous: number;
  due: number;
  /** Currency symbol of the tie-out figures. */
  sym: string;
}

export interface StatementRow2 {
  id: string;
  name: string;
  /** Link → contract */
  contract: string;
  /** Link → reinsurer */
  reinsurer: string;
  umr: string;
  period: string;
  stage: 'Pending review' | 'Notes pending' | 'Complete';
  version: string;
  deliveryState: 'Delivered' | 'Awaited';
  agreed: 'Agreed' | 'Draft';
  treatyYear: number;
  latest: 'Yes' | 'No';
  subjectPremium: number;
  cedingCommission: number;
  claimsSettled: number;
  claimsOutstanding: number;
  fet: number;
  fundsWithheld: number;
  brokerage: number;
  balanceFromCedant: number;
  balanceDue: number;
  /** Sum of Due on this statement's open lines (0 when every line ties out). */
  residual: number;
}

export interface TransactionRow {
  code: string;
  /** Link → statement */
  statement: string;
  /** Link → section */
  section: string;
  type: 'Premium' | 'Claim' | 'Commission';
  status: 'Paid' | 'Case reserve' | 'IBNR';
  currency: string;
  date: string;
  premiumBasis: 'Written' | 'Earned' | 'Sliding' | 'Provisional';
  amount: number;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(7);

export const BROKERS: BrokerRow[] = [{ id: 'calder-re', name: 'Calder Re Brokers' }];

export const CARRIERS: CarrierRow[] = [
  { id: 'asic', code: 'ASIC', name: 'Accelerant Specialty Insurance Company', domicile: 'US' },
  { id: 'anic', code: 'ANIC', name: 'Accelerant National Insurance Company', domicile: 'US' },
  { id: 'aiel', code: 'AIEL', name: 'Accelerant Insurance Europe SA', domicile: 'EU' },
  { id: 'aiuk', code: 'AIUK', name: 'Accelerant Insurance UK Limited', domicile: 'UK' },
  { id: 'aicc', code: 'AICC', name: 'Accelerant Insurance Company of Canada', domicile: 'CA' },
  { id: 'arii', code: 'ARII', name: 'Accelerant Re I.I. (Non-US Business)', domicile: 'Non-US' },
];

export const TREATIES2: TreatyRow[] = [
  {
    id: 'acc-waqs',
    name: 'Accelerant WAQS',
    year: 2025,
    cedantGroup: 'Accelerant',
    broker: 'calder-re',
    status: 'Active',
    inuringOrder: 1,
    linesOfBusiness: 'Multi-line',
  },
];

export const CONTRACTS: ContractRow2[] = [
  {
    id: 'WAQS-2025',
    name: 'WAQS 2025',
    treaty: 'acc-waqs',
    year: 2025,
    umr: 'B0750ACC25WAQS',
    type: 'WAQS',
    status: 'Active',
    period: 'Jul 1, 2025 – Jun 30, 2026',
    settlementBasis: 'Funds withheld',
    settlementCurrency: 'EUR',
    reportingFrequency: 'Quarterly',
    inuringPosition: 1,
    premiumCap: 60_000_000,
    lossRatioCap: 85,
    expectedUnlr: 38,
    brokerageRate: 1.5,
  },
];

const SECTION_SEEDS: Omit<SectionRow2, 'id' | 'contract'>[] = [
  { name: 'A - EU', carrier: 'aiel', lob: 'Property', euUs: 'EU', commissionType: 'Provisional', commissionNote: '', lossCorridor: '—', subjectPremium: 8_400_000, cessionRate: 50, cedingCommissionRate: 32, fetRate: 0, lossRatio: 41.2 },
  { name: 'B - UK', carrier: 'aiuk', lob: 'Casualty', euUs: 'Other', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 6_100_000, cessionRate: 50, cedingCommissionRate: 30, fetRate: 0, lossRatio: 23.1 },
  { name: 'C - US', carrier: 'asic', lob: 'Specialty', euUs: 'US', commissionType: 'Sliding scale', commissionNote: '44.20% at 50% LR (was 43.70%)', lossCorridor: '60–70%', subjectPremium: 12_400_000, cessionRate: 40, cedingCommissionRate: 44.2, fetRate: 1, lossRatio: 50 },
  { name: 'D - Nordics', carrier: 'aiel', lob: 'Property', euUs: 'EU', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 2_600_000, cessionRate: 50, cedingCommissionRate: 28, fetRate: 0, lossRatio: 16.7 },
  { name: 'E - APAC', carrier: 'arii', lob: 'Marine', euUs: 'Other', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 3_800_000, cessionRate: 60, cedingCommissionRate: 30, fetRate: 0, lossRatio: 16 },
  { name: 'F - LatAm', carrier: 'arii', lob: 'Property', euUs: 'Other', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 1_900_000, cessionRate: 60, cedingCommissionRate: 27, fetRate: 0, lossRatio: 6.9 },
  { name: 'G - MENA', carrier: 'arii', lob: 'Casualty', euUs: 'Other', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 1_200_000, cessionRate: 60, cedingCommissionRate: 27, fetRate: 0, lossRatio: 3.9 },
  { name: 'H - Canada', carrier: 'aicc', lob: 'Professional', euUs: 'Other', commissionType: 'Fixed', commissionNote: '', lossCorridor: '—', subjectPremium: 2_200_000, cessionRate: 50, cedingCommissionRate: 31, fetRate: 0, lossRatio: 2.4 },
  { name: 'I - Other', carrier: 'anic', lob: 'Cyber', euUs: 'US', commissionType: 'Provisional', commissionNote: '', lossCorridor: '—', subjectPremium: 600_000, cessionRate: 40, cedingCommissionRate: 33, fetRate: 1, lossRatio: 2 },
];

export const SECTIONS: SectionRow2[] = SECTION_SEEDS.map((s) => ({ ...s, id: `WAQS-2025/${s.name}`, contract: 'WAQS-2025' }));

/** Reinsurer → the legacy case view in data.ts that shows its latest statement. */
export const REINSURER_VIEW: Record<string, string> = {
  'torgus-re': 'tor-qs-2025',
  art: 'art-qs-2025',
  allianz: 'allianz-qs-2025',
};

/** Panel shares (%) by reinsurer and section; settlement terms by reinsurer. */
const PANEL: Record<string, { fundsWithheldRate: number; shares: Record<string, number> }> = {
  'torgus-re': {
    fundsWithheldRate: 20,
    shares: { 'A - EU': 30, 'B - UK': 30, 'C - US': 25, 'D - Nordics': 35, 'E - APAC': 30, 'F - LatAm': 30, 'G - MENA': 30, 'H - Canada': 30, 'I - Other': 35 },
  },
  art: { fundsWithheldRate: 0, shares: { 'C - US': 25, 'A - EU': 20, 'B - UK': 25 } },
  allianz: { fundsWithheldRate: 15, shares: { 'A - EU': 31.1, 'C - US': 30, 'D - Nordics': 31.1 } },
};

/** Legacy tie-out rows (latest statement) read from each reinsurer's view in data.ts. */
function tieOutFor(reinsurer: string, section: string) {
  const row = TREATIES[REINSURER_VIEW[reinsurer]!]?.sections.find((r) => r.section === section);
  const num = (s: string) => Number(s.replace(/[^0-9.-]/g, '')) || 0;
  const sym = row?.itd.match(/^[^\d-]+/)?.[0] ?? '€';
  return {
    tieOut: (row?.status ?? 'Tied') as 'Open' | 'Tied',
    itd: row ? num(row.itd) : 0,
    previous: row ? num(row.previous) : 0,
    due: row ? num(row.due) : 0,
    sym,
  };
}

export const PARTICIPATIONS: ParticipationRow[] = SECTIONS.flatMap((sec) => {
  const parts = Object.entries(PANEL)
    .filter(([, p]) => p.shares[sec.name] !== undefined)
    .map(([reinsurer, p]) => ({ reinsurer, share: p.shares[sec.name]!, fw: p.fundsWithheldRate }));
  const lead = Math.max(...parts.map((p) => p.share));
  return parts.map((p) => ({
    id: `${sec.id}/${p.reinsurer}`,
    section: sec.id,
    reinsurer: p.reinsurer,
    leadFollow: p.share === lead ? ('Lead' as const) : ('Follow' as const),
    share: p.share,
    fundsWithheldRate: p.fw,
    commuted: 'No' as const,
  }));
});

export interface Waterfall {
  subjectPremium: number;
  cededPremium: number;
  cedingCommission: number;
  brokerage: number;
  fet: number;
  fundsWithheld: number;
  netCash: number;
}

/** Annual premium waterfall for one participation. */
export function waterfall(p: ParticipationRow): Waterfall {
  const sec = SECTIONS.find((s) => s.id === p.section)!;
  const contract = CONTRACTS.find((c) => c.id === sec.contract)!;
  const subjectPremium = sec.subjectPremium * (p.share / 100);
  const cededPremium = subjectPremium * (sec.cessionRate / 100);
  const cedingCommission = cededPremium * (sec.cedingCommissionRate / 100);
  const brokerage = cededPremium * (contract.brokerageRate / 100);
  const fet = cededPremium * (sec.fetRate / 100);
  const fundsWithheld = (cededPremium - cedingCommission - brokerage - fet) * (p.fundsWithheldRate / 100);
  return {
    subjectPremium,
    cededPremium,
    cedingCommission,
    brokerage,
    fet,
    fundsWithheld,
    netCash: cededPremium - cedingCommission - brokerage - fet - fundsWithheld,
  };
}

const PERIODS = [
  { id: '2025Q3', label: 'Q3 2025', start: '2025-07-01' },
  { id: '2025Q4', label: 'Q4 2025', start: '2025-10-01' },
  { id: '2026Q1', label: 'Q1 2026', start: '2026-01-01' },
];

const LATEST_STAGE: Record<string, StatementRow2['stage']> = {
  'torgus-re': 'Pending review',
  art: 'Notes pending',
  allianz: 'Complete',
};

const REINSURER_CODE: Record<string, string> = { 'torgus-re': 'TOR', art: 'ART', allianz: 'ALZ' };
const REINSURER_NAME: Record<string, string> = { 'torgus-re': 'Torgus Re', art: 'ART', allianz: 'Allianz' };

export const STATEMENTS: StatementRow2[] = [];
export const STATEMENT_LINES: StatementLineRow[] = [];
export const TRANSACTIONS: TransactionRow[] = [];

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

let txSeq = 1;
for (const reinsurer of Object.keys(PANEL)) {
  const parts = PARTICIPATIONS.filter((p) => p.reinsurer === reinsurer);
  PERIODS.forEach((period, pi) => {
    const latest = pi === PERIODS.length - 1;
    const id = `STMT-${REINSURER_CODE[reinsurer]}-${period.id}`;
    const q = 0.9 + rand() * 0.2; // quarter's share of the annual run rate, ±10%
    const t = { subjectPremium: 0, cedingCommission: 0, brokerage: 0, fet: 0, fundsWithheld: 0, claimsSettled: 0, claimsOutstanding: 0 };
    for (const p of parts) {
      const w = waterfall(p);
      const sec = SECTIONS.find((s) => s.id === p.section)!;
      const quarter = (x: number) => (x / 4) * q;
      const ceded = quarter(w.cededPremium);
      const claims = ceded * (sec.lossRatio / 100);
      t.subjectPremium += quarter(w.subjectPremium);
      t.cedingCommission += quarter(w.cedingCommission);
      t.brokerage += quarter(w.brokerage);
      t.fet += quarter(w.fet);
      t.fundsWithheld += quarter(w.fundsWithheld);
      t.claimsSettled += claims * 0.6;
      t.claimsOutstanding += claims * 0.4;
      const date = (d: number) => addDays(period.start, 20 + d);
      const tx = (type: TransactionRow['type'], status: TransactionRow['status'], basis: TransactionRow['premiumBasis'], amount: number, d: number) =>
        TRANSACTIONS.push({
          code: `TX-${String(txSeq++).padStart(4, '0')}`,
          statement: id,
          section: sec.id,
          type,
          status,
          currency: 'EUR',
          date: date(d),
          premiumBasis: basis,
          amount: Math.round(amount),
        });
      tx('Premium', 'Paid', sec.commissionType === 'Provisional' ? 'Provisional' : 'Written', ceded, 0);
      tx('Commission', 'Paid', sec.commissionType === 'Sliding scale' ? 'Sliding' : 'Written', -quarter(w.cedingCommission), 5);
      if (claims > 0) tx('Claim', rand() < 0.5 ? 'Case reserve' : 'IBNR', 'Earned', -claims * 0.4, 10 + Math.floor(rand() * 40));
      if (claims > 0) tx('Claim', 'Paid', 'Earned', -claims * 0.6, 10 + Math.floor(rand() * 40));
    }
    // Balance due = ceded premium less deductions and paid claims (subject premium is shown, not settled).
    const balance =
      parts.reduce((s, p) => s + (waterfall(p).cededPremium / 4) * q, 0) -
      t.cedingCommission -
      t.brokerage -
      t.fet -
      t.fundsWithheld -
      t.claimsSettled;
    // Tie-out per section. The latest statement carries the legacy figures; earlier
    // statements tied out, with ITD building up to what the latest one calls "previously reported".
    const lines = parts.map((p): StatementLineRow => {
      const sec = SECTIONS.find((s) => s.id === p.section)!;
      const legacy = tieOutFor(reinsurer, sec.name);
      const base = { id: `${id}/${sec.name}`, statement: id, section: sec.id, participation: p.id, sym: legacy.sym };
      if (latest) return { ...base, tieOut: legacy.tieOut, itd: legacy.itd, previous: legacy.previous, due: legacy.due };
      const itd = Math.round((legacy.previous * (pi + 1)) / PERIODS.length / 1000) * 1000;
      return { ...base, tieOut: 'Tied', itd, previous: itd, due: 0 };
    });
    STATEMENT_LINES.push(...lines);
    const residual = lines.filter((l) => l.tieOut === 'Open').reduce((s, l) => s + l.due, 0);
    STATEMENTS.push({
      id,
      name: `${REINSURER_NAME[reinsurer]} · ${period.label}`,
      contract: 'WAQS-2025',
      reinsurer,
      umr: CONTRACTS[0]!.umr,
      period: period.label,
      stage: latest ? LATEST_STAGE[reinsurer]! : 'Complete',
      version: latest && LATEST_STAGE[reinsurer] !== 'Complete' ? 'v1' : 'v2',
      deliveryState: 'Delivered',
      agreed: latest && LATEST_STAGE[reinsurer] !== 'Complete' ? 'Draft' : 'Agreed',
      treatyYear: 2025,
      latest: latest ? 'Yes' : 'No',
      subjectPremium: Math.round(t.subjectPremium),
      cedingCommission: Math.round(t.cedingCommission),
      claimsSettled: Math.round(t.claimsSettled),
      claimsOutstanding: Math.round(t.claimsOutstanding),
      fet: Math.round(t.fet),
      fundsWithheld: Math.round(t.fundsWithheld),
      brokerage: Math.round(t.brokerage),
      balanceFromCedant: Math.round(balance + residual),
      balanceDue: Math.round(balance),
      residual,
    });
  });
}

/** Latest statement id for a reinsurer (the one its legacy case view shows). */
export function latestStatement(reinsurer: string): string | undefined {
  return STATEMENTS.find((s) => s.reinsurer === reinsurer && s.latest === 'Yes')?.id;
}

// ---------------------------------------------------------------------------
// Rebuild the legacy case tabs (data.ts) from the canonical model.
// ---------------------------------------------------------------------------

const pct = (n: number, d = 2) => `${n.toFixed(d)}%`;
const eur = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1_000 ? `${Math.round(a / 1_000)}K` : `${Math.round(a)}`;
  return `${n < 0 ? '−' : ''}€${s}`;
};
const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

function applyToLegacyViews(): void {
  for (const [reinsurer, viewId] of Object.entries(REINSURER_VIEW)) {
    const view = TREATIES[viewId];
    if (!view) continue;
    const parts = PARTICIPATIONS.filter((p) => p.reinsurer === reinsurer);
    // "Sections" tab (signed lines): one row per section this reinsurer is on.
    view.signedLines = parts.map((p): SignedLineRow => {
      const sec = SECTIONS.find((s) => s.id === p.section)!;
      const carrier = CARRIERS.find((c) => c.id === sec.carrier)!;
      const col = (code: string) => (carrier.code === code ? '100%' : '—');
      return {
        section: sec.name,
        entity: carrier.name,
        line: pct(p.share),
        commType: sec.commissionType,
        commRate: sec.commissionNote || pct(sec.cedingCommissionRate),
        fwMargin: pct(p.fundsWithheldRate),
        fet: pct(sec.fetRate),
        brokerage: pct(CONTRACTS[0]!.brokerageRate),
        asic: col('ASIC'),
        anic: col('ANIC'),
        aiel: col('AIEL'),
        aiuk: col('AIUK'),
        aicc: col('AICC'),
      };
    });
    // "Participations" tab: this reinsurer's waterfall economics per section.
    view.contracts = parts.map((p): ContractRow => {
      const sec = SECTIONS.find((s) => s.id === p.section)!;
      const w = waterfall(p);
      return {
        reinsured: CARRIERS.find((c) => c.id === sec.carrier)!.name,
        section: sec.name,
        currency: 'EUR',
        signedLine: pct(p.share),
        subjectPremium: eur(w.subjectPremium),
        cedingCommission: eur(w.cedingCommission),
        lossRatio: pct(sec.lossRatio, 1),
        lossRatioPct: sec.lossRatio,
      };
    });
    // "Transactions" tab: every transaction on this reinsurer's statements.
    const stmtIds = new Set(STATEMENTS.filter((s) => s.reinsurer === reinsurer).map((s) => s.id));
    view.statements = TRANSACTIONS.filter((t) => stmtIds.has(t.statement)).map(
      (t): StatementRow => ({
        code: t.code,
        type: t.type,
        section: SECTIONS.find((s) => s.id === t.section)!.name,
        currency: t.currency,
        dateIso: t.date,
        date: fmtDate(t.date),
        premiumBasis: t.premiumBasis,
        amount: eur(t.amount),
        status: t.status,
      }),
    );
    view.label = `WAQS 2025 · ${REINSURER_NAME[reinsurer]}`;
    view.period = CONTRACTS[0]!.period;
  }
}
applyToLegacyViews();
