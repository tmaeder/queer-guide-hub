-- ============================================================================
-- Translate country and city descriptions; stop translating marketplace ones
-- ----------------------------------------------------------------------------
-- Measured 2026-11-29: news titles carried 25,910 German translations while
-- country and city descriptions carried ZERO in any locale. The dispatcher had
-- no target for either: cities and countries were registered for `name` only.
-- Those are the evergreen pages that carry a destination's legal and safety
-- picture, the content a non-English traveller most needs in their language.
--
-- translate-i18n-batch now accepts `description` for both tables. A row in a
-- criminalizing or death-penalty country (location_is_high_risk) is NOT
-- published: its translation is stored as a pending ai_suggestion and the
-- page keeps the reviewed English. Deindexed city shells are skipped.
--
-- marketplace_listings.description is disabled: product copy at batch size 2
-- was the most expensive target for the least durable content. Existing
-- translations stay in place.
--
-- Soft on preconditions, hard on postconditions: re-running inserts nothing
-- and re-disables nothing.
-- ============================================================================

insert into public.i18n_translation_targets (table_name, field, locale, batch_limit, priority)
select t.table_name, 'description', l.locale, 6, t.priority
from (values ('countries', 10), ('cities', 50)) as t(table_name, priority)
cross join unnest(public.translation_locales()) as l(locale)
where not exists (
  select 1 from public.i18n_translation_targets x
  where x.table_name = t.table_name and x.field = 'description' and x.locale = l.locale
);

update public.i18n_translation_targets
   set enabled = false
 where table_name = 'marketplace_listings'
   and field = 'description'
   and enabled;

do $verify$
declare v int;
begin
  select count(*) into v
  from public.i18n_translation_targets
  where enabled and field = 'description' and table_name in ('countries', 'cities');
  if v <> 2 * cardinality(public.translation_locales()) then
    raise exception 'P1 failed: % enabled country/city description targets, expected %',
      v, 2 * cardinality(public.translation_locales());
  end if;

  select count(*) into v
  from public.i18n_translation_targets
  where enabled and table_name = 'marketplace_listings' and field = 'description';
  if v <> 0 then
    raise exception 'P2 failed: % marketplace description targets still enabled', v;
  end if;
end
$verify$;
