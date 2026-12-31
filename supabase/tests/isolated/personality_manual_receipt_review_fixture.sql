
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema api_private;
    grant usage on schema auth, api_private to anon, authenticated, service_role;
    create type public.app_role as enum ('admin','moderator','member','editor');
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable
      as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
    create table public.user_roles(user_id uuid references auth.users(id),role public.app_role,primary key(user_id,role));
    create table public.personalities (
      id uuid primary key, name text not null, wikidata_qid text unique, birth_date date,
      description text, lgbti_details text, lgbti_connection text, bio text, profession text,
      pronouns text, visibility text default 'private', review_status text default 'approved',
      verification_status text default 'pending', duplicate_of_id uuid, is_adult boolean default false,
      sanctions_status text, enrichment_status jsonb default '{}'::jsonb, updated_at timestamptz default now(),
      seo_indexable boolean default false, wikidata_status text default 'resolved',
      created_at timestamptz default now(),
      needs_attention boolean default false, image_status text default 'pending', image_url text, is_living boolean, death_date date
    );
    create table public.personality_sources(id uuid primary key default gen_random_uuid(),personality_id uuid,source_url text,raw jsonb);
    create table public.personality_claim_sources(id uuid primary key default gen_random_uuid(),
      personality_id uuid,source_id uuid,field_name text,verification_status text,verified_value text,
      verified_identity jsonb,verified_source_url text,verified_language text);
    create table public.cms_audit_log(id uuid primary key default gen_random_uuid(),source_table text,
      source_id uuid,action text not null,actor_id uuid references auth.users(id) on delete set null,
      metadata jsonb,timestamp timestamptz default now());
    create table public.entity_review_queue(id uuid primary key default gen_random_uuid(),entity_type text,
      entity_id uuid,status text);
    create table public.personality_review_queue(personality_id uuid,status text);
    create table public.admin_review_decisions(queue_key text,item_id uuid,decision text);
    create table public.admin_review_cases(id uuid primary key default gen_random_uuid(),
      active boolean,item jsonb, members jsonb, fingerprint text, family text, stage text, required_role text, updated_at timestamptz default clock_timestamp(), review_queue_type text generated always as (item->>'queue_type') stored, review_member_count int generated always as (jsonb_array_length(members)) stored);
    create table public.admin_review_repairs(id uuid primary key default gen_random_uuid());
    -- Exact current native publication source view; fixture tables are synthetic.
    create view public.admin_review_src_personality_publication as
 SELECT id,
    'personality-publication'::text AS queue_type,
    'personalities'::text AS content_type,
    name AS title,
    'Held for a human publication decision'::text AS subtitle,
    'pending'::text AS status,
    NULL::numeric AS confidence_score,
    created_at,
    'personality-publication'::text AS source,
    id AS entity_id,
    'personalities'::text AS entity_table,
    false AS has_diff,
    NULL::uuid AS reporter_id,
    (jsonb_build_object('description', COALESCE(bio, description), 'is_adult', is_adult, 'image_url', image_url, 'needs_attention', needs_attention) || jsonb_build_object('workflow', 'personality-publication')) AS meta,
    NULL::text AS flag_type,
    jsonb_build_object('requires_confirm', true) AS risk_flags
   FROM personalities s
  WHERE ((duplicate_of_id IS NULL) AND (COALESCE(review_status, ''::text) <> ALL (ARRAY['archived'::text, 'rejected'::text])) AND (COALESCE(visibility, ''::text) <> 'public'::text) AND ((needs_attention IS TRUE) OR (EXISTS ( SELECT 1
           FROM personality_review_queue q
          WHERE ((q.personality_id = s.id) AND (q.status = 'open'::text))))));
    alter table public.personalities enable row level security;
    grant select on public.personalities to anon,authenticated;
    create policy public_profiles on public.personalities for select using(visibility='public');
    create function public.fixture_audit_fail() returns trigger language plpgsql as $$
      begin if current_setting('app.fixture_fail_audit',true)='on' then raise exception 'Synthetic audit failure';
      end if; return new; end; $$;
    create trigger fixture_audit_fail before insert on public.cms_audit_log for each row execute function public.fixture_audit_fail();
    create function public.fixture_unexpected_change() returns trigger language plpgsql as $$
      begin if current_setting('app.fixture_change',true)='on' then new.seo_indexable:=true; end if; return new; end; $$;
    create trigger fixture_unexpected_change before update on public.personalities for each row execute function public.fixture_unexpected_change();
    insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
    insert into public.user_roles values ('00000000-0000-4000-8000-000000000001','admin'),('00000000-0000-4000-8000-000000000002','moderator'),('00000000-0000-4000-8000-000000000003','member');
    CREATE OR REPLACE FUNCTION api_private.personality_editorial_identity(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('name', p->'name', 'wikidata_qid', p->'wikidata_qid', 'birth_date', p->'birth_date');
$$;
    CREATE OR REPLACE FUNCTION api_private.personality_editorial_has_evidence(p jsonb, f text, require_language boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.personality_claim_sources c
    JOIN public.personality_sources s ON s.id=c.source_id AND s.personality_id=(p->>'id')::uuid
    WHERE c.personality_id=(p->>'id')::uuid AND c.field_name=f AND c.verification_status='verified'
      AND c.verified_value IS NOT DISTINCT FROM p->>f
      AND c.verified_identity=api_private.personality_editorial_identity(p)
      AND c.verified_source_url=s.source_url AND s.source_url ~ '^https://[^/[:space:]]+'
      AND (NOT require_language OR c.verified_language='en')
  );
$$;
    CREATE OR REPLACE FUNCTION api_private.personality_editorial_publication_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p jsonb; previous jsonb; f text; new_public boolean; identity_changed boolean;
BEGIN
  SELECT to_jsonb(x) INTO p FROM public.personalities x WHERE x.id=NEW.id;
  IF p IS NULL OR p->>'visibility'<>'public' OR p->>'duplicate_of_id' IS NOT NULL THEN RETURN NULL; END IF;
  previous=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_public=previous->>'visibility' IS DISTINCT FROM 'public' OR previous->>'duplicate_of_id' IS NOT NULL;
  identity_changed=api_private.personality_editorial_identity(p) IS DISTINCT FROM api_private.personality_editorial_identity(previous);
  IF length(btrim(coalesce(p->>'description',''))) NOT BETWEEN 120 AND 240
    OR length(btrim(coalesce(p->>'lgbti_details','')))<80
    OR coalesce(p->>'lgbti_connection','') NOT IN ('community_member','activist','ally','representation') THEN
    RAISE EXCEPTION 'Publish a personality only with a 120–240 character summary, community explanation and connection category'
      USING ERRCODE='23514';
  END IF;
  FOREACH f IN ARRAY ARRAY['description','lgbti_details','lgbti_connection'] LOOP
    IF NOT api_private.personality_editorial_has_evidence(p,f,
      f<>'lgbti_connection' AND (new_public OR identity_changed OR p->>f IS DISTINCT FROM previous->>f)) THEN
      RAISE EXCEPTION 'Personality publication needs current verified evidence for %',f USING ERRCODE='23514';
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['bio','profession','pronouns'] LOOP
    IF nullif(btrim(p->>f),'') IS NOT NULL
      AND (new_public OR identity_changed OR p->>f IS DISTINCT FROM previous->>f)
      AND NOT api_private.personality_editorial_has_evidence(p,f,f='bio') THEN
      RAISE EXCEPTION 'Personality publication needs current verified evidence for %',f USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
    create constraint trigger real_guard after update on public.personalities
      deferrable initially deferred for each row execute function api_private.personality_editorial_publication_guard();
    alter default privileges grant all on tables to anon,authenticated,service_role;
    alter default privileges grant execute on functions to anon,authenticated,service_role;
    alter default privileges grant all on sequences to anon,authenticated,service_role;
  
create table public.admin_review_sources (queue_key text primary key, view_name name, min_role public.app_role, risk text, can_reopen bool, active bool);
insert into public.admin_review_sources values ('personality-publication','admin_review_src_personality_publication','admin','safety',false,true);
create function public.has_role_jwt(public.app_role) returns bool language sql stable security definer as $$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role=$1) $$;
create function public.has_any_role_jwt(public.app_role[]) returns bool language sql stable security definer as $$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role=any($1)) $$;
create function public.review_case_can_read(p_role text) returns boolean
language sql stable set search_path=public,pg_temp as $$
 select public.has_role_jwt('admin'::public.app_role)
 or p_role='moderator' and public.has_role_jwt('moderator'::public.app_role)
 or p_role='editor' and public.has_any_role_jwt(array['moderator','editor']::public.app_role[])
$$;
-- Unrelated tag-only path intentionally held in this personality fixture.
create function api_private.protected_venue_tag_entity(text,uuid) returns boolean language sql stable as $$select true$$;
CREATE OR REPLACE FUNCTION public.review_case_sources_authorized(p_members jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select not exists(select 1 from jsonb_array_elements(p_members) m where not exists(
  select 1 from public.admin_review_sources r where r.queue_key=m->>'queue_type' and r.active and public.review_case_can_read(r.min_role::text))
  or (m->>'queue_type'='tags' and not coalesce(public.has_role_jwt('admin'::public.app_role),false)
    and (m#>>'{meta,protected_venue_tag}'='true' or api_private.protected_venue_tag_entity(m->>'entity_table',nullif(m->>'entity_id','')::uuid))));
$function$;



-- Group completion and case reconciliation both ask for each just-decided
-- item. triage_src_tags only exposes pending suggestions. Check the primary
-- key first so resolved rows never require planning the full evidence query.
create or replace function public.admin_review_item(p_queue text,p_id uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_view name; v_item jsonb;
begin
 select view_name into v_view from public.admin_review_sources where queue_key=p_queue and active;
 if v_view is null then return null; end if;
 if p_queue='tags' and v_view='triage_src_tags' then
  if not exists(select 1 from public.tag_suggestions where id=p_id and status='pending') then
   return null;
  end if;
 end if;
 execute format('select to_jsonb(u) from public.%I u where id=$1',v_view) into v_item using p_id;
 return v_item;
end $$;
revoke all on function public.admin_review_item(text,uuid) from public,anon,authenticated;

insert into auth.users values ('00000000-0000-4000-8000-000000000004');
insert into public.user_roles values ('00000000-0000-4000-8000-000000000004','admin');
