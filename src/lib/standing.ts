// Comparing game progress with other players (migration 027). Nothing is sent until the shopper joins,
// and only counts come back: no names.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Game } from './levels';
import { getSupabase } from './supabase';

/** Below this many players a percentage says little, so only the count is shown. */
export const MIN_PLAYERS = 10;

export type Standing =
  | { state: 'unavailable' }
  | { state: 'signedOut' }
  | { state: 'notJoined' }
  | { state: 'joined'; players: number; behind: number };

export interface Mine {
  level: number;
  points: number;
}

/** Share of the other players who have fewer points, or null when there are too few to say. */
export const aheadOf = (players: number, behind: number) => (players < MIN_PLAYERS ? null : Math.round((100 * behind) / (players - 1)));

async function signedIn(): Promise<{ client: SupabaseClient; id: string } | Standing> {
  const client = await getSupabase();
  if (!client) return { state: 'unavailable' };
  const user = (await client.auth.getSession()).data.session?.user;
  return !user || user.is_anonymous ? { state: 'signedOut' } : { client, id: user.id };
}

/** Reads the standing, first bringing the saved row up to date. `join` creates the row. */
export async function standing(game: Game, mine: Mine, join = false): Promise<Standing> {
  try {
    const me = await signedIn();
    if ('state' in me) return me;
    const table = () => me.client.from('game_progress');
    const had = await table().select('level, points').eq('user_id', me.id).eq('game', game).maybeSingle();
    if (had.error) return { state: 'unavailable' };
    if (!had.data) {
      if (!join) return { state: 'notJoined' };
      const added = await table().insert({ game, ...mine });
      if (added.error) return { state: 'unavailable' };
    } else if (mine.points > had.data.points) {
      const changed = await table().update(mine).eq('user_id', me.id).eq('game', game);
      if (changed.error) return { state: 'unavailable' };
    }
    const r = await me.client.rpc('game_standing', { p_game: game });
    const row = (r.data as { players: number; behind: number }[] | null)?.[0];
    return r.error || !row ? { state: 'unavailable' } : { state: 'joined', players: row.players, behind: row.behind };
  } catch {
    return { state: 'unavailable' };
  }
}

/** Deletes this shopper's saved progress for every game. */
export async function leaveRanking(): Promise<boolean> {
  try {
    const me = await signedIn();
    if ('state' in me) return false;
    return !(await me.client.from('game_progress').delete().eq('user_id', me.id)).error;
  } catch {
    return false;
  }
}
