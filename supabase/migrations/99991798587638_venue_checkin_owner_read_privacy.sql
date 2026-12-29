-- CANDIDATE ONLY. Migration version reserved by root after current ledgers.
-- Source: exact production RLS/SECURITY DEFINER definitions read-only on 2026-12-29.
-- Preserve all existing ACLs to keep legacy owner INSERT RETURNING * and owner history reads.
-- Restrict direct table SELECT to owner/admin; accepted contacts still receive shared
-- check-in metadata through existing secure RPC, without GPS or exact distance.
-- No production row data query or mutation, grants, publication or retention policy change.
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy p
    JOIN pg_catalog.pg_class c ON c.oid=p.polrelid
    WHERE p.polrelid='public.venue_checkins'::regclass
      AND p.polname='Venue checkins read' AND p.polcmd='r' AND p.polpermissive
      AND p.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='authenticated')]
      AND c.relrowsecurity
  ) THEN RAISE EXCEPTION 'venue_checkins read policy scope changed'; END IF;
  -- Owner/admin-only direct read remains restrictive only when there is no second
  -- permissive SELECT/all policy. Fail instead of silently leaving an alternate path.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid='public.venue_checkins'::regclass
    AND p.polname<>'Venue checkins read' AND p.polpermissive AND p.polcmd IN ('r','*'))
  THEN RAISE EXCEPTION 'additional direct venue_checkins read policy exists'; END IF;
  IF pg_catalog.md5(pg_catalog.pg_get_functiondef('public.get_secure_venue_checkins(uuid)'::regprocedure)) <> '715bee5ea291b7c3699ea0553ac0aaec' THEN
    RAISE EXCEPTION 'secure checkin wrapper changed since review'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy p
    WHERE p.polrelid='public.venue_checkins'::regclass AND p.polname='Venue checkins read'
    AND (
      (pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid))='c6a3bed16f76c4a6781e0e33be67b12b'
       AND pg_catalog.md5(pg_catalog.pg_get_functiondef('api_private.get_secure_venue_checkins(uuid)'::regprocedure))='3bcb77827ca27da8d2bb418000f3ee5b')
      OR
      (pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid))='17563684cc97c7742d1d00a14fa9f3d9'
       AND pg_catalog.md5(pg_catalog.pg_get_functiondef('api_private.get_secure_venue_checkins(uuid)'::regprocedure))='bc6bafef55240c09da11c211798130c4')
    )
  ) THEN RAISE EXCEPTION 'secure checkin policy or reader changed since review'; END IF;
END;
$guard$;
alter policy "Venue checkins read" on public.venue_checkins using (((select auth.uid())=user_id) OR api_private.has_role_jwt('admin'::public.app_role));
CREATE OR REPLACE FUNCTION api_private.get_secure_venue_checkins(venue_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_viewer uuid := auth.uid();
  v_result json;
BEGIN
  IF v_viewer IS NULL THEN
    RETURN '[]'::json;
  END IF;

  SELECT COALESCE(json_agg(row_data), '[]'::json) INTO v_result
  FROM (
    SELECT json_build_object(
      'id', vc.id,
      'venue_id', vc.venue_id,
      'user_id', vc.user_id,
      'checked_in_at', vc.checked_in_at,
      'distance_meters', CASE WHEN can_view_precise THEN vc.distance_meters ELSE NULL END,
      'is_public', vc.is_public,
      'can_view_precise_location', can_view_precise,
      'location_data', CASE WHEN can_view_precise
        THEN json_build_object('latitude', vc.latitude, 'longitude', vc.longitude, 'precise', true)
        ELSE NULL
      END
    ) AS row_data
    FROM public.venue_checkins vc
    CROSS JOIN LATERAL (
      SELECT (vc.user_id = v_viewer OR public.has_role_jwt('admin'::public.app_role)) AS can_view_precise
    ) perm
    WHERE (get_secure_venue_checkins.venue_id IS NULL OR vc.venue_id = get_secure_venue_checkins.venue_id)
      AND (
        vc.user_id = v_viewer
        OR public.has_role_jwt('admin'::public.app_role)
        OR (
          vc.is_public = true
          AND EXISTS (
            SELECT 1 FROM public.user_relationships ur
            WHERE (
              (ur.user_id = v_viewer AND ur.target_user_id = vc.user_id)
              OR (ur.user_id = vc.user_id AND ur.target_user_id = v_viewer)
            )
            AND ur.status = 'accepted'
          )
        )
      )
    ORDER BY vc.checked_in_at DESC
  ) sub;

  RETURN v_result;
END;
$function$
;
DO $postcondition$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy p
    WHERE p.polrelid='public.venue_checkins'::regclass AND p.polname='Venue checkins read'
      AND pg_catalog.md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid))='17563684cc97c7742d1d00a14fa9f3d9')
    OR pg_catalog.md5(pg_catalog.pg_get_functiondef('api_private.get_secure_venue_checkins(uuid)'::regprocedure))<>'bc6bafef55240c09da11c211798130c4'
  THEN RAISE EXCEPTION 'venue checkin privacy postcondition failed'; END IF;
END;
$postcondition$;
