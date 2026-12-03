import { useEffect, useState } from 'react';
import { S } from '../strings';
import { db, getSetting, setSetting } from '../lib/db';
import { PREVIEW_SPONSOR, BOOKED_SPONSORS, activeSponsor, localDay, shouldShowSponsor, type Sponsor } from '../lib/sponsor';
import { Icon } from '../components/Icon';
import { BottomNav, type MoreActions } from '../components/BottomNav';
import { TopBannerSlot, ADS_PREVIEW } from '../components/AdSlot';
import { SponsorPopup } from '../components/SponsorPopup';
import { Budget } from './Budget';
import { RecipesPanel } from './Recipes';
import { RECIPES_ON } from '../lib/recipes';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatPeso } from '../lib/money';
import { summarize } from '../lib/periods';

export type Tab = 'products' | 'recipes' | 'budget';

interface Props {
  activeTripId: number | null;
  /** Scan item: into the trip's barcode camera, starting a trip first if none is open. */
  onScan: () => void;
  /** Type it: the same, but straight to typing the item in. */
  onType: () => void;
  onSearch: () => void;
  /** The total card during a trip: back to the trip's list. */
  onTrip: () => void;
  onCart: () => void;
  onRecipe: (slug: string) => void;
  /** Opens the shopping list screen. */
  onList: () => void;
  more: Omit<MoreActions, 'onRecipes' | 'onBudget'>;
  /** Opens on this view (back from a recipe returns to Recipes). */
  initialTab?: Tab;
}

/** The screen the app opens to: the total, Scan item, search and the shopping list. Recipes and Budget open from More. */
export function Explore({ activeTripId, onScan, onType, onSearch, onTrip, onCart, onRecipe, onList, more, initialTab }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'products');
  const [sponsor, setSponsor] = useState<Sponsor | null>(null);

  // Launch popup: only when a sponsor is booked, once a day, never mid-trip. The dev app previews it with ?sponsor.
  useEffect(() => {
    const today = localDay(new Date());
    const preview = ADS_PREVIEW && new URLSearchParams(window.location.search).has('sponsor');
    const booked = preview ? PREVIEW_SPONSOR : activeSponsor(BOOKED_SPONSORS, today);
    if (!booked) return;
    getSetting('sponsorShownDay').then((last) => {
      const lastShownDay = preview ? null : (last ?? null);
      if (shouldShowSponsor({ sponsor: booked, tripActive: activeTripId != null, lastShownDay, today })) setSponsor(booked);
    });
  }, [activeTripId]);

  function closeSponsor() {
    setSponsor(null);
    void setSetting('sponsorShownDay', localDay(new Date()));
  }

  const view: Tab = tab === 'recipes' && !RECIPES_ON ? 'products' : tab;

  return (
    <main className="screen explore with-nav">
      <TopBannerSlot />

      <header className="soon-header">
        <img className="explore-logo" src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt={S.appName} />
        <h1>{view === 'products' ? S.appName : S.explore.tabs[view]}</h1>
        {view !== 'products' && (
          <button className="link home-back" onClick={() => setTab('products')}>
            {S.landing.back}
          </button>
        )}
      </header>

      <div className="explore-body">
        {view === 'products' ? (
          <>
            <TotalCard activeTripId={activeTripId} onTrip={onTrip} onCart={onCart} />
            <div className="snap-block">
              <button className="snap-circle" onClick={onScan}>
                <Icon name="scan" size={44} />
                <span>{S.landing.scan}</span>
              </button>
              <button className="btn secondary home-type" onClick={onType}>
                {S.landing.type}
              </button>
            </div>
            <button className="search-open" onClick={onSearch} aria-label={S.search.open}>
              <Icon name="search" size={22} stroke={2.5} />
              <span>{S.search.openHint}</span>
            </button>
            <ListCard onOpen={onList} />
          </>
        ) : view === 'budget' ? (
          <Budget />
        ) : (
          <RecipesPanel onOpen={onRecipe} />
        )}
      </div>

      <BottomNav
        current={view === 'products' ? 'explore' : 'more'}
        onExplore={() => setTab('products')}
        onCart={onCart}
        onRecipes={() => setTab('recipes')}
        onBudget={() => setTab('budget')}
        {...more}
      />

      {sponsor && <SponsorPopup sponsor={sponsor} onClose={closeSponsor} />}
    </main>
  );
}

/** One card: the trip in progress against its budget, or this month's spending between trips. */
function TotalCard({ activeTripId, onTrip, onCart }: { activeTripId: number | null; onTrip: () => void; onCart: () => void }) {
  const info = useLiveQuery(async () => {
    const [trips, items] = await Promise.all([db.trips.toArray(), db.items.toArray()]);
    const tally = (id: number) => items.filter((i) => i.tripId === id && !i.removed).reduce((n, i) => n + i.lineTotalCentavos, 0);
    const active = activeTripId ? trips.find((t) => t.id === activeTripId) : undefined;
    if (active) return { active: true, total: tally(active.id!), budget: active.budgetCentavos ?? null };
    const done = trips.filter((t) => t.endedAt).map((t) => ({ startedAt: t.startedAt, spentCentavos: t.receiptTotalCentavos ?? tally(t.id!) }));
    return { active: false, total: summarize(done, 'month', new Date()).total, budget: null };
  }, [activeTripId]);
  if (!info) return null;
  const { active, total, budget } = info;
  const over = budget != null && total > budget;
  return (
    <button className={`home-total ${over ? 'over' : ''}`} onClick={active ? onTrip : onCart}>
      <span className="home-total-label">{active ? S.landing.totalNow : S.landing.spentMonth}</span>
      <strong>{formatPeso(total)}</strong>
      {budget != null && budget > 0 && (
        <span className="home-total-bar" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (total / budget) * 100)}%` }} />
        </span>
      )}
      <span>
        {budget != null
          ? over
            ? S.landing.over(formatPeso(total - budget))
            : S.landing.left(formatPeso(budget - total), formatPeso(budget))
          : active
            ? S.landing.tripHint
            : S.landing.spentHint}
      </span>
    </button>
  );
}

/** The Current shopping list, or a way to make the first one. */
function ListCard({ onOpen }: { onOpen: () => void }) {
  const info = useLiveQuery(async () => {
    const list = (await db.shoppingLists.toArray()).find((l) => l.isCurrent);
    if (!list) return { name: null, left: 0, total: 0 };
    const lines = await db.listItems.where('listId').equals(list.id!).toArray();
    return { name: list.name, left: lines.filter((l) => !l.checkedAt && !l.onStock).length, total: lines.filter((l) => !l.onStock).length };
  }, []);
  if (!info) return null;
  return (
    <button className="list-card" onClick={onOpen}>
      <Icon name="cart" size={26} />
      <span>
        <strong>{info.name ?? S.lists.card}</strong>
        {info.name && <small>{S.lists.cardCount(info.left, info.total)}</small>}
      </span>
      <span className="list-card-go">{info.name ? S.lists.open : S.lists.cardMake}</span>
    </button>
  );
}
