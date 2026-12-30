-- GDPR/nFADP export: SOS data owned by the authenticated member.
-- Export explicit current fields, not future columns added to SOS tables.
-- Own sent alerts include stored location until the normal purge removes it.
-- Historical received notifications may still contain legacy location metadata
-- (e.g. an orphaned alert). Preserve the inbox entry but project only its
-- non-location metadata; never include another sender's exact coordinates.
-- Patch only known anchors in the current function; preserve all non-SOS data,
-- function privileges, wrapper, RLS, and retention/notification workflows.

do $patch$
declare
  v_private regprocedure := 'api_private.export_my_data(uuid)'::regprocedure;
  v_public regprocedure := 'public.export_my_data(uuid)'::regprocedure;
  v_def text := pg_get_functiondef(v_private);
  v_code text := regexp_replace(v_def, '--[^\n]*', '', 'g');
  v_old_guard text := 'if auth.uid() is null or auth.uid() <> p_user_id then';
  v_new_guard text := 'if auth.uid() is null or auth.uid() is distinct from p_user_id then';
  v_old_notifications text := $n$'notifications',       (select jsonb_agg(to_jsonb(x)) from notifications x where x.user_id = p_user_id)$n$;
  v_new_notifications text := $n$'notifications',       (select jsonb_agg(case when x.type = 'sos' then
      jsonb_build_object('id',x.id,'user_id',x.user_id,'type',x.type,'title',x.title,
        'content',x.content,'read',x.read,'action_url',x.action_url,'related_id',x.related_id,
        'created_at',x.created_at,'updated_at',x.updated_at,
        'metadata',case when x.metadata is null then null else
          (select coalesce(jsonb_object_agg(e.key,e.value),'{}'::jsonb)
           from jsonb_each(case when jsonb_typeof(x.metadata) = 'object'
                                then x.metadata else '{}'::jsonb end) e
           where (e.key = 'sos' and jsonb_typeof(e.value) = 'boolean')
              or (e.key in ('sender_id','alert_id') and jsonb_typeof(e.value) = 'string'
                  and e.value #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
          end)
      else to_jsonb(x) end) from public.notifications x where x.user_id = p_user_id)$n$;
  v_anchor text := $a$'venue_checkins',$a$;
  v_sos text := $s$'sos_settings', (select jsonb_build_object('user_id',x.user_id,
                       'audience',x.audience,'updated_at',x.updated_at)
                     from public.sos_settings x where x.user_id = p_user_id),
    'sos_contacts', (select jsonb_agg(jsonb_build_object('user_id',x.user_id,
                       'contact_id',x.contact_id,'created_at',x.created_at,
                       'active',x.active,'notified_at',x.notified_at))
                     from public.sos_trusted_contacts x where x.user_id = p_user_id),
    'sos_alerts', (select jsonb_agg(jsonb_build_object('id',x.id,'sender_id',x.sender_id,
                       'created_at',x.created_at,'lat',x.lat,'lng',x.lng,'accuracy',x.accuracy,
                       'message',x.message,'resolved_at',x.resolved_at,
                       'location_deleted_at',x.location_deleted_at,'recipients',
                       (select jsonb_agg(sr.user_id) from public.sos_alert_recipients sr
                        where sr.alert_id = x.id)))
                   from public.sos_alerts x where x.sender_id = p_user_id),
    $s$;
  v_before jsonb;
  v_after jsonb;
  v_fragment text;
begin
  -- Existing public wrapper and private implementation must stay exactly in
  -- their current access model. No new role grants or direct data access.
  select jsonb_agg(jsonb_build_object('oid',p.oid,'owner',p.proowner,'acl',p.proacl,
    'definer',p.prosecdef,'config',p.proconfig) order by p.oid)
    into v_before
  from pg_catalog.pg_proc p where p.oid in (v_private,v_public);
  if not (select prosecdef from pg_catalog.pg_proc where oid=v_private)
     or (select prosecdef from pg_catalog.pg_proc where oid=v_public)
     or (select regexp_replace(lower(prosrc),'\s+','','g') from pg_catalog.pg_proc where oid=v_public)
        is distinct from 'selectapi_private.export_my_data(p_user_id=>$1)'
     or has_function_privilege('anon',v_private,'EXECUTE')
     or has_function_privilege('anon',v_public,'EXECUTE')
     or not has_function_privilege('authenticated',v_private,'EXECUTE')
     or not has_function_privilege('authenticated',v_public,'EXECUTE') then
    raise exception 'export_my_data: unexpected wrapper or privilege contract';
  end if;

  if position(v_sos in v_def) = 0 then
    -- Reject partially edited/unknown bodies. A matching comment or one
    -- coincidental reference to SOS is never evidence this patch is installed.
    if position('sos_trusted_contacts' in v_code) > 0
       or position('sos_settings' in v_code) > 0
       or position('sos_alerts' in v_code) > 0 then
      raise exception 'export_my_data: unexpected existing SOS projection';
    end if;
    foreach v_fragment in array array[v_old_guard,v_old_notifications,v_anchor] loop
      if (length(v_def)-length(replace(v_def,v_fragment,'')))/length(v_fragment) <> 1
         or position(v_fragment in v_code) = 0 then
        raise exception 'export_my_data: required safe anchor missing or duplicated';
      end if;
    end loop;
    execute replace(replace(replace(v_def,v_old_guard,v_new_guard),
      v_old_notifications,v_new_notifications),v_anchor,v_sos||v_anchor);
  end if;

  v_def := pg_get_functiondef(v_private);
  v_code := regexp_replace(v_def, '--[^\n]*', '', 'g');
  foreach v_fragment in array array[v_new_guard,v_new_notifications,v_sos||v_anchor] loop
    if (length(v_def)-length(replace(v_def,v_fragment,'')))/length(v_fragment) <> 1
       or position(v_fragment in v_code) = 0 then
      raise exception 'export_my_data: required exact SOS/actor projection missing';
    end if;
  end loop;

  select jsonb_agg(jsonb_build_object('oid',p.oid,'owner',p.proowner,'acl',p.proacl,
    'definer',p.prosecdef,'config',p.proconfig) order by p.oid)
    into v_after
  from pg_catalog.pg_proc p where p.oid in (v_private,v_public);
  if v_after is distinct from v_before then
    raise exception 'export_my_data: function privilege or security metadata changed';
  end if;
end
$patch$;
