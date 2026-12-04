// My Life: Bucket list, Life Audit and Habit tracker. Everything here is read from and saved to this phone only.
import { useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import {
  AREAS, addDream, addHabit, dreamToGoal, nextAudit, removeDream, removeHabit, saveAudit, shiftDay, streak, toggleDay, updateDream,
  type Area, type Dream, type Habit,
} from '../lib/life';
import { formatPeso, parsePesoInput } from '../lib/money';
import { manilaDay } from '../lib/visits';
import { AREA_ICONS, AreaPage, loadLife, type LifeData } from './LifeAreas';

type Tab = 'bucket' | 'audit' | 'habits';
const T = () => S.life;
const nice = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

interface Props {
  onExplore: () => void;
  onCart: () => void;
  more: MoreActions;
}

export function MyLife({ onExplore, onCart, more }: Props) {
  const [tab, setTab] = useState<Tab>('bucket');
  const [dreamId, setDreamId] = useState<string | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const data = useLiveQuery(loadLife, []);
  const dream = data?.dreams.find((d) => d.id === dreamId) ?? null;

  return (
    <main className="screen explore with-nav life">
      <header className="soon-header">
        <h1>{dream ? T().tabs.bucket : area ? T().areas[area] : T().title}</h1>
        {(dream || area) && <button className="link" onClick={() => { setDreamId(null); setArea(null); }}>{T().back}</button>}
      </header>
      <div className="explore-body">
        {!dream && !area && (
          <div className="life-tabs" role="tablist">
            {(['bucket', 'audit', 'habits'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{T().tabs[t]}</button>
            ))}
          </div>
        )}
        {!data ? null : dream ? (
          <DreamPage
            key={dream.id}
            dream={dream}
            hasGoal={data.goals.some((g) => g.id === dream.goalId)}
            onGone={() => setDreamId(null)}
            onBudget={more.onBudget}
          />
        ) : area ? (
          <AreaPage
            area={area}
            data={data}
            onBudget={more.onBudget}
            onBucket={() => { setArea(null); setTab('bucket'); window.scrollTo(0, 0); }}
          />
        ) : tab === 'bucket' ? (
          <Bucket dreams={data.dreams} open={(id) => { setDreamId(id); window.scrollTo(0, 0); }} />
        ) : tab === 'audit' ? (
          <AuditTab data={data} open={(a) => { setArea(a); window.scrollTo(0, 0); }} />
        ) : (
          <Habits habits={data.habits} />
        )}
        <p className="hint small life-private">{T().private}</p>
      </div>
      <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />
    </main>
  );
}

function Bucket({ dreams, open }: { dreams: Dream[]; open: (id: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [cost, setCost] = useState('');
  const [date, setDate] = useState('');
  const [inspo, setInspo] = useState<string | null>(null);
  const centavos = cost.trim() ? parsePesoInput(cost) : null;
  const bad = !!cost.trim() && !centavos;
  async function save() {
    if (!title.trim() || bad) return;
    await addDream(title, centavos, date || null, inspo);
    setTitle(''); setCost(''); setDate(''); setInspo(null); setAdding(false);
  }
  return (
    <>
      <p className="life-lead">{T().bucketLead(dreams.filter((d) => d.doneOn).length, dreams.length)}</p>
      {adding ? (
        <section className="card life-form">
          <h2>{T().newDream}</h2>
          <label>{T().dreamTitle}<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
          <div className="life-chips">
            {T().ideas.map((i) => <button key={i} className="chip" onClick={() => setTitle(i)}>{i}</button>)}
          </div>
          <PhotoSlot label={T().dreamPhoto} src={inspo} onPick={setInspo} />
          <label>{T().dreamCost}<input value={cost} inputMode="decimal" placeholder="₱" onChange={(e) => setCost(e.target.value)} /></label>
          {bad && <p className="hint profile-error">{T().badAmount}</p>}
          <label>{T().dreamDate}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <button className="btn primary wide" disabled={!title.trim() || bad} onClick={() => void save()}>{T().saveDream}</button>
          <button className="btn secondary wide" onClick={() => setAdding(false)}>{T().cancel}</button>
        </section>
      ) : (
        <div className="dream-grid">
          {dreams.map((d, n) => (
            <button key={d.id} className={`dream-square tone${n % 6}`} onClick={() => open(d.id)}>
              <span className="dream-photos">
                {d.inspo ? <img src={d.inspo} alt="" /> : <i aria-hidden="true">🌟</i>}
                {d.photo ? <img src={d.photo} alt="" /> : <i aria-hidden="true">🙋</i>}
              </span>
              <strong>{d.doneOn ? '🎉 ' : ''}{d.title}</strong>
              <small>{d.doneOn ? T().done : d.costCentavos ? formatPeso(d.costCentavos) : T().open}</small>
            </button>
          ))}
          <button className="dream-square life-add" onClick={() => setAdding(true)}><strong>＋ {T().newDream}</strong></button>
        </div>
      )}
    </>
  );
}

/** A photo for a dream, shrunk on the phone (which also drops its location data). */
async function shrinkPhoto(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL('image/jpeg', 0.8);
}

function PhotoSlot({ label, src, onPick }: { label: string; src: string | null | undefined; onPick: (url: string) => void | Promise<void> }) {
  const [error, setError] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  async function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await onPick(await shrinkPhoto(file));
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <div className="photo-slot">
      <button type="button" onClick={() => picker.current?.click()}>
        {src ? <img src={src} alt={label} /> : <span aria-hidden="true">📷</span>}
        <small>{src ? `${label} · ${T().changePhoto}` : `${T().addPhoto}: ${label}`}</small>
      </button>
      {error && <p className="hint profile-error">{T().photoFailed}</p>}
      <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => void picked(e)} />
    </div>
  );
}

function DreamPage({ dream, hasGoal, onGone, onBudget }: { dream: Dream; hasGoal: boolean; onGone: () => void; onBudget: () => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <>
      {dream.doneOn && <div className="loan-party"><strong>{T().party}</strong><span>{T().doneOn(nice(dream.doneOn))}</span></div>}
      <section className="card">
        <h2>{dream.title}</h2>
        <div className="photo-pair">
          <PhotoSlot label={T().dreamPhoto} src={dream.inspo} onPick={(inspo) => updateDream(dream.id, { inspo })} />
          <PhotoSlot label={T().mePhoto} src={dream.photo} onPick={(photo) => updateDream(dream.id, { photo })} />
        </div>
        <div className="me-stat"><span>{T().cost}</span><strong>{dream.costCentavos ? formatPeso(dream.costCentavos) : '—'}</strong></div>
        <div className="me-stat"><span>{T().date}</span><strong>{dream.targetDate ? nice(dream.targetDate) : '—'}</strong></div>
        {!dream.doneOn && dream.costCentavos != null &&
          (hasGoal ? (
            <button className="btn secondary wide" onClick={onBudget}>{T().seeGoal}</button>
          ) : (
            <button className="btn secondary wide" onClick={() => void dreamToGoal(dream)}>{T().makeGoal}</button>
          ))}
        {dream.doneOn ? (
          <button className="link" onClick={() => void updateDream(dream.id, { doneOn: null })}>{T().notYet}</button>
        ) : (
          <button className="btn primary wide" onClick={() => void updateDream(dream.id, { doneOn: manilaDay() })}>{T().markDone}</button>
        )}
      </section>
      {ask ? (
        <div className="account-actions">
          <p>{T().removeDreamAsk}</p>
          <button className="btn danger-link" onClick={() => { onGone(); void removeDream(dream.id); }}>{T().remove}</button>
          <button className="btn secondary wide" onClick={() => setAsk(false)}>{T().cancel}</button>
        </div>
      ) : (
        <button className="btn danger-link" onClick={() => setAsk(true)}>{T().remove}</button>
      )}
    </>
  );
}

function AuditTab({ data, open }: { data: LifeData; open: (a: Area) => void }) {
  const [taking, setTaking] = useState(false);
  const [scores, setScores] = useState<Partial<Record<Area, number>>>({});
  const [focus, setFocus] = useState<Area | null>(null);
  const [step, setStep] = useState('');
  const last = data.audits[data.audits.length - 1];
  const all = AREAS.every((a) => scores[a]);
  const lowest = all ? [...AREAS].sort((a, b) => scores[a]! - scores[b]!).slice(0, 3) : [];

  async function save() {
    if (!all || !focus || !step.trim()) return;
    await saveAudit({ date: manilaDay(), scores: scores as Record<Area, number>, focus, step: step.trim() });
    setTaking(false); setScores({}); setFocus(null); setStep('');
    window.scrollTo(0, 0);
  }

  if (taking) {
    return (
      <>
        <p className="life-lead">{T().auditAsk}</p>
        {AREAS.map((a) => (
          <section className="card life-area" key={a}>
            <h2>{T().areas[a]}</h2>
            <p className="hint small">{T().areaAsk[a]}</p>
            <div className="life-scale" role="radiogroup" aria-label={T().areas[a]}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button key={n} role="radio" aria-checked={scores[a] === n} className={scores[a] === n ? 'on' : ''} onClick={() => { setScores((s) => ({ ...s, [a]: n })); setFocus(null); }}>{n}</button>
              ))}
            </div>
          </section>
        ))}
        {all && (
          <section className="card life-form">
            <h2>{T().pickOne}</h2>
            <div className="life-chips">
              {lowest.map((a) => <button key={a} className={`chip ${focus === a ? 'on' : ''}`} aria-pressed={focus === a} onClick={() => setFocus(a)}>{T().areas[a]} ({scores[a]})</button>)}
            </div>
            <label>{T().oneStep}<input value={step} maxLength={120} onChange={(e) => setStep(e.target.value)} /></label>
          </section>
        )}
        <button className="btn primary wide" disabled={!all || !focus || !step.trim()} onClick={() => void save()}>{T().saveAudit}</button>
        <button className="btn secondary wide" onClick={() => setTaking(false)}>{T().cancel}</button>
      </>
    );
  }

  return (
    <>
      <p className="life-lead">{T().squaresLead}</p>
      <div className="area-grid">
        {AREAS.map((a, n) => (
          <button key={a} className={`area-square tone${n % 6}`} onClick={() => open(a)}>
            <span aria-hidden="true">{AREA_ICONS[a]}</span>
            <strong>{T().areas[a]}</strong>
            <small>{last ? T().outOf(last.scores[a]) : T().notScored}</small>
          </button>
        ))}
      </div>
      {last ? (
        <div className="life-step">
          <strong>{T().focusOn(T().areas[last.focus])}</strong>
          <span>{last.step}</span>
          <small>{T().next(nice(nextAudit(last.date)))}</small>
        </div>
      ) : (
        <p className="hint">{T().auditLead}</p>
      )}
      <button className="btn primary wide" onClick={() => { setTaking(true); window.scrollTo(0, 0); }}>{last ? T().again : T().start}</button>
    </>
  );
}

function Habits({ habits }: { habits: Habit[] }) {
  const [name, setName] = useState('');
  const [ask, setAsk] = useState<string | null>(null);
  const today = manilaDay();
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6));
  async function add(n: string) {
    if (!n.trim()) return;
    await addHabit(n);
    setName('');
  }
  const row = (h: Habit): ReactNode => (
    <section className="card life-habit" key={h.id}>
      <div className="life-habit-top">
        <h2>{h.name}</h2>
        <span>{T().streak(streak(h.days, today))}</span>
      </div>
      <div className="life-week">
        {week.map((d) => (
          <button key={d} aria-pressed={h.days.includes(d)} aria-label={`${h.name} ${nice(d)}`} className={`${h.days.includes(d) ? 'on' : ''} ${d === today ? 'today' : ''}`} onClick={() => void toggleDay(h.id, d)}>
            <small>{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'narrow', timeZone: 'UTC' })}</small>
            <b>{h.days.includes(d) ? '✓' : Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      {ask === h.id ? (
        <div className="account-actions">
          <p>{T().removeHabitAsk}</p>
          <button className="btn danger-link" onClick={() => void removeHabit(h.id)}>{T().remove}</button>
          <button className="btn secondary wide" onClick={() => setAsk(null)}>{T().cancel}</button>
        </div>
      ) : (
        <button className="link danger life-remove" onClick={() => setAsk(h.id)}>{T().remove}</button>
      )}
    </section>
  );
  return (
    <>
      <p className="life-lead">{T().habitLead}</p>
      {habits.map(row)}
      <section className="card life-form">
        <label>{T().newHabit}<input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add(name)} /></label>
        <div className="life-chips">
          {T().habitIdeas.filter((i) => !habits.some((h) => h.name === i)).map((i) => <button key={i} className="chip" onClick={() => void add(i)}>＋ {i}</button>)}
        </div>
        <button className="btn primary wide" disabled={!name.trim()} onClick={() => void add(name)}>{T().addHabit}</button>
      </section>
    </>
  );
}
