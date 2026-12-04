import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { goalSaved, type BudgetBill } from './budget';
import { CHALLENGES, loanRecord, snowball, splitTarget, startChallenge, sumTiles, toggleTile } from './challenges';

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
