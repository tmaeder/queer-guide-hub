-- Shared snapshot supplies role-gated navigation badges without per-tab corpus scans.
-- Large corpus totals use planner estimates; small registries are counted exactly.
-- No entity rows, message contents or settings values leave this function.
begin;

create or replace function api_private.compute_admin_navigation_counts()
returns jsonb
language plpgsql security definer
set search_path = ''
as $function$
declare
  v_rank integer;
  v_floor integer;
  v_totals bigint[] := array[0::bigint,0::bigint,0::bigint];
  v_approximates boolean[] := array[false,false,false];
  v_result jsonb := '{}'::jsonb;
  v_count bigint;
  v_estimate real;
  v_total bigint := 0;
  v_approximate boolean := false;
  v_total_approximate boolean := false;
  v_table text;
  r record;
begin
  for r in select * from (values
    ('events', 'events', 'events', 1),
    ('organizations', 'organizations', 'organisations', 3),
    ('personalities', 'personalities', 'personalities', 1),
    ('milestones', 'milestones', 'milestones', 1),
    ('groups', 'community_groups', 'groups', 1),
    ('news', 'news_articles', 'news articles', 1),
    ('news-sources', 'news_sources', 'news sources', 2),
    ('guides', 'guides', 'guides', 1),
    ('pages', 'cms_pages', 'pages', 1),
    ('marketplace', 'marketplace_listings', 'listings', 1),
    ('tags', 'unified_tags', 'tags', 1),
    ('users', 'profiles', 'users', 3),
    ('email', 'email_campaigns', 'email campaigns', 3),
    ('affiliate', 'affiliate_partners', 'affiliate partners', 3),
    ('automation', 'admin_automations', 'automations', 2),
    ('pipelines', 'pipeline_definitions', 'pipelines', 3),
    ('search-intelligence', 'search_queries', 'search queries', 3),
    ('analytics', 'user_events', 'tracked events', 3),
    ('audit-log', 'cms_audit_log', 'audit entries', 3),
    ('security', 'security_events', 'security events', 3),
    ('trust', 'user_risk_flags', 'risk flags', 3)
  ) as sources(item_id, table_name, unit, min_rank) loop
    select c.reltuples into v_estimate from pg_catalog.pg_class c
      where c.oid = pg_catalog.to_regclass('public.' || r.table_name);
    v_approximate := coalesce(v_estimate >= 20000, false);
    if v_approximate then
      v_count := v_estimate::bigint;
    else
      execute format('select count(*) from public.%I', r.table_name) into v_count;
    end if;
    v_result := v_result || jsonb_build_object(r.item_id,
      jsonb_build_object('count', v_count, 'unit', r.unit, 'approximate', v_approximate, 'minRank', r.min_rank));
  end loop;

  -- All-content registry tables. Kept in sync by the navigation-count contract test.
  foreach v_table in array array['tag_categories','news_categories','marketplace_categories','event_categories','amenities','kink_categories','kink_items','taxonomy_terms','competitions','events','personalities','news_articles','cities','countries','unified_tags','marketplace_listings','marketplace_brands','community_groups','cms_pages','hotels','queer_villages','organizations','venues','cms_landmarks','redirects','venue_services','event_types','event_amenities','event_services','accessibility_attributes','target_groups','professions'] loop
    v_floor := 1;
    if v_table = any(array['organizations','hotels','marketplace_brands','redirects','venues']) then
      v_floor := 3;
    end if;
    if v_table = any(array[
      'competitions','tag_categories','news_categories','marketplace_categories','event_categories',
      'amenities','kink_categories','kink_items','taxonomy_terms','venue_services',
      'event_types','event_amenities','event_services','accessibility_attributes',
      'target_groups','professions'
    ]) then v_floor := 2; end if;
    select c.reltuples into v_estimate from pg_catalog.pg_class c
      where c.oid = pg_catalog.to_regclass('public.' || v_table);
    if coalesce(v_estimate >= 20000, false) then
      v_count := v_estimate::bigint;
      v_approximate := true;
    else
      execute format('select count(*) from public.%I', v_table) into v_count;
      v_approximate := false;
    end if;
    for v_rank in v_floor..3 loop
      v_totals[v_rank] := v_totals[v_rank] + v_count;
      v_approximates[v_rank] := v_approximates[v_rank] or v_approximate;
    end loop;
  end loop;
  for v_rank in 1..3 loop
    v_result := v_result || jsonb_build_object('all-content-' || v_rank,
      jsonb_build_object('count', v_totals[v_rank], 'unit', 'content records', 'approximate', v_approximates[v_rank]));
  end loop;

  select (select count(*) from public.countries) + (select count(*) from public.cities)
    + (select count(*) from public.queer_villages) into v_count;
  v_result := v_result || jsonb_build_object('geography',
    jsonb_build_object('count', v_count, 'unit', 'countries, cities and villages'));

  select count(distinct n.author) into v_count from public.news_articles n
    where n.author is not null and btrim(n.author) <> '';
  v_result := v_result || jsonb_build_object('news-authors',
    jsonb_build_object('count', v_count, 'unit', 'news authors', 'minRank', 2));

  select (select count(*) from public.image_assets where status = 'active')
    + (select count(*) from public.cms_media) into v_count;
  v_result := v_result || jsonb_build_object('media-library',
    jsonb_build_object('count', v_count, 'unit', 'media assets'));

  select count(*) into v_count from public.admin_lifecycle_audit
    where action = 'delete' and restored_at is null and row_snapshot is not null;
  v_result := v_result || jsonb_build_object('trash',
    jsonb_build_object('count', v_count, 'unit', 'restorable records'));

  select count(*) into v_count from public.community_submissions
    where content_type = 'feedback' and feedback_status in ('new','under_review');
  v_result := v_result || jsonb_build_object('feedback',
    jsonb_build_object('count', v_count, 'unit', 'open feedback items'));

  select count(*) into v_count from public.contact_center_tickets;
  v_result := v_result || jsonb_build_object('postfach',
    jsonb_build_object('count', v_count, 'unit', 'contact center tickets', 'minRank', 3));

  select count(*) into v_count from public.redirects
    where type = 'SHORT' and slug like 'flyer-%';
  v_result := v_result || jsonb_build_object('marketing-overview',
    jsonb_build_object('count', v_count, 'unit', 'flyer short links', 'minRank', 3));

  v_total := 0;
  v_total_approximate := false;
  foreach v_table in array array[
    'redirects','venue_redirects','username_redirects','venue_slug_redirects',
    'city_slug_redirects','country_slug_redirects','event_slug_redirects',
    'guide_slug_redirects','hotel_slug_redirects','marketplace_slug_redirects',
    'marketplace_brand_slug_redirects','milestone_slug_redirects','news_slug_redirects',
    'org_slug_redirects','personality_slug_redirects','tag_slug_redirects','village_slug_redirects'
  ] loop
    select c.reltuples into v_estimate from pg_catalog.pg_class c
      where c.oid = pg_catalog.to_regclass('public.' || v_table);
    if coalesce(v_estimate >= 20000, false) then
      v_count := v_estimate::bigint;
      v_total_approximate := true;
    else
      execute format('select count(*) from public.%I', v_table) into v_count;
    end if;
    v_total := v_total + v_count;
  end loop;
  v_result := v_result || jsonb_build_object('redirects',
    jsonb_build_object('count', v_total, 'unit', 'stored redirects', 'minRank', 3, 'approximate', v_total_approximate));

  select (select count(*) from public.scrape_sources)
    + (select count(*) from public.ingestion_sources)
    + (select count(*) from public.news_sources) into v_count;
  v_result := v_result || jsonb_build_object('data-sources',
    jsonb_build_object('count', v_count, 'unit', 'data sources', 'minRank', 3));

  select coalesce(sum((node->>'count')::bigint),0) into v_count
    from public.content_graph_stats s
    cross join lateral jsonb_array_elements(s.snapshot->'nodes') node;
  v_result := v_result || jsonb_build_object('content-graph',
    jsonb_build_object('count', v_count, 'unit', 'nodes in latest graph snapshot', 'minRank', 3));

  select (select count(*) from public.styleguide_rules)
    + (select count(*) from public.styleguide_terms)
    + (select count(*) from public.styleguide_examples) into v_count;
  v_result := v_result || jsonb_build_object('styleguide',
    jsonb_build_object('count', v_count, 'unit', 'editorial rules, terms and examples', 'minRank', 3));
  return v_result;
end;
$function$;
revoke all on function api_private.compute_admin_navigation_counts() from public, anon, authenticated;
grant execute on function api_private.compute_admin_navigation_counts() to service_role;

create table if not exists api_private.admin_navigation_counts_cache (
  id boolean primary key default true check (id),
  payload jsonb not null,
  computed_at timestamptz not null
);
alter table api_private.admin_navigation_counts_cache enable row level security;
revoke all on api_private.admin_navigation_counts_cache from public, anon, authenticated;

create or replace function api_private.refresh_admin_navigation_counts()
returns void language plpgsql security definer set search_path = ''
as $function$
begin
  if not pg_catalog.pg_try_advisory_xact_lock(741827960325::bigint) then return; end if;
  insert into api_private.admin_navigation_counts_cache (id, payload, computed_at)
  values (true, api_private.compute_admin_navigation_counts(), clock_timestamp())
  on conflict (id) do update set payload = excluded.payload, computed_at = excluded.computed_at;
end;
$function$;
revoke all on function api_private.refresh_admin_navigation_counts() from public, anon, authenticated;
grant execute on function api_private.refresh_admin_navigation_counts() to service_role;

create or replace function api_private.get_admin_navigation_counts()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_rank integer;
  v_payload jsonb;
  v_as_of timestamptz;
  v_result jsonb;
  v_count bigint;
begin
  if auth.role() = 'service_role' then
    v_rank := 3;
  elsif auth.uid() is null then
    raise exception 'unauthorized' using errcode = '42501';
  elsif public.has_any_role_jwt(array['admin'::public.app_role]) then
    v_rank := 3;
  elsif public.has_any_role_jwt(array['moderator'::public.app_role]) then
    v_rank := 2;
  elsif public.has_any_role_jwt(array['editor'::public.app_role]) then
    v_rank := 1;
  else
    raise exception 'unauthorized' using errcode = '42501';
  end if;


  select payload, computed_at into v_payload, v_as_of
    from api_private.admin_navigation_counts_cache where id;
  if v_payload is null then raise exception 'Navigation count snapshot unavailable'; end if;
  select coalesce(jsonb_object_agg(key, (value - 'minRank') || jsonb_build_object('asOf', v_as_of)), '{}'::jsonb)
    into v_result from jsonb_each(v_payload)
    where coalesce((value->>'minRank')::integer, 1) <= v_rank
      and key not like 'all-content-%';
  v_result := v_result || jsonb_build_object('all-content',
    (v_payload->('all-content-' || v_rank)) || jsonb_build_object('asOf', v_as_of));
  if v_rank < 3 then
    -- Personal inbox totals never enter shared cache.
    select count(*) into v_count from public.admin_messages
      where sender_id = auth.uid() or (recipient_id = auth.uid() and is_draft = false);
    v_result := v_result || jsonb_build_object('postfach',
      jsonb_build_object('count', v_count, 'unit', 'staff messages'));
  end if;
  return v_result;
end;
$function$;
revoke all on function api_private.get_admin_navigation_counts() from public, anon;
grant execute on function api_private.get_admin_navigation_counts() to authenticated, service_role;

create or replace function public.get_admin_navigation_counts()
returns jsonb language sql stable set search_path = ''
as $function$select api_private.get_admin_navigation_counts()$function$;
revoke all on function public.get_admin_navigation_counts() from public, anon;
grant execute on function public.get_admin_navigation_counts() to authenticated, service_role;

insert into public.admin_automations (name, slug, description, action, trigger, schedule, enabled, managed_by, can_run_now, can_dry_run)
values ('Admin navigation counts refresh', 'admin_navigation_counts_refresh',
  'Refreshes shared navigation totals; browser reads never scan corpus tables.',
  jsonb_build_object('type','rpc','fn','api_private.refresh_admin_navigation_counts',
    'command','SELECT api_private.refresh_admin_navigation_counts();',
    'jobname','admin_navigation_counts_refresh'),
  jsonb_build_object('type','schedule'), '*/5 * * * *', true, 'system', false, false)
on conflict (slug) do update set action = excluded.action, schedule = excluded.schedule,
  description = excluded.description, enabled = true;

-- Match existing admin-count cadence; browser reads never scan corpus tables.
do $cron$
begin
  perform cron.unschedule('admin_navigation_counts_refresh')
    where exists (select 1 from cron.job where jobname = 'admin_navigation_counts_refresh');
  perform cron.schedule('admin_navigation_counts_refresh', '*/5 * * * *',
    'SELECT api_private.refresh_admin_navigation_counts();');
end;
$cron$;
select api_private.refresh_admin_navigation_counts();

notify pgrst, 'reload schema';
commit;
