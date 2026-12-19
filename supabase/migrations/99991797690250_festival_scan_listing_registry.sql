-- claim_festival_programme_scans kept its own five-host list of listing
-- sites (gayout, qcal, patroc, gaycities, queer-kalender) so it would not
-- scan an aggregator page as a festival programme. It now reads the shared
-- registry (listing_source_hosts, 99991797690238), so a host added there is
-- skipped here too. Ticketing pages stay scannable, as before.

do $patch$
declare
  v_sig regprocedure := 'public.claim_festival_programme_scans(integer,uuid,boolean)'::regprocedure;
  v_src text := pg_get_functiondef('public.claim_festival_programme_scans(integer,uuid,boolean)'::regprocedure);
  v_pat text := $r$!~\* '\^https\?://\(www\\+\.\)\?\(gayout\\+\.com\|qcal\\+\.app\|patroc\\+\.com\|gaycities\\+\.com\|queer-kalender\\+\.nl\)\(/\|\$\)'$r$;
  n int;
begin
  select count(*) into n from regexp_matches(v_src, v_pat, 'g');
  if n = 2 then
    execute regexp_replace(v_src, v_pat, '!~* public.listing_source_regex(false)', 'g');
  elsif n <> 0 then
    raise exception '% : expected 2 hardcoded listing-host filters, found %', v_sig, n;
  end if;
end $patch$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.claim_festival_programme_scans(integer,uuid,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if (select count(*) from regexp_matches(v_code, 'listing_source_regex\(false\)', 'g')) <> 2 then
    raise exception 'P1 failed: festival scan does not read the listing registry twice';
  end if;
  if position('queer-kalender' in v_code) > 0 then
    raise exception 'P2 failed: festival scan still carries a hardcoded host list';
  end if;
end $verify$;
