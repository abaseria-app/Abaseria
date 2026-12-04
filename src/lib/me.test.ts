import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup, restoreBackup } from './backup';
import { db, getSetting, setSetting, type Item, type Trip } from './db';
import { badges, daysToSweldo, favorites, shopping } from './me';

const trip = (id: number, day: string, store: string, extra: Partial<Trip> = {}) =>
  ({ id, chain: store, customStore: null, startedAt: `${day}T02:00:00Z`, endedAt: `${day}T03:00:00Z`, ...extra }) as Trip;
const item = (tripId: number, label: string, extra: Partial<Item> = {}) =>
  ({ tripId, label, lineTotalCentavos: 1000, removed: false, createdAt: `2026-12-0${tripId}`, ...extra }) as Item;

describe('profile helpers', () => {
  const trips = [trip(1, '2026-11-20', 'Puregold'), trip(2, '2026-12-01', 'Alfamart'), trip(3, '2026-12-02', 'Puregold'), trip(4, '2026-12-03', 'S&R', { cancelledAt: 'x' })];
  const items = [item(1, 'Milk'), item(2, 'milk '), item(3, 'Milk'), item(2, 'Rice'), item(4, 'Rice'), item(3, 'Eggs', { removed: true })];

  it('counts this month and finds the usual store', () => {
    expect(shopping(trips, items, '2026-12-04')).toEqual({ tripsThisMonth: 2, spentThisMonth: 3000, usualStore: { name: 'Puregold', trips: 2 } });
  });
  it('favorites need two finished trips', () => {
    expect(favorites(trips, items).map((f) => [f.label, f.trips])).toEqual([['Milk', 3]]);
  });
  it('counts days to the 15th or end of month', () => {
    expect([daysToSweldo('2026-12-04'), daysToSweldo('2026-12-15'), daysToSweldo('2026-12-16'), daysToSweldo('2027-02-28')]).toEqual([11, 0, 15, 0]);
  });
  it('gives badges only for what happened', () => {
    expect(badges(trips, items, [], [], false)).toMatchObject({ firstTrip: true, fiveTrips: false, utangCleared: false, backedUp: false });
  });
});

describe('backup', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });
  it('puts data back and leaves the sign-in record alone', async () => {
    await db.trips.add(trip(1, '2026-12-01', 'Puregold'));
    await setSetting('snowballExtra', '50000');
    await setSetting('account', 'old');
    const text = JSON.stringify(await makeBackup());
    expect(text).not.toContain('"account"');
    await db.trips.clear();
    await db.trips.add(trip(9, '2026-12-02', 'S&R'));
    await setSetting('account', 'now');
    await restoreBackup(parseBackup(text)!);
    expect((await db.trips.toArray()).map((t) => t.id)).toEqual([1]);
    expect(await getSetting('snowballExtra')).toBe('50000');
    expect(await getSetting('account')).toBe('now');
  });
  it('refuses other files', () => {
    expect(parseBackup('{"a":1}')).toBeNull();
    expect(parseBackup('nope')).toBeNull();
  });
});
