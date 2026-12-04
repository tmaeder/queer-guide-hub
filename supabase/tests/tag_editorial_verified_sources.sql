-- Run after the migration in a transaction. Fixtures and changes roll back.
begin;

do $test$
declare
  v_tag uuid;
  v_source uuid;
begin
  insert into public.unified_tags(name,slug,status,publication_role,source_required,category_id,
    source_review_status,description,short_description,prose_reviewed_at,
    ontology_review_status,localisation_review_status,seo_indexable)
  values ('Editorial source regression fixture','editorial-source-regression-fixture',
    'active','article',true,(select category_id from public.unified_tags where slug='therapy'),
    'complete','Regression fixture definition.',
    'Regression fixture summary.',now(),'none_applicable','deferred',false)
  returning id into v_tag;

  if not exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Missing citation must stay flagged';
  end if;

  insert into public.tag_sources(tag_id,source_type,source_url,claim_summary)
  values(v_tag,'editorial:regression-test','https://example.org/reference','Fixture claim')
  returning id into v_source;
  if not exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Unverified editorial citation must stay flagged';
  end if;

  update public.tag_sources set verified_at=now() where id=v_source;
  if exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Verified editorial citation must satisfy source finding';
  end if;

  update public.tag_sources set claim_summary=' ' where id=v_source;
  if not exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Empty claim must stay flagged';
  end if;

  update public.tag_sources set claim_summary='Fixture claim',source_url=null where id=v_source;
  if not exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Missing source URL must stay flagged';
  end if;

  update public.tag_sources set source_url='https://example.org/reference',source_type='wikidata' where id=v_source;
  if not exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Verified import must not masquerade as reviewed editorial citation';
  end if;

  update public.tag_sources set source_type='editorial' where id=v_source;
  update public.unified_tags set source_review_status='pending' where id=v_tag;
  if exists(select 1 from public.unified_tags
    where id=v_tag and publication_role='article') then
    raise exception 'Pending source review must not publish as article';
  end if;

  update public.unified_tags set source_review_status='complete',publication_role='article' where id=v_tag;
  update public.tag_sources set source_type='statute',is_public=true,
    official_title='Fixture statute',jurisdiction='CH',verified_at=null where id=v_source;
  if exists(select 1 from public.admin_review_tag_editorial_issues
    where id=v_tag and issue_code='high_risk_missing_source') then
    raise exception 'Existing public formal citations must remain accepted';
  end if;
end;
$test$;

rollback;
select 'passed: eight editorial source regression checks; fixtures rolled back' as result;
