\set ON_ERROR_STOP on
BEGIN;
CREATE SCHEMA auth;
CREATE SCHEMA api_private;
CREATE SCHEMA cron;
CREATE TABLE cron.job(id integer);
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TYPE public.app_role AS ENUM('admin','moderator');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.uid',true),'')::uuid$$;
CREATE FUNCTION public.has_role_jwt(public.app_role) RETURNS boolean LANGUAGE sql AS $$SELECT coalesce(current_setting('test.admin',true),'false')='true'$$;
CREATE FUNCTION public.assert_admin_or_internal() RETURNS void LANGUAGE plpgsql AS $$BEGIN IF current_setting('test.allowed',true)='false' THEN RAISE EXCEPTION 'forbidden'; END IF; END$$;
CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$SELECT 1::bigint$$;
CREATE TABLE public.unified_tags(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,slug text UNIQUE,status text DEFAULT 'active',merged_into_id uuid,entity_kind text DEFAULT 'concept',category text,is_adult boolean DEFAULT false,is_sensitive boolean DEFAULT false,usage_count integer DEFAULT 0,enrichment_status jsonb DEFAULT '{}');
CREATE TABLE public.tag_aliases(canonical_tag_id uuid,alias_name text,alias_slug text,review_status text,alias_type text);
CREATE TABLE public.unified_tag_assignments(id uuid DEFAULT gen_random_uuid(),tag_id uuid REFERENCES unified_tags(id),entity_id uuid,entity_type text,created_at timestamptz DEFAULT now(),UNIQUE(tag_id,entity_id,entity_type));
CREATE TABLE public.venue_tag_assignments(id uuid DEFAULT gen_random_uuid(),venue_id uuid,tag_id uuid,created_at timestamptz DEFAULT now(),UNIQUE(venue_id,tag_id));
CREATE TABLE public.events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,description text,website text,tags text[] DEFAULT '{}',target_groups text[] DEFAULT '{}',enrichment_status jsonb DEFAULT '{}',status text DEFAULT 'active',duplicate_of_id uuid,safety_gated boolean DEFAULT false,review_status text DEFAULT 'approved',start_date timestamptz DEFAULT now()+interval '1 day',end_date timestamptz);
CREATE TABLE public.venues(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,description text,website text,tags text[] DEFAULT '{}',amenities text[] DEFAULT '{}',services text[] DEFAULT '{}',target_groups text[] DEFAULT '{}',enrichment_status jsonb DEFAULT '{}',review_status text DEFAULT 'approved',duplicate_of_id uuid,closed_at timestamptz,safety_gated boolean DEFAULT false,category text DEFAULT 'bar');
CREATE TABLE public.countries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text);
CREATE TABLE public.organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,description text,website text,tags text[] DEFAULT '{}',target_groups text[] DEFAULT '{}',enrichment_status jsonb DEFAULT '{}',status text DEFAULT 'active',duplicate_of_id uuid,safety_gated boolean DEFAULT false,roles text[] DEFAULT '{}',completeness_score numeric,country_id uuid);
CREATE TABLE public.event_sources(event_id uuid,source_url text,is_primary boolean DEFAULT false,last_seen_at timestamptz DEFAULT now(),payload jsonb);
CREATE TABLE public.venue_sources(venue_id uuid,source_url text,is_primary boolean DEFAULT false,last_seen_at timestamptz DEFAULT now(),payload jsonb);
CREATE TABLE public.tag_suggestions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entity_type text,entity_id uuid,tag_id uuid,suggested_tag_name text,source text,status text DEFAULT 'pending',confidence numeric,reason text,metadata jsonb,reviewed_by uuid,reviewed_at timestamptz,UNIQUE(entity_id,entity_type,suggested_tag_name));
CREATE POLICY test_assignment_public_read ON public.unified_tag_assignments FOR SELECT USING(true);
CREATE POLICY test_assignment_authenticated_insert ON public.unified_tag_assignments FOR INSERT TO authenticated WITH CHECK(true);
CREATE POLICY test_suggestion_authenticated_read ON public.tag_suggestions FOR SELECT USING(auth.uid() IS NOT NULL);
CREATE TABLE public.kink_filter_terms(tag_id uuid PRIMARY KEY,term_group text,sort int,applies_to text[],public_without_18 boolean,enabled boolean,amenity_slug text,CONSTRAINT kink_filter_terms_applies_to_check CHECK(applies_to <@ ARRAY['events','venues']));
INSERT INTO public.unified_tags(name,slug,category,is_adult) VALUES
 ('BDSM','bdsm','Dynamics & Roles',true),('Bondage','bondage','Practices & Play',true),('Shibari','shibari','Practices & Play',true),
 ('Fisting','fisting','Practices & Play',true),('Piss Play','piss-play','Practices & Play',true),
 ('Leather','leather','Kink Community & Scenes',true),('Rubber','rubber','Kink Community & Scenes',true),('Latex','latex','Fetishes',true),
 ('Puppy Play','puppy-play','Practices & Play',true),('Spanking','spanking','Practices & Play',true),
 ('Counseling','counseling','Mental Health',false),('Legal Aid','legal-aid','Laws & Legal Rights',false),
 ('Karaoke','karaoke','Events & Parties',false),('Drag','drag','Drag & Performance',false),
 ('Gay','gay','Orientation',false),('Sauna','sauna','Venue Types',false),('Darkroom','darkroom','Venue Features & Policies',true),
 ('Leather','mat-leather','Gear',true),('Duplicate Label','duplicate-a','Events & Parties',false),('Duplicate Label','duplicate-b','Events & Parties',false),
 ('Retired','retired','Events & Parties',false);
UPDATE unified_tags SET entity_kind='attribute' WHERE slug='mat-leather';
UPDATE unified_tags SET status='deprecated' WHERE slug='retired';
INSERT INTO tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status) SELECT id,'Piss','piss','approved' FROM unified_tags WHERE slug='piss-play';
INSERT INTO tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status) SELECT id,'Watersports','watersports','approved' FROM unified_tags WHERE slug='piss-play';
INSERT INTO tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status) SELECT id,'Unreviewed Term','unreviewed-term','auto' FROM unified_tags WHERE slug='fisting';
INSERT INTO kink_filter_terms(tag_id,term_group,sort,applies_to,public_without_18,enabled,amenity_slug)
 SELECT id,CASE WHEN slug='darkroom' THEN 'feature' ELSE 'kink' END,10,ARRAY['events','venues'],false,true,CASE WHEN slug='darkroom' THEN slug END
 FROM unified_tags WHERE slug IN ('bondage','fisting','piss-play','bdsm','leather','darkroom');
CREATE FUNCTION public.normalize_uta_entity_type() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_norm text:=lower(btrim(coalesce(NEW.entity_type,'')));
BEGIN
 NEW.entity_type:=CASE v_norm WHEN 'news_article' THEN 'news' WHEN 'venue' THEN 'venues'
 WHEN 'hotels' THEN 'hotel' WHEN 'personalities' THEN 'personality' WHEN 'marketplace' THEN 'marketplace_listing'
 WHEN 'events' THEN 'event' WHEN 'cities' THEN 'city' WHEN 'countries' THEN 'country'
 WHEN 'queer_village' THEN 'village' WHEN 'group' THEN 'community_group' ELSE v_norm END;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_uta_normalize_entity_type BEFORE INSERT OR UPDATE ON public.unified_tag_assignments FOR EACH ROW EXECUTE FUNCTION public.normalize_uta_entity_type();
INSERT INTO unified_tags(name,slug,category,entity_kind) VALUES
 ('Youth','youth','Audiences','audience'),('BIPOC','bipoc','Culture & Community','audience'),
 ('City proxy','city-proxy','Geography','place'),('Person proxy','person-proxy','People & Icons','person');
UPDATE unified_tags SET entity_kind='practice' WHERE slug='fisting';
UPDATE unified_tags SET entity_kind='aesthetic' WHERE slug='leather';
UPDATE unified_tags SET entity_kind='venue_feature' WHERE slug='darkroom';
\ir ../migrations/20261214092351_evidence_backed_entity_tagging.sql
\ir ../migrations/20261214092358_entity_tag_discovery_and_reviews.sql
\ir ../migrations/20261214094023_entity_tag_alias_lookup_indexes.sql
\ir ../migrations/20261214094757_entity_tag_candidate_fast_paths.sql
\ir ../migrations/20261214095250_entity_tag_candidate_plan_cache.sql
\ir ../migrations/20261214100457_entity_tag_reconcile_statement_batches.sql
\ir ../migrations/20261214100944_entity_tag_reconcile_bounded_schedule.sql
\ir ../migrations/20261214101920_entity_tag_venue_namespace_compatibility.sql
\ir ../migrations/20261214102053_entity_tag_piss_room_evidence.sql
\ir ../migrations/20261214102542_entity_tag_discovery_count_plan.sql
\ir ../migrations/20261214103733_entity_tag_normalized_review_guard.sql
\ir ../migrations/20261214121253_entity_tag_supported_review_kinds.sql
CREATE TRIGGER venue_graph AFTER INSERT OR UPDATE OR DELETE ON venue_tag_assignments FOR EACH ROW EXECUTE FUNCTION sync_venue_tag_assignment_graph();

CREATE FUNCTION public.check_true(boolean,text) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF $1 IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',$2; END IF; END$$;
SELECT check_true(resolve_entity_tag('youth')=(SELECT id FROM unified_tags WHERE slug='youth'),'active audience resolves');
SELECT check_true(resolve_entity_tag('fisting')=(SELECT id FROM unified_tags WHERE slug='fisting'),'active practice resolves');
SELECT check_true(resolve_entity_tag('leather')=(SELECT id FROM unified_tags WHERE slug='leather'),'active aesthetic resolves');
SELECT check_true(resolve_entity_tag('darkroom')=(SELECT id FROM unified_tags WHERE slug='darkroom'),'active venue feature resolves');
SELECT check_true(entity_tag_facet((SELECT id FROM unified_tags WHERE slug='bipoc'))='audience','audience facet follows explicit kind');
UPDATE unified_tags SET enrichment_status='{"directory_facet":"service"}' WHERE slug='duplicate-a';
SELECT check_true(entity_tag_facet((SELECT id FROM unified_tags WHERE slug='duplicate-a'))='service','reviewed service facet without automatic matching rule');
UPDATE unified_tags SET enrichment_status='{"directory_facet":"invalid"}' WHERE slug='duplicate-a';
SELECT check_true(entity_tag_facet((SELECT id FROM unified_tags WHERE slug='duplicate-a'))='activity','invalid facet falls back to category');
SELECT check_true(resolve_entity_tag('city-proxy') IS NULL AND resolve_entity_tag('person-proxy') IS NULL AND resolve_entity_tag('mat-leather') IS NULL,'entity proxies and material attributes remain excluded');
SELECT check_true(resolve_entity_tag('Piss')=resolve_entity_tag('piss-play'),'approved piss synonym');
SELECT check_true(resolve_entity_tag('Watersports')=resolve_entity_tag('piss-play'),'approved watersports synonym');
SELECT check_true(resolve_entity_tag('Leather')=(SELECT id FROM unified_tags WHERE slug='leather'),'community sense beats material');
SELECT check_true(resolve_entity_tag('Duplicate Label') IS NULL,'ambiguous label never guessed');
SELECT check_true(resolve_entity_tag('Unreviewed Term') IS NULL,'unapproved alias excluded');
INSERT INTO tag_aliases(canonical_tag_id,alias_name,alias_slug,review_status)
 SELECT id,'Shared Alias','shared-'||slug,'approved' FROM unified_tags WHERE slug IN ('bondage','fisting');
SELECT check_true(resolve_entity_tag('Shared Alias') IS NULL,'indexed ambiguous aliases remain unresolved');
SELECT check_true(resolve_entity_tag('retired') IS NULL,'deprecated term excluded');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','No bondage. No fisting.','', 'https://example.org') WHERE auto_apply),'negation respected');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','Watersports weekend','Kayaking and sailing','https://example.org') WHERE auto_apply),'watersports sporting sense excluded');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','CBT therapy','We provide counseling','https://example.org') WHERE slug='cock-and-ball-torture'),'CBT therapy not torture');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','Social @ Leather Club','Held at a leather bar.','https://example.org') WHERE auto_apply),'venue tags not inherited by event');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('venue','Ordinary bar','This Friday: bondage party.','https://example.org') WHERE auto_apply),'one-off event not permanent venue fact');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','Bondage and fisting','',NULL) WHERE auto_apply),'missing external source requires review');
SELECT check_true((SELECT count(*)=1 FROM entity_tag_candidates('event','Latex fetish night','','https://example.org') WHERE auto_apply AND slug='latex'),'latex stays distinct');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('event','Latex fetish night','','https://example.org') WHERE slug='rubber'),'latex not silently rubber');
SELECT check_true((SELECT count(*)=1 FROM entity_tag_candidates('venue','The Club','Slings, piss room and cabins.','https://example.org') WHERE auto_apply AND slug='piss-play' AND context='facility'),'dedicated piss room is explicit play evidence');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_candidates('venue','Pissouri Beach','Public beach with watersports.','https://example.org') WHERE auto_apply AND slug='piss-play'),'place names and recreational watersports do not imply kink');
SELECT check_true((SELECT count(*)=1 FROM entity_tag_candidates('event','Piss fetish party','','https://example.org') WHERE auto_apply AND slug='piss-play'),'piss assigned explicitly');

INSERT INTO events(title,description,website) VALUES('Bondage and fisting workshop','Piss play and spanking sessions.','https://example.org/event');
SELECT check_true((SELECT tags @> ARRAY['bondage','fisting','piss-play','spanking'] FROM events WHERE title='Bondage and fisting workshop'),'all requested kinks assigned');
SELECT check_true((SELECT count(*)=4 FROM unified_tag_assignments a JOIN events e ON e.id=a.entity_id WHERE e.title='Bondage and fisting workshop' AND a.entity_type='event' AND a.evidence->>'source_url'='https://example.org/event' AND a.evidence->>'excerpt' IS NOT NULL),'canonical links carry evidence');
SELECT check_true((SELECT enrichment_status#>'{tagging_v1,previous_tags}'='[]'::jsonb FROM events WHERE title='Bondage and fisting workshop'),'rollback snapshot retained');
INSERT INTO venues(name,category,description,website,safety_gated) VALUES('Playhouse','sauna','Dedicated bondage dungeon and fisting facilities.','https://example.org/venue',true);
SELECT check_true((SELECT tags @> ARRAY['bondage','fisting'] AND safety_gated AND category='sauna' FROM venues WHERE name='Playhouse'),'venue facts assigned without changing category or gate');
SELECT check_true((SELECT count(*)=2 FROM venue_tag_assignments a JOIN venues v ON v.id=a.venue_id WHERE v.name='Playhouse'),'venue junction projects shared assignments');
INSERT INTO venues(name,category) VALUES('Generic Sauna','sauna');
SELECT check_true((SELECT cardinality(tags)=0 FROM venues WHERE name='Generic Sauna'),'sauna category implies no kink');
INSERT INTO organizations(name,description,website) VALUES('Community','We provide BDSM community support and confidential counseling.','https://example.org/org');
SELECT check_true((SELECT tags @> ARRAY['bdsm','counseling'] FROM organizations WHERE name='Community'),'organisation kinks and services assigned');
SELECT check_true((SELECT assignment_context='community-focus' FROM unified_tag_assignments a JOIN organizations o ON a.entity_id=o.id JOIN unified_tags t ON t.id=a.tag_id WHERE o.name='Community' AND t.slug='bdsm'),'organisation context distinguishes community focus');
UPDATE organizations SET description='We provide legal advice.' WHERE name='Community';
SELECT check_true((SELECT NOT tags && ARRAY['bdsm','counseling'] AND tags @> ARRAY['legal-aid'] FROM organizations WHERE name='Community'),'changed evidence retracts stale automatic assignments');
SELECT check_true((SELECT count(*)=1 FROM unified_tag_assignments a JOIN organizations o ON o.id=a.entity_id WHERE o.name='Community'),'description-only update synchronizes links');
INSERT INTO events(title,tags,website) VALUES('Ordinary social',ARRAY['invented-scraper-noise','retired','Bondage'],'https://example.org/social');
SELECT check_true((SELECT cardinality(tags)=0 FROM events WHERE title='Ordinary social'),'unsupported automated tags stay out of public array');
SELECT check_true((SELECT count(*)=3 FROM tag_suggestions q JOIN events e ON e.id=q.entity_id WHERE e.title='Ordinary social' AND q.status='pending'),'unknown and unsupported labels queued');
SELECT check_true((SELECT enrichment_status#>'{tagging_v1,previous_tags}' @> '["invented-scraper-noise"]'::jsonb FROM events WHERE title='Ordinary social'),'quarantined raw labels retained');
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
UPDATE events SET tags=ARRAY['bondage'] WHERE title='Ordinary social';
SELECT check_true((SELECT assignment_source='manual' AND reviewed_at IS NOT NULL FROM unified_tag_assignments a JOIN events e ON e.id=a.entity_id WHERE e.title='Ordinary social'),'human assignment protected');
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
UPDATE events SET tags='{}' WHERE title='Ordinary social';
SELECT check_true((SELECT tags @> ARRAY['bondage'] FROM events WHERE title='Ordinary social'),'automatic import cannot remove human choice');
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
UPDATE events SET tags='{}' WHERE title='Bondage and fisting workshop';
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
UPDATE events SET tags=ARRAY['bondage','fisting','piss-play','spanking'] WHERE title='Bondage and fisting workshop';
SELECT check_true((SELECT cardinality(tags)=0 FROM events WHERE title='Bondage and fisting workshop'),'rejected tags cannot be restored by import');
SELECT check_true((SELECT count(*)=4 FROM tag_suggestions q JOIN events e ON e.id=q.entity_id WHERE e.title='Bondage and fisting workshop' AND q.status='rejected'),'import cannot reopen same rejected evidence');
INSERT INTO events(title,description) VALUES('Source arrives later','Bondage workshop');
SELECT check_true((SELECT cardinality(tags)=0 FROM events WHERE title='Source arrives later'),'missing source not guessed');
INSERT INTO event_sources(event_id,source_url) SELECT id,'https://example.org/later' FROM events WHERE title='Source arrives later';
SELECT check_true((SELECT tags @> ARRAY['bondage'] FROM events WHERE title='Source arrives later'),'later source write rechecks evidence');
SELECT check_true((SELECT count(*)=1 FROM entity_tag_options('organization',NULL) WHERE slug='legal-aid'),'organisation discovery options have real assignments');
SELECT check_true((SELECT count(*)=1 FROM list_organizations_by_tags(ARRAY['legal-aid'],NULL,100)),'organisation exact canonical filter works');
ALTER TABLE events DISABLE TRIGGER zzzzzzzzz_entity_tags;
ALTER TABLE events DISABLE TRIGGER zzzzzzzzz_entity_tags_sync;
INSERT INTO events(title,description,website,tags) VALUES('Contradicted legacy record','No fisting allowed.','https://example.org/no',ARRAY['fisting']);
ALTER TABLE events ENABLE TRIGGER zzzzzzzzz_entity_tags;
ALTER TABLE events ENABLE TRIGGER zzzzzzzzz_entity_tags_sync;
SELECT run_entity_tag_reconcile(100,'event');
SELECT check_true((SELECT cardinality(tags)=0 FROM events WHERE title='Contradicted legacy record'),'explicitly contradicted legacy kink quarantined');
SELECT check_true(NOT (normalize_event_tags('social','{}','Black outfits welcome','Wheelchair access') && ARRAY['bipoc','disabled']),'text mentions do not infer audience');
INSERT INTO organizations(name) VALUES('Reviewed organisation');
INSERT INTO tag_suggestions(entity_id,entity_type,tag_id,suggested_tag_name,status,metadata)
 SELECT o.id,'organization',t.id,t.slug,'pending','{"source_url":"https://example.org/review","context":"community-focus"}'
 FROM organizations o,unified_tags t WHERE o.name='Reviewed organisation' AND t.slug='fisting';
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
SELECT api_private.approve_tag_suggestions(ARRAY[(SELECT q.id FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Reviewed organisation')]);
SELECT check_true((SELECT tags @> ARRAY['fisting'] FROM organizations WHERE name='Reviewed organisation'),'review approval updates public array');
SELECT check_true((SELECT a.reviewed_at IS NOT NULL AND a.evidence->>'source_url'='https://example.org/review' AND a.assignment_context='community-focus' FROM unified_tag_assignments a JOIN organizations o ON o.id=a.entity_id WHERE o.name='Reviewed organisation'),'approval preserves reviewed evidence and context');
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
UPDATE tag_suggestions q SET status='rejected' FROM organizations o WHERE o.id=q.entity_id AND o.name='Reviewed organisation';
SELECT check_true((SELECT cardinality(tags)=0 FROM organizations WHERE name='Reviewed organisation'),'review rejection immediately retracts array');
SELECT check_true((SELECT count(*)=0 FROM unified_tag_assignments a JOIN organizations o ON o.id=a.entity_id WHERE o.name='Reviewed organisation'),'review rejection immediately retracts canonical link');
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
UPDATE organizations SET tags=ARRAY['fisting'] WHERE name='Reviewed organisation';
SELECT check_true((SELECT q.status='approved' FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Reviewed organisation'),'explicit new human choice supersedes rejection');
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
INSERT INTO venues(name,description,website) VALUES('Visible bondage venue','Dedicated bondage rooms.','https://example.org/venue');
SELECT check_true((SELECT count(*)=1 FROM get_entity_tag_facets('venue',(SELECT id FROM venues WHERE name='Visible bondage venue')) WHERE slug='bondage'),'venue facets accept established plural assignments');
SELECT check_true((SELECT count(*)=1 FROM entity_tag_options('venue','kink') WHERE slug='bondage'),'venue counts accept established plural assignments');
SELECT set_config('test.venue_assignment',(SELECT a.id::text FROM unified_tag_assignments a JOIN venues v ON v.id=a.entity_id WHERE v.name='Visible bondage venue' AND a.entity_type='venues'),true);
UPDATE venues SET tags=tags WHERE name='Visible bondage venue';
SELECT check_true((SELECT a.id::text=current_setting('test.venue_assignment') FROM unified_tag_assignments a JOIN venues v ON v.id=a.entity_id WHERE v.name='Visible bondage venue'),'venue sync preserves canonical assignment row');
INSERT INTO venues(name) VALUES('Legacy venue review');
INSERT INTO tag_suggestions(entity_id,entity_type,tag_id,suggested_tag_name,status,metadata)
 SELECT v.id,'venues',t.id,t.slug,'pending','{"source_url":"https://example.org/venue-review","context":"facility"}'
 FROM venues v,unified_tags t WHERE v.name='Legacy venue review' AND t.slug='fisting';
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
SELECT api_private.approve_tag_suggestions(ARRAY[(SELECT q.id FROM tag_suggestions q JOIN venues v ON v.id=q.entity_id WHERE v.name='Legacy venue review')]);
SELECT check_true((SELECT tags @> ARRAY['fisting'] FROM venues WHERE name='Legacy venue review'),'plural venue approval projects array');
SELECT check_true((SELECT a.reviewed_at IS NOT NULL AND a.assignment_context='facility' FROM unified_tag_assignments a JOIN venues v ON v.id=a.entity_id WHERE v.name='Legacy venue review' AND a.entity_type='venues'),'plural venue approval protects canonical assignment');
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
UPDATE venues SET tags='{}' WHERE name='Legacy venue review';
SELECT check_true((SELECT tags @> ARRAY['fisting'] FROM venues WHERE name='Legacy venue review'),'import preserves reviewed plural venue assignment');
UPDATE tag_suggestions q SET status='rejected' FROM venues v WHERE v.id=q.entity_id AND v.name='Legacy venue review';
SELECT check_true((SELECT cardinality(tags)=0 FROM venues WHERE name='Legacy venue review'),'plural venue rejection retracts array');
SELECT check_true((SELECT count(*)=0 FROM unified_tag_assignments a JOIN venues v ON v.id=a.entity_id WHERE v.name='Legacy venue review'),'plural venue rejection retracts assignment');
INSERT INTO unified_tag_assignments(tag_id,entity_id,entity_type)
 SELECT t.id,e.id,'event' FROM unified_tags t,events e WHERE t.slug='comedy' AND e.title='Ordinary social';
SELECT check_true((SELECT count(*)=0 FROM entity_tag_options('event',NULL) WHERE slug='comedy'),'counts exclude orphan links absent from filter arrays');
SELECT check_true((SELECT count(*)=0 FROM entity_tag_options('venue','kink') WHERE slug='fisting'),'counts exclude gated venue interests');
INSERT INTO events(title,target_groups) VALUES('Explicit youth audience',ARRAY['Youth']);
SELECT check_true((SELECT tags @> ARRAY['youth'] FROM events WHERE title='Explicit youth audience'),'structured audience remains assigned');
INSERT INTO organizations(name) VALUES('Reviewed audience');
INSERT INTO tag_suggestions(entity_id,entity_type,tag_id,suggested_tag_name,status,metadata)
 SELECT o.id,'organization',t.id,t.slug,'pending','{"source_url":"https://example.org/audience","facet":"audience","context":"audience"}'
 FROM organizations o,unified_tags t WHERE o.name='Reviewed audience' AND t.slug='bipoc';
SET LOCAL test.admin='true';
SET LOCAL test.uid='11111111-1111-1111-1111-111111111111';
SELECT api_private.approve_tag_suggestions(ARRAY[(SELECT q.id FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Reviewed audience')]);
SELECT check_true((SELECT tags @> ARRAY['bipoc'] FROM organizations WHERE name='Reviewed audience'),'audience approval projects canonical array');
SET LOCAL test.admin='false';
SET LOCAL test.uid='';
UPDATE organizations SET tags='{}' WHERE name='Reviewed audience';
SELECT check_true((SELECT tags @> ARRAY['bipoc'] FROM organizations WHERE name='Reviewed audience'),'reviewed audience survives automated writer');
SELECT check_true((SELECT count(*)=1 FROM get_entity_tag_facets('organization',(SELECT id FROM organizations WHERE name='Reviewed audience')) WHERE slug='bipoc' AND facet='audience'),'reviewed audience retains correct facet');
INSERT INTO unified_tags(name,slug,category,enrichment_status) VALUES('Hepatitis Testing','hepatitis-testing','Sexual Health','{"directory_facet":"service","directory_review":{"actor":"codex"}}');
\ir ../migrations/20261214125821_entity_tag_review_required_utilities.sql
\ir ../migrations/20261214130325_entity_tag_reviewed_canonical_projection.sql
SET LOCAL app.entity_tag_mode='legacy';
INSERT INTO organizations(name,website,tags) VALUES('Unverified imported service','https://example.org/provider',ARRAY['hepatitis-testing']);
SELECT check_true((SELECT cardinality(tags)=0 FROM organizations WHERE name='Unverified imported service'),'new utility vocabulary cannot validate a legacy imported claim');
SELECT check_true((SELECT q.status='pending' AND q.tag_id=t.id FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id JOIN unified_tags t ON t.slug='hepatitis-testing' WHERE o.name='Unverified imported service'),'review-required utility queues canonical candidate');
UPDATE tag_suggestions q SET suggested_tag_name='provider-hepatitis-label' FROM organizations o WHERE o.id=q.entity_id AND o.name='Unverified imported service';
SET LOCAL test.admin='true';
SELECT api_private.approve_tag_suggestions(ARRAY[(SELECT q.id FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Unverified imported service')]);
SELECT check_true(NOT EXISTS(SELECT 1 FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Unverified imported service' AND q.status='pending'),'reviewed canonical mapping creates no duplicate proposal');
SET LOCAL test.admin='false';
UPDATE organizations SET tags='{}' WHERE name='Unverified imported service';
SELECT check_true((SELECT tags @> ARRAY['hepatitis-testing'] FROM organizations WHERE name='Unverified imported service'),'review-required utility retains delegated approval');
UPDATE tag_suggestions q SET status='rejected' FROM organizations o WHERE o.id=q.entity_id AND o.name='Unverified imported service';
UPDATE organizations SET tags=ARRAY['hepatitis-testing'] WHERE name='Unverified imported service';
SELECT check_true((SELECT cardinality(tags)=0 FROM organizations WHERE name='Unverified imported service'),'review-required utility respects rejection');
SELECT check_true((SELECT q.status='rejected' FROM tag_suggestions q JOIN organizations o ON o.id=q.entity_id WHERE o.name='Unverified imported service'),'unchanged imported fingerprint stays rejected');
SET LOCAL app.entity_tag_mode='';
SELECT check_true(NOT has_function_privilege('anon','public.run_entity_tag_reconcile(integer,text)','execute'),'anonymous mutation denied');
SELECT check_true(NOT has_function_privilege('authenticated','api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)','execute'),'internal queue helper inaccessible');
GRANT SELECT ON events,venues,organizations,unified_tags,unified_tag_assignments,entity_tag_rules TO anon;
GRANT USAGE ON SCHEMA auth TO anon;
GRANT USAGE ON SCHEMA api_private TO anon;
SET LOCAL ROLE anon;
SELECT public.check_true((SELECT count(*)=0 FROM get_entity_tag_facets('venue',(SELECT id FROM venues WHERE name='Playhouse'))),'anonymous grouped tags cannot expose gated venue');
SELECT public.check_true((SELECT count(*)=0 FROM unified_tag_assignments a JOIN venues v ON v.id=a.entity_id WHERE v.name='Playhouse'),'raw evidence respects gated entity visibility');
RESET ROLE;
SELECT set_config('test.tag_id',(SELECT id::text FROM unified_tags WHERE slug='fisting'),true);
GRANT INSERT ON unified_tag_assignments TO authenticated;
SET LOCAL ROLE authenticated;
DO $$ DECLARE entity_type_input text; BEGIN
 FOREACH entity_type_input IN ARRAY ARRAY['event','EVENTS',' venue ','VENUE','organization','ORGANIZATIONS'] LOOP
  BEGIN
   INSERT INTO public.unified_tag_assignments(tag_id,entity_id,entity_type,assignment_source,reviewed_at)
    VALUES(current_setting('test.tag_id')::uuid,gen_random_uuid(),entity_type_input,'manual',now());
   RAISE EXCEPTION 'unreviewed caller forged protected assignment with %',entity_type_input;
  EXCEPTION WHEN insufficient_privilege THEN
   IF SQLERRM<>'directory tag assignments require reviewed writer' THEN RAISE; END IF;
  END;
 END LOOP;
END $$;
RESET ROLE;
SELECT check_true(NOT entity_tag_entity_visible(' VENUES ',(SELECT id FROM venues WHERE name='Playhouse')),'visibility normalizes directory aliases before checking private entity');
SELECT 'entity tagging tests passed' result;
ROLLBACK;
