// Household records (Dec 28, 2026): the starting point, one page per account and per bill, and proof of payment.
import { useState } from 'react';
import { MoneyField, SheetFrame, TextField, peso } from '../components/BudgetForms';
import { billSchedule, type BudgetAccount, type BudgetBill, type BudgetEntry, type BudgetExpense } from '../lib/budget';
import { moneyIn, saveAccount, saveBill } from '../lib/budgetStore';
import { ledger } from '../lib/household';
import { formatPeso, parsePesoInput } from '../lib/money';
import { S } from '../strings';

const T = S.book;
const dayFmt = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const day = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));

export type PageSheet =
  | { kind: 'expense'; expense?: BudgetExpense }
  | { kind: 'account'; account?: BudgetAccount }
  | { kind: 'bill'; bill?: BudgetBill }
  | { kind: 'payCard'; card: BudgetAccount }
  | { kind: 'moneyIn'; account: BudgetAccount };

/** A label and its value; account numbers get a Copy button. */
function Fact({ label, value, copy }: { label: string; value?: string | null; copy?: boolean }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <div className="pera-row static">
      <span>{label}</span>
      <strong>{value}</strong>
      {copy && (
        <button className="link" onClick={() => void navigator.clipboard.writeText(value).then(() => setDone(true))}>
          {done ? T.copied : T.copy}
        </button>
      )}
    </div>
  );
}

export function AccountPage({ account, entries, setSheet }: { account: BudgetAccount; entries: BudgetEntry[]; setSheet: (s: PageSheet) => void }) {
  const rows = ledger(account, entries);
  const card = account.kind === 'card';
  return (
    <>
      <div className="pera-total">
        <span>{account.name}</span>
        <strong>{peso(account.balanceCentavos)}</strong>
      </div>
      <Fact label={T.nameShown} value={account.accountName} />
      <Fact label={card ? T.last4Shown : T.noShown} value={account.accountNo} copy={!card} />
      <Fact label={T.notes} value={account.notes} />
      <div className="budget-actions">
        {card ? (
          <button className="btn primary" disabled={account.balanceCentavos <= 0} onClick={() => setSheet({ kind: 'payCard', card: account })}>
            {S.budget.plan.payCard(account.name)}
          </button>
        ) : (
          <button className="btn primary" onClick={() => setSheet({ kind: 'moneyIn', account })}>{T.moneyIn}</button>
        )}
        <button className="btn secondary" onClick={() => setSheet({ kind: 'expense' })}>{S.budget.addExpense}</button>
      </div>
      <button className="link" onClick={() => setSheet({ kind: 'account', account })}>{T.edit}</button>
      <h2>{T.records}</h2>
      {rows.length === 0 ? (
        <p className="hint">{T.noEntries}</p>
      ) : (
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">{T.date}</th>
              <th scope="col">{T.debit}</th>
              <th scope="col">{T.credit}</th>
              <th scope="col">{card ? T.owed : T.balance}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.entry.id}>
                <th scope="row">
                  {r.entry.label}
                  <small>{day(r.entry.date)}</small>
                </th>
                <td>{r.debit ? peso(r.debit) : ''}</td>
                <td>{r.credit ? peso(r.credit) : ''}</td>
                <td>{peso(r.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="hint small">{card ? T.cardHint : T.debitHint}</p>
    </>
  );
}

export function MoneyInSheet({ account, today, onClose }: { account: BudgetAccount; today: string; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame title={T.moneyInTitle(account.name)} onClose={onClose} canSave={!!centavos} onSave={() => moneyIn(account.id!, centavos!, label, today)}>
      <MoneyField label={S.budget.sheet.amount} value={amount} onChange={setAmount} autoFocus />
      <TextField label={T.moneyInFrom} value={label} onChange={setLabel} placeholder={T.moneyInPlaceholder} />
    </SheetFrame>
  );
}

export function BillPage({ bill, expenses, month, setSheet }: { bill: BudgetBill; expenses: BudgetExpense[]; month: string; setSheet: (s: PageSheet) => void }) {
  const loan = bill.debtCentavos != null;
  const paid = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  const coming = billSchedule(bill, month);
  return (
    <>
      <div className="pera-total">
        <span>{bill.name}</span>
        <strong>{peso(loan ? bill.debtCentavos! : bill.amountCentavos)}</strong>
        <small>{loan ? T.stillOwed : T.usual}</small>
      </div>
      <Fact label={T.nameShown} value={bill.accountName} />
      <Fact label={T.noShown} value={bill.accountNo} copy />
      {loan && <Fact label={T.amort} value={peso(bill.amountCentavos)} />}
      <Fact label={T.principal} value={bill.loanTotalCentavos ? peso(bill.loanTotalCentavos) : null} />
      <Fact label={T.term} value={bill.termMonths ? T.months(bill.termMonths) : null} />
      <Fact label={T.rate} value={bill.interestRate ? T.rateLine(bill.interestRate, bill.interestPer ?? 'month') : null} />
      <Fact label={T.repeats} value={S.budget.plan.repeats[bill.repeats]} />
      <Fact label={T.notes} value={bill.notes} />
      <button className="btn secondary wide-top" onClick={() => setSheet({ kind: 'bill', bill })}>{T.edit}</button>

      {coming.length > 0 && (
        <details className="budget-tips">
          <summary>{T.schedule}</summary>
          {coming.map((c) => (
            <div className="pera-row static" key={c.due}>
              <span>{day(c.due)}</span>
              <strong>{c.paid ? T.paidMark : peso(c.centavos)}</strong>
            </div>
          ))}
        </details>
      )}
      <h2>{T.history}</h2>
      {paid.length === 0 ? <p className="hint">{T.noHistory}</p> : <Payments rows={paid} setSheet={setSheet} />}
    </>
  );
}

function Payments({ rows, setSheet }: { rows: BudgetExpense[]; setSheet: (s: PageSheet) => void }) {
  return (
    <ul className="trip-list budget-rows">
      {rows.map((e) => (
        <li key={e.id}>
          <button className="budget-row" onClick={() => setSheet({ kind: 'expense', expense: e })}>
            <span className="budget-row-text">
              <strong>{e.name}</strong>
              <small>
                {day(e.date)}
                {e.refNo && ` · ${T.ref} ${e.refNo}`}
                {e.photoId != null && ` · ${S.budget.photoTag}`}
              </small>
            </span>
            <strong>{formatPeso(e.amountCentavos)}</strong>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Proofs({ expenses, setSheet }: { expenses: BudgetExpense[]; setSheet: (s: PageSheet) => void }) {
  const [query, setQuery] = useState('');
  const all = expenses.filter((e) => e.refNo || e.photoId != null);
  const q = query.trim().toLowerCase();
  const rows = all.filter((e) => `${e.name} ${e.refNo ?? ''}`.toLowerCase().includes(q)).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <h2>{T.proofs}</h2>
      <p className="hint small">{T.proofsHint}</p>
      {all.length === 0 ? (
        <p className="hint">{T.noProofs}</p>
      ) : (
        <>
          <label className="field">
            <span className="label">{T.searchProofs}</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <Payments rows={rows} setSheet={setSheet} />
        </>
      )}
    </>
  );
}

interface MoneyRow { name: string; amount: string; open: boolean; accountName: string; accountNo: string }
interface BillRow { amount: string; due: string; open: boolean; accountName: string; accountNo: string }

/** First-time setup: what's on hand today and the regular bills. Only filled-in rows are saved. */
export function StartingPoint({ today, onDone }: { today: string; onDone: () => void }) {
  const [cash, setCash] = useState('');
  const blank = { name: '', amount: '', open: false, accountName: '', accountNo: '' };
  const [bank, setBank] = useState<MoneyRow>(blank);
  const [wallet, setWallet] = useState<MoneyRow>(blank);
  const [bills, setBills] = useState<BillRow[]>(T.bills.map(() => ({ amount: '', due: today, open: false, accountName: '', accountNo: '' })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bill = (i: number, change: Partial<BillRow>) => setBills((all) => all.map((b, n) => (n === i ? { ...b, ...change } : b)));
  const filled = parsePesoInput(cash) != null || [bank, wallet].some((r) => parsePesoInput(r.amount) != null) || bills.some((b) => parsePesoInput(b.amount));

  async function save() {
    setBusy(true);
    try {
      const onHand = parsePesoInput(cash);
      if (onHand != null) await saveAccount({ kind: 'cash', name: S.budget.plan.kinds.cash, balanceCentavos: onHand });
      for (const [kind, r] of [['bank', bank], ['ewallet', wallet]] as const) {
        const balanceCentavos = parsePesoInput(r.amount);
        if (balanceCentavos != null) await saveAccount({ kind, name: r.name.trim() || S.budget.plan.kinds[kind], balanceCentavos, accountName: r.accountName.trim(), accountNo: r.accountNo.trim() });
      }
      for (const [i, b] of bills.entries()) {
        const amountCentavos = parsePesoInput(b.amount);
        if (!amountCentavos) continue;
        const kind = T.bills[i];
        await saveBill({ name: kind.label, category: kind.category, amountCentavos, firstDue: b.due || today, repeats: 'monthly', accountName: b.accountName.trim(), accountNo: b.accountNo.trim() });
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const details = (r: { open: boolean; accountName: string; accountNo: string }, set: (c: { open?: boolean; accountName?: string; accountNo?: string }) => void) =>
    r.open ? (
      <>
        <TextField label={T.accountName} value={r.accountName} onChange={(accountName) => set({ accountName })} />
        <TextField label={T.accountNo} value={r.accountNo} onChange={(accountNo) => set({ accountNo })} />
      </>
    ) : (
      <button className="link" onClick={() => set({ open: true })}>{T.details}</button>
    );

  const money = (title: string, nameLabel: string, names: string[], r: MoneyRow, set: (r: MoneyRow) => void) => (
    <section className="pie-card">
      <h3>{title}</h3>
      <div className="chips plan-names">
        {names.map((n) => (
          <button key={n} className={`chip ${r.name === n ? 'on' : ''}`} onClick={() => set({ ...r, name: n })}>{n}</button>
        ))}
      </div>
      <TextField label={nameLabel} value={r.name} onChange={(name) => set({ ...r, name })} />
      <MoneyField label={`${title} ${T.balance.toLowerCase()} (₱)`} value={r.amount} onChange={(amount) => set({ ...r, amount })} />
      {details(r, (c) => set({ ...r, ...c }))}
    </section>
  );

  return (
    <>
      <h2>{T.startTitle}</h2>
      <p className="warn">{T.warn}</p>
      <p className="hint">{T.startHint}</p>
      <h2>{T.haveTitle}</h2>
      <MoneyField label={T.cash} value={cash} onChange={setCash} />
      {money(T.bank, T.bankName, S.budget.plan.names.bank, bank, setBank)}
      {money(T.ewallet, T.ewalletName, S.budget.plan.names.ewallet, wallet, setWallet)}
      <h2>{T.billsTitle}</h2>
      {T.bills.map((k, i) => (
        <section className="pie-card" key={k.label}>
          <MoneyField label={T.amount(k.label)} value={bills[i].amount} onChange={(amount) => bill(i, { amount })} />
          {bills[i].amount && (
            <>
              <label className="field">
                <span className="label">{T.due(k.label)}</span>
                <input type="date" value={bills[i].due} onChange={(e) => bill(i, { due: e.target.value })} />
              </label>
              {details(bills[i], (c) => bill(i, c))}
            </>
          )}
        </section>
      ))}
      <p className="hint small">{T.notBackedUp}</p>
      {error && <p className="warn">{error}</p>}
      <button className="btn primary wide-top" disabled={busy || !filled} onClick={() => void save()}>{S.budget.sheet.save}</button>
    </>
  );
}
