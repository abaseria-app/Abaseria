-- 029: a family request can be marked bought, so the asker hears it's on the way to the pantry (Dec 4, 2026).
-- Run once in each project, dev first, after 028. Safe to run twice. Changes no existing data.
alter table public.family_requests drop constraint if exists family_requests_status_check;
alter table public.family_requests add constraint family_requests_status_check check (status in ('waiting', 'added', 'skipped', 'bought'));
