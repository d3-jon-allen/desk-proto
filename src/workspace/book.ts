/**
 * Seeded fake underwriting book: members, policies, claims, referrals.
 * Shapes are subsets of ac-exploration (rx-frontend analytics-v2 DemoPolicy /
 * DemoClaim, api/underwriting-referrals UnderwritingReferralDetails). Same seed
 * every load. Link fields hold the target entity's id.
 *
 * Demo assumption: each member's program cedes to one quota share treaty,
 * so policies reach reinsurers through member → treaty → reinsurer.
 */

/** Prototype "today" — matches data.ts TODAY (Feb 9, 2025). */
export const TODAY_ISO = '2025-02-09';

export interface ReinsurerRow {
  id: string;
  name: string;
}

export interface MemberRow {
  id: string;
  name: string;
  region: string;
  programs: string;
  /** Link → treaty the member's program cedes to. */
  treaty: string;
}

export type PolicyStatus = 'Active' | 'Pending renewal' | 'Expired' | 'Cancelled';

export interface PolicyRow {
  policyNumber: string;
  insured: string;
  /** Link → member */
  member: string;
  /** Link → treaty (ceded to) */
  treaty: string;
  program: string;
  product: string;
  lob: string;
  state: string;
  status: PolicyStatus;
  inception: string;
  expiry: string;
  gwp: number;
  limit: number;
  deductible: number;
  tiv: number;
}

export interface ClaimRow {
  claimNumber: string;
  /** Link → policy */
  policy: string;
  causeOfLoss: string;
  tpa: string;
  status: 'New' | 'Open' | 'Closed';
  cat: 'Cat' | 'Non-cat';
  reported: string;
  incurred: number;
  paid: number;
  reserve: number;
  watchlist: 'Yes' | 'No';
}

export interface ReferralRow {
  referralKey: string;
  insured: string;
  /** Link → member */
  member: string;
  /** Link → policy (only once bound) */
  policy: string;
  referralType: 'New business' | 'Renewal' | 'Endorsement';
  state: 'Submitted' | 'In review' | 'Approved' | 'Declined' | 'Member editing';
  lob: string;
  submitted: string;
  inception: string;
  totalSumsInsured: number;
  requiresReinsurance: 'Yes' | 'No' | 'Unsure';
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

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addYear(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export const REINSURERS: ReinsurerRow[] = [
  { id: 'torgus-re', name: 'Torgus Re' },
  { id: 'art', name: 'ART' },
  { id: 'allianz', name: 'Allianz' },
];

/** Treaty id → reinsurer id (treaties live in data.ts). */
export const TREATY_REINSURER: Record<string, string> = {
  'tor-qs-2025': 'torgus-re',
  'art-qs-2025': 'art',
  'allianz-qs-2025': 'allianz',
};

export const MEMBERS: MemberRow[] = [
  { id: 'northbridge', name: 'Northbridge Specialty', region: 'US-East', programs: 'Core, Binder', treaty: 'tor-qs-2025' },
  { id: 'harbor-lane', name: 'Harbor Lane Underwriters', region: 'UK', programs: 'Core', treaty: 'tor-qs-2025' },
  { id: 'cobalt', name: 'Cobalt Risk Partners', region: 'US-West', programs: 'Extended, Facultative', treaty: 'art-qs-2025' },
  { id: 'meridian', name: 'Meridian Program Mgmt', region: 'EMEA', programs: 'Binder', treaty: 'allianz-qs-2025' },
  { id: 'summit', name: 'Summit MGA', region: 'US-East', programs: 'Core, Extended', treaty: 'allianz-qs-2025' },
];

const PRODUCTS: Record<string, string[]> = {
  Property: ['Commercial property', 'Builders risk'],
  Casualty: ['General liability', 'Excess casualty'],
  Cyber: ['Cyber SME'],
  Marine: ['Inland marine', 'Cargo'],
  Professional: ['E&O', 'D&O'],
};

const INSURED_A = ['Granite', 'Bluewater', 'Summit', 'Redwood', 'Ironclad', 'Lakeshore', 'Pioneer', 'Crescent', 'Atlas', 'Keystone', 'Silverline', 'Juniper'];
const INSURED_B = ['Logistics', 'Holdings', 'Builders', 'Foods', 'Health', 'Software', 'Hospitality', 'Manufacturing', 'Properties', 'Marine'];
const STATES = ['TX', 'FL', 'CA', 'NY', 'GA', 'IL', 'NC', 'AZ', 'WA', 'OH'];
const LIMITS = [1_000_000, 2_000_000, 5_000_000, 10_000_000, 25_000_000];
const CAUSES = ['Water', 'Fire', 'Slip/Trip', 'Theft', 'Liability', 'Wind', 'Cyber incident', 'Other'];
const TPAS = ['Crawford', 'Sedgwick', 'Gallagher Bassett', 'In-house'];

const rand = mulberry32(42);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const insuredName = () => `${pick(INSURED_A)} ${pick(INSURED_B)}`;

function generatePolicies(count: number): PolicyRow[] {
  const lobs = Object.keys(PRODUCTS);
  const out: PolicyRow[] = [];
  for (let i = 0; i < count; i++) {
    const member = pick(MEMBERS);
    const lob = pick(lobs);
    const inception = addDays('2024-02-01', Math.floor(rand() * 365));
    const expiry = addYear(inception);
    const limit = pick(LIMITS);
    // Rate on line 0.8%–6% of limit, rounded to $1K.
    const gwp = Math.round((limit * (0.008 + rand() * 0.052)) / 1000) * 1000;
    const toExpiry = daysBetween(TODAY_ISO, expiry);
    const status: PolicyStatus =
      rand() < 0.06 ? 'Cancelled' : toExpiry < 0 ? 'Expired' : toExpiry <= 60 ? 'Pending renewal' : 'Active';
    out.push({
      policyNumber: `PL-${24100 + i * 7}`,
      insured: insuredName(),
      member: member.id,
      treaty: member.treaty,
      program: pick(member.programs.split(', ')),
      product: pick(PRODUCTS[lob]!),
      lob,
      state: pick(STATES),
      status,
      inception,
      expiry,
      gwp,
      limit,
      deductible: pick([10_000, 25_000, 50_000, 100_000]),
      tiv: lob === 'Property' || lob === 'Marine' ? Math.round((limit * (1.5 + rand() * 3)) / 1000) * 1000 : 0,
    });
  }
  return out;
}

function generateClaims(policies: PolicyRow[], count: number): ClaimRow[] {
  const out: ClaimRow[] = [];
  for (let i = 0; i < count; i++) {
    const p = pick(policies.filter((x) => x.status !== 'Cancelled'));
    const span = Math.max(1, Math.min(daysBetween(p.inception, TODAY_ISO), daysBetween(p.inception, p.expiry)));
    const reported = addDays(p.inception, Math.floor(rand() * span));
    const roll = rand();
    const status = roll < 0.15 ? 'New' : roll < 0.65 ? 'Open' : 'Closed';
    // Skewed severity with a thin tail, capped at the policy limit.
    const incurred = Math.min(p.limit, Math.round((2_000 + rand() ** 3 * 400_000) / 100) * 100);
    const paidShare = status === 'Closed' ? 0.7 + rand() * 0.3 : status === 'Open' ? rand() * 0.5 : rand() < 0.3 ? 0.05 : 0;
    const paid = Math.round(incurred * paidShare);
    out.push({
      claimNumber: `CLM-${2001 + i}`,
      policy: p.policyNumber,
      causeOfLoss: p.lob === 'Cyber' ? 'Cyber incident' : pick(CAUSES.filter((c) => c !== 'Cyber incident')),
      tpa: pick(TPAS),
      status,
      cat: rand() < 0.2 ? 'Cat' : 'Non-cat',
      reported,
      incurred,
      paid,
      reserve: Math.max(0, incurred - paid),
      watchlist: 'No',
    });
  }
  // Largest ~15% go on the watchlist.
  [...out]
    .sort((a, b) => b.incurred - a.incurred)
    .slice(0, Math.round(out.length * 0.15))
    .forEach((c) => (c.watchlist = 'Yes'));
  return out;
}

function generateReferrals(policies: PolicyRow[], count: number): ReferralRow[] {
  const states: ReferralRow['state'][] = ['Submitted', 'In review', 'In review', 'Approved', 'Declined', 'Member editing'];
  const out: ReferralRow[] = [];
  for (let i = 0; i < count; i++) {
    const state = pick(states);
    const type = pick<ReferralRow['referralType']>(['New business', 'New business', 'Renewal', 'Endorsement']);
    // Renewals and endorsements reference an existing policy; approved new business points at the bound policy.
    const linked = type !== 'New business' || state === 'Approved' ? pick(policies) : null;
    const member = linked ? MEMBERS.find((m) => m.id === linked.member)! : pick(MEMBERS);
    const submitted = addDays('2024-11-01', Math.floor(rand() * 100));
    const tsi = Math.round((500_000 + rand() ** 2 * 60_000_000) / 10_000) * 10_000;
    out.push({
      referralKey: `REF-${1040 + i}`,
      insured: linked?.insured ?? insuredName(),
      member: member.id,
      policy: linked?.policyNumber ?? '',
      referralType: type,
      state,
      lob: linked?.lob ?? pick(Object.keys(PRODUCTS)),
      submitted,
      inception: addDays(submitted, 30 + Math.floor(rand() * 60)),
      totalSumsInsured: tsi,
      requiresReinsurance: tsi > 25_000_000 ? 'Yes' : pick<ReferralRow['requiresReinsurance']>(['No', 'No', 'Unsure']),
    });
  }
  return out;
}

export const POLICIES: PolicyRow[] = generatePolicies(80);
export const CLAIMS: ClaimRow[] = generateClaims(POLICIES, 70);
export const REFERRALS: ReferralRow[] = generateReferrals(POLICIES, 28);
