-- One role-gated request supplies every data-backed navigation badge.
-- Large corpus totals use planner estimates; small registries are counted exactly.
-- No entity rows, message contents or settings values leave this function.
begin;

create or replace function api_private.get_admin_navigation_counts()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
declare
  v_rank integer;
  v_result jsonb := '{}'::jsonb;
  v_count bigint;
  v_estimate real;
  v_total bigint := 0;
  v_approximate boolean := false;
  v_total_approximate boolean := false;
  v_table text;
  r record;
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
    if v_rank < r.min_rank then continue; end if;
    select c.reltuples into v_estimate from pg_catalog.pg_class c
      where c.oid = pg_catalog.to_regclass('public.' || r.table_name);
    v_approximate := coalesce(v_estimate >= 20000, false);
    if v_approximate then
      v_count := v_estimate::bigint;
    else
      execute format('select count(*) from public.%I', r.table_name) into v_count;
    end if;
    v_result := v_result || jsonb_build_object(r.item_id,
      jsonb_build_object('count', v_count, 'unit', r.unit, 'approximate', v_approximate));
  end loop;

  -- All-content registry tables. Kept in sync by the navigation-count contract test.
  foreach v_table in array array['tag_categories','news_categories','marketplace_categories','event_categories','amenities','kink_categories','kink_items','taxonomy_terms','competitions','events','personalities','news_articles','cities','countries','unified_tags','marketplace_listings','marketplace_brands','community_groups','cms_pages','hotels','queer_villages','organizations','venues','cms_landmarks','redirects','venue_services','event_types','event_amenities','event_services','accessibility_attributes','target_groups','professions'] loop
    if v_rank < 3 and v_table = any(array['organizations','hotels','marketplace_brands','redirects','venues']) then
      continue;
    end if;
    if v_rank < 2 and v_table = any(array[
      'competitions','tag_categories','news_categories','marketplace_categories','event_categories',
      'amenities','kink_categories','kink_items','taxonomy_terms','venue_services',
      'event_types','event_amenities','event_services','accessibility_attributes',
      'target_groups','professions'
    ]) then continue; end if;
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
  v_result := v_result || jsonb_build_object('all-content',
    jsonb_build_object('count', v_total, 'unit', 'content records', 'approximate', v_total_approximate));

  select (select count(*) from public.countries) + (select count(*) from public.cities)
    + (select count(*) from public.queer_villages) into v_count;
  v_result := v_result || jsonb_build_object('geography',
    jsonb_build_object('count', v_count, 'unit', 'countries, cities and villages'));

  if v_rank >= 2 then
    select count(distinct n.author) into v_count from public.news_articles n
      where n.author is not null and btrim(n.author) <> '';
    v_result := v_result || jsonb_build_object('news-authors',
      jsonb_build_object('count', v_count, 'unit', 'news authors'));
  end if;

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

  -- Personal messages must never be counted from another staff member's inbox.
  select count(*) into v_count from public.admin_messages
    where sender_id = auth.uid() or (recipient_id = auth.uid() and is_draft = false);
  v_result := v_result || jsonb_build_object('postfach',
    jsonb_build_object('count', v_count, 'unit', 'staff messages'));

  if v_rank = 3 then
    select count(*) into v_count from public.contact_center_tickets;
    v_result := v_result || jsonb_build_object('postfach',
      jsonb_build_object('count', v_count, 'unit', 'contact center tickets'));

    select count(*) into v_count from public.redirects
      where type = 'SHORT' and slug like 'flyer-%';
    v_result := v_result || jsonb_build_object('marketing-overview',
      jsonb_build_object('count', v_count, 'unit', 'flyer short links'));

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
      jsonb_build_object('count', v_total, 'unit', 'stored redirects', 'approximate', v_total_approximate));

    select (select count(*) from public.scrape_sources)
      + (select count(*) from public.ingestion_sources)
      + (select count(*) from public.news_sources) into v_count;
    v_result := v_result || jsonb_build_object('data-sources',
      jsonb_build_object('count', v_count, 'unit', 'data sources'));

    select coalesce(sum((node->>'count')::bigint),0) into v_count
      from public.content_graph_stats s
      cross join lateral jsonb_array_elements(s.snapshot->'nodes') node;
    v_result := v_result || jsonb_build_object('content-graph',
      jsonb_build_object('count', v_count, 'unit', 'nodes in latest graph snapshot'));

    select (select count(*) from public.styleguide_rules)
      + (select count(*) from public.styleguide_terms)
      + (select count(*) from public.styleguide_examples) into v_count;
    v_result := v_result || jsonb_build_object('styleguide',
      jsonb_build_object('count', v_count, 'unit', 'editorial rules, terms and examples'));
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

notify pgrst, 'reload schema';

commit;
