import Dexie, { type Table } from 'dexie';
import type { PriceType } from './money';
import type { CategoryId, LegacyCategoryId } from './categories';
import type { BudgetAccount, BudgetEntry } from './budget';
import type { BudgetBill, BudgetExpense, BudgetGoal, BudgetIncome, BudgetMonth, BudgetPhoto } from './budget';
import type { ListItem, ShoppingList } from './lists';

export const STORE_CHAINS = [
  '7-Eleven',
  'Alfamart',
  "Uncle John's",
  'Puregold',
  'SM Supermarket',
  'SM Hypermarket',
  'Savemore',
  'Robinsons Supermarket',
  'Walter Mart',
  'Shopwise',
  'S&R',
  'Landers',
  'Lawson',
  'Robinsons Easymart',
  'Puremart',
  'The Marketplace',
  'Super8',
  'FamilyMart',
  'Merrymart',
  'DALI',
  'O!Save',
  'AllDay',
  'Palengke (wet market)',
  'Sari-sari store',
  'Other',
] as const;

/**
 * One physical store. `uuid` is made on the phone and becomes the row id in the shared database,
 * so a branch added in a basement with no signal keeps the same id after it uploads.
 * lat/lng are the store's position (from the phone that added it), never a shopper's.
 */
export interface Branch {
  id?: number;
  uuid: string;
  chain: string;
  /** Branch name as people say it: "Imus Anabu", "SM City Bacoor". For chain 'Other' this is the store's name. */
  name: string;
  lat: number | null;
  lng: number | null;
  createdAt: string;
  /**
   * This store's id in the shared database, once known. Usually the same as `uuid`; different when another
   * phone added the same store first.
   */
  remoteId?: string | null;
}

export interface Trip {
  id?: number;
  chain: string;
  customStore: string | null;
  /** Missing on trips started before branches existed. */
  branchUuid?: string | null;
  budgetCentavos: number | null;
  testerId: string | null;
  /** 1 = this tester's first trip on this phone, 2 = second, and so on. */
  tripIndex: number;
  /** True when someone was there and asked the shopper to use the app this trip. */
  prompted: boolean;
  startedAt: string;
  endedAt: string | null;
  /** Set when the shopper cancels the trip. Its items don't count toward spending, tests or remembered prices. */
  cancelledAt?: string | null;
  receiptMatched: boolean | null;
  receiptTotalCentavos: number | null;
  receiptItemCount: number | null;
  /** The Budget account this trip was paid from, and how much was taken. Missing or null: nothing was deducted. */
  paidFrom?: number | null;
  paidCentavos?: number | null;
  /** The shopper's answer to "Add all items to your Pantry?" at the end of the trip. Pantry reads it once it's built. */
  pantryAdd?: boolean | null;
  /** When this trip's items were counted into the Pantry, so they're never counted twice. */
  pantryAddedAt?: string | null;
  /** When this trip's prices were shared (or the trip was looked at and had nothing to share). */
  sharedAt?: string | null;
}

/**
 * tag: price read from the shelf tag and accepted. tag+typed: read, then corrected. typed: typed in.
 * recall: price filled in from this barcode's last price at this branch and accepted without changes.
 * shared: price filled in from another shopper's latest price at this branch and accepted without changes.
 */
export type CaptureMethod = 'tag' | 'tag+typed' | 'typed' | 'recall' | 'shared';

/**
 * One row per item on a trip. The price fields are what was seen on the shelf at that store and time,
 * which later versions turn into price history.
 */
export interface Item {
  id?: number;
  tripId: number;
  /** Product barcode from the package. Missing for items logged by tag or typing only. */
  barcode?: string | null;
  /** The product's reference image, shrunk and kept on the phone so the list shows it offline. Not in CSV exports. */
  thumb?: string | null;
  label: string;
  priceType: PriceType;
  unitPriceCentavos: number;
  bundleQty: number | null;
  bundlePriceCentavos: number | null;
  isPromo: boolean;
  quantity: number;
  /** Per-kilo items only: amount bought in grams. unitPriceCentavos is then the price per kilo. */
  weightGrams?: number | null;
  lineTotalCentavos: number;
  /**
   * Missing on items saved before categories existed, and one of the 8 old ids on items saved before Nov 11 2026.
   * Read it through categoryOf(), which maps both to today's categories.
   */
  category?: CategoryId | LegacyCategoryId | null;
  captureMethod: CaptureMethod;
  removed: boolean;
  createdAt: string;
  /** Made just before this item's price is first uploaded; the shared database ignores a second upload with the same id. */
  shareId?: string | null;
  /**
   * Pack size the shopper entered for a product nobody had named, e.g. "250ml" or "4x113g" (see size.ts).
   * Goes into the new product row when the trip is shared. Not indexed, so no database version change.
   */
  size?: string | null;
  /** Promo only: the price before the promo, same terms as unitPriceCentavos (per piece or per kilo). */
  regularPriceCentavos?: number | null;
  /** Promo only: what the deal is, e.g. "free shaker". */
  promoNote?: string | null;
  /** New products only (go into the product row when shared): brand as printed, kind, and a bundle's contents. */
  brand?: string | null;
  kind?: ProductKind | null;
  contents?: string | null;
}

/** 'single' one item; 'multipack' several of the same under one barcode; 'bundle' different items under one barcode. */
export type ProductKind = 'single' | 'multipack' | 'bundle';

/** A photo of a trip's register receipt. Kept on the phone only, and deleted after 90 days (tripReceipts.ts). */
export interface TripReceipt {
  tripId: number;
  blob: Blob;
  takenAt: string;
}

/** One product in the home pantry. Kept on the phone only. */
export interface PantryItem {
  id?: number;
  /** Same product (barcode) or, without one, same name. */
  key: string;
  barcode: string | null;
  name: string;
  category: CategoryId;
  /** A small picture kept on the phone, or the shared image's web address. */
  image: string | null;
  count: number;
  lastBoughtAt: string | null;
  store: string | null;
  priceCentavos: number | null;
  /** True: judged by how full the open one is (soy sauce, rice). False: counted in pieces. Unset: guessed from the name. */
  byLevel?: boolean;
  /** How full the open one is, for byLevel items. */
  fill?: 'marami' | 'konti' | 'ubos';
}

export interface AppEvent {
  id?: number;
  tripId: number | null;
  type: string;
  payload: string;
  createdAt: string;
}

export interface Setting {
  key: string;
  value: string;
}

/**
 * The live app and the dev app (/dev/) share one web address, so they'd share phone storage too.
 * Each build gets its own name so the two never touch each other's trips.
 */
export const DB_NAME = import.meta.env.MODE === 'production' ? 'abaseria' : 'abaseria-dev';

/**
 * Nov 6, 2026: the app was renamed from the misspelled "Abeseria". Trips saved under the old name
 * on the phone are dropped (Brad's call); everything already uploaded stays in Supabase.
 * Each build only removes its own old copy, so the dev app never wipes the live app's storage.
 */
const OLD_DB_NAME = import.meta.env.MODE === 'production' ? 'abeseria' : 'abeseria-dev';
Dexie.delete(OLD_DB_NAME).catch(() => {});

class AbaseriaDB extends Dexie {
  trips!: Table<Trip, number>;
  items!: Table<Item, number>;
  events!: Table<AppEvent, number>;
  settings!: Table<Setting, string>;
  branches!: Table<Branch, number>;
  budgetExpenses!: Table<BudgetExpense, number>;
  budgetIncome!: Table<BudgetIncome, number>;
  budgetBills!: Table<BudgetBill, number>;
  budgetGoals!: Table<BudgetGoal, number>;
  budgetMonths!: Table<BudgetMonth, string>;
  budgetPhotos!: Table<BudgetPhoto, number>;
  shoppingLists!: Table<ShoppingList, number>;
  listItems!: Table<ListItem, number>;
  tripReceipts!: Table<TripReceipt, number>;
  pantry!: Table<PantryItem, number>;
  budgetAccounts!: Table<BudgetAccount, number>;
  budgetEntries!: Table<BudgetEntry, number>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      trips: '++id, testerId, startedAt, endedAt',
      items: '++id, tripId, label, createdAt',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
    });
    // v2: branches. Existing trips, items and events are kept as they are.
    this.version(2).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
    });
    // v3: items are findable by barcode.
    this.version(3).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
    });
    // v4 (Nov 18, 2026): the household budget on the Budget tab. New tables only; trips and items are untouched.
    this.version(4).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
      budgetExpenses: '++id, date, billId',
      budgetIncome: '++id, date',
      budgetBills: '++id',
      budgetGoals: '++id',
      budgetMonths: 'month',
      budgetPhotos: '++id',
    });
    // v5 (Nov 20, 2026): shopping lists (plan: Abaseria_Shopping_List_Plan.md, steps L1, L2, L9). New tables only.
    this.version(5).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
      budgetExpenses: '++id, date, billId',
      budgetIncome: '++id, date',
      budgetBills: '++id',
      budgetGoals: '++id',
      budgetMonths: 'month',
      budgetPhotos: '++id',
      shoppingLists: '++id, &uuid',
      listItems: '++id, listId',
    });
    // v6 (Dec 3, 2026): receipt photos for shopping trips. New table only.
    this.version(6).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
      budgetExpenses: '++id, date, billId',
      budgetIncome: '++id, date',
      budgetBills: '++id',
      budgetGoals: '++id',
      budgetMonths: 'month',
      budgetPhotos: '++id',
      shoppingLists: '++id, &uuid',
      listItems: '++id, listId',
      tripReceipts: 'tripId, takenAt',
    });
    // v7 (Dec 4, 2026): the Pantry. New table only.
    this.version(7).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
      budgetExpenses: '++id, date, billId',
      budgetIncome: '++id, date',
      budgetBills: '++id',
      budgetGoals: '++id',
      budgetMonths: 'month',
      budgetPhotos: '++id',
      shoppingLists: '++id, &uuid',
      listItems: '++id, listId',
      tripReceipts: 'tripId, takenAt',
      pantry: '++id, &key',
    });
    // v8 (Dec 4, 2026): household plan accounts (cash, bank, e-wallet, card). New table only.
    this.version(8).stores({
      trips: '++id, testerId, startedAt, endedAt, branchUuid',
      items: '++id, tripId, label, createdAt, barcode',
      events: '++id, tripId, type, createdAt',
      settings: 'key',
      branches: '++id, &uuid, chain',
      budgetExpenses: '++id, date, billId',
      budgetIncome: '++id, date',
      budgetBills: '++id',
      budgetGoals: '++id',
      budgetMonths: 'month',
      budgetPhotos: '++id',
      shoppingLists: '++id, &uuid',
      listItems: '++id, listId',
      tripReceipts: 'tripId, takenAt',
      pantry: '++id, &key',
      budgetAccounts: '++id',
    });
    // Ministop is now Uncle John's: rename saved stores and trips so one shop isn't listed twice.
    this.version(9).upgrade(async (tx) => {
      for (const table of ['branches', 'trips']) {
        await tx.table(table).toCollection().modify((row: { chain?: string }) => {
          if (row.chain === 'Ministop') row.chain = "Uncle John's";
        });
      }
    });
    // v10 (Dec 28, 2026): debit, credit and balance records for money accounts. New table only.
    this.version(10).stores({ budgetEntries: '++id, accountId' });
  }
}

export interface Recall {
  /** The most recent item with this barcode: at this branch when there is one, otherwise anywhere. */
  item: Item;
  /** True when `item` was logged at the branch being shopped now, so its price applies here. */
  sameBranch: boolean;
  /** True when the price came from other shoppers through the shared database, not from this phone. */
  shared?: boolean;
  /** Where `item` was logged, for "Last ₱25.00 at SM Center Imus". Missing on shared recalls. */
  storeLabel?: string;
}

/** What this phone already knows about a barcode. Works offline; the shared database comes later. */
export async function recallBarcode(code: string, branchUuid: string | null | undefined): Promise<Recall | null> {
  const found = (await db.items.where('barcode').equals(code).toArray()).filter((i) => !i.removed);
  if (!found.length) return null;
  const trips = new Map(
    (await db.trips.bulkGet([...new Set(found.map((r) => r.tripId))])).flatMap((t) => (t && !t.cancelledAt ? [[t.id!, t] as const] : [])),
  );
  // Items from cancelled trips (test scans at home, wrong store) don't count.
  const rows = found.filter((r) => trips.has(r.tripId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!rows.length) return null;
  if (branchUuid) {
    const hit = rows.find((r) => trips.get(r.tripId)?.branchUuid === branchUuid);
    if (hit) return { item: hit, sameBranch: true, storeLabel: storeName(trips.get(hit.tripId)!) };
  }
  return { item: rows[0], sameBranch: false, storeLabel: storeName(trips.get(rows[0].tripId)!) };
}

/** RFC 4122 v4. crypto.randomUUID only exists on HTTPS, and the dev server runs over plain Wi-Fi HTTP. */
export function newUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function branchLabel(b: Pick<Branch, 'chain' | 'name'>): string {
  return b.chain === 'Other' ? b.name : `${b.chain} ${b.name}`;
}

/** All branches, most recently shopped first; never-used ones after, newest added first. */
export async function branchesByRecent(): Promise<Branch[]> {
  const [branches, trips] = await Promise.all([db.branches.toArray(), db.trips.toArray()]);
  const lastUsed = new Map<string, string>();
  for (const t of trips) {
    if (t.branchUuid && t.startedAt > (lastUsed.get(t.branchUuid) ?? '')) lastUsed.set(t.branchUuid, t.startedAt);
  }
  const key = (b: Branch) => lastUsed.get(b.uuid) ?? '';
  return branches.sort((a, b) => key(b).localeCompare(key(a)) || b.createdAt.localeCompare(a.createdAt));
}

export const db = new AbaseriaDB();

export async function getSetting(key: string): Promise<string | null> {
  return (await db.settings.get(key))?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.settings.put({ key, value });
}

/**
 * Display name for a trip's store. Trips with a branch store it in customStore too (as the branch name),
 * so this works without a branches lookup and old exports keep the same column.
 */
export function storeName(trip: Pick<Trip, 'chain' | 'customStore' | 'branchUuid'>): string {
  if (trip.branchUuid && trip.customStore) return branchLabel({ chain: trip.chain, name: trip.customStore });
  return trip.chain === 'Other' && trip.customStore ? trip.customStore : trip.chain;
}

/** Recent item names, most recent first, for one-tap chips. */
export async function recentLabels(limit = 8): Promise<string[]> {
  const rows = await db.items.orderBy('createdAt').reverse().limit(200).toArray();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    const key = r.label.toLowerCase();
    if (r.removed || seen.has(key) || /^item •/i.test(r.label)) continue;
    seen.add(key);
    out.push(r.label);
    if (out.length >= limit) break;
  }
  return out;
}

/** Ask the browser not to evict our data when the phone runs low on storage. */
export async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported; data still saves, it's just evictable */
  }
}
