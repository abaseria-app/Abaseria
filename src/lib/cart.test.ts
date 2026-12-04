import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { KID_NEWS, OUTBOX, noteBought, syncCart, type KidNews } from './cart';
import { db, type Item, type Trip } from './db';
import { readList } from './life';
import { addToCurrent, toggleLine } from './lists';

const trip = () => db.trips.add({ chain: 'SM', startedAt: '2026-12-04T01:00:00.000Z', endedAt: null, cancelledAt: null } as Trip);
const cart = (tripId: number, barcode: string) => db.items.add({ tripId, barcode, label: 'x', createdAt: '2026-12-04T01:05:00.000Z' } as Item);
const lines = () => db.listItems.toArray();

describe('list follows the cart', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    await addToCurrent({ label: 'Gatas', barcode: '4800016644818', source: 'search' });
    await addToCurrent({ label: 'Bigas', source: 'typed' });
  });
  it('turns a line green when its barcode is scanned, and red again when removed', async () => {
    const t = await trip();
    const item = await cart(t, '4800016644818');
    await syncCart();
    expect((await lines()).map((l) => !!l.checkedAt)).toEqual([true, false]);
    await db.items.update(item, { removed: true } as never);
    await syncCart();
    expect((await lines()).some((l) => l.checkedAt)).toBe(false);
  });
  it('leaves a line alone after the shopper unticks it', async () => {
    await cart(await trip(), '4800016644818');
    await syncCart();
    await toggleLine((await lines())[0].id!);
    await syncCart();
    expect((await lines())[0].checkedAt).toBeNull();
  });
  it('tells the asker once, only after the trip is finished', async () => {
    const [milk] = await lines();
    await db.listItems.update(milk.id!, { askIds: [7], kids: ['Bunso'] });
    const t = await trip();
    await cart(t, '4800016644818');
    await syncCart();
    await noteBought();
    expect(await readList(OUTBOX)).toEqual([]);
    await db.trips.update(t, { endedAt: '2026-12-04T02:00:00.000Z' });
    await Promise.all([noteBought(), noteBought()]);
    expect(await readList(OUTBOX)).toEqual([7]);
    expect((await readList<KidNews>(KID_NEWS)).map((n) => [n.kid, n.label])).toEqual([['Bunso', 'Gatas']]);
  });
  it('says nothing for a cancelled trip', async () => {
    const [milk] = await lines();
    await db.listItems.update(milk.id!, { askIds: [7] });
    const t = await trip();
    await cart(t, '4800016644818');
    await syncCart();
    await db.trips.update(t, { cancelledAt: '2026-12-04T01:30:00.000Z', endedAt: '2026-12-04T01:30:00.000Z' });
    await syncCart();
    await noteBought();
    expect((await lines())[0].checkedAt).toBeNull();
    expect(await readList(OUTBOX)).toEqual([]);
  });
});
