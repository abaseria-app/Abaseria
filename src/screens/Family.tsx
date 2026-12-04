// Family: share the grocery list and pantry. The owner invites by email and says yes or no to wishes;
// members see both lists, ask for things and report what's running low. Kids use the owner's phone.
import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { KID_NEWS, dropKidNews, type KidNews } from '../lib/cart';
import { db } from '../lib/db';
import {
  KID_KEYS, accept, acceptWish, addKid, addWish, ask, cancelAsk, cleanEmail, dropWish, endFamily, invite, joinFamily, leaveFamily,
  loadFamily, removeKid, removeMember, skip, startFamily, type Family as Fam, type FamilyView, type Wish,
} from '../lib/family';
import { parseList } from '../lib/life';
import { formatGrams } from '../lib/lists';
import { S } from '../strings';

const T = () => S.family;
type Run = (work: () => Promise<unknown>) => Promise<boolean>;

interface Props {
  onExplore: () => void;
  onCart: () => void;
  more: MoreActions;
}

export function Family({ onExplore, onCart, more }: Props) {
  const [view, setView] = useState<FamilyView | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => setView(await loadFamily()), []);
  useEffect(() => {
    let live = true;
    void loadFamily().then((v) => live && setView(v));
    return () => { live = false; };
  }, []);
  const run: Run = async (work) => {
    if (busy) return false;
    setBusy(true);
    const ok = (await work()) !== false;
    setFailed(!ok);
    await refresh();
    setBusy(false);
    return ok;
  };

  return (
    <main className="screen explore with-nav family">
      <header className="soon-header">
        <h1>{T().title}</h1>
        <button className="link" disabled={busy} onClick={() => void run(async () => true)}>{T().refresh}</button>
      </header>
      <div className="explore-body">
        {failed && <p className="hint profile-error" role="alert">{T().failed}</p>}
        {!view ? (
          <p className="hint">{T().loading}</p>
        ) : view.state !== 'ready' ? (
          <>
            <p className="card">{view.state === 'signedOut' ? T().signIn : T().off}</p>
            <Kids />
          </>
        ) : (
          <>
            {view.invites.map((i) => (
              <section className="card" key={i.family_id}>
                <h2>{T().invited(i.family_name)}</h2>
                <p className="hint">{T().joinNote}</p>
                <button className="btn primary wide" disabled={busy} onClick={() => void run(() => joinFamily(i.family_id))}>{T().join}</button>
              </section>
            ))}
            {view.joined.map((f) => <Member key={f.id} family={f} view={view} run={run} />)}
            {view.mine ? <Owner family={view.mine} view={view} run={run} /> : <Start run={run} />}
            {view.mine && <Kids />}
          </>
        )}
      </div>
      <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />
    </main>
  );
}

type Ready = Extract<FamilyView, { state: 'ready' }>;

function Start({ run }: { run: Run }) {
  const [name, setName] = useState('');
  return (
    <section className="card life-form">
      <h2>{T().start}</h2>
      <p className="hint">{T().startNote}</p>
      <label>{T().familyName}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <button className="btn primary wide" disabled={!name.trim()} onClick={() => void run(() => startFamily(name))}>{T().create}</button>
    </section>
  );
}

function Owner({ family, view, run }: { family: Fam; view: Ready; run: Run }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [ending, setEnding] = useState(false);
  const members = view.members.filter((m) => m.family_id === family.id);
  const asks = view.requests.filter((a) => a.family_id === family.id);
  const who = (id: string) => members.find((m) => m.user_id === id)?.name ?? T().someone;
  const wants = asks.filter((a) => a.status === 'waiting' && a.kind === 'want');
  const stock = asks.filter((a) => a.kind !== 'want').slice(0, 5);
  const good = cleanEmail(email);
  async function share() {
    const text = T().message(family.name, `${location.origin}${import.meta.env.BASE_URL}`);
    if (navigator.share) await navigator.share({ text }).catch(() => {});
    else await navigator.clipboard?.writeText(text);
  }
  return (
    <>
      <section className="card">
        <h2>{T().wishes}</h2>
        {!wants.length && <p className="hint">{T().noWishes}</p>}
        {wants.map((a) => (
          <div className="family-ask" key={a.id}>
            <span><strong>{a.label}{a.quantity > 1 ? ` × ${a.quantity}` : ''}</strong><small>{who(a.user_id)}</small></span>
            <button className="btn primary" onClick={() => void run(() => accept(a, who(a.user_id)))}>{T().add}</button>
            <button className="btn secondary" onClick={() => void run(() => skip(a.id))}>{T().skip}</button>
          </div>
        ))}
        {stock.map((a) => <p className="hint small" key={a.id}>{T().reported(who(a.user_id), a.label, a.kind === 'ubos')}</p>)}
      </section>
      <section className="card life-form">
        <h2>{family.name}</h2>
        {members.map((m) => (
          <div className="family-ask" key={m.id}>
            <span><strong>{m.name}</strong><small>{m.email} · {m.user_id ? T().isIn : T().waiting}</small></span>
            <button className="link" onClick={() => void run(() => removeMember(m.id))}>{T().remove}</button>
          </div>
        ))}
        <label>{T().theirName}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
        <label>{T().theirEmail}<input value={email} type="email" inputMode="email" autoCapitalize="none" maxLength={254} onChange={(e) => setEmail(e.target.value)} /></label>
        <p className="hint small">{T().adults}</p>
        <button className="btn primary wide" disabled={!good || !name.trim()} onClick={() => void run(() => invite(family.id, good!, name)).then((ok) => { if (ok) { setEmail(''); setName(''); } })}>{T().invite}</button>
        {!!members.length && <button className="btn secondary wide" onClick={() => void share()}>{T().sendLink}</button>}
      </section>
      <p className="hint small">{T().sharing}</p>
      {ending ? (
        <div className="account-actions">
          <p>{T().endAsk}</p>
          <button className="btn danger-link" onClick={() => void run(endFamily)}>{T().end}</button>
          <button className="btn secondary wide" onClick={() => setEnding(false)}>{T().cancel}</button>
        </div>
      ) : (
        <button className="btn danger-link" onClick={() => setEnding(true)}>{T().end}</button>
      )}
    </>
  );
}

function Member({ family, view, run }: { family: Fam; view: Ready; run: Run }) {
  const [label, setLabel] = useState('');
  const [quantity, setQuantity] = useState(1);
  const mine = view.requests.filter((a) => a.family_id === family.id && a.user_id === view.userId).slice(0, 15);
  const sent = () => void run(() => ask(family.id, 'want', label, quantity)).then((ok) => { if (ok) { setLabel(''); setQuantity(1); } });
  return (
    <>
      <section className="card life-form">
        <h2>{family.name}</h2>
        <label>{T().iWant}<input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /></label>
        <label>{T().howMany}<input type="number" inputMode="numeric" min={1} max={99} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></label>
        <button className="btn primary wide" disabled={!label.trim()} onClick={sent}>{T().send}</button>
        {mine.map((a) => (
          <div className="family-ask" key={a.id}>
            <span><strong>{a.label}</strong><small>{a.kind === 'want' ? T().status[a.status] : T().stockSent[a.kind]}</small></span>
            {a.status === 'waiting' && <button className="link" onClick={() => void run(() => cancelAsk(a.id))}>{T().remove}</button>}
          </div>
        ))}
      </section>
      <section className="card">
        <h2>{T().list}</h2>
        {!family.list.length && <p className="hint">{T().emptyList}</p>}
        {family.list.map((l, i) => (
          <div className={l.done ? 'family-line got' : 'family-line'} key={i}><span className="wrap">{l.label}<small>{l.done ? S.lists.inCart : S.lists.notYet}</small></span><strong>{l.grams ? formatGrams(l.grams) : `× ${l.quantity}`}</strong></div>
        ))}
      </section>
      <section className="card">
        <h2>{T().pantry}</h2>
        {!family.pantry.length && <p className="hint">{T().emptyPantry}</p>}
        {family.pantry.map((p) => {
          const told = mine.find((a) => a.pantry_key === p.key && a.status === 'waiting');
          return (
            <div className="family-ask" key={p.key}>
              <span><strong>{p.name}</strong><small>{told ? T().stockSent[told.kind as 'konti' | 'ubos'] : T().levels[p.level]}</small></span>
              {!told && p.level !== 'ubos' && (
                <>
                  <button className="btn secondary" onClick={() => void run(() => ask(family.id, 'konti', p.name, 1, p.key))}>{T().levels.konti}</button>
                  <button className="btn secondary" onClick={() => void run(() => ask(family.id, 'ubos', p.name, 1, p.key))}>{T().levels.ubos}</button>
                </>
              )}
            </div>
          );
        })}
      </section>
      {family.shared_at && <p className="hint small">{T().updated(new Date(family.shared_at).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</p>}
      <button className="btn danger-link" onClick={() => void run(() => leaveFamily(family.id))}>{T().leave}</button>
    </>
  );
}

function Kids() {
  const data = useLiveQuery(async () => {
    const [k, w, n] = await db.settings.bulkGet([KID_KEYS.kids, KID_KEYS.wishes, KID_NEWS]);
    return { kids: parseList<string>(k?.value), wishes: parseList<Wish>(w?.value), news: parseList<KidNews>(n?.value) };
  }, []);
  const [name, setName] = useState('');
  const [kid, setKid] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  if (!data) return null;
  const picked = kid && data.kids.includes(kid) ? kid : null;
  async function wish() {
    if (!picked || !label.trim()) return;
    await addWish(picked, label);
    setLabel('');
  }
  return (
    <section className="card life-form">
      <h2>{T().kids}</h2>
      <p className="hint small">{T().kidsNote}</p>
      {data.news.map((n) => (
        <div className="family-ask family-got" key={n.id}>
          <span><strong>{T().tellKid(n.kid, n.label)}</strong></span>
          <button className="btn secondary" onClick={() => void dropKidNews(n.id)}>{T().told}</button>
        </div>
      ))}
      <div className="life-chips">
        {data.kids.map((k) => <button key={k} className={k === picked ? 'chip on' : 'chip'} aria-pressed={k === picked} onClick={() => setKid(k)}>{k}</button>)}
      </div>
      {picked && (
        <>
          <label>{T().kidWants(picked)}<input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void wish()} /></label>
          <button className="btn primary wide" disabled={!label.trim()} onClick={() => void wish()}>{T().send}</button>
          <button className="link" onClick={() => void removeKid(picked)}>{T().removeKid(picked)}</button>
        </>
      )}
      {data.wishes.map((w) => (
        <div className="family-ask" key={w.id}>
          <span><strong>{w.label}</strong><small>{w.kid}</small></span>
          <button className="btn primary" onClick={() => void acceptWish(w)}>{T().add}</button>
          <button className="btn secondary" onClick={() => void dropWish(w.id)}>{T().skip}</button>
        </div>
      ))}
      <label>{T().kidName}<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
      <button className="btn secondary wide" disabled={!name.trim()} onClick={() => void addKid(name).then(() => { setKid(name.trim()); setName(''); })}>{T().addKid}</button>
    </section>
  );
}
