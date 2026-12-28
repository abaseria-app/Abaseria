// Saving the household budget on the phone. Every record has its own id, so editing or deleting one row
// can never touch another (the website calculator deleted by list position and removed the wrong row).
import { db } from './db';
import type { BudgetBill, BudgetCategory, BudgetGoal, BudgetIncome } from './budget';
import { dueDateIn, monthOf, type BudgetAccount, type BudgetExpense } from './budget';
import { balanceAfter } from './household';
import { manilaDay } from './visits';
import { towardDebt } from './challenges';

const now = () => new Date().toISOString();

export interface ExpenseInput {
  date: string;
  name: string;
  category: BudgetCategory;
  amountCentavos: number;
  photoId?: number | null;
  /** Leave out to keep what an edited record had; null deducts nothing. */
  paidFrom?: number | null;
  refNo?: string;
}

async function record(accountId: number, centavos: number, label: string, date: string = manilaDay()) {
  if (centavos) await db.budgetEntries.add({ accountId, centavos, label, date, createdAt: now() });
}

/** Takes money out of an account (or onto a card). Refuses to take a cash, bank or e-wallet balance below zero. */
async function spend(accountId: number | null | undefined, centavos: number, label: string, date?: string) {
  if (accountId == null) return;
  const a = await db.budgetAccounts.get(accountId);
  if (!a) return;
  const balanceCentavos = balanceAfter(a, centavos);
  if (centavos > 0 && a.kind !== 'card' && balanceCentavos < 0) throw new Error(`${a.name} doesn’t have that much. Update its balance or pick another.`);
  await db.budgetAccounts.update(accountId, { balanceCentavos, updatedAt: now() });
  await record(accountId, balanceCentavos - a.balanceCentavos, label, date);
}

/** Puts back what an expense took. An account deleted since is left alone. */
const refund = (e: BudgetExpense) => spend(e.paidFrom, -e.amountCentavos, `Undone: ${e.name}`);

export async function saveAccount(input: Pick<BudgetAccount, 'kind' | 'name' | 'balanceCentavos' | 'accountName' | 'accountNo' | 'notes'>, id?: number): Promise<number> {
  const clean = { ...input, name: input.name.trim(), updatedAt: now() };
  return db.transaction('rw', db.budgetAccounts, db.budgetEntries, async () => {
    if (id != null) {
      const old = await db.budgetAccounts.get(id);
      await db.budgetAccounts.update(id, clean);
      if (old) await record(id, clean.balanceCentavos - old.balanceCentavos, 'Balance corrected');
      return id;
    }
    const added = await db.budgetAccounts.add({ ...clean, createdAt: now() });
    await record(added, clean.balanceCentavos, 'Starting balance');
    return added;
  });
}

/** Money put into cash, a bank or an e-wallet. */
export async function moneyIn(accountId: number, centavos: number, label: string, date: string = manilaDay()): Promise<void> {
  await db.transaction('rw', db.budgetAccounts, db.budgetEntries, () => spend(accountId, -centavos, label.trim() || 'Money in', date));
}

/**
 * Takes a finished trip's total from the chosen account (or adds it to a card). A trip is only ever deducted
 * once. Null deducts nothing.
 */
export async function payTrip(tripId: number, accountId: number | null, centavos: number): Promise<void> {
  await db.transaction('rw', db.trips, db.budgetAccounts, db.budgetEntries, async () => {
    const trip = await db.trips.get(tripId);
    if (!trip || trip.paidFrom != null || accountId == null || centavos <= 0) return;
    await spend(accountId, centavos, 'Grocery trip');
    await db.trips.update(tripId, { paidFrom: accountId, paidCentavos: centavos });
  });
}

/**
 * Paying a credit card moves money, so it isn't a new expense (the purchases were counted when charged).
 * Lowers both the account paid from and the amount owed. Null: someone else paid, only the card changes.
 */
export async function payCard(cardId: number, fromId: number | null, centavos: number): Promise<void> {
  await db.transaction('rw', db.budgetAccounts, db.budgetEntries, async () => {
    const card = await db.budgetAccounts.get(cardId);
    if (!card || card.kind !== 'card') throw new Error('That card is gone.');
    if (centavos <= 0 || centavos > card.balanceCentavos) throw new Error('That’s more than what’s owed on the card.');
    if (fromId != null) {
      const from = await db.budgetAccounts.get(fromId);
      if (!from || from.kind === 'card') throw new Error('Pick cash, a bank or an e-wallet.');
      await spend(fromId, centavos, `Paid ${card.name}`);
    }
    await db.budgetAccounts.update(cardId, { balanceCentavos: card.balanceCentavos - centavos, updatedAt: now() });
    await record(cardId, -centavos, 'Payment');
  });
}

export const deleteAccount = (id: number) =>
  db.transaction('rw', db.budgetAccounts, db.budgetEntries, async () => {
    await db.budgetEntries.where('accountId').equals(id).delete();
    await db.budgetAccounts.delete(id);
  });

/** Adds an expense, or saves changes to one. Changing a bill payment keeps its link to the bill. */
export async function saveExpense(input: ExpenseInput, id?: number): Promise<number> {
  const clean = { ...input, name: input.name.trim() };
  if (clean.paidFrom === undefined) delete clean.paidFrom;
  return db.transaction('rw', [db.budgetExpenses, db.budgetBills, db.budgetPhotos, db.budgetAccounts, db.budgetEntries], async () => {
    if (id == null) {
      await spend(clean.paidFrom, clean.amountCentavos, clean.name, clean.date);
      return db.budgetExpenses.add({ ...clean, source: 'manual', billId: null, createdAt: now() });
    }
    const old = await db.budgetExpenses.get(id);
    if (!old) throw new Error('That record is gone.');
    // Only a change of amount or account moves money, so renaming adds no lines to the record.
    const from = clean.paidFrom === undefined ? old.paidFrom : clean.paidFrom;
    if ((from ?? null) !== (old.paidFrom ?? null) || clean.amountCentavos !== old.amountCentavos) {
      await refund(old);
      await spend(from, clean.amountCentavos, clean.name, clean.date);
    }
    // An utang payment whose amount changed clears that much more or less of it.
    let debtPaidCentavos = old.debtPaidCentavos;
    if (old.billId != null && debtPaidCentavos != null) {
      const bill = await db.budgetBills.get(old.billId);
      if (bill?.debtCentavos != null) {
        const owed = bill.debtCentavos + debtPaidCentavos;
        debtPaidCentavos = towardDebt(bill, owed, clean.amountCentavos);
        await db.budgetBills.update(old.billId, { debtCentavos: owed - debtPaidCentavos });
      }
    }
    // A bill payment moved to another month no longer pays this month's bill.
    if (old.billId != null && monthOf(old.date) !== monthOf(clean.date)) await unlinkBill(old.billId, id);
    if (old.photoId != null && old.photoId !== clean.photoId) await db.budgetPhotos.delete(old.photoId);
    await db.budgetExpenses.update(id, { ...clean, debtPaidCentavos });
    return id;
  });
}

/** Removes exactly this expense, its receipt photo and its "paid" mark on a bill, and gives the money back. */
export async function deleteExpense(id: number): Promise<void> {
  await db.transaction('rw', [db.budgetExpenses, db.budgetBills, db.budgetPhotos, db.budgetAccounts, db.budgetEntries], async () => {
    const e = await db.budgetExpenses.get(id);
    if (!e) return;
    await refund(e);
    if (e.billId != null) {
      await unlinkBill(e.billId, id);
      const bill = await db.budgetBills.get(e.billId);
      if (bill?.debtCentavos != null && e.debtPaidCentavos) await db.budgetBills.update(e.billId, { debtCentavos: bill.debtCentavos + e.debtPaidCentavos });
    }
    if (e.photoId != null) await db.budgetPhotos.delete(e.photoId);
    await db.budgetExpenses.delete(id);
  });
}

async function unlinkBill(billId: number, expenseId: number) {
  const bill = await db.budgetBills.get(billId);
  if (!bill) return;
  const paid = Object.fromEntries(Object.entries(bill.paid ?? {}).filter(([, v]) => v !== expenseId));
  await db.budgetBills.update(billId, { paid });
}

// Income ------------------------------------------------------------------------------------------------

export async function saveIncome(input: Pick<BudgetIncome, 'date' | 'source' | 'amountCentavos'>, id?: number): Promise<number> {
  const clean = { ...input, source: input.source.trim() };
  if (id != null) {
    await db.budgetIncome.update(id, clean);
    return id;
  }
  return db.budgetIncome.add({ ...clean, createdAt: now() });
}

export const deleteIncome = (id: number) => db.budgetIncome.delete(id);

// Bills -------------------------------------------------------------------------------------------------

export async function saveBill(input: Pick<BudgetBill, 'name' | 'category' | 'amountCentavos' | 'firstDue' | 'repeats' | 'accountName' | 'accountNo' | 'notes' | 'debtCentavos' | 'loanTotalCentavos' | 'termMonths' | 'interestRate' | 'interestPer'>, id?: number): Promise<number> {
  const clean = { ...input, name: input.name.trim() };
  if (id != null) {
    await db.budgetBills.update(id, clean);
    return id;
  }
  return db.budgetBills.add({ ...clean, paid: {}, createdAt: now() });
}

/** Deletes the bill. Payments already made stay as expenses: that money was really spent. */
export async function deleteBill(id: number): Promise<void> {
  await db.transaction('rw', db.budgetBills, db.budgetExpenses, async () => {
    await db.budgetExpenses.where('billId').equals(id).modify({ billId: null, source: 'manual' });
    await db.budgetBills.delete(id);
  });
}

/**
 * Records this month's payment as an expense and marks the bill paid. Dated today when paying in the bill's
 * month, otherwise on the due date, so the payment counts toward the month the bill belongs to.
 */
export async function markBillPaid(billId: number, month: string, amountCentavos: number, today: string = manilaDay(), paidFrom: number | null = null, proof: { refNo?: string; photoId?: number | null } = {}): Promise<number> {
  return db.transaction('rw', db.budgetBills, db.budgetExpenses, db.budgetAccounts, db.budgetEntries, async () => {
    const bill = await db.budgetBills.get(billId);
    if (!bill) throw new Error('That bill is gone.');
    const due = dueDateIn(bill, month);
    if (!due) throw new Error('That bill isn’t due this month.');
    const existing = bill.paid?.[month];
    if (existing != null && (await db.budgetExpenses.get(existing))) return existing;
    await spend(paidFrom, amountCentavos, bill.name, monthOf(today) === month ? today : due);
    const debtPaidCentavos = bill.debtCentavos != null ? towardDebt(bill, bill.debtCentavos, amountCentavos) : undefined;
    const expenseId = await db.budgetExpenses.add({
      paidFrom,
      debtPaidCentavos,
      date: monthOf(today) === month ? today : due,
      name: bill.name,
      category: bill.category,
      amountCentavos,
      source: 'bill',
      billId,
      photoId: proof.photoId ?? null,
      refNo: proof.refNo?.trim() || undefined,
      createdAt: now(),
    });
    await db.budgetBills.update(billId, {
      paid: { ...(bill.paid ?? {}), [month]: expenseId },
      ...(debtPaidCentavos != null ? { debtCentavos: bill.debtCentavos! - debtPaidCentavos } : {}),
    });
    return expenseId;
  });
}

/** Undo Mark paid: removes the expense it made. */
export async function unmarkBillPaid(billId: number, month: string): Promise<void> {
  const bill = await db.budgetBills.get(billId);
  const expenseId = bill?.paid?.[month];
  if (expenseId != null) await deleteExpense(expenseId);
}

// Savings goals -----------------------------------------------------------------------------------------

export async function saveGoal(input: Pick<BudgetGoal, 'name' | 'targetCentavos' | 'targetMonth'>, id?: number): Promise<number> {
  const clean = { ...input, name: input.name.trim() };
  if (id != null) {
    await db.budgetGoals.update(id, clean);
    return id;
  }
  return db.budgetGoals.add({ ...clean, contributions: [], createdAt: now() });
}

export async function addToGoal(id: number, amountCentavos: number, date: string = manilaDay()): Promise<void> {
  await db.transaction('rw', db.budgetGoals, async () => {
    const g = await db.budgetGoals.get(id);
    if (!g) throw new Error('That goal is gone.');
    await db.budgetGoals.update(id, { contributions: [...g.contributions, { date, amountCentavos }] });
  });
}

export const deleteGoal = (id: number) => db.budgetGoals.delete(id);

// Monthly budget ----------------------------------------------------------------------------------------

/** Sets this month's household budget; later months follow it until they get their own. Null clears it. */
export async function setMonthBudget(month: string, centavos: number | null): Promise<void> {
  await db.budgetMonths.put({ month, budgetCentavos: centavos && centavos > 0 ? centavos : 0 });
}

// Receipt photos ----------------------------------------------------------------------------------------

/** Long side of a kept receipt photo. Enough to read a printed total; about 100–250 KB as JPEG. */
export const RECEIPT_MAX_SIDE = 1400;

export function fitInside(w: number, h: number, max: number = RECEIPT_MAX_SIDE): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

/** Shrinks a camera photo and re-encodes it (which also drops the location and phone data cameras attach). */
export async function shrinkReceipt(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const { w, h } = fitInside(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t read that photo.'))), 'image/jpeg', 0.7));
}

export const savePhoto = (blob: Blob) => db.budgetPhotos.add({ blob, createdAt: now() });
export const deletePhoto = (id: number) => db.budgetPhotos.delete(id);
