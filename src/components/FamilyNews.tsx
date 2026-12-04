// Keeps the list in step with the cart, sends family news, and shows a member the news that something they
// asked for was bought. There are no push notifications: it appears the next time they use the app.
import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { noteBought, syncCart } from '../lib/cart';
import { db } from '../lib/db';
import { markSeen, publish, unseenBought, type Ask } from '../lib/family';
import { S } from '../strings';

export function FamilyNews({ screen }: { screen: string }) {
  const [news, setNews] = useState<Ask[]>([]);

  useEffect(() => {
    let timer: number | undefined;
    const sub = liveQuery(() => Promise.all([db.trips.toArray(), db.items.toArray(), db.listItems.toArray()])).subscribe({
      next: () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void syncCart().then(noteBought).then(publish).catch(() => {}), 800);
      },
    });
    return () => { window.clearTimeout(timer); sub.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (screen === 'loading' || screen === 'login') return;
    let live = true;
    void publish();
    // Not while shopping: nothing should cover the running total.
    if (screen === 'explore' || screen === 'home') void unseenBought().then((n) => live && setNews(n));
    return () => { live = false; };
  }, [screen]);

  if (!news.length || (screen !== 'explore' && screen !== 'home')) return null;
  return (
    <div className="family-news" role="status">
      {news.map((a) => <p key={a.id}>{S.family.bought(a.label)}</p>)}
      <button className="btn primary wide" onClick={() => { void markSeen(news.map((a) => a.id)); setNews([]); }}>{S.family.ok}</button>
    </div>
  );
}
