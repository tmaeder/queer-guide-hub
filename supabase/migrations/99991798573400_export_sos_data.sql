-- GDPR/nFADP export: SOS data. The settings page promises a download of all
-- data stored about a member, and the export had none of this.
--
--   sos_settings  who the member's SOS goes to (all friends or chosen people).
--   sos_contacts  the people the member switched on or off, with that setting.
--   sos_alerts    alerts the member sent, with who received them. The location
--                 is included until the 7-day purge deletes it.
--
-- Left out on purpose, because it is another person's data:
--   * being someone else's SOS contact. That person is told when they are
--     chosen but not when they are removed, and an export would reveal it.
--   * alerts received. The member's copy is in 'notifications'; the sender's
--     location stays with the sender.
--
-- Patched from the live definition rather than restated: the live body is not
-- necessarily what any repo file says. Same anchor as 99991798260210.
do $patch$
declare
  v_def text := pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure);
  -- Comments stripped: a name that appears only in a comment must not count.
  v_code text := regexp_replace(pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure),
    '--[^\n]*', '', 'g');
  v_anchor text := $a$'venue_checkins',$a$;
begin
  if position('sos_trusted_contacts' in v_code) > 0 then
    raise notice 'export_my_data already exports SOS data; nothing to do';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'export_my_data: venue_checkins key not found exactly once';
  end if;
  execute replace(v_def, v_anchor,
    $b$'sos_settings', (select to_jsonb(x) from public.sos_settings x where x.user_id = p_user_id),
    'sos_contacts', (select jsonb_agg(to_jsonb(x)) from public.sos_trusted_contacts x where x.user_id = p_user_id),
    'sos_alerts', (select jsonb_agg(to_jsonb(x) || jsonb_build_object('recipients',
                      (select jsonb_agg(sr.user_id) from public.sos_alert_recipients sr where sr.alert_id = x.id)))
                    from public.sos_alerts x where x.sender_id = p_user_id),
    $b$ || v_anchor);
end
$patch$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure),
    '--[^\n]*', '', 'g');
begin
  if position('public.sos_settings x where x.user_id = p_user_id' in v_code) = 0
     or position('public.sos_trusted_contacts x where x.user_id = p_user_id' in v_code) = 0
     or position('public.sos_alerts x where x.sender_id = p_user_id' in v_code) = 0 then
    raise exception 'export_my_data does not export the member''s own SOS data';
  end if;
  if has_function_privilege('anon', 'api_private.export_my_data(uuid)', 'EXECUTE') then
    raise exception 'export_my_data is callable by anon';
  end if;
end
$verify$;
