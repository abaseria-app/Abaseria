// Games: Presyo Check, Kasya Ba? and Tugma, played with real products. Needs the catalog (internet, or
// products this phone has already scanned). Best scores stay on the phone.
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { loadPhoneCatalog, loadSharedCatalog, mergeCatalogs } from '../lib/catalog';
import { db, getSetting, setSetting } from '../lib/db';
import {
  BASKET_CARDS, BASKET_CENTAVOS, GAME_SCORES, ROUNDS, basketScore, best, choices, deck, parseScores, priced, shuffle,
  type Card, type Priced, type Scores,
} from '../lib/games';
import { formatPeso } from '../lib/money';
import type { CatalogItem } from '../lib/search';

type Game = 'presyo' | 'kasya' | 'tugma';
const GAMES: Game[] = ['presyo', 'kasya', 'tugma'];
const ICONS: Record<Game, string> = { presyo: '🏷️', kasya: '🧺', tugma: '🃏' };
const T = () => S.games;

async function record(game: keyof Scores, score: number) {
  await setSetting(GAME_SCORES, JSON.stringify(best(parseScores(await getSetting(GAME_SCORES)), game, score)));
}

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
  const scores = useLiveQuery(async () => parseScores((await db.settings.get(GAME_SCORES))?.value), []) ?? {};

  useEffect(() => {
    let live = true;
    Promise.all([loadPhoneCatalog().catch(() => []), loadSharedCatalog()])
      .then(([phone, shared]) => live && setItems(mergeCatalogs(phone, shared.items)))
      .catch(() => live && setItems([]));
    return () => { live = false; };
  }, [tries]);

  const again = () => { setRun((n) => n + 1); window.scrollTo(0, 0); };
  const bestLine = (g: Game) => (scores[g] == null ? T().notPlayed : T().best[g](scores[g]!));
  const short = (
    <section className="card">
      <p>{T().needData}</p>
      <button className="btn secondary wide" onClick={() => { setItems(null); setTries((n) => n + 1); }}>{T().retry}</button>
    </section>
  );

  return (
    <main className="screen explore with-nav games">
      <header className="soon-header">
        <h1>{game ? T().names[game] : T().title}</h1>
        {game && <button className="link" onClick={() => setGame(null)}>{T().back}</button>}
      </header>
      <div className="explore-body">
        {!game ? (
          <div className="me-menu">
            {GAMES.map((g) => (
              <button className="me-item" key={g} onClick={() => { setGame(g); window.scrollTo(0, 0); }}>
                <span className="me-icon" aria-hidden="true">{ICONS[g]}</span>
                <span className="me-text"><strong>{T().names[g]}</strong><small>{T().how[g]}</small><small>{bestLine(g)}</small></span>
                <span className="me-go" aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        ) : !items ? (
          <p className="hint">{T().loading}</p>
        ) : game === 'presyo' ? (
          <Presyo key={run} items={items} short={short} again={again} />
        ) : game === 'kasya' ? (
          <Kasya key={run} items={items} short={short} again={again} />
        ) : (
          <Tugma key={run} items={items} short={short} again={again} />
        )}
      </div>
      <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />
    </main>
  );
}

interface PlayProps {
  items: CatalogItem[];
  short: React.ReactNode;
  again: () => void;
}

const source = (p: Priced) => (p.seen ? T().seenAt(p.seen.store, p.seen.day) : T().estimate);
function Picture({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : <span className="game-nopic" aria-hidden="true">🛒</span>;
}

function Presyo({ items, short, again }: PlayProps) {
  const [rounds] = useState(() => shuffle(priced(items)).slice(0, ROUNDS).map((p) => ({ p, options: choices(p.centavos) })));
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  if (rounds.length < ROUNDS) return short;
  if (at >= ROUNDS) {
    return (
      <section className="card game-end">
        <h2>{T().score(score, ROUNDS)}</h2>
        <p>{T().cheer(score / ROUNDS)}</p>
        <button className="btn primary wide" onClick={again}>{T().again}</button>
      </section>
    );
  }
  const { p, options } = rounds[at];
  return (
    <section className="card game-round">
      <p className="hint small">{T().round(at + 1, ROUNDS, score)}</p>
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
          <p role="status"><strong>{picked === p.centavos ? T().right : T().wrong(formatPeso(p.centavos))}</strong></p>
          <p className="hint small">{source(p)}</p>
          <button
            className="btn primary wide"
            onClick={() => {
              if (at + 1 >= ROUNDS) void record('presyo', score);
              setPicked(null);
              setAt(at + 1);
            }}
          >
            {at + 1 >= ROUNDS ? T().finish : T().nextOne}
          </button>
        </>
      )}
    </section>
  );
}

function Kasya({ items, short, again }: PlayProps) {
  const [cards] = useState(() => shuffle(priced(items).filter((p) => p.centavos <= BASKET_CENTAVOS / 2)).slice(0, BASKET_CARDS));
  const [basket, setBasket] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  if (cards.length < BASKET_CARDS) return short;
  const total = cards.filter((c) => basket.includes(c.key)).reduce((s, c) => s + c.centavos, 0);
  const score = basketScore(total);
  return (
    <>
      {done ? (
        <section className="card game-end" role="status">
          <h2>{total > BASKET_CENTAVOS ? T().over(formatPeso(total - BASKET_CENTAVOS)) : T().under(formatPeso(total))}</h2>
          <p>{T().points(score)}</p>
          <button className="btn primary wide" onClick={again}>{T().again}</button>
        </section>
      ) : (
        <p className="life-lead">{T().kasyaAsk(formatPeso(BASKET_CENTAVOS))}</p>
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
        <button className="btn primary wide" disabled={!basket.length} onClick={() => { setDone(true); void record('kasya', score); window.scrollTo(0, 0); }}>
          {T().check(basket.length)}
        </button>
      )}
    </>
  );
}

function Tugma({ items, short, again }: PlayProps) {
  const [cards] = useState<Card[] | null>(() => deck(items));
  const [open, setOpen] = useState<number[]>([]);
  const [matched, setMatched] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!cards) return short;
  function flip(c: Card) {
    if (open.length >= 2 || open.includes(c.id) || matched.includes(c.key)) return;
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
      if (all.length * 2 === cards!.length) void record('tugma', tries);
    } else timer.current = window.setTimeout(() => setOpen([]), 900);
  }
  const won = matched.length * 2 === cards.length;
  return (
    <>
      {won ? (
        <section className="card game-end" role="status">
          <h2>{T().won(count)}</h2>
          <button className="btn primary wide" onClick={again}>{T().again}</button>
        </section>
      ) : (
        <p className="life-lead">{T().triesSoFar(count)}</p>
      )}
      <div className="game-cards">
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
