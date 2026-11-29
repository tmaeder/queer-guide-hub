-- Milestone "What changed" (MI2), batch 2: 18 marriage + 2 decriminalisation
-- milestones, plus a correction to the 2026 Nepal milestone.
--
-- Each "What changed" text restates only the introduction of the Wikipedia
-- article named below (fetched 2026-11-29). Owner-approved row by row on
-- 2026-11-29. Fill-if-empty: an editor's value is never overwritten.
--
-- Three milestones (Malta, Finland, Norway) cited only generic sources, so the
-- country article their text comes from is added to their sources. Adding is
-- skipped when the URL is already there.
--
-- Nepal: `2026-nepal-legalizes-same-sex-marriage` said couples gained "the same
-- marriage rights as opposite-sex couples". The Wikipedia article says the
-- 18 June 2026 Supreme Court judgment ordered equal marriage rights, but that
-- implementation remains incomplete as of November 2026 and certificates are
-- still marked temporary. Title and description are corrected, guarded on the
-- old text so a later human edit is never overwritten. The slug is unchanged.

update public.milestones m
   set what_changed = v.txt
  from (values
  ('ehe-nepal-2023-11-29', $t$Same-sex couples could register a marriage, but only "temporarily", in a separate register set up under a Supreme Court interim order. The government confirmed in May 2025 that these certificates do not give all the legal protections and benefits of marriage.$t$),
  ('ehe-kuba-2022-09-27', $t$Same-sex couples can marry and adopt. Until 2019 the Constitution had prohibited same-sex marriage.$t$),
  ('ehe-malta-2017-09-01', $t$Same-sex couples can marry. Civil unions, open to all couples since 2014 with the same rights as marriage including joint adoption, remain.$t$),
  ('ehe-finnland-2017-03-01', $t$Same-sex couples can marry. Marriage replaced registered partnerships (2002–2017), which had lacked joint adoption and a shared last name.$t$),
  ('ehe-kolumbien-2016-04-28', $t$Same-sex couples can marry; the ruling took effect immediately. De facto unions, recognised since 2007 with some of the rights of marriage, remain.$t$),
  ('ehe-irland-2015-11-16', $t$The Constitution now recognises marriage regardless of the sex of the partners, and same-sex couples can marry. Before this, civil partnerships gave similar but not equal rights.$t$),
  ('ehe-usa-obergefell-2015-06-26', $t$Every state, the District of Columbia and the US territories must license and recognise same-sex marriages on the same terms as opposite-sex marriages. Before the ruling, same-sex marriage was legal in 36 states, D.C. and Guam.$t$),
  ('ehe-uruguay-2013-08-05', $t$Same-sex couples can marry. Civil unions, available since 2008 with several but not all of the rights of marriage, remain.$t$),
  ('ehe-brasilien-2013-05-16', $t$Notaries in every state must marry same-sex couples and, if a couple asks, convert their stable union into a marriage. Stable unions, with most of the rights of marriage, had been recognised since 2011.$t$),
  ('ehe-argentinien-2010-07-22', $t$Same-sex couples can marry nationwide.$t$),
  ('ehe-island-2010-06-27', $t$Marriage became gender-neutral, so same-sex couples can marry. Parliament passed it with no votes against.$t$),
  ('ehe-schweden-2009-05-01', $t$Marriage became gender-neutral. New registered partnerships (available since 1995) can no longer be entered; existing ones remain valid and can be converted into marriages.$t$),
  ('ehe-norwegen-2009-01-01', $t$Marriage became gender-neutral, so same-sex couples can marry. It replaced registered partnerships (1993–2008), which had given virtually all the rights of marriage.$t$),
  ('ehe-suedafrika-2006-11-30', $t$Same-sex couples can marry under the Civil Union Act. It followed a 2005 Constitutional Court ruling that extended the definition of marriage to same-sex spouses.$t$),
  ('ehe-kanada-2005-07-20', $t$Marriage was defined gender-neutrally across Canada. Courts had already opened marriage in eight of ten provinces and one of three territories, covering about 90% of the population.$t$),
  ('ehe-spanien-2005-07-03', $t$Same-sex couples can marry. A Spanish citizen can marry a non-Spaniard even if that person's country does not recognise same-sex marriage.$t$),
  ('ehe-belgien-2003-06-01', $t$Same-sex couples can marry. Statutory cohabitation, open to any two people living together since 2000, remains.$t$),
  ('ehe-niederlande-2001-04-01', $t$Same-sex couples can marry, the first country in the world to allow it. It was later extended to Bonaire, Sint Eustatius and Saba (2012) and to Aruba and Curaçao (2024); Sint Maarten does not perform it.$t$),
  ('decrim-bhutan-2021-02-17', $t$Same-sex sexual activity is no longer a crime; it had been criminalised in 2004. Same-sex unions are still not recognised.$t$),
  ('decrim-tasmanien-1997-05-14', $t$Homosexual activity is no longer a crime in Tasmania, the last Australian jurisdiction to repeal its ban. The penalties repealed were the harshest in the Western world.$t$)
  ) as v(slug, txt)
 where m.slug = v.slug
   and m.what_changed is null;

update public.milestones m
   set sources = coalesce(m.sources, '[]'::jsonb)
               || jsonb_build_array(jsonb_build_object('url', v.url, 'label', v.label))
  from (values
  ('ehe-malta-2017-09-01', 'https://en.wikipedia.org/wiki/Same-sex_marriage_in_Malta', 'Wikipedia — Same-sex marriage in Malta'),
  ('ehe-finnland-2017-03-01', 'https://en.wikipedia.org/wiki/Same-sex_marriage_in_Finland', 'Wikipedia — Same-sex marriage in Finland'),
  ('ehe-norwegen-2009-01-01', 'https://en.wikipedia.org/wiki/Same-sex_marriage_in_Norway', 'Wikipedia — Same-sex marriage in Norway'),
  ('2026-nepal-legalizes-same-sex-marriage', 'https://en.wikipedia.org/wiki/Same-sex_marriage_in_Nepal', 'Wikipedia — Same-sex marriage in Nepal')
  ) as v(slug, url, label)
 where m.slug = v.slug
   and not coalesce(m.sources, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('url', v.url));

update public.milestones
   set title = 'Nepal Supreme Court orders equal marriage rights',
       description = $t$Nepal's Supreme Court dismissed a petition challenging the temporary registration of same-sex marriages and ordered the government to ensure equal marriage rights. As of November 2026 the judgment had not been fully implemented: local authorities still issued marriage certificates marked as temporary.$t$
 where slug = '2026-nepal-legalizes-same-sex-marriage'
   and description = $t$Same-sex couples gained the legal right to marry in Nepal, granting them the same marriage rights as opposite-sex couples.$t$;

do $verify$
declare v_ok int;
begin
  select count(*) into v_ok from public.milestones
   where slug in ('ehe-nepal-2023-11-29', 'ehe-kuba-2022-09-27', 'ehe-malta-2017-09-01', 'ehe-finnland-2017-03-01', 'ehe-kolumbien-2016-04-28', 'ehe-irland-2015-11-16', 'ehe-usa-obergefell-2015-06-26', 'ehe-uruguay-2013-08-05', 'ehe-brasilien-2013-05-16', 'ehe-argentinien-2010-07-22', 'ehe-island-2010-06-27', 'ehe-schweden-2009-05-01', 'ehe-norwegen-2009-01-01', 'ehe-suedafrika-2006-11-30', 'ehe-kanada-2005-07-20', 'ehe-spanien-2005-07-03', 'ehe-belgien-2003-06-01', 'ehe-niederlande-2001-04-01', 'decrim-bhutan-2021-02-17', 'decrim-tasmanien-1997-05-14')
     and what_changed is not null and btrim(what_changed) <> '';
  if v_ok <> 20 then
    raise exception 'milestone what_changed batch 2: expected 20 filled, found %', v_ok;
  end if;

  select count(*) into v_ok from public.milestones m
   where m.slug in ('ehe-malta-2017-09-01','ehe-finnland-2017-03-01','ehe-norwegen-2009-01-01','2026-nepal-legalizes-same-sex-marriage')
     and m.sources::text ilike '%wikipedia.org/wiki/Same-sex_marriage_in_%';
  if v_ok <> 4 then
    raise exception 'milestone batch 2: expected 4 milestones with their country article as a source, found %', v_ok;
  end if;

  if exists (select 1 from public.milestones
              where slug = '2026-nepal-legalizes-same-sex-marriage'
                and description ilike '%same marriage rights as opposite-sex couples%') then
    raise exception 'milestone batch 2: Nepal 2026 still claims equal marriage rights are in force';
  end if;
end
$verify$;
