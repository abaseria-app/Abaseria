import { describe, expect, it } from 'vitest';
import { CATEGORY_IDS } from './categories';
import { SHELVES, canType, levelOf, packsOf, pantryKey, shelfOf } from './pantry';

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
});
