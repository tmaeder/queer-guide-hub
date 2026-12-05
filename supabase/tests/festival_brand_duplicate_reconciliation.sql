begin;
do $$
declare
  fixture_city uuid;
  country uuid;
  keeper uuid := gen_random_uuid();
  alias uuid := gen_random_uuid();
  independent uuid := gen_random_uuid();
  unresolved uuid := gen_random_uuid();
  ambiguous uuid := gen_random_uuid();
  other_keeper uuid := gen_random_uuid();
  main_event uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
  unbranded_event uuid := gen_random_uuid();
  future_event uuid := gen_random_uuid();
  suffix text := replace(gen_random_uuid()::text, '-', '');
  alias_title text;
begin
  select f.city_id, f.country_id into fixture_city, country from public.festivals f
    where f.city_id is not null limit 1;
  assert fixture_city is not null, 'Fixture needs an existing city';
  alias_title := 'QG Alias ' || suffix;
  insert into public.festivals(id,name,slug,brand_key,city_id,country_id) values
    (keeper,'QG Keeper '||suffix,'qg-keeper-'||suffix,'qgkeeper'||suffix,fixture_city,country),
    (alias,alias_title,'qg-alias-'||suffix,public.dedup_despace(alias_title),fixture_city,country),
    (independent,'QG Independent '||suffix,'qg-independent-'||suffix,'qgindependent'||suffix,fixture_city,country),
    (unresolved,'QG Unresolved '||suffix,'qg-unresolved-'||suffix,'qgunresolved'||suffix,fixture_city,country),
    (ambiguous,'QG Ambiguous '||suffix,'qg-ambiguous-'||suffix,'qgambiguous'||suffix,fixture_city,country),
    (other_keeper,'QG Other '||suffix,'qg-other-'||suffix,'qgother'||suffix,fixture_city,country);
  insert into public.events(id,title,slug,event_type,start_date,end_date,city_id,country_id,festival_id,status) values
    (main_event,'QG Keeper '||suffix,'qg-main-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,keeper,'active'),
    (other_event,'QG Other '||suffix,'qg-other-event-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,other_keeper,'active');
  insert into public.events(title,slug,event_type,start_date,end_date,city_id,country_id,festival_id,duplicate_of_id,status) values
    (alias_title,'qg-duplicate-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,alias,main_event,'active'),
    ('QG Duplicated '||suffix,'qg-duplicated-independent-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,independent,main_event,'active'),
    ('QG Independent '||suffix,'qg-independent-event-'||suffix,'festival','2098-02-16','2098-02-22',fixture_city,country,independent,null,'active'),
    ('QG Unresolved '||suffix,'qg-unresolved-event-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,unresolved,main_event,'active'),
    ('QG Ambiguous One '||suffix,'qg-ambiguous-one-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,ambiguous,main_event,'active'),
    ('QG Ambiguous Two '||suffix,'qg-ambiguous-two-'||suffix,'festival','2097-02-16','2097-02-22',fixture_city,country,ambiguous,other_event,'active');
  -- One unresolved edition vetoes a merge, even when another has a valid target.
  insert into public.events(title,slug,event_type,start_date,end_date,city_id,country_id,festival_id,duplicate_of_id,status) values
    ('QG Unknown '||suffix,'qg-unknown-'||suffix,'festival','2098-02-16','2098-02-22',fixture_city,country,unresolved,other_event,'active');
  insert into public.events(id,title,slug,event_type,start_date,status)
    values(unbranded_event,'QG Unbranded '||suffix,'qg-unbranded-'||suffix,'festival','2098-02-16','active');
  update public.events set duplicate_of_id=unbranded_event where slug='qg-unknown-'||suffix;

  update public.festivals set city_id=null where id=alias;
  perform api_private.reconcile_duplicate_festival_brands();
  assert (select listed and merged_into_id is null from public.festivals where id=alias), 'Missing or conflicting city must veto brand merge';
  update public.festivals set city_id=fixture_city where id=alias;
  perform api_private.reconcile_duplicate_festival_brands();
  assert exists(select 1 from public.festivals where id=alias and not listed and merged_into_id=keeper), 'Duplicate brand must merge';
  assert exists(select 1 from public.festival_slug_redirects where old_slug='qg-alias-'||suffix and festival_id=keeper), 'Old URL must redirect';
  assert not exists(select 1 from public.events where festival_id=alias), 'Edition links must move';
  assert (select count(*)=3 from public.festivals where id in (independent,unresolved,ambiguous) and listed and merged_into_id is null), 'Independent, unresolved and ambiguous brands must stay separate';
  assert api_private.reconcile_duplicate_festival_brands()=0, 'Reconciliation must be idempotent';

  -- A later edition under the old name follows the retained alias brand key.
  insert into public.events(id,title,slug,event_type,start_date,end_date,city_id,country_id,status)
    values(future_event,alias_title||' 2098','qg-future-'||suffix,'festival','2098-02-16','2098-02-22',fixture_city,country,'active');
  perform public.run_festival_brand_link(2000);
  assert (select festival_id=keeper from public.events where id=future_event), 'Future alias edition must reuse canonical brand';
  assert not has_function_privilege('anon','api_private.reconcile_duplicate_festival_brands()','execute'), 'No anonymous writes';
  assert not has_function_privilege('authenticated','api_private.reconcile_duplicate_festival_brands()','execute'), 'No member writes';
end;
$$;
rollback;
