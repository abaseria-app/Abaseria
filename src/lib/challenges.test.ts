import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { goalSaved, type BudgetBill } from './budget';
import { CHALLENGES, loanRecord, snowball, splitTarget, startChallenge, sumTiles, toggleTile, monthlyRate, realMonthlyRate, towardDebt } from './challenges';

beforeEach(() => db.budgetGoals.clear());
const debt = (name: string, amountCentavos: number, debtCentavos: number): BudgetBill => ({ name, category: 'others', amountCentavos, debtCentavos, firstDue: '2026-12-05', repeats: 'monthly', paid: {}, createdAt: '' });

describe('challenges', () => {
  it('has the totals shown on the squares', () => {
    expect(['weeks52', 'envelopes100', 'sprint30', 'fifty', 'barya', 'pasko'].map((k) => sumTiles(CHALLENGES[k as 'barya'].tiles) / 100)).toEqual([27560, 5050, 4650, 5000, 600, 12000]);
  });

  it('starts once, and savings follow the ticks', async () => {
    const id = await startChallenge('barya', 'Barya jar', CHALLENGES.barya.tiles);
    expect(await startChallenge('barya', 'Barya jar', CHALLENGES.barya.tiles)).toBe(id);
    await toggleTile(id, 0, '2026-12-04');
    await toggleTile(id, 5, '2026-12-05');
    await toggleTile(id, 0, '2026-12-06');
    const g = (await db.budgetGoals.get(id))!;
    expect([g.challenge!.done, goalSaved(g), g.contributions[0].date]).toEqual([[5], 2000, '2026-12-05']);
  });

  it('snowball pays the smallest first and rolls its payment over', () => {
    const s = snowball([debt('Big', 100000, 600000), debt('Small', 50000, 100000)], 50000);
    expect(s.debts.map((d) => [d.bill.name, d.clearedIn])).toEqual([['Small', 1], ['Big', 4]]);
    expect([s.focusPayment, s.monthly, s.months]).toEqual([100000, 200000, 4]);
  });

  it('keeps rolling the payment of an utang already cleared', () => {
    expect(snowball([debt('Done', 50000, 0), debt('Left', 100000, 300000)], 0).focusPayment).toBe(150000);
  });
});

describe('funds and loans', () => {
  it('cuts a target into squares that add up exactly', () => {
    const t = splitTarget(2000000, 30);
    expect([t.length, sumTiles(t)]).toEqual([30, 2000000]);
  });

  it('records a loan month by month, including what was paid before', () => {
    const bill = { ...debt('Loan', 1000, 3000), id: 1, loanTotalCentavos: 10000, paid: { '2026-12': 7 } };
    const r = loanRecord(bill, [{ id: 7, date: '2026-12-15', name: 'Loan', category: 'others', amountCentavos: 1000, source: 'bill', debtPaidCentavos: 1000, createdAt: '' }]);
    expect([r.rows.length, r.before, r.paid, r.cleared]).toEqual([1, 6000, 7000, false]);
  });
});

describe('interest', () => {
  const loan = (name: string, monthly: number, owed: number, rate: number): BudgetBill => ({ ...debt(name, monthly, owed), interestRate: rate, interestPer: 'month' });

  it('finds the real monthly rate of an add-on loan', () => {
    // 400,000 at 10% a year add-on for 48 months
    expect(realMonthlyRate(40000000, 1166700, 48) * 100).toBeCloseTo(1.47, 2);
    expect(realMonthlyRate(100000, 10000, 10)).toBe(0);
  });

  it('uses the terms over the contract rate, and the contract rate without them', () => {
    expect(monthlyRate({ ...debt('A', 1166700, 1), loanTotalCentavos: 40000000, termMonths: 48, interestRate: 10, interestPer: 'year' })).toBeCloseTo(0.0147, 3);
    expect(monthlyRate({ ...debt('B', 500, 1), interestRate: 24, interestPer: 'year' })).toBeCloseTo(0.02);
    expect(monthlyRate(debt('C', 500, 1))).toBe(0);
  });

  it('snowball takes the smallest first, avalanche the dearest', () => {
    const bills = [loan('Card', 50000, 800000, 3), loan('Friend', 50000, 300000, 0)];
    const snow = snowball(bills, 100000, 'snow');
    const ava = snowball(bills, 100000, 'ava');
    expect([snow.debts[0].bill.name, ava.debts[0].bill.name]).toEqual(['Friend', 'Card']);
    expect(ava.interest).toBeLessThan(snow.interest);
  });

  it('says never when the payments do not cover the interest', () => {
    expect(snowball([loan('Deep', 1000, 1000000, 5)], 0).months).toBeNull();
  });

  it('takes interest off a payment before the balance', () => {
    expect(towardDebt(loan('Card', 50000, 100000, 3), 100000, 50000)).toBe(47000);
    expect(towardDebt(debt('Plain', 50000, 100000), 100000, 50000)).toBe(50000);
  });
});
