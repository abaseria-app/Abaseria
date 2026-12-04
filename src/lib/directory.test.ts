import raw from '../../public/stores-ncr.json?raw';
import { describe, expect, it } from 'vitest';
import { directoryMatches, NEARBY_LIMIT, type DirectoryStore } from './directory';
import { STORE_CHAINS, type Branch } from './db';

const file = JSON.parse(raw) as { stores: [string, string, number, number, string][] };
const dir: DirectoryStore[] = file.stores.map(([chain, name, lat, lng, city]) => ({ chain, name, lat, lng, city }));

describe('NCR store directory', () => {
  it('only holds rows the database accepts, under chains the app offers', () => {
    expect(dir.length).toBeGreaterThan(1000);
    const seen = new Set<string>();
    for (const s of dir) {
      expect(STORE_CHAINS).toContain(s.chain);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.name.length).toBeLessThanOrEqual(80);
      expect(s.lat).toBeGreaterThan(14);
      expect(s.lat).toBeLessThan(15);
      expect(s.lng).toBeGreaterThan(120.8);
      expect(s.lng).toBeLessThan(121.3);
      const key = `${s.chain}|${s.name}`.toLowerCase();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
  it('offers the closest stores, and nothing without a reading or a search', () => {
    const s = dir[0];
    const near = directoryMatches(dir, [], s, '');
    expect(near[0].store).toBe(s);
    expect(near.length).toBeLessThanOrEqual(NEARBY_LIMIT);
    expect(directoryMatches(dir, [], null, '')).toEqual([]);
  });
  it('finds Sta. and Santa either way', () => {
    for (const q of ['SM Sta Mesa', 'sm sta. mesa', 'SM Santa Mesa']) {
      expect(directoryMatches(dir, [], null, q).map((m) => `${m.store.chain} ${m.store.name}`)).toContain('SM Supermarket City Sta. Mesa');
    }
  });
  it('searches by words and hides stores already saved', () => {
    const s = dir.find((d) => d.chain === "Uncle John's")!;
    const found = directoryMatches(dir, [], null, `uncle johns ${s.name}`);
    expect(found.map((m) => m.store)).toContain(s);
    const mine: Branch = { uuid: 'a', chain: s.chain, name: s.name, lat: null, lng: null, createdAt: '' };
    expect(directoryMatches(dir, [mine], null, `uncle johns ${s.name}`).map((m) => m.store)).not.toContain(s);
  });
});
