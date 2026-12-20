-- Event social links: the sweep also drains Instagram posts and share buttons.
--
-- run_listing_url_sweep's event-social branch (99991797690238) removes OutSavvy
-- accounts, Facebook sharer/share_channel and Twitter search links, 50 events
-- per run. Measured 2026-12-19, 191 more values on live events are not
-- profiles and were not covered: 184 Instagram posts (/p/), 2 reels, 4 Twitter
-- share/intent links, 1 Telegram share link. Every one of those events already
-- has its own website or ticket page, so nothing the reader needs is lost. The
-- registry already hides them on the page, and _shared/social.ts drops them at
-- ingest; this lets the existing sweep remove the stored values.
--
-- Facebook /p/<Name>-<id> is a Facebook page and stays (the pattern only adds
-- Instagram's /p/).

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_listing_url_sweep(integer)'::regprocedure);
  v_old text := '|(twitter|x)\.com/search)''';
  v_new text := '|(twitter|x)\.com/(search|share|intent)|instagram\.com/(p|reels?|explore|stories)/|(t|telegram)\.me/share)''';
begin
  if position(v_new in v_src) > 0 then
    raise notice 'run_listing_url_sweep already covers post links';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'run_listing_url_sweep: expected the event-social pattern exactly twice';
  end if;
  execute replace(v_src, v_old, v_new);
end
$patch$;

-- The sweep may already have gone daily; drained work re-arms its 5-minute
-- cadence only when it finds rows, so put it back on 5 minutes until these
-- drain (it switches itself to daily again once every branch reads 0).
do $cadence$
begin
  if exists (select 1 from cron.job where jobname = 'listing_url_sweep' and schedule <> '*/5 * * * *') then
    perform public.cron_reschedule_logged('listing_url_sweep', '*/5 * * * *', 'event_social_post_links_2026_12');
  end if;
end
$cadence$;

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.run_listing_url_sweep(integer)'::regprocedure),
                               '--[^' || chr(10) || ']*', '', 'g');
begin
  if (length(v_src) - length(replace(v_src, 'instagram\.com/(p|reels?|explore|stories)/', '')))
       / length('instagram\.com/(p|reels?|explore|stories)/') <> 2 then
    raise exception 'run_listing_url_sweep: post-link pattern not in both places';
  end if;
  if position('facebook\.com/p/' in v_src) > 0 then
    raise exception 'run_listing_url_sweep must not match Facebook /p/ pages';
  end if;
end
$verify$;
