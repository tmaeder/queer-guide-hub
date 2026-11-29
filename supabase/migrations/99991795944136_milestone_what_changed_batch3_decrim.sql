-- Milestone "What changed" (MI2), batch 3: 16 decriminalisation milestones.
--
-- Each text restates only the introduction of the Wikipedia article for that
-- milestone (fetched 2026-11-29). Owner-approved 2026-11-29. Fill-if-empty:
-- an editor's value is never overwritten.
--
-- Four milestones cited only non-Wikipedia sources; the article their text
-- comes from is added to their sources (skipped if already present).
-- Spain 1978 and Italy 1890 are left out: their sources do not support a text.

update public.milestones m
   set what_changed = v.txt
  from (values
  ('decrim-mauritius-2023-10-04', $t$Section 250 of the Criminal Code, which criminalised anal and oral sex between any partners, no longer applies, so homosexuality is fully decriminalised. Same-sex marriage is still not recognised.$t$),
  ('decrim-singapur-2023-01-03', $t$Sex between consenting adult men is no longer a crime. Section 377A, added under British colonial rule in 1938, had not been enforced in practice for years before the repeal.$t$),
  ('decrim-botswana-2019-06-11', $t$Sexual acts between women and between men are no longer crimes. The government appealed, and the Court of Appeal upheld the ruling in November 2021.$t$),
  ('decrim-indien-2018-09-06', $t$Consensual sex between adults of the same sex is no longer a crime. Section 377 still applies to sex with minors, non-consensual acts and bestiality.$t$),
  ('decrim-usa-lawrence-2003-06-26', $t$State laws criminalising consensual sex between adults became unconstitutional nationwide. The ruling struck down the Texas law and, with it, those of 13 other states.$t$),
  ('decrim-suedafrika-1998-10-09', $t$The crime of sodomy and related criminal provisions were struck down as unconstitutional. Later rulings built on this case and led to same-sex marriage in 2006.$t$),
  ('decrim-zypern-1998-05-21', $t$Sex between consenting men is no longer a crime under Section 171 of the Criminal Code, which since 1929 had carried up to five years in prison.$t$),
  ('decrim-irland-1993-07-07', $t$Sexual activity between men is no longer a crime.$t$),
  ('decrim-neuseeland-1986-08-08', $t$Consensual sex between men, and consensual anal sex between any partners, is no longer a crime. The age of consent became 16 for same-sex and opposite-sex partners alike.$t$),
  ('decrim-nordirland-1982-10-27', $t$Homosexual acts between two consenting men are no longer a crime in Northern Ireland; the 1967 England and Wales law was extended there.$t$),
  ('decrim-schottland-1981-02-01', $t$Private sex between consenting men is no longer a crime in Scotland. The age of consent was set at 21, against 16 for heterosexual sex; the two were equalised in 2000.$t$),
  ('decrim-malta-1973-01-29', $t$Same-sex sexual activity is no longer a crime. The ban had already been dormant since the 1890s.$t$),
  ('decrim-norwegen-1972-04-21', $t$Sex between men is no longer a crime: Section 213 of the 1902 Penal Code, which had carried up to one year in prison, was repealed.$t$),
  ('decrim-deutschland-1969-09-01', $t$Sex between men aged 21 and over is no longer a crime in West Germany. Paragraph 175 still covered sex with a man under 21, male prostitution and abuse of a dependent relationship; the age limit fell to 18 in 1973 and the paragraph was repealed in 1994.$t$),
  ('decrim-kanada-1969-06-27', $t$Homosexual acts were decriminalised nationwide, as part of a wide reform of the Criminal Code.$t$),
  ('decrim-vereinigtes-koenigreich-1967-07-27', $t$Sex between two men is legal in England and Wales if it is consensual, in private and both are 21 or older. The law reached Scotland in 1980 and Northern Ireland in 1982.$t$)
  ) as v(slug, txt)
 where m.slug = v.slug
   and m.what_changed is null;

update public.milestones m
   set sources = coalesce(m.sources, '[]'::jsonb)
               || jsonb_build_array(jsonb_build_object('url', v.url, 'label', v.label))
  from (values
  ('decrim-mauritius-2023-10-04', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_Mauritius', 'Wikipedia — LGBTQ rights in Mauritius'),
  ('decrim-botswana-2019-06-11', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_Botswana', 'Wikipedia — LGBTQ rights in Botswana'),
  ('decrim-irland-1993-07-07', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_the_Republic_of_Ireland', 'Wikipedia — LGBTQ rights in the Republic of Ireland'),
  ('decrim-deutschland-1969-09-01', 'https://en.wikipedia.org/wiki/Paragraph_175', 'Wikipedia — Paragraph 175')
  ) as v(slug, url, label)
 where m.slug = v.slug
   and not coalesce(m.sources, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('url', v.url));

do $verify$
declare v_ok int;
begin
  select count(*) into v_ok from public.milestones
   where slug in ('decrim-mauritius-2023-10-04', 'decrim-singapur-2023-01-03', 'decrim-botswana-2019-06-11', 'decrim-indien-2018-09-06', 'decrim-usa-lawrence-2003-06-26', 'decrim-suedafrika-1998-10-09', 'decrim-zypern-1998-05-21', 'decrim-irland-1993-07-07', 'decrim-neuseeland-1986-08-08', 'decrim-nordirland-1982-10-27', 'decrim-schottland-1981-02-01', 'decrim-malta-1973-01-29', 'decrim-norwegen-1972-04-21', 'decrim-deutschland-1969-09-01', 'decrim-kanada-1969-06-27', 'decrim-vereinigtes-koenigreich-1967-07-27')
     and what_changed is not null and btrim(what_changed) <> '';
  if v_ok <> 16 then
    raise exception 'milestone what_changed batch 3: expected 16 filled, found %', v_ok;
  end if;

  select count(*) into v_ok from public.milestones
   where slug in ('decrim-mauritius-2023-10-04','decrim-botswana-2019-06-11','decrim-irland-1993-07-07','decrim-deutschland-1969-09-01')
     and sources::text ilike '%en.wikipedia.org/wiki/%';
  if v_ok <> 4 then
    raise exception 'milestone batch 3: expected 4 milestones with a Wikipedia source, found %', v_ok;
  end if;
end
$verify$;
