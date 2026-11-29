-- ============================================================================
-- Venue and event descriptions go back to the free LLM translation pipeline
-- ----------------------------------------------------------------------------
-- 99991795262696 moved venues.description, events.title and events.description
-- to a self-hosted TranslateGemma worker on the home NAS and disabled them
-- here. Measured 2026-11-29: that worker has never completed a job (1,593
-- pending, oldest 2026-11-22, last_done_at null); its container was never
-- started. So nothing has translated venues or events for eight days.
--
-- They are re-enabled on translate-i18n-batch (Cloudflare Workers AI / NVIDIA
-- free tier), which now selects only reachable pages: indexable, open venues
-- and upcoming events.
--
-- The NAS queue and its triggers stay in place. A source-text change still
-- clears that locale's translation, and this pipeline then re-translates the
-- new text on its next pass.
-- ============================================================================

update public.i18n_translation_targets
   set enabled = true
 where (table_name, field) in (('venues', 'description'), ('events', 'title'), ('events', 'description'))
   and not enabled;

do $verify$
declare v int;
begin
  -- End state, not a count: a fresh replay (CI) has no target rows at all,
  -- and asserting 30 there aborted every migration after this one.
  select count(*) into v
  from public.i18n_translation_targets
  where not enabled
    and (table_name, field) in (('venues', 'description'), ('events', 'title'), ('events', 'description'));
  if v <> 0 then
    raise exception 'P1 failed: % venue/event targets still disabled', v;
  end if;
end
$verify$;
