// Built-in store directory (NCR), shown in the trip's store picker. It ships with the app so it works with no
// signal; a store is only saved on the phone (and later shared) once a shopper picks it.
// Data: © OpenStreetMap contributors, ODbL (public/stores-ncr.json).
import type { Branch } from './db';
import { distanceM, DUPLICATE_M, type GeoPoint } from './location';

export interface DirectoryStore {
  chain: string;
  name: string;
  lat: number;
  lng: number;
  city: string;
}

export interface DirectoryMatch {
  store: DirectoryStore;
  meters: number | null;
}

/** Stores farther than this aren't offered as "near you". */
export const DIRECTORY_NEAR_M = 2000;
export const NEARBY_LIMIT = 5;
export const SEARCH_LIMIT = 8;

type Row = [string, string, number, number, string];

/** Empty when the file can't be read; the picker then works as before. */
export async function loadDirectory(): Promise<DirectoryStore[]> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}stores-ncr.json`);
    if (!res.ok) return [];
    const data = (await res.json()) as { stores: Row[] };
    return data.stores.map(([chain, name, lat, lng, city]) => ({ chain, name, lat, lng, city }));
  } catch {
    return [];
  }
}

/** True when the phone already has this store: same chain and name, or same chain at the same spot. */
function saved(s: DirectoryStore, branches: Branch[]): boolean {
  return branches.some(
    (b) =>
      b.chain === s.chain &&
      (b.name.toLowerCase() === s.name.toLowerCase() ||
        (b.lat != null && b.lng != null && distanceM(s, { lat: b.lat, lng: b.lng }) <= DUPLICATE_M)),
  );
}

// Short and long spellings that shoppers mix up.
const LONG: Record<string, string> = { sta: 'santa', sto: 'santo', gen: 'general' };

const plain = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’&!-]/g, '')
    .replace(/\./g, ' ')
    .replace(/\b(sta|sto|gen)\b/g, (w) => LONG[w]);

/**
 * With a search: stores whose chain, name or city contain every word, nearest first.
 * Without one: the closest stores to the reading, or nothing when there is no reading.
 */
export function directoryMatches(dir: DirectoryStore[], branches: Branch[], pos: GeoPoint | null, query: string): DirectoryMatch[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length && !pos) return [];
  let list = dir;
  if (words.length) {
    list = list.filter((s) => {
      const text = plain(`${s.chain} ${s.name} ${s.city}`);
      return words.every((w) => text.includes(w));
    });
  }
  let found: DirectoryMatch[] = list.map((store) => ({ store, meters: pos ? distanceM(pos, store) : null }));
  if (!words.length) found = found.filter((m) => m.meters! <= DIRECTORY_NEAR_M);
  found.sort((a, b) => (a.meters ?? 0) - (b.meters ?? 0));
  const out: DirectoryMatch[] = [];
  const limit = words.length ? SEARCH_LIMIT : NEARBY_LIMIT;
  for (const m of found) {
    if (out.length === limit) break;
    if (!saved(m.store, branches)) out.push(m);
  }
  return out;
}
