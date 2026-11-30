-- Repoints active glossary link terms that still point at a MERGED tag, so the
-- inline links they produce land on a page that renders instead of a
-- redirect. This is the one row-level zero-invariant from the 2026-10-20
-- `Pipeline Health Check` report that was still red on 2026-11-29; the other
-- four (merge chains, description whitespace, a scrape timestamp, events on a
-- venue over 100 km away) were measured at 0 that day and are not touched.
--
-- Dry-run on prod in a rolled-back transaction, 2026-11-29: 6 terms before,
-- 0 after. Each resolves to an ACTIVE row in ONE hop, so nothing is created
-- and no sense is chosen:
--   ballroom -> ballroom-culture, dark-room -> darkroom,
--   gender-roles -> gender-role, heterosexual -> heterosexuality,
--   pansexual -> pansexuality, questioning -> questioning-sexuality-and-gender
--
-- Guarded on the defect, so a concurrent fix turns this into a no-op instead
-- of aborting `db push`; the postcondition asserts the reached state over the
-- whole table, not this file's own writes.
select set_config('app.actor', 'migration:99991796020998_glossary_terms_off_merged_tags', true);

update public.glossary_link_terms t
   set tag_id = term.terminal_id
  from (
    select t2.id as term_id, m.id as terminal_id
      from public.glossary_link_terms t2
      join public.unified_tags g on g.id = t2.tag_id
      join public.unified_tags m on m.id = g.merged_into_id
     where t2.status = 'active'
       and g.merged_into_id is not null
       and m.status = 'active'
       and m.merged_into_id is null
  ) as term
 where t.id = term.term_id;

do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
    from public.glossary_link_terms t
    join public.unified_tags g on g.id = t.tag_id
   where t.status = 'active'
     and g.merged_into_id is not null;
  if v_bad <> 0 then
    raise exception 'P1 failed: % active glossary term(s) still point at a merged tag', v_bad;
  end if;
end
$verify$;
