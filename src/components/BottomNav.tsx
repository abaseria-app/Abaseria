import { useEffect, useState } from 'react';
import { S } from '../strings';
import { Icon } from './Icon';
import { RECIPES_ON } from '../lib/recipes';

export type NavTab = 'explore' | 'cart' | 'more';

export interface MoreActions {
  onRecipes: () => void;
  onBudget: () => void;
  onPantry: () => void;
  onProfile: () => void;
  onCommunity: () => void;
  onLife: () => void;
  onGames: () => void;
  onFamily: () => void;
  onFeedback: () => void;
}

interface Props extends MoreActions {
  current: NavTab;
  onExplore: () => void;
  onCart: () => void;
}

/** The bar pinned to the bottom: Home, Cart and More. More opens everything else. */
export function BottomNav({ current, onExplore, onCart, onRecipes, onBudget, onPantry, onProfile, onCommunity, onLife, onGames, onFamily, onFeedback }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const tab = (id: NavTab, label: string, icon: 'home' | 'cart' | 'more', go: () => void) => {
    const on = open ? id === 'more' : current === id;
    return (
      <button className={`nav-item ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} aria-expanded={id === 'more' ? open : undefined} onClick={go}>
        <Icon name={icon} />
        <span>{label}</span>
      </button>
    );
  };

  const row = (label: string, go: () => void, soon = false) => (
    <button
      className="more-row"
      onClick={() => {
        setOpen(false);
        go();
      }}
    >
      <span>{label}</span>
      {soon && <span className="soon-pill">{S.soon.badge}</span>}
    </button>
  );

  return (
    <>
      {open && (
        <section className="more-sheet" aria-label={S.nav.more}>
          <div className="more-list">
            <div className="more-top">
              <h2>{S.nav.more}</h2>
              <button className="btn secondary" onClick={() => setOpen(false)}>
                {S.nav.close}
              </button>
            </div>
            {RECIPES_ON && row(S.explore.tabs.recipes, onRecipes)}
            {row(S.explore.tabs.budget, onBudget)}
            {row(S.nav.pantry, onPantry)}
            {row(S.nav.family, onFamily)}
            {row(S.nav.life, onLife)}
            {row(S.nav.games, onGames)}
            {row(S.nav.profile, onProfile)}
            {row(S.nav.community, onCommunity, true)}
            {row(S.nav.feedback, onFeedback)}
          </div>
        </section>
      )}
      <nav className="bottom-nav" aria-label={S.nav.label}>
        {tab('explore', S.nav.home, 'home', () => {
          setOpen(false);
          onExplore();
        })}
        {tab('cart', S.nav.cart, 'cart', () => {
          setOpen(false);
          onCart();
        })}
        {tab('more', S.nav.more, 'more', () => setOpen((o) => !o))}
      </nav>
    </>
  );
}
