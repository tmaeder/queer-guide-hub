\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA cron;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user_id',true),'')::uuid $$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE cron.job(jobid bigint DEFAULT 1,jobname text PRIMARY KEY,command text,active boolean DEFAULT true);
CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$
 INSERT INTO cron.job(jobname,command) VALUES($1,$3) ON CONFLICT(jobname) DO UPDATE SET command=excluded.command; SELECT 1::bigint $$;
CREATE FUNCTION cron.alter_job(bigint,command text DEFAULT NULL,active boolean DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 UPDATE cron.job j SET command=coalesce($2,j.command),active=coalesce($3,j.active) WHERE j.jobid=$1;
END $$;
CREATE FUNCTION public.assert_admin_or_internal() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('test.authorized',true)='false' THEN RAISE EXCEPTION 'forbidden'; END IF;
END $$;
CREATE TABLE public.admin_automations(slug text PRIMARY KEY,name text,description text,managed_by text,
 enabled boolean,trigger jsonb,conditions jsonb,action jsonb,schedule text);
CREATE TABLE public.venues(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,category text,
 duplicate_of_id uuid,closed_at timestamptz,review_status text,verified_by uuid,
 enrichment_status jsonb,needs_attention boolean DEFAULT false);
CREATE TABLE public.venue_sources(venue_id uuid,source_slug text,source_url text,payload_hash text,payload jsonb);
CREATE TABLE public.entity_review_queue(id uuid DEFAULT gen_random_uuid(),entity_type text,entity_id uuid,
 field text,proposed_value jsonb,citations jsonb,confidence numeric,model text,status text
 CHECK(status IN ('open','approved','rejected','superseded')));
CREATE UNIQUE INDEX ON public.entity_review_queue(entity_type,entity_id,field) WHERE status='open';
\ir ../migrations/20261213192025_venue_category_evidence_repair.sql
\ir ../migrations/20261213192609_venue_category_write_guard.sql
\ir ../migrations/20261213193038_venue_category_reconcile_set_based.sql
\ir ../migrations/20261213193832_venue_category_preserve_manual_edits.sql

INSERT INTO public.venues(name,category) VALUES
 ('Axis','bar'),('Cafe','bar'),('Restaurant','bar'),('Shop','sauna'),
 ('Sensitive','bar'),('Conflict','bar'),('Cruising','cruising'),
 ('Decided','bar'),('Closed','bar'),('Duplicate','bar'),('Archived','bar'),
 ('Verified','bar'),('Rejected','bar'),('No detailed evidence','bar');
UPDATE public.venues SET enrichment_status='{"category_backfill":{"decided_at":"2026-01-01"}}' WHERE name='Decided';
UPDATE public.venues SET closed_at=now() WHERE name='Closed';
UPDATE public.venues SET duplicate_of_id=gen_random_uuid() WHERE name='Duplicate';
UPDATE public.venues SET review_status='archived' WHERE name='Archived';
UPDATE public.venues SET verified_by=gen_random_uuid() WHERE name='Verified';
INSERT INTO public.entity_review_queue(entity_type,entity_id,field,status)
 SELECT 'venue',id,'category','rejected' FROM public.venues WHERE name='Rejected';
INSERT INTO public.venue_sources
 SELECT id,'spartacus','https://source.example/'||name,'hash-'||name,
 jsonb_build_object('normalized',jsonb_build_object('metadata',jsonb_build_object(
   'marker','bars','category_label',CASE name
     WHEN 'Cafe' THEN 'Cafes' WHEN 'Restaurant' THEN 'Restaurants'
     WHEN 'Shop' THEN 'Sex Shops/Blue Movies' WHEN 'Sensitive' THEN 'Saunas'
     WHEN 'Cruising' THEN 'Cafes' WHEN 'No detailed evidence' THEN NULL
     ELSE 'Danceclubs' END))) FROM public.venues;
INSERT INTO public.venue_sources
 SELECT id,'osm','https://osm.example/conflict','second',
 '{"normalized":{"metadata":{"osm_amenity":"cafe"}}}' FROM public.venues WHERE name='Conflict';

DO $$
DECLARE result jsonb;
BEGIN
 result:=public.reconcile_venue_categories(200,true);
 IF result->>'applied'<>'4' OR result->>'review'<>'3' THEN RAISE EXCEPTION 'dry run: %',result; END IF;
 IF EXISTS(SELECT 1 FROM public.venues WHERE enrichment_status ? 'category_reconcile')
 OR (SELECT count(*) FROM public.entity_review_queue)<>1 THEN RAISE EXCEPTION 'dry run mutated data'; END IF;
 result:=public.reconcile_venue_categories(200,false);
 IF result->>'applied'<>'4' OR result->>'review'<>'3' THEN RAISE EXCEPTION 'apply: %',result; END IF;
 IF EXISTS(SELECT 1 FROM public.venues v JOIN (VALUES('Axis','club'),('Cafe','cafe'),
 ('Restaurant','restaurant'),('Shop','shop')) x(name,category) USING(name) WHERE v.category<>x.category)
 THEN RAISE EXCEPTION 'incorrect repair'; END IF;
 IF EXISTS(SELECT 1 FROM public.venues WHERE name IN ('Sensitive','Conflict','Decided','Closed',
 'Duplicate','Archived','Verified','Rejected','No detailed evidence') AND category<>'bar')
 OR (SELECT category FROM public.venues WHERE name='Cruising')<>'cruising'
 THEN RAISE EXCEPTION 'unsafe overwrite'; END IF;
 IF (SELECT count(*) FROM public.entity_review_queue WHERE status='open')<>3 THEN RAISE EXCEPTION 'missing reviews'; END IF;
 IF (SELECT enrichment_status->'category_reconcile'->>'from' FROM public.venues WHERE name='Shop')<>'sauna'
 THEN RAISE EXCEPTION 'missing rollback evidence'; END IF;
 result:=public.reconcile_venue_categories(200,false);
 IF result->>'applied'<>'0' OR result->>'review'<>'0' THEN RAISE EXCEPTION 'not idempotent: %',result; END IF;
 -- Changed source evidence must reopen an unchanged venue with a prior terminal review marker.
 UPDATE public.venue_sources SET payload=jsonb_set(payload,'{normalized,metadata,category_label}','"Cafes"'),
 payload_hash='updated' WHERE venue_id=(SELECT id FROM public.venues WHERE name='Sensitive');
 result:=public.reconcile_venue_categories(200,false);
 IF result->>'applied'<>'1' OR (SELECT category FROM public.venues WHERE name='Sensitive')<>'cafe'
 THEN RAISE EXCEPTION 'source change did not reopen: %',result; END IF;
 IF public.venue_source_category('lavenderatlas','{"normalized":{"metadata":{"source_categories":"bars"}}}') IS NOT NULL
 OR public.venue_source_category('lavenderatlas','{"normalized":{"metadata":{"source_categories":["bars","clubs-parties"]}}}') IS NOT NULL
 OR public.venue_source_category('spartacus','{"normalized":{"entityType":"event","metadata":{"category_label":"Danceclubs"}}}') IS NOT NULL
 THEN RAISE EXCEPTION 'ambiguous or event evidence classified'; END IF;
 IF has_function_privilege('anon','public.reconcile_venue_categories(integer,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.reconcile_venue_categories(integer,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'public mutation access'; END IF;
 UPDATE public.venues SET category='bar' WHERE name='Axis';
 IF (SELECT category FROM public.venues WHERE name='Axis')<>'club'
 OR (SELECT enrichment_status->'category_write_guard'->>'requested' FROM public.venues WHERE name='Axis')<>'bar'
 THEN RAISE EXCEPTION 'coarse import restored incorrect category'; END IF;
 PERFORM set_config('test.user_id',gen_random_uuid()::text,true);
 UPDATE public.venues SET category='bar' WHERE name='Axis';
 IF (SELECT category FROM public.venues WHERE name='Axis')<>'bar' THEN RAISE EXCEPTION 'manual edit overridden'; END IF;
 PERFORM set_config('test.user_id','',true);
 result:=public.reconcile_venue_categories(200,false);
 IF result->>'applied'<>'0' OR (SELECT category FROM public.venues WHERE name='Axis')<>'bar'
 THEN RAISE EXCEPTION 'scheduled reconciliation overwrote a manual CMS edit'; END IF;
 PERFORM set_config('test.authorized','false',true);
 BEGIN
   PERFORM public.reconcile_venue_categories(1,false);
   RAISE EXCEPTION 'authorization bypass';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'forbidden' THEN RAISE; END IF;
 END;
END $$;
-- Exercise the broader primary-function repair in the same disposable database.
SELECT set_config('test.authorized','true',true);
TRUNCATE public.venues,public.venue_sources,public.entity_review_queue;
ALTER TABLE public.venues ADD COLUMN country text DEFAULT 'US', ADD COLUMN city text,
 ADD COLUMN state text,ADD COLUMN latitude numeric,ADD COLUMN longitude numeric,
 ADD COLUMN country_id uuid,ADD COLUMN city_id uuid,
 ADD COLUMN sensitivity_flags jsonb DEFAULT '{}'::jsonb,ADD COLUMN safety_gated boolean DEFAULT false;
CREATE TABLE public.cities(id uuid,country_id uuid);
CREATE TABLE public.events(country_id uuid,city_id uuid,safety_gated boolean);
CREATE TABLE public.organizations(LIKE public.events);
CREATE TABLE public.hotels(LIKE public.events);
CREATE TABLE public.queer_villages(LIKE public.events);
CREATE FUNCTION public.location_is_high_risk(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.venue_is_safety_gated(uuid,uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce($3='cruising',false) $$;
\ir ../migrations/20261213201356_venue_primary_category_evidence.sql
\ir ../migrations/20261213202047_venue_primary_category_incremental.sql
\ir ../migrations/20261213202529_venue_primary_category_scan_cost.sql
\ir ../migrations/20261213203857_venue_primary_category_name_context.sql
\ir ../migrations/20261213211351_venue_category_guard_retains_explicit_type.sql
INSERT INTO public.venues(name,category) VALUES
 ('800LIVE Nightclub and Venue','bar'),('River Café','restaurant'),('Town Bar','restaurant'),
 ('Sweheat Sauna','bar'),('Metro Sauna','cruising'),('Activ Fitness Sauna','cruising'),
 ('Starbucks','restaurant'),('Club Cumming','bar'),('Football Club','community_center'),
 ('Aiiro Cafe','bar'),('Library Cafe Restroom','toilet'),('AQUA Hotel Sauna','hotel'),
 ('Historical Cafe Site','other'),('Hard Rock Cafe','restaurant'),('Cafe Bar Hybrid','bar'),
 ('Wrong Source Nightclub','bar'),('Old Auto Cafe','other'),('Human Cafe','other'),
 ('New Attached Sauna','sauna'),('Sensitive Club','bar'),('The Bathhouse','restaurant'),('New Restroom Cafe','other'),('The Stonewall Inn','bar'),('District Hotel, Clubs, and Resort','hotel'),('IOS, perto do Bar número 6','cruising'),('No fundo do Bar Rústico','cruising'),('Baño de Disco Av. Italia','cruising'),('Bateau en face de hotel Dino','cruising'),('Motel Abandonado da Itacolomi','cruising');
INSERT INTO public.venue_sources(venue_id,source_slug,source_url,payload_hash,payload)
 SELECT id,'outxout','https://provider.example/'||name,'hash',
 jsonb_build_object('raw',jsonb_build_object('type_tags',CASE name
 WHEN '800LIVE Nightclub and Venue' THEN '["nightclub","dance-bar"]'::jsonb
 WHEN 'Starbucks' THEN '["cafe"]'::jsonb
 WHEN 'Club Cumming' THEN '["cabaret","drag-bar"]'::jsonb
 ELSE '["cafe","bar"]'::jsonb END)) FROM public.venues
 WHERE name IN ('800LIVE Nightclub and Venue','Starbucks','Club Cumming','Cafe Bar Hybrid');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'spartacus','hash','{"normalized":{"metadata":{"category_label":"Bars"}}}'
 FROM public.venues WHERE name='Aiiro Cafe';
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'gays-cruising','hash','{}' FROM public.venues
 WHERE name IN ('Metro Sauna','Activ Fitness Sauna','New Attached Sauna');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'refuge-restrooms','hash','{}' FROM public.venues WHERE name IN ('Library Cafe Restroom','New Restroom Cafe');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'spartacus','hash','{"normalized":{"metadata":{"category_label":"Saunas"},"location":{"country":"DE"}}}'
 FROM public.venues WHERE name='Wrong Source Nightclub';
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'lavenderatlas','hash','{"normalized":{"metadata":{"source_categories":["cruising-fetish"]}}}'
 FROM public.venues WHERE name='Sensitive Club';
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload) SELECT id,'outxout','stonewall','{"raw":{"venue_name":"The Stonewall Inn","venue_category":"Bars","description":"The Stonewall Inn is a historic gay bar with a dance floor upstairs.","type_tags":["nightclub","neighborhood-bar"]}}' FROM public.venues WHERE name='The Stonewall Inn';
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload) SELECT id,'outxout','district','{"raw":{"venue_name":"District Hotel, Clubs, and Resort","description":"A hotel and LGBTQ resort with two nightclubs.","type_tags":["nightclub","hotel"]}}' FROM public.venues WHERE name='District Hotel, Clubs, and Resort';
UPDATE public.venues SET enrichment_status='{"category_backfill":{"decided_at":"2026-01-01","decided_by":"internal","status":"rejected"}}' WHERE name='Old Auto Cafe';
UPDATE public.venues SET enrichment_status='{"category_backfill":{"decided_at":"2026-01-01","decided_by":"human-reviewer","status":"rejected"}}' WHERE name='Human Cafe';
DO $$
DECLARE result jsonb; v_test_country uuid:=gen_random_uuid(); v_before jsonb; v_global integer; v_parts integer:=0; part integer;
BEGIN
 SELECT jsonb_object_agg(id,to_jsonb(v)) INTO v_before FROM public.venues v;
 result:=public.reconcile_venue_categories(200,true);
 IF (SELECT jsonb_object_agg(id,to_jsonb(v)) FROM public.venues v) IS DISTINCT FROM v_before THEN RAISE EXCEPTION 'v2 dry run mutated data'; END IF;
 v_global:=(result->>'applied')::integer+(result->>'review')::integer;
 FOR part IN 0..23 LOOP
  result:=public.reconcile_venue_categories(200,true,part);
  v_parts:=v_parts+(result->>'applied')::integer+(result->>'review')::integer;
 END LOOP;
 IF v_global<>v_parts THEN RAISE EXCEPTION 'rotating audit misses or repeats records: % vs %',v_global,v_parts; END IF;
 result:=public.reconcile_venue_categories(200,false);
 IF EXISTS(SELECT 1 FROM public.venues v JOIN (VALUES
 ('800LIVE Nightclub and Venue','club'),('River Café','cafe'),('Town Bar','bar'),
 ('Sweheat Sauna','sauna'),('Metro Sauna','sauna'),('Activ Fitness Sauna','gym'),
 ('Starbucks','cafe'),('Club Cumming','bar'),('Football Club','community_center'),
 ('Aiiro Cafe','bar'),('Library Cafe Restroom','toilet'),('AQUA Hotel Sauna','hotel'),
 ('Historical Cafe Site','other'),('Hard Rock Cafe','restaurant'),('Cafe Bar Hybrid','bar'),
 ('Wrong Source Nightclub','club'),('Old Auto Cafe','cafe'),('Human Cafe','other'),
 ('New Attached Sauna','sauna'),('Sensitive Club','bar'),('The Bathhouse','restaurant'),('New Restroom Cafe','toilet'),('The Stonewall Inn','bar'),('District Hotel, Clubs, and Resort','hotel'),('IOS, perto do Bar número 6','cruising'),('No fundo do Bar Rústico','cruising'),('Baño de Disco Av. Italia','cruising'),('Bateau en face de hotel Dino','cruising'),('Motel Abandonado da Itacolomi','cruising')) x(name,category) USING(name)
 WHERE v.category<>x.category) THEN RAISE EXCEPTION 'v2 incorrect physical classification: %',
 (SELECT jsonb_object_agg(name,category) FROM public.venues); END IF;
 IF EXISTS(SELECT 1 FROM public.venues WHERE name IN ('Metro Sauna','Activ Fitness Sauna','New Attached Sauna')
 AND (NOT safety_gated OR NOT sensitivity_flags @> '{"keep_cruising_gate":true}'::jsonb))
 THEN RAISE EXCEPTION 'lost cruising visibility protection'; END IF;
 UPDATE public.venues SET country_id=v_test_country;
 UPDATE public.venues SET safety_gated=false;
 PERFORM public.recompute_safety_gated_for_country(v_test_country);
 IF EXISTS(SELECT 1 FROM public.venues WHERE name IN ('Metro Sauna','Activ Fitness Sauna','New Attached Sauna') AND NOT safety_gated)
 THEN RAISE EXCEPTION 'country recompute cleared protection'; END IF;
 UPDATE public.venues SET category='cruising' WHERE name='Metro Sauna';
 IF (SELECT category FROM public.venues WHERE name='Metro Sauna')<>'sauna' THEN RAISE EXCEPTION 'coarse cruising import reverted sauna classification'; END IF;
 UPDATE public.venues SET category='bar' WHERE name='800LIVE Nightclub and Venue';
 IF (SELECT category FROM public.venues WHERE name='800LIVE Nightclub and Venue')<>'club'
 THEN RAISE EXCEPTION 'import restored broad bar classification'; END IF;
 PERFORM set_config('test.user_id',gen_random_uuid()::text,true);
 UPDATE public.venues SET category='restaurant' WHERE name='River Café';
 PERFORM set_config('test.user_id','',true);
 UPDATE public.venues SET category='bar' WHERE name='River Café';
 IF (SELECT category FROM public.venues WHERE name='River Café')<>'restaurant'
 THEN RAISE EXCEPTION 'import overwrote manual category'; END IF;
 result:=public.reconcile_venue_categories(200,false);
 IF result->>'applied'<>'0' OR result->>'review'<>'0' THEN RAISE EXCEPTION 'v2 not idempotent: %',result; END IF;
 IF public.venue_category_source_matches('US',40,-80,'{"normalized":{"location":{"country":"US","lat":45,"lng":-80}}}')
 THEN RAISE EXCEPTION 'distant namesake accepted'; END IF;
 INSERT INTO public.venues(name,category) VALUES('New Brand','restaurant');
 INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'outxout','brand-hash','{"raw":{"type_tags":["cafe"]}}' FROM public.venues WHERE name='New Brand';
 IF (SELECT category FROM public.venues WHERE name='New Brand')<>'cafe' THEN RAISE EXCEPTION 'new source did not classify immediately'; END IF;
 IF has_function_privilege('anon','public.reconcile_venue_categories(integer,boolean,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.reconcile_venue_categories(integer,boolean,integer)','EXECUTE')
 THEN RAISE EXCEPTION 'partitioned mutation RPC exposed'; END IF;
 IF public.venue_source_category('outxout','{"raw":{"type_tags":"nightclub"}}') IS NOT NULL
 THEN RAISE EXCEPTION 'malformed type array accepted'; END IF;
END $$;
GRANT SELECT ON public.venues TO anon;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
CREATE POLICY anonymous_venues ON public.venues FOR SELECT TO anon USING(NOT safety_gated);
SET LOCAL ROLE anon;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.venues WHERE name IN ('Metro Sauna','Activ Fitness Sauna','New Attached Sauna'))
 THEN RAISE EXCEPTION 'protected physical venues exposed to anonymous visitors'; END IF;
END $$;
RESET ROLE;

ALTER TABLE public.venues ADD COLUMN description text,ADD COLUMN description_i18n jsonb DEFAULT '{}'::jsonb;
\ir ../migrations/20261213210758_venue_category_description_consistency.sql
INSERT INTO public.venues(name,category,city,description,description_i18n,enrichment_status) VALUES
 ('Copy Nightclub','club','Zurich','Copy Nightclub is a bar in Zurich, CH.','{"de":"Old translation"}',
 '{"category_reconcile":{"source":"primary_category_v2","status":"applied","from":"bar"}}'),
 ('Copy Sauna','sauna','London','Copy Sauna is a popular LGBTQ+ friendly bar in London, offering a welcoming space to socialize. As a long-established bar it has a diverse crowd.','{}',
 '{"category_reconcile":{"source":"primary_category_v2","status":"applied","from":"bar"}}'),
 ('Authored Sauna','sauna','London','A wood-fired sauna with a licensed bar, two pools and quiet garden.','{}',
 '{"category_reconcile":{"source":"primary_category_v2","status":"applied","from":"bar"}}'),
 ('Correct Nightclub','club','Zurich','Correct Nightclub is a club in Zurich.','{}',
 '{"category_reconcile":{"source":"primary_category_v2","status":"applied","from":"bar"}}'),
 ('Manual Copy','club','Zurich','Manual Copy is a bar in Zurich.','{}',
 '{"category_reconcile":{"source":"primary_category_v2","status":"applied","from":"bar"},"category_backfill":{"decided_at":"2026-01-01","decided_by":"human"}}'),
 ('Fresh Nightclub','bar','Zurich','Fresh Nightclub is a bar in Zurich.','{}','{}');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'outxout','fresh','{"raw":{"type_tags":["nightclub"]}}' FROM public.venues WHERE name='Fresh Nightclub';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.venues v JOIN (VALUES
 ('Copy Nightclub','Copy Nightclub is a club in Zurich.'),
 ('Copy Sauna','Copy Sauna is a sauna in London.'),
 ('Authored Sauna','A wood-fired sauna with a licensed bar, two pools and quiet garden.'),
 ('Correct Nightclub','Correct Nightclub is a club in Zurich.'),
 ('Manual Copy','Manual Copy is a bar in Zurich.'),
 ('Fresh Nightclub','Fresh Nightclub is a club in Zurich.')) x(name,description) USING(name)
 WHERE v.description<>x.description) THEN RAISE EXCEPTION 'category and description disagree'; END IF;
 IF (SELECT enrichment_status->'category_description_repair'->>'from' FROM public.venues WHERE name='Copy Nightclub')<>'Copy Nightclub is a bar in Zurich, CH.'
 OR (SELECT enrichment_status->'category_description_repair'->'translations'->>'de' FROM public.venues WHERE name='Copy Nightclub')<>'Old translation'
 OR (SELECT description_i18n FROM public.venues WHERE name='Copy Nightclub')<>'{}'::jsonb
 THEN RAISE EXCEPTION 'copy rollback or stale-translation invalidation missing'; END IF;
END $$;

\ir ../migrations/20261213220058_venue_category_massage_evidence.sql
DO $$ BEGIN
 IF public.venue_source_category('spartacus','{"normalized":{"metadata":{"category_label":"Massage","marker":"sauna"}}}')<>'other'
 THEN RAISE EXCEPTION 'massage service inherited sauna icon'; END IF;
END $$;
INSERT INTO public.venues(name,category,city,description) VALUES
 ('Appointment Studio','sauna','Zurich','Appointment Studio is a sauna in Zurich.');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'spartacus','massage-service','{"normalized":{"metadata":{"category_label":"Massage","marker":"sauna"}}}'
 FROM public.venues WHERE name='Appointment Studio';
DO $$ BEGIN
 IF (SELECT category FROM public.venues WHERE name='Appointment Studio')<>'other'
 OR (SELECT description FROM public.venues WHERE name='Appointment Studio')<>'Appointment Studio is a venue in Zurich.'
 THEN RAISE EXCEPTION 'massage studio retained false sauna classification'; END IF;
 UPDATE public.venues SET category='sauna' WHERE name='Appointment Studio';
 IF (SELECT category FROM public.venues WHERE name='Appointment Studio')<>'other'
 THEN RAISE EXCEPTION 'massage service reverted to sauna'; END IF;
END $$;

ALTER TABLE public.venue_sources DISABLE TRIGGER refresh_venue_primary_category_source;
INSERT INTO public.venues(name,category) VALUES('Existing Appointment Studio','sauna');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'spartacus','old-massage-service','{"normalized":{"metadata":{"category_label":"Massage","marker":"sauna"}}}'
 FROM public.venues WHERE name='Existing Appointment Studio';
ALTER TABLE public.venue_sources ENABLE TRIGGER refresh_venue_primary_category_source;
SELECT public.reconcile_venue_categories(200,false);
INSERT INTO public.venues(name,category,enrichment_status) VALUES
 ('Reviewed Bathhouse','sauna','{"category_backfill":{"decided_at":"2026-12-13","decided_by":"source-verification","applied":"sauna"}}');
INSERT INTO public.venue_sources(venue_id,source_slug,payload_hash,payload)
 SELECT id,'spartacus','broad-massage-bucket','{"normalized":{"metadata":{"category_label":"Massage","marker":"sauna"}}}'
 FROM public.venues WHERE name='Reviewed Bathhouse';
DO $$ BEGIN
 IF (SELECT category FROM public.venues WHERE name='Existing Appointment Studio')<>'other'
 THEN RAISE EXCEPTION 'historical massage record omitted from scheduled audit'; END IF;
 IF (SELECT category FROM public.venues WHERE name='Reviewed Bathhouse')<>'sauna'
 THEN RAISE EXCEPTION 'individual bathhouse verification overwritten by broad service bucket'; END IF;
END $$;

ROLLBACK;
\echo 'Passed venue category evidence repair: dry run, repair, review, protection, idempotency, reopening, malformed data, permissions'
