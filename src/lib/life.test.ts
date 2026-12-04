import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { basketScore, best, choices, deck, priced } from './games';
import { HEALTH_DAYS, LIFE_KEYS, addDream, ofTheDay, shiftDay, tickHealth, toggleActivity, type Activity, type HealthRun, dreamToGoal, nextAudit, readList, streak, type Dream } from './life';
import type { CatalogItem } from './search';

describe('my life', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  it('makes one goal per dream, even when tapped twice', async () => {
    await addDream(' See Boracay ', 1500000, null);
    const [d] = await readList<Dream>(LIFE_KEYS.dreams);
    await Promise.all([dreamToGoal(d), dreamToGoal(d)]);
    expect((await db.budgetGoals.toArray()).map((g) => [g.name, g.targetCentavos])).toEqual([['See Boracay', 1500000]]);
  });
  it('counts a health win on the seventh day, and takes it back if unticked', async () => {
    for (let i = 0; i < HEALTH_DAYS; i++) await tickHealth('walk', shiftDay('2026-12-01', i));
    await tickHealth('walk', '2026-12-20');
    let [r] = await readList<HealthRun>(LIFE_KEYS.health);
    expect([r.days.length, r.wins]).toEqual([7, 1]);
    await tickHealth('walk', '2026-12-07');
    [r] = await readList<HealthRun>(LIFE_KEYS.health);
    expect([r.days.length, r.wins]).toEqual([6, 0]);
  });
  it('records an activity once a day and undoes it', async () => {
    await toggleActivity('family', 'park', '2026-12-04');
    await toggleActivity('family', 'park', '2026-12-05');
    await toggleActivity('family', 'park', '2026-12-04');
    expect((await readList<Activity>(LIFE_KEYS.activities)).map((a) => a.date)).toEqual(['2026-12-05']);
  });
  it('changes the verse each day', () => {
    expect(ofTheDay([1, 2, 3], '2026-12-04')).not.toBe(ofTheDay([1, 2, 3], '2026-12-05'));
  });
  it('counts streaks', () => {
    expect(streak(['2026-12-02', '2026-12-03'], '2026-12-04')).toBe(2);
    expect(streak(['2026-12-02'], '2026-12-04')).toBe(0);
    expect(streak(['2026-11-30', '2026-12-01'], '2026-12-01')).toBe(2);
  });
  it('sets the next audit three months on', () => {
    expect(nextAudit('2026-12-04')).toBe('2027-03-04');
    expect(nextAudit('2026-11-30')).toBe('2027-02-28');
  });
});

describe('games', () => {
  const item = (n: number, extra: Partial<CatalogItem> = {}) => ({ key: `${n}`, barcode: `${n}`, name: `P${n}`, size: null, category: 'other', image: `i${n}`, prices: [], srpCentavos: 1000, ...extra }) as CatalogItem;
  it('gives three different prices with the right one in it', () => {
    for (const c of [100, 150, 2500, 99900]) {
      const out = choices(c);
      expect(new Set(out).size).toBe(3);
      expect(out).toContain(c);
    }
  });
  it('skips products with no price and marks estimates', () => {
    expect(priced([item(1), item(2, { srpCentavos: null })]).map((p) => [p.key, p.seen])).toEqual([['1', null]]);
  });
  it('leaves per-kilo prices out', () => {
    const kilo = { storeKey: 's', storeLabel: 'S', seenOn: '2026-12-01', priceType: 'perkg', unitPriceCentavos: 30000, bundleQty: null, bundlePriceCentavos: null, isPromo: false, source: 'phone' };
    expect(priced([item(1, { srpCentavos: null, prices: [kilo as never] })])).toEqual([]);
  });
  it('scores baskets and keeps the best', () => {
    expect([basketScore(50000), basketScore(25000), basketScore(50001)]).toEqual([100, 50, 0]);
    expect(best({ tugma: 9, presyo: 4 }, 'tugma', 12).tugma).toBe(9);
    expect(best({ presyo: 4 }, 'presyo', 7).presyo).toBe(7);
  });
  it('deals six pairs, or nothing without enough photos', () => {
    expect(deck([1, 2, 3, 4, 5].map((n) => item(n)))).toBeNull();
    expect(deck([1, 2, 3, 4, 5, 6, 7].map((n) => item(n)))).toHaveLength(12);
  });
});
