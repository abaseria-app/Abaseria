import { describe, expect, it } from 'vitest';
import { CATEGORY_IDS } from './categories';
import { SHELVES, canType, isByLevel, levelOf, packsOf, pantryKey, pantryValue, shelfOf, withFill, withSpares } from './pantry';

describe('pantry', () => {
  it('puts every category on exactly one shelf', () => {
    for (const c of [...CATEGORY_IDS, 'other' as const]) expect(SHELVES.filter((s) => s.categories.includes(c))).toHaveLength(1);
    expect(shelfOf('canned & preserved food')).toBe('delata');
  });
  it('sets the level from the count', () => {
    expect([0, 1, 2, 3, 14].map(levelOf)).toEqual(['ubos', 'konti', 'konti', 'marami', 'marami']);
  });
  it('sorts cans by name', () => {
    expect(canType('555 Sardines in Tomato Sauce')).toBe('sardines');
    expect(canType('Century Tuna Flakes')).toBe('tuna');
    expect(canType('Purefoods Corned Beef')).toBe('meat');
    expect(canType('Hunts Pork and Beans')).toBe('veg');
    expect(canType('Del Monte Pineapple Chunks')).toBe('fruit');
    expect(canType('Del Monte Tomato Sauce')).toBe('milk');
    expect(canType('Mystery tin')).toBe('other');
  });
  it('counts weighed buys as one pack and matches products by barcode', () => {
    expect(packsOf({ quantity: 6, weightGrams: null })).toBe(6);
    expect(packsOf({ quantity: 1, weightGrams: 750 })).toBe(1);
    expect(pantryKey({ barcode: '4800', name: 'A' })).toBe('b:4800');
    expect(pantryKey({ barcode: null, name: ' Bigas ' })).toBe('n:bigas');
  });
  it('judges sauces by how full they are, and counts cans', () => {
    expect(isByLevel({ name: 'Datu Puti Soy Sauce 385ml', category: 'cooking essentials & condiments' })).toBe(true);
    expect(isByLevel({ name: 'Century Tuna in Oil', category: 'canned & preserved food' })).toBe(false);
    expect(isByLevel({ name: 'Soy sauce', category: 'cooking essentials & condiments', byLevel: false })).toBe(false);
  });
  it('values cans by count and an open bottle at 90, 50 or 0 percent', () => {
    const can = { name: 'Sardines', category: 'canned & preserved food' as const, count: 14 };
    const soy = { name: 'Soy sauce', category: 'cooking essentials & condiments' as const, count: 1 };
    const price = (i: { name: string }) => (i.name === 'Sardines' ? 2800 : 3000);
    expect(pantryValue([can], price).centavos).toBe(39200);
    expect(pantryValue([soy], price).centavos).toBe(2700);
    expect(pantryValue([{ ...soy, ...withFill(soy, 'konti') }], price).centavos).toBe(1500);
    expect(pantryValue([{ ...soy, ...withFill(soy, 'ubos') }], price).centavos).toBe(0);
    expect(pantryValue([{ ...soy, count: 3, fill: 'konti' as const }], price).centavos).toBe(7500);
    expect(pantryValue([can], () => null)).toEqual({ centavos: 0, unpriced: 1 });
  });
  it('opens a spare when the open one runs out', () => {
    expect(withFill({ count: 3, fill: 'konti' }, 'ubos')).toEqual({ fill: 'marami', count: 2 });
    expect(withSpares({ count: 0, fill: 'ubos' }, 1)).toEqual({ fill: 'marami', count: 1 });
    expect(withSpares({ count: 1, fill: 'konti' }, 2)).toEqual({ fill: 'konti', count: 3 });
  });
});
