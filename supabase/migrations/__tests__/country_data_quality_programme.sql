-- Run after 20260924043359_country_data_quality_programme.sql on a non-production DB.
begin;

do $test$
declare
  v_country public.countries%rowtype;
  v_other public.countries%rowtype;
  v_city uuid;
  v_venue uuid;
  v_event uuid;
  v_person uuid;
  v_health jsonb;
  v_before smallint;
  v_after smallint;
  v_draft uuid;
  v_draft_entity uuid := gen_random_uuid();
begin
  select * into v_country from public.countries
  where duplicate_of_id is null and shell_status='real' order by code limit 1;
  select * into v_other from public.countries
  where duplicate_of_id is null and id<>v_country.id order by code limit 1;
  assert v_country.id is not null and v_other.id is not null,'fixture needs two countries';

  v_before:=public.country_completeness_value(v_country);
  v_country.editorial_long:=repeat('Compatibility prose must not affect completeness. ',5);
  v_after:=public.country_completeness_value(v_country);
  assert v_before=v_after,'editorial_long is still double-counted';

  v_country.shell_status:='territory';
  v_country.enrichment_status:=v_country.enrichment_status #- '{seo,override}';
  assert not public.country_meets_publishability(v_country),'territory published without reviewed override';

  insert into public.cities(name,slug,country_id,shell_status,seo_indexable,latitude,longitude)
  values('Country quality fixture','country-quality-fixture-'||substr(gen_random_uuid()::text,1,8),
    v_country.id,'real',false,1,1) returning id into v_city;
  insert into public.venues(name,slug,address,category,city_id,country_id)
  values('Country quality venue','country-quality-venue-'||substr(gen_random_uuid()::text,1,8),
    'Fixture address','community_center',v_city,v_country.id) returning id into v_venue;
  insert into public.events(title,slug,city,event_type,start_date,venue_id,country_id)
  values('Country quality event','country-quality-event-'||substr(gen_random_uuid()::text,1,8),
    'Fixture city','community',now()+interval '1 day',v_venue,v_other.id) returning id into v_event;
  assert (select country_id=v_country.id and city_id=v_city from public.events where id=v_event),
    'event trigger did not derive venue geography';

  insert into public.personalities(name,slug,city_id,country_id,profession)
  values('Country quality person','country-quality-person-'||substr(gen_random_uuid()::text,1,8),
    v_city,v_other.id,'Country quality fixture') returning id into v_person;
  assert (select country_id=v_country.id from public.personalities where id=v_person),
    'personality trigger did not derive birthplace country';

  v_health:=public.country_quality_health();
  assert coalesce((v_health->>'probe_ok')::boolean,false),'country health RPC failed closed';
  assert v_health?'dimensions' and v_health?'issues' and v_health?'backlogs',
    'country health RPC omitted contract sections';
  assert v_health?'review_readiness'
    and v_health->'review_readiness'?'editorial'
    and v_health->'review_readiness'?'translation'
    and v_health->'review_readiness'?'image',
    'country health RPC omitted review-readiness sections';
  assert (v_health->'review_readiness'->'editorial'->>'total')::integer =
      (v_health->'review_readiness'->'editorial'->>'ready')::integer
      + (v_health->'review_readiness'->'editorial'->>'blocked')::integer,
    'editorial readiness totals do not reconcile';

  assert not has_function_privilege('anon','public.country_quality_health()','execute'),
    'anonymous role can execute country quality RPC';
  assert has_function_privilege('authenticated','public.country_quality_health()','execute'),
    'authenticated admin path cannot execute country quality RPC';

  insert into public.editorial_drafts(
    entity_type, entity_id, draft_hook, draft_long, status, model, citations, source_hash
  ) values (
    'country', v_draft_entity, 'A grounded country hook',
    'First grounded sentence. Second grounded sentence. Third grounded sentence.',
    'rejected', 'country-quality-test', '[]'::jsonb, null
  ) returning id into v_draft;

  begin
    update public.editorial_drafts set status='published' where id=v_draft;
    assert false, 'country draft published without claim-level provenance';
  exception when others then
    assert sqlerrm like '%grounding source hash%',
      'country publication guard returned an unexpected error: '||sqlerrm;
  end;

  update public.editorial_drafts
  set citations=jsonb_build_array(
        jsonb_build_object(
          'role','rights','source','ilga','source_ref',v_country.code,
          'observed_at',now(),'claims',jsonb_build_object('legal_context','fixture')
        ),
        jsonb_build_object(
          'role','country_facts','source','rest-countries','source_ref',v_country.code,
          'observed_at',now(),'claims',jsonb_build_object('capital',v_country.capital)
        )
      ),
      source_hash=repeat('a',64),
      status='published'
  where id=v_draft;
  assert (select status='published' from public.editorial_drafts where id=v_draft),
    'grounded country draft did not pass publication guard';
end
$test$;

rollback;
