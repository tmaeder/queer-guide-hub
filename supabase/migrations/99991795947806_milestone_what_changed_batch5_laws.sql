-- Milestone "What changed" (MI2), batch 5: 14 gender-recognition and
-- anti-LGBTQ-law milestones.
--
-- Each text restates only the introduction of the named Wikipedia article
-- (fetched 2026-11-29). Owner-approved 2026-11-29. Fill-if-empty: an editor's
-- value is never overwritten. Four milestones get that article added as a
-- source (skipped if already present).

update public.milestones m
   set what_changed = v.txt
  from (values
  ('trans-deutschland-2024-11-01', $t$People can change their legal gender and first name without a psychological evaluation or court proceedings. Psychotherapy and a medical assessment are still required for gender-affirming care to be covered by statutory health insurance.$t$),
  ('irak-anti-lgbt-2024-04-27', $t$Same-sex relations are punishable by up to 15 years in prison, with fines and deportation. The law also criminalises promoting homosexuality, doctors performing gender-affirming surgery, and men "deliberately acting like women".$t$),
  ('ghana-family-values-2024-02-28', $t$Nothing became law: the bill lapsed when parliament was dissolved before the 2024 election. A new version passed parliament in May 2026 and still needed the president's signature.$t$),
  ('uganda-anti-homosexuality-2023-05-30', $t$Sex between two people of the same sex is punishable by life imprisonment, and "aggravated homosexuality" by death. "Promoting" homosexuality is punishable by up to 20 years in prison.$t$),
  ('russland-lgbt-extremismus-2023-11-30', $t$The "international LGBT public movement" is designated an extremist group.$t$),
  ('russland-propaganda-2013-06-30', $t$Distributing "propaganda of non-traditional sexual relationships" among minors is prohibited. Businesses can be forced to close temporarily, and foreign nationals can be detained for up to 15 days and deported.$t$),
  ('indonesien-kuhp-2022-12-06', $t$Sex outside marriage is prohibited from 2 January 2026, punishable by up to one year in prison. Because same-sex marriage is not recognised, this places all sexual activity between same-sex partners outside the law.$t$),
  ('ungarn-anti-lgbt-gesetz-2021-06-15', $t$Distributing material to minors that "promotes" homosexuality, gender identity or gender transition is prohibited. In April 2026 the EU Court of Justice ruled that the law violates the EU Charter of Fundamental Rights.$t$),
  ('ungarn-trans-anerkennung-2020-05-19', $t$Legal recognition of gender identity ended: people can no longer change their legal gender.$t$),
  ('trans-norwegen-2016-07-01', $t$People can change their legal sex by self-determination. Norway was the fourth country in Europe to allow this.$t$),
  ('trans-irland-2015-07-15', $t$Adult citizens can apply for a Gender Recognition Certificate to update their legal name and gender. Only male and female are recognised; non-binary identities are not.$t$),
  ('trans-argentinien-2012-05-24', $t$Trans people can register their personal documents with their own name and gender. All medical treatments for transitioning must be covered across the public and private health system.$t$),
  ('trans-uk-2005-04-04', $t$Adults with gender dysphoria can change their legal gender between male and female.$t$),
  ('nigeria-ssmpa-2014-01-07', $t$Attempted same-sex marriages became a crime. In 2022 a court ruled three sections of the law unconstitutional and unenforceable, allowing LGBTQ organisations and individuals to exist and organise.$t$)
  ) as v(slug, txt)
 where m.slug = v.slug
   and m.what_changed is null;

update public.milestones m
   set sources = coalesce(m.sources, '[]'::jsonb)
               || jsonb_build_array(jsonb_build_object('url', v.url, 'label', v.label))
  from (values
  ('russland-lgbt-extremismus-2023-11-30', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_Russia', 'Wikipedia — LGBTQ rights in Russia'),
  ('indonesien-kuhp-2022-12-06', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_Indonesia', 'Wikipedia — LGBTQ rights in Indonesia'),
  ('trans-argentinien-2012-05-24', 'https://en.wikipedia.org/wiki/Gender_Identity_Law_(Argentina)', 'Wikipedia — Gender Identity Law (Argentina)'),
  ('nigeria-ssmpa-2014-01-07', 'https://en.wikipedia.org/wiki/LGBTQ_rights_in_Nigeria', 'Wikipedia — LGBTQ rights in Nigeria')
  ) as v(slug, url, label)
 where m.slug = v.slug
   and not coalesce(m.sources, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('url', v.url));

do $verify$
declare v_ok int;
begin
  select count(*) into v_ok from public.milestones
   where slug in ('trans-deutschland-2024-11-01', 'irak-anti-lgbt-2024-04-27', 'ghana-family-values-2024-02-28', 'uganda-anti-homosexuality-2023-05-30', 'russland-lgbt-extremismus-2023-11-30', 'russland-propaganda-2013-06-30', 'indonesien-kuhp-2022-12-06', 'ungarn-anti-lgbt-gesetz-2021-06-15', 'ungarn-trans-anerkennung-2020-05-19', 'trans-norwegen-2016-07-01', 'trans-irland-2015-07-15', 'trans-argentinien-2012-05-24', 'trans-uk-2005-04-04', 'nigeria-ssmpa-2014-01-07')
     and what_changed is not null and btrim(what_changed) <> '';
  if v_ok <> 14 then
    raise exception 'milestone what_changed batch 5: expected 14 filled, found %', v_ok;
  end if;

  select count(*) into v_ok from public.milestones
   where slug in ('russland-lgbt-extremismus-2023-11-30', 'indonesien-kuhp-2022-12-06', 'trans-argentinien-2012-05-24', 'nigeria-ssmpa-2014-01-07')
     and sources::text ilike '%en.wikipedia.org/wiki/%';
  if v_ok <> 4 then
    raise exception 'milestone batch 5: expected 4 milestones with a Wikipedia source, found %', v_ok;
  end if;
end
$verify$;
