-- News commit: a title with no Latin letters or digits produced an invalid slug.
--
-- commit_news_staging_item builds the slug as
--   trim('-' from slugified_title) || '-' || left(fingerprint, 8)
-- For a Cyrillic or Arabic headline the slugified title is '', so the slug became
-- '-1a2b3c4d' and violated news_articles_slug_format_chk (23514). Every such item failed
-- to commit (found on two stuck Armenian/Lebanese rows, 2026-11-30). The trim now wraps
-- the whole expression, so those items get the fingerprint alone as slug.
-- Patched from the live definition with an exactly-once anchor, not restated.
set local lock_timeout='5s';

do $patch$
declare s text;
 a text := $a$, 1, 240))
          || '-' || substr(coalesce(v_fp, gen_random_uuid()::TEXT), 1, 8)),$a$;
 b text := $a$, 1, 240)
          || '-' || substr(coalesce(v_fp, gen_random_uuid()::TEXT), 1, 8))),$a$;
begin
 s := pg_get_functiondef('public.commit_news_staging_item(uuid,text)'::regprocedure);
 if (length(s)-length(replace(s,a,'')))/length(a) <> 1 then raise exception 'slug anchor changed'; end if;
 execute replace(s, a, b);
end $patch$;

do $verify$ begin
 if position($a$8))),$a$ in pg_get_functiondef('public.commit_news_staging_item(uuid,text)'::regprocedure)) = 0 then
  raise exception 'news slug fix not applied'; end if;
 if trim(both '-' from substr(regexp_replace(lower('Пашинян'), '[^a-z0-9]+', '-', 'g'), 1, 240) || '-' || 'ab12cd34')
    !~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$' then raise exception 'non-Latin slug still invalid'; end if;
end $verify$;
