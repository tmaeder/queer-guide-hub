-- The hotel commit fell back to urls[0] for `website`. For the only hotel
-- source (misterbandb) urls[0] is the listing page on the booking platform,
-- so all 312 hotels got that listing as their website. A hotel's website now
-- comes only from a website field; urls[0] is used as booking_url, and only
-- when it is a booking platform listing (listing_source_hosts kind 'booking').
-- Existing rows are cleaned by run_listing_url_sweep (99991797690238).

do $patch$
declare
  v_sig regprocedure := 'public.commit_hotel_staging_batch'::regproc::regprocedure;
  v_src text := pg_get_functiondef('public.commit_hotel_staging_batch'::regproc);
  v_web_from text := $a$v_website := nullif(btrim(coalesce(v_con->>'website', v_norm->>'website', (v_norm->'urls'->>0), v_meta->>'website')), '');$a$;
  v_web_to text := $a$v_website := nullif(btrim(coalesce(v_con->>'website', v_norm->>'website', v_meta->>'website')), '');$a$;
  v_book_from text := $a$v_booking := nullif(btrim(coalesce(v_norm->>'booking_url', v_meta->>'booking_url', v_website)), '');$a$;
  v_book_to text := $a$v_booking := nullif(btrim(coalesce(v_norm->>'booking_url', v_meta->>'booking_url', v_website,
        case when public.listing_source_kind(v_norm->'urls'->>0) = 'booking' then v_norm->'urls'->>0 end)), '');$a$;
begin
  if (length(v_src) - length(replace(v_src, v_web_from, ''))) / length(v_web_from) = 1
     and (length(v_src) - length(replace(v_src, v_book_from, ''))) / length(v_book_from) = 1 then
    execute replace(replace(v_src, v_web_from, v_web_to), v_book_from, v_book_to);
  elsif (length(v_src) - length(replace(v_src, v_web_to, ''))) / length(v_web_to) <> 1 then
    raise exception 'commit_hotel_staging_batch: website anchor not found exactly once (%)', v_sig;
  end if;
end $patch$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_hotel_staging_batch'::regproc), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($a$(v_norm->'urls'->>0), v_meta->>'website'$a$ in v_code) > 0 then
    raise exception 'P1 failed: hotel commit still takes urls[0] as website';
  end if;
  if position($a$v_website := nullif(btrim(coalesce(v_con->>'website', v_norm->>'website', v_meta->>'website')), '');$a$ in v_code) = 0 then
    raise exception 'P2 failed: hotel commit website line not in the expected shape';
  end if;
end $verify$;
