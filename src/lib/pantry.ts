// The home Pantry (Dec 4, 2026). Items arrive from trips where the shopper tapped "Add all", or are added by hand.
// Everything stays on this phone.

import { db, storeName, type Item, type PantryItem, type Trip } from './db';
import { categoryOf, type CategoryId } from './categories';

export type ShelfId = 'bigas' | 'delata' | 'kape' | 'ref' | 'sabon';

/** Five shelves instead of 16 categories. The stored category doesn't change. */
export const SHELVES: Array<{ id: ShelfId; categories: CategoryId[] }> = [
  { id: 'bigas', categories: ['pantry staples', 'cooking essentials & condiments', 'baking and desserts'] },
  { id: 'delata', categories: ['canned & preserved food'] },
  { id: 'kape', categories: ['beverages', 'snacks, candies & sweets', 'bread & bakery'] },
  { id: 'ref', categories: ['meat, poultry & seafood', 'dairy & eggs', 'fruits & vegetables', 'frozen & ready-to-eat food'] },
  { id: 'sabon', categories: ['household & cleaning supplies', 'personal care & hygiene', 'health & wellness', 'baby & kids', 'pet supplies', 'other'] },
];

export const shelfOf = (category: CategoryId): ShelfId => SHELVES.find((s) => s.categories.includes(category))?.id ?? 'sabon';

export type CanType = 'sardines' | 'tuna' | 'meat' | 'veg' | 'fruit' | 'milk' | 'other';

const CAN_TYPES: Array<[CanType, RegExp]> = [
  ['sardines', /sardin|mackerel/],
  ['tuna', /tuna/],
  ['veg', /pork\s*(&|and|n)\s*beans|beans|mushroom|\bcorn\b|\bpeas\b|vegetable/],
  ['meat', /corned|meat|beef|luncheon|sausage|spam|pork|chicken|liver|\bham\b/],
  ['fruit', /pineapple|fruit|peach|lychee|mango/],
  ['milk', /milk|evap|condensed|sauce|paste|cream/],
];

/** What kind of can it is, guessed from the name, for the filters on the De lata shelf. */
export function canType(name: string): CanType {
  const n = name.toLowerCase();
  return CAN_TYPES.find(([, re]) => re.test(n))?.[0] ?? 'other';
}

export type Level = 'ubos' | 'konti' | 'marami';
/** 0 is Ubos, 1 or 2 is Konti, 3 or more is Marami. */
export const levelOf = (count: number): Level => (count <= 0 ? 'ubos' : count <= 2 ? 'konti' : 'marami');

export const MAX_COUNT = 999;
export const pantryKey = (p: { barcode?: string | null; name: string }) => (p.barcode ? `b:${p.barcode}` : `n:${p.name.trim().toLowerCase()}`);

/** Packs a trip line adds. Something bought by weight counts as one. */
export const packsOf = (i: Pick<Item, 'quantity' | 'weightGrams'>) => (i.weightGrams ? 1 : Math.max(1, Math.round(i.quantity)));

async function put(p: Omit<PantryItem, 'id' | 'key'>): Promise<number> {
  const key = pantryKey(p);
  const old = await db.pantry.where('key').equals(key).first();
  if (!old) return db.pantry.add({ ...p, key, count: Math.min(MAX_COUNT, p.count) });
  const newer = p.lastBoughtAt != null && p.lastBoughtAt >= (old.lastBoughtAt ?? '');
  await db.pantry.update(old.id!, {
    count: Math.min(MAX_COUNT, old.count + p.count),
    image: old.image ?? p.image,
    ...(newer ? { lastBoughtAt: p.lastBoughtAt, store: p.store, priceCentavos: p.priceCentavos } : {}),
  });
  return old.id!;
}

const waiting = (t: Trip) => t.pantryAdd === true && !!t.endedAt && !t.cancelledAt && !t.pantryAddedAt;

/** Counts every "Add all" trip that isn't in the Pantry yet. Safe to call any number of times. */
export async function syncPantry(): Promise<void> {
  await db.transaction('rw', db.trips, db.items, db.pantry, async () => {
    const trips = (await db.trips.toArray()).filter(waiting).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    for (const t of trips) {
      const items = (await db.items.where('tripId').equals(t.id!).toArray()).filter((i) => !i.removed);
      for (const i of items) {
        await put({
          barcode: i.barcode ?? null,
          name: i.label,
          category: categoryOf(i),
          image: i.thumb ?? null,
          count: packsOf(i),
          lastBoughtAt: t.startedAt,
          store: storeName(t),
          priceCentavos: i.unitPriceCentavos,
        });
      }
      await db.trips.update(t.id!, { pantryAddedAt: new Date().toISOString() });
    }
  });
}

/** Adding by hand: this many packs, on top of any already there. Returns its id. */
export const addByHand = (p: { barcode: string | null; name: string; category: CategoryId; image: string | null }, count = 1) =>
  put({ ...p, count: Math.max(1, count), lastBoughtAt: null, store: null, priceCentavos: null });

export const setCount = (id: number, count: number) => db.pantry.update(id, { count: Math.max(0, Math.min(MAX_COUNT, count)) });
export const setCategory = (id: number, category: CategoryId) => db.pantry.update(id, { category });
export const removeFromPantry = (id: number) => db.pantry.delete(id);
