-- City review queue: create the towns the content names, then relink it.
--
-- After 20261219151412 the 17 open city_identity cases were placeholder shells
-- whose remaining venues name a town with no cities row (owner request
-- 2026-12-19: create the missing towns and relink their venues).
--
-- Eleven towns are created through city_resolve_or_create, each with its
-- Wikidata identifier and coordinates, resolved in one WDQS query from the
-- town's English Wikipedia article (2026-12-19):
--   Douglas, MI Q2172413        Wilson, NC Q595348        Custer, SD Q1026175
--   Nash, TX Q978847            Apalachicola, FL Q617392  Medora, ND Q2018799
--   Park Rapids, MN Q1924427    Lynd, MN Q2230088
--   Roanoke Rapids, NC Q2028322 Nong Khai Q1026138        Kamphaeng Phet Q2960445
-- Each venue is relinked on two signals: its own city text names the town and
-- either its coordinates sit within 13 km of the town's Wikidata point
-- (Douglas <=2, Custer 0.4, Nash 1.2, Apalachicola 1, Medora 0.2,
-- Wilson 12.8, Nong Khai 0.3, Kamphaeng Phet 2.2) or, with no coordinates, its
-- state or its shell names the town's state (Park Rapids, Lynd: shell
-- "Minnesota"; Roanoke Rapids: state North Carolina).
-- Two rows go to cities that already exist: Night club Pleasure (Port Arthur,
-- Texas) and the event "Carnival in Santa Cruz de Tenerife".
--
-- Piscataway, NJ (Q1428659) is NOT created: city_resolve_or_create refuses it
-- (geo_proximity, ambiguous) because an existing Edison row sits 0.2 km from its
-- Wikidata point. That guard stops a duplicate twin and is not overridden; the
-- one Piscataway venue stays on the New Jersey shell for a person.
--
-- Left on their shells, no defensible town: Company Club ("Wayne", a county),
-- Tantric Bar (a village near Sukhothai), Dao Fah and the "Chiang Mai Province"
-- row on Chang Phuak, the Long Island events, and the St. Augustine, Rockland,
-- Electoral Area A, Queensland and Iranian rural-district rows.
--
-- Shells left with no venues, events or hotels are archived by the existing
-- run_review_autonomy_geo_nonplace job (reversible; birthplace links stay).
-- Every relink is guarded on the row still sitting on its shell.
set local lock_timeout = '5s';

do $towns$
declare
  r record; v_res record; v_city uuid; v_moved int := 0; v_created int := 0;
begin
  perform set_config('app.actor', 'migration:99991797710000_city_queue_create_missing_towns', true);
  for r in select t.*, co.id as country_id from (values
    ('Douglas','US','Michigan',42.642778::numeric,-86.206111::numeric,'Q2172413', array['fabbaff5-42c5-4812-8f8b-7bd1a5731263','c6d7e9ca-4da9-4015-8f08-f3d85bf87c7a','fa8f9acb-f117-4c31-b61a-db97d6ee9319','44954828-cc25-4779-a999-d57e9ccc44e8','e9126851-e96f-4dd4-9212-44c6f6a7d0d2','793e3671-18a0-4099-ab31-f1c8be7ce85d']::uuid[], 'd9e00e06-cc5b-451c-ba51-1b304313d735'::uuid),
    ('Wilson','US','North Carolina',35.731056,-77.928306,'Q595348', array['f5b1f8cc-04ac-4f11-8aab-70a7c970e5e6']::uuid[], '1801978e-2497-4be6-8838-bb62221a044d'::uuid),
    ('Custer','US','South Dakota',43.768333,-103.5975,'Q1026175', array['baa92a14-b800-46f9-8a9f-50246a616837']::uuid[], 'ab902c74-b78f-4924-befe-f005810c0a1d'::uuid),
    ('Nash','US','Texas',33.4417,-94.1253,'Q978847', array['299d80db-4474-45e0-8fe7-09296a71dfc8']::uuid[], '1801978e-2497-4be6-8838-bb62221a044d'::uuid),
    ('Apalachicola','US','Florida',29.725278,-84.9925,'Q617392', array['81f69228-9684-4dd1-a919-8915b5e52278']::uuid[], '60051707-bb2d-4be2-8cd7-790f34f0b0cf'::uuid),
    ('Medora','US','North Dakota',46.914167,-103.525,'Q2018799', array['2e7ee098-70ca-49ea-990d-b2da28854c94','3ea384ea-22ba-4ef9-8cab-b04acfbadf96','89e2bcc8-a023-4f82-bfe8-aa375f636168']::uuid[], '2729daec-df67-4261-a119-a87525a00f0c'::uuid),
    ('Park Rapids','US','Minnesota',46.916667,-95.05,'Q1924427', array['d929f4cb-d068-4ac1-90da-ccbe76b8201d']::uuid[], 'd0835e92-6c88-4acd-a1cf-153bac149f6b'::uuid),
    ('Lynd','US','Minnesota',44.38607,-95.8903,'Q2230088', array['da523b2c-3af1-4fa0-9cc4-078c3362f6ee']::uuid[], 'd0835e92-6c88-4acd-a1cf-153bac149f6b'::uuid),
    ('Roanoke Rapids','US','North Carolina',36.454444,-77.654722,'Q2028322', array['f6025b68-679b-4121-9379-1c07fe83b19e']::uuid[], '1801978e-2497-4be6-8838-bb62221a044d'::uuid),
    ('Nong Khai','TH','Nong Khai Province',17.884167,102.746667,'Q1026138', array['84221b47-5ff5-4c67-ae4f-f15a115de5a9']::uuid[], '6debee3c-072e-4ed1-b073-56503f6495af'::uuid),
    ('Kamphaeng Phet','TH','Kamphaeng Phet Province',16.481111,99.522222,'Q2960445', array['6b8f1047-5d0f-4204-8c0c-ad1dcdacd856']::uuid[], '6debee3c-072e-4ed1-b073-56503f6495af'::uuid)
  ) as t(name, cc, region, lat, lng, qid, venue_ids, shell_id)
  join public.countries co on co.code = t.cc
  loop
    -- Only create a town whose venues are still on the shell.
    if not exists (select 1 from public.venues v where v.id = any(r.venue_ids) and v.city_id = r.shell_id and v.duplicate_of_id is null) then
      continue;
    end if;
    select * into v_res from public.city_resolve_or_create(r.name, r.country_id, r.cc, r.region, r.lat, r.lng, r.qid,
      'migration', null, true, 'migration:99991797710000', null, null, null);
    v_city := v_res.city_id;
    if v_city is null then
      raise notice 'skip %: % %', r.name, v_res.action, v_res.reason;
      continue;
    end if;
    if v_res.action = 'created' then v_created := v_created + 1; end if;
    if not exists (select 1 from public.cities c where c.id = v_city and c.wikidata_qid = r.qid) then
      raise exception 'town % resolved to % without its identifier %', r.name, v_city, r.qid;
    end if;
    update public.venues v set city_id = v_city,
      enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('city_queue_relink', jsonb_build_object(
        'by', 'migration:99991797710000', 'from', r.shell_id, 'reason', 'venue city text plus coordinates or state name the town'))
    where v.id = any(r.venue_ids) and v.city_id = r.shell_id and v.duplicate_of_id is null;
    v_moved := v_moved + (select count(*) from public.venues where id = any(r.venue_ids) and city_id = v_city);
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    values ('city', v_city, 'city_queue_town_created:v1', jsonb_build_object('shell', r.shell_id),
            jsonb_build_object('city_id', v_city, 'action', v_res.action, 'venues', r.venue_ids));
  end loop;

  -- Rows whose town already exists.
  update public.venues v set city_id = 'ac3cecdf-88a9-46d3-b481-2982d17ffd29',
    enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('city_queue_relink', jsonb_build_object(
      'by', 'migration:99991797710000', 'from', v.city_id, 'reason', 'venue names Port Arthur, state Texas'))
  where v.id = '3208e321-cf6f-4c76-8652-663786470554' and v.city_id = '5954d99a-bd0e-437c-932e-141f59364f02'
    and exists (select 1 from public.cities where id = 'ac3cecdf-88a9-46d3-b481-2982d17ffd29' and duplicate_of_id is null);
  update public.events e set city_id = 'd8bdb8e7-e978-460a-b033-aed3c890f8aa'
  where e.id = 'cadc60f1-30bc-4688-bed3-fd0ff3f204a5' and e.city_id = 'dbfbd2f5-8a29-402a-b151-2d11e1ff1288'
    and exists (select 1 from public.cities where id = 'd8bdb8e7-e978-460a-b033-aed3c890f8aa' and duplicate_of_id is null);

  raise notice 'towns created %, venues relinked %', v_created, v_moved;
end $towns$;

do $verify$
begin
  -- P1 no named row is still on its shell.
  if exists (select 1 from public.venues v where v.duplicate_of_id is null and v.id in (
      'fabbaff5-42c5-4812-8f8b-7bd1a5731263','c6d7e9ca-4da9-4015-8f08-f3d85bf87c7a','fa8f9acb-f117-4c31-b61a-db97d6ee9319',
      '44954828-cc25-4779-a999-d57e9ccc44e8','e9126851-e96f-4dd4-9212-44c6f6a7d0d2','793e3671-18a0-4099-ab31-f1c8be7ce85d',
      'f5b1f8cc-04ac-4f11-8aab-70a7c970e5e6','baa92a14-b800-46f9-8a9f-50246a616837','299d80db-4474-45e0-8fe7-09296a71dfc8',
      '81f69228-9684-4dd1-a919-8915b5e52278','2e7ee098-70ca-49ea-990d-b2da28854c94','3ea384ea-22ba-4ef9-8cab-b04acfbadf96',
      '89e2bcc8-a023-4f82-bfe8-aa375f636168','d929f4cb-d068-4ac1-90da-ccbe76b8201d',
      'da523b2c-3af1-4fa0-9cc4-078c3362f6ee','f6025b68-679b-4121-9379-1c07fe83b19e','84221b47-5ff5-4c67-ae4f-f15a115de5a9',
      '6b8f1047-5d0f-4204-8c0c-ad1dcdacd856','3208e321-cf6f-4c76-8652-663786470554')
    and v.city_id in (select id from public.cities where slug like 'tmp-%')) then
    raise exception 'P1: a relinked venue is still on a placeholder shell';
  end if;
  -- P2 every created town carries its identifier and is not a placeholder.
  if exists (select 1 from public.cities c where c.data_source = 'migration' and c.wikidata_qid in (
      'Q2172413','Q595348','Q1026175','Q978847','Q617392','Q2018799','Q1924427','Q2230088','Q2028322','Q1026138','Q2960445')
    and (c.slug like 'tmp-%' or c.shell_status = 'placeholder' or c.latitude is null)) then
    raise exception 'P2: a created town is a placeholder';
  end if;
end $verify$;
