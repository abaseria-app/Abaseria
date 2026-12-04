// My Life (Dec 4, 2026): bucket list, life audit and habit tracker. Private, so it all stays on this phone,
// kept as three settings rows that the backup file includes.
import { saveGoal } from './budgetStore';
import { db, getSetting, newUuid, setSetting } from './db';
import { manilaDay } from './visits';

export const LIFE_KEYS = { dreams: 'bucketList', audits: 'lifeAudits', habits: 'habits', faith: 'faithDays', thanks: 'gratitude', activities: 'lifeActivities', health: 'healthRuns' } as const;

export interface Dream {
  id: string;
  title: string;
  costCentavos: number | null;
  /** YYYY-MM-DD */
  targetDate: string | null;
  goalId: number | null;
  doneOn: string | null;
  /** Me achieving it. Small JPEG data URL. */
  photo: string | null;
  /** A picture of the dream itself. */
  inspo?: string | null;
}

export const AREAS = ['faith', 'family', 'health', 'money', 'work', 'friends', 'fun', 'growth'] as const;
export type Area = (typeof AREAS)[number];

export interface Audit {
  date: string;
  scores: Record<Area, number>;
  focus: Area;
  step: string;
}

export interface Habit {
  id: string;
  name: string;
  /** Days ticked, YYYY-MM-DD. */
  days: string[];
}

export function parseList<T>(raw: string | null | undefined): T[] {
  try {
    const v = JSON.parse(raw ?? '');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export const readList = async <T>(key: string) => parseList<T>(await getSetting(key));

/** Reads, changes and saves in one transaction, so two quick taps don't overwrite each other. */
export async function changeList<T>(key: string, change: (list: T[]) => T[]): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    await setSetting(key, JSON.stringify(change(await readList<T>(key))));
  });
}

export const addDream = (title: string, costCentavos: number | null, targetDate: string | null, inspo: string | null = null) =>
  changeList<Dream>(LIFE_KEYS.dreams, (l) => [...l, { id: newUuid(), title: title.trim(), costCentavos, targetDate, goalId: null, doneOn: null, photo: null, inspo }]);
export const updateDream = (id: string, patch: Partial<Dream>) => changeList<Dream>(LIFE_KEYS.dreams, (l) => l.map((d) => (d.id === id ? { ...d, ...patch } : d)));
export const removeDream = (id: string) => changeList<Dream>(LIFE_KEYS.dreams, (l) => l.filter((d) => d.id !== id));

/** Makes a savings goal on the Budget tab for a dream with a price. Never a second one while the first exists. */
export async function dreamToGoal(d: Dream): Promise<void> {
  if (!d.costCentavos) return;
  await db.transaction('rw', db.settings, db.budgetGoals, async () => {
    const now = (await readList<Dream>(LIFE_KEYS.dreams)).find((x) => x.id === d.id);
    if (!now || (now.goalId != null && (await db.budgetGoals.get(now.goalId)))) return;
    const goalId = await saveGoal({ name: now.title, targetCentavos: d.costCentavos! });
    await updateDream(d.id, { goalId });
  });
}

export const saveAudit = (a: Audit) => changeList<Audit>(LIFE_KEYS.audits, (l) => [...l.filter((x) => x.date !== a.date), a].sort((x, y) => x.date.localeCompare(y.date)));

/** The date three months after an audit. */
export function nextAudit(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 3, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + 2, Math.min(d, last))).toISOString().slice(0, 10);
}

export function shiftDay(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Days in a row up to today. An unticked today doesn't break yesterday's run yet. */
export function streak(days: string[], today: string = manilaDay()): number {
  const on = new Set(days);
  let day = on.has(today) ? today : shiftDay(today, -1);
  let n = 0;
  while (on.has(day)) {
    n++;
    day = shiftDay(day, -1);
  }
  return n;
}

export const addHabit = (name: string) => changeList<Habit>(LIFE_KEYS.habits, (l) => [...l, { id: newUuid(), name: name.trim(), days: [] }]);
export const toggleDay = (id: string, day: string) =>
  changeList<Habit>(LIFE_KEYS.habits, (l) => l.map((h) => (h.id === id ? { ...h, days: h.days.includes(day) ? h.days.filter((d) => d !== day) : [...h.days, day] } : h)));
export const removeHabit = (id: string) => changeList<Habit>(LIFE_KEYS.habits, (l) => l.filter((h) => h.id !== id));

// Life Audit pages ------------------------------------------------------------------------------------

/** The same entry for everyone on a given day, moving to the next one each day. */
export function ofTheDay<T>(list: T[], day: string): T {
  return list[Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % list.length];
}

export const toggleFaithDay = (day: string) => changeList<string>(LIFE_KEYS.faith, (l) => (l.includes(day) ? l.filter((d) => d !== day) : [...l, day]));

export interface Thanks {
  date: string;
  text: string;
}
export const addThanks = (text: string, date: string = manilaDay()) => changeList<Thanks>(LIFE_KEYS.thanks, (l) => [{ date, text: text.trim() }, ...l].slice(0, 200));

/** Something done from a page's idea list. */
export interface Activity {
  area: Area;
  idea: string;
  date: string;
}
/** One tap records the idea for the day; a second tap the same day takes it back. */
export const toggleActivity = (area: Area, idea: string, date: string) =>
  changeList<Activity>(LIFE_KEYS.activities, (l) => {
    const rest = l.filter((a) => !(a.area === area && a.idea === idea && a.date === date));
    return rest.length < l.length ? rest : [...l, { area, idea, date }];
  });

export const HEALTH_DAYS = 7;
export const HEALTH_KEYS = ['noSoda', 'noCandy', 'walk', 'gym', 'water', 'sleep'] as const;
export interface HealthRun {
  key: string;
  days: string[];
  /** Times all seven days were finished. */
  wins: number;
}
/** Ticks or unticks today. The seventh tick counts a win. */
export const tickHealth = (key: string, day: string) =>
  changeList<HealthRun>(LIFE_KEYS.health, (l) => {
    const run = l.find((r) => r.key === key) ?? { key, days: [], wins: 0 };
    const on = run.days.includes(day);
    if (!on && run.days.length >= HEALTH_DAYS) return l;
    const days = on ? run.days.filter((d) => d !== day) : [...run.days, day];
    const wins = Math.max(0, run.wins + (days.length === HEALTH_DAYS ? 1 : run.days.length === HEALTH_DAYS ? -1 : 0));
    return [...l.filter((r) => r.key !== key), { key, days, wins }];
  });
export const restartHealth = (key: string) => changeList<HealthRun>(LIFE_KEYS.health, (l) => l.map((r) => (r.key === key ? { ...r, days: [] } : r)));
