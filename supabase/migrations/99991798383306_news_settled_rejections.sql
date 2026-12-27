-- Recognise a feed item that was already rejected and has not changed.
--
-- ux_ingestion_staging_source_target_idem leaves rejected rows out, so every fetch
-- stored a rejected item again and paid the whole pipeline (LLM included) for it.
-- Measured 2026-12-27 over 30 days of rss-news: 12,479 of 20,007 rows were repeats of
-- an unchanged item, one of them 135 times ("queer - Britannica", 16 characters: 16x).
--
-- An item (same source, same source id, same title and text) is settled after
--   1 rejection when the answer cannot change: the validator refused it (1,334 repeats,
--     0 published), a person refused it, or the feed supplies under 80 characters;
--   3 rejections when a model judged it. Its verdicts vary: 22% of second and 17% of
--     third attempts were published, so an item keeps those two.
-- A changed title or text is a new item to this function. The caller fails open.

create or replace function public.news_settled_rejections(p_source_name text, p_items jsonb)
returns table (source_entity_id text, rejections integer)
language sql
stable
security definer
set search_path = ''
as $fn$
  with items as (
    select distinct on (i->>'id') i->>'id' as id,
      regexp_replace(concat_ws('|', btrim(i->>'title'), btrim(i->>'content'), btrim(i->>'excerpt')), '\s+', ' ', 'g') as fp,
      length(btrim(coalesce(nullif(i->>'content', ''), i->>'excerpt', ''))) as len
    from jsonb_array_elements(p_items) i
    where nullif(i->>'id', '') is not null
  )
  select items.id, count(*)::integer
  from items
  join public.ingestion_staging s
    on s.source_name = p_source_name
   and s.source_entity_id = items.id
   and s.target_table = 'news_articles'
   and s.disposition = 'rejected'
   and regexp_replace(concat_ws('|', btrim(s.raw_data->>'title'), btrim(s.raw_data->>'content'), btrim(s.raw_data->>'excerpt')), '\s+', ' ', 'g') = items.fp
  group by items.id, items.len
  having items.len < 80
      or bool_or(s.ai_validation_status = 'rejected')
      or bool_or(s.reviewed_by is not null)
      or count(*) >= 3
$fn$;

revoke all on function public.news_settled_rejections(text, jsonb) from public, anon, authenticated;
grant execute on function public.news_settled_rejections(text, jsonb) to service_role;

notify pgrst, 'reload schema';
