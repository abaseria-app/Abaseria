-- Abaseria shared price database.
-- Run once in the Supabase SQL Editor on a new project. Safe to read top to bottom: nothing here deletes data.
--
-- Three tables:
--   branches        one row per physical store
--   products        one row per barcode
--   price_sightings one row every time a shopper confirms a price; never updated or deleted by the app
-- plus a latest_prices view: the newest sighting per barcode per branch.
--
-- Who can do what (enforced by row-level security below):
--   anyone with the app's public key can READ branches, products (Pending and Published), sightings and latest_prices
--   a signed-in phone (anonymous sign-in is fine) can ADD rows, stamped with its own user id
--   nobody can edit or delete rows from the app; fixes are done here by you
--   who added a sighting, product or store (contributor / created_by) is stored but never readable through the app
--   staff roles (013): Admins manage public.staff; a staff member reads only their own row; shoppers see nothing


-- Barcode check: 8, 12, 13 or 14 digits with a valid GTIN check digit.
create or replace function public.gtin_ok(code text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select code ~ '^([0-9]{8}|[0-9]{12,14})$'
     and (
       select sum(substr(code, i, 1)::int * case when (length(code) - i) % 2 = 1 then 3 else 1 end) % 10 = 0
       from generate_series(1, length(code)) as i
     );
$$;


create table public.branches (
  -- Made on the phone, so a store added with no signal keeps its id after upload.
  id          uuid primary key,
  chain       text not null check (char_length(chain) between 1 and 60),
  name        text not null check (char_length(name) between 1 and 80),
  -- The store's position, from the phone that added it. Rough Philippines box to catch swapped lat/lng.
  lat         double precision check (lat between 4 and 22),
  lng         double precision check (lng between 116 and 127.5),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check ((lat is null) = (lng is null))
);
create unique index branches_chain_name_key on public.branches (lower(chain), lower(name));


create table public.products (
  id          bigint generated always as identity primary key,
  -- Unique when present. A bad check digit or no barcode is accepted and flagged in barcode_status (migration 008).
  barcode     text constraint products_barcode_key unique,
  name        text not null check (char_length(name) between 1 and 120),
  size        text check (char_length(size) <= 40),
  -- 023: brand as printed; kind single / multipack (same item, one barcode) / bundle (different items); bundle contents.
  brand       text constraint products_brand_check check (brand is null or char_length(btrim(brand)) between 1 and 60),
  kind        text not null default 'single' constraint products_kind_check check (kind in ('single', 'multipack', 'bundle')),
  contents    text,
  -- One of Brad's 16 (011, Nov 11 2026), or null when nobody has sorted the product yet.
  category    text
              constraint products_category_check
              check (category in ('pantry staples', 'fruits & vegetables', 'meat, poultry & seafood', 'dairy & eggs',
                'canned & preserved food', 'cooking essentials & condiments', 'bread & bakery', 'snacks, candies & sweets',
                'beverages', 'frozen & ready-to-eat food', 'household & cleaning supplies', 'personal care & hygiene',
                'baby & kids', 'health & wellness', 'pet supplies', 'baking and desserts')),
  -- New products wait as Pending until a Product Manager or Admin publishes them. Phones can't set this.
  status      text not null default 'pending' check (status in ('pending', 'published')),
  -- Reference image: a file name in the public 'product-images' bucket. Set in the dashboard, never by the app.
  image_path  text check (image_path is null or image_path ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$'),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  -- 13-digit codes starting with 2 are printed in-store (deli, meat, produce scales) and often contain
  -- the weight or price, so the same "product" would get a new barcode every day. Keep them out.
  constraint products_contents_check
  check (contents is null or (kind = 'bundle' and char_length(btrim(contents)) between 1 and 200)),
  check (not (char_length(barcode) = 13 and barcode like '2%')),
  -- One form per product. UPC-A is stored as 12 digits, the way Chrome's scanner reads it. The same code
  -- written as 13 digits with a leading 0 would become a second copy of the same can (migration 006).
  constraint products_barcode_upca_12
  check (not (char_length(barcode) = 13 and barcode like '0%')),
  -- For review lists: 'valid', 'invalid' (bad check digit) or 'missing'. Computed, never typed.
  barcode_status text generated always as (
    case when barcode is null then 'missing' when public.gtin_ok(barcode) then 'valid' else 'invalid' end
  ) stored
);
create index products_barcode_status_idx on public.products (barcode_status) where barcode_status <> 'valid';


-- Holding table for spreadsheet uploads (migration 009). Rows are checked, de-duplicated and moved into
-- products, then cleared. RLS on with no policies and no grants: only the server key can use it.
create table public.product_import (
  barcode     text,
  name        text,
  size        text,
  category    text,
  uploaded_at timestamptz not null default now()
);
comment on table public.product_import is 'Holding table for CSV uploads from the dashboard. No rules here; rows are checked, de-duplicated and moved into products, then cleared.';
alter table public.product_import enable row level security;


create table public.price_sightings (
  id                     bigint generated always as identity primary key,
  -- Made on the phone. Uploading the same sighting twice hits this and is ignored.
  client_id              uuid not null unique,
  barcode                text not null references public.products (barcode),
  branch_id              uuid not null references public.branches (id),
  -- Day only, on purpose: a time of day plus a branch is someone's routine.
  seen_on                date not null,
  -- 'perkg': unit_price_centavos is the price per kilo.
  price_type             text not null check (price_type in ('each', 'bundle', 'perkg')),
  unit_price_centavos    integer not null check (unit_price_centavos between 1 and 10000000),
  bundle_qty             smallint check (bundle_qty between 2 and 100),
  bundle_price_centavos  integer check (bundle_price_centavos between 1 and 10000000),
  is_promo               boolean not null default false,
  -- 'tag' = price read from the shelf tag and accepted as is; 'tag+typed' = read then corrected; 'typed' = typed.
  -- 'recall' = this phone's last price for the barcode at this branch, accepted after checking the tag.
  -- 'shared' = another shopper's latest price at this branch, accepted after checking the tag.
  capture_method         text not null check (capture_method in ('tag', 'tag+typed', 'typed', 'recall', 'shared')),
  contributor            uuid default auth.uid() references auth.users (id) on delete set null,
  -- Promo prices only (022): the price before the promo, same terms as unit_price_centavos, and what the deal is.
  regular_price_centavos integer
                         constraint price_sightings_regular_price_check
                         check (regular_price_centavos is null
                                or (is_promo and regular_price_centavos between 1 and 10000000 and regular_price_centavos > unit_price_centavos)),
  promo_note             text
                         constraint price_sightings_promo_note_check
                         check (promo_note is null or (is_promo and char_length(btrim(promo_note)) between 1 and 60)),
  check ((price_type = 'bundle') = (bundle_qty is not null and bundle_price_centavos is not null))
);
create index price_sightings_lookup on public.price_sightings (barcode, branch_id, seen_on desc, id desc);
create index price_sightings_branch_day on public.price_sightings (branch_id, seen_on);


-- Newest price per barcode per branch. security_invoker makes it obey the same rules as the table.
create view public.latest_prices with (security_invoker = true) as
select distinct on (barcode, branch_id)
  barcode, branch_id, seen_on, price_type, unit_price_centavos, bundle_qty, bundle_price_centavos, is_promo, capture_method,
  regular_price_centavos, promo_note
from public.price_sightings
order by barcode, branch_id, seen_on desc, id desc;


-- Row-level security ---------------------------------------------------------------------------------

alter table public.branches        enable row level security;
alter table public.products        enable row level security;
alter table public.price_sightings enable row level security;

create policy "read branches"  on public.branches        for select to anon, authenticated using (true);
-- Everyone sees every product, Pending or Published (Nov 9 decision).
create policy "read products"  on public.products        for select to anon, authenticated using (true);
create policy "read sightings" on public.price_sightings for select to anon, authenticated using (true);

create policy "add branches" on public.branches
  for insert to authenticated with check (created_by = auth.uid());
-- Phones need a real barcode; staff can add flagged ones from the dashboard (migration 014, after 013).
create policy "add products" on public.products
  for insert to authenticated with check (created_by = auth.uid());
create policy "add sightings" on public.price_sightings
  for insert to authenticated
  with check (contributor = auth.uid() and seen_on between current_date - 14 and current_date + 1);
-- No update or delete policies: the app can only add.

-- Supabase grants every table to the app roles by default. Narrow that to read + add.
revoke all on public.branches, public.products, public.price_sightings, public.product_import from anon, authenticated;
-- Every column except created_by is readable. A column added later stays hidden until a migration grants it.
grant select (id, chain, name, lat, lng, created_at) on public.branches to anon, authenticated;
grant select (id, barcode, name, size, brand, kind, contents, category, status, image_path, created_at, barcode_status) on public.products to anon, authenticated;
grant insert (id, chain, name, lat, lng) on public.branches to authenticated;
grant insert (barcode, name, size, brand, kind, contents, category) on public.products to authenticated;
-- Every sighting column except contributor is readable.
grant select (id, client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, bundle_qty,
              bundle_price_centavos, is_promo, capture_method, regular_price_centavos, promo_note)
  on public.price_sightings to anon, authenticated;
grant insert (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, bundle_qty,
              bundle_price_centavos, is_promo, capture_method, regular_price_centavos, promo_note)
  on public.price_sightings to authenticated;
grant select on public.latest_prices to anon, authenticated;

-- Uploading a price needs to know its barcode is already in the database, Pending or not.
-- This answers only that: which of these barcodes exist (200 at most per call). Runs with the caller's rights.
create or replace function public.known_barcodes(codes text[])
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select p.barcode from public.products p where p.barcode = any (codes[1:200]);
$$;
revoke all on function public.known_barcodes(text[]) from public;
-- Supabase also grants new functions to anon directly, so revoke that too: signed-in phones only.
revoke execute on function public.known_barcodes(text[]) from anon;
grant execute on function public.known_barcodes(text[]) to authenticated;


-- Product images ---------------------------------------------------------------------------------------
-- One reference image per product, set by you (and later the admin dashboard), never by shoppers' phones.
-- Anyone can view the bucket; with no storage policies for it, the app's keys can't upload, replace or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;


-- Breach tripwires, shopper notices and staff roles ------------------------------------------------------
-- On a new project, run these after this file, in order:
--   supabase/migrations/012_tripwires_and_notices.sql   security schema, alerts, notices
--   supabase/migrations/013_staff_roles.sql             public.staff, is_staff() / staff_role() / is_admin(),
--                                                       last-Admin guard and staff tripwires (needs 012's alerts)
-- Then add the first Admins by hand (the insert at the top of 013).
--   supabase/migrations/014_phones_need_valid_barcode.sql  phones need a real barcode; staff and imports don't
--   supabase/migrations/015_shopper_profile.sql         consents, my_consents, has_consent(), shopper_profiles
--   supabase/migrations/016_profile_real_accounts_only.sql  guest (anonymous) sessions get nothing from those tables
--   supabase/migrations/017_birth_year_only.sql         birth year alone; the app can't write birth month yet
--   supabase/migrations/018_profile_photos.sql          private profile-photos bucket, one photo per shopper, own only
--   supabase/migrations/019_profile_nickname.sql        nickname on the shopper profile
--   supabase/migrations/020_grocery_budget_pesos.sql    monthly grocery budget in pesos (replaces the range)
--   supabase/migrations/024_tester_feedback.sql         Settings → Send feedback: feedback table, private screenshot bucket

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

-- 029: a family request can be marked bought, so the asker hears it's on the way to the pantry (Dec 4, 2026).
-- Run once in each project, dev first, after 028. Safe to run twice. Changes no existing data.
alter table public.family_requests drop constraint if exists family_requests_status_check;
alter table public.family_requests add constraint family_requests_status_check check (status in ('waiting', 'added', 'skipped', 'bought'));
