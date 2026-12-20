-- Exclude empty proposals from the source views used by queue reads and refreshes.
set local lock_timeout = '5s';
set local search_path = pg_catalog;
select pg_advisory_xact_lock(hashtext('admin_review_worklist'));

do $migration$
declare
  source record;
  original_query text;
  view_options text;
  condition text;
  proposal_value constant text := $value$
    exists (
      select 1 from (select case
        when jsonb_typeof(proposed.meta -> 'proposed_value') = 'object'
          and (proposed.meta -> 'proposed_value') ?| array['field', 'value']
        then proposed.meta #> '{proposed_value,value}'
        else proposed.meta -> 'proposed_value'
      end as candidate) payload
      where candidate not in ('null'::jsonb, '{}'::jsonb, '[]'::jsonb)
        and (jsonb_typeof(candidate) <> 'string' or candidate #>> '{}' ~ '[^[:space:]]')
  $value$;
begin
  for source in
    select s.queue_key, s.view_name
    from public.admin_review_sources s
    where s.queue_key in (
      'venue-category', 'org-link-review', 'milestone-links', 'editorial',
      'tags', 'ai-suggestions', 'tag-enrichment', 'milestone-review',
      'quality-city', 'quality-marketplace', 'quality-other', 'quality-personality',
      'quality-tag', 'quality-venue', 'quality-village'
    )
    order by s.queue_key
  loop
    condition := case source.queue_key
      when 'venue-category' then $condition$
        proposed.meta #>> '{proposal,suggested}' in (
          'bar', 'club', 'cafe', 'restaurant', 'hotel', 'sauna', 'cruising', 'outdoor',
          'shop', 'community_center', 'event-venue', 'theater', 'gallery', 'salon',
          'gym', 'toilet', 'other'
        )
      $condition$
      when 'org-link-review' then $condition$
        proposed.meta #>> '{org,id}' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
      $condition$
      when 'milestone-links' then $condition$
        proposed.meta ->> 'proposed_role_kind' ~ '[^[:space:]]'
      $condition$
      when 'editorial' then $condition$
        (proposed.meta ->> 'draft_hook' ~ '[^[:space:]]'
          or proposed.meta ->> 'draft_long' ~ '[^[:space:]]')
      $condition$
      when 'tags' then $condition$
        proposed.entity_id is not null and proposed.meta ->> 'tag_id' is not null
      $condition$
      else null
    end;

    if source.queue_key in ('ai-suggestions', 'tag-enrichment') then
      -- Translation review only pre-fills text.
      condition := proposal_value || $condition$
        and (proposed.meta ->> 'suggestion_type' is distinct from 'translation'
          or jsonb_typeof(candidate) = 'string'))
      $condition$;
    elsif condition is null then
      condition := proposal_value || ')';
      -- Missing milestone descriptions use a manual writing workflow.
      if source.queue_key = 'milestone-review' then
        condition := 'proposed.meta ->> ''field'' = ''description'' or (' || condition || ')';
      end if;
    end if;

    -- Replace in place to keep the view's grants, owner, options and dependencies.
    select pg_get_viewdef(v.oid),
      (select ' with (' || string_agg(format('%I = %L', option_name, option_value), ', ') || ')'
       from pg_options_to_table(v.reloptions))
    into strict original_query, view_options
    from pg_class v
    where v.oid = format('public.%I', source.view_name)::regclass;

    execute format('create or replace view public.%I%s as select proposed.* from (%s) proposed where (%s)',
      source.view_name, coalesce(view_options, ''), rtrim(original_query, ';' || chr(10)), condition);

    -- These sources are cached as individual record cases before proposal grouping.
    execute format($retire$
      update public.admin_review_cases c
      set active = false, updated_at = now()
      where c.active
        and c.source_keys = array[$1]::text[]
        and c.item ->> 'queue_type' = $1
        and not exists (select 1 from public.%I s where s.id = (c.item ->> 'id')::uuid)
    $retire$, source.view_name) using source.queue_key;

    insert into api_private.review_inbox_dirty(source_key, transaction_id)
    values (source.queue_key, pg_current_xact_id())
    on conflict do nothing;
  end loop;
end
$migration$;
