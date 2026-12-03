import { useEffect, useState } from 'react';
import { PendingPhoto } from '../components/PendingPhoto';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db, type PantryItem } from '../lib/db';
import { CATEGORIES, CATEGORY_BY_ID, categoryOf, guessCategory, type CategoryId } from '../lib/categories';
import { addToCurrent, currentList, lineKey, openQuantities } from '../lib/lists';
import { loadSharedCatalog } from '../lib/catalog';
import { shrinkImage } from '../lib/thumb';
import { formatPeso } from '../lib/money';
import { MAX_COUNT, SHELVES, addByHand, canType, isByLevel, openState, pantryKey, pantryValue, setStock, statusOf, stockRank, withFill, withSpares, removeFromPantry, setCategory, setCount, shelfOf, syncPantry, type ShelfId } from '../lib/pantry';
import { comparable, type CatalogItem } from '../lib/search';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { Search } from './Search';

const dayFmt = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' });
const T = S.pantry;

/** The latest per-pack price anyone saw, else the suggested price. Per-kilo prices don't say what a pack is worth. */
function packPrice(c: CatalogItem): number | null {
  const p = c.prices.find((x) => x.priceType !== 'perkg');
  return p ? comparable(p) : (c.srpCentavos ?? null);
}

/** The shared image as a small square kept on the phone; its web address if that's slow or fails. */
async function keepImage(url: string | null): Promise<string | null> {
  if (!url?.startsWith('http')) return url;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return (res.ok && (await shrinkImage(await res.blob()))) || url;
  } catch {
    return url;
  }
}

interface Props {
  onExplore: () => void;
  onCart: () => void;
  more: MoreActions;
}

export function Pantry({ onExplore, onCart, more }: Props) {
  const items = useLiveQuery(() => db.pantry.toArray(), []);
  const [view, setView] = useState<'shelves' | 'list'>('shelves');
  const [shelf, setShelf] = useState<ShelfId | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  // The item being added, before it's saved.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState('');
  const [shared, setShared] = useState<Map<string, CatalogItem>>(new Map());

  useEffect(() => {
    syncPantry().catch(() => {});
  }, []);

  // Items without a saved picture or price borrow the product's from the shared database.
  const missing = !!items?.some((i) => i.barcode && (!i.image || i.priceCentavos == null));
  useEffect(() => {
    if (!missing) return;
    let live = true;
    loadSharedCatalog().then((r) => {
      if (live) setShared(new Map(r.items.flatMap((c) => (c.barcode ? [[c.barcode, c] as const] : []))));
    });
    return () => {
      live = false;
    };
  }, [missing]);

  const imageOf = (i: PantryItem) => i.image ?? (i.barcode ? (shared.get(i.barcode)?.image ?? null) : null);
  const priceOf = (i: PantryItem) => {
    const c = i.barcode ? shared.get(i.barcode) : undefined;
    return i.priceCentavos ?? (c ? packPrice(c) : null);
  };

  function pick(c: CatalogItem) {
    const name = c.size && !c.name.includes(c.size) ? `${c.name} ${c.size}` : c.name;
    setDraft({ barcode: c.barcode, name: name || c.key, category: c.category, image: c.image, priceCentavos: packPrice(c), typed: false });
  }

  async function save(d: Draft & { category: CategoryId }, count: number) {
    await addByHand({ barcode: d.barcode, name: d.name, category: d.category, image: await keepImage(d.image), priceCentavos: d.priceCentavos }, count);
    setDraft(null);
    setAdding(false);
    setView('shelves');
    setShelf(shelfOf(d.category));
    setFilter(null);
    setNotice(T.added(count, d.name));
  }

  if (adding) {
    return (
      <>
        <Search
          onBack={() => setAdding(false)}
          pick={{
            storeKey: null,
            title: T.addTitle,
            addLabel: T.addShort,
            onPick: pick,
            onType: (text) => setDraft({ barcode: null, name: text.trim(), category: null, image: null, priceCentavos: null, typed: true }),
          }}
        />
        {draft && <AddSheet draft={draft} items={items ?? []} onClose={() => setDraft(null)} onSave={save} />}
      </>
    );
  }

  const all = items ?? [];
  const value = pantryValue(all, priceOf);
  const tag = (i: PantryItem) => {
    const s = statusOf(i);
    const extra = isByLevel(i) ? (openState(i).spares ? ` +${openState(i).spares}` : '') : ` ×${i.count}`;
    return <span className={`level ${s}`}>{T.levels[s]}{extra}</span>;
  };
  const open = all.find((i) => i.id === openId);
  const inShelf = shelf ? all.filter((i) => shelfOf(categoryOf({ label: i.name, category: i.category })) === shelf) : [];
  const filterOf = (i: PantryItem): string => (shelf === 'delata' ? T.canTypes[canType(i.name)] : CATEGORY_BY_ID[categoryOf({ label: i.name, category: i.category })].label);
  const filters = [...new Set(inShelf.map(filterOf))].sort();
  const active = filter && filters.includes(filter) ? filter : null;
  const shown = inShelf.filter((i) => !active || filterOf(i) === active).sort((a, b) => a.name.localeCompare(b.name));

  const card = (i: PantryItem) => (
    <button key={i.id} className="can" onClick={() => setOpenId(i.id!)}>
      <Photo item={i} src={imageOf(i)} />
      <span className="can-name">{i.name}</span>
      <span className="can-board">{tag(i)}</span>
    </button>
  );

  // Empty spots, so each wooden ledge runs the full width of the shelf.
  const gaps = (n: number) =>
    Array.from({ length: n < 3 ? 3 - n : (3 - (n % 3)) % 3 }, (_, i) => (
      <span key={`gap${i}`} className="can" aria-hidden="true">
        <span className="can-photo" />
        <span className="can-name" />
        <span className="can-board"><span className="level">&nbsp;</span></span>
      </span>
    ));

  return (
    <main className="screen explore with-nav pantry">
      <header className="soon-header">
        <h1>{T.title}</h1>
        <button className="btn secondary" onClick={() => { setNotice(''); setAdding(true); }}>
          {T.add}
        </button>
      </header>
      <div className="explore-body">
        <div className="seg big">
          <button className={view === 'shelves' ? 'on' : ''} onClick={() => { setView('shelves'); setShelf(null); }}>{T.shelves}</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => { setView('list'); setShelf(null); }}>{T.list}</button>
        </div>

        {all.length > 0 && (
          <p className="pantry-value">
            {T.value(formatPeso(value.centavos))}
            {value.unpriced > 0 && <small> · {T.unpriced(value.unpriced)}</small>}
          </p>
        )}

        {notice && <p className="pantry-notice" role="status">{notice}</p>}

        {items && !all.length && <p className="hint">{T.empty}</p>}

        {view === 'list' ? (
          <ul className="pantry-list">
            {[...all].sort((a, b) => stockRank(a) - stockRank(b) || a.name.localeCompare(b.name)).map((i) => (
              <li key={i.id}>
                <button onClick={() => setOpenId(i.id!)}>
                  <Photo item={i} src={imageOf(i)} />
                  <span className="can-name">{i.name}</span>
                  {tag(i)}
                </button>
              </li>
            ))}
          </ul>
        ) : shelf ? (
          <>
            <div className="pantry-head">
              <button className="link" onClick={() => setShelf(null)}>‹ {T.shelves}</button>
              <strong>{T.names[shelf]} · {T.pieces(inShelf.reduce((n, i) => n + i.count, 0))}</strong>
            </div>
            {filters.length > 1 && (
              <div className="chips">
                {[null, ...filters].map((f) => (
                  <button key={f ?? 'all'} className={`chip ${active === f ? 'on' : ''}`} aria-pressed={active === f} onClick={() => setFilter(f)}>
                    {f ?? T.all}
                  </button>
                ))}
              </div>
            )}
            {inShelf.length === 0 && <p className="hint">{T.emptyShelf}</p>}
            <div className="shelf-grid">
              {shown.map(card)}
              {shown.length > 0 && gaps(shown.length)}
            </div>
          </>
        ) : (
          SHELVES.map((s) => {
            const row = all.filter((i) => shelfOf(categoryOf({ label: i.name, category: i.category })) === s.id);
            return (
              <section key={s.id} className="shelf">
                <button className="shelf-title" onClick={() => { setShelf(s.id); setFilter(null); }}>
                  <span>{T.names[s.id]}</span>
                  <span>{T.pieces(row.reduce((n, i) => n + i.count, 0))} ›</span>
                </button>
                {row.length > 0 && <div className="shelf-row">
                    {row.map(card)}
                    {row.length < 3 && gaps(row.length)}
                  </div>}
              </section>
            );
          })
        )}
      </div>

      {open && <ItemSheet key={open.id} item={open} src={imageOf(open)} onClose={() => setOpenId(null)} />}
      <BottomNav current="more" onExplore={onExplore} onCart={onCart} {...more} />
    </main>
  );
}

function Photo({ item, src }: { item: Pick<PantryItem, 'name' | 'category' | 'count'>; src: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const cat = CATEGORY_BY_ID[categoryOf({ label: item.name, category: item.category })];
  return (
    <span className={`can-photo ${item.count === 0 ? 'out' : ''}`}>
      {src && broken !== src ? (
        <img src={src} alt="" loading="lazy" onError={() => setBroken(src)} />
      ) : (
        <PendingPhoto fallback={
        <span className="can-blank" style={{ background: cat.color }}>
          <span>{T.photoSoon}</span>
        </span>
        } />
      )}
    </span>
  );
}

function ItemSheet({ item, src, onClose }: { item: PantryItem; src: string | null; onClose: () => void }) {
  const key = lineKey({ barcode: item.barcode, label: item.name });
  const onList = useLiveQuery(async () => {
    const list = await currentList();
    return list ? (await openQuantities(list.id!)).has(key) : false;
  }, [key]);
  const level = statusOf(item);
  const byLevel = isByLevel(item);
  const open = openState(item);
  return (
    <div className="flow-overlay">
      <section className="flow-sheet" role="dialog" aria-modal="true" aria-label={item.name}>
        <div className="flow-top">
          <button className="link" onClick={onClose}>{T.close}</button>
        </div>
        <div className="flow-body">
          <span className="sheet-photo"><Photo item={item} src={src} /></span>
          <h2>{item.name}</h2>
          <p className="flow-sub">
            {item.lastBoughtAt ? T.lastBought(dayFmt.format(new Date(item.lastBoughtAt)), item.store ?? '', item.priceCentavos != null ? formatPeso(item.priceCentavos) : '') : T.byHand}
          </p>
          {byLevel ? (
            <>
              <p className="flow-sub">{T.openOne}</p>
              <div className="seg big fill">
                {(['marami', 'konti', 'ubos'] as const).map((f) => (
                  <button key={f} className={open.fill === f ? 'on' : ''} aria-pressed={open.fill === f} onClick={() => void setStock(item.id!, { byLevel: true, ...withFill(item, f) })}>
                    {T.levels[f]}
                  </button>
                ))}
              </div>
              <p className="flow-sub">{T.spares}</p>
              <div className="count-row">
                <button aria-label={T.less} disabled={open.spares === 0} onClick={() => void setStock(item.id!, { byLevel: true, ...withSpares(item, open.spares - 1) })}>−</button>
                <strong aria-live="polite">{open.spares}</strong>
                <button aria-label={T.more} onClick={() => void setStock(item.id!, { byLevel: true, ...withSpares(item, open.spares + 1) })}>+</button>
              </div>
            </>
          ) : (
            <>
              <div className="count-row">
                <button aria-label={T.less} disabled={item.count === 0} onClick={() => void setCount(item.id!, item.count - 1)}>−</button>
                <strong aria-live="polite">{item.count}</strong>
                <button aria-label={T.more} onClick={() => void setCount(item.id!, item.count + 1)}>+</button>
              </div>
              <span className={`level big ${level}`}>{T.levels[level]}</span>
            </>
          )}
          <button className="link" onClick={() => void setStock(item.id!, { byLevel: !byLevel })}>
            {byLevel ? T.usePieces : T.useFill}
          </button>
          <button
            className="flow-option on"
            disabled={onList !== false}
            onClick={() => void addToCurrent({ label: item.name, barcode: item.barcode, category: item.category, source: 'search' })}
          >
            {onList ? T.onList : T.buyNext}
          </button>
          <label className="field">
            <span className="label">{T.category}</span>
            <CategorySelect value={categoryOf({ label: item.name, category: item.category })} onChange={(c) => void setCategory(item.id!, c)} />
          </label>
          <button className="link danger" onClick={() => window.confirm(T.removeAsk(item.name)) && (void removeFromPantry(item.id!), onClose())}>
            {T.remove}
          </button>
        </div>
      </section>
    </div>
  );
}

function CategorySelect({ value, onChange }: { value: CategoryId; onChange: (c: CategoryId) => void }) {
  return (
    <select className="pantry-select" value={value} onChange={(e) => onChange(e.target.value as CategoryId)}>
      {CATEGORIES.map((c) => (
        <option key={c.id} value={c.id}>{c.label}</option>
      ))}
      {value === 'other' && <option value="other">{CATEGORY_BY_ID.other.label}</option>}
    </select>
  );
}

type Draft = { barcode: string | null; name: string; category: CategoryId | null; image: string | null; priceCentavos: number | null; typed: boolean };

/** Adding to the Pantry: say how many, then Add. Nothing is saved before that. */
function AddSheet({ draft, items, onClose, onSave }: { draft: Draft; items: PantryItem[]; onClose: () => void; onSave: (d: Draft & { category: CategoryId }, count: number) => Promise<void> }) {
  const [name, setName] = useState(draft.name);
  const [chosen, setChosen] = useState<CategoryId | null>(draft.category);
  const [count, setCountDraft] = useState(1);
  const [busy, setBusy] = useState(false);
  const category = chosen ?? guessCategory(name);
  const have = items.find((i) => i.key === pantryKey({ barcode: draft.barcode, name }));
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    await onSave({ ...draft, name: name.trim(), category }, count);
  }
  return (
    <div className="flow-overlay">
      <section className="flow-sheet" role="dialog" aria-modal="true" aria-label={T.addTitle}>
        <div className="flow-top">
          <button className="link" onClick={onClose}>{T.close}</button>
        </div>
        <form className="flow-body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {draft.typed ? (
            <>
              <h2>{T.addTitle}</h2>
              <input className="flow-input" aria-label={T.name} placeholder={T.name} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!draft.name} />
              <label className="field">
                <span className="label">{T.category}</span>
                <CategorySelect value={category} onChange={setChosen} />
              </label>
            </>
          ) : (
            <>
              <span className="sheet-photo"><Photo item={{ name, category, count: 1 }} src={draft.image} /></span>
              <h2>{name}</h2>
            </>
          )}
          <p className="flow-sub">{have ? T.youHave(have.count) : T.howMany}</p>
          <div className="count-row">
            <button type="button" aria-label={T.less} disabled={count <= 1} onClick={() => setCountDraft(count - 1)}>−</button>
            <strong aria-live="polite">{count}</strong>
            <button type="button" aria-label={T.more} disabled={count >= MAX_COUNT} onClick={() => setCountDraft(count + 1)}>+</button>
          </div>
          <button className="flow-option on" disabled={!name.trim() || busy}>{T.addTitle}</button>
        </form>
      </section>
    </div>
  );
}
