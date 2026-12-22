-- GDPR/nFADP export: picture folders (99991797921458_photo_folders).
--
-- Patched from the live definition rather than restated: the live body is not
-- necessarily what any repo file says (99991790719601). The anchor is the
-- existing 'photos' key and must occur exactly once.
--
-- Two keys:
--   photo_albums        the subject's own folders (name, audience).
--   photo_album_shares  both directions: shares on the subject's folders (who
--                       they gave access to) and shares granted TO the subject.
-- Erasure is covered by ON DELETE CASCADE from auth.users on both tables.

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure);
  v_from text := $a$'photos',              (select jsonb_agg(to_jsonb(x)) from user_photos x where x.user_id = p_user_id),$a$;
  v_to text := $a$'photos',              (select jsonb_agg(to_jsonb(x)) from user_photos x where x.user_id = p_user_id),
    'photo_albums',        (select jsonb_agg(to_jsonb(x)) from user_photo_albums x where x.user_id = p_user_id),
    'photo_album_shares',  (select jsonb_agg(to_jsonb(s)) from user_photo_album_shares s
                              where s.grantee_id = p_user_id
                                 or s.album_id in (select a.id from user_photo_albums a where a.user_id = p_user_id)),$a$;
  v_count int := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
begin
  if position('photo_albums' in v_src) > 0 then
    raise notice 'export_my_data already exports photo_albums; nothing to do';
    return;
  end if;
  if v_count <> 1 then
    raise exception 'export_my_data: expected the photos anchor exactly once, found %', v_count;
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_src text := pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure);
begin
  if position('from user_photo_albums x' in v_src) = 0
     or position('from user_photo_album_shares s' in v_src) = 0 then
    raise exception 'export_my_data does not export photo folders';
  end if;
end
$verify$;
