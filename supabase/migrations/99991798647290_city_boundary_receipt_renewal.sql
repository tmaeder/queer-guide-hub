-- PROPOSED LOCAL REVIEW ONLY. Do not execute in production until owner approval.
-- No public wrapper, no table write grants. Existing review queue retention and current cases unchanged.
CREATE TABLE api_private.city_boundary_source_observations (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('swisstopo.swissboundaries3d','BKG VG250 WFS','PDOK/Kadaster BRK province')),
 edition text,
 checked_at timestamptz NOT NULL,
 valid_until timestamptz NOT NULL,
 source_url text NOT NULL,
 verified boolean NOT NULL,
 CHECK(valid_until>checked_at AND valid_until<=checked_at+interval '2 days'),
 CHECK(NOT verified OR edition IS NOT NULL),
 UNIQUE(provider,checked_at)
);
CREATE TABLE api_private.city_boundary_review_receipts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 city_id uuid NOT NULL, case_id uuid NOT NULL, case_fingerprint text NOT NULL,
 native_id uuid NOT NULL, decision_id bigint NOT NULL,
 evidence text NOT NULL, issue text NOT NULL CHECK(issue IN ('city country boundary','city region boundary')),
 expected_region text, country_code text NOT NULL, region_code text NOT NULL,
 latitude numeric NOT NULL, longitude numeric NOT NULL,
 provider text NOT NULL CHECK(provider IN ('swisstopo.swissboundaries3d','BKG VG250 WFS','PDOK/Kadaster BRK province')),
 edition text NOT NULL, feature_id text NOT NULL, source_url text NOT NULL,
 response_sha256 text NOT NULL CHECK(response_sha256 ~ '^[a-f0-9]{64}$'),
 verified_at timestamptz NOT NULL, valid_until timestamptz NOT NULL,
 detector_source text NOT NULL, detector_version text NOT NULL, detector_sha text NOT NULL,
 detector_count integer NOT NULL CHECK(detector_count>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(valid_until>verified_at AND valid_until<=verified_at+interval '31 days'),
 CHECK(latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
 UNIQUE(decision_id,provider,edition,response_sha256,verified_at)
);
-- Negative/missing source point proof must invalidate existing receipt, not leave it silently usable.
CREATE TABLE api_private.city_boundary_receipt_invalidations (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, city_id uuid NOT NULL,
 provider text NOT NULL, checked_at timestamptz NOT NULL,
 reason text NOT NULL CHECK(reason IN ('unavailable','contradictory','edition_changed','identity_changed')),
 UNIQUE(city_id,provider,checked_at)
);
ALTER TABLE api_private.city_boundary_source_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_private.city_boundary_review_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_private.city_boundary_receipt_invalidations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON api_private.city_boundary_source_observations,api_private.city_boundary_review_receipts,api_private.city_boundary_receipt_invalidations FROM public,anon,authenticated,service_role;
CREATE INDEX ON api_private.city_boundary_source_observations(provider,checked_at DESC,id DESC);
CREATE INDEX ON api_private.city_boundary_review_receipts(city_id,created_at DESC,id DESC);
CREATE INDEX ON api_private.city_boundary_receipt_invalidations(city_id,provider,checked_at DESC);
-- Source paths allowlisted exactly, no arbitrary URL attached to a privileged producer.
CREATE FUNCTION api_private.city_boundary_source_url_ok(p_provider text,p_url text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(CASE p_provider
 WHEN 'swisstopo.swissboundaries3d' THEN p_url ~ '^https://(api3[.]geo[.]admin[.]ch/rest/services/ech/MapServer/identify[?]|docs[.]geo[.]admin[.]ch/access-data/identify-features[.]html$)'
 WHEN 'BKG VG250 WFS' THEN p_url ~ '^https://(sgx[.]geodatenzentrum[.]de/wfs_vg250[?]|gdz[.]bkg[.]bund[.]de/index[.]php/default/wfs-verwaltungsgebiete-1-250-000-stand-01-01-wfs-vg250[.]html$)'
 WHEN 'PDOK/Kadaster BRK province' THEN p_url ~ '^https://api[.]pdok[.]nl/kadaster/brk-bestuurlijke-gebieden/ogc/v1/(api$|collections/provinciegebied[?]f=json$|collections/provinciegebied/items[?])'
 ELSE false END,false)
$$;
REVOKE ALL ON FUNCTION api_private.city_boundary_source_url_ok(text,text) FROM public,anon,authenticated,service_role;
-- Only trusted verifier backend, not an authenticated browser or arbitrary JSON.
CREATE FUNCTION api_private.record_city_boundary_source_observation(p_provider text,p_edition text,p_checked_at timestamptz,p_valid_until timestamptz,p_source_url text,p_verified boolean)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id bigint;
BEGIN
 PERFORM api_private.assert_jev_internal();
 IF auth.uid() IS NOT NULL OR NOT api_private.city_boundary_source_url_ok(p_provider,p_source_url)
 OR p_checked_at>clock_timestamp() OR p_checked_at<clock_timestamp()-interval '2 days' OR p_verified IS NULL
 THEN RAISE EXCEPTION 'Trusted current boundary source observation required';END IF;
 INSERT INTO api_private.city_boundary_source_observations(provider,edition,checked_at,valid_until,source_url,verified)
 VALUES(p_provider,p_edition,p_checked_at,p_valid_until,p_source_url,p_verified) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION api_private.record_city_boundary_source_observation(text,text,timestamptz,timestamptz,text,boolean) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION api_private.record_city_boundary_source_observation(text,text,timestamptz,timestamptz,text,boolean) TO service_role;
CREATE FUNCTION api_private.invalidate_city_boundary_receipt(p_city uuid,p_provider text,p_checked_at timestamptz,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM api_private.assert_jev_internal();
 IF auth.uid() IS NOT NULL OR p_checked_at>clock_timestamp() OR p_checked_at<clock_timestamp()-interval '2 days'
 OR NOT EXISTS(SELECT 1 FROM api_private.city_boundary_review_receipts r WHERE r.city_id=p_city AND r.provider=p_provider)
 THEN RAISE EXCEPTION 'Trusted current boundary invalidation required';END IF;
 INSERT INTO api_private.city_boundary_receipt_invalidations(city_id,provider,checked_at,reason)
 VALUES(p_city,p_provider,p_checked_at,p_reason) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION api_private.invalidate_city_boundary_receipt(uuid,text,timestamptz,text) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION api_private.invalidate_city_boundary_receipt(uuid,text,timestamptz,text) TO service_role;
-- Producer predicate only. No grant to browser/service RPC; reconcile migration owner calls it.
CREATE FUNCTION api_private.city_boundary_receipt_matches(p_kind text,p_city uuid,p_linked uuid,p_issue text,p_expected text,p_restricted boolean,p_evidence text,p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
WITH r AS (
 SELECT * FROM api_private.city_boundary_review_receipts WHERE city_id=p_city AND p_kind='city' AND p_linked=p_city AND p_restricted IS FALSE AND p_issue IN ('city country boundary','city region boundary') ORDER BY created_at DESC,id DESC LIMIT 1
), o AS (
 SELECT ob.* FROM r JOIN LATERAL (SELECT * FROM api_private.city_boundary_source_observations 
 WHERE provider=r.provider ORDER BY checked_at DESC,id DESC LIMIT 1) ob ON true
), ds AS (
 SELECT count(*) n,count(DISTINCT (source,source_version,source_sha256)) versions,max(loaded_at) loaded_at,
 count(*) FILTER(WHERE source IS NULL OR source_version IS NULL OR source_sha256 IS NULL OR loaded_at IS NULL) missing,
 min(source) source,min(source_version) version,min(source_sha256) sha
 FROM public.geo_boundaries WHERE boundary_kind='admin1'
)
SELECT EXISTS(
 SELECT 1 FROM r JOIN public.cities c ON c.id=r.city_id JOIN public.countries k ON k.id=c.country_id
 JOIN public.admin_review_cases old ON old.id=r.case_id AND old.fingerprint=r.case_fingerprint
 JOIN public.admin_review_decisions d ON d.id=r.decision_id AND d.item_id=r.native_id AND d.queue_key='general-review'
 CROSS JOIN o CROSS JOIN ds
 WHERE p_kind='city' AND p_linked=p_city AND p_restricted IS FALSE
 AND p_issue IN ('city country boundary','city region boundary') AND p_issue=r.issue AND p_evidence=r.evidence
 AND p_expected IS NOT DISTINCT FROM r.expected_region
 AND o.verified AND o.edition=r.edition AND o.checked_at<=p_now AND p_now<least(r.valid_until,o.valid_until)
 AND r.verified_at<=p_now AND api_private.city_boundary_source_url_ok(r.provider,r.source_url)
 AND c.seo_indexable AND c.duplicate_of_id IS NULL AND c.shell_status='real'
 AND c.field_provenance#>>'{city_place_audit,status}' IS DISTINCT FROM 'reference_only'
 AND k.code=r.country_code AND c.region_code=r.region_code AND c.latitude=r.latitude AND c.longitude=r.longitude
 AND NOT old.active AND old.family='record' AND old.review_member_count=1 AND old.review_queue_type='general-review'
 AND old.item->>'id'=r.native_id::text AND old.item->>'entity_id'=r.city_id::text
 AND old.item->>'entity_table'='cities' AND old.item->>'content_type'='city'
 AND old.item#>>'{meta,review_type}'='city_link_conflict'
 AND old.item#>>'{meta,details,restricted}'='false' AND old.item#>'{meta,details,member_type}' IS NULL
 AND old.item#>>'{meta,details,evidence}'=r.evidence AND old.item#>>'{meta,details,reason}'=r.issue
 AND old.item#>>'{meta,details,linked_region}'=r.region_code
 AND old.item#>>'{meta,details,expected_region}' IS NOT DISTINCT FROM r.expected_region
 AND d.actor_kind='staff' AND d.actor_id IS NOT NULL AND d.decision='reject' AND d.decided_at<=p_now
 AND ds.n=r.detector_count AND ds.versions=1 AND ds.missing=0 AND ds.source=r.detector_source
 AND ds.version=r.detector_version AND ds.sha=r.detector_sha AND ds.loaded_at<=old.created_at
 AND NOT EXISTS(SELECT 1 FROM api_private.city_boundary_receipt_invalidations x WHERE x.city_id=r.city_id AND x.provider=r.provider AND x.checked_at>=r.verified_at)
 AND NOT EXISTS(SELECT 1 FROM public.admin_review_cases newer WHERE newer.review_queue_type='general-review'
  AND newer.item->>'entity_id'=r.city_id::text AND newer.item->>'entity_table'='cities'
  AND newer.item#>>'{meta,review_type}'='city_link_conflict' AND newer.item#>'{meta,details,member_type}' IS NULL
  AND newer.id<>old.id AND newer.created_at>=old.created_at)
 AND NOT EXISTS(SELECT 1 FROM public.admin_review_decisions newer WHERE newer.queue_key='general-review'
  AND newer.item_id=d.item_id AND (newer.decided_at,newer.id)>(d.decided_at,d.id))
)
$$;
REVOKE ALL ON FUNCTION api_private.city_boundary_receipt_matches(text,uuid,uuid,text,text,boolean,text,timestamptz) FROM public,anon,authenticated,service_role;
-- Admission is an internal trusted-verifier operation AFTER normal staff rejection.
-- It derives decision/scan/detector facts from native rows and verifies exact supplied point.
-- The verifier must use a current official point response; it is not a browser endpoint.
CREATE FUNCTION api_private.admit_city_boundary_review_receipt(
 p_city uuid,p_case uuid,p_case_fingerprint text,p_decision bigint,
 p_country text,p_region text,p_lat numeric,p_lon numeric,p_provider text,p_edition text,
 p_feature text,p_source_url text,p_response_sha text,p_verified_at timestamptz,p_valid_until timestamptz
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.admin_review_cases; d public.admin_review_decisions; c public.cities; kcode text;
 point record; issue text; expected text; evidence text; ds record; rid bigint; now_at timestamptz:=clock_timestamp();
BEGIN
 PERFORM api_private.assert_jev_internal();
 IF auth.uid() IS NOT NULL OR p_verified_at IS NULL OR p_verified_at>now_at
 OR p_verified_at<now_at-interval '2 days' OR p_valid_until<=now_at OR p_feature IS NULL OR btrim(p_feature)=''
 OR p_edition IS NULL OR btrim(p_edition)='' OR NOT api_private.city_boundary_source_url_ok(p_provider,p_source_url)
 OR NOT coalesce((p_country='CH' AND p_provider='swisstopo.swissboundaries3d') OR
 (p_country='DE' AND p_provider='BKG VG250 WFS') OR (p_country='NL' AND p_provider='PDOK/Kadaster BRK province'),false)
 THEN RAISE EXCEPTION 'Trusted exact current boundary receipt required';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('reconcile_city_links')) THEN RAISE EXCEPTION 'Boundary producer busy';END IF;
 IF EXISTS(SELECT 1 FROM api_private.city_boundary_review_receipts r WHERE r.city_id=p_city AND r.verified_at>=p_verified_at) THEN RAISE EXCEPTION 'Boundary proof replay or stale verification';END IF;
 SELECT * INTO STRICT a FROM public.admin_review_cases WHERE id=p_case AND fingerprint=p_case_fingerprint FOR SHARE;
 SELECT * INTO STRICT d FROM public.admin_review_decisions WHERE id=p_decision AND item_id::text=a.item->>'id' FOR SHARE;
 SELECT * INTO STRICT c FROM public.cities WHERE id=p_city FOR SHARE;
 SELECT code INTO STRICT kcode FROM public.countries WHERE id=c.country_id FOR SHARE;
 IF NOT c.seo_indexable OR c.duplicate_of_id IS NOT NULL OR c.shell_status IS DISTINCT FROM 'real'
 OR c.field_provenance#>>'{city_place_audit,status}'='reference_only'
 OR c.latitude IS DISTINCT FROM p_lat OR c.longitude IS DISTINCT FROM p_lon
 OR c.region_code IS DISTINCT FROM p_region OR kcode IS DISTINCT FROM p_country
 THEN RAISE EXCEPTION 'City or exact point changed';END IF;
 SELECT * INTO STRICT point FROM public.city_region_polygon_lookup(kcode,extensions.st_setsrid(extensions.st_makepoint(c.longitude::float8,c.latitude::float8),4326));
 issue:=case when kcode<>point.polygon_country then 'city country boundary' else 'city region boundary' end;
 expected:=coalesce(point.region_code,point.polygon_country);
 evidence:=md5(concat_ws('|',c.id,kcode,c.region_code,c.latitude,c.longitude,point.region_code,point.polygon_country));
 IF a.item#>>'{meta,details,evidence}' IS DISTINCT FROM evidence OR a.item#>>'{meta,details,reason}' IS DISTINCT FROM issue
 OR a.item#>>'{meta,details,expected_region}' IS DISTINCT FROM expected
 THEN RAISE EXCEPTION 'Current detector evidence changed';END IF;
 SELECT count(*) n,min(source) source,min(source_version) version,min(source_sha256) sha INTO ds
 FROM public.geo_boundaries WHERE boundary_kind='admin1';
 INSERT INTO api_private.city_boundary_review_receipts(city_id,case_id,case_fingerprint,native_id,decision_id,
 evidence,issue,expected_region,country_code,region_code,latitude,longitude,provider,edition,feature_id,source_url,
 response_sha256,verified_at,valid_until,detector_source,detector_version,detector_sha,detector_count)
 VALUES(p_city,p_case,p_case_fingerprint,d.item_id,p_decision,evidence,issue,expected,kcode,c.region_code,c.latitude,c.longitude,
 p_provider,p_edition,p_feature,p_source_url,p_response_sha,p_verified_at,p_valid_until,ds.source,ds.version,ds.sha,ds.n)
 RETURNING id INTO rid;
 IF NOT api_private.city_boundary_receipt_matches('city',p_city,p_city,issue,expected,false,evidence,clock_timestamp())
 THEN RAISE EXCEPTION 'Exact receipt is stale, protected, unverified, or lacks latest staff rejection';END IF;
 RETURN rid;
END $$;
REVOKE ALL ON FUNCTION api_private.admit_city_boundary_review_receipt(uuid,uuid,text,bigint,text,text,numeric,numeric,text,text,text,text,text,timestamptz,timestamptz) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION api_private.admit_city_boundary_review_receipt(uuid,uuid,text,bigint,text,text,numeric,numeric,text,text,text,text,text,timestamptz,timestamptz) TO service_role;

-- Exact once patch to latest actual function. Producer does not close current cases.
DO $patch$
DECLARE d text; old text:=$old$  where not exists(select from public.review_queue q where q.review_type='city_link_conflict'
    and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
    and not q.details ? 'auto_closed'
    and (not q.details ? 'postal_context_v1'
         or q.details->>'postal_context_v1'=api_private.distance_postal_context(s.kind,s.entity)));$old$;
new text:=$new$  where not exists(select from public.review_queue q where q.review_type='city_link_conflict'
    and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
    and not q.details ? 'auto_closed'
    and (not q.details ? 'postal_context_v1'
         or q.details->>'postal_context_v1'=api_private.distance_postal_context(s.kind,s.entity)))
    and not api_private.city_boundary_receipt_matches(s.kind,s.entity,s.linked,s.issue,s.expected,s.restricted,s.evidence,transaction_timestamp());$new$;
BEGIN
 SELECT pg_get_functiondef('api_private.reconcile_city_links()'::regprocedure) INTO d;
 IF md5(d)<>'f9c0143ef9cd4ee66d2694203f310a44' OR (length(d)-length(replace(d,old,'')))/length(old)<>1 THEN RAISE EXCEPTION 'City producer changed; review exact anchor';END IF;
 EXECUTE replace(d,old,new);
END $patch$;

-- Proposed private daily run receipt, no public caller. No retry/replay within one UTC day.
CREATE TABLE api_private.city_boundary_renewal_runs(
 run_day date PRIMARY KEY, started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,status text NOT NULL CHECK(status IN ('running','completed','failed')),
 renewed integer NOT NULL DEFAULT 0,invalidated integer NOT NULL DEFAULT 0,held integer NOT NULL DEFAULT 0,source_unavailable integer NOT NULL DEFAULT 0
);
ALTER TABLE api_private.city_boundary_renewal_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON api_private.city_boundary_renewal_runs FROM public,anon,authenticated,service_role;
CREATE FUNCTION api_private.claim_city_boundary_renewal() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d date:=(clock_timestamp() AT TIME ZONE 'UTC')::date; utc_hour integer:=extract(hour from clock_timestamp() AT TIME ZONE 'UTC'); inserted integer;
BEGIN
 PERFORM api_private.assert_jev_internal();
 IF auth.uid() IS NOT NULL OR utc_hour<>2 THEN RETURN false;END IF;
 INSERT INTO api_private.city_boundary_renewal_runs(run_day,status) VALUES(d,'running') ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS inserted=ROW_COUNT;RETURN inserted=1;
END $$;
CREATE FUNCTION api_private.finish_city_boundary_renewal(p_status text,p_renewed integer,p_invalidated integer,p_held integer,p_source_unavailable integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM api_private.assert_jev_internal();
 IF auth.uid() IS NOT NULL OR p_status NOT IN('completed','failed') OR least(p_renewed,p_invalidated,p_held,p_source_unavailable)<0 OR p_renewed+p_invalidated+p_held>25 OR p_source_unavailable>3 THEN RAISE EXCEPTION 'Invalid renewal completion';END IF;
 UPDATE api_private.city_boundary_renewal_runs SET status=p_status,finished_at=clock_timestamp(),renewed=p_renewed,invalidated=p_invalidated,held=p_held,source_unavailable=p_source_unavailable
 WHERE run_day=(clock_timestamp() AT TIME ZONE 'UTC')::date AND status='running';
 IF NOT FOUND THEN RAISE EXCEPTION 'No active daily claim';END IF;
END $$;
REVOKE ALL ON FUNCTION api_private.claim_city_boundary_renewal(),api_private.finish_city_boundary_renewal(text,integer,integer,integer,integer) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION api_private.claim_city_boundary_renewal(),api_private.finish_city_boundary_renewal(text,integer,integer,integer,integer) TO service_role;
