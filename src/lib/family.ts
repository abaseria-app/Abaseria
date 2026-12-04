// Family sharing (migration 028). The owner's phone copies the current shopping list and the pantry to the
// account; invited emails read them and send requests. Nothing else leaves the phone. Young children don't get
// accounts: their wishes are typed on the owner's phone and never uploaded.
import type { SupabaseClient } from '@supabase/supabase-js';
import { OUTBOX } from './cart';
import { db, getSetting, setSetting } from './db';
import { changeList, readList } from './life';
import { MAX_LABEL, MAX_QUANTITY, addToCurrent, currentList, lineKey, listLines, sortLines, type NewLine } from './lists';
import { statusOf, syncPantry, withFill, type Level } from './pantry';
import { getSupabase } from './supabase';

/** The owner's user id while this phone shares with a family. */
export const FAMILY_ON = 'familyOn';
const SENT = 'familySent';
export const KID_KEYS = { kids: 'familyKids', wishes: 'kidWishes' } as const;
export const MAX_SHARED_LINES = 200;
export const MAX_SHARED_PANTRY = 300;

export interface SharedLine {
  label: string;
  quantity: number;
  grams: number | null;
  done: boolean;
}
export interface SharedStock {
  key: string;
  name: string;
  level: Level;
}
export interface Family {
  id: string;
  owner_id: string;
  name: string;
  list: SharedLine[];
  pantry: SharedStock[];
  shared_at: string | null;
}
export interface Member {
  id: number;
  family_id: string;
  email: string;
  name: string;
  user_id: string | null;
}
export type Kind = 'want' | 'konti' | 'ubos';
export interface Ask {
  id: number;
  family_id: string;
  user_id: string;
  kind: Kind;
  label: string;
  quantity: number;
  pantry_key: string | null;
  status: 'waiting' | 'added' | 'skipped' | 'bought';
}

export const cleanEmail = (s: string) => {
  const e = s.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : null;
};
export const cleanQuantity = (n: number) => Math.max(1, Math.min(MAX_QUANTITY, Math.round(n) || 1));

/** What gets copied to the account: names, amounts and stock levels. No prices, stores, notes or photos. */
export async function snapshot(): Promise<{ list: SharedLine[]; pantry: SharedStock[] }> {
  await syncPantry();
  const current = await currentList();
  const lines = current ? sortLines(await listLines(current.id!)) : [];
  const pantry = await db.pantry.toArray();
  return {
    list: lines.filter((l) => !l.onStock).slice(0, MAX_SHARED_LINES).map((l) => ({ label: l.label.slice(0, MAX_LABEL), quantity: l.quantity, grams: l.weightGrams, done: !!l.checkedAt })),
    pantry: pantry.map((p) => ({ key: p.key.slice(0, 120), name: p.name.slice(0, MAX_LABEL), level: statusOf(p) })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_SHARED_PANTRY),
  };
}

/** Marks a pantry item the way a family member reported it. */
export async function applyStock(a: Pick<Ask, 'kind' | 'pantry_key'>): Promise<boolean> {
  if (a.kind === 'want' || !a.pantry_key) return false;
  const item = await db.pantry.where('key').equals(a.pantry_key).first();
  if (!item) return false;
  if (a.kind === 'ubos') await db.pantry.update(item.id!, { count: 0, fill: 'ubos' });
  else await db.pantry.update(item.id!, item.byLevel || item.fill ? withFill(item, 'konti') : { count: Math.min(item.count, 1) });
  return true;
}

interface Me {
  client: SupabaseClient;
  id: string;
}
async function me(): Promise<Me | 'unavailable' | 'signedOut'> {
  const client = await getSupabase();
  if (!client) return 'unavailable';
  const user = (await client.auth.getSession()).data.session?.user;
  return !user || user.is_anonymous ? 'signedOut' : { client, id: user.id };
}

export type FamilyView =
  | { state: 'unavailable' | 'signedOut' }
  | {
      state: 'ready';
      userId: string;
      mine: Family | null;
      members: Member[];
      requests: Ask[];
      invites: { family_id: string; family_name: string }[];
      joined: Family[];
    };

/** Marks queued requests bought. Anything that doesn't go through stays queued for next time. */
async function sendBought(who: Me): Promise<void> {
  const queued = await readList<number>(OUTBOX);
  if (!queued.length) return;
  const r = await who.client.from('family_requests').update({ status: 'bought' }).in('id', queued).eq('status', 'added');
  if (!r.error) await changeList<number>(OUTBOX, (q) => q.filter((id) => !queued.includes(id)));
}

const SEEN = 'familySeenBought';
/** Things this person asked for that have been bought, not yet shown to them. */
export async function unseenBought(): Promise<Ask[]> {
  try {
    const who = await me();
    if (typeof who === 'string') return [];
    const r = await who.client.from('family_requests').select('id, family_id, user_id, kind, label, quantity, pantry_key, status').eq('user_id', who.id).eq('status', 'bought').order('id', { ascending: false }).limit(10);
    const seen = await readList<number>(SEEN);
    return r.error ? [] : ((r.data ?? []) as Ask[]).filter((a) => !seen.includes(a.id));
  } catch {
    return [];
  }
}
export const markSeen = (ids: number[]) => changeList<number>(SEEN, (l) => [...new Set([...l, ...ids])].slice(-200));

/** Adds to the current list and remembers who asked, so they can be told when it's bought. */
async function addAsked(line: NewLine, who: { askId?: number; kid?: string }): Promise<void> {
  const done = await addToCurrent(line);
  if (!done) return;
  const key = lineKey({ barcode: line.barcode, label: line.label.trim().replace(/\s+/g, ' ') });
  const found = (await db.listItems.where('listId').equals(done.list.id!).toArray()).find((l) => !l.checkedAt && lineKey(l) === key);
  if (!found) return;
  await db.listItems.update(found.id!, {
    ...(who.askId != null ? { askIds: [...(found.askIds ?? []), who.askId] } : {}),
    ...(who.kid ? { kids: [...new Set([...(found.kids ?? []), who.kid])] } : {}),
  });
}

/** Copies the list and pantry up, if this phone shares and something changed. */
export async function publish(): Promise<void> {
  try {
    const owner = await getSetting(FAMILY_ON);
    if (!owner) return;
    const who = await me();
    if (typeof who === 'string' || who.id !== owner) return;
    await sendBought(who);
    const copy = await snapshot();
    const sent = JSON.stringify(copy);
    if (sent === (await getSetting(SENT))) return;
    const r = await who.client.from('families').update({ ...copy, shared_at: new Date().toISOString() }).eq('owner_id', who.id).select('id');
    if (!r.error && r.data?.length) await setSetting(SENT, sent);
  } catch {
    // No signal. The next screen change tries again.
  }
}

export async function loadFamily(): Promise<FamilyView> {
  try {
    const who = await me();
    if (typeof who === 'string') return { state: who };
    const [families, members, requests, invites] = await Promise.all([
      who.client.from('families').select('id, owner_id, name, list, pantry, shared_at'),
      who.client.from('family_members').select('id, family_id, email, name, user_id').order('id'),
      who.client.from('family_requests').select('id, family_id, user_id, kind, label, quantity, pantry_key, status').order('id', { ascending: false }).limit(200),
      who.client.rpc('family_invites'),
    ]);
    if (families.error || members.error || requests.error || invites.error) return { state: 'unavailable' };
    const all = (families.data ?? []) as Family[];
    const mine = all.find((f) => f.owner_id === who.id) ?? null;
    if (mine) {
      await setSetting(FAMILY_ON, who.id);
      // Stock reports update the pantry straight away; wishes wait for the owner's yes.
      for (const a of (requests.data ?? []) as Ask[]) {
        if (a.family_id !== mine.id || a.status !== 'waiting' || a.kind === 'want') continue;
        if (await answer(a.id, 'added')) {
          await applyStock(a);
          a.status = 'added';
        }
      }
      await publish();
    }
    return {
      state: 'ready',
      userId: who.id,
      mine,
      members: (members.data ?? []) as Member[],
      requests: (requests.data ?? []) as Ask[],
      invites: (invites.data ?? []) as { family_id: string; family_name: string }[],
      joined: all.filter((f) => f.owner_id !== who.id),
    };
  } catch {
    return { state: 'unavailable' };
  }
}

/** Runs one change; false when it didn't happen. */
async function change(work: (m: Me) => PromiseLike<{ error: unknown; data?: unknown }>): Promise<boolean> {
  try {
    const who = await me();
    if (typeof who === 'string') return false;
    const r = await work(who);
    return !r.error && !(Array.isArray(r.data) && !r.data.length) && r.data !== false;
  } catch {
    return false;
  }
}

export const startFamily = (name: string) => change((m) => m.client.from('families').insert({ name: name.trim().slice(0, 40) }));
export const invite = (familyId: string, email: string, name: string) => change((m) => m.client.from('family_members').insert({ family_id: familyId, email, name: name.trim().slice(0, 40) }));
export const removeMember = (id: number) => change((m) => m.client.from('family_members').delete().eq('id', id).select('id'));
export const joinFamily = (familyId: string) => change((m) => m.client.rpc('family_join', { fid: familyId }));
export const leaveFamily = (familyId: string) => change((m) => m.client.from('family_members').delete().eq('family_id', familyId).eq('user_id', m.id).select('id'));
export const ask = (familyId: string, kind: Kind, label: string, quantity = 1, pantryKey: string | null = null) =>
  change((m) => m.client.from('family_requests').insert({ family_id: familyId, kind, label: label.trim().slice(0, MAX_LABEL), quantity: cleanQuantity(quantity), pantry_key: pantryKey }));
export const cancelAsk = (id: number) => change((m) => m.client.from('family_requests').delete().eq('id', id).select('id'));
/** Only a waiting request can be answered, so two taps can't add it twice. */
const answer = (id: number, status: 'added' | 'skipped') => change((m) => m.client.from('family_requests').update({ status }).eq('id', id).eq('status', 'waiting').select('id'));

export async function accept(a: Pick<Ask, 'id' | 'label' | 'quantity'>, from: string): Promise<boolean> {
  if (!(await answer(a.id, 'added'))) return false;
  await addAsked({ label: a.label, quantity: a.quantity, note: from, source: 'typed' }, { askId: a.id });
  await publish();
  return true;
}
export const skip = (id: number) => answer(id, 'skipped');

export async function endFamily(): Promise<boolean> {
  const done = await change((m) => m.client.from('families').delete().eq('owner_id', m.id).select('id'));
  if (done) await db.settings.bulkDelete([FAMILY_ON, SENT]);
  return done;
}

// Kids: kept on this phone only. -------------------------------------------------------------------------

export interface Wish {
  id: string;
  kid: string;
  label: string;
}
export const addKid = (name: string) => changeList<string>(KID_KEYS.kids, (l) => (!name.trim() || l.includes(name.trim()) ? l : [...l, name.trim().slice(0, 40)]));
export const removeKid = async (name: string) => {
  await changeList<string>(KID_KEYS.kids, (l) => l.filter((k) => k !== name));
  await changeList<Wish>(KID_KEYS.wishes, (l) => l.filter((w) => w.kid !== name));
};
export const addWish = (kid: string, label: string) =>
  changeList<Wish>(KID_KEYS.wishes, (l) => (label.trim() ? [...l, { id: crypto.randomUUID(), kid, label: label.trim().slice(0, MAX_LABEL) }] : l));
export const dropWish = (id: string) => changeList<Wish>(KID_KEYS.wishes, (l) => l.filter((w) => w.id !== id));
export async function acceptWish(w: Wish): Promise<void> {
  let taken = false;
  await changeList<Wish>(KID_KEYS.wishes, (l) => {
    taken = l.some((x) => x.id === w.id);
    return l.filter((x) => x.id !== w.id);
  });
  if (taken) await addAsked({ label: w.label, note: w.kid, source: 'typed' }, { kid: w.kid });
}
