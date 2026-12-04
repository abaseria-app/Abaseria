// What the Profile tab can tell the shopper from what's already on this phone: this month's trips, the usual
// store, the items bought most, days to sweldo, ipon and utang, and badges. Nothing here is uploaded.
import type { BudgetBill, BudgetGoal } from './budget';
import { goalSaved, monthOf, tripSpends } from './budget';
import { categoryOf, type CategoryId } from './categories';
import { snowball } from './challenges';
import type { Item, Trip } from './db';

export interface Shopping {
  tripsThisMonth: number;
  spentThisMonth: number;
  /** The store with the most finished trips; a tie goes to the one shopped last. */
  usualStore: { name: string; trips: number } | null;
}

export function shopping(trips: Trip[], items: Item[], today: string): Shopping {
  const all = tripSpends(trips, items).sort((a, b) => a.date.localeCompare(b.date));
  const month = all.filter((t) => monthOf(t.date) === monthOf(today));
  const stores = new Map<string, { trips: number; last: number }>();
  all.forEach((t, n) => stores.set(t.store, { trips: (stores.get(t.store)?.trips ?? 0) + 1, last: n }));
  const top = [...stores].sort((a, b) => b[1].trips - a[1].trips || b[1].last - a[1].last)[0];
  return {
    tripsThisMonth: month.length,
    spentThisMonth: month.reduce((s, t) => s + t.centavos, 0),
    usualStore: top ? { name: top[0], trips: top[1].trips } : null,
  };
}

export interface Favorite {
  key: string;
  label: string;
  barcode: string | null;
  category: CategoryId;
  /** How many different trips it was on. */
  trips: number;
}

/** Items bought on two or more finished trips, most often first. Unnamed items are left out. */
export function favorites(trips: Trip[], items: Item[], limit = 8): Favorite[] {
  const done = new Set(trips.filter((t) => t.endedAt && !t.cancelledAt).map((t) => t.id!));
  const found = new Map<string, { item: Item; on: Set<number> }>();
  for (const i of [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (i.removed || !done.has(i.tripId) || /^item •/i.test(i.label)) continue;
    const key = i.barcode ? `b:${i.barcode}` : `n:${i.label.trim().toLowerCase()}`;
    const on = found.get(key)?.on ?? new Set<number>();
    found.set(key, { item: i, on: on.add(i.tripId) });
  }
  return [...found]
    .filter(([, f]) => f.on.size >= 2)
    .sort((a, b) => b[1].on.size - a[1].on.size || b[1].item.createdAt.localeCompare(a[1].item.createdAt))
    .slice(0, limit)
    .map(([key, f]) => ({ key, label: f.item.label, barcode: f.item.barcode ?? null, category: categoryOf(f.item), trips: f.on.size }));
}

/** Days from `today` (YYYY-MM-DD) to the next 15th or end of month. 0 = today. Weekends and holidays aren't adjusted. */
export function daysToSweldo(today: string): number {
  const [y, m, d] = today.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= 15 ? 15 - d : end - d;
}

export function snapshot(goals: BudgetGoal[], bills: BudgetBill[]) {
  const saved = goals.filter((g) => !g.challenge?.debt).reduce((s, g) => s + goalSaved(g), 0);
  const next = snowball(bills, 0).debts[0];
  return { saved, next: next ? { name: next.bill.name, owed: next.owed } : null };
}

export const BADGES = ['firstTrip', 'fiveTrips', 'firstSquare', 'challengeDone', 'utangListed', 'utangCleared', 'backedUp'] as const;
export type Badge = (typeof BADGES)[number];

export function badges(trips: Trip[], items: Item[], goals: BudgetGoal[], bills: BudgetBill[], backedUp: boolean): Record<Badge, boolean> {
  const n = tripSpends(trips, items).length;
  const challenges = goals.flatMap((g) => (g.challenge ? [g.challenge] : []));
  return {
    firstTrip: n >= 1,
    fiveTrips: n >= 5,
    firstSquare: challenges.some((c) => c.done.length > 0),
    challengeDone: challenges.some((c) => c.tiles.length > 0 && c.done.length >= c.tiles.length),
    utangListed: bills.some((b) => b.debtCentavos != null),
    // Cleared by paying: a zero balance with at least one recorded payment.
    utangCleared: bills.some((b) => b.debtCentavos === 0 && Object.keys(b.paid).length > 0),
    backedUp,
  };
}
