/**
 * Seeded fake policy book — shape is a subset of ac-exploration's DemoPolicy
 * (rx-frontend analytics-v2/data/demo-types.ts). Same seed every load.
 */

export type PolicyStatus = 'Active' | 'Pending renewal' | 'Expired' | 'Cancelled';

export interface PolicyRow {
  policyNumber: string;
  insured: string;
  member: string;
  product: string;
  lob: string;
  state: string;
  status: PolicyStatus;
  /** ISO YYYY-MM-DD */
  inception: string;
  /** ISO YYYY-MM-DD */
  expiry: string;
  /** Gross written premium, USD */
  gwp: number;
  /** Per-occurrence limit, USD */
  limit: number;
  /** Deductible, USD */
  deductible: number;
}

/** Prototype "today" — matches data.ts TODAY (Feb 9, 2025). */
export const TODAY_ISO = '2025-02-09';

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

const MEMBERS = [
  'Northbridge Specialty',
  'Harbor Lane Underwriters',
  'Cobalt Risk Partners',
  'Meridian Program Mgmt',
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

function generatePolicies(count: number): PolicyRow[] {
  const rand = mulberry32(42);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const lobs = Object.keys(PRODUCTS);
  const out: PolicyRow[] = [];
  for (let i = 0; i < count; i++) {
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
      insured: `${pick(INSURED_A)} ${pick(INSURED_B)}`,
      member: pick(MEMBERS),
      product: pick(PRODUCTS[lob]!),
      lob,
      state: pick(STATES),
      status,
      inception,
      expiry,
      gwp,
      limit,
      deductible: pick([10_000, 25_000, 50_000, 100_000]),
    });
  }
  return out;
}

export const POLICIES: PolicyRow[] = generatePolicies(36);
