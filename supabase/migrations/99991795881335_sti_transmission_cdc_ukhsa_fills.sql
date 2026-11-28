-- STI guide: the remaining gaps checked against CDC and UKHSA.
--
-- All 47 empty cells were checked against the CDC disease pages (shigella,
-- HIV, hepatitis A/B/C, gonorrhea, syphilis, monkeypox) and the UKHSA pages on
-- GOV.UK. Four have a documented route:
--
--   shigella x vaginal-penetration (low)   CDC: "Sexual activity includes ...
--   shigella x cunnilingus (low)           vaginal sex" and "oral sex (...
--                                          mouth-to-vagina ...)"
--   shigella x mutual-masturbation (low)   CDC: Shigella on the skin around the
--                                          "penis, vagina, butt" can "spread to
--                                          people who touch the skin"; UKHSA:
--                                          "through unwashed hands"
--   hiv x rimming (low)                    CDC lists rimming as oral sex,
--                                          "little to no risk" — the chart's
--                                          existing fellatio/cunnilingus tier
--
-- The other 43 stay empty because neither source documents them. CDC says
-- HIV cannot spread through closed-mouth kissing and hepatitis C does not
-- spread through kissing; it says the same of hepatitis B, whose existing
-- low rating comes from Depistage.be and is left as it is.

insert into public.sti_transmission_risks (tag_id, practice_slug, risk, blood_involved, source, source_url)
select t.id, v.practice, v.risk, false, v.source, v.url
  from (values
    ('shigella', 'vaginal-penetration', 'low', 'CDC',
       'https://www.cdc.gov/shigella/prevention/preventing-shigella-infection-among-sexually-active-people.html'),
    ('shigella', 'cunnilingus', 'low', 'CDC',
       'https://www.cdc.gov/shigella/prevention/preventing-shigella-infection-among-sexually-active-people.html'),
    ('shigella', 'mutual-masturbation', 'low', 'CDC',
       'https://www.cdc.gov/shigella/prevention/preventing-shigella-infection-among-sexually-active-people.html'),
    ('hiv', 'rimming', 'low', 'CDC',
       'https://www.cdc.gov/hiv/causes/index.html')
  ) v(slug, practice, risk, source, url)
  join public.unified_tags t on t.slug = v.slug
  join public.sti_profiles p on p.tag_id = t.id
on conflict (tag_id, practice_slug) do nothing;

do $verify$
declare
  v_filled int;
begin
  select count(*) into v_filled
    from public.sti_transmission_risks tr
    join public.unified_tags t on t.id = tr.tag_id
   where (t.slug, tr.practice_slug) in (
     ('shigella','vaginal-penetration'), ('shigella','cunnilingus'),
     ('shigella','mutual-masturbation'), ('hiv','rimming'));
  if v_filled <> 4 then
    raise exception 'sti cdc fills: expected 4 cells, found %', v_filled;
  end if;
end
$verify$;
