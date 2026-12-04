-- 027: how far a shopper got in each game, so they can see how they compare (Dec 4, 2026).
-- Run once in each project, dev first, after 026. Safe to run twice. Changes no existing data.
-- A row exists only after the shopper taps "Compare with other players"; leaving deletes it.
-- No names are shown to anyone: game_standing() returns counts only.
-- Scores are reported by the phone, so they can be faked. Don't award prizes from this table.
create table if not exists public.game_progress (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  game text not null check (game in ('presyo', 'kasya', 'tugma')),
  level int not null check (level between 0 and 100),
  points int not null check (points between 0 and 10000),
  updated_at timestamptz not null default now(),
  primary key (user_id, game),
  check (points <= level * 100)
);
alter table public.game_progress enable row level security;
revoke all on public.game_progress from anon, authenticated;
grant select, delete on public.game_progress to authenticated;
grant insert (game, level, points), update (level, points) on public.game_progress to authenticated;

drop policy if exists "read own game progress" on public.game_progress;
create policy "read own game progress" on public.game_progress
  for select to authenticated using (user_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false);
drop policy if exists "add own game progress" on public.game_progress;
create policy "add own game progress" on public.game_progress
  for insert to authenticated with check (user_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false);
drop policy if exists "change own game progress" on public.game_progress;
create policy "change own game progress" on public.game_progress
  for update to authenticated
  using (user_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false)
  with check (user_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false);
drop policy if exists "delete own game progress" on public.game_progress;
create policy "delete own game progress" on public.game_progress
  for delete to authenticated using (user_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false);

-- How many players there are in a game and how many have fewer points than the caller. Only for a caller
-- who has joined; otherwise no row. Runs as the owner because it counts other people's rows.
create or replace function public.game_standing(p_game text)
returns table (players int, behind int)
language sql stable security definer set search_path = ''
as $$
  select (select count(*)::int from public.game_progress where game = p_game),
         (select count(*)::int from public.game_progress o where o.game = p_game and o.points < me.points)
  from public.game_progress me
  where me.user_id = auth.uid() and me.game = p_game
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
$$;
revoke all on function public.game_standing(text) from public, anon;
grant execute on function public.game_standing(text) to authenticated;
