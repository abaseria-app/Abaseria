// Ipon and debt-free challenges (Dec 4, 2026), and the debt snowball. All kept on the phone.
import { db } from './db';
import type { BudgetBill, BudgetExpense, BudgetGoal } from './budget';

export type ChallengeKey = 'weeks52' | 'envelopes100' | 'sprint30' | 'fifty' | 'barya' | 'pasko' | 'noUtang' | 'sell' | 'baon';

const seq = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i + 1));

/** Each square's amount in centavos; 0 for a habit square, which counts days and saves no money. */
export const CHALLENGES: Record<ChallengeKey, { debt: boolean; tiles: number[] }> = {
  weeks52: { debt: false, tiles: seq(52, (i) => i * 2000) },
  envelopes100: { debt: false, tiles: seq(100, (i) => i * 100) },
  sprint30: { debt: false, tiles: seq(30, (i) => i * 1000) },
  fifty: { debt: false, tiles: seq(100, () => 5000) },
  barya: { debt: false, tiles: seq(30, () => 2000) },
  pasko: { debt: false, tiles: seq(24, () => 50000) },
  noUtang: { debt: true, tiles: seq(30, () => 0) },
  sell: { debt: true, tiles: seq(4, () => 0) },
  baon: { debt: true, tiles: seq(20, () => 0) },
};

export const sumTiles = (tiles: number[]) => tiles.reduce((s, v) => s + v, 0);

/** Starts a challenge, or returns the one already running under this key. Custom ones are always new. */
export async function startChallenge(key: string, name: string, tiles: number[], debt = false): Promise<number> {
  return db.transaction('rw', db.budgetGoals, async () => {
    if (key !== 'custom') {
      const running = (await db.budgetGoals.toArray()).find((g) => g.challenge?.key === key);
      if (running) return running.id!;
    }
    return db.budgetGoals.add({ name: name.trim(), targetCentavos: sumTiles(tiles), contributions: [], challenge: { key, tiles, done: [], debt }, createdAt: new Date().toISOString() });
  });
}

/** Ticks or unticks one square. Savings follow the ticks; no account balance changes. */
export async function toggleTile(id: number, index: number, date: string): Promise<void> {
  await db.transaction('rw', db.budgetGoals, async () => {
    const g = await db.budgetGoals.get(id);
    const c = g?.challenge;
    if (!g || !c || index < 0 || index >= c.tiles.length) return;
    const on = c.done.includes(index);
    const done = on ? c.done.filter((i) => i !== index) : [...c.done, index];
    const dates = new Map(c.done.map((i, n) => [i, g.contributions[n]?.date ?? date]));
    await db.budgetGoals.update(id, { challenge: { ...c, done }, contributions: done.map((i) => ({ date: dates.get(i) ?? date, amountCentavos: c.tiles[i] })) });
  });
}

export const runningChallenge = (goals: BudgetGoal[], key: string) => goals.find((g) => g.challenge?.key === key);

// Debt snowball -----------------------------------------------------------------------------------------

export interface SnowballDebt {
  bill: BudgetBill;
  owed: number;
  /** Months from now until it's cleared, 1 = this month. Null: more than 50 years. */
  clearedIn: number | null;
}

export interface Snowball {
  /** Smallest balance first. */
  debts: SnowballDebt[];
  /** Everything that goes to debt each month: the usual payments, those freed by cleared utang, and the extra. */
  monthly: number;
  /** What to pay on the smallest debt this month. */
  focusPayment: number;
  months: number | null;
}

/**
 * Pay the usual amount on every utang, put everything else on the smallest balance, and when one is cleared
 * roll its payment into the next. Monthly utang only. Interest isn't included.
 */
export function snowball(bills: BudgetBill[], extra: number): Snowball {
  const monthlyDebts = bills.filter((b) => b.repeats === 'monthly' && b.debtCentavos != null);
  const debts: SnowballDebt[] = monthlyDebts
    .filter((b) => b.debtCentavos! > 0)
    .sort((a, b) => a.debtCentavos! - b.debtCentavos! || a.name.localeCompare(b.name))
    .map((bill) => ({ bill, owed: bill.debtCentavos!, clearedIn: null }));
  const monthly = monthlyDebts.reduce((s, b) => s + b.amountCentavos, 0) + extra;
  if (!debts.length) return { debts, monthly, focusPayment: 0, months: 0 };
  const left = debts.map((d) => d.owed);
  let focusPayment = 0;
  let months: number | null = null;
  for (let m = 1; m <= 600; m++) {
    let pool = monthly;
    const pay = (i: number, most: number) => {
      const p = Math.max(0, Math.min(most, left[i], pool));
      left[i] -= p;
      pool -= p;
      return p;
    };
    let first = 0;
    debts.forEach((d, i) => {
      const p = pay(i, d.bill.amountCentavos);
      if (i === 0) first = p;
    });
    debts.forEach((_, i) => {
      const p = pay(i, Infinity);
      if (i === 0) first += p;
    });
    if (m === 1) focusPayment = first;
    debts.forEach((d, i) => {
      if (left[i] === 0 && d.clearedIn == null) d.clearedIn = m;
    });
    if (left.every((v) => v === 0)) {
      months = m;
      break;
    }
  }
  return { debts, monthly, focusPayment, months };
}

// Emergency funds ---------------------------------------------------------------------------------------

export type FundKey = 'starter' | 'months' | 'vehicle' | 'medical' | 'house' | 'school';
export const FUND_KEYS: FundKey[] = ['starter', 'months', 'vehicle', 'medical', 'house', 'school'];

/** Suggested starting targets in centavos, which the shopper can change. 'months' comes from their expenses. */
export const FUND_DEFAULTS: Record<FundKey, number | null> = { starter: 2000000, months: null, vehicle: 1500000, medical: 2000000, house: 1500000, school: 1000000 };

/** A target cut into equal squares of whole centavos that add up to exactly the target. */
export function splitTarget(target: number, n: number): number[] {
  const base = Math.floor(target / n);
  const extra = target - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

// One loan ----------------------------------------------------------------------------------------------

export interface LoanRecord {
  rows: Array<{ month: string; date: string; centavos: number }>;
  /** Paid off the loan before it was recorded here. */
  before: number;
  paid: number;
  cleared: boolean;
}

/** What has been paid on one utang, month by month, from the payments recorded on its bill. */
export function loanRecord(bill: BudgetBill, expenses: BudgetExpense[]): LoanRecord {
  const byId = new Map(expenses.map((e) => [e.id, e]));
  const rows = Object.entries(bill.paid ?? {})
    .flatMap(([month, id]) => {
      const e = byId.get(id);
      return e ? [{ month, date: e.date, centavos: e.debtPaidCentavos ?? e.amountCentavos }] : [];
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  const inApp = rows.reduce((s, r) => s + r.centavos, 0);
  const owed = bill.debtCentavos ?? 0;
  const total = Math.max(bill.loanTotalCentavos ?? owed + inApp, owed + inApp);
  return { rows, before: total - owed - inApp, paid: total - owed, cleared: owed === 0 };
}
