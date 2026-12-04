// The shopping list follows the cart: a list line turns green when the same barcode goes into the cart on a
// trip, and back to red if it's taken out. Lines without a barcode are ticked by hand (list plan D5: no
// guessing by name). When the trip is finished, whoever asked for a green line is told (see family.ts).
import { db, type Item } from './db';
import { changeList } from './life';
import { currentList } from './lists';
import { manilaDay } from './visits';

/** Request ids still to be marked bought in the account. */
export const OUTBOX = 'familyOutbox';
/** Things bought that a child asked for, for the parent to pass on. Phone only. */
export const KID_NEWS = 'kidNews';
export interface KidNews {
  id: string;
  kid: string;
  label: string;
  date: string;
}

const inCart = (i: Item) => !i.removed;

/** Brings list ticks in line with the cart. Safe to call any number of times. */
export async function syncCart(): Promise<void> {
  const list = await currentList();
  await db.transaction('rw', db.trips, db.items, db.listItems, async () => {
    // Take back ticks whose cart row is gone or whose trip was cancelled.
    for (const l of await db.listItems.filter((x) => !!x.checkedAt && x.tripItemId != null).toArray()) {
      const item = await db.items.get(l.tripItemId!);
      const trip = item && (await db.trips.get(item.tripId));
      if (!item || !inCart(item) || !trip || trip.cancelledAt) await db.listItems.update(l.id!, { checkedAt: null, tripId: null, tripItemId: null });
    }
    if (!list) return;
    const trips = await db.trips.filter((t) => !t.endedAt && !t.cancelledAt).toArray();
    for (const t of trips) {
      const items = (await db.items.where('tripId').equals(t.id!).toArray()).filter((i) => inCart(i) && i.barcode);
      for (const i of items) {
        const lines = await db.listItems.where('listId').equals(list.id!).toArray();
        // A cart row ticks one line once, so unticking by hand stays unticked.
        if (lines.some((l) => l.tripItemId === i.id)) continue;
        const open = lines.find((l) => !l.checkedAt && !l.onStock && l.barcode === i.barcode);
        if (open) await db.listItems.update(open.id!, { checkedAt: i.createdAt, tripId: t.id!, tripItemId: i.id! });
      }
    }
  });
}

/** After a finished trip, queues the news for everyone who asked for something that turned green on it. */
export async function noteBought(): Promise<void> {
  const trips = await db.trips.filter((t) => !!t.endedAt && !t.cancelledAt).toArray();
  if (!trips.length) return;
  const asked = await db.listItems.filter((l) => !!l.checkedAt && !l.toldAt && !!(l.askIds?.length || l.kids?.length)).toArray();
  for (const l of asked) {
    // Ticked by the cart: that trip. Ticked by hand: during a trip that has since finished.
    const bought = trips.some((t) => (l.tripId != null ? t.id === l.tripId : l.checkedAt! >= t.startedAt && l.checkedAt! <= t.endedAt!));
    if (!bought) continue;
    // Claim the line first so two runs can't both send it.
    const claimed = await db.listItems.where('id').equals(l.id!).filter((x) => !x.toldAt).modify({ toldAt: new Date().toISOString() });
    if (!claimed) continue;
    if (l.askIds?.length) await changeList<number>(OUTBOX, (q) => [...new Set([...q, ...l.askIds!])]);
    if (l.kids?.length) {
      await changeList<KidNews>(KID_NEWS, (n) => [...n, ...l.kids!.map((kid) => ({ id: `${l.id}-${kid}`, kid, label: l.label, date: manilaDay() }))].slice(-30));
    }
  }
}

export const dropKidNews = (id: string) => changeList<KidNews>(KID_NEWS, (n) => n.filter((x) => x.id !== id));
