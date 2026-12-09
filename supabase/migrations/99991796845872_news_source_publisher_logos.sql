-- Logos for news sources.
--
-- A news source shows its publisher's logo (organizations.logo_url, see
-- useNewsSourceProfile). Podcasts already carry feed artwork. Of the 99 news
-- feeds, 53 had no publisher organization at all, so the logo pipeline
-- (enrich-logos -> logo_quality_jobs) could never reach them, and 43 of the
-- 46 linked publishers had never been queued: the organizations cron seeds
-- 4 rows a day in created_at order across ~100k organizations.
--
-- 1. Link every unlinked news feed to a publisher organization. Adopt an
--    existing one only when BOTH the domain and the name agree (a domain
--    alone is not enough: gomag.com is held by an unrelated photographer
--    whose website is a page on that site). Otherwise mint one.
-- 2. Queue every news publisher without a logo. Pending jobs are claimed
--    before the cron's own seeds, so the daily run works through them.

do $$
declare s record; v_org uuid; v_site text;
begin
  for s in
    select id, btrim(name) as name, website_url, url
    from public.news_sources
    where organization_id is null and coalesce(feed_type, 'news') = 'news'
  loop
    v_site := coalesce(nullif(btrim(s.website_url), ''),
                       'https://' || public.news_source_domain(s.url));

    select o.id into v_org
    from public.organizations o
    where o.duplicate_of_id is null and o.status <> 'archived'
      and public.org_normalize_domain(coalesce(o.website_domain, o.website))
          = public.org_normalize_domain(v_site)
      and lower(btrim(o.name)) = lower(s.name)
    order by o.created_at
    limit 1;

    if v_org is null then
      v_org := public.org_mint(s.name, v_site, null, null, null, 'publisher',
        jsonb_build_object('source', 'news_sources', 'news_source_id', s.id,
                           'migration', '99991796845872'),
        'active');
    else
      update public.organizations set roles = array_append(roles, 'publisher')
      where id = v_org and not ('publisher' = any(roles));
    end if;

    update public.news_sources set organization_id = v_org where id = s.id;
  end loop;
end $$;

insert into public.logo_quality_jobs (entity_table, entity_id, entity_name, expected_url, expected_website, evidence)
select distinct on (o.id) 'organizations', o.id, o.name, o.logo_url, o.website, '{}'::jsonb
from public.news_sources s
join public.organizations o on o.id = s.organization_id
where coalesce(s.feed_type, 'news') = 'news'
  and o.logo_url is null and o.website is not null
on conflict (entity_table, entity_id) do nothing;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
  from public.news_sources s
  left join public.organizations o on o.id = s.organization_id
  where coalesce(s.feed_type, 'news') = 'news'
    and (o.id is null or not ('publisher' = any(o.roles)) or o.website is null);
  if v_bad <> 0 then
    raise exception 'news_source_publisher_logos: % news feeds lack a publisher with a website', v_bad;
  end if;

  select count(*) into v_bad
  from public.news_sources s
  join public.organizations o on o.id = s.organization_id
  where coalesce(s.feed_type, 'news') = 'news' and o.logo_url is null
    and not exists (select 1 from public.logo_quality_jobs j
                    where j.entity_table = 'organizations' and j.entity_id = o.id);
  if v_bad <> 0 then
    raise exception 'news_source_publisher_logos: % news publishers without a logo are not queued', v_bad;
  end if;
end $verify$;
