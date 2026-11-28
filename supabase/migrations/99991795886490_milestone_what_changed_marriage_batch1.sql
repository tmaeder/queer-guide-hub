-- Milestone "What changed" (MI2), batch 1: 20 marriage-equality milestones.
--
-- Each text restates only what the introduction of the Wikipedia article the
-- milestone already cites says (fetched 2026-11-28). Adoption and other rights
-- are named only where that introduction names them. Every row was approved
-- by the owner on 2026-11-28.
--
-- Fill-if-empty: a value someone already wrote is never overwritten, so this
-- is safe to re-run. The postcondition checks the end state (all 20 filled),
-- not how many rows this file wrote.

update public.milestones m
   set what_changed = v.txt
  from (values
  ('ehe-thailand-2025-01-23', $t$Same-sex couples can marry, and married couples can jointly adopt children. The Civil and Commercial Code now says "individuals" and "spouses" instead of "men and women" and "husband and wife". Before this, Thailand recognised no form of same-sex union.$t$),
  ('ehe-liechtenstein-2025-01-01', $t$Same-sex couples can marry. Registered partnerships, available since 2011, are no longer offered.$t$),
  ('ehe-griechenland-2024-02-16', $t$Same-sex couples can marry. Before this, couples could only sign a cohabitation agreement (since 2015), which gave some of the rights of marriage.$t$),
  ('ehe-estland-2024-01-01', $t$Same-sex couples can marry. Before this, they could only register a partnership (since 2016), which gave some but not all of the rights of marriage.$t$),
  ('ehe-andorra-2023-02-17', $t$Marriage is open to all couples regardless of sex and is now the only legally recognised form of union; civil unions are no longer offered.$t$),
  ('ehe-slowenien-2023-01-31', $t$Parliament wrote marriage for same-sex couples into the Family Code. Marriage itself had been legal since 9 July 2022, when a Constitutional Court ruling against the ban took effect. Registered partnerships, which had excluded joint adoption and IVF, are no longer offered.$t$),
  ('ehe-chile-2022-03-10', $t$Same-sex couples can marry. Civil unions, open to all couples since 2015 and giving some but not all of the rights of marriage, remain available.$t$),
  ('ehe-costa-rica-2020-05-26', $t$The Family Code's ban on same-sex marriage ended, so same-sex couples can marry. The Supreme Court had declared it unconstitutional in 2018 and parliament did not act within the 18-month deadline.$t$),
  ('ehe-nordirland-2020-01-13', $t$Same-sex couples can marry, and marriages performed elsewhere are recognised. Marriage was now available across the whole United Kingdom. Civil partnerships remain available.$t$),
  ('ehe-ecuador-2019-06-12', $t$Same-sex couples can marry. Adoption by married couples remains restricted to opposite-sex couples.$t$),
  ('ehe-taiwan-2019-05-24', $t$Same-sex couples can marry under a separate law, not the Civil Code. Joint adoption followed in 2023 and cross-strait marriage in 2024. Access to IVF remains limited to married heterosexual couples.$t$),
  ('ehe-oesterreich-2019-01-01', $t$Same-sex couples can marry. Registered partnerships, available since 2010 with several but not all of the rights of marriage, remain.$t$),
  ('ehe-australien-2017-12-09', $t$Same-sex couples can marry, and same-sex marriages performed overseas were recognised immediately.$t$),
  ('ehe-deutschland-2017-10-01', $t$Same-sex couples can marry. Marriage replaced registered life partnerships, which had existed from 2001 until 2017 and gave most but not all of the rights of marriage.$t$),
  ('ehe-luxemburg-2015-01-01', $t$Same-sex couples can marry. Partnerships, available since 2004, remain.$t$),
  ('ehe-schottland-2014-12-16', $t$Same-sex couples can marry in Scotland. The first ceremonies were on 16 December 2014 for couples already in a civil partnership, and on 31 December 2014 for other couples.$t$),
  ('ehe-england-wales-2014-03-13', $t$Same-sex couples can marry in England and Wales. Civil partnerships, available since 2005 with most but not all of the rights of marriage, remain.$t$),
  ('ehe-neuseeland-2013-08-19', $t$Same-sex couples can marry. Civil unions, open to all couples since 2005, remain. The change does not apply in the Cook Islands, Niue or Tokelau.$t$),
  ('ehe-frankreich-2013-05-18', $t$Same-sex couples can marry and jointly adopt children, in metropolitan France and all overseas departments and territories.$t$),
  ('ehe-portugal-2010-06-05', $t$Same-sex couples can marry. De facto unions, recognised since 2001 with several of the rights of marriage, remain.$t$)
  ) as v(slug, txt)
 where m.slug = v.slug
   and m.what_changed is null;

do $verify$
declare v_ok int;
begin
  select count(*) into v_ok from public.milestones
   where slug in ('ehe-thailand-2025-01-23', 'ehe-liechtenstein-2025-01-01', 'ehe-griechenland-2024-02-16', 'ehe-estland-2024-01-01', 'ehe-andorra-2023-02-17', 'ehe-slowenien-2023-01-31', 'ehe-chile-2022-03-10', 'ehe-costa-rica-2020-05-26', 'ehe-nordirland-2020-01-13', 'ehe-ecuador-2019-06-12', 'ehe-taiwan-2019-05-24', 'ehe-oesterreich-2019-01-01', 'ehe-australien-2017-12-09', 'ehe-deutschland-2017-10-01', 'ehe-luxemburg-2015-01-01', 'ehe-schottland-2014-12-16', 'ehe-england-wales-2014-03-13', 'ehe-neuseeland-2013-08-19', 'ehe-frankreich-2013-05-18', 'ehe-portugal-2010-06-05')
     and what_changed is not null and btrim(what_changed) <> '';
  if v_ok <> 20 then
    raise exception 'milestone what_changed batch 1: expected 20 filled, found %', v_ok;
  end if;
end
$verify$;
