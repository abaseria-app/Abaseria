import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { billsForMonth, dueDateIn, earlierUnpaid } from './budget';
import { deleteExpense, markBillPaid, payCard, payTrip, saveAccount, saveBill, saveExpense, unmarkBillPaid } from './budgetStore';
import { totals, unpaidTotal } from './household';

beforeEach(async () => {
  await Promise.all([db.budgetAccounts.clear(), db.budgetBills.clear(), db.budgetExpenses.clear()]);
});
const bal = async (id: number) => (await db.budgetAccounts.get(id))!.balanceCentavos;

describe('household plan', () => {
  it('adds up what you have, without cards', async () => {
    await saveAccount({ kind: 'cash', name: 'Wallet', balanceCentavos: 200000 });
    await saveAccount({ kind: 'bank', name: 'BDO', balanceCentavos: 1200000 });
    await saveAccount({ kind: 'ewallet', name: 'GCash', balanceCentavos: 350000 });
    await saveAccount({ kind: 'card', name: 'Card', balanceCentavos: 900000 });
    expect(totals(await db.budgetAccounts.toArray())).toMatchObject({ asset: 1750000, cardOwed: 900000 });
  });

  it('paying a bill takes it from the account, and undo puts it back', async () => {
    const bdo = await saveAccount({ kind: 'bank', name: 'BDO', balanceCentavos: 1200000 });
    const bill = await saveBill({ name: 'Loan', category: 'others', amountCentavos: 125000, firstDue: '2026-12-05', repeats: 'monthly', debtCentavos: 200000 });
    await markBillPaid(bill, '2026-12', 125000, '2026-12-04', bdo);
    expect(await bal(bdo)).toBe(1075000);
    expect((await db.budgetBills.get(bill))!.debtCentavos).toBe(75000);
    expect(unpaidTotal(billsForMonth(await db.budgetBills.toArray(), '2027-01', '2027-01-01', new Set()))).toBe(75000);
    await unmarkBillPaid(bill, '2026-12');
    expect(await bal(bdo)).toBe(1200000);
    expect((await db.budgetBills.get(bill))!.debtCentavos).toBe(200000);
  });

  it('refuses to overdraw and saves nothing; a card just owes more', async () => {
    const cash = await saveAccount({ kind: 'cash', name: 'Wallet', balanceCentavos: 1000 });
    const card = await saveAccount({ kind: 'card', name: 'Card', balanceCentavos: 0 });
    await expect(saveExpense({ name: 'x', category: 'others', amountCentavos: 5000, date: '2026-12-04', paidFrom: cash })).rejects.toThrow();
    expect(await db.budgetExpenses.count()).toBe(0);
    const id = await saveExpense({ name: 'x', category: 'others', amountCentavos: 5000, date: '2026-12-04', paidFrom: card });
    expect(await bal(card)).toBe(5000);
    await saveExpense({ name: 'x', category: 'others', amountCentavos: 800, date: '2026-12-04', paidFrom: cash }, id);
    expect([await bal(card), await bal(cash)]).toEqual([0, 200]);
    await deleteExpense(id);
    expect(await bal(cash)).toBe(1000);
  });

  it('knows quarterly and yearly bills', () => {
    const b = { firstDue: '2026-12-10', repeats: 'quarterly' as const };
    expect([dueDateIn(b, '2027-01'), dueDateIn(b, '2027-03')]).toEqual([null, '2027-03-10']);
    expect(dueDateIn({ ...b, repeats: 'yearly' }, '2027-12')).toBe('2027-12-10');
  });

  it('takes a trip from the chosen account once only', async () => {
    const cash = await saveAccount({ kind: 'cash', name: 'Wallet', balanceCentavos: 100000 });
    const trip = await db.trips.add({ chain: 'SM', customStore: null, budgetCentavos: null, testerId: null, tripIndex: 1, prompted: false, startedAt: '2026-12-04T01:00:00Z', endedAt: null, receiptMatched: null, receiptTotalCentavos: null, receiptItemCount: null });
    await payTrip(trip, cash, 30000);
    await payTrip(trip, cash, 30000);
    expect(await bal(cash)).toBe(70000);
  });

  it('paying a card lowers both sides and adds no expense', async () => {
    const bank = await saveAccount({ kind: 'bank', name: 'BDO', balanceCentavos: 100000 });
    const card = await saveAccount({ kind: 'card', name: 'Card', balanceCentavos: 40000 });
    await expect(payCard(card, bank, 50000)).rejects.toThrow();
    await payCard(card, bank, 25000);
    expect([await bal(bank), await bal(card), await db.budgetExpenses.count()]).toEqual([75000, 15000, 0]);
  });

  it('keeps earlier months owing until paid, without inventing months before the bill was added', async () => {
    const id = await saveBill({ name: 'Rent', category: 'rent', amountCentavos: 500000, firstDue: '2026-01-05', repeats: 'monthly' });
    await db.budgetBills.update(id, { createdAt: '2026-10-01T00:00:00Z' });
    const earlier = async () => earlierUnpaid(await db.budgetBills.toArray(), '2026-12', '2026-12-04', new Set((await db.budgetExpenses.toArray()).map((e) => e.id!)));
    expect((await earlier()).map((b) => b.due)).toEqual(['2026-10-05', '2026-11-05']);
    await markBillPaid(id, '2026-10', 500000, '2026-12-04');
    expect(unpaidTotal(await earlier())).toBe(500000);
  });

  it('never counts more than an utang still owes across months', async () => {
    const id = await saveBill({ name: 'Loan', category: 'others', amountCentavos: 1000, firstDue: '2026-10-05', repeats: 'monthly', debtCentavos: 1500 });
    await db.budgetBills.update(id, { createdAt: '2026-10-01T00:00:00Z' });
    expect(unpaidTotal(earlierUnpaid(await db.budgetBills.toArray(), '2027-01', '2027-01-01', new Set()))).toBe(1500);
  });
});
