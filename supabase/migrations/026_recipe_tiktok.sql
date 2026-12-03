-- 026: a TikTok link per recipe (Dec 4, 2026), beside youtube_id from 021.
-- Run once in each project, dev first. Safe to run twice. Changes no existing data.
alter table public.recipes add column if not exists tiktok_url text
  check (tiktok_url is null or (tiktok_url ~ '^https://(www\.|vm\.|vt\.)?tiktok\.com/[^[:space:]]+$' and char_length(tiktok_url) <= 300));
comment on column public.recipes.tiktok_url is 'A TikTok video for this recipe, opened in TikTok (026).';

-- 021 lists the recipe columns the app may read one by one, so the new one needs its own grant.
grant select (tiktok_url) on public.recipes to anon, authenticated;
grant insert (tiktok_url), update (tiktok_url) on public.recipes to authenticated;
