-- Merge 16 duplicate legal milestones (owner-approved 2026-11-29).
--
-- Each pair is a curated national milestone (kept) and an entry imported from a
-- general timeline describing the same law (dropped). The kept milestone's
-- description already covers the dropped one's event. Review file:
-- outputs/ux-content-type-review-2026-11-27/milestone-duplicate-pairs.md.
--
-- _milestone_merge_core moves links, adds a slug redirect from the dropped
-- slug, sets duplicate_of_id and writes a schema:1 audit row, so every merge
-- can be undone with unmerge_entities(audit_id).
--
-- Soft preconditions: a pair whose drop is already merged into its keep is
-- skipped; a pair whose rows no longer exist is skipped with a notice. The
-- postcondition checks the end state.

do $merge$
declare r record; v_keep uuid; v_drop uuid; v_drop_dup uuid;
begin
  for r in select * from (values
    ('decrim-spanien-1978-12-26', '1979-spain-decriminalizes-homosexuality'),
    ('decrim-singapur-2023-01-03', '2022-singapore-repeals-section-377a'),
    ('ehe-norwegen-2009-01-01', '2008-norway-passes-gender-neutral-marriage-law'),
    ('ehe-luxemburg-2015-01-01', '2014-luxembourg-passes-same-sex-marriage-law'),
    ('ehe-australien-2017-12-09', '2018-australia-legalizes-same-sex-marriage'),
    ('ehe-nordirland-2020-01-13', '2019-same-sex-marriage-legalised-in-northern-ireland'),
    ('ehe-fuer-alle-schweiz-2021', '2021-swiss-voters-approve-same-sex-marriage-by-referendum'),
    ('ehe-liechtenstein-2025-01-01', '2024-liechtenstein-passes-a-same-sex-marriage-law'),
    ('ehe-thailand-2025-01-23', '2024-thailand-passes-a-marriage-equality-law'),
    ('partnerschaft-finnland-2002-03-01', '2001-finland-recognizes-same-sex-civil-unions'),
    ('partnerschaft-slowenien-2005-07-23', '2006-slovenia-recognizes-same-sex-civil-unions'),
    ('partnerschaft-vereinigtes-koenigreich-2005-12-05', '2005-first-uk-civil-partnership-registered'),
    ('partnerschaft-oesterreich-2010-01-01', '2009-austria-passes-a-registered-partnership-law'),
    ('partnerschaft-irland-2011-01-01', '2010-ireland-introduces-civil-partnerships'),
    ('partnerschaft-san-marino-2018-12-05', '2019-civil-unions-take-effect-in-san-marino'),
    ('partnerschaft-montenegro-2020-07-15', '2021-civil-unions-take-effect-in-montenegro')
  ) as p(keep_slug, drop_slug) loop
    select id into v_keep from public.milestones where slug = r.keep_slug;
    select id, duplicate_of_id into v_drop, v_drop_dup from public.milestones where slug = r.drop_slug;
    if v_keep is null or v_drop is null then
      raise notice 'skip %/%: row missing', r.keep_slug, r.drop_slug;
      continue;
    end if;
    if v_drop_dup = v_keep then
      continue;
    end if;
    perform public._milestone_merge_core(v_keep, v_drop, null);
  end loop;
end
$merge$;

do $verify$
declare v_bad int;  -- counts merged pairs (positive check)
begin
  select count(*) into v_bad
    from (values
    ('decrim-spanien-1978-12-26', '1979-spain-decriminalizes-homosexuality'),
    ('decrim-singapur-2023-01-03', '2022-singapore-repeals-section-377a'),
    ('ehe-norwegen-2009-01-01', '2008-norway-passes-gender-neutral-marriage-law'),
    ('ehe-luxemburg-2015-01-01', '2014-luxembourg-passes-same-sex-marriage-law'),
    ('ehe-australien-2017-12-09', '2018-australia-legalizes-same-sex-marriage'),
    ('ehe-nordirland-2020-01-13', '2019-same-sex-marriage-legalised-in-northern-ireland'),
    ('ehe-fuer-alle-schweiz-2021', '2021-swiss-voters-approve-same-sex-marriage-by-referendum'),
    ('ehe-liechtenstein-2025-01-01', '2024-liechtenstein-passes-a-same-sex-marriage-law'),
    ('ehe-thailand-2025-01-23', '2024-thailand-passes-a-marriage-equality-law'),
    ('partnerschaft-finnland-2002-03-01', '2001-finland-recognizes-same-sex-civil-unions'),
    ('partnerschaft-slowenien-2005-07-23', '2006-slovenia-recognizes-same-sex-civil-unions'),
    ('partnerschaft-vereinigtes-koenigreich-2005-12-05', '2005-first-uk-civil-partnership-registered'),
    ('partnerschaft-oesterreich-2010-01-01', '2009-austria-passes-a-registered-partnership-law'),
    ('partnerschaft-irland-2011-01-01', '2010-ireland-introduces-civil-partnerships'),
    ('partnerschaft-san-marino-2018-12-05', '2019-civil-unions-take-effect-in-san-marino'),
    ('partnerschaft-montenegro-2020-07-15', '2021-civil-unions-take-effect-in-montenegro')
    ) as p(keep_slug, drop_slug)
    join public.milestones d on d.slug = p.drop_slug
    join public.milestones k on k.slug = p.keep_slug
   where d.duplicate_of_id = k.id;
  if v_bad <> 16 then
    raise exception 'milestone merge: expected 16 pairs merged into their keep row, found %', v_bad;
  end if;
end
$verify$;
