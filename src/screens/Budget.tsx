import { AccountSheet, MoneyField, PayFrom, SheetFrame, TextField, canPay, peso, pesoInput, RateFields } from '../components/BudgetForms';
import { CatCard, CatPanel } from '../components/CatCompanion';
// The Budget tab on Explore: the whole household's month, with groceries filled in from trips.
// Budget Module Plan steps B2–B8. Everything is read from and saved to the phone only.
import { categoryBreakdown } from '../lib/breakdown';
import { CATEGORY_BY_ID } from '../lib/categories';
import type { Item, Trip } from '../lib/db';
import { Fragment, useEffect, useState } from 'react';
import { Ipon, type IponPage } from './Ipon';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db } from '../lib/db';
import { formatPeso, parsePesoInput } from '../lib/money';
import { parseBudget, setMonthlyBudget } from '../lib/monthlyBudget';
import { manilaDay } from '../lib/visits';
import { shareOrDownload, toCsv } from '../lib/export';
import {
  BUDGET_CATEGORY_IDS,
  BUDGET_COLORS,
  BUDGET_CSV_HEADERS,
  BUDGET_INK,
  budgetCsvRows,
  goalSaved,
  monthView,
  percentages,
  searchRows,
  shiftMonth,
  thisMonth,
  tripSpends,
  type BillDue,
  type BudgetCategory,
  type BudgetExpense,
  type BudgetGoal,
  type BudgetIncome,
  type BudgetBill,
  type MonthView,
  type Row,
  monthOf,
  type TripSpend,
  type BudgetAccount,
  earlierUnpaid,
  monthlyNeed,
} from '../lib/budget';
import { totals, unpaidTotal } from '../lib/household';
import { AccountPage, BillPage, MoneyInSheet, Proofs, StartingPoint } from './BudgetPages';
import {
  addToGoal,
  deleteBill,
  deleteExpense,
  deleteGoal,
  deleteIncome,
  markBillPaid,
  payCard,
  saveBill,
  saveExpense,
  saveGoal,
  saveIncome,
  savePhoto,
  setMonthBudget,
  shrinkReceipt,
  unmarkBillPaid,
} from '../lib/budgetStore';

type View = 'home' | 'pera' | 'overview' | 'records' | 'bills' | 'income' | 'goals' | 'ipon' | 'cat' | 'start' | 'account' | 'bill' | 'proofs';
const REPORTS: View[] = ['overview', 'records', 'income'];

type Sheet =
  | { kind: 'expense'; expense?: BudgetExpense }
  | { kind: 'income'; income?: BudgetIncome }
  | { kind: 'bill'; bill?: BudgetBill }
  | { kind: 'pay'; due: BillDue; suggest?: number }
  | { kind: 'payCard'; card: BudgetAccount }
  | { kind: 'account'; account?: BudgetAccount }
  | { kind: 'goal'; goal?: BudgetGoal }
  | { kind: 'addToGoal'; goal: BudgetGoal }
  | { kind: 'monthBudget' }
  | { kind: 'groceryBudget' }
  | { kind: 'moneyIn'; account: BudgetAccount }
  | { kind: 'accountPage'; id: number }
  | { kind: 'billPage'; id: number };

const T = S.budget;
const catLabel = (c: BudgetCategory) => T.categories[c] ?? c;
const dayFmt = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const fmtMonth = (m: string) => monthFmt.format(new Date(`${m}-01T00:00:00Z`));

export function Budget() {
  const today = manilaDay();
  const current = thisMonth();
  const [month, setMonth] = useState(current);
  const [view, setView] = useState<View>('home');
  const [openId, setOpenId] = useState(0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [query, setQuery] = useState('');
  const [ipon, setIpon] = useState<IponPage>({ page: 'list' });
  const [note, setNote] = useState<string | null>(null);

  const data = useLiveQuery(async () => {
    const [expenses, income, bills, goals, months, trips, items, grocery, accounts] = await Promise.all([
      db.budgetExpenses.toArray(),
      db.budgetIncome.toArray(),
      db.budgetBills.toArray(),
      db.budgetGoals.toArray(),
      db.budgetMonths.toArray(),
      db.trips.toArray(),
      db.items.toArray(),
      db.settings.get('monthlyBudget'),
      db.budgetAccounts.toArray(),
    ]);
    const entries = await db.budgetEntries.toArray();
    return { entries, accounts, expenses, income, bills, goals, months, trips: tripSpends(trips, items), allItems: items, tripRows: trips, grocery: parseBudget(grocery?.value ?? null) };
  }, []);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(t);
  }, [note]);

  if (!data) return <section className="budget" aria-busy="true" />;

  const v = monthView(data, month, today);
  const expenseById = new Map(data.expenses.map((e) => [e.id!, e]));
  const earlier = earlierUnpaid(data.bills, current, today, new Set(expenseById.keys()));
  const close = () => setSheet(null);
  // Account and bill pages are views, not forms; everything else opens as a form over the tab.
  const show = (s: Sheet) => {
    if (s.kind !== 'accountPage' && s.kind !== 'billPage') return setSheet(s);
    setOpenId(s.id);
    setView(s.kind === 'accountPage' ? 'account' : 'bill');
    window.scrollTo(0, 0);
  };
  const openAccount = data.accounts.find((a) => a.id === openId);
  const openBill = data.bills.find((b) => b.id === openId);

  async function exportMonth() {
    const csv = toCsv(budgetCsvRows(v, catLabel), BUDGET_CSV_HEADERS);
    await shareOrDownload([new File([csv], `abaseria-budget-${month}.csv`, { type: 'text/csv' })], `Abaseria budget, ${fmtMonth(month)}`);
    setNote(T.exported);
  }

  return (
    <section className="budget">
      {view !== 'home' && !(view === 'ipon' && ipon.page !== 'list') && (
        <button className="link plan-back" onClick={() => { setView('home'); setMonth(current); }}>
          {T.plan.back}
        </button>
      )}
      {view !== 'home' && view !== 'pera' && view !== 'goals' && view !== 'ipon' && view !== 'cat' && view !== 'start' && view !== 'account' && view !== 'bill' && view !== 'proofs' && (
        <>
          <div className="month-switch">
            <button className="month-arrow" aria-label={T.prevMonth} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
            <h2>{fmtMonth(month)}</h2>
            <button className="month-arrow" aria-label={T.nextMonth} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
          </div>
          {month !== current && (
            <button className="link month-today" onClick={() => setMonth(current)}>
              {T.thisMonth}
            </button>
          )}
        </>
      )}
      {REPORTS.includes(view) && (
        <nav className="chips budget-views" aria-label={T.viewsLabel}>
          {REPORTS.map((id) => (
            <button key={id} className={`chip ${view === id ? 'on' : ''}`} aria-pressed={view === id} onClick={() => setView(id)}>
              {T.views[id as 'overview' | 'records' | 'income']}
            </button>
          ))}
        </nav>
      )}

      {note && <p className="toast">{note}</p>}

      {view === 'home' && <PlanHome earlier={earlier} v={monthView(data, current, today)} accounts={data.accounts} goals={data.goals} setSheet={show} setView={setView} openIpon={() => { setIpon({ page: 'list' }); setView('ipon'); }} openSnowball={() => { setIpon({ page: 'snowball' }); setView('ipon'); }} />}
      {view === 'cat' && <CatPanel />}
      {view === 'pera' && <Pera earlier={earlier} v={monthView(data, current, today)} accounts={data.accounts} setSheet={show} setView={setView} />}
      {view === 'overview' && (
        <Overview v={v} month={month} data={data} expenseById={expenseById} setSheet={show} setView={setView} onExport={() => void exportMonth()} />
      )}
      {view === 'records' && <Records v={v} query={query} setQuery={setQuery} setSheet={show} />}
      {view === 'bills' && month === current && earlier.length > 0 && <EarlierBills bills={earlier} expenseById={expenseById} setSheet={show} />}
      {view === 'bills' && <Bills v={v} expenseById={expenseById} month={month} setSheet={show} />}
      {view === 'income' && <Income v={v} setSheet={show} />}
      {view === 'ipon' && (
        <Ipon
          at={ipon}
          go={(p) => { setIpon(p); window.scrollTo(0, 0); }}
          goals={data.goals}
          bills={data.bills}
          expenses={data.expenses}
          due={monthView(data, current, today).bills}
          today={today}
          onGoals={() => setView('goals')}
          onEditDebt={(bill) => setSheet({ kind: 'bill', bill })}
          onPay={(due, suggest) => setSheet({ kind: 'pay', due, suggest })}
        />
      )}
      {view === 'goals' && <Goals goals={data.goals.filter((g) => !g.challenge)} setSheet={show} />}

      {view === 'start' && <StartingPoint today={today} onDone={() => setView('home')} />}
      {view === 'account' && openAccount && <AccountPage account={openAccount} entries={data.entries.filter((e) => e.accountId === openId)} setSheet={show} />}
      {view === 'bill' && openBill && <BillPage bill={openBill} expenses={data.expenses.filter((e) => e.billId === openId)} month={current} setSheet={show} />}
      {view === 'proofs' && <Proofs expenses={data.expenses} setSheet={show} />}

      {sheet && <SheetFor sheet={sheet} accounts={data.accounts} month={view === 'home' || view === 'pera' ? current : month} today={today} v={v} grocery={data.grocery?.centavos ?? null} onClose={close} />}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Household plan (Dec 4, 2026): free money, the next bill, and three doors

function PlanHome({ v, earlier, accounts, goals, setSheet, setView, openIpon, openSnowball }: { openIpon: () => void; openSnowball: () => void; v: MonthView; earlier: BillDue[]; accounts: BudgetAccount[]; goals: BudgetGoal[]; setSheet: (s: Sheet) => void; setView: (v: View) => void }) {
  const t = totals(accounts);
  const open = [...earlier, ...v.bills.filter((b) => b.paidExpenseId == null)];
  const unpaid = unpaidTotal(open);
  const free = t.asset - unpaid;
  const next = open[0];
  const saved = goals.reduce((s, g) => s + goalSaved(g), 0);
  return (
    <>
      <h2 className="plan-title">{T.plan.title}</h2>
      <div className="plan-free">
        {accounts.length ? (
          <>
            <span>{free < 0 ? T.plan.short : T.plan.free}</span>
            <strong>{peso(Math.abs(free))}</strong>
            <small>{T.plan.freeHint(peso(t.asset), peso(unpaid))}</small>
          </>
        ) : (
          <>
            <span>{T.plan.start}</span>
            <button className="btn secondary" onClick={() => setView('start')}>{S.book.start}</button>
          </>
        )}
      </div>
      {next && (
        <div className={`plan-next ${next.overdue ? 'overdue' : ''}`}>
          <span>
            <strong>{T.plan.next(next.bill.name)}</strong>
            <small>{next.overdue ? T.overdue(fmtDay(next.due)) : T.due(fmtDay(next.due))} · {peso(next.bill.amountCentavos)}</small>
          </span>
          <button className="btn primary small" onClick={() => setSheet({ kind: 'pay', due: next })}>{T.plan.pay}</button>
        </div>
      )}
      <div className="plan-tiles">
        <button onClick={() => setView('pera')}>
          <span>{T.plan.pera}</span>
          <strong>{peso(t.asset)}</strong>
          <small>{T.plan.asset}</small>
        </button>
        <button onClick={() => setView('bills')}>
          <span>{T.plan.bayarin}</span>
          <strong>{peso(unpaid)}</strong>
          <small>{T.plan.unpaid(open.length)}</small>
        </button>
        <button onClick={openIpon}>
          <span>{T.plan.ipon}</span>
          <strong>{peso(saved)}</strong>
          <small>{T.plan.running(goals.filter((g) => !g.challenge?.debt).length)}</small>
        </button>
      </div>
      <div className="me-menu"><CatCard onOpen={() => setView('cat')} /></div>
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'expense' })}>{T.addExpense}</button>
      <button className="link plan-more" onClick={() => setView('proofs')}>{S.book.proofs} ›</button>
      <button className="link plan-more" onClick={openSnowball}>{T.challenges.snow.title} ›</button>
      <button className="link plan-more" onClick={() => setView('overview')}>{T.plan.reports}</button>
    </>
  );
}

function Pera({ v, earlier, accounts, setSheet, setView }: { v: MonthView; earlier: BillDue[]; accounts: BudgetAccount[]; setSheet: (s: Sheet) => void; setView: (v: View) => void }) {
  const t = totals(accounts);
  const unpaid = unpaidTotal([...earlier, ...v.bills]);
  const group = (kind: BudgetAccount['kind'], total: number) => {
    const list = accounts.filter((a) => a.kind === kind);
    if (!list.length && kind === 'card') return null;
    return (
      <section className="pera-group" key={kind}>
        <h3><span>{T.plan.kindTotals[kind]}</span><span>{peso(total)}</span></h3>
        {list.map((a) => (
          <Fragment key={a.id}>
            <button className="pera-row" onClick={() => setSheet({ kind: 'accountPage', id: a.id! })}>
              <span>{a.name}</span>
              <strong>{peso(a.balanceCentavos)}</strong>
            </button>
            {a.kind === 'card' && a.balanceCentavos > 0 && (
              <button className="btn secondary small" onClick={() => setSheet({ kind: 'payCard', card: a })}>{T.plan.payCard(a.name)}</button>
            )}
          </Fragment>
        ))}
      </section>
    );
  };
  return (
    <>
      <div className="pera-total"><span>{T.plan.totalAsset}</span><strong>{peso(t.asset)}</strong></div>
      {group('cash', t.cash)}
      {group('bank', t.bank)}
      {group('ewallet', t.ewallet)}
      {group('card', t.cardOwed)}
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'account' })}>{T.plan.addAccount}</button>
      <h2>{T.plan.expenses(fmtMonth(v.month))}</h2>
      <div className="pera-row static"><span>{T.plan.spent}</span><strong>{peso(v.spent)}</strong></div>
      <button className="pera-row" onClick={() => setView('bills')}><span>{T.plan.toPay}</span><strong>{peso(unpaid)}</strong></button>
      <div className="pera-row static"><span>{t.asset - unpaid < 0 ? T.plan.short : T.plan.free}</span><strong>{peso(Math.abs(t.asset - unpaid))}</strong></div>
      <p className="hint small">{T.plan.peraNote}</p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Views

interface OverviewProps {
  v: MonthView;
  month: string;
  data: { grocery: { centavos: number } | null; trips: TripSpend[]; allItems: Item[]; tripRows: Trip[] };
  expenseById: Map<number, BudgetExpense>;
  setSheet: (s: Sheet) => void;
  setView: (v: View) => void;
  onExport: () => void;
}

function Overview({ v, month, data, expenseById, setSheet, setView, onExport }: OverviewProps) {
  const over = v.left != null && v.left < 0;
  const groceries = v.byCategory.find((c) => c.id === 'groceries')?.centavos ?? 0;
  const groceryBudget = data.grocery?.centavos ?? null;
  return (
    <>
      <section className={`spend-card budget-card ${over ? 'over' : ''}`}>
        <span className="label">{T.spentIn(fmtMonth(month))}</span>
        <div className="spend-num">{formatPeso(v.spent)}</div>
        {v.budget != null ? (
          <>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, v.pct!)} aria-label={T.used(v.pct!)}>
              <div style={{ width: `${Math.min(100, v.pct!)}%` }} />
            </div>
            <p className="spend-sub strong">
              {over ? T.overBy(peso(-v.left!), peso(v.budget)) : v.left === 0 ? T.exactly(peso(v.budget)) : T.leftOf(peso(v.left!), peso(v.budget))}
            </p>
            <p className="spend-sub">
              {T.used(v.pct!)} ·{' '}
              <button className="link inline" onClick={() => setSheet({ kind: 'monthBudget' })}>
                {T.editBudget}
              </button>
            </p>
          </>
        ) : (
          <>
            <p className="spend-sub">{T.noBudget}</p>
            <div className="budget-card-actions">
              <button className="btn secondary" onClick={() => setSheet({ kind: 'monthBudget' })}>
                {T.setBudget}
              </button>
            </div>
          </>
        )}
        {v.income > 0 && <p className="spend-sub">{T.incomeLine(peso(v.income))}</p>}
      </section>

      <div className="budget-actions">
        <button className="btn primary" onClick={() => setSheet({ kind: 'expense' })}>
          {T.addExpense}
        </button>
        <button className="btn secondary" onClick={() => setSheet({ kind: 'income' })}>
          {T.recordIncome}
        </button>
      </div>

      <section className="pie-card">
        <div className="section-head">
          <h2>{T.billsTitle}</h2>
          <button className="link" onClick={() => setView('bills')}>{T.allBills}</button>
        </div>
        {v.bills.length === 0 ? (
          <p className="hint">{T.noBills}</p>
        ) : (
          <>
            <BillList bills={v.bills.slice(0, 3)} expenseById={expenseById} month={month} setSheet={setSheet} />
            {v.unpaidBills > 0 && <p className="hint small">{T.unpaidTotal(peso(v.unpaidBills))}</p>}
          </>
        )}
      </section>

      <section className="pie-card">
        <h2>{T.byCategory}</h2>
        <CategoryChart v={v} />
        {v.groceriesFromTrips > 0 && <p className="hint small">{T.fromTrips(peso(v.groceriesFromTrips))}</p>}
        <p className="hint small">
          {groceryBudget != null && (groceries > groceryBudget ? T.groceryOver(peso(groceries - groceryBudget), peso(groceryBudget)) : T.groceryBudget(peso(groceryBudget - groceries), peso(groceryBudget)))}{' '}
          <button className="link inline" onClick={() => setSheet({ kind: 'groceryBudget' })}>
            {groceryBudget != null ? T.changeGroceryBudget : T.setGroceryBudget}
          </button>
        </p>
      </section>

      <GroceryBreakdown month={month} data={data} />

      <section>
        <div className="section-head">
          <h2>{T.recent}</h2>
          <button className="link" onClick={() => setView('records')}>{T.allRecords}</button>
        </div>
        {v.rows.length === 0 ? <p className="hint">{T.noRecords}</p> : <RowList rows={v.rows.slice(0, 3)} setSheet={setSheet} />}
      </section>

      <details className="budget-tips">
        <summary>{T.tipsTitle}</summary>
        <ol>
          {T.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
      </details>

      <p className="hint small">{T.onPhone}</p>
      <button className="link" onClick={onExport}>{T.exportCsv}</button>
    </>
  );
}

/** This month's shopping trips split by item category. Typed-in grocery expenses aren't items, so they're not here. */
function GroceryBreakdown({ month, data }: { month: string; data: OverviewProps['data'] }) {
  const inMonth = new Set(data.trips.filter((t) => monthOf(t.date) === month).map((t) => t.tripId));
  if (!inMonth.size) return null;
  const trips = data.tripRows
    .filter((t) => inMonth.has(t.id!))
    .map((t) => ({ startedAt: t.startedAt, receiptCentavos: t.receiptTotalCentavos, items: data.allItems.filter((i) => i.tripId === t.id && !i.removed) }));
  const b = categoryBreakdown(trips, new Date(0), new Date(8.64e15));
  const pct = percentages(b.slices.map((s) => s.centavos));
  return (
    <section className="pie-card">
      <h2>{T.groceryByCategory}</h2>
      <ul className="legend">
        {b.slices.map((s, i) => (
          <li key={s.id}>
            <span className="dot" style={{ background: s.id === 'unitemized' ? '#d6d3d1' : CATEGORY_BY_ID[s.id].color }} />
            <span className="legend-name">{s.id === 'unitemized' ? S.home.unitemized : CATEGORY_BY_ID[s.id].label}</span>
            <span className="legend-amt">{formatPeso(s.centavos)}</span>
            <span className="legend-pct">{pct[i]}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CategoryChart({ v }: { v: MonthView }) {
  const pct = percentages(v.byCategory.map((c) => c.centavos));
  const r = 60;
  const c = 2 * Math.PI * r;
  const gap = v.byCategory.length > 1 ? 1.5 : 0;
  let offset = 0;
  return (
    <>
      <div className="donut">
        <svg viewBox="0 0 160 160" role="img" aria-label={v.byCategory.map((s) => `${catLabel(s.id)} ${formatPeso(s.centavos)}`).join(', ') || T.nothingYet}>
          <circle cx="80" cy="80" r={r} fill="none" stroke="#ebe9e2" strokeWidth="22" />
          {v.byCategory.map((s) => {
            const len = (s.centavos / v.spent) * c;
            const el = (
              <circle key={s.id} cx="80" cy="80" r={r} fill="none" stroke={BUDGET_COLORS[s.id]} strokeWidth="22"
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)" />
            );
            offset += len;
            return el;
          })}
        </svg>
        <div className="donut-center">
          {v.spent > 0 && <strong>{formatPeso(v.spent)}</strong>}
          {v.spent === 0 && <span>{T.nothingYet}</span>}
        </div>
      </div>
      {v.byCategory.length > 0 && (
        <ul className="legend">
          {v.byCategory.map((s, i) => (
            <li key={s.id}>
              <span className="dot" style={{ background: BUDGET_COLORS[s.id] }} />
              <span className="legend-name">{catLabel(s.id)}</span>
              <span className="legend-amt">{formatPeso(s.centavos)}</span>
              <span className="legend-pct">{pct[i]}%</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RowList({ rows, setSheet }: { rows: Row[]; setSheet: (s: Sheet) => void }) {
  return (
    <ul className="trip-list budget-rows">
      {rows.map((r) => {
        const body = (
          <>
            <span className="budget-dot" style={{ background: BUDGET_COLORS[r.category] }} aria-hidden="true" />
            <span className="budget-row-text">
              <strong>{r.name}</strong>
              <small>
                {fmtDay(r.date)} · {catLabel(r.category)}
                {r.kind === 'trip' && ` · ${T.tripTag}`}
                {r.kind === 'expense' && r.expense.source === 'bill' && ` · ${T.billTag}`}
                {r.kind === 'expense' && r.expense.photoId != null && ` · ${T.photoTag}`}
              </small>
            </span>
            <strong>{formatPeso(r.centavos)}</strong>
          </>
        );
        return (
          <li key={r.key}>
            {r.kind === 'expense' ? (
              <button className="budget-row" onClick={() => setSheet({ kind: 'expense', expense: r.expense })}>
                {body}
              </button>
            ) : (
              <div className="budget-row">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Records({ v, query, setQuery, setSheet }: { v: MonthView; query: string; setQuery: (q: string) => void; setSheet: (s: Sheet) => void }) {
  const rows = searchRows(v.rows, query, catLabel);
  return (
    <>
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'expense' })}>
        {T.addExpense}
      </button>
      <label className="field">
        <span className="label">{T.search}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <p className="hint">{T.monthTotal(rows.length, formatPeso(rows.reduce((s, r) => s + r.centavos, 0)))}</p>
      {v.rows.length === 0 ? <p className="hint">{T.noRecords}</p> : rows.length === 0 ? <p className="hint">{T.noMatch}</p> : <RowList rows={rows} setSheet={setSheet} />}
      {v.groceriesFromTrips > 0 && <p className="hint small">{T.tripNote}</p>}
    </>
  );
}

function BillList({ bills, expenseById, month, setSheet }: { bills: BillDue[]; expenseById: Map<number, BudgetExpense>; month: string; setSheet: (s: Sheet) => void }) {
  return (
    <ul className="bill-list">
      {bills.map((b) => {
        const paid = b.paidExpenseId != null ? expenseById.get(b.paidExpenseId) : undefined;
        return (
          <li key={b.bill.id} className={b.overdue ? 'overdue' : paid ? 'paid' : ''}>
            <button className="bill-main" onClick={() => setSheet({ kind: 'billPage', id: b.bill.id! })}>
              <strong>{b.bill.name}</strong>
              <small>{paid ? `${T.paid} ${fmtDay(paid.date)}` : b.overdue ? T.overdue(fmtDay(b.due)) : T.due(fmtDay(b.due))}</small>
              {b.bill.debtCentavos != null && <small>{b.bill.debtCentavos === 0 ? T.plan.cleared : T.plan.utang(peso(b.bill.debtCentavos), Math.ceil(b.bill.debtCentavos / b.bill.amountCentavos), b.bill.repeats === 'monthly')}</small>}
            </button>
            <span className="bill-amt">{formatPeso(paid?.amountCentavos ?? b.bill.amountCentavos)}</span>
            {paid ? (
              <button className="link" onClick={() => void unmarkBillPaid(b.bill.id!, month)}>
                {T.undoPaid}
              </button>
            ) : (
              <button className="btn primary small" onClick={() => setSheet({ kind: 'pay', due: b })}>
                {T.markPaid}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Unpaid bills left over from earlier months. Each is paid against its own month. */
function EarlierBills({ bills, expenseById, setSheet }: { bills: BillDue[]; expenseById: Map<number, BudgetExpense>; setSheet: (s: Sheet) => void }) {
  return (
    <>
      <h2>{T.plan.earlier}</h2>
      {[...new Set(bills.map((b) => b.due.slice(0, 7)))].map((m) => (
        <BillList key={m} bills={bills.filter((b) => b.due.startsWith(m))} expenseById={expenseById} month={m} setSheet={setSheet} />
      ))}
    </>
  );
}

function Bills({ v, expenseById, month, setSheet }: { v: MonthView; expenseById: Map<number, BudgetExpense>; month: string; setSheet: (s: Sheet) => void }) {
  return (
    <>
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'bill' })}>
        {T.addBill}
      </button>
      {v.bills.length === 0 ? <p className="hint">{T.noBills}</p> : <BillList bills={v.bills} expenseById={expenseById} month={month} setSheet={setSheet} />}
      {unpaidTotal(v.bills) > 0 && <p className="hint">{T.unpaidTotal(peso(unpaidTotal(v.bills)))}</p>}
    </>
  );
}

function Income({ v, setSheet }: { v: MonthView; setSheet: (s: Sheet) => void }) {
  return (
    <>
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'income' })}>
        {T.recordIncome}
      </button>
      {v.incomeRows.length === 0 ? (
        <p className="hint">{T.noIncome}</p>
      ) : (
        <>
          <p className="hint">{T.incomeTotal(formatPeso(v.income))}</p>
          <ul className="trip-list budget-rows">
            {v.incomeRows.map((i) => (
              <li key={i.id}>
                <button className="budget-row" onClick={() => setSheet({ kind: 'income', income: i })}>
                  <span className="budget-row-text">
                    <strong>{i.source}</strong>
                    <small>{fmtDay(i.date)}</small>
                  </span>
                  <strong>{formatPeso(i.amountCentavos)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Goals({ goals, setSheet }: { goals: BudgetGoal[]; setSheet: (s: Sheet) => void }) {
  return (
    <>
      <h2>{T.goalsTitle}</h2>
      <button className="btn primary wide-top" onClick={() => setSheet({ kind: 'goal' })}>
        {T.addGoal}
      </button>
      {goals.length === 0 ? (
        <p className="hint">{T.noGoals}</p>
      ) : (
        <ul className="goal-list">
          {goals.map((g) => {
            const saved = goalSaved(g);
            const pct = g.targetCentavos > 0 ? Math.min(100, Math.round((saved / g.targetCentavos) * 100)) : 0;
            return (
              <li key={g.id} className="pie-card">
                <button className="goal-name" onClick={() => setSheet({ kind: 'goal', goal: g })}>
                  <strong>{g.name}</strong>
                  <small>{saved >= g.targetCentavos ? T.goalDone : T.goalProgress(peso(saved), peso(g.targetCentavos))}</small>
                </button>
                {g.targetMonth && saved < g.targetCentavos && <p className="hint small">{S.book.need(peso(monthlyNeed(g.targetCentavos, saved, g.targetMonth, thisMonth())), fmtMonth(g.targetMonth))}</p>}
                <div className="bar goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div style={{ width: `${pct}%` }} />
                </div>
                <button className="btn secondary small" onClick={() => setSheet({ kind: 'addToGoal', goal: g })}>
                  {T.addMoney}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Sheets (full-screen forms over the tab)

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} required />
    </label>
  );
}

function CategoryPicker({ value, onChange }: { value: BudgetCategory; onChange: (c: BudgetCategory) => void }) {
  return (
    <>
      <p className="label">{T.sheet.category}</p>
      <div className="chips cat-chips" role="radiogroup" aria-label={T.sheet.category}>
        {BUDGET_CATEGORY_IDS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={value === c}
            className={`chip cat ${value === c ? 'on' : ''}`}
            style={{ ['--cat' as string]: BUDGET_COLORS[c], ['--cat-ink' as string]: BUDGET_INK[c] }}
            onClick={() => onChange(c)}
          >
            {catLabel(c)}
          </button>
        ))}
      </div>
    </>
  );
}

const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

function SheetFor({ sheet, accounts, month, today, v, grocery, onClose }: { sheet: Sheet; accounts: BudgetAccount[]; month: string; today: string; v: MonthView; grocery: number | null; onClose: () => void }) {
  // New records in another month start on its 1st, so they land in the month on screen.
  const defaultDate = month === today.slice(0, 7) ? today : `${month}-01`;
  switch (sheet.kind) {
    case 'expense':
      return <ExpenseSheet accounts={accounts} expense={sheet.expense} defaultDate={defaultDate} onClose={onClose} />;
    case 'income':
      return <IncomeSheet income={sheet.income} defaultDate={defaultDate} onClose={onClose} />;
    case 'bill':
      return <BillSheet bill={sheet.bill} defaultDate={defaultDate} onClose={onClose} />;
    case 'pay':
      return <PaySheet accounts={accounts} due={sheet.due} suggest={sheet.suggest} today={today} onClose={onClose} />;
    case 'payCard':
      return <PayCardSheet accounts={accounts} card={sheet.card} onClose={onClose} />;
    case 'account':
      return <AccountSheet account={sheet.account} onClose={onClose} />;
    case 'goal':
      return <GoalSheet goal={sheet.goal} onClose={onClose} />;
    case 'addToGoal':
      return <AddToGoalSheet goal={sheet.goal} today={today} onClose={onClose} />;
    case 'monthBudget':
      return <MonthBudgetSheet month={month} current={v.budget} income={v.income} onClose={onClose} />;
    case 'groceryBudget':
      return <GroceryBudgetSheet current={grocery} onClose={onClose} />;
    case 'moneyIn':
      return <MoneyInSheet account={sheet.account} today={today} onClose={onClose} />;
    case 'accountPage':
    case 'billPage':
      return null;
  }
}

function ExpenseSheet({ accounts, expense, defaultDate, onClose }: { accounts: BudgetAccount[]; expense?: BudgetExpense; defaultDate: string; onClose: () => void }) {
  const [name, setName] = useState(expense?.name ?? '');
  const [category, setCategory] = useState<BudgetCategory>(expense?.category ?? 'groceries');
  const [amount, setAmount] = useState(expense ? pesoInput(expense.amountCentavos) : '');
  const [date, setDate] = useState(expense?.date ?? defaultDate);
  const [refNo, setRefNo] = useState(expense?.refNo ?? '');
  const photo = usePhoto(expense?.photoId ?? null);
  const centavos = parsePesoInput(amount);

  const [from, setFrom] = useState<number | null | undefined>(expense ? (expense.paidFrom ?? null) : undefined);
  const was = expense?.paidFrom != null ? { id: expense.paidFrom, centavos: expense.amountCentavos } : undefined;

  return (
    <SheetFrame
      title={expense ? T.sheet.editExpense : T.sheet.newExpense}
      onClose={onClose}
      canSave={!!name.trim() && !!centavos && validDate(date) && canPay(accounts, from, centavos, was)}
      onSave={async () => {
        await saveExpense({ name, category, amountCentavos: centavos!, date, photoId: await photo.keep(), paidFrom: from ?? null, refNo: refNo.trim() }, expense?.id);
      }}
      onDelete={expense ? () => deleteExpense(expense.id!) : undefined}
    >
      <TextField label={T.sheet.name} value={name} onChange={setName} placeholder={T.sheet.namePlaceholder} autoFocus={!expense} />
      <MoneyField label={T.sheet.amount} value={amount} onChange={setAmount} />
      <DateField label={T.sheet.date} value={date} onChange={setDate} />
      <CategoryPicker value={category} onChange={setCategory} />
      <PayFrom accounts={accounts} value={from} onChange={setFrom} amount={centavos} was={was} />

      <TextField label={S.book.refNo} value={refNo} onChange={setRefNo} />
      <PhotoField photo={photo} />
    </SheetFrame>
  );
}

/** A photo picked in a form. It's saved only when the form is, so a cancelled form leaves nothing behind. */
function usePhoto(initial: number | null) {
  const [photoId, setPhotoId] = useState<number | null>(initial);
  const [newPhoto, setNewPhoto] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  const preview = usePhotoUrl(newPhoto, newPhoto ? null : photoId);
  async function pick(file: File | undefined) {
    if (!file) return;
    setFailed(false);
    try {
      setNewPhoto(await shrinkReceipt(file));
    } catch {
      setFailed(true);
    }
  }
  const remove = () => {
    setNewPhoto(null);
    setPhotoId(null);
  };
  const keep = async () => (newPhoto ? await savePhoto(newPhoto) : photoId);
  return { preview, failed, pick, remove, keep };
}

function PhotoField({ photo }: { photo: ReturnType<typeof usePhoto> }) {
  return (
    <>
      <p className="label">{T.sheet.photo}</p>
      {photo.preview ? (
        <div className="receipt-preview">
          <img src={photo.preview} alt="" />
          <button className="link" onClick={photo.remove}>
            {T.sheet.removePhoto}
          </button>
        </div>
      ) : (
        <label className="btn secondary receipt-pick">
          {T.sheet.addPhoto}
          <input type="file" accept="image/*" hidden onChange={(e) => void photo.pick(e.target.files?.[0])} />
        </label>
      )}
      {photo.failed && <p className="warn">{T.sheet.photoFailed}</p>}
      <p className="hint small">{T.sheet.photoNote}</p>
    </>
  );
}

/** An object URL for a picked photo, or for a photo already kept on the phone. */
function usePhotoUrl(blob: Blob | null, photoId: number | null): string | null {
  const stored = useLiveQuery(() => (photoId != null ? db.budgetPhotos.get(photoId) : undefined), [photoId]);
  const source = blob ?? stored?.blob ?? null;
  const [made, setMade] = useState<{ source: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!source) return;
    const url = URL.createObjectURL(source);
    // An object URL is made and freed outside React; keeping it in state ties its life to the blob.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMade({ source, url });
    return () => URL.revokeObjectURL(url);
  }, [source]);
  return source && made?.source === source ? made.url : null;
}

function IncomeSheet({ income, defaultDate, onClose }: { income?: BudgetIncome; defaultDate: string; onClose: () => void }) {
  const [source, setSource] = useState(income?.source ?? '');
  const [amount, setAmount] = useState(income ? pesoInput(income.amountCentavos) : '');
  const [date, setDate] = useState(income?.date ?? defaultDate);
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame
      title={income ? T.sheet.editIncome : T.sheet.newIncome}
      onClose={onClose}
      canSave={!!source.trim() && !!centavos && validDate(date)}
      onSave={() => saveIncome({ source, amountCentavos: centavos!, date }, income?.id)}
      onDelete={income ? () => deleteIncome(income.id!) : undefined}
    >
      <TextField label={T.sheet.source} value={source} onChange={setSource} placeholder={T.sheet.sourcePlaceholder} autoFocus={!income} />
      <MoneyField label={T.sheet.amount} value={amount} onChange={setAmount} />
      <DateField label={T.sheet.date} value={date} onChange={setDate} />
    </SheetFrame>
  );
}

function BillSheet({ bill, defaultDate, onClose }: { bill?: BudgetBill; defaultDate: string; onClose: () => void }) {
  const [name, setName] = useState(bill?.name ?? '');
  const [category, setCategory] = useState<BudgetCategory>(bill?.category ?? 'others');
  const [amount, setAmount] = useState(bill ? pesoInput(bill.amountCentavos) : '');
  const [firstDue, setFirstDue] = useState(bill?.firstDue ?? defaultDate);
  const [repeats, setRepeats] = useState<BudgetBill['repeats']>(bill?.repeats ?? 'monthly');
  const [accountNo, setAccountNo] = useState(bill?.accountNo ?? '');
  const [accountName, setAccountName] = useState(bill?.accountName ?? '');
  const [notes, setNotes] = useState(bill?.notes ?? '');
  const [debt, setDebt] = useState(bill?.debtCentavos != null ? pesoInput(bill.debtCentavos) : '');
  const [isDebt, setIsDebt] = useState(bill?.debtCentavos != null);
  const [more, setMore] = useState(!!(bill?.accountNo || bill?.accountName || bill?.notes));
  const [principal, setPrincipal] = useState(bill?.loanTotalCentavos ? pesoInput(bill.loanTotalCentavos) : '');
  const [term, setTerm] = useState(bill?.termMonths ? String(bill.termMonths) : '');
  const [rate, setRate] = useState(bill?.interestRate ? String(bill.interestRate) : '');
  const [per, setPer] = useState<'month' | 'year'>(bill?.interestPer ?? 'month');
  const centavos = parsePesoInput(amount);
  const owed = parsePesoInput(debt);
  return (
    <SheetFrame
      title={bill ? T.sheet.editBill : T.sheet.newBill}
      onClose={onClose}
      canSave={!!name.trim() && !!centavos && validDate(firstDue) && (!isDebt || owed != null)}
      onSave={() => saveBill({ name, category, amountCentavos: centavos!, firstDue, repeats, accountName: accountName.trim(), accountNo: accountNo.trim(), notes: notes.trim(), debtCentavos: isDebt ? owed : null, loanTotalCentavos: isDebt ? parsePesoInput(principal) || null : null, termMonths: isDebt ? Number(term) || null : null, interestRate: isDebt ? Number(rate) || null : null, interestPer: per }, bill?.id)}
      onDelete={bill ? () => deleteBill(bill.id!) : undefined}
    >
      {!bill && (
        <div className="chips plan-names" aria-label={T.plan.tapOne}>
          {T.plan.billKinds.map((k) => (
            <button
              key={k.label}
              className={`chip ${name === k.label ? 'on' : ''}`}
              onClick={() => {
                setName(k.label);
                setCategory(k.category);
                setRepeats(k.repeats);
                setIsDebt(!!k.debt);
              }}
            >
              {k.label}
            </button>
          ))}
        </div>
      )}
      <TextField label={T.sheet.billName} value={name} onChange={setName} placeholder={T.sheet.billPlaceholder} />
      <MoneyField label={T.sheet.usualAmount} value={amount} onChange={setAmount} />
      <DateField label={T.sheet.firstDue} value={firstDue} onChange={setFirstDue} />
      {isDebt && <MoneyField label={T.plan.stillOwed} value={debt} onChange={setDebt} />}
      {isDebt && (
        <>
          <MoneyField label={T.challenges.loan.total} value={principal} onChange={setPrincipal} />
          <TextField label={T.challenges.loan.term} value={term} onChange={(v) => setTerm(v.replace(/\D/g, ''))} />
          <RateFields rate={rate} per={per} setRate={setRate} setPer={setPer} />
        </>
      )}
      <button className="link" aria-expanded={more} onClick={() => setMore((m) => !m)}>
        {more ? T.plan.less : T.plan.more}
      </button>
      {more && (
        <>
          <TextField label={S.book.accountName} value={accountName} onChange={setAccountName} />
          <TextField label={T.plan.accountNo} value={accountNo} onChange={setAccountNo} />
          <p className="hint small">{S.book.warn}</p>
          <p className="label">{T.sheet.repeats}</p>
          <div className="chips" role="radiogroup" aria-label={T.sheet.repeats}>
            {(['monthly', 'quarterly', 'yearly', 'once'] as const).map((r) => (
              <button key={r} role="radio" aria-checked={repeats === r} className={`chip ${repeats === r ? 'on' : ''}`} onClick={() => setRepeats(r)}>
                {T.plan.repeats[r]}
              </button>
            ))}
          </div>
          <label className="check-row">
            <input type="checkbox" checked={isDebt} onChange={(e) => setIsDebt(e.target.checked)} /> {T.plan.isDebt}
          </label>
          <TextField label={T.plan.notes} value={notes} onChange={setNotes} />
          <CategoryPicker value={category} onChange={setCategory} />
        </>
      )}
    </SheetFrame>
  );
}

function PayCardSheet({ accounts, card, onClose }: { accounts: BudgetAccount[]; card: BudgetAccount; onClose: () => void }) {
  const [amount, setAmount] = useState(pesoInput(card.balanceCentavos));
  const [from, setFrom] = useState<number | null | undefined>(undefined);
  const centavos = parsePesoInput(amount);
  const sources = accounts.filter((a) => a.kind !== 'card');
  return (
    <SheetFrame
      title={T.plan.payCard(card.name)}
      onClose={onClose}
      canSave={!!centavos && centavos <= card.balanceCentavos && canPay(sources, from, centavos)}
      onSave={() => payCard(card.id!, from ?? null, centavos!)}
    >
      <p className="hint">{T.plan.owed(peso(card.balanceCentavos))}</p>
      <MoneyField label={T.sheet.paidAmount} value={amount} onChange={setAmount} />
      <PayFrom accounts={sources} value={from} onChange={setFrom} amount={centavos} />
      <p className="hint small">{T.plan.payCardNote}</p>
    </SheetFrame>
  );
}

function PaySheet({ accounts, due, suggest, today, onClose }: { suggest?: number; accounts: BudgetAccount[]; due: BillDue; today: string; onClose: () => void }) {
  const usual = due.bill.debtCentavos != null ? Math.min(due.bill.amountCentavos, due.bill.debtCentavos) : due.bill.amountCentavos;
  const [amount, setAmount] = useState(pesoInput(suggest ?? usual));
  const [from, setFrom] = useState<number | null | undefined>(undefined);
  const [refNo, setRefNo] = useState('');
  const photo = usePhoto(null);
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame
      title={T.sheet.payBill(due.bill.name)}
      onClose={onClose}
      canSave={!!centavos && canPay(accounts, from, centavos)}
      onSave={async () => markBillPaid(due.bill.id!, due.due.slice(0, 7), centavos!, today, from ?? null, { refNo, photoId: await photo.keep() })}
    >
      <p className="hint">{due.overdue ? T.overdue(fmtDay(due.due)) : T.due(fmtDay(due.due))}</p>
      {due.bill.accountNo && <p className="hint">{T.plan.accountNo}: {due.bill.accountNo}</p>}
      <MoneyField label={T.sheet.paidAmount} value={amount} onChange={setAmount} />
      <PayFrom accounts={accounts} value={from} onChange={setFrom} amount={centavos} />
      <TextField label={S.book.refNo} value={refNo} onChange={setRefNo} />
      <PhotoField photo={photo} />
    </SheetFrame>
  );
}

function GoalSheet({ goal, onClose }: { goal?: BudgetGoal; onClose: () => void }) {
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? pesoInput(goal.targetCentavos) : '');
  const [by, setBy] = useState(goal?.targetMonth ?? '');
  const centavos = parsePesoInput(target);
  return (
    <SheetFrame
      title={goal ? T.sheet.editGoal : T.sheet.newGoal}
      onClose={onClose}
      canSave={!!name.trim() && !!centavos}
      onSave={() => saveGoal({ name, targetCentavos: centavos!, targetMonth: /^\d{4}-\d{2}$/.test(by) ? by : null }, goal?.id)}
      onDelete={goal ? () => deleteGoal(goal.id!) : undefined}
    >
      <TextField label={T.sheet.goalName} value={name} onChange={setName} placeholder={T.sheet.goalPlaceholder} autoFocus={!goal} />
      <MoneyField label={T.sheet.target} value={target} onChange={setTarget} />
      <label className="field">
        <span className="label">{S.book.byMonth}</span>
        <input type="month" value={by} min={thisMonth()} onChange={(e) => setBy(e.target.value)} />
      </label>
    </SheetFrame>
  );
}

function AddToGoalSheet({ goal, today, onClose }: { goal: BudgetGoal; today: string; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame title={T.sheet.addToGoal(goal.name)} onClose={onClose} canSave={!!centavos} onSave={() => addToGoal(goal.id!, centavos!, today)}>
      <p className="hint">{T.goalProgress(peso(goalSaved(goal)), peso(goal.targetCentavos))}</p>
      <MoneyField label={T.sheet.amount} value={amount} onChange={setAmount} autoFocus />
    </SheetFrame>
  );
}

function MonthBudgetSheet({ month, current, income, onClose }: { month: string; current: number | null; income: number; onClose: () => void }) {
  const [amount, setAmount] = useState(current ? pesoInput(current) : '');
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame
      title={T.sheet.monthBudget(fmtMonth(month))}
      onClose={onClose}
      canSave={!!centavos}
      onSave={() => setMonthBudget(month, centavos)}
      onDelete={current != null ? () => setMonthBudget(month, null) : undefined}
      deleteLabel={T.sheet.clearBudget}
    >
      <MoneyField label={T.sheet.amount} value={amount} onChange={setAmount} autoFocus />
      {income > 0 && (
        <button className="chip" onClick={() => setAmount(pesoInput(income))}>
          {T.incomeAsBudget(peso(income))}
        </button>
      )}
      <p className="hint small">{T.sheet.monthBudgetHint}</p>
    </SheetFrame>
  );
}

function GroceryBudgetSheet({ current, onClose }: { current: number | null; onClose: () => void }) {
  const [amount, setAmount] = useState(current ? pesoInput(current) : '');
  const centavos = parsePesoInput(amount);
  return (
    <SheetFrame
      title={T.sheet.groceryBudget}
      onClose={onClose}
      canSave={!!centavos}
      onSave={() => setMonthlyBudget(centavos)}
      onDelete={current != null ? () => setMonthlyBudget(null) : undefined}
      deleteLabel={T.sheet.clearBudget}
    >
      <MoneyField label={T.sheet.amount} value={amount} onChange={setAmount} autoFocus />
      <p className="hint small">{T.sheet.groceryBudgetHint}</p>
    </SheetFrame>
  );
}
