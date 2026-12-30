-- Run after the three 999917986194xx social-discovery migrations.
begin;

do $$
declare v_def text;
begin
  assert exists(select 1 from pg_constraint where conrelid='public.playlist_sessions'::regclass and contype='u'),
    'playlist conversation uniqueness is missing';
  assert exists(select 1 from pg_constraint where conrelid='public.playlist_entries'::regclass and contype='u'),
    'playlist position uniqueness is missing';
  assert exists(select 1 from pg_constraint where conrelid='public.couple_links'::regclass and contype='u'),
    'canonical couple pair uniqueness is missing';
  assert exists(select 1 from pg_indexes where schemaname='public' and indexname='wing_recommendations_active_unique'),
    'active wing recommendation dedupe is missing';
  assert exists(select 1 from pg_indexes where schemaname='public' and indexname='safe_space_attestations_active_idx'),
    'active safe-space expiry index is missing';

  assert (select not public from storage.buckets where id='chat-private'),
    'chat-private bucket is public';
  assert not has_table_privilege('anon','public.conversation_media','select'),
    'anon can read private media metadata';
  assert not has_table_privilege('authenticated','public.intimate_likes','insert'),
    'authenticated can bypass the intimate-like RPC';
  assert not has_table_privilege('authenticated','public.intimate_passes','insert'),
    'authenticated can bypass the intimate-pass RPC';

  select pg_get_functiondef('public.can_message(uuid,uuid)'::regprocedure) into v_def;
  assert v_def ilike '%is_blocked%', 'message authorization omits block checks';
  assert v_def ilike '%ended_at is not null%', 'message authorization omits ended consent';
  assert v_def ilike '%ends_at <= now()%', 'message authorization omits mixer expiry';

  select pg_get_functiondef('public.people_discovery_cards(integer)'::regprocedure) into v_def;
  assert v_def ilike '%accept_couple_profiles%', 'pair discovery omits viewer opt-in';
  assert v_def ilike '%joint_discovery_enabled%', 'pair discovery omits partner opt-in';
  assert v_def ilike '%is_blocked%', 'pair discovery omits block checks';

  assert exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='messages'),
    'messages are absent from Realtime publication';
  assert exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='social_realtime_events'),
    'social events are absent from Realtime publication';
end $$;

rollback;
