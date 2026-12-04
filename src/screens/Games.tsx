// Games: Presyo Check, Kasya Ba? and Tugma, played with real products. Needs the catalog (internet, or
// products this phone has already scanned). Best scores stay on the phone.
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { loadPhoneCatalog, loadSharedCatalog, mergeCatalogs } from '../lib/catalog';
import { db } from '../lib/db';
import { GameArt } from '../components/GameArt';
import { basketScore, deck, priced, shuffle, type Card, type Priced } from '../lib/games';
import {
  LEVELS, LEVELS_KEY, kasyaCards, kasyaLevel, levelChoices, parseProgress, pass, presyoLevel, stars, totalPoints, tugmaLevel, tugmaScore,
  type Game, type Progress,
} from '../lib/levels';
import { aheadOf, leaveRanking, standing, type Standing } from '../lib/standing';
import { formatPeso } from '../lib/money';
import type { CatalogItem } from '../lib/search';

const GAMES: Game[] = ['presyo', 'kasya', 'tugma'];
const T = () => S.games;

/** Saves a passed level. In a transaction so a quick double finish can't overwrite another. */
const record = (game: Game, level: number, score: number) =>
  db.transaction('rw', db.settings, async () => {
    const now = parseProgress((await db.settings.get(LEVELS_KEY))?.value);
    await db.settings.put({ key: LEVELS_KEY, value: JSON.stringify(pass(now, game, level, score)) });
  });

interface Props {
  onExplore: () => void;
  onCart: () => void;
  more: MoreActions;
}

export function Games({ onExplore, onCart, more }: Props) {
  const [game, setGame] = useState<Game | null>(null);
  const [items, setItems] = useState<CatalogItem[] | null>(null);
  const [tries, setTries] = useState(0);
  // Bumped by Play again, which deals a new game.
  const [run, setRun] = useState(0);
  const [level, setLevel] = useState<number | null>(null);
  const progress: Progress | undefined = useLiveQuery(async () => parseProgress((await db.settings.get(LEVELS_KEY))?.value), []);

  useEffect(() => {
    let live = true;
    Promise.all([loadPhoneCatalog().catch(() => []), loadSharedCatalog()])
      .then(([phone, shared]) => live && setItems(mergeCatalogs(phone, shared.items)))
      .catch(() => live && setItems([]));
    return () => { live = false; };
  }, [tries]);

  const play = (n: number | null) => { setLevel(n); setRun((r) => r + 1); window.scrollTo(0, 0); };
  const open = (g: Game | null) => { setGame(g); setLevel(null); window.scrollTo(0, 0); };
  const reached = (g: Game) => progress?.[g].length ?? 0;
  const short = (
    <section className="card">
      <p>{T().needData}</p>
      <button className="btn secondary wide" onClick={() => { setItems(null); setTries((n) => n + 1); }}>{T().retry}</button>
    </section>
  );
  const shared = game && level != null && {
    key: run,
    level,
    items: items!,
    short,
    again: () => play(level),
    nextLevel: level < LEVELS ? () => play(level + 1) : null,
    levels: () => play(null),
  };

  return (
    <main className="screen explore with-nav games">
      <header className="soon-header">
        <h1>{game ? T().names[game] : T().title}</h1>
        {game && <button className="link" onClick={() => (level != null ? play(null) : open(null))}>{level != null ? T().backLevels : T().back}</button>}
      </header>
      <div className="explore-body">
        {!game ? (
          <div className="game-squares">
            {GAMES.map((g) => (
              <button className={`game-square ${g}`} key={g} onClick={() => open(g)}>
                <GameArt game={g} />
                <span className="game-square-text"><strong>{T().names[g]}</strong><small>{T().how[g]}</small><em>{reached(g) ? T().reached(reached(g)) : T().notPlayed}</em></span>
              </button>
            ))}
          </div>
        ) : !progress ? null : level == null ? (
          <Levels game={game} scores={progress[game]} onPick={play} />
        ) : !items ? (
          <p className="hint">{T().loading}</p>
        ) : shared && game === 'presyo' ? (
          <Presyo {...shared} key={run} />
        ) : shared && game === 'kasya' ? (
          <Kasya {...shared} key={run} />
        ) : shared ? (
          <Tugma {...shared} key={run} />
        ) : null}
      </div>
      <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />
    </main>
  );
}

function Levels({ game, scores, onPick }: { game: Game; scores: number[]; onPick: (n: number) => void }) {
  const next = Math.min(LEVELS, scores.length + 1);
  return (
    <>
      <section className="card game-end">
        <h2>{T().levelsDone(scores.length)}</h2>
        <p>{T().total(totalPoints(scores))}</p>
        <button className="btn primary wide" onClick={() => onPick(next)}>{T().playLevel(next)}</button>
      </section>
      <Compare key={game} game={game} level={scores.length} points={totalPoints(scores)} />
      <div className="level-grid">
        {Array.from({ length: LEVELS }, (_, i) => {
          const n = i + 1;
          const score = scores[i];
          const locked = n > scores.length + 1;
          return (
            <button key={n} className={score != null ? 'passed' : locked ? 'locked' : 'next'} disabled={locked} aria-label={T().levelAria(n, locked, score == null ? 0 : stars(score))} onClick={() => onPick(n)}>
              <strong>{n}</strong>
              <small aria-hidden="true">{score != null ? '★'.repeat(stars(score)) : locked ? '🔒' : '▶'}</small>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Compare({ game, level, points }: { game: Game; level: number; points: number }) {
  const [view, setView] = useState<Standing | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void standing(game, { level, points }).then((s) => live && setView(s));
    return () => { live = false; };
  }, [game, level, points]);
  async function run(work: () => Promise<Standing>) {
    setBusy(true);
    setView(await work());
    setBusy(false);
  }
  if (!view) return null;
  const ahead = view.state === 'joined' ? aheadOf(view.players, view.behind) : null;
  return (
    <section className="card game-end">
      <h2>{T().compare}</h2>
      {view.state === 'unavailable' && <p className="hint">{T().compareOff}</p>}
      {view.state === 'signedOut' && <p className="hint">{T().compareSignIn}</p>}
      {view.state === 'notJoined' && (
        <>
          <p className="hint">{T().compareAsk}</p>
          <button className="btn secondary wide" disabled={busy} onClick={() => void run(() => standing(game, { level, points }, true))}>{T().join}</button>
        </>
      )}
      {view.state === 'joined' && (
        <>
          <p><strong>{ahead == null ? T().fewPlayers(view.players) : T().ahead(ahead, view.players)}</strong></p>
          <button className="link" disabled={busy} onClick={() => void run(async () => ((await leaveRanking()) ? { state: 'notJoined' } : { state: 'unavailable' }))}>{T().leave}</button>
        </>
      )}
    </section>
  );
}

interface PlayProps {
  level: number;
  items: CatalogItem[];
  short: React.ReactNode;
  again: () => void;
  nextLevel: (() => void) | null;
  levels: () => void;
}

function Result({ passed, title, note, again, nextLevel, levels }: Pick<PlayProps, 'again' | 'nextLevel' | 'levels'> & { passed: boolean; title: string; note: string }) {
  return (
    <section className="card game-end" role="status">
      <p className="game-verdict">{passed ? T().passed : T().failed}</p>
      <h2>{title}</h2>
      <p>{note}</p>
      {passed && nextLevel && <button className="btn primary wide" onClick={nextLevel}>{T().nextLevel}</button>}
      <button className={`btn wide ${passed ? 'secondary' : 'primary'}`} onClick={again}>{T().again}</button>
      <button className="link" onClick={levels}>{T().allLevels}</button>
    </section>
  );
}

const source = (p: Priced) => (p.seen ? T().seenAt(p.seen.store, p.seen.day) : T().estimate);
function Picture({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <span className="game-nopic" aria-hidden="true">🛒</span>;
}

function Presyo({ level, items, short, ...nav }: PlayProps) {
  const rules = presyoLevel(level);
  const [rounds] = useState(() => shuffle(priced(items)).slice(0, rules.questions).map((p) => ({ p, options: levelChoices(p.centavos, rules.options, rules.gap) })));
  const [at, setAt] = useState(0);
  // -1 means the time ran out.
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(rules.seconds);
  const playing = rounds.length === rules.questions && at < rules.questions;
  useEffect(() => {
    if (!playing || picked != null || left == null) return;
    const t = window.setTimeout(() => (left <= 1 ? (setLeft(0), setPicked(-1)) : setLeft(left - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [playing, picked, left]);
  if (rounds.length < rules.questions) return short;
  if (at >= rules.questions) {
    return <Result {...nav} passed={score >= rules.need} title={T().score(score, rules.questions)} note={T().needRight(rules.need)} />;
  }
  const { p, options } = rounds[at];
  return (
    <section className="card game-round">
      <p className="hint small">{T().level(level)} · {T().round(at + 1, rules.questions, score)}</p>
      <p className="hint small">{T().needRight(rules.need)}{left != null && ` · ⏱ ${left}s`}</p>
      <Picture key={p.key} src={p.image} />
      <h2>{p.name}</h2>
      <div className="game-options">
        {options.map((o) => (
          <button
            key={o}
            className={picked == null ? '' : o === p.centavos ? 'right' : o === picked ? 'wrong' : ''}
            disabled={picked != null}
            onClick={() => { setPicked(o); if (o === p.centavos) setScore((s) => s + 1); }}
          >
            {formatPeso(o)}
          </button>
        ))}
      </div>
      {picked != null && (
        <>
          <p role="status"><strong>{picked === p.centavos ? T().right : picked < 0 ? T().timeUp(formatPeso(p.centavos)) : T().wrong(formatPeso(p.centavos))}</strong></p>
          <p className="hint small">{source(p)}</p>
          <button
            className="btn primary wide"
            onClick={() => {
              if (at + 1 >= rules.questions && score >= rules.need) void record('presyo', level, (score / rules.questions) * 100);
              setPicked(null);
              setLeft(rules.seconds);
              setAt(at + 1);
            }}
          >
            {at + 1 >= rules.questions ? T().finish : T().nextOne}
          </button>
        </>
      )}
    </section>
  );
}

function Kasya({ level, items, short, ...nav }: PlayProps) {
  const rules = kasyaLevel(level);
  const [cards] = useState(() => kasyaCards(priced(items), level));
  const [basket, setBasket] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  if (!cards) return short;
  const total = cards.filter((c) => basket.includes(c.key)).reduce((s, c) => s + c.centavos, 0);
  const score = basketScore(total, rules.budget);
  return (
    <>
      {done ? (
        <Result {...nav} passed={score >= rules.target} title={total > rules.budget ? T().over(formatPeso(total - rules.budget)) : T().under(formatPeso(total))} note={T().points(score, rules.target)} />
      ) : (
        <p className="life-lead">{T().level(level)} · {T().kasyaAsk(formatPeso(rules.budget), rules.target)}</p>
      )}
      <div className="game-grid">
        {cards.map((c) => {
          const on = basket.includes(c.key);
          return (
            <button key={c.key} className={on ? 'game-item on' : 'game-item'} aria-pressed={on} disabled={done} onClick={() => setBasket((b) => (on ? b.filter((k) => k !== c.key) : [...b, c.key]))}>
              <Picture src={c.image} />
              <span>{c.name}</span>
              {done && <strong>{formatPeso(c.centavos)}</strong>}
              {done && <small>{c.seen ? T().seenShort : T().estimateShort}</small>}
            </button>
          );
        })}
      </div>
      {!done && (
        <button className="btn primary wide" disabled={!basket.length} onClick={() => { setDone(true); if (score >= rules.target) void record('kasya', level, score); window.scrollTo(0, 0); }}>
          {T().check(basket.length)}
        </button>
      )}
    </>
  );
}

function Tugma({ level, items, short, ...nav }: PlayProps) {
  const rules = tugmaLevel(level);
  const [cards] = useState<Card[] | null>(() => deck(items, rules.pairs));
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!cards) return short;
  const won = matched.length === rules.pairs;
  const lost = !won && count >= rules.maxTries;
  function flip(c: Card) {
    if (won || lost || open.length >= 2 || open.includes(c.id) || matched.includes(c.key)) return;
    const next = [...open, c.id];
    setOpen(next);
    if (next.length < 2) return;
    const first = cards!.find((x) => x.id === next[0])!;
    const tries = count + 1;
    setCount(tries);
    if (first.key === c.key) {
      const all = [...matched, c.key];
      setMatched(all);
      setOpen([]);
      if (all.length === rules.pairs) void record('tugma', level, tugmaScore(rules.pairs, tries));
    } else timer.current = window.setTimeout(() => setOpen([]), rules.peekMs);
  }
  return (
    <>
      {won || lost ? (
        <Result {...nav} passed={won} title={won ? T().won(count) : T().outOfTries} note={T().tryLimit(rules.maxTries)} />
      ) : (
        <p className="life-lead">{T().level(level)} · {T().triesSoFar(count, rules.maxTries)}</p>
      )}
      <div className={cards.length > 12 ? 'game-cards many' : 'game-cards'}>
        {cards.map((c) => {
          const up = open.includes(c.id) || matched.includes(c.key);
          return (
            <button key={c.id} className={up ? 'up' : ''} aria-label={up ? c.name : T().hidden(c.id + 1)} onClick={() => flip(c)}>
              {up ? <Picture src={c.image} /> : <span aria-hidden="true">?</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}
