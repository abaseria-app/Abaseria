import { useEffect, useState, type ReactNode } from 'react';
import { S } from '../strings';
import { ProfileHub, SubPage, type ProfilePage } from './ProfileHub';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { ProfilePhoto } from '../components/ProfilePhoto';
import { QuestionFlow, type Question } from '../components/QuestionFlow';
import type { Account } from '../lib/auth';
import {
  ProfileFailure,
  deleteAnswers,
  loadProfile,
  saveAnswers,
  setConsent,
  formatBudget,
  type Answer,
  type ChoiceField,
  type Loaded,
  type ProfileError,
  type Purpose,
} from '../lib/profile';

interface Props {
  account: Account | null;
  onExplore: () => void;
  onCart: () => void;
  more: MoreActions;
  onSettings: () => void;
  onFeedback: () => void;
}

type Editing = Question | null;
type Ask = 'turnOff' | 'removeYear' | 'deleteAll' | null;

const PRIVACY = `${import.meta.env.BASE_URL}privacy.html#profile`;
const label = (v: string) => S.profile.labels[v] ?? v;

/** The Profile tab: a short list (ProfileHub), with About Me and Privacy & Account kept here beside the answers they edit. */
export function Profile({ account, onExplore, onCart, more, onSettings, onFeedback }: Props) {
  const [page, setPage] = useState<ProfilePage>('hub');
  // The answer opened for changing in About Me.
  const [open, setOpen] = useState<string | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<ProfileError | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [ask, setAsk] = useState<Ask>(null);
  const [note, setNote] = useState<string | null>(null);

  async function run<T>(work: () => Promise<T>, done?: (v: T) => void) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const v = await work();
      done?.(v);
      return true;
    } catch (e) {
      setError(e instanceof ProfileFailure ? e.reason : 'failed');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const reload = () => run(loadProfile, setData);
  useEffect(() => {
    void reload();
    // Reload when the account changes (sign-out and in as someone else on the same phone).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id]);

  const flip = (purpose: Purpose, on: boolean) =>
    run(() => setConsent(purpose, on), (d) => {
      setData(d);
      setAsk(null);
    });

  const save = (answer: Answer) =>
    run(() => saveAnswers(answer), (profile) => {
      setData((d) => (d ? { ...d, profile } : d));
      setEditing(null);
      setAsk(null);
    });

  const nav = <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />;

  const errorLine = error && (
    <p className="hint profile-error" role="alert">
      {S.profile.errors[error]}
    </p>
  );

  const go = (p: ProfilePage) => {
    setPage(p);
    setAsk(null);
    setNote(null);
    setOpen(null);
    window.scrollTo(0, 0);
  };

  if (page !== 'about' && page !== 'privacy') {
    return (
      <ProfileHub page={page} go={go} account={account} data={data} nav={nav} more={more} onSettings={onSettings} onFeedback={onFeedback} />
    );
  }

  const title = page === 'about' ? S.profile.hub.about : S.profile.hub.privacy;

  if (!data) {
    return (
      <SubPage title={title} onBack={() => go('hub')} nav={nav}>
        {error ? (
          <section className="card">
            {errorLine}
            <button className="btn secondary wide" disabled={busy} onClick={() => void reload()}>{S.profile.retry}</button>
          </section>
        ) : (
          <p className="hint">{S.profile.loading}</p>
        )}
        {page === 'privacy' && <DeleteAccount />}
      </SubPage>
    );
  }

  const { consents, profile } = data;

  /** One answer as one line; tapping it shows why it's asked and the buttons. */
  function line(key: string, question: string, value: string | null, actions: ReactNode, extra?: string) {
    const isOpen = open === key;
    return (
      <div className="me-line" key={key}>
        <button className="me-line-top" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : key); setAsk(null); }}>
          <span className="me-q">{question}</span>
          <span className={value ? 'me-a' : 'me-a empty'}>{value ?? S.profile.notAnswered}</span>
        </button>
        {isOpen && (
          <div className="me-more">
            <small>{S.profile.hub.why}: {S.profile.why[key]}</small>
            {extra && <small>{extra}</small>}
            {actions}
          </div>
        )}
      </div>
    );
  }

  const buttons = (field: Question, has: boolean, clear: Answer) => (
    <div className="profile-actions">
      <button className="link" disabled={busy} onClick={() => setEditing(field)}>{has ? S.profile.edit : S.profile.answer}</button>
      {has && <button className="link danger" disabled={busy} onClick={() => void save(clear)}>{S.profile.remove}</button>}
    </div>
  );

  const row = (field: ChoiceField) => {
    const value = profile[field];
    return line(field, S.profile.questions[field], value ? label(value) : null, buttons(field, !!value, { [field]: null }));
  };

  const yearLocked = !!profile.birthday_locked_at;
  const yearRow = line(
    'birth_year',
    S.profile.questions.birth_year,
    profile.birth_year ? String(profile.birth_year) : null,
    ask === 'removeYear' ? (
      <div className="account-actions">
        <p>{S.profile.yearRemoveAsk}</p>
        <button className="btn danger-link" disabled={busy} onClick={() => void save({ birth_year: null })}>{S.profile.remove}</button>
        <button className="btn secondary wide" onClick={() => setAsk(null)}>{S.profile.cancel}</button>
      </div>
    ) : (
      <div className="profile-actions">
        {/* A removed year can only come back through support, so "Answer" shows only before the first save. */}
        {!profile.birth_year && !yearLocked && (
          <button className="link" disabled={busy} onClick={() => setEditing('birth_year')}>{S.profile.answer}</button>
        )}
        {profile.birth_year && <button className="link danger" disabled={busy} onClick={() => setAsk('removeYear')}>{S.profile.remove}</button>}
      </div>
    ),
    profile.birth_year || yearLocked ? S.profile.yearLocked : undefined,
  );

  const hasLocation = !!(profile.province_code || profile.city_code);
  const locationRow = line(
    'location',
    S.profile.questions.location,
    hasLocation ? S.profile.locationSaved : null,
    hasLocation && (
      <div className="profile-actions">
        <button className="link danger" disabled={busy} onClick={() => void save({ province_code: null, city_code: null })}>{S.profile.remove}</button>
      </div>
    ),
    hasLocation ? undefined : S.profile.locationLater,
  );

  const nicknameRow = line('nickname', S.profile.questions.nickname, profile.nickname, buttons('nickname', !!profile.nickname, { nickname: null }));
  const budgetRow = line(
    'grocery_budget_pesos',
    S.profile.questions.grocery_budget_pesos,
    profile.grocery_budget_pesos ? formatBudget(profile.grocery_budget_pesos) : null,
    buttons('grocery_budget_pesos', !!profile.grocery_budget_pesos, { grocery_budget_pesos: null }),
  );

  const group = (name: string, rows: ReactNode) => (
    <section className="card me-group">
      <h2>{name}</h2>
      {rows}
    </section>
  );

  const hasAnswers = Object.entries(profile).some(([k, v]) => k !== 'birthday_locked_at' && v !== null);

  const saveSwitch =
    ask === 'turnOff' ? (
      <div className="account-actions">
        <p>{S.profile.turnOffAsk}</p>
        <button className="btn danger-link" disabled={busy} onClick={() => void flip('profile', false)}>{S.profile.turnOffYes}</button>
        <button className="btn secondary wide" onClick={() => setAsk(null)}>{S.profile.turnOffNo}</button>
      </div>
    ) : (
      <label className="toggle">
        <input
          type="checkbox"
          checked={consents.profile}
          disabled={busy}
          onChange={(e) => (e.target.checked ? void flip('profile', true) : setAsk('turnOff'))}
        />
        <span>
          <strong>{S.profile.saveSwitch}</strong>
          <small>{consents.profile ? S.profile.hub.savingOn : S.profile.saveSwitchHint}</small>
        </span>
      </label>
    );

  return (
    <SubPage title={title} onBack={() => go('hub')} nav={nav}>
      {editing && (
        <QuestionFlow
          only={editing}
          suggestedName={account?.name}
          onClose={(latest) => {
            setEditing(null);
            if (latest) setData(latest);
          }}
        />
      )}
      {errorLine}
      {note && <p className="hint" role="status">{note}</p>}

      {page === 'about' ? (
        <>
          {account && <ProfilePhoto account={account} />}
          <section className="card">
            {saveSwitch}
            <a className="hint small" href={PRIVACY}>{S.profile.privacyLink}</a>
            {!consents.profile && <p className="hint">{S.profile.offHint}</p>}
          </section>
          {consents.profile && (
            <>
              {group(S.profile.hub.groups.me, <>{nicknameRow}{yearRow}{row('gender')}{locationRow}</>)}
              {group(S.profile.hub.groups.home, <>{row('household_size_band')}{row('has_kids_under_12')}{row('has_senior_60plus')}</>)}
              {group(S.profile.hub.groups.money, <>{row('payday_pattern')}{budgetRow}</>)}
            </>
          )}
        </>
      ) : (
        <>
          <section className="card">
            <h2>{S.profile.usesTitle}</h2>
            {(['offers', 'research'] as const).map((p) => (
              <label className="toggle" key={p}>
                <input type="checkbox" checked={consents[p]} disabled={busy || !consents.profile} onChange={(e) => void flip(p, e.target.checked)} />
                <span>
                  <strong>{S.profile[p]}</strong>
                  <small>{consents.profile ? S.profile[p === 'offers' ? 'offersHint' : 'researchHint'] : S.profile.needsSave}</small>
                </span>
              </label>
            ))}
            <a className="hint small" href={PRIVACY}>{S.profile.privacyLink}</a>
          </section>

          <section className="card">
            <h2>{S.profile.pricesTitle}</h2>
            <p className="hint">{S.profile.pricesText}</p>
          </section>

          {consents.profile && hasAnswers && (
            <section className="card">
              {ask === 'deleteAll' ? (
                <div className="account-actions">
                  <p>{S.profile.deleteAllAsk}</p>
                  <button
                    className="btn danger-link"
                    disabled={busy}
                    onClick={() => void run(async () => { await deleteAnswers(); return loadProfile(); }, (d) => { setData(d); setAsk(null); setNote(S.profile.deleted); })}
                  >
                    {S.profile.deleteAllYes}
                  </button>
                  <button className="btn secondary wide" onClick={() => setAsk(null)}>{S.profile.cancel}</button>
                </div>
              ) : (
                <button className="btn danger-link" disabled={busy} onClick={() => setAsk('deleteAll')}>{S.profile.deleteAll}</button>
              )}
            </section>
          )}
          <DeleteAccount />
        </>
      )}
    </SubPage>
  );
}

function DeleteAccount() {
  return (
    <section className="card">
      <h2>{S.profile.hub.deleteAccount}</h2>
      <p className="hint">{S.profile.hub.deleteAccountText}</p>
      <a className="btn secondary wide me-mail" href={S.profile.hub.deleteMail}>{S.profile.hub.deleteAccountButton}</a>
      <p className="hint small">{S.profile.hub.deleteFallback}</p>
    </section>
  );
}
