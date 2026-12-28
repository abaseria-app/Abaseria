// A copy of everything Abaseria keeps on this phone, as one file the shopper holds, and putting it back.
// The sign-in and sharing records are left out: they belong to the phone and the account, not to the data.
import { db, getSetting, setSetting } from './db';

const TABLES = [
  'trips', 'items', 'events', 'branches', 'budgetExpenses', 'budgetIncome', 'budgetBills', 'budgetGoals', 'budgetMonths',
  'budgetPhotos', 'shoppingLists', 'listItems', 'tripReceipts', 'pantry', 'budgetAccounts',
  'budgetEntries',
] as const;
const SETTINGS = ['monthlyBudget', 'snowballExtra', 'debtMethod', 'companionCat', 'savedRecipes', 'homePeriod', 'searchSort', 'activeTripId', 'bucketList', 'lifeAudits', 'habits', 'faithDays', 'gratitude', 'lifeActivities', 'healthRuns', 'gameLevels', 'familyKids', 'kidWishes', 'kidNews'];
const NUMBERED: readonly string[] = ['budgetBills', 'budgetAccounts'];
export const LAST_BACKUP = 'lastBackup';
const VERSION = 1;

export interface Backup {
  app: 'abaseria';
  version: number;
  madeAt: string;
  tables: Record<string, Record<string, unknown>[]>;
  settings: { key: string; value: string }[];
}

async function toText(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fromText = (data: string, type: string) => new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });

export async function makeBackup(now: Date = new Date()): Promise<Backup> {
  const tables: Backup['tables'] = {};
  for (const name of TABLES) {
    let rows = (await db.table(name).toArray()) as Record<string, unknown>[];
    // The backup file isn't locked, so account numbers stay on the phone.
    if (NUMBERED.includes(name)) rows = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'accountNo')));
    tables[name] = await Promise.all(
      rows.map(async (r) => (r.blob instanceof Blob ? { ...r, blob: { type: r.blob.type, data: await toText(r.blob) } } : r)),
    );
  }
  const settings = (await db.settings.bulkGet(SETTINGS)).flatMap((s) => (s ? [s] : []));
  return { app: 'abaseria', version: VERSION, madeAt: now.toISOString(), tables, settings };
}

export const backupFile = (b: Backup) =>
  new File([JSON.stringify(b)], `abaseria-backup-${b.madeAt.slice(0, 10)}.json`, { type: 'application/json' });

/** Null when the file isn't an Abaseria backup this app can read. */
export function parseBackup(text: string): Backup | null {
  try {
    const b = JSON.parse(text) as Backup;
    if (b?.app !== 'abaseria' || b.version !== VERSION || !Array.isArray(b.settings) || !b.tables) return null;
    if (!TABLES.every((t) => b.tables[t] === undefined || Array.isArray(b.tables[t]))) return null;
    return b;
  } catch {
    return null;
  }
}

/** Replaces what's on this phone with the backup. All of it or none of it. */
export async function restoreBackup(b: Backup): Promise<void> {
  // Photos are rebuilt first: nothing slow may run inside the database transaction.
  const rows = TABLES.map((name) => ({
    name,
    rows: (b.tables[name] ?? []).map((r) => {
      const blob = r.blob as { type: string; data: string } | undefined;
      return blob ? { ...r, blob: fromText(blob.data, blob.type) } : r;
    }),
  }));
  await db.transaction('rw', [...TABLES.map((t) => db.table(t)), db.settings], async () => {
    for (const t of rows) {
      // Account numbers aren't in the file: keep the ones already on this phone for the same record.
      let next: Record<string, unknown>[] = t.rows;
      if (NUMBERED.includes(t.name)) {
        const here = (await db.table(t.name).toArray()) as Record<string, unknown>[];
        next = t.rows.map((r) => {
          const same = here.find((h) => h.id === r.id && h.name === r.name);
          return r.accountNo == null && same?.accountNo ? { ...r, accountNo: same.accountNo } : r;
        });
      }
      await db.table(t.name).clear();
      await db.table(t.name).bulkAdd(next);
    }
    await db.settings.bulkDelete(SETTINGS);
    await db.settings.bulkPut(b.settings.filter((s) => SETTINGS.includes(s.key)));
  });
}

export const lastBackup = () => getSetting(LAST_BACKUP);
export const markBackedUp = (madeAt: string) => setSetting(LAST_BACKUP, madeAt);
