-- Remove five kink/feature tags that the retired kink_tag_fill wrote onto
-- public events without anything in the event's own text supporting them.
--
-- Background (measured 2026-12-23): the old fill (2026-11-24 to 2026-12-14)
-- saved no evidence. Since 20261214092351 kink tags come from
-- entity_tag_rules with a stored excerpt, and run_kink_tag_fill is a wrapper
-- around run_entity_tag_reconcile. 423 legacy kink/feature assignments without
-- evidence remain on events; 401 are on events no reader sees (over,
-- cancelled or hidden). Of the 22 on public events, 17 are supported by the
-- event's own text (fist parties, "cuir, latex" fetish nights). These five
-- are not, read by hand:
--   Hannover CSD 2027          leather    a Pride demonstration and street festival
--   Lisbon Bear Pride 2027     leather    a bear week; no leather in the text
--   Keller Pig                 fisting    text names smoking room and cloakrooms only
--   Keller Pig                 piss-play  same
--   After Work Sex             darkroom   text describes a cruising evening, no darkroom
--
-- Each removal is guarded: it runs only while the tag is still a legacy
-- assignment without evidence, so a tag a person or the rule engine has since
-- confirmed stays. Removing a slug from events.tags drops the assignment
-- and opens no proposal (dry run on prod, rolled back).
do $$
declare
  r record;
  v_removed integer := 0;
begin
  perform set_config('app.actor', 'migration:999917980035332_kink_legacy_tags_without_evidence', true);
  for r in
    select * from (values
      ('88e68ae2-3b35-4b77-a607-63bceaee6387'::uuid, 'leather'),
      ('d9ce7696-6b7e-4054-abef-78cf4d6ffbce'::uuid, 'leather'),
      ('83a51b13-4ec0-4d2d-88e9-71cc13f64e63'::uuid, 'fisting'),
      ('83a51b13-4ec0-4d2d-88e9-71cc13f64e63'::uuid, 'piss-play'),
      ('e436acc0-2894-4bf2-8540-fe76ee94d960'::uuid, 'darkroom')
    ) v(event_id, slug)
  loop
    update public.events e
       set tags = array_remove(e.tags, r.slug)
     where e.id = r.event_id
       and r.slug = any(e.tags)
       and exists (
         select 1 from public.unified_tag_assignments a
         join public.unified_tags t on t.id = a.tag_id
         where a.entity_type = 'event' and a.entity_id = r.event_id and t.slug = r.slug
           and a.assignment_source = 'legacy' and a.evidence is null);
    if found then v_removed := v_removed + 1; end if;
  end loop;
  raise notice 'kink legacy cleanup: removed % of 5', v_removed;
end $$;

do $verify$
declare v_left integer;
begin
  -- None of the five may remain as an unevidenced legacy assignment.
  select count(*) into v_left
  from (values
    ('88e68ae2-3b35-4b77-a607-63bceaee6387'::uuid, 'leather'),
    ('d9ce7696-6b7e-4054-abef-78cf4d6ffbce'::uuid, 'leather'),
    ('83a51b13-4ec0-4d2d-88e9-71cc13f64e63'::uuid, 'fisting'),
    ('83a51b13-4ec0-4d2d-88e9-71cc13f64e63'::uuid, 'piss-play'),
    ('e436acc0-2894-4bf2-8540-fe76ee94d960'::uuid, 'darkroom')
  ) v(event_id, slug)
  join public.unified_tags t on t.slug = v.slug
  join public.unified_tag_assignments a on a.tag_id = t.id and a.entity_type = 'event'
   and a.entity_id = v.event_id and a.assignment_source = 'legacy' and a.evidence is null;
  if v_left <> 0 then
    raise exception 'kink legacy cleanup: % unevidenced assignments remain', v_left;
  end if;
end $verify$;
