// The front of the Profile tab (a short list of rows) and the pages that only read what's on this phone:
// My Shopping, My Ipon & Utang, My Badges and Back Up My Data.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { CatCard, CatPanel } from '../components/CatCompanion';
import type { MoreActions } from '../components/BottomNav';
import type { Account } from '../lib/auth';
import { LAST_BACKUP, backupFile, makeBackup, markBackedUp, parseBackup, restoreBackup, type Backup } from '../lib/backup';
import { db } from '../lib/db';
import { shareOrDownload } from '../lib/export';
import { addToCurrent } from '../lib/lists';
import { BADGES, badges, daysToSweldo, favorites, shopping, snapshot, type Favorite } from '../lib/me';
import { formatPeso } from '../lib/money';
import { initial, loadPhoto } from '../lib/photo';
import type { Loaded } from '../lib/profile';
import { manilaDay } from '../lib/visits';

export type ProfilePage = 'hub' | 'about' | 'shopping' | 'money' | 'badges' | 'backup' | 'privacy' | 'cat';

const T = () => S.profile.hub;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
const ICONS: Record<string, string> = {
  firstTrip: '🛒', fiveTrips: '🧺', firstSquare: '🟪', challengeDone: '🏆', utangListed: '📝', utangCleared: '🎉', backedUp: '💾',
};

export function SubPage({ title, onBack, nav, children }: { title: string; onBack: () => void; nav: ReactNode; children: ReactNode }) {
  return (
    <main className="screen explore with-nav profile">
      <header className="soon-header">
        <h1>{title}</h1>
        <button className="link" onClick={onBack}>{T().back}</button>
      </header>
      <div className="explore-body">{children}</div>
      {nav}
    </main>
  );
}

function usePhone() {
  return useLiveQuery(async () => {
    const [trips, items, goals, bills, last] = await Promise.all([
      db.trips.toArray(), db.items.toArray(), db.budgetGoals.toArray(), db.budgetBills.toArray(), db.settings.get(LAST_BACKUP),
    ]);
    return { trips, items, goals, bills, last: last?.value || null };
  }, []);
}

interface Props {
  page: Exclude<ProfilePage, 'about' | 'privacy'>;
  go: (p: ProfilePage) => void;
  account: Account | null;
  /** Null while loading or offline: the rest of the tab still works. */
  data: Loaded | null;
  nav: ReactNode;
  more: MoreActions;
  onSettings: () => void;
  onFeedback: () => void;
}

export function ProfileHub({ page, go, account, data, nav, more, onSettings, onFeedback }: Props) {
  const phone = usePhone();
  const back = () => go('hub');
  const today = manilaDay();
  if (page === 'hub') return <Hub go={go} account={account} data={data} phone={phone} nav={nav} today={today} onSettings={onSettings} onFeedback={onFeedback} />;
  if (page === 'cat') return <SubPage title={S.cat.title} onBack={back} nav={nav}><CatPanel /></SubPage>;
  if (page === 'backup') return <SubPage title={T().backup} onBack={back} nav={nav}><BackupPage last={phone?.last ?? null} /></SubPage>;
  if (!phone) return <SubPage title={T()[page]} onBack={back} nav={nav}><p className="hint">{S.profile.loading}</p></SubPage>;
  if (page === 'shopping') {
    const s = shopping(phone.trips, phone.items, today);
    return (
      <SubPage title={T().shopping} onBack={back} nav={nav}>
        <section className="card">
          <div className="me-stat"><span>{T().tripsMonth}</span><strong>{s.tripsThisMonth}</strong></div>
          <div className="me-stat"><span>{T().spentMonth}</span><strong>{formatPeso(s.spentThisMonth)}</strong></div>
          <div className="me-stat">
            <span>{T().usualStore}</span>
            <strong>{s.usualStore ? `${s.usualStore.name} (${T().usualTrips(s.usualStore.trips)})` : '—'}</strong>
          </div>
          {!s.usualStore && <p className="hint">{T().noTrips}</p>}
        </section>
        <Favorites list={favorites(phone.trips, phone.items)} />
      </SubPage>
    );
  }
  if (page === 'money') {
    return (
      <SubPage title={T().money} onBack={back} nav={nav}>
        <Money {...snapshot(phone.goals, phone.bills)} onBudget={more.onBudget} />
      </SubPage>
    );
  }
  const earned = badges(phone.trips, phone.items, phone.goals, phone.bills, !!phone.last);
  return (
    <SubPage title={T().badges} onBack={back} nav={nav}>
      <div className="me-badges">
        {BADGES.map((b) => (
          <div key={b} className={earned[b] ? 'me-badge' : 'me-badge locked'}>
            <span aria-hidden="true">{ICONS[b]}</span>
            <strong>{T().badgeNames[b]}</strong>
            <small>{earned[b] ? '✓' : T().badgeHow[b]}</small>
          </div>
        ))}
      </div>
    </SubPage>
  );
}

function Hub({ go, account, data, phone, nav, today, onSettings, onFeedback }: {
  go: (p: ProfilePage) => void;
  account: Account | null;
  data: Loaded | null;
  phone: ReturnType<typeof usePhone>;
  nav: ReactNode;
  today: string;
  onSettings: () => void;
  onFeedback: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!account) return;
    let url: string | null = null;
    let live = true;
    loadPhoto()
      .then((s) => {
        url = s.uploaded;
        if (live) setPhoto(s.uploaded ?? (s.googleHidden ? null : s.google));
        else if (url) URL.revokeObjectURL(url);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [account]);

  const p = data?.profile;
  // City isn't counted until it can be chosen.
  const answers = p ? [p.nickname, p.birth_year, p.gender, p.household_size_band, p.has_kids_under_12, p.has_senior_60plus, p.payday_pattern, p.grocery_budget_pesos] : null;
  const name = p?.nickname ?? account?.name?.split(' ')[0] ?? null;
  const earned = phone ? Object.values(badges(phone.trips, phone.items, phone.goals, phone.bills, !!phone.last)).filter(Boolean).length : 0;

  async function share() {
    const url = T().shareUrl;
    try {
      if (navigator.share) await navigator.share({ title: S.appName, text: T().shareText, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote(T().copied);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setNote(T().shareFailed(url));
    }
  }

  const item = (icon: string, title: string, sub: string, onClick: () => void) => (
    <button className="me-item" onClick={onClick}>
      <span className="me-icon" aria-hidden="true">{icon}</span>
      <span className="me-text"><strong>{title}</strong><small>{sub}</small></span>
      <span className="me-go" aria-hidden="true">›</span>
    </button>
  );
  const answered = answers ? T().answered(answers.filter((v) => v != null).length, answers.length) : null;

  return (
    <main className="screen explore with-nav profile">
      <header className="soon-header">
        <h1>{S.profile.title}</h1>
      </header>
      <div className="explore-body">
        <button className="me-head" onClick={() => go('about')}>
          {photo ? (
            <img className="avatar" src={photo} alt={S.profile.photo.alt} referrerPolicy="no-referrer" onError={() => setPhoto(null)} />
          ) : (
            <span className="avatar avatar-initial" aria-hidden="true">{initial(account?.name ?? null, account?.email ?? null)}</span>
          )}
          <span>
            <strong>{name ? S.profile.hello(name) : S.profile.title}</strong>
            {answered && <small>{answered}</small>}
          </span>
        </button>
        {p?.payday_pattern === 'kinsenas_katapusan' && <p className="me-sweldo">{T().sweldo(daysToSweldo(today))}</p>}
        <nav className="me-menu">
          <CatCard onOpen={() => go('cat')} />
          {item('🙂', T().about, answered ?? S.profile.questions.nickname, () => go('about'))}
          {item('🛒', T().shopping, T().shoppingSub, () => go('shopping'))}
          {item('💰', T().money, T().moneySub, () => go('money'))}
          {item('🏅', T().badges, T().badgesSub(earned, BADGES.length), () => go('badges'))}
          {item('💾', T().backup, T().backupSub(phone?.last ? day(phone.last) : null), () => go('backup'))}
          {item('🔒', T().privacy, T().privacySub, () => go('privacy'))}
          {item('⚙️', T().settings, T().settingsSub, onSettings)}
        </nav>
        <div className="me-actions">
          <button className="btn secondary" onClick={onFeedback}>{T().feedback}</button>
          <button className="btn secondary" onClick={() => void share()}>{T().share}</button>
        </div>
        {note && <p className="hint" role="status">{note}</p>}
      </div>
      {nav}
    </main>
  );
}

function Favorites({ list }: { list: Favorite[] }) {
  const [added, setAdded] = useState<string[]>([]);
  async function add(f: Favorite) {
    if (await addToCurrent({ label: f.label, barcode: f.barcode, category: f.category, source: 'search' })) setAdded((a) => [...a, f.key]);
  }
  return (
    <section className="card">
      <h2>{T().favorites}</h2>
      {!list.length && <p className="hint">{T().noFavorites}</p>}
      {list.map((f) => (
        <div className="me-fav" key={f.key}>
          <span><strong>{f.label}</strong><small>{T().favoriteTrips(f.trips)}</small></span>
          <button className="chip" disabled={added.includes(f.key)} onClick={() => void add(f)}>{added.includes(f.key) ? T().added : T().addToList}</button>
        </div>
      ))}
    </section>
  );
}

/** Amounts stay hidden until tapped: phones get looked at over the shoulder. */
function Money({ saved, next, onBudget }: ReturnType<typeof snapshot> & { onBudget: () => void }) {
  const [shown, setShown] = useState(false);
  const amount = (c: number) => (shown ? formatPeso(c) : '₱••••');
  return (
    <section className="card">
      <div className="me-stat"><span>{T().saved}</span><strong>{amount(saved)}</strong></div>
      <div className="me-stat"><span>{T().nextUtang}</span><strong>{next ? `${next.name}: ${amount(next.owed)}` : T().noUtang}</strong></div>
      <button className="btn secondary wide" aria-pressed={shown} onClick={() => setShown((v) => !v)}>{shown ? T().hide : T().show}</button>
      <button className="btn primary wide" onClick={onBudget}>{T().openBudget}</button>
    </section>
  );
}

function BackupPage({ last }: { last: string | null }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function act(work: () => Promise<string>, failed: string) {
    setBusy(true);
    setNote(null);
    try {
      setNote(await work());
    } catch {
      setNote(failed);
    } finally {
      setBusy(false);
    }
  }

  const backUp = () =>
    act(async () => {
      const b = await makeBackup();
      if ((await shareOrDownload([backupFile(b)], 'Abaseria backup')) === 'cancelled') return T().backupCancelled;
      await markBackedUp(b.madeAt);
      return T().backupDone;
    }, T().backupFailed);

  function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote(null);
    file
      .text()
      .then((text) => {
        const b = parseBackup(text);
        setPending(b);
        if (!b) setNote(T().restoreBad);
      })
      .catch(() => setNote(T().restoreBad));
  }

  return (
    <>
      <section className="card">
        <p>{T().backupText}</p>
        <p className="hint">{T().backupWarn}</p>
        <button className="btn primary wide" disabled={busy} onClick={() => void backUp()}>{T().backupNow}</button>
        <p className="hint small">{T().backupSub(last ? day(last) : null)}</p>
      </section>
      <section className="card">
        {pending ? (
          <div className="account-actions">
            <p>{T().restoreAsk(day(pending.madeAt))}</p>
            <button
              className="btn danger-link"
              disabled={busy}
              onClick={() => void act(async () => { await restoreBackup(pending); setPending(null); setTimeout(() => window.location.reload(), 2000); return T().restored; }, T().restoreFailed)}
            >
              {T().restoreYes}
            </button>
            <button className="btn secondary wide" onClick={() => setPending(null)}>{S.profile.cancel}</button>
          </div>
        ) : (
          <button className="btn secondary wide" disabled={busy} onClick={() => picker.current?.click()}>{T().restore}</button>
        )}
        <input ref={picker} type="file" accept=".json,application/json" hidden onChange={picked} />
      </section>
      {note && <p className="hint" role="status">{note}</p>}
    </>
  );
}
