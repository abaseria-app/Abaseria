import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db, setSetting } from '../lib/db';
import { goalSaved, type BillDue, type BudgetBill, type BudgetExpense, type BudgetGoal } from '../lib/budget';
import { deleteGoal, saveBill } from '../lib/budgetStore';
import { CHALLENGES, FUND_DEFAULTS, FUND_KEYS, loanRecord, splitTarget, type FundKey, runningChallenge, snowball, realMonthlyRate, type DebtMethod, startChallenge, sumTiles, toggleTile, type ChallengeKey } from '../lib/challenges';
import { parsePesoInput } from '../lib/money';
import { MoneyField, TextField, peso, pesoInput, RateFields } from '../components/BudgetForms';

const T = S.budget.challenges;
const KEYS = Object.keys(CHALLENGES) as ChallengeKey[];

/** Which page of Ipon is open: the squares, the snowball, "make your own", or one challenge (by key or id). */
export type IponPage = { page: 'list' } | { page: 'snowball' } | { page: 'custom' } | { page: 'newLoan' } | { page: 'loan'; id: number } | { page: 'fund'; key: FundKey } | { page: 'one'; key: ChallengeKey } | { page: 'mine'; id: number };

interface Props {
  at: IponPage;
  go: (p: IponPage) => void;
  goals: BudgetGoal[];
  bills: BudgetBill[];
  expenses: BudgetExpense[];
  due: BillDue[];
  today: string;
  onGoals: () => void;
  onEditDebt: (bill: BudgetBill) => void;
  onPay: (due: BillDue, suggest: number) => void;
}

export function Ipon(props: Props) {
  const { at, go, goals } = props;
  if (at.page === 'snowball') return <SnowballPage {...props} />;
  if (at.page === 'custom') return <Custom go={go} />;
  if (at.page === 'newLoan') return <NewLoan go={go} today={props.today} />;
  if (at.page === 'loan') return <LoanPage {...props} id={at.id} />;
  if (at.page === 'fund') return <FundPage key={at.key} fund={at.key} goal={runningChallenge(goals, `fund-${at.key}`)} {...props} />;
  if (at.page === 'one' || at.page === 'mine') {
    const goal = at.page === 'one' ? runningChallenge(goals, at.key) : goals.find((g) => g.id === at.id);
    return <ChallengePage key={at.page === 'one' ? at.key : at.id} at={at} goal={goal} go={go} today={props.today} />;
  }
  const square = (id: string, tone: number, title: string, line: string, goal: BudgetGoal | undefined, open: () => void) => (
    <button key={id} className={`challenge-square tone${tone % 6}`} onClick={open}>
      <strong>{title}</strong>
      <small>{line}</small>
      {goal?.challenge && <span>{goal.challenge.debt ? T.count(goal.challenge.done.length, goal.challenge.tiles.length) : T.saved(peso(goalSaved(goal)), peso(goal.targetCentavos))}</span>}
    </button>
  );
  const group = (debt: boolean) =>
    KEYS.filter((k) => CHALLENGES[k].debt === debt).map((k, i) =>
      square(k, debt ? i + 2 : i, T.info[k].title, T.info[k].line, runningChallenge(goals, k), () => go({ page: 'one', key: k })),
    );
  return (
    <>
      <h2 className="plan-title">{T.iponTitle}</h2>
      <div className="challenge-grid">
        {group(false)}
        {goals.filter((g) => g.challenge?.key === 'custom').map((g, i) => square(`c${g.id}`, i + 3, g.name, T.mine, g, () => go({ page: 'mine', id: g.id! })))}
        {square('custom', 5, T.custom, T.customLine, undefined, () => go({ page: 'custom' }))}
      </div>
      <h2 className="plan-title">{T.fundsTitle}</h2>
      <p className="hint small">{T.fundsOrder}</p>
      <div className="challenge-grid">
        {FUND_KEYS.map((k, i) => square(k, i, T.funds[k].title, T.funds[k].line, runningChallenge(goals, `fund-${k}`), () => go({ page: 'fund', key: k })))}
      </div>
      <button className="link" onClick={props.onGoals}>{T.goalsLink}</button>
      <h2 className="plan-title" id="debt-free">{T.debtTitle}</h2>
      <div className="challenge-grid">
        {square('snowball', 0, T.snow.title, T.snow.line, undefined, () => go({ page: 'snowball' }))}
        {group(true)}
      </div>
    </>
  );
}

function ChallengePage({ at, goal, go, today }: { at: Extract<IponPage, { page: 'one' | 'mine' }>; goal: BudgetGoal | undefined; go: Props['go']; today: string }) {
  const key = at.page === 'one' ? at.key : null;
  const c = goal?.challenge;
  const info = key ? T.info[key] : null;
  const tiles = c?.tiles ?? (key ? CHALLENGES[key].tiles : []);
  const debt = c?.debt ?? (key ? CHALLENGES[key].debt : false);
  const done = new Set(c?.done ?? []);
  const total = sumTiles(tiles);
  return (
    <div className="ipon-page">
      <button className="link plan-back" onClick={() => go({ page: 'list' })}>{T.back}</button>
      <h2 className="plan-title">{info?.title ?? goal?.name}</h2>
      {info && <p>{info.how}</p>}
      <div className="plan-free">
        <span>{debt ? T.progress : T.savedLabel}</span>
        <strong>{debt ? T.count(done.size, tiles.length) : peso(goal ? goalSaved(goal) : 0)}</strong>
        <small>{done.size === tiles.length && tiles.length > 0 ? T.finished : debt ? T.tickHabit : T.ofTotal(peso(total), tiles.length - done.size)}</small>
      </div>
      {!goal && key && (
        <button className="btn primary wide-top" onClick={() => void startChallenge(key, T.info[key].title, tiles, debt)}>{T.start}</button>
      )}
      <div className="tile-grid">
        {tiles.map((amount, i) => (
          <button key={i} disabled={!goal} aria-pressed={done.has(i)} aria-label={`${i + 1}${amount ? ` ${peso(amount)}` : ''}`} className={done.has(i) ? 'on' : ''} onClick={() => void toggleTile(goal!.id!, i, today)}>
            {done.has(i) ? '✓' : amount ? peso(amount) : i + 1}
          </button>
        ))}
      </div>
      {!debt && <p className="hint small">{T.tickNote}</p>}
      {goal && (
        <button
          className="link danger"
          onClick={() => {
            if (!window.confirm(T.quitAsk)) return;
            void deleteGoal(goal.id!);
            go({ page: 'list' });
          }}
        >
          {T.quit}
        </button>
      )}
    </div>
  );
}

function Custom({ go }: { go: Props['go'] }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [count, setCount] = useState('20');
  const centavos = parsePesoInput(amount);
  const n = Number(count);
  const ok = !!name.trim() && !!centavos && Number.isInteger(n) && n >= 1 && n <= 200;
  return (
    <>
      <button className="link plan-back" onClick={() => go({ page: 'list' })}>{T.back}</button>
      <h2 className="plan-title">{T.custom}</h2>
      <TextField label={T.customName} value={name} onChange={setName} />
      <MoneyField label={T.customAmount} value={amount} onChange={setAmount} />
      <TextField label={T.customCount} value={count} onChange={(v) => setCount(v.replace(/\D/g, ''))} />
      {ok && <p className="hint">{T.customTotal(peso(centavos * n))}</p>}
      <button className="btn primary wide-top" disabled={!ok} onClick={() => void startChallenge('custom', name, Array<number>(n).fill(centavos!)).then((id) => go({ page: 'mine', id }))}>{T.start}</button>
    </>
  );
}

function SnowballPage({ go, bills, due, onPay }: Props) {
  const stored = useLiveQuery(async () => (await db.settings.get('snowballExtra'))?.value ?? '', []);
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (stored ? pesoInput(Number(stored)) : '');
  const extra = parsePesoInput(text) ?? 0;
  const method: DebtMethod = useLiveQuery(async () => (await db.settings.get('debtMethod'))?.value, []) === 'ava' ? 'ava' : 'snow';
  const plan = snowball(bills, extra, method);
  const other = snowball(bills, extra, method === 'snow' ? 'ava' : 'snow');
  const charged = plan.debts.some((d) => d.rate > 0);
  const left = bills.filter((b) => (b.debtCentavos ?? 0) > 0 && b.repeats !== 'monthly');
  const focus = plan.debts[0];
  const focusDue = focus && due.find((d) => d.bill.id === focus.bill.id && d.paidExpenseId == null);
  const total = plan.debts.reduce((s, d) => s + d.owed, 0);
  return (
    <div className="ipon-page">
      <button className="link plan-back" onClick={() => go({ page: 'list' })}>{T.back}</button>
      <h2 className="plan-title">{T.snow.title}</h2>
      <div className="chips" role="radiogroup" aria-label={T.snow.method}>
        {(['snow', 'ava'] as const).map((m) => (
          <button key={m} role="radio" aria-checked={method === m} className={`chip ${method === m ? 'on' : ''}`} onClick={() => void setSetting('debtMethod', m)}>{T.snow.methods[m]}</button>
        ))}
      </div>
      <p>{T.snow.how[method]}</p>
      <details className="budget-tips" open={!bills.some((b) => b.debtCentavos != null)}>
        <summary>{T.loan.stepsTitle}</summary>
        <ol>{T.loan.steps.map((step) => <li key={step}>{step}</li>)}</ol>
      </details>
      {!focus ? (
        <p className="hint">{T.snow.none}</p>
      ) : (
        <>
          <div className="plan-free">
            <span>{T.snow.total}</span>
            <strong>{peso(total)}</strong>
            <small>{plan.months == null ? T.snow.never : T.snow.freeIn(plan.months)}</small>
            {charged && plan.months != null && <small>{T.snow.interest(peso(plan.interest))}</small>}
          </div>
          <MoneyField
            label={T.snow.extra}
            value={text}
            onChange={(v) => {
              setTyped(v);
              const c = parsePesoInput(v);
              if (c != null || !v.trim()) void setSetting('snowballExtra', c == null ? '' : String(c));
            }}
          />
          {charged && plan.months != null && other.months != null && plan.debts.length > 1 && (
            <p className="hint">{T.snow.compare(method === 'snow' ? T.snow.methods.ava : T.snow.methods.snow, other.months, peso(other.interest))}</p>
          )}
          <ol className="snow-list">
            {plan.debts.map((d, i) => (
              <li key={d.bill.id} className={i === 0 ? 'focus' : ''}>
                <button className="link snow-name" onClick={() => go({ page: 'loan', id: d.bill.id! })}>{d.bill.name} ›</button>
                <span>{peso(d.owed)}</span>
                <small>
                  {i === 0 ? T.snow.focus(peso(plan.focusPayment)) : T.snow.usual(peso(d.bill.amountCentavos))}
                  {d.rate > 0 && ` · ${T.snow.rate((d.rate * 100).toFixed(2))}`}
                  {d.clearedIn != null && ` · ${T.snow.cleared(d.clearedIn)}`}
                </small>
              </li>
            ))}
          </ol>
          {focusDue ? (
            <button className="btn primary wide-top" onClick={() => onPay(focusDue, plan.focusPayment)}>{T.snow.pay(focus.bill.name)}</button>
          ) : (
            <p className="hint">{T.snow.notDue(focus.bill.name)}</p>
          )}
        </>
      )}
      {left.length > 0 && <p className="hint small">{T.snow.leftOut(left.map((b) => b.name).join(', '))}</p>}
      {bills.filter((b) => b.debtCentavos === 0).map((b) => (
        <button key={b.id} className="pera-row" onClick={() => go({ page: 'loan', id: b.id! })}>
          <span>🎉 {b.name}</span>
          <strong>{T.loan.done}</strong>
        </button>
      ))}
      <button className="btn secondary wide-top" onClick={() => go({ page: 'newLoan' })}>{T.snow.add}</button>
      <p className="hint small">{T.snow.note}</p>
    </div>
  );
}

function NewLoan({ go, today }: { go: Props['go']; today: string }) {
  const [name, setName] = useState('');
  const [total, setTotal] = useState('');
  const [owed, setOwed] = useState('');
  const [plan, setPlan] = useState<boolean | null>(null);
  const [term, setTerm] = useState('');
  const [monthly, setMonthly] = useState('');
  const [due, setDue] = useState(today);
  const [rate, setRate] = useState('');
  const [per, setPer] = useState<'month' | 'year'>('month');
  const t = parsePesoInput(total);
  const o = parsePesoInput(owed);
  const m = parsePesoInput(monthly);
  const n = Number(term);
  const ok = !!name.trim() && !!t && !!o && o <= t && !!m && plan != null && (!plan || (Number.isInteger(n) && n > 0)) && /^\d{4}-\d{2}-\d{2}$/.test(due);
  async function save() {
    const id = await saveBill({ name, category: 'others', amountCentavos: m!, firstDue: due, repeats: 'monthly', debtCentavos: o!, loanTotalCentavos: t!, termMonths: plan ? n : null, interestRate: Number(rate) || null, interestPer: per });
    go({ page: 'loan', id });
  }
  return (
    <div className="ipon-page">
      <button className="link plan-back" onClick={() => go({ page: 'snowball' })}>‹ {T.snow.title}</button>
      <h2 className="plan-title">{T.snow.add.replace('+ ', '')}</h2>
      <TextField label={T.loan.name} value={name} onChange={setName} />
      <MoneyField label={T.loan.total} value={total} onChange={setTotal} />
      <MoneyField label={T.loan.owed} value={owed} onChange={setOwed} />
      <p className="label">{T.loan.plan}</p>
      <div className="chips" role="radiogroup" aria-label={T.loan.plan}>
        {[true, false].map((v) => (
          <button key={String(v)} role="radio" aria-checked={plan === v} className={`chip ${plan === v ? 'on' : ''}`} onClick={() => setPlan(v)}>{v ? T.loan.yes : T.loan.no}</button>
        ))}
      </div>
      {plan && <TextField label={T.loan.term} value={term} onChange={(v) => setTerm(v.replace(/\D/g, ''))} />}
      {plan === false && <p className="hint">{T.loan.noPlanHint}</p>}
      <MoneyField label={T.loan.monthly} value={monthly} onChange={setMonthly} />
      <RateFields rate={rate} per={per} setRate={setRate} setPer={setPer} />
      {!!t && !!m && plan && n > 0 && Number(rate) > 0 && realMonthlyRate(t, m, n) > 0 && <p className="hint">{T.loan.real((realMonthlyRate(t, m, n) * 100).toFixed(2))}</p>}
      <label className="field">
        <span className="label">{T.loan.due}</span>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </label>
      <button className="btn primary wide-top" disabled={!ok} onClick={() => void save()}>{T.loan.save}</button>
    </div>
  );
}

function LoanPage({ id, go, bills, expenses, due, onPay, onEditDebt }: Props & { id: number }) {
  const bill = bills.find((b) => b.id === id);
  const back = <button className="link plan-back" onClick={() => go({ page: 'snowball' })}>‹ {T.snow.title}</button>;
  if (!bill || bill.debtCentavos == null) return <div className="ipon-page">{back}</div>;
  const r = loanRecord(bill, expenses);
  const owed = bill.debtCentavos;
  const usual = peso(bill.amountCentavos);
  const mine = snowball(bills, 0);
  const open = due.find((d) => d.bill.id === id && d.paidExpenseId == null);
  return (
    <div className="ipon-page">
      {back}
      <h2 className="plan-title">{bill.name}</h2>
      {r.cleared && (
        <div className="loan-party" role="status">
          <strong>{T.loan.party}</strong>
          <span>{T.loan.partyLine(bill.name, usual)}</span>
        </div>
      )}
      <div className="plan-free">
        <span>{r.cleared ? T.loan.done : T.loan.left(peso(owed))}</span>
        <strong>{Math.round((r.paid / Math.max(1, r.paid + owed)) * 100)}%</strong>
        <small>{T.loan.paidOf(peso(r.paid), peso(r.paid + owed))}</small>
      </div>
      <p>{bill.termMonths ? T.loan.terms(bill.termMonths, usual) : T.loan.noPlan(usual)}</p>
      <h3>{T.loan.record}</h3>
      {r.before > 0 && <p className="hint small">{T.loan.before(peso(r.before))}</p>}
      {r.rows.length === 0 && <p className="hint">{T.loan.none}</p>}
      <ol className="snow-list">
        {r.rows.map((row) => (
          <li key={row.month}>
            <strong>✓ {row.month}</strong>
            <span>{peso(row.centavos)}</span>
            <small>{row.date}</small>
          </li>
        ))}
      </ol>
      {!r.cleared && (open ? (
        <button className="btn primary wide-top" onClick={() => onPay(open, mine.debts[0]?.bill.id === id ? mine.focusPayment : Math.min(owed, bill.amountCentavos))}>{T.loan.pay}</button>
      ) : (
        <p className="hint">{T.loan.notDue}</p>
      ))}
      <button className="link" onClick={() => onEditDebt(bill)}>{T.loan.edit}</button>
    </div>
  );
}

function FundPage({ fund, goal, go, bills, today }: Props & { fund: FundKey; goal: BudgetGoal | undefined }) {
  const info = T.funds[fund];
  const monthlyBills = bills.filter((b) => b.repeats === 'monthly' && b.debtCentavos !== 0).reduce((s, b) => s + b.amountCentavos, 0);
  const preset = fund === 'months' ? monthlyBills || null : FUND_DEFAULTS[fund];
  const [amount, setAmount] = useState(preset ? pesoInput(preset) : '');
  const [months, setMonths] = useState(6);
  const [squares, setSquares] = useState(30);
  const typed = parsePesoInput(amount);
  const target = typed ? typed * (fund === 'months' ? months : 1) : 0;
  const c = goal?.challenge;
  const done = new Set(c?.done ?? []);
  const chips = (label: string, values: number[], value: number, set: (v: number) => void, text: (v: number) => string) => (
    <>
      <p className="label">{label}</p>
      <div className="chips" role="radiogroup" aria-label={label}>
        {values.map((v) => (
          <button key={v} role="radio" aria-checked={value === v} className={`chip ${value === v ? 'on' : ''}`} onClick={() => set(v)}>{text(v)}</button>
        ))}
      </div>
    </>
  );
  return (
    <div className="ipon-page">
      <button className="link plan-back" onClick={() => go({ page: 'list' })}>{T.back}</button>
      <h2 className="plan-title">{info.title}</h2>
      <p>{info.how}</p>
      {!goal || !c ? (
        <>
          <MoneyField label={fund === 'months' ? T.fundMonthly : T.fundTarget} value={amount} onChange={setAmount} />
          {fund === 'months' ? chips(T.fundHowMany, [3, 6], months, setMonths, T.fundMonths) : <p className="hint small">{T.fundSuggest}</p>}
          {chips(T.fundSquares, [20, 30, 50], squares, setSquares, String)}
          {target >= squares && <p className="hint">{T.fundEach(peso(target), peso(Math.ceil(target / squares)))}</p>}
          <button className="btn primary wide-top" disabled={target < squares} onClick={() => void startChallenge(`fund-${fund}`, info.title, splitTarget(target, squares))}>{T.start}</button>
        </>
      ) : (
        <>
          <div className="plan-free">
            <span>{T.savedLabel}</span>
            <strong>{peso(goalSaved(goal))}</strong>
            <small>{done.size === c.tiles.length ? T.finished : T.ofTotal(peso(goal.targetCentavos), c.tiles.length - done.size)}</small>
          </div>
          <div className="tile-grid">
            {c.tiles.map((v, i) => (
              <button key={i} aria-pressed={done.has(i)} aria-label={`${i + 1} ${peso(v)}`} className={done.has(i) ? 'on' : ''} onClick={() => void toggleTile(goal.id!, i, today)}>
                {done.has(i) ? '✓' : peso(Math.round(v / 100) * 100)}
              </button>
            ))}
          </div>
          <p className="hint small">{T.fundUse} {T.tickNote}</p>
          <button
            className="link danger"
            onClick={() => {
              if (!window.confirm(T.quitAsk)) return;
              void deleteGoal(goal.id!);
              go({ page: 'list' });
            }}
          >
            {T.quit}
          </button>
        </>
      )}
    </div>
  );
}
