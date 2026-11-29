-- Milestone "What changed" (MI2), batch 4: 20 registered-partnership milestones.
--
-- Each text restates only the introduction of the Wikipedia article the
-- milestone already cites (fetched 2026-11-29). Owner-approved 2026-11-29.
-- Fill-if-empty: an editor's value is never overwritten. Iceland, Luxembourg,
-- Argentina and Belgium are left out: their sources do not support a text.

update public.milestones m
   set what_changed = v.txt
  from (values
  ('partnerschaft-monaco-2020-06-27', $t$Same-sex and opposite-sex couples can sign a cohabitation agreement, which gives limited rights in inheritance and property. A court order to recognise a same-sex marriage performed in the United States was overturned in 2024.$t$),
  ('partnerschaft-san-marino-2018-12-05', $t$Same-sex and opposite-sex couples can form a civil union, with rights comparable to marriage in residency, citizenship, pensions, health care, succession and stepchild adoption.$t$),
  ('partnerschaft-estland-2016-01-01', $t$Same-sex couples can register a partnership, with some but not all of the rights and obligations of marriage. Marriage followed in 2024.$t$),
  ('partnerschaft-griechenland-2015-12-24', $t$Same-sex couples can sign a cohabitation agreement, giving some of the rights and benefits of marriage. Marriage followed in 2024.$t$),
  ('partnerschaft-zypern-2015-12-09', $t$Same-sex couples can form a civil cohabitation partnership. Same-sex marriage is not recognised.$t$),
  ('partnerschaft-chile-2015-10-22', $t$Couples of any sex can form a civil union, with some but not all of the rights of marriage. Marriage followed in 2022.$t$),
  ('partnerschaft-kroatien-2014-08-05', $t$Same-sex couples can register a life partnership, with rights equal to married couples in almost all respects. Since a 2013 referendum, the Constitution limits marriage to opposite-sex couples.$t$),
  ('partnerschaft-liechtenstein-2011-09-01', $t$Same-sex couples can register a partnership, a law approved by voters in a referendum. Partnerships were replaced by marriage in 2025.$t$),
  ('partnerschaft-oesterreich-2010-01-01', $t$Same-sex couples can register a partnership, with several but not all of the rights and obligations of marriage. Marriage followed in 2019.$t$),
  ('partnerschaft-ungarn-2009-07-01', $t$Same-sex couples can register a partnership, with nearly all the rights and benefits of marriage. Since 2012 the Constitution prohibits same-sex marriage.$t$),
  ('partnerschaft-uruguay-2008-01-20', $t$Same-sex couples can form a civil union, the first national law of its kind in Latin America, with several but not all of the rights of marriage. Marriage followed in 2013.$t$),
  ('partnerschaft-kolumbien-2007-02-07', $t$Same-sex couples are recognised as de facto unions, with some of the rights and benefits of marriage. Marriage followed in 2016.$t$),
  ('partnerschaft-schweiz-2007-01-01', $t$Same-sex couples can register a partnership, with most but not all of the rights of marriage. Partnerships were replaced by marriage in 2022.$t$),
  ('partnerschaft-tschechien-2006-07-01', $t$Same-sex couples can register a partnership, at first with limited rights such as inheritance, next-of-kin status and alimony. Since 2025 partners have the rights of married couples except the title of marriage and joint adoption; stepchild adoption is allowed.$t$),
  ('partnerschaft-vereinigtes-koenigreich-2005-12-05', $t$Same-sex couples can form a civil partnership. It was opened to different-sex couples in 2019.$t$),
  ('partnerschaft-slowenien-2005-07-23', $t$Same-sex couples can register a partnership, with access to property and some inheritance rights. From 2017 partnerships carried all the rights of marriage except joint adoption and IVF.$t$),
  ('partnerschaft-neuseeland-2005-04-26', $t$Same-sex and opposite-sex couples can form a civil union, modelled closely on marriage; a companion law gave married, civil-union and de facto couples broadly the same rights. Couples who are not married cannot adopt jointly.$t$),
  ('partnerschaft-finnland-2002-03-01', $t$Same-sex couples can register a partnership, with the rights of marriage except joint adoption and a shared last name. Partnerships were replaced by marriage in 2017.$t$),
  ('partnerschaft-deutschland-2001-08-01', $t$Same-sex couples can register a life partnership. Court rulings gradually extended it to most, but not all, of the rights of marriage; it was replaced by marriage in 2017.$t$),
  ('partnerschaft-daenemark-1989-10-01', $t$Same-sex couples can register a partnership with almost all the rights and benefits of marriage, the first such law in the world. Marriage followed in 2012.$t$)
  ) as v(slug, txt)
 where m.slug = v.slug
   and m.what_changed is null;

do $verify$
declare v_ok int;
begin
  select count(*) into v_ok from public.milestones
   where slug in ('partnerschaft-monaco-2020-06-27', 'partnerschaft-san-marino-2018-12-05', 'partnerschaft-estland-2016-01-01', 'partnerschaft-griechenland-2015-12-24', 'partnerschaft-zypern-2015-12-09', 'partnerschaft-chile-2015-10-22', 'partnerschaft-kroatien-2014-08-05', 'partnerschaft-liechtenstein-2011-09-01', 'partnerschaft-oesterreich-2010-01-01', 'partnerschaft-ungarn-2009-07-01', 'partnerschaft-uruguay-2008-01-20', 'partnerschaft-kolumbien-2007-02-07', 'partnerschaft-schweiz-2007-01-01', 'partnerschaft-tschechien-2006-07-01', 'partnerschaft-vereinigtes-koenigreich-2005-12-05', 'partnerschaft-slowenien-2005-07-23', 'partnerschaft-neuseeland-2005-04-26', 'partnerschaft-finnland-2002-03-01', 'partnerschaft-deutschland-2001-08-01', 'partnerschaft-daenemark-1989-10-01')
     and what_changed is not null and btrim(what_changed) <> '';
  if v_ok <> 20 then
    raise exception 'milestone what_changed batch 4: expected 20 filled, found %', v_ok;
  end if;
end
$verify$;
