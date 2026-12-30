-- Run after 99991790059807_milestone_data_quality_programme.sql.
begin;

do $$
declare
  v_year uuid;
  v_month uuid;
  v_tier_a uuid;
  v_merge_drop uuid;
  v_year_dims jsonb;
  v_month_dims jsonb;
begin
  insert into public.milestones(
    slug,title,description,date,date_precision,category,impact,significance,
    sources,status,review_status,seo_indexable
  ) values (
    'dq-year-precision','Year precision fixture',repeat('A',100),'1990-01-01','year',
    'culture-media','positive',3,'[{"label":"Source","url":"https://example.com/year"}]',
    'draft','approved',false
  ) returning id into v_year;
  insert into public.milestones(
    slug,title,description,date,date_precision,category,impact,significance,
    sources,status,review_status,seo_indexable
  ) values (
    'dq-month-precision','Month precision fixture',repeat('A',100),'1990-02-01','month',
    'culture-media','positive',3,'[{"label":"Source","url":"https://example.com/month"}]',
    'draft','approved',false
  ) returning id into v_month;

  perform public.sync_milestone_source_health(v_year);
  perform public.sync_milestone_source_health(v_month);
  update public.milestone_source_health set health_state='healthy',last_checked_at=now(),supports=array['event','date']
  where milestone_id in (v_year,v_month);
  v_year_dims:=public.compute_milestone_quality_dimensions(v_year);
  v_month_dims:=public.compute_milestone_quality_dimensions(v_month);
  assert v_year_dims->>'completeness_score'=v_month_dims->>'completeness_score',
    'year precision was penalized against month precision';
  assert v_year_dims->'date_evidence'->>'pass'='true','sourced year precision failed';

  update public.milestone_source_health set health_state='rate_limited',http_status=429
  where milestone_id=v_year;
  v_year_dims:=public.compute_milestone_quality_dimensions(v_year);
  assert (v_year_dims->'source_health'->>'missing')::int=0,'429 was treated as dead';
  assert (v_year_dims->'source_health'->>'unverified')::int=1,'429 was not queued as unverified';

  insert into public.milestone_duplicate_candidates(
    milestone_id_1,milestone_id_2,confidence,signals
  ) values (
    least(v_year,v_month),greatest(v_year,v_month),.95,'{"fixture":true}'::jsonb
  );
  v_year_dims:=public.compute_milestone_quality_dimensions(v_year);
  assert v_year_dims->'duplicate_risk'->>'pass'='false',
    'high-confidence duplicate did not fail the duplicate dimension';

  insert into public.milestones(
    slug,title,description,date,date_precision,category,impact,significance,is_featured,
    sources,status,review_status,seo_indexable,image_waiver_reason,link_requirement
  ) values (
    'dq-tier-a','Tier A fixture',repeat('B',100),'1969-06-01','month',
    'uprising-movement','positive',5,true,
    '[{"label":"Archive","url":"https://archives.example.org/a"},{"label":"Paper","url":"https://news.example.net/b"}]',
    'draft','approved',false,'No event-specific licensed image survives.','not_applicable'
  ) returning id into v_tier_a;
  perform public.sync_milestone_source_health(v_tier_a);
  update public.milestone_source_health set health_state='healthy',supports=array['event','date'],source_class=case
    when domain='archives.example.org' then 'institutional' else 'reputable_secondary' end
  where milestone_id=v_tier_a;
  assert public.compute_milestone_quality_dimensions(v_tier_a)->'corroboration'->>'pass'='true',
    'Tier A authoritative two-source evidence failed';

  insert into public.milestones(
    slug,title,description,date,date_precision,category,impact,significance,
    sources,status,review_status,seo_indexable
  ) values (
    'dq-merge-drop','Merge lifecycle fixture',repeat('C',100),'1990-01-01','year',
    'culture-media','neutral',3,'[{"label":"Merged source","url":"https://merge.example.org/evidence"}]',
    'draft','approved',false
  ) returning id into v_merge_drop;
  perform public.sync_milestone_source_health(v_merge_drop);
  update public.milestone_source_health set health_state='healthy',supports=array['event','date']
  where milestone_id=v_merge_drop;
  update public.milestones set duplicate_of_id=v_year where id=v_merge_drop;
  perform public.sync_milestone_source_health(null);
  assert exists(select 1 from jsonb_array_elements((select sources from public.milestones where id=v_year)) s
    where s->>'url'='https://merge.example.org/evidence'),'merge lost duplicate evidence';
  assert not exists(select 1 from public.milestone_source_health where milestone_id=v_merge_drop),
    'merge left stale source-health rows';

  begin
    update public.milestones set image_url='https://example.com/unattributed.jpg' where id=v_tier_a;
    raise exception 'incomplete image attribution was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.milestones(slug,title,date,category,sources,status,review_status)
    values('dq-invalid-publish','Invalid publish','2000-01-01','other','[]','published','approved');
    raise exception 'milestone without description/source was published';
  exception when check_violation then null;
  end;
end $$;

rollback;
