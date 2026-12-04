-- Referral links belong in utility navigation, not canonical definitions.
-- The December cleanup left 501 utility summaries reading "Related reading…";
-- 273 tripped the unchanged short, repeated-description hygiene sentinel.
-- Keep vocabulary, relationships, genuine summaries/translations and reading links.
set local statement_timeout = '120s';
set local lock_timeout = '5s';
select set_config('app.actor', 'admin:tag-referral-summary-repair-20261204', true);

create or replace function api_private.normalize_tag_referral_summaries()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if btrim(new.description) ~* '^Related reading([: ]|$)' then
    new.description := null;
    new.prose_reviewed_at := null;
  end if;
  if btrim(new.short_description) ~* '^Related guides?: ' then
    new.short_description := null;
  end if;
  if jsonb_typeof(new.description_i18n) = 'object' then
    new.description_i18n := coalesce((
      select jsonb_object_agg(e.key, e.value)
      from jsonb_each(new.description_i18n) as e
      where jsonb_typeof(e.value) <> 'string'
         or btrim(e.value #>> '{}') !~* '^Related (reading([: ]|$)|guides?: )'
    ), '{}'::jsonb);
  end if;
  return new;
end;
$function$;

revoke all on function api_private.normalize_tag_referral_summaries() from public, anon, authenticated;

drop trigger if exists a_tag_referral_summary_guard on public.unified_tags;
create trigger a_tag_referral_summary_guard
before insert or update of description, short_description, description_i18n
on public.unified_tags
for each row execute function api_private.normalize_tag_referral_summaries();

-- DATA REPAIR BEGIN: also safe to apply before this guard deploys, to unblock CI.
update public.unified_tags
set description = null,
    short_description = case
      when btrim(short_description) ~* '^Related guides?: ' then null
      else short_description end,
    description_i18n = case when jsonb_typeof(description_i18n) = 'object' then
      coalesce((select jsonb_object_agg(e.key, e.value)
                from jsonb_each(description_i18n) as e
                where jsonb_typeof(e.value) <> 'string'
                   or btrim(e.value #>> '{}') !~* '^Related (reading([: ]|$)|guides?: )'), '{}'::jsonb)
      else description_i18n end,
    prose_reviewed_at = null,
    updated_at = now()
where status = 'active' and merged_into_id is null
  and publication_role = 'utility' and not seo_indexable
  and btrim(description) ~* '^Related reading([: ]|$)';
-- DATA REPAIR END
