// Household plan: where the money is (typed by the user, kept on this phone) and what's still to pay.
import type { BillDue, BudgetAccount, BudgetEntry } from './budget';

export interface Totals {
  cash: number;
  bank: number;
  ewallet: number;
  /** Cash + bank + e-wallet. Cards aren't money you have. */
  asset: number;
  /** Owed on credit cards. */
  cardOwed: number;
}

export function totals(accounts: BudgetAccount[]): Totals {
  const sum = (kind: BudgetAccount['kind']) => accounts.filter((a) => a.kind === kind).reduce((s, a) => s + a.balanceCentavos, 0);
  const cash = sum('cash');
  const bank = sum('bank');
  const ewallet = sum('ewallet');
  return { cash, bank, ewallet, asset: cash + bank + ewallet, cardOwed: sum('card') };
}

/** An account's balance after spending from it. On a card, spending adds to what's owed. */
export function balanceAfter(a: Pick<BudgetAccount, 'kind' | 'balanceCentavos'>, centavos: number): number {
  return a.kind === 'card' ? a.balanceCentavos + centavos : a.balanceCentavos - centavos;
}

/** What's still to pay on these bills. All payments of one utang together never exceed what's left on it. */
export function unpaidTotal(bills: BillDue[]): number {
  const left = new Map<unknown, number>();
  let sum = 0;
  for (const b of bills) {
    if (b.paidExpenseId != null) continue;
    if (b.bill.debtCentavos == null) {
      sum += b.bill.amountCentavos;
      continue;
    }
    const key = b.bill.id ?? b.bill;
    const owed = left.get(key) ?? b.bill.debtCentavos;
    const part = Math.min(b.bill.amountCentavos, owed);
    left.set(key, owed - part);
    sum += part;
  }
  return sum;
}

export interface LedgerRow {
  entry: BudgetEntry;
  /** Money out (on a card: a charge). */
  debit: number;
  /** Money in (on a card: a payment). */
  credit: number;
  balance: number;
}

/** Debit, credit and running balance, newest first. Worked back from today's balance, so the top line always matches it. */
export function ledger(a: Pick<BudgetAccount, 'kind' | 'balanceCentavos'>, entries: BudgetEntry[]): LedgerRow[] {
  let balance = a.balanceCentavos;
  return [...entries]
    .sort((x, y) => (y.id ?? 0) - (x.id ?? 0))
    .map((entry) => {
      const out = a.kind === 'card' ? entry.centavos : -entry.centavos;
      const row = { entry, debit: Math.max(0, out), credit: Math.max(0, -out), balance };
      balance -= entry.centavos;
      return row;
    });
}
