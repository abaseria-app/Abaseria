import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { KID_KEYS, acceptWish, addKid, addWish, applyStock, cleanEmail, cleanQuantity, removeKid, snapshot, type Wish } from './family';
import { readList } from './life';
import { addToCurrent } from './lists';
import { addByHand } from './pantry';

describe('family', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  it('checks emails and amounts', () => {
    expect(cleanEmail('  Lola@Gmail.com ')).toBe('lola@gmail.com');
    expect(cleanEmail('lola@gmail')).toBeNull();
    expect([cleanQuantity(0), cleanQuantity(500), cleanQuantity(2.4)]).toEqual([1, 99, 2]);
  });
  it('shares names, amounts and stock levels only', async () => {
    await addToCurrent({ label: 'Toyo', quantity: 2, note: 'secret note', source: 'typed' });
    await addByHand({ barcode: null, name: 'Sardinas', category: 'canned & preserved food', image: null, priceCentavos: 2500 }, 5);
    const s = await snapshot();
    expect(s.list).toEqual([{ label: 'Toyo', quantity: 2, grams: null, done: false }]);
    expect(s.pantry).toEqual([{ key: 'n:sardinas', name: 'Sardinas', level: 'marami' }]);
  });
  it('marks the pantry when someone reports it', async () => {
    await addByHand({ barcode: null, name: 'Sardinas', category: 'canned & preserved food', image: null }, 5);
    expect(await applyStock({ kind: 'konti', pantry_key: 'n:sardinas' })).toBe(true);
    expect((await snapshot()).pantry[0].level).toBe('konti');
    await applyStock({ kind: 'ubos', pantry_key: 'n:sardinas' });
    expect((await snapshot()).pantry[0].level).toBe('ubos');
    expect(await applyStock({ kind: 'ubos', pantry_key: 'n:wala' })).toBe(false);
  });
  it('adds a kid’s wish once, and forgets a removed kid', async () => {
    await addKid('Bunso');
    await addWish('Bunso', 'Chocolate milk');
    const [w] = await readList<Wish>(KID_KEYS.wishes);
    await Promise.all([acceptWish(w), acceptWish(w)]);
    expect((await db.listItems.toArray()).map((l) => [l.label, l.quantity, l.kids])).toEqual([['Chocolate milk', 1, ['Bunso']]]);
    await addWish('Bunso', 'Candy');
    await removeKid('Bunso');
    expect(await readList(KID_KEYS.wishes)).toEqual([]);
  });
});
