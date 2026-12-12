-- 030: cuisine, extra shelves and two more diet tags for recipes (already applied to prod on Dec 12, 2026).
alter table public.recipes add column if not exists cuisine text;
alter table public.recipes drop constraint if exists recipes_cuisine_check;
alter table public.recipes add constraint recipes_cuisine_check check (cuisine is null or cuisine in ('Filipino','Chinese','Japanese','Korean','Thai','Indian','Italian','Spanish','American','Mexican','Middle Eastern','Southeast Asian','European','Other'));

-- A recipe keeps its main category and can also show under others (a chicken pasta: chicken + pasta).
alter table public.recipes add column if not exists extra_categories text[] not null default '{}';
alter table public.recipes drop constraint if exists recipes_extra_categories_check;
alter table public.recipes add constraint recipes_extra_categories_check check (extra_categories <@ array['chicken','pork','beef','fish','seafoods','vegetables','pasta','rice','others']::text[]);

alter table public.recipes drop constraint if exists recipes_diets_check;
alter table public.recipes add constraint recipes_diets_check check (diets <@ array['keto','vegan','vegetarian','high_protein','pescatarian','dairy_free']::text[]);

-- 021 lists the recipe columns the app may read one by one, so the new ones need their own grants.
grant select (cuisine, extra_categories) on public.recipes to anon, authenticated;
grant insert (cuisine, extra_categories), update (cuisine, extra_categories) on public.recipes to authenticated;
