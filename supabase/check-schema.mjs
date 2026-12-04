// Runs schema.sql against in-memory Postgres (PGlite) with stand-ins for Supabase's auth schema and roles,
// then checks the read/add/no-edit rules. Run before pasting a changed schema into either Supabase project.
// Usage: npm run test:schema
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
const db = new PGlite();
const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const B1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${U1}'), ('${U2}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant execute on function auth.jwt() to anon, authenticated;
  -- Like Supabase: new functions in public are granted to anon and authenticated directly.
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  -- Stand-in for Supabase Storage: just what the checks use. Supabase turns on RLS for objects itself.
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
`);
await db.exec(schema);
// Migrations must apply cleanly on top of the current schema too.
for (const f of readdirSync(new URL('./migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(new URL(`./migrations/${f}`, import.meta.url), 'utf8'));
}

let pass = 0, fail = 0;
async function as(role, uid, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
  // Back to the owner with no signed-in account, as in the SQL Editor.
  try { return await db.query(sql); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}
async function ok(name, role, uid, sql, check = () => true) {
  try { const r = await as(role, uid, sql); if (check(r)) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, JSON.stringify(r.rows)); } }
  catch (e) { fail++; console.log('FAIL', name, e.message); }
}
async function refused(name, role, uid, sql) {
  try { const r = await as(role, uid, sql); if ((r.affectedRows ?? 0) === 0 && /^(update|delete)/i.test(sql.trim())) { pass++; console.log('PASS', name, '(0 rows)'); } else { fail++; console.log('FAIL', name, 'was allowed'); } }
  catch { pass++; console.log('PASS', name); }
}

const today = new Date().toISOString().slice(0, 10);
await ok('signed-in phone adds a branch', 'authenticated', U1, `insert into public.branches (id, chain, name, lat, lng) values ('${B1}', 'Puregold', 'Imus', 14.42, 120.94)`);
await refused('duplicate branch (same chain + name, any case)', 'authenticated', U2, `insert into public.branches (id, chain, name) values (gen_random_uuid(), 'puregold', 'IMUS')`);
await refused('swapped lat/lng', 'authenticated', U1, `insert into public.branches (id, chain, name, lat, lng) values (gen_random_uuid(), 'SM', 'Bacoor', 120.9, 14.4)`);
await refused('logged-out phone adds a branch', 'anon', null, `insert into public.branches (id, chain, name) values (gen_random_uuid(), 'SM', 'Molino')`);
await ok('signed-in phone adds a product', 'authenticated', U1, `insert into public.products (barcode, name, size) values ('4800016644818', 'Test product', '250 ml')`);
// 008: a bad check digit or a missing barcode is accepted and flagged for review (Nov 9 import rule).
// 014: phones need a real barcode; imports (server key, here postgres) and staff keep the Nov 9 rule.
await refused('phone adds a size over 40 characters', 'authenticated', U1, `insert into public.products (barcode, name, size) values ('4806502162316', 'Long size', repeat('9', 41))`);
await ok('phone adds a multipack with its brand', 'authenticated', U1, `insert into public.products (barcode, name, size, brand, kind) values ('4800361002998', 'Del Monte Pineapple Juice 6-pack', '6x240ml', 'Del Monte', 'multipack')`);
await ok('phone adds a bundle with its contents', 'authenticated', U1, `insert into public.products (barcode, name, brand, kind, contents) values ('4800024555014', 'Protein starter kit', 'Optimum', 'bundle', 'Whey 1kg + shaker')`);
await refused('contents on a product that isn’t a bundle', 'authenticated', U1, `insert into public.products (barcode, name, kind, contents) values ('4800888180018', 'Odd', 'single', 'stuff')`);
await refused('an unknown product kind', 'authenticated', U1, `insert into public.products (barcode, name, kind) values ('4800888180018', 'Odd', 'crate')`);
await refused('a blank brand', 'authenticated', U1, `insert into public.products (barcode, name, brand) values ('4800888180018', 'Odd', '   ')`);
await ok('the same product with a valid kind and brand goes in (so the three above failed on their rule)', 'authenticated', U1, `insert into public.products (barcode, name, brand, kind) values ('4800888180018', 'Odd', 'Odd Co', 'single')`);
await ok('a new product is single unless said otherwise', 'anon', null, `select kind from public.products where barcode = '4800016644818'`, (r) => r.rows[0]?.kind === 'single');
await refused('phone adds a bad check digit', 'authenticated', U1, `insert into public.products (barcode, name) values ('4800016644819', 'Bad digit')`);
await refused('phone adds a product with no barcode', 'authenticated', U1, `insert into public.products (barcode, name) values (null, 'No code')`);
await refused('phone adds text as a barcode', 'authenticated', U1, `insert into public.products (barcode, name) values ('hello', 'Junk')`);
await ok('import adds a bad check digit', 'postgres', null, `insert into public.products (barcode, name) values ('4800016644819', 'Bad digit')`);
await ok('...and flagged invalid', 'postgres', null, `select barcode_status from public.products where barcode = '4800016644819'`, (r) => r.rows[0]?.barcode_status === 'invalid');
await ok('missing barcode flagged missing', 'postgres', null, `insert into public.products (barcode, name) values (null, 'Loose galunggong') returning barcode_status`, (r) => r.rows[0]?.barcode_status === 'missing');
await refused('same barcode twice', 'authenticated', U2, `insert into public.products (barcode, name) values ('4800016644818', 'Again')`);
await refused('phone sets barcode_status', 'authenticated', U1, `insert into public.products (barcode, name, barcode_status) values ('4800016644115', 'X', 'valid')`);
await refused('app reads the import table', 'authenticated', U1, `select * from public.product_import`);
await refused('app writes the import table', 'anon', null, `insert into public.product_import (barcode, name) values ('1', 'x')`);
await refused('in-store scale code', 'authenticated', U1, `insert into public.products (barcode, name) values ('2000000000008', 'Scale')`);
const sighting = (cid, day = today, extra = '') => `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method${extra ? ', bundle_qty' : ''}) values ('${cid}', '4800016644818', '${B1}', '${day}', ${extra ? "'bundle'" : "'each'"}, 11500, 'tag'${extra ? ', 3' : ''})`;
await ok('signed-in phone adds a sighting', 'authenticated', U1, sighting('c0000000-0000-4000-8000-000000000001'));
await refused('same sighting uploaded twice', 'authenticated', U1, sighting('c0000000-0000-4000-8000-000000000001'));
await refused('sighting older than 14 days', 'authenticated', U1, sighting('c0000000-0000-4000-8000-000000000002', '2020-01-01'));
await refused('bundle missing its price', 'authenticated', U1, sighting('c0000000-0000-4000-8000-000000000003', today, 'x'));
await refused('faked contributor id', 'authenticated', U1, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method, contributor) values (gen_random_uuid(), '4800016644818', '${B1}', '${today}', 'each', 100, 'tag', '${U2}')`);
await ok('a shared price can be confirmed', 'authenticated', U2, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-000000000009', '4800016644818', '${B1}', '${today}', 'each', 11500, 'shared')`);
await refused('unknown capture method', 'authenticated', U2, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values (gen_random_uuid(), '4800016644818', '${B1}', '${today}', 'each', 11500, 'guess')`);
await ok('re-upload of a known product is ignored, not an error', 'authenticated', U2, `insert into public.products (barcode, name) values ('4800016644818', 'Other name') on conflict (barcode) do nothing`);
await ok('re-upload of a sighting is ignored, not an error', 'authenticated', U1, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-000000000001', '4800016644818', '${B1}', '${today}', 'each', 11500, 'tag') on conflict (client_id) do nothing`);
await ok('product for the promo checks', 'authenticated', U1, `insert into public.products (barcode, name) values ('4806502162316', 'Promo test product')`);
const promoRow = (cid, unit, regular, note, promo = true) => `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, is_promo, capture_method, regular_price_centavos, promo_note) values ('${cid}', '4806502162316', '${B1}', '${today}', 'each', ${unit}, ${promo}, 'tag', ${regular}, ${note})`;
await ok('promo price with its regular price and a note', 'authenticated', U1, promoRow('d0000000-0000-4000-8000-000000000001', 9900, 11500, "'free shaker'"));
await refused('regular price lower than the promo price', 'authenticated', U1, promoRow('d0000000-0000-4000-8000-000000000002', 9900, 9000, 'null'));
await refused('regular price on a non-promo price', 'authenticated', U1, promoRow('d0000000-0000-4000-8000-000000000003', 9900, 11500, 'null', false));
await refused('promo note on a non-promo price', 'authenticated', U1, promoRow('d0000000-0000-4000-8000-000000000004', 9900, 'null', "'free'", false));
await refused('promo note over 60 characters', 'authenticated', U1, promoRow('d0000000-0000-4000-8000-000000000005', 9900, 'null', "repeat('x', 61)"));
await ok('latest_prices shows the regular price and note', 'anon', null, `select regular_price_centavos, promo_note from public.latest_prices where barcode = '4806502162316' and regular_price_centavos is not null`, (r) => r.rows[0]?.promo_note === 'free shaker');
await ok('logged-out phone reads latest price', 'anon', null, `select unit_price_centavos from public.latest_prices where barcode = '4800016644818'`, (r) => r.rows[0]?.unit_price_centavos === 11500);
await refused('contributor column hidden', 'anon', null, `select contributor from public.price_sightings`);
// Security review (010): who added a product or store is hidden too; the view is read-only.
await refused('product created_by hidden from logged-out phones', 'anon', null, `select created_by from public.products`);
await refused('product created_by hidden from signed-in phones', 'authenticated', U2, `select created_by from public.products`);
await refused('branch created_by hidden from logged-out phones', 'anon', null, `select created_by from public.branches`);
await refused('branch created_by hidden from signed-in phones', 'authenticated', U2, `select created_by from public.branches`);
await refused('select * on products (hidden column)', 'anon', null, `select * from public.products`);
await ok('logged-out phone reads every other product column', 'anon', null, `select barcode, name, size, category, status, image_path, created_at from public.products`, (r) => r.rows.length >= 1);
await ok('logged-out phone reads every other branch column', 'anon', null, `select id, chain, name, lat, lng, created_at from public.branches`, (r) => r.rows.length >= 1);
await ok('connection-check counts still work', 'anon', null, `select (select count(barcode) from public.products) + (select count(id) from public.branches) + (select count(barcode) from public.latest_prices) as n`, (r) => r.rows[0]?.n >= 3);
await refused('write through latest_prices', 'authenticated', U1, `insert into public.latest_prices (barcode, branch_id, seen_on, price_type, unit_price_centavos) values ('4800016644818', '${B1}', '${today}', 'each', 1)`);
await ok('known_barcodes runs with the caller\'s rights', 'postgres', null, `select prosecdef from pg_proc where proname = 'known_barcodes'`, (r) => r.rows[0]?.prosecdef === false);
await ok('gtin_ok has a fixed search path', 'postgres', null, `select proconfig from pg_proc where proname = 'gtin_ok'`, (r) => String(r.rows[0]?.proconfig).includes('search_path'));
await refused('edit a sighting', 'authenticated', U1, `update public.price_sightings set unit_price_centavos = 1`);
await refused('delete a sighting', 'authenticated', U1, `delete from public.price_sightings`);
await refused('edit a product', 'authenticated', U1, `update public.products set name = 'x'`);

// Pending / Published (004, 005, 010): Pending products wait for a Product Manager, but everyone sees them (Nov 9).
const P = '4800888123459';
await ok('new product starts Pending', 'authenticated', U1, `insert into public.products (barcode, name, category) values ('${P}', 'Magnolia Chicken Nuggets', 'meat, poultry & seafood')`);
await ok('...and is Pending in the database', 'postgres', null, `select status from public.products where barcode = '${P}'`, (r) => r.rows[0]?.status === 'pending');
await refused('phone publishes its own product', 'authenticated', U1, `insert into public.products (barcode, name, status) values ('4800777123454', 'X', 'published')`);
await refused('phone publishes a product later', 'authenticated', U1, `update public.products set status = 'published'`);
await ok('the shopper who added it still sees it', 'authenticated', U1, `select name from public.products where barcode = '${P}'`, (r) => r.rows.length === 1);
await ok('other shoppers see a Pending product', 'authenticated', U2, `select name from public.products where barcode = '${P}'`, (r) => r.rows.length === 1);
await ok('logged-out phones see a Pending product', 'anon', null, `select name from public.products where barcode = '${P}'`, (r) => r.rows.length === 1);
await ok('price for a Pending product can be added', 'authenticated', U1, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-000000000020', '${P}', '${B1}', '${today}', 'each', 18900, 'tag')`);
await ok('other shoppers see a Pending product\'s price', 'authenticated', U2, `select unit_price_centavos from public.latest_prices where barcode = '${P}'`, (r) => r.rows[0]?.unit_price_centavos === 18900);
await ok('known_barcodes finds a Pending barcode', 'authenticated', U2, `select * from public.known_barcodes(array['${P}', '4800016644818', '4800777123454'])`, (r) => r.rows.length === 2);
await refused('logged-out phone calls known_barcodes', 'anon', null, `select * from public.known_barcodes(array['${P}'])`);
await ok('Dairy & eggs is a category', 'authenticated', U2, `insert into public.products (barcode, name, category) values ('4800777123454', 'Eden Cheese 165g', 'dairy & eggs')`);
await refused('unknown category', 'authenticated', U2, `insert into public.products (barcode, name, category) values ('4800016644115', 'X', 'snacks')`);
await refused('old category id (before Nov 11)', 'authenticated', U2, `insert into public.products (barcode, name, category) values ('4800016644115', 'X', 'dairy')`);
await ok('unsorted product has no category', 'authenticated', U2, `insert into public.products (barcode, name, category) values ('4800016644122', 'Mystery', null)`);
await db.exec(`update public.products set status = 'published' where barcode = '${P}'`);
await ok('Published, other shoppers see it', 'authenticated', U2, `select name from public.products where barcode = '${P}'`, (r) => r.rows.length === 1);

// Product images: set in the dashboard, readable by anyone, never set by the app.
await db.exec(`update public.products set image_path = '4800016644818.jpg', status = 'published' where barcode = '4800016644818'`);
await ok('logged-out phone reads a product image name', 'anon', null, `select image_path from public.products where barcode = '4800016644818'`, (r) => r.rows[0]?.image_path === '4800016644818.jpg');
await refused('app sets an image when adding a product', 'authenticated', U1, `insert into public.products (barcode, name, image_path) values ('4800016644115', 'X', 'x.jpg')`);
await refused('app changes a product image', 'authenticated', U1, `update public.products set image_path = 'other.jpg'`);
await refused('image name with a path trick', 'postgres', null, `update public.products set image_path = '../secret' where barcode = '4800016644818'`);
await ok('image bucket is public', 'postgres', null, `select public from storage.buckets where id = 'product-images'`, (r) => r.rows[0]?.public === true);
await refused('app uploads an image file', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('product-images', 'x.jpg')`);
await refused('logged-out phone uploads an image file', 'anon', null, `insert into storage.objects (bucket_id, name) values ('product-images', 'y.jpg')`);

// One barcode form (006): UPC-A is 12 digits, never 13 with a leading 0.
await refused('UPC-A written as 13 digits', 'authenticated', U1, `insert into public.products (barcode, name) values ('0024000010623', 'Del Monte peaches')`);
await ok('UPC-A as 12 digits', 'authenticated', U1, `insert into public.products (barcode, name, size) values ('024000010623', 'Del Monte Sliced Peaches', '825g')`);
// Replay the Nov 8 dev data: a 13-digit twin with a photo, and a lone 13-digit row with a price.
await db.exec(`
  alter table public.products drop constraint products_barcode_upca_12;
  insert into public.products (barcode, name, image_path) values ('0024000010623', 'Del Monte Yellow Cling Peach Halves', '0024000010623.jpg');
  insert into public.products (barcode, name) values ('0024000163022', 'Del Monte Whole Kernel Corn');
  insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method)
    values ('c0000000-0000-4000-8000-000000000060', '0024000163022', '${B1}', '${today}', 'each', 5250, 'tag');
`);
await db.exec(readFileSync(new URL('./migrations/006_one_barcode_form.sql', import.meta.url), 'utf8'));
await ok('006: twin merged, 12-digit name kept, photo added', 'postgres', null, `select name, size, image_path from public.products where barcode = '024000010623'`,
  (r) => r.rows[0]?.name === 'Del Monte Sliced Peaches' && r.rows[0]?.size === '825g' && r.rows[0]?.image_path === '0024000010623.jpg');
await ok('006: lone 13-digit row moved to 12 digits with its price', 'postgres', null,
  `select count(*)::int n from public.price_sightings where barcode = '024000163022'`, (r) => r.rows[0]?.n === 1);
await ok('006: no 13-digit 0 rows left', 'postgres', null, `select count(*)::int n from public.products where char_length(barcode) = 13 and barcode like '0%'`, (r) => r.rows[0]?.n === 0);
await refused('006: check is back on', 'postgres', null, `insert into public.products (barcode, name) values ('0024000010920', 'X')`);

// Tripwires and notices (011) -------------------------------------------------------------------------------
const one = async (sql) => (await db.query(sql)).rows[0];
const events = async (kind) => Number((await one(`select count(*)::int n from security.events where kind = '${kind}'`)).n);
for (const t of ['events', 'settings', 'paused_accounts', 'daily_counts']) {
  await refused(`logged-out phone reads security.${t}`, 'anon', null, `select * from security.${t}`);
  await refused(`signed-in phone reads security.${t}`, 'authenticated', U1, `select * from security.${t}`);
}
await refused('signed-in phone writes an alert', 'authenticated', U1, `select security.alert('fake', '{}')`);
await refused('signed-in phone pauses someone', 'authenticated', U1, `insert into security.paused_accounts (user_id, reason) values ('${U2}', 'x')`);
await ok('prices are counted per account per day', 'postgres', null,
  `select n from security.daily_counts where user_id = '${U1}' and day = security.today()`, (r) => r.rows[0]?.n >= 2); // U1's two uploads above
const before = Number((await one(`select n from security.daily_counts where user_id = '${U1}' and day = security.today()`)).n);
await as('authenticated', U1, `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-000000000001', '4800016644818', '${B1}', '${today}', 'each', 11500, 'tag') on conflict (client_id) do nothing`);
await ok('a re-upload is not counted', 'postgres', null,
  `select n from security.daily_counts where user_id = '${U1}' and day = security.today()`, (r) => Number(r.rows[0]?.n) === before);

// Flood: a third account crosses lowered limits; everyone else's counts are cleared so only it is affected.
const U3 = '33333333-3333-4333-8333-333333333333';
await db.exec(`insert into auth.users values ('${U3}'); delete from security.daily_counts where user_id <> '00000000-0000-0000-0000-000000000000';
               update security.settings set value = 1 where key = 'price_alert_per_day'; update security.settings set value = 2 where key = 'price_block_per_day'`);
const price = (n, cents) => `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}', '4800777123454', '${B1}', '${today}', 'each', ${cents}, 'tag')`;
const recorded = async (name, kind, n) => { if ((await events(kind)) === n) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
await ok('first price goes in', 'authenticated', U3, price(1, 9900));
await recorded('crossing the alert line records a price_flood alert', 'price_flood', 1);
await ok('price at the limit goes in', 'authenticated', U3, price(2, 9900));
await recorded('reaching the limit records price_limit_reached', 'price_limit_reached', 1);
await refused('price past the daily limit is refused', 'authenticated', U3, price(3, 9900));
await refused('...also when it is part of a batch', 'authenticated', U3,
  `insert into public.price_sightings (client_id, barcode, branch_id, seen_on, price_type, unit_price_centavos, capture_method) values ('c0000000-0000-4000-8000-000000000199', '4800777123454', '${B1}', '${today}', 'each', 1, 'tag'), ('c0000000-0000-4000-8000-000000000198', '4800777123454', '${B1}', '${today}', 'each', 1, 'tag')`);
await ok('other accounts can still add prices', 'authenticated', U1, price(50, 9800));
await recorded('a second account crossing the line gets its own alert', 'price_flood', 2);
await db.exec(`update security.settings set value = 300 where key = 'price_alert_per_day'; update security.settings set value = 1000 where key = 'price_block_per_day'; delete from security.daily_counts where user_id = '${U3}'`);
await ok('limit reset: the account can add again', 'authenticated', U3, price(4, 9850));
await db.exec(`delete from security.daily_counts where user_id <> '00000000-0000-0000-0000-000000000000'`);
await ok('U2 adds the newest price', 'authenticated', U2, price(5, 9700));

// Pause: U2's prices vanish from the app and new ones are refused.
await ok('before pausing, U2\'s price is the latest', 'anon', null, `select unit_price_centavos from public.latest_prices where barcode = '4800777123454'`, (r) => r.rows[0]?.unit_price_centavos === 9700);
await db.exec(`insert into security.paused_accounts (user_id, reason) values ('${U2}', 'test: fake prices')`);
await ok('after pausing, the latest price is someone else\'s', 'anon', null, `select unit_price_centavos from public.latest_prices where barcode = '4800777123454'`, (r) => r.rows[0]?.unit_price_centavos === 9850);
await ok('a paused account\'s prices are hidden from signed-in phones too', 'authenticated', U1, `select count(*)::int n from public.price_sightings where unit_price_centavos = 9700`, (r) => r.rows[0]?.n === 0);
await refused('a paused account can\'t add prices', 'authenticated', U2, price(6, 9600));
await db.exec(`delete from security.paused_accounts where user_id = '${U2}'`);
await ok('unpaused: prices are back', 'anon', null, `select unit_price_centavos from public.latest_prices where barcode = '4800777123454'`, (r) => r.rows[0]?.unit_price_centavos === 9700);

// Deletes alert, unless marked as maintenance.
const delBefore = await events('rows_deleted');
await db.exec(`delete from public.price_sightings where client_id = 'c0000000-0000-4000-8000-000000000150'`);
if ((await events('rows_deleted')) === delBefore + 1) { pass++; console.log('PASS deleting a price records an alert'); } else { fail++; console.log('FAIL deleting a price records an alert'); }
await db.exec(`begin; set local abaseria.maintenance = 'on'; delete from public.price_sightings where client_id = 'c0000000-0000-4000-8000-000000000104'; commit;`);
if ((await events('rows_deleted')) === delBefore + 1) { pass++; console.log('PASS maintenance delete records no alert'); } else { fail++; console.log('FAIL maintenance delete records no alert'); }
await db.exec(`delete from public.price_sightings where id = -1`);
if ((await events('rows_deleted')) === delBefore + 1) { pass++; console.log('PASS a delete that removes nothing records no alert'); } else { fail++; console.log('FAIL a delete that removes nothing records no alert'); }
await db.exec(`create table public.staff_test (id int); create trigger w after insert or update or delete on public.staff_test for each statement execute function security.watch_changes(); insert into public.staff_test values (1); drop table public.staff_test;`);
if ((await events('watched_table_changed')) === 1) { pass++; console.log('PASS watched table change records an alert'); } else { fail++; console.log('FAIL watched table change records an alert'); }
await ok('alerts wait unsent when email isn\'t set up', 'postgres', null, `select count(*)::int n from security.events where sent`, (r) => r.rows[0]?.n === 0);

// Notices.
await db.exec(`insert into public.notices (kind, title_en, body_en, title_tl, body_tl) values ('incident', 'We''re sorry', 'Body', 'Paumanhin po', 'Katawan');
               insert into public.notices (title_en, body_en, ends_at) values ('Old', 'Expired', now() - interval '1 day');
               insert into public.notices (title_en, body_en, starts_at) values ('Later', 'Not yet', now() + interval '1 day');`);
await ok('logged-out phone sees only the current notice', 'anon', null, `select id, kind, title_en, body_en, title_tl, body_tl, starts_at, ends_at from public.notices`, (r) => r.rows.length === 1 && r.rows[0].title_tl === 'Paumanhin po');
await refused('phone adds a notice', 'authenticated', U1, `insert into public.notices (title_en, body_en) values ('x', 'y')`);
await refused('phone edits a notice', 'authenticated', U1, `update public.notices set title_en = 'x'`);
await refused('phone deletes a notice', 'authenticated', U1, `delete from public.notices`);

// Staff roles (013) ------------------------------------------------------------------------------------------
// Two Admins (like Brad and Jovie), a Data Entry volunteer added through the API, and U1 as a plain shopper.
const UA = 'aaaaaaaa-0000-4000-8000-00000000000a', UJ = 'aaaaaaaa-0000-4000-8000-00000000000b', UD = 'aaaaaaaa-0000-4000-8000-00000000000d';
await db.exec(`insert into auth.users values ('${UA}'), ('${UJ}'), ('${UD}');
               insert into public.staff (user_id, role) values ('${UA}', 'admin'), ('${UJ}', 'admin');`);
const staffCount = async () => Number((await one(`select count(*)::int n from public.staff`)).n);
const check = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
await ok('first Admins seeded by hand', 'postgres', null, `select role, trusted, added_by from public.staff where user_id = '${UA}'`,
  (r) => r.rows[0]?.role === 'admin' && r.rows[0]?.trusted === true && r.rows[0]?.added_by === null);
await ok('seeding records staff_changed alerts', 'postgres', null, `select count(*)::int n from security.events where kind = 'staff_changed'`, (r) => r.rows[0]?.n === 2);
for (const f of ['is_staff', 'staff_role', 'is_admin']) {
  await refused(`logged-out phone calls ${f}()`, 'anon', null, `select public.${f}()`);
  await ok(`${f}() is security definer with a fixed search path`, 'postgres', null,
    `select prosecdef, proconfig from pg_proc where proname = '${f}' and pronamespace = 'public'::regnamespace`,
    (r) => r.rows[0]?.prosecdef === true && String(r.rows[0]?.proconfig).includes('search_path'));
}
await refused('logged-out phone reads staff', 'anon', null, `select user_id from public.staff`);
await refused('logged-out phone adds staff', 'anon', null, `insert into public.staff (user_id, role) values ('${U2}', 'admin')`);
await ok('shopper reads staff: empty list', 'authenticated', U1, `select * from public.staff`, (r) => r.rows.length === 0);
await ok('shopper is not staff', 'authenticated', U1, `select public.is_staff() s, public.staff_role() r, public.is_admin() a`,
  (r) => r.rows[0]?.s === false && r.rows[0]?.r === null && r.rows[0]?.a === false);
const attempts = await events('staff_write_attempt');
await ok('shopper makes itself Admin: nothing added', 'authenticated', U1, `insert into public.staff (user_id, role) values ('${U1}', 'admin')`);
check('...staff table unchanged', (await staffCount()) === 2);
check('...and a staff_write_attempt alert is recorded', (await events('staff_write_attempt')) === attempts + 1);
await refused('shopper demotes an Admin', 'authenticated', U1, `update public.staff set role = 'data_entry' where user_id = '${UA}'`);
await refused('shopper removes an Admin', 'authenticated', U1, `delete from public.staff where user_id = '${UA}'`);
check('...both attempts recorded', (await events('staff_write_attempt')) === attempts + 3);

await ok('Admin adds a Data Entry volunteer through the API', 'authenticated', UA, `insert into public.staff (user_id, role) values ('${UD}', 'data_entry')`);
await ok('...stamped with who added it, trusted by default', 'postgres', null, `select added_by, trusted, trust_changed_by from public.staff where user_id = '${UD}'`,
  (r) => r.rows[0]?.added_by === UA && r.rows[0]?.trusted === true && r.rows[0]?.trust_changed_by === null);
check('...and an Admin\'s change is not an attempt', (await events('staff_write_attempt')) === attempts + 3);
await refused('Admin fakes added_by', 'authenticated', UA, `insert into public.staff (user_id, role, added_by) values ('${U2}', 'data_entry', '${UJ}')`);
await refused('unknown role', 'authenticated', UA, `insert into public.staff (user_id, role) values ('${U2}', 'owner')`);
await refused('account that doesn\'t exist', 'authenticated', UA, `insert into public.staff (user_id, role) values ('99999999-9999-4999-8999-999999999999', 'data_entry')`);
await ok('volunteer reads only their own row', 'authenticated', UD, `select user_id, role from public.staff`,
  (r) => r.rows.length === 1 && r.rows[0].user_id === UD && r.rows[0].role === 'data_entry');
await ok('volunteer\'s helpers', 'authenticated', UD, `select public.is_staff() s, public.staff_role() r, public.is_admin() a`,
  (r) => r.rows[0]?.s === true && r.rows[0]?.r === 'data_entry' && r.rows[0]?.a === false);
await refused('volunteer promotes themselves', 'authenticated', UD, `update public.staff set role = 'admin' where user_id = '${UD}'`);
await refused('volunteer turns their own trust back on', 'authenticated', UD, `update public.staff set trusted = true`);
await refused('volunteer removes their own row', 'authenticated', UD, `delete from public.staff where user_id = '${UD}'`);
await ok('...volunteer row unchanged', 'postgres', null, `select role from public.staff where user_id = '${UD}'`, (r) => r.rows[0]?.role === 'data_entry');
await ok('Admin reads every row', 'authenticated', UJ, `select user_id from public.staff`, (r) => r.rows.length === 3);
await ok('Admin switches trust off', 'authenticated', UJ, `update public.staff set trusted = false where user_id = '${UD}'`);
await ok('...stamped with who and when', 'postgres', null, `select trusted, trust_changed_by, trust_changed_at from public.staff where user_id = '${UD}'`,
  (r) => r.rows[0]?.trusted === false && r.rows[0]?.trust_changed_by === UJ && r.rows[0]?.trust_changed_at !== null);
await ok('changing role keeps the trust stamp', 'authenticated', UJ, `update public.staff set role = 'product_manager' where user_id = '${UD}'`);
await ok('...still stamped', 'postgres', null, `select trust_changed_by, added_by from public.staff where user_id = '${UD}'`,
  (r) => r.rows[0]?.trust_changed_by === UJ && r.rows[0]?.added_by === UA);
await refused('Admin moves a row to another account', 'authenticated', UA, `update public.staff set user_id = '${U2}' where user_id = '${UD}'`);

// The last Admin.
await refused('removing both Admins at once', 'authenticated', UA, `delete from public.staff where role = 'admin'`);
await ok('Admin demotes the other Admin', 'authenticated', UA, `update public.staff set role = 'product_manager' where user_id = '${UJ}'`);
await refused('the last Admin demotes themselves', 'authenticated', UA, `update public.staff set role = 'data_entry' where user_id = '${UA}'`);
await refused('the last Admin removes themselves', 'authenticated', UA, `delete from public.staff where user_id = '${UA}'`);
await refused('the last Admin\'s account is deleted', 'postgres', null, `delete from auth.users where id = '${UA}'`);
await ok('...still an Admin', 'postgres', null, `select count(*)::int n from public.staff where role = 'admin'`, (r) => r.rows[0]?.n === 1);
await db.exec(`update public.staff set role = 'admin' where user_id = '${UJ}'`);
await ok('with a second Admin, the first can step down', 'postgres', null,
  `update public.staff set role = 'product_manager' where user_id = '${UA}' returning role`, (r) => r.rows[0]?.role === 'product_manager');
await db.exec(`update public.staff set role = 'admin' where user_id = '${UA}'`);
await ok('Admin removes a volunteer', 'authenticated', UA, `delete from public.staff where user_id = '${UD}'`, (r) => (r.affectedRows ?? 0) === 1);
await db.exec(`insert into public.staff (user_id, role) values ('${UD}', 'data_entry')`);
await ok('a deleted account leaves the staff table', 'postgres', null, `delete from auth.users where id = '${UD}'`);
check('...row gone', (await staffCount()) === 2);
await ok('staff changes are recorded', 'postgres', null, `select count(*)::int n from security.events where kind = 'staff_changed' and detail ->> 'operation' = 'DELETE'`, (r) => r.rows[0]?.n >= 2);
await refused('signed-in phone reads the alerts', 'authenticated', UA, `select * from security.events`);

// Shopper profile and consents (015). U1 and U2 are shoppers, UA is an Admin.
const YEAR = new Date().getFullYear();
const sw = (p, g) => `insert into public.consents (purpose, granted, policy_version) values ('${p}', ${g}, '2026-11')`;
const basics = `insert into public.shopper_profiles (birth_year, gender, province_code, city_code)
                values (1988, 'woman', '0402100000', '0402109000')`;
await refused('logged-out phone reads profiles', 'anon', null, `select user_id from public.shopper_profiles`);
await refused('logged-out phone reads consents', 'anon', null, `select purpose from public.consents`);
await refused('logged-out phone adds a consent', 'anon', null, sw('profile', true));
await refused('logged-out phone calls has_consent', 'anon', null, `select public.has_consent('profile')`);
await ok('no row means off', 'authenticated', U1, `select public.has_consent('profile') p`, (r) => r.rows[0]?.p === false);
await refused('answers saved before the profile switch is on', 'authenticated', U1, basics);
await refused('research on before profile', 'authenticated', U1, sw('research', true));
await refused('offers on before profile', 'authenticated', U1, sw('offers', true));
await ok('profile switch on', 'authenticated', U1, sw('profile', true));
await ok('...has_consent says on', 'authenticated', U1, `select public.has_consent('profile') p`, (r) => r.rows[0]?.p === true);
await ok('offers on', 'authenticated', U1, sw('offers', true));
await ok('research on', 'authenticated', U1, sw('research', true));
await ok('2nd-visit answers saved', 'authenticated', U1, basics);
await ok('...birthday locked by the database', 'authenticated', U1, `select birthday_locked_at from public.shopper_profiles`, (r) => r.rows[0]?.birthday_locked_at != null);
await ok('3rd-visit answers saved', 'authenticated', U1,
  `update public.shopper_profiles set household_size_band = '3-4', has_kids_under_12 = 'yes', has_senior_60plus = 'no_answer',
     payday_pattern = 'kinsenas_katapusan', grocery_budget_pesos = 6000 where user_id = '${U1}'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('shopper reads own profile', 'authenticated', U1, `select gender, household_size_band from public.shopper_profiles`,
  (r) => r.rows.length === 1 && r.rows[0].gender === 'woman' && r.rows[0].household_size_band === '3-4');
await ok('my_consents shows the current switches', 'authenticated', U1, `select purpose, granted from public.my_consents order by purpose`,
  (r) => r.rows.map((x) => `${x.purpose}:${x.granted}`).join(',') === 'offers:true,profile:true,research:true');
await ok('another shopper sees no profiles', 'authenticated', U2, `select * from public.shopper_profiles`, (r) => r.rows.length === 0);
await ok('another shopper sees no consents', 'authenticated', U2, `select * from public.consents`, (r) => r.rows.length === 0);
await ok('staff see no profiles', 'authenticated', UA, `select * from public.shopper_profiles`, (r) => r.rows.length === 0);
await refused('another shopper changes the profile', 'authenticated', U2, `update public.shopper_profiles set gender = 'man' where user_id = '${U1}'`);
await refused('another shopper deletes the profile', 'authenticated', U2, `delete from public.shopper_profiles where user_id = '${U1}'`);
await ok('second shopper turns profile on', 'authenticated', U2, sw('profile', true));
await refused('shopper adds a profile for someone else', 'authenticated', U2, `insert into public.shopper_profiles (user_id, gender) values ('${U1}', 'man')`);
await refused('shopper adds a consent for someone else', 'authenticated', U2, `insert into public.consents (user_id, purpose, granted, policy_version) values ('${U1}', 'research', false, 'x')`);
await refused('shopper edits a consent row', 'authenticated', U1, `update public.consents set granted = false`);
await refused('shopper deletes a consent row', 'authenticated', U1, `delete from public.consents`);
await refused('shopper sets the birthday lock', 'authenticated', U1, `update public.shopper_profiles set birthday_locked_at = null`);
await refused('birth year changed after saving', 'authenticated', U1, `update public.shopper_profiles set birth_year = 1989 where user_id = '${U1}'`);
await ok('...birth year unchanged', 'authenticated', U1, `select birth_year from public.shopper_profiles`, (r) => r.rows[0]?.birth_year === 1988);
// 017: no birth month from the app until birthday offers launch.
await refused('app saves a birth month', 'authenticated', U1, `update public.shopper_profiles set birth_month = 3 where user_id = '${U1}'`);
await refused('app adds a profile with a birth month', 'authenticated', U2, `insert into public.shopper_profiles (birth_month, birth_year) values (5, 1990)`);
await refused('birth month without a year (support)', 'postgres', null, `insert into public.shopper_profiles (user_id, birth_month) values ('${U2}', 5)`);
await refused('under 18 is refused', 'authenticated', U2, `insert into public.shopper_profiles (birth_year) values (${YEAR - 17})`);
await refused('turning 18 sometime this year is refused (Dec 31 rule)', 'authenticated', U2, `insert into public.shopper_profiles (birth_year) values (${YEAR - 18})`);
await ok('an adult who skips the birthday is fine', 'authenticated', U2, `insert into public.shopper_profiles (gender) values ('no_answer')`);
await refused('a made-up answer', 'authenticated', U2, `update public.shopper_profiles set payday_pattern = 'whenever' where user_id = '${U2}'`);
await refused('a bad PSGC code', 'authenticated', U2, `update public.shopper_profiles set city_code = 'Imus' where user_id = '${U2}'`);
await ok('a month can be added later to a saved year (future birthday offers)', 'postgres', null,
  `update public.shopper_profiles set birth_month = 3 where user_id = '${U1}' returning birth_month, birth_year`, (r) => r.rows[0]?.birth_month === 3 && r.rows[0]?.birth_year === 1988);
await refused('clearing the year while a month is saved', 'authenticated', U1, `update public.shopper_profiles set birth_year = null where user_id = '${U1}'`);
await db.exec(`update public.shopper_profiles set birth_month = null where user_id = '${U1}'`);
await ok('shopper clears the birth year', 'authenticated', U1, `update public.shopper_profiles set birth_year = null where user_id = '${U1}'`, (r) => (r.affectedRows ?? 0) === 1);
await refused('...then a new year from the app needs support', 'authenticated', U1, `update public.shopper_profiles set birth_year = 1990 where user_id = '${U1}'`);
await ok('support corrects a birthday', 'postgres', null, `update public.shopper_profiles set birth_year = 1987 where user_id = '${U1}' returning birth_year, birthday_locked_at`,
  (r) => r.rows[0]?.birth_year === 1987 && r.rows[0]?.birthday_locked_at != null);
await ok('profile switch off', 'authenticated', U1, sw('profile', false));
await ok('...deletes the answers', 'postgres', null, `select count(*)::int n from public.shopper_profiles where user_id = '${U1}'`, (r) => r.rows[0]?.n === 0);
await ok('...and turns offers and research off', 'authenticated', U1, `select purpose, granted from public.my_consents order by purpose`,
  (r) => r.rows.map((x) => `${x.purpose}:${x.granted}`).join(',') === 'offers:false,profile:false,research:false');
await ok('...with the history kept', 'authenticated', U1, `select count(*)::int n from public.consents`, (r) => r.rows[0]?.n === 6);
await refused('answers after switching off', 'authenticated', U1, basics);
await ok('shopper deletes own profile', 'authenticated', U2, `delete from public.shopper_profiles where user_id = '${U2}'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('shopper answers again', 'authenticated', U2, `insert into public.shopper_profiles (gender) values ('man')`);
await ok('deleting an account', 'postgres', null, `delete from auth.users where id = '${U2}'`);
await ok('...removes the profile', 'postgres', null, `select count(*)::int n from public.shopper_profiles where user_id = '${U2}'`, (r) => r.rows[0]?.n === 0);
await ok('...keeps consent rows without the id', 'postgres', null, `select count(*)::int n from public.consents where user_id is null and purpose = 'profile'`, (r) => r.rows[0]?.n === 1);

// 016: guest (anonymous) sessions get nothing from the profile tables.
const UG = '44444444-4444-4444-8444-444444444444';
await db.exec(`insert into auth.users values ('${UG}')`);
async function asGuest(sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${UG}', false);
                 select set_config('request.jwt.claims', '{"sub":"${UG}","is_anonymous":true}', false); set role authenticated;`);
  try { return await db.query(sql); }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false);`); }
}
try { await asGuest(sw('profile', true)); fail++; console.log('FAIL guest turns the profile switch on was allowed'); }
catch (e) { pass++; console.log('PASS guest turns the profile switch on ::', e.message); }
try { await asGuest(`insert into public.shopper_profiles (gender) values ('man')`); fail++; console.log('FAIL guest saves answers was allowed'); }
catch (e) { pass++; console.log('PASS guest saves answers ::', e.message); }
await db.exec(`insert into public.consents (user_id, purpose, granted, policy_version) values ('${UG}', 'profile', true, 'x');
               insert into public.shopper_profiles (user_id, gender) values ('${UG}', 'man')`);
check('guest reads no consents', (await asGuest(`select * from public.consents`)).rows.length === 0);
check('guest reads no profile', (await asGuest(`select * from public.shopper_profiles`)).rows.length === 0);
check('guest deletes nothing', ((await asGuest(`delete from public.shopper_profiles`)).affectedRows ?? 0) === 0);
check('a real account still reads its own switches after 016', (await as('authenticated', U1, `select count(*)::int n from public.consents`)).rows[0]?.n === 6);

// 018: profile photos. U1 owns one; U3 is another shopper; UG is a guest session.
const PHOTO = (u) => `insert into storage.objects (bucket_id, name) values ('profile-photos', '${u}/photo')`;
await ok('photo bucket is private with limits', 'postgres', null, `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'profile-photos'`,
  (r) => r.rows[0]?.public === false && Number(r.rows[0]?.file_size_limit) === 204800 && r.rows[0]?.allowed_mime_types?.length === 2);
await ok('shopper uploads own photo', 'authenticated', U1, PHOTO(U1));
await ok('shopper reads own photo', 'authenticated', U1, `select name from storage.objects where bucket_id = 'profile-photos'`, (r) => r.rows.length === 1 && r.rows[0].name === `${U1}/photo`);
await ok('shopper replaces own photo', 'authenticated', U1, `update storage.objects set name = name where bucket_id = 'profile-photos' and name = '${U1}/photo'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('another shopper sees no photos', 'authenticated', U3, `select name from storage.objects where bucket_id = 'profile-photos'`, (r) => r.rows.length === 0);
await refused('another shopper uploads into someone else’s spot', 'authenticated', U3, PHOTO(U1));
await refused('another shopper replaces someone else’s photo', 'authenticated', U3, `update storage.objects set name = name where bucket_id = 'profile-photos'`);
await refused('another shopper deletes someone else’s photo', 'authenticated', U3, `delete from storage.objects where bucket_id = 'profile-photos'`);
await refused('shopper saves a second file', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('profile-photos', '${U1}/other')`);
await refused('shopper saves under another name', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('profile-photos', '${U1}/photo.jpg')`);
await refused('shopper moves the photo to another account', 'authenticated', U1, `update storage.objects set name = '${U3}/photo' where bucket_id = 'profile-photos' and name = '${U1}/photo'`);
await ok('logged-out phone sees no photos', 'anon', null, `select name from storage.objects where bucket_id = 'profile-photos'`, (r) => r.rows.length === 0);
await refused('logged-out phone uploads a photo', 'anon', null, PHOTO(U1));
try { await asGuest(PHOTO(UG)); fail++; console.log('FAIL guest uploads a photo was allowed'); }
catch (e) { pass++; console.log('PASS guest uploads a photo ::', e.message); }
check('guest sees no photos', (await asGuest(`select name from storage.objects where bucket_id = 'profile-photos'`)).rows.length === 0);
await refused('product images still need the server key', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('product-images', '${U1}/photo')`);
await ok('shopper deletes own photo', 'authenticated', U1, `delete from storage.objects where bucket_id = 'profile-photos' and name = '${U1}/photo'`, (r) => (r.affectedRows ?? 0) === 1);

// 019: nickname. U1's profile switch is off by now (turned off above), U3 is a fresh shopper.
await ok('U3 turns the profile switch on', 'authenticated', U3, sw('profile', true));
await ok('nickname saved', 'authenticated', U3, `insert into public.shopper_profiles (nickname) values ('Jovie')`);
await ok('...and read back', 'authenticated', U3, `select nickname from public.shopper_profiles`, (r) => r.rows[0]?.nickname === 'Jovie');
await ok('nickname changed', 'authenticated', U3, `update public.shopper_profiles set nickname = 'Ate Jo' where user_id = '${U3}'`, (r) => (r.affectedRows ?? 0) === 1);
await refused('nickname over 30 characters', 'authenticated', U3, `update public.shopper_profiles set nickname = '${'x'.repeat(31)}' where user_id = '${U3}'`);
await refused('nickname with spaces around it', 'authenticated', U3, `update public.shopper_profiles set nickname = ' Jo ' where user_id = '${U3}'`);
await refused('nickname with markup', 'authenticated', U3, `update public.shopper_profiles set nickname = '<b>Jo</b>' where user_id = '${U3}'`);
await refused('empty nickname', 'authenticated', U3, `update public.shopper_profiles set nickname = '' where user_id = '${U3}'`);
await ok('another shopper can’t read it', 'authenticated', U1, `select nickname from public.shopper_profiles where user_id = '${U3}'`, (r) => r.rows.length === 0);
await refused('logged-out phone can’t read it', 'anon', null, `select nickname from public.shopper_profiles`);
await ok('switching off deletes the nickname too', 'authenticated', U3, sw('profile', false));

// 020: monthly grocery budget in pesos. U3 turns the profile back on for these.
await ok('profile back on for the budget checks', 'authenticated', U3, sw('profile', true));
await ok('budget ₱1,000 saved', 'authenticated', U3, `insert into public.shopper_profiles (grocery_budget_pesos) values (1000)`);
await ok('budget ₱15,000 saved', 'authenticated', U3, `update public.shopper_profiles set grocery_budget_pesos = 15000 where user_id = '${U3}'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('...and read back', 'authenticated', U3, `select grocery_budget_pesos b from public.shopper_profiles`, (r) => r.rows[0]?.b === 15000);
await refused('budget between steps (₱6,500)', 'authenticated', U3, `update public.shopper_profiles set grocery_budget_pesos = 6500 where user_id = '${U3}'`);
await refused('budget above the wheel (₱16,000)', 'authenticated', U3, `update public.shopper_profiles set grocery_budget_pesos = 16000 where user_id = '${U3}'`);
await refused('budget of zero', 'authenticated', U3, `update public.shopper_profiles set grocery_budget_pesos = 0 where user_id = '${U3}'`);
await check('old budget range column is gone', (await db.query(`select 1 from information_schema.columns where table_name = 'shopper_profiles' and column_name = 'grocery_budget_band'`)).rows.length === 0);
await ok('switching off deletes the budget too', 'authenticated', U3, sw('profile', false));
await ok('...nothing left', 'authenticated', U3, `select * from public.shopper_profiles`, (r) => r.rows.length === 0);
await ok('...gone', 'postgres', null, `select count(*)::int n from public.shopper_profiles where user_id = '${U3}'`, (r) => r.rows[0]?.n === 0);

// 021: recipes. UA is an Admin; UP a new Product Manager, UC a new Collector (data_entry), U1 a shopper.
const UC = 'aaaaaaaa-0000-4000-8000-00000000000c', UP = 'aaaaaaaa-0000-4000-8000-00000000000e';
await db.exec(`insert into auth.users values ('${UC}'), ('${UP}');
               insert into public.staff (user_id, role) values ('${UC}', 'data_entry'), ('${UP}', 'product_manager');`);
const pid = Number((await one(`select id from public.products where barcode = '4800016644818'`)).id);
const recipe = (slug, status = 'draft') => `insert into public.recipes (slug, title_en, category, servings, status) values ('${slug}', 'Test ${slug}', 'chicken', 4, '${status}')`;
await ok('Collector adds a soy sauce ingredient', 'authenticated', UC, `insert into public.ingredients (name_en, unit_kind) values ('Soy sauce', 'volume')`);
await refused('same ingredient name, other capitals', 'authenticated', UC, `insert into public.ingredients (name_en, unit_kind) values ('SOY SAUCE', 'volume')`);
await refused('shopper adds an ingredient', 'authenticated', U1, `insert into public.ingredients (name_en, unit_kind) values ('Vinegar', 'volume')`);
const ing = Number((await one(`select id from public.ingredients where name_en = 'Soy sauce'`)).id);
await ok('Collector links a product', 'authenticated', UC, `insert into public.ingredient_products (ingredient_id, product_id, is_default) values (${ing}, ${pid}, true)`);
await refused('Collector marks a link sponsored', 'authenticated', UC, `update public.ingredient_products set is_sponsored = true where ingredient_id = ${ing}`);
await refused('Collector adds a sponsored link', 'authenticated', UC, `insert into public.ingredient_products (ingredient_id, product_id, is_sponsored) values (${ing}, ${pid}, true)`);
await ok('logged-out phone reads ingredient links', 'anon', null, `select product_id, is_default from public.ingredient_products`, (r) => r.rows.length === 1 && r.rows[0].is_default === true);
await ok('Collector adds a draft recipe', 'authenticated', UC, recipe('chicken-adobo'));
await ok('...stamped with who added it', 'postgres', null, `select created_by from public.recipes where slug = 'chicken-adobo'`, (r) => r.rows[0]?.created_by === UC);
await refused('Collector adds a published recipe', 'authenticated', UC, recipe('pork-sinigang', 'published'));
const rid = Number((await one(`select id from public.recipes where slug = 'chicken-adobo'`)).id);
await ok('Collector adds a priced line', 'authenticated', UC, `insert into public.recipe_ingredients (recipe_id, position, display_text, qty, unit, ingredient_id) values (${rid}, 1, '1/2 cup toyo', 0.5, 'cup', ${ing})`);
await ok('Collector adds a to-taste line', 'authenticated', UC, `insert into public.recipe_ingredients (recipe_id, position, display_text, unit) values (${rid}, 2, 'Salt to taste', 'to_taste')`);
await refused('to-taste line with an amount', 'authenticated', UC, `insert into public.recipe_ingredients (recipe_id, position, display_text, qty, unit) values (${rid}, 3, 'Salt', 1, 'to_taste')`);
await refused('unknown unit', 'authenticated', UC, `insert into public.recipe_ingredients (recipe_id, position, display_text, qty, unit) values (${rid}, 3, 'Oil', 1, 'glug')`);
await refused('bad slug', 'authenticated', UC, recipe('Chicken Adobo!'));
await refused('unknown category', 'authenticated', UC, `insert into public.recipes (slug, title_en, category, servings) values ('x', 'X', 'lamb', 2)`);
await refused('unknown diet', 'authenticated', UC, `insert into public.recipes (slug, title_en, category, servings, diets) values ('y', 'Y', 'pork', 2, array['paleo'])`);
await ok('Collector sends it for review', 'authenticated', UC, `update public.recipes set status = 'pending' where id = ${rid}`, (r) => (r.affectedRows ?? 0) === 1);
await refused('Collector publishes it', 'authenticated', UC, `update public.recipes set status = 'published' where id = ${rid}`);
await ok('logged-out phone can\'t see a pending recipe', 'anon', null, `select id from public.recipes`, (r) => r.rows.length === 0);
await ok('...or its lines', 'anon', null, `select id from public.recipe_ingredients`, (r) => r.rows.length === 0);
await ok('shopper can\'t see it either', 'authenticated', U1, `select id from public.recipes`, (r) => r.rows.length === 0);
await ok('staff can', 'authenticated', UP, `select id from public.recipes`, (r) => r.rows.length === 1);
await refused('shopper edits a recipe', 'authenticated', U1, `update public.recipes set title_en = 'x' where id = ${rid}`);
await refused('shopper adds a line', 'authenticated', U1, `insert into public.recipe_ingredients (recipe_id, position, display_text, unit) values (${rid}, 4, 'x', 'to_taste')`);
await ok('Product Manager publishes it', 'authenticated', UP, `update public.recipes set status = 'published' where id = ${rid}`, (r) => (r.affectedRows ?? 0) === 1);
await ok('...published_at set, created_by kept', 'postgres', null, `select published_at, created_by from public.recipes where id = ${rid}`, (r) => r.rows[0]?.published_at != null && r.rows[0]?.created_by === UC);
await ok('logged-out phone reads the published recipe', 'anon', null, `select slug, title_en, servings from public.recipes`, (r) => r.rows.length === 1 && r.rows[0].slug === 'chicken-adobo');
await ok('...and its 2 lines', 'anon', null, `select display_text from public.recipe_ingredients where recipe_id = ${rid}`, (r) => r.rows.length === 2);
await refused('logged-out phone reads who added it', 'anon', null, `select created_by from public.recipes`);
await refused('Collector edits it once published', 'authenticated', UC, `update public.recipes set title_en = 'Changed' where id = ${rid}`);
await refused('...or its lines', 'authenticated', UC, `update public.recipe_ingredients set display_text = 'Changed' where recipe_id = ${rid}`);
await refused('Collector deletes a recipe', 'authenticated', UC, `delete from public.recipes where id = ${rid}`);
await ok('import with the server key publishes directly', 'postgres', null, recipe('pork-sinigang', 'published'));
await ok('...a second one', 'postgres', null, recipe('ginisang-monggo', 'published'));
await refused('Product Manager deletes two at once', 'authenticated', UP, `delete from public.recipes where slug in ('pork-sinigang', 'ginisang-monggo')`);
await ok('...both still there', 'postgres', null, `select count(*)::int n from public.recipes`, (r) => r.rows[0]?.n === 3);
await ok('Product Manager deletes one', 'authenticated', UP, `delete from public.recipes where slug = 'pork-sinigang'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('Admin deletes two at once', 'authenticated', UA, `delete from public.recipes where slug in ('chicken-adobo', 'ginisang-monggo')`, (r) => (r.affectedRows ?? 0) === 2);
await ok('...lines go with the recipe', 'postgres', null, `select count(*)::int n from public.recipe_ingredients`, (r) => r.rows[0]?.n === 0);
await refused('phone uploads a recipe image', 'authenticated', UA, `insert into storage.objects (bucket_id, name) values ('recipe-images', 'x.webp')`);

// 024: tester feedback. U1 and U3 are shoppers, UP a Product Manager, UA an Admin, UG a guest session.
const SHOT = (u, id = 'b1b2c3d4-0000-4000-8000-000000000001', ext = 'webp') => `${u}/${id}.${ext}`;
const fb = (kind, msg, cols = '', vals = '') => `insert into public.feedback (kind, message, app_env${cols ? ', ' + cols : ''}) values ('${kind}', '${msg}', 'dev'${vals ? ', ' + vals : ''})`;
const fbAlerts = await events('tester_feedback');
await ok('screenshot bucket is private with limits', 'postgres', null, `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'feedback-screenshots'`,
  (r) => r.rows[0]?.public === false && Number(r.rows[0]?.file_size_limit) === 1048576 && r.rows[0]?.allowed_mime_types?.length === 2);
await ok('shopper uploads a screenshot', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(U1)}')`);
await ok('shopper uploads a JPEG screenshot', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(U1, 'b1b2c3d4-0000-4000-8000-000000000002', 'jpg')}')`);
await refused('shopper uploads into another shopper’s folder', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(U3)}')`);
await refused('shopper uploads a file with a made-up name', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${U1}/bug.webp')`);
await refused('shopper uploads a PNG name', 'authenticated', U1, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(U1, 'b1b2c3d4-0000-4000-8000-000000000003', 'png')}')`);
await refused('logged-out phone uploads a screenshot', 'anon', null, `insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(U1, 'b1b2c3d4-0000-4000-8000-000000000004')}')`);
try { await asGuest(`insert into storage.objects (bucket_id, name) values ('feedback-screenshots', '${SHOT(UG)}')`); fail++; console.log('FAIL guest uploads a screenshot was allowed'); }
catch (e) { pass++; console.log('PASS guest uploads a screenshot ::', e.message); }
await refused('shopper replaces a screenshot', 'authenticated', U1, `update storage.objects set name = name where bucket_id = 'feedback-screenshots'`);
await refused('shopper deletes a screenshot', 'authenticated', U1, `delete from storage.objects where bucket_id = 'feedback-screenshots'`);
await ok('shopper sees own screenshots', 'authenticated', U1, `select name from storage.objects where bucket_id = 'feedback-screenshots'`, (r) => r.rows.length === 2);
await ok('another shopper sees none', 'authenticated', U3, `select name from storage.objects where bucket_id = 'feedback-screenshots'`, (r) => r.rows.length === 0);
await ok('staff see them all', 'authenticated', UP, `select name from storage.objects where bucket_id = 'feedback-screenshots'`, (r) => r.rows.length === 2);
await ok('shopper sends a problem with a screenshot', 'authenticated', U1, fb('problem', 'Wrong price on Lucky Me at Puregold Imus', 'area, screenshot_path, app_build, device, screen', `'scan', '${SHOT(U1)}', 'abc1234 2026-11-20', 'Android 14; POCO C61', '360x800 @2'`));
await ok('...stamped as theirs, status new', 'postgres', null, `select user_id, status, handled_by from public.feedback`, (r) => r.rows.length === 1 && r.rows[0].user_id === U1 && r.rows[0].status === 'new' && r.rows[0].handled_by === null);
await ok('...and Brad gets an alert with only the id', 'postgres', null, `select detail from security.events where kind = 'tester_feedback' order by id desc limit 1`,
  (r) => r.rows[0]?.detail?.feedback_id != null && r.rows[0]?.detail?.message === undefined);
check('one alert per message', (await events('tester_feedback')) === fbAlerts + 1);
await ok('a suggestion with no screenshot or area', 'authenticated', U3, fb('suggestion', 'Dark mode please'));
await refused('unknown kind', 'authenticated', U1, fb('rant', 'Hello there'));
await refused('unknown area', 'authenticated', U1, fb('comment', 'Hello there', 'area', `'checkout'`));
await refused('message too short', 'authenticated', U1, fb('comment', ' a '));
await refused('message over 2,000 characters', 'authenticated', U1, `insert into public.feedback (kind, message, app_env) values ('comment', repeat('x', 2001), 'dev')`);
await refused('screenshot from another shopper’s folder', 'authenticated', U3, fb('problem', 'Look at this', 'screenshot_path', `'${SHOT(U1)}'`));
await refused('feedback sent as someone else', 'authenticated', U3, `insert into public.feedback (user_id, kind, message, app_env) values ('${U1}', 'comment', 'Not me', 'dev')`);
await refused('shopper sets the status', 'authenticated', U1, `insert into public.feedback (kind, message, app_env, status) values ('comment', 'Fixed already', 'dev', 'fixed')`);
await refused('logged-out phone sends feedback', 'anon', null, fb('comment', 'Hello there'));
try { await asGuest(fb('comment', 'Hello there')); fail++; console.log('FAIL guest sends feedback was allowed'); }
catch (e) { pass++; console.log('PASS guest sends feedback ::', e.message); }
await ok('shopper reads only their own', 'authenticated', U1, `select kind from public.feedback`, (r) => r.rows.length === 1 && r.rows[0].kind === 'problem');
await refused('logged-out phone reads feedback', 'anon', null, `select id from public.feedback`);
check('guest reads no feedback', (await asGuest(`select id from public.feedback`)).rows.length === 0);
await refused('shopper edits their message', 'authenticated', U1, `update public.feedback set message = 'changed'`);
await refused('shopper marks it fixed', 'authenticated', U1, `update public.feedback set status = 'fixed'`);
await refused('shopper deletes it', 'authenticated', U1, `delete from public.feedback`);
await ok('staff read everyone’s', 'authenticated', UP, `select id from public.feedback`, (r) => r.rows.length === 2);
await ok('Product Manager marks one seen with a note', 'authenticated', UP, `update public.feedback set status = 'seen', staff_note = 'Checking Puregold price' where kind = 'problem'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('...stamped with who and when', 'postgres', null, `select handled_by, handled_at from public.feedback where kind = 'problem'`, (r) => r.rows[0]?.handled_by === UP && r.rows[0]?.handled_at != null);
await refused('staff rewrite the message', 'authenticated', UP, `update public.feedback set message = 'changed'`);
await refused('unknown status', 'authenticated', UP, `update public.feedback set status = 'maybe'`);
await refused('Product Manager deletes feedback', 'authenticated', UP, `delete from public.feedback`);
await ok('Admin deletes one', 'authenticated', UA, `delete from public.feedback where kind = 'suggestion'`, (r) => (r.affectedRows ?? 0) === 1);
await refused('Product Manager deletes a screenshot', 'authenticated', UP, `delete from storage.objects where bucket_id = 'feedback-screenshots'`);
await ok('Admin deletes a screenshot', 'authenticated', UA, `delete from storage.objects where bucket_id = 'feedback-screenshots' and name = '${SHOT(U1, 'b1b2c3d4-0000-4000-8000-000000000002', 'jpg')}'`, (r) => (r.affectedRows ?? 0) === 1);
await db.exec(`insert into public.feedback (user_id, kind, message, app_env) select '${U3}', 'comment', 'Bulk ' || g, 'dev' from generate_series(1, 19) g`);
await ok('20th message today still goes', 'authenticated', U3, fb('comment', 'Number twenty'));
await refused('21st message today refused', 'authenticated', U3, fb('comment', 'Number twenty-one'));
await ok('feedback rows go with the account (cascade)', 'postgres', null, `select confdeltype from pg_constraint where conrelid = 'public.feedback'::regclass and contype = 'f' and conkey = array[(select attnum from pg_attribute where attrelid = 'public.feedback'::regclass and attname = 'user_id')]`, (r) => r.rows[0]?.confdeltype === 'c');

// 026: TikTok link per recipe.
await ok('Admin adds a recipe with a TikTok link', 'authenticated', UA, `insert into public.recipes (slug, title_en, category, servings, tiktok_url) values ('tt-test', 'TT', 'chicken', 2, 'https://www.tiktok.com/@abaseria/video/1')`, (r) => (r.affectedRows ?? 0) === 1);
await refused('a link that isn’t TikTok', 'authenticated', UA, `insert into public.recipes (slug, title_en, category, servings, tiktok_url) values ('tt-bad', 'TT', 'chicken', 2, 'https://example.com/x')`);
await ok('logged-out phone may read the TikTok column', 'anon', null, `select tiktok_url from public.recipes limit 1`);

// 027: game progress and standing.
const prog = (g, l, p) => `insert into public.game_progress (game, level, points) values ('${g}', ${l}, ${p})`;
const standingSql = `select players, behind from public.game_standing('tugma')`;
await ok('shopper joins a ranking', 'authenticated', U1, prog('tugma', 5, 400));
await ok('another joins', 'authenticated', U3, prog('tugma', 2, 150));
await refused('more points than the levels allow', 'authenticated', U3, prog('presyo', 1, 101));
await refused('level over 100', 'authenticated', U3, prog('kasya', 101, 100));
await refused('joining as someone else', 'authenticated', U3, `insert into public.game_progress (user_id, game, level, points) values ('${U1}', 'kasya', 1, 1)`);
await ok('shopper reads only their own row', 'authenticated', U1, `select points from public.game_progress`, (r) => r.rows.length === 1 && r.rows[0].points === 400);
await ok('standing counts the others without showing them', 'authenticated', U1, standingSql, (r) => r.rows[0]?.players === 2 && r.rows[0]?.behind === 1);
await ok('shopper who has not joined gets nothing', 'authenticated', UP, standingSql, (r) => r.rows.length === 0);
await refused('logged-out phone asks for a standing', 'anon', null, standingSql);
await refused('logged-out phone reads progress', 'anon', null, `select * from public.game_progress`);
try { await asGuest(prog('tugma', 1, 1)); fail++; console.log('FAIL guest joins a ranking was allowed'); }
catch (e) { pass++; console.log('PASS guest joins a ranking ::', e.message); }
await ok('shopper updates their own', 'authenticated', U3, `update public.game_progress set level = 9, points = 800`, (r) => (r.affectedRows ?? 0) === 1);
await ok('shopper leaves', 'authenticated', U3, `delete from public.game_progress`, (r) => (r.affectedRows ?? 0) === 1);

// 028: family sharing. U1 owns; U3 is invited by email; UP is a stranger.
async function asEmail(uid, email, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false);
                 select set_config('request.jwt.claims', '{"sub":"${uid}","email":"${email}"}', false); set role authenticated;`);
  try { return await db.query(sql); }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claims', '', false);`); }
}
const tryEmail = async (uid, email, sql) => { try { return await asEmail(uid, email, sql); } catch { return null; } };
await ok('shopper starts a family', 'authenticated', U1, `insert into public.families (name) values ('Santos')`);
const fam = (await one(`select id from public.families`)).id;
await refused('a second family for the same owner', 'authenticated', U1, `insert into public.families (name) values ('Again')`);
await ok('owner invites by email', 'authenticated', U1, `insert into public.family_members (family_id, email, name) values ('${fam}', 'lola@example.com', 'Lola')`);
await refused('invite sets someone’s account directly', 'authenticated', U1, `insert into public.family_members (family_id, email, name, user_id) values ('${fam}', 'x@example.com', 'X', '${UP}')`);
await refused('stranger invites into the family', 'authenticated', UP, `insert into public.family_members (family_id, email, name) values ('${fam}', 'me@example.com', 'Me')`);
await ok('owner shares the list', 'authenticated', U1, `update public.families set list = '[{"label":"Toyo"}]', shared_at = now()`, (r) => (r.affectedRows ?? 0) === 1);
check('invited but not joined reads nothing', (await tryEmail(U3, 'lola@example.com', `select * from public.families`))?.rows.length === 0);
check('invited email sees the invitation', (await tryEmail(U3, 'lola@example.com', `select * from public.family_invites()`))?.rows.length === 1);
check('another email sees none', (await tryEmail(UP, 'other@example.com', `select * from public.family_invites()`))?.rows.length === 0);
check('another email can’t join', (await tryEmail(UP, 'other@example.com', `select public.family_join('${fam}') j`))?.rows[0]?.j === false);
check('invited email joins', (await tryEmail(U3, 'lola@example.com', `select public.family_join('${fam}') j`))?.rows[0]?.j === true);
await ok('member reads the shared list', 'authenticated', U3, `select list from public.families`, (r) => r.rows.length === 1);
await refused('member changes the list', 'authenticated', U3, `update public.families set list = '[]'`);
await refused('member deletes the family', 'authenticated', U3, `delete from public.families`);
await ok('member asks for something', 'authenticated', U3, `insert into public.family_requests (family_id, kind, label) values ('${fam}', 'want', 'Gatas')`);
await refused('member approves their own', 'authenticated', U3, `update public.family_requests set status = 'added'`);
await refused('stranger asks', 'authenticated', UP, `insert into public.family_requests (family_id, kind, label) values ('${fam}', 'want', 'Spam')`);
await ok('stranger sees no family', 'authenticated', UP, `select * from public.families`, (r) => r.rows.length === 0);
await ok('...or members', 'authenticated', UP, `select * from public.family_members`, (r) => r.rows.length === 0);
await ok('...or requests', 'authenticated', UP, `select * from public.family_requests`, (r) => r.rows.length === 0);
await refused('logged-out phone reads families', 'anon', null, `select * from public.families`);
await refused('logged-out phone asks for invites', 'anon', null, `select * from public.family_invites()`);
try { await asGuest(`insert into public.families (name) values ('Guest')`); fail++; console.log('FAIL guest starts a family was allowed'); }
catch (e) { pass++; console.log('PASS guest starts a family ::', e.message); }
await ok('owner answers', 'authenticated', U1, `update public.family_requests set status = 'added'`, (r) => (r.affectedRows ?? 0) === 1);
await refused('member marks it bought', 'authenticated', U3, `update public.family_requests set status = 'bought'`);
await ok('owner marks it bought', 'authenticated', U1, `update public.family_requests set status = 'bought' where status = 'added'`, (r) => (r.affectedRows ?? 0) === 1);
await ok('member hears it was bought', 'authenticated', U3, `select label from public.family_requests where status = 'bought'`, (r) => r.rows.length === 1);
await ok('member leaves', 'authenticated', U3, `delete from public.family_members`, (r) => (r.affectedRows ?? 0) === 1);
await ok('...and reads nothing after', 'authenticated', U3, `select * from public.families`, (r) => r.rows.length === 0);
await ok('...nor their old requests', 'authenticated', U3, `select * from public.family_requests`, (r) => r.rows.length === 0);
await db.exec(`insert into public.family_members (family_id, email, name) select '${fam}', 'm' || g || '@example.com', 'M' from generate_series(1, 10) g`);
await refused('11th member', 'authenticated', U1, `insert into public.family_members (family_id, email, name) values ('${fam}', 'more@example.com', 'More')`);
await ok('owner ends the family', 'authenticated', U1, `delete from public.families`, (r) => (r.affectedRows ?? 0) === 1);
await ok('...everything goes with it', 'postgres', null, `select (select count(*) from public.family_members)::int + (select count(*) from public.family_requests)::int n`, (r) => r.rows[0]?.n === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
