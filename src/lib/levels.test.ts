import { describe, expect, it } from 'vitest';
import type { Priced } from './games';
import { LEVELS, bestBasket, kasyaCards, kasyaLevel, levelChoices, parseProgress, pass, presyoLevel, totalPoints, tugmaLevel } from './levels';
import { aheadOf } from './standing';

const all = Array.from({ length: LEVELS }, (_, i) => i + 1);
const shelf: Priced[] = Array.from({ length: 80 }, (_, i) => ({ key: String(i), name: `P${i}`, image: null, centavos: 800 + ((i * 937) % 14000), seen: null }));

describe('game levels', () => {
  it('never gets easier as the level goes up', () => {
    for (const n of all.slice(1)) {
      expect(presyoLevel(n).gap).toBeLessThan(presyoLevel(n - 1).gap);
      expect(presyoLevel(n).questions).toBeGreaterThanOrEqual(presyoLevel(n - 1).questions);
      expect(kasyaLevel(n).target).toBeGreaterThanOrEqual(kasyaLevel(n - 1).target);
      expect(tugmaLevel(n).pairs).toBeGreaterThanOrEqual(tugmaLevel(n - 1).pairs);
    }
    expect(tugmaLevel(1)).toMatchObject({ pairs: 3, maxTries: 9 });
    expect(tugmaLevel(100)).toMatchObject({ pairs: 10, maxTries: 20 });
    expect([presyoLevel(21).seconds, presyoLevel(100).seconds]).toEqual([20, 7]);
  });
  it('always offers the right price among different ones', () => {
    for (const n of all) {
      for (const price of [150, 800, 12345]) {
        const { options, gap } = presyoLevel(n);
        const out = levelChoices(price, options, gap);
        expect(out).toContain(price);
        expect(new Set(out).size).toBe(options);
        expect(Math.min(...out)).toBeGreaterThanOrEqual(Math.max(100, price * 0.4));
        expect(out.every((x) => x % 100 === price % 100)).toBe(true);
      }
    }
  });
  it('only deals Kasya levels that can be passed', () => {
    for (const n of all) {
      const cards = kasyaCards(shelf, n)!;
      expect(cards).toHaveLength(kasyaLevel(n).cards);
      expect(bestBasket(cards.map((c) => c.centavos), kasyaLevel(n).budget)).toBeGreaterThanOrEqual(kasyaLevel(n).target);
    }
    expect(kasyaCards(shelf.slice(0, 5), 1)).toBeNull();
  });
  it('opens one level at a time and keeps the best score', () => {
    let p = parseProgress(null);
    p = pass(p, 'tugma', 2, 90);
    expect(p.tugma).toEqual([]);
    p = pass(pass(pass(p, 'tugma', 1, 80), 'tugma', 2, 60), 'tugma', 1, 50);
    expect(p.tugma).toEqual([80, 60]);
    expect(totalPoints(p.tugma)).toBe(140);
    expect(parseProgress(JSON.stringify(p))).toEqual(p);
    expect(parseProgress('junk').kasya).toEqual([]);
  });
  it('shows a percentage only with enough players', () => {
    expect([aheadOf(9, 8), aheadOf(11, 10), aheadOf(11, 0)]).toEqual([null, 100, 0]);
  });
});
