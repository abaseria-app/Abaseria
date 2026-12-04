-- 028: family sharing of the grocery list and pantry (Dec 4, 2026).
-- Run once in each project, dev first, after 027. Safe to run twice. Changes no existing data.
-- The owner's phone copies two things here: the current shopping list and the pantry. Members read them and
-- send requests ("buy this", "this is running low", "we're out"). Budgets, trips and everything else stay on
-- the owner's phone. Invites are by email: only an account signed in with that email can join.
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  list jsonb not null default '[]' check (jsonb_typeof(list) = 'array' and char_length(list::text) <= 60000),
  pantry jsonb not null default '[]' check (jsonb_typeof(pantry) = 'array' and char_length(pantry::text) <= 120000),
  shared_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.family_members (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%._%' and char_length(email) <= 254),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  user_id uuid references auth.users (id) on delete cascade,
  joined_at timestamptz,
  unique (family_id, email)
);
create table if not exists public.family_requests (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('want', 'konti', 'ubos')),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  quantity int not null default 1 check (quantity between 1 and 99),
  pantry_key text check (char_length(pantry_key) <= 120),
  status text not null default 'waiting' check (status in ('waiting', 'added', 'skipped')),
  created_at timestamptz not null default now()
);

-- Who the caller is to a family. These run as the owner so the rules below don't loop back on each other.
create or replace function public.owns_family(fid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  and exists (select 1 from public.families f where f.id = fid and f.owner_id = auth.uid()) $$;
create or replace function public.in_family(fid uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  and exists (select 1 from public.family_members m where m.family_id = fid and m.user_id = auth.uid()) $$;

-- Invitations waiting for the signed-in email, and accepting one.
create or replace function public.family_invites() returns table (family_id uuid, family_name text)
language sql stable security definer set search_path = ''
as $$ select f.id, f.name from public.family_members m join public.families f on f.id = m.family_id
  where m.user_id is null and m.email = lower(auth.jwt() ->> 'email')
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false $$;
create or replace function public.family_join(fid uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or auth.uid() is null then return false; end if;
  update public.family_members set user_id = auth.uid(), joined_at = now()
    where family_id = fid and user_id is null and email = lower(auth.jwt() ->> 'email');
  return found;
end $$;

-- Limits: 10 members a family, 50 requests waiting per person.
create or replace function public.family_limits() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'family_members' then
    if (select count(*) from public.family_members where family_id = new.family_id) >= 10 then
      raise exception 'family is full';
    end if;
  elsif (select count(*) from public.family_requests where family_id = new.family_id and user_id = new.user_id and status = 'waiting') >= 50 then
    raise exception 'too many requests waiting';
  end if;
  return new;
end $$;
drop trigger if exists family_member_limit on public.family_members;
create trigger family_member_limit before insert on public.family_members for each row execute function public.family_limits();
drop trigger if exists family_request_limit on public.family_requests;
create trigger family_request_limit before insert on public.family_requests for each row execute function public.family_limits();

revoke all on function public.owns_family(uuid), public.in_family(uuid), public.family_invites(), public.family_join(uuid), public.family_limits() from public, anon, authenticated;
grant execute on function public.owns_family(uuid), public.in_family(uuid), public.family_invites(), public.family_join(uuid) to authenticated;

alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_requests enable row level security;
revoke all on public.families, public.family_members, public.family_requests from anon, authenticated;
grant select, delete on public.families, public.family_members, public.family_requests to authenticated;
grant insert (name), update (name, list, pantry, shared_at) on public.families to authenticated;
grant insert (family_id, email, name) on public.family_members to authenticated;
grant insert (family_id, kind, label, quantity, pantry_key), update (status) on public.family_requests to authenticated;

drop policy if exists "owner or member reads family" on public.families;
create policy "owner or member reads family" on public.families for select to authenticated
  using ((owner_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false) or public.in_family(id));
drop policy if exists "start own family" on public.families;
create policy "start own family" on public.families for insert to authenticated
  with check (owner_id = auth.uid() and (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) = false);
drop policy if exists "owner changes family" on public.families;
create policy "owner changes family" on public.families for update to authenticated
  using (public.owns_family(id)) with check (owner_id = auth.uid());
drop policy if exists "owner deletes family" on public.families;
create policy "owner deletes family" on public.families for delete to authenticated using (public.owns_family(id));

drop policy if exists "read members" on public.family_members;
create policy "read members" on public.family_members for select to authenticated
  using (public.owns_family(family_id) or user_id = auth.uid());
drop policy if exists "owner invites" on public.family_members;
create policy "owner invites" on public.family_members for insert to authenticated with check (public.owns_family(family_id));
drop policy if exists "owner removes or member leaves" on public.family_members;
create policy "owner removes or member leaves" on public.family_members for delete to authenticated
  using (public.owns_family(family_id) or user_id = auth.uid());

drop policy if exists "read requests" on public.family_requests;
create policy "read requests" on public.family_requests for select to authenticated
  using (public.owns_family(family_id) or (user_id = auth.uid() and public.in_family(family_id)));
drop policy if exists "member asks" on public.family_requests;
create policy "member asks" on public.family_requests for insert to authenticated
  with check (user_id = auth.uid() and public.in_family(family_id));
drop policy if exists "owner answers" on public.family_requests;
create policy "owner answers" on public.family_requests for update to authenticated
  using (public.owns_family(family_id)) with check (public.owns_family(family_id));
drop policy if exists "owner or asker removes" on public.family_requests;
create policy "owner or asker removes" on public.family_requests for delete to authenticated
  using (public.owns_family(family_id) or (user_id = auth.uid() and status = 'waiting' and public.in_family(family_id)));
