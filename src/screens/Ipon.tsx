import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db, setSetting } from '../lib/db';
import { goalSaved, type BillDue, type BudgetBill, type BudgetGoal } from '../lib/budget';
import { deleteGoal } from '../lib/budgetStore';
import { CHALLENGES, runningChallenge, snowball, startChallenge, sumTiles, toggleTile, type ChallengeKey } from '../lib/challenges';
import { parsePesoInput } from '../lib/money';
import { MoneyField, TextField, peso, pesoInput } from '../components/BudgetForms';

const T = S.budget.challenges;
const KEYS = Object.keys(CHALLENGES) as ChallengeKey[];

/** Which page of Ipon is open: the squares, the snowball, "make your own", or one challenge (by key or id). */
export type IponPage = { page: 'list' } | { page: 'snowball' } | { page: 'custom' } | { page: 'one'; key: ChallengeKey } | { page: 'mine'; id: number };

interface Props {
  at: IponPage;
  go: (p: IponPage) => void;
  goals: BudgetGoal[];
  bills: BudgetBill[];
  due: BillDue[];
  today: string;
  onGoals: () => void;
  onAddDebt: () => void;
  onPay: (due: BillDue, suggest: number) => void;
}

export function Ipon(props: Props) {
  const { at, go, goals } = props;
  if (at.page === 'snowball') return <SnowballPage {...props} />;
  if (at.page === 'custom') return <Custom go={go} />;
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

function SnowballPage({ go, bills, due, onAddDebt, onPay }: Props) {
  const stored = useLiveQuery(async () => (await db.settings.get('snowballExtra'))?.value ?? '', []);
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (stored ? pesoInput(Number(stored)) : '');
  const extra = parsePesoInput(text) ?? 0;
  const plan = snowball(bills, extra);
  const left = bills.filter((b) => (b.debtCentavos ?? 0) > 0 && b.repeats !== 'monthly');
  const focus = plan.debts[0];
  const focusDue = focus && due.find((d) => d.bill.id === focus.bill.id && d.paidExpenseId == null);
  const total = plan.debts.reduce((s, d) => s + d.owed, 0);
  return (
    <div className="ipon-page">
      <button className="link plan-back" onClick={() => go({ page: 'list' })}>{T.back}</button>
      <h2 className="plan-title">{T.snow.title}</h2>
      <p>{T.snow.how}</p>
      {!focus ? (
        <p className="hint">{T.snow.none}</p>
      ) : (
        <>
          <div className="plan-free">
            <span>{T.snow.total}</span>
            <strong>{peso(total)}</strong>
            <small>{plan.months == null ? T.snow.never : T.snow.freeIn(plan.months)}</small>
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
          <ol className="snow-list">
            {plan.debts.map((d, i) => (
              <li key={d.bill.id} className={i === 0 ? 'focus' : ''}>
                <strong>{d.bill.name}</strong>
                <span>{peso(d.owed)}</span>
                <small>
                  {i === 0 ? T.snow.focus(peso(plan.focusPayment)) : T.snow.usual(peso(d.bill.amountCentavos))}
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
      <button className="btn secondary wide-top" onClick={onAddDebt}>{T.snow.add}</button>
      <p className="hint small">{T.snow.note}</p>
    </div>
  );
}
