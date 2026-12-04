// One page for each Life Audit square. Faith has a verse and a story each day; Family, Work and Friends have
// ideas to tick; Health has 7-day challenges; Money and Fun read from Budget and the bucket list; Growth sums up.
import { useState } from 'react';
import { S } from '../strings';
import { goalSaved, monthView, thisMonth, tripSpends } from '../lib/budget';
import { db } from '../lib/db';
import {
  AREAS, HEALTH_DAYS, HEALTH_KEYS, LIFE_KEYS, addThanks, ofTheDay, parseList, restartHealth, streak, tickHealth, toggleActivity, toggleFaithDay,
  type Activity, type Area, type Audit, type Dream, type Habit, type HealthRun, type Thanks,
} from '../lib/life';
import { formatPeso } from '../lib/money';
import { STORIES } from '../lib/stories';
import { VERSES } from '../lib/verses';
import { manilaDay } from '../lib/visits';

const T = () => S.life;
const nice = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const AREA_ICONS: Record<Area, string> = { faith: '🙏', family: '👨‍👩‍👧‍👦', health: '💪', money: '💰', work: '💼', friends: '🤝', fun: '🎉', growth: '🌱' };

export async function loadLife() {
  const [rows, goals, expenses, income, bills, months, trips, items] = await Promise.all([
    db.settings.bulkGet(Object.values(LIFE_KEYS)), db.budgetGoals.toArray(), db.budgetExpenses.toArray(), db.budgetIncome.toArray(),
    db.budgetBills.toArray(), db.budgetMonths.toArray(), db.trips.toArray(), db.items.toArray(),
  ]);
  const by = new Map(Object.keys(LIFE_KEYS).map((k, i) => [k, rows[i]?.value]));
  return {
    dreams: parseList<Dream>(by.get('dreams')),
    audits: parseList<Audit>(by.get('audits')),
    habits: parseList<Habit>(by.get('habits')),
    faith: parseList<string>(by.get('faith')),
    thanks: parseList<Thanks>(by.get('thanks')),
    activities: parseList<Activity>(by.get('activities')),
    health: parseList<HealthRun>(by.get('health')),
    goals,
    month: { expenses, income, bills, months, trips: tripSpends(trips, items) },
  };
}
export type LifeData = Awaited<ReturnType<typeof loadLife>>;

interface Props {
  area: Area;
  data: LifeData;
  onBudget: () => void;
  onBucket: () => void;
}

export function AreaPage({ area, data, onBudget, onBucket }: Props) {
  const last = data.audits[data.audits.length - 1];
  const today = manilaDay();
  return (
    <>
      <p className="hint area-score">{last ? T().myScore(last.scores[area]) : T().scoreLater}</p>
      {last?.focus === area && <div className="life-step"><strong>{T().oneStep}</strong><span>{last.step}</span></div>}
      {area === 'faith' ? (
        <Faith data={data} today={today} />
      ) : area === 'health' ? (
        <Health runs={data.health} today={today} />
      ) : area === 'money' ? (
        <Money data={data} today={today} onBudget={onBudget} />
      ) : area === 'fun' ? (
        <Fun dreams={data.dreams} onBucket={onBucket} />
      ) : area === 'growth' ? (
        <Growth data={data} today={today} />
      ) : (
        <Ideas area={area} done={data.activities} today={today} />
      )}
    </>
  );
}

function Faith({ data, today }: { data: LifeData; today: string }) {
  const [text, setText] = useState('');
  const verse = ofTheDay(VERSES, today);
  const story = ofTheDay(STORIES, today);
  const read = data.faith.includes(today);
  async function save() {
    if (!text.trim()) return;
    await addThanks(text);
    setText('');
  }
  return (
    <>
      <section className="verse-card">
        <small>{T().verse}</small>
        <blockquote>{verse.text}</blockquote>
        <strong>{verse.ref}</strong>
        <small>{T().version}</small>
      </section>
      <section className="card">
        <small className="hint">{T().story}</small>
        <h2>{story.title}</h2>
        <p>{story.text}</p>
        <p className="hint small">{story.ref}</p>
      </section>
      <button className={`btn wide ${read ? 'secondary' : 'primary'}`} aria-pressed={read} onClick={() => void toggleFaithDay(today)}>{read ? T().readDone : T().readIt}</button>
      <p className="life-lead">{T().faithStreak(streak(data.faith, today))}</p>
      <section className="card life-form">
        <label>{T().thanks}<input value={text} maxLength={140} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} /></label>
        <button className="btn secondary wide" disabled={!text.trim()} onClick={() => void save()}>{T().saveThanks}</button>
        {data.thanks.slice(0, 5).map((t, i) => (
          <div className="me-stat" key={`${t.date}-${i}`}><span className="wrap">{t.text}</span><small>{nice(t.date)}</small></div>
        ))}
      </section>
    </>
  );
}

function Ideas({ area, done, today }: { area: Area; done: Activity[]; today: string }) {
  return (
    <>
      <p className="life-lead">{T().ideaLead[area]}</p>
      <div className="idea-grid">
        {T().activities[area].map((idea) => {
          const mine = done.filter((a) => a.area === area && a.idea === idea);
          const now = mine.some((a) => a.date === today);
          return (
            <button key={idea} className={now ? 'idea on' : 'idea'} aria-pressed={now} onClick={() => void toggleActivity(area, idea, today)}>
              <strong>{idea}</strong>
              <small>{now ? T().doneToday : mine.length ? T().doneTimes(mine.length) : ''}</small>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Health({ runs, today }: { runs: HealthRun[]; today: string }) {
  return (
    <>
      <p className="life-lead">{T().healthLead}</p>
      {HEALTH_KEYS.map((key) => {
        const run = runs.find((r) => r.key === key) ?? { key, days: [], wins: 0 };
        const full = run.days.length >= HEALTH_DAYS;
        const ticked = run.days.includes(today);
        return (
          <section className="card" key={key}>
            <div className="life-habit-top"><h2>{T().health[key]}</h2><span>{T().dayOf(run.days.length)}</span></div>
            <div className="health-days" aria-hidden="true">
              {Array.from({ length: HEALTH_DAYS }, (_, i) => <i key={i} className={i < run.days.length ? 'on' : ''}>{i < run.days.length ? '✓' : i + 1}</i>)}
            </div>
            {full && <p className="life-lead">{T().won}</p>}
            {(!full || ticked) && (
              <button className={`btn wide ${ticked ? 'secondary' : 'primary'}`} onClick={() => void tickHealth(key, today)}>{ticked ? T().untickToday : T().tickToday}</button>
            )}
            {full && <button className="btn secondary wide" onClick={() => void restartHealth(key)}>{T().startAgain}</button>}
            {run.wins > 0 && <p className="hint small">{T().wins(run.wins)}</p>}
          </section>
        );
      })}
      <p className="hint small">{T().healthCare}</p>
    </>
  );
}

const stat = (label: string, value: string) => <div className="me-stat" key={label}><span>{label}</span><strong>{value}</strong></div>;

function Money({ data, today, onBudget }: { data: LifeData; today: string; onBudget: () => void }) {
  const v = monthView(data.month, thisMonth(), today);
  const challenges = data.goals.filter((g) => g.challenge);
  return (
    <>
      <section className="card">
        <h2>{T().moneyMonth}</h2>
        {stat(T().spent, formatPeso(v.spent))}
        {stat(T().budget, v.budget ? formatPeso(v.budget) : T().noBudget)}
        {v.left != null && stat(v.left < 0 ? T().over : T().left, formatPeso(Math.abs(v.left)))}
        {stat(T().income, formatPeso(v.income))}
      </section>
      <section className="card">
        <h2>{T().ipon}</h2>
        {!challenges.length && <p className="hint">{T().noIpon}</p>}
        {challenges.map((g) => (
          <div className="ipon-row" key={g.id}>
            <div className="me-stat"><span className="wrap">{g.name}</span><strong>{formatPeso(goalSaved(g))}</strong></div>
            <progress max={g.challenge!.tiles.length} value={g.challenge!.done.length} />
            <small>{T().squares(g.challenge!.done.length, g.challenge!.tiles.length)}</small>
          </div>
        ))}
      </section>
      <button className="btn primary wide" onClick={onBudget}>{T().openBudget}</button>
    </>
  );
}

function Fun({ dreams, onBucket }: { dreams: Dream[]; onBucket: () => void }) {
  const done = dreams.filter((d) => d.doneOn).length;
  return (
    <>
      <p className="life-lead">{T().funLead(done, dreams.length)}</p>
      {!!dreams.length && (
        <section className="card">
          <progress max={dreams.length} value={done} />
          {dreams.map((d) => stat(d.title, d.doneOn ? `🎉 ${T().done}` : T().open))}
        </section>
      )}
      <button className="btn primary wide" onClick={onBucket}>{T().openBucket}</button>
    </>
  );
}

export function LifeWheel({ now, before }: { now: Record<Area, number>; before?: Record<Area, number> }) {
  const point = (i: number, r: number) => {
    const a = (Math.PI * 2 * i) / AREAS.length - Math.PI / 2;
    return [160 + Math.cos(a) * r, 140 + Math.sin(a) * r];
  };
  const shape = (s: Record<Area, number>) => AREAS.map((k, i) => point(i, s[k] * 9).join(',')).join(' ');
  return (
    <svg className="life-wheel" viewBox="0 0 320 280" role="img" aria-label={AREAS.map((a) => `${T().areas[a]} ${now[a]}`).join(', ')}>
      {[30, 60, 90].map((r) => <polygon key={r} className="ring" points={AREAS.map((_, i) => point(i, r).join(',')).join(' ')} />)}
      {before && <polygon className="before" points={shape(before)} />}
      <polygon className="now" points={shape(now)} />
      {AREAS.map((a, i) => {
        const [x, y] = point(i, 108);
        return <text key={a} x={x} y={y} textAnchor={x > 180 ? 'start' : x < 140 ? 'end' : 'middle'} dominantBaseline="middle">{T().areas[a]}</text>;
      })}
    </svg>
  );
}

function Growth({ data, today }: { data: LifeData; today: string }) {
  const last = data.audits[data.audits.length - 1];
  const before = data.audits[data.audits.length - 2];
  const acts = (a: Area) => String(data.activities.filter((x) => x.area === a).length);
  const healthDays = data.health.reduce((s, r) => s + r.days.length, 0);
  const saved = data.goals.filter((g) => !g.challenge?.debt).reduce((s, g) => s + goalSaved(g), 0);
  const longest = Math.max(0, ...data.habits.map((h) => streak(h.days, today)));
  return (
    <>
      <p className="life-lead">{T().growthLead}</p>
      {last && (
        <section className="card">
          <h2>{T().myWheel(nice(last.date))}</h2>
          <LifeWheel now={last.scores} before={before?.scores} />
          {before && <p className="hint small">{T().dashed(nice(before.date))}</p>}
        </section>
      )}
      <section className="card">
        {stat(T().sum.faith, T().days(data.faith.length))}
        {stat(T().sum.family, acts('family'))}
        {stat(T().sum.health, T().days(healthDays))}
        {stat(T().sum.money, formatPeso(saved))}
        {stat(T().sum.work, acts('work'))}
        {stat(T().sum.friends, acts('friends'))}
        {stat(T().sum.fun, `${data.dreams.filter((d) => d.doneOn).length} / ${data.dreams.length}`)}
        {stat(T().sum.habits, T().days(longest))}
      </section>
    </>
  );
}
