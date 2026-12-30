/**
 * Synthetic-only SQL regression for the actual migration and actual member
 * interest projection. No live profile data, private records or external services.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DIR = resolve(__dirname, '../../../supabase/migrations');
const readMigration = (name: string) => readFileSync(resolve(DIR, name), 'utf8');
const migration = readMigration(readdirSync(DIR).find((f) => f.endsWith('_compatibility_visible_interests.sql'))!);
const vis = readMigration('20260618100000_profile_field_visibility_reconcile.sql');
const visStart = vis.indexOf('CREATE OR REPLACE FUNCTION public.resolve_profile_field_visibility');
const resolver = vis.slice(visStart, vis.indexOf('$$;', visStart) + 3);
const picker = readMigration('99991798139914_unified_into_picker.sql');
const pickStart = picker.indexOf('create or replace function api_private.shared_interest_slugs');
const interestProjection = picker.slice(pickStart, picker.indexOf('$function$;', pickStart) + 11);
const viewer = '00000000-0000-4000-8000-000000000001';
const candidate = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';
const missing = '00000000-0000-4000-8000-000000000004';
const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
let db: PGlite;

async function score(as: string = viewer, whom: string = candidate, claimed: string = as): Promise<number> {
  await db.exec("set role authenticated; select set_config('request.jwt.claim.sub', '" + as + "', false);");
  try {
    const r = await db.query<{score: number}>('select public.compute_compatibility($1::uuid,$2::uuid) as score', [claimed, whom]);
    return r.rows[0].score;
  } finally { await db.exec('reset role'); }
}
async function settings(user: string, data: object) {
  await db.query('update public.profiles set privacy_settings=$1::jsonb where user_id=$2::uuid', [JSON.stringify(data), user]);
}
async function friend() {
  await db.query("insert into public.user_relationships values ($1,$2,'friend','accepted')", [viewer,candidate]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth; create schema api_private;
    grant usage on schema auth, api_private to authenticated, anon, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.profiles (user_id uuid primary key, privacy_settings jsonb,
      is_test_account boolean default false, gender_identity text, pronouns text,
      hobbies text[], causes_supported text[], community_roles text[], looking_for text[]);
    create table public.user_relationships(user_id uuid,target_user_id uuid,relationship_type text,status text);
    create table public.interest_terms(tag_id uuid primary key,category text,sort_order integer,
      is_active boolean, is_private boolean, member_count integer);
    create table public.unified_tags(id uuid primary key,slug text,status text);
    create table public.user_interests(user_id uuid,tag_id uuid);
    -- Extra synthetic tables represent formerly scored private signals.
    create table public.venue_favorites(user_id uuid,venue_id uuid);
    create table public.city_favorites(user_id uuid,city_id uuid);
    create table public.venue_checkins(user_id uuid,venue_id uuid);
    create table public.event_attendees(user_id uuid,event_id uuid,status text);
    create table public.trips(owner_id uuid,primary_city_id uuid);
    create table public.group_memberships(user_id uuid,group_id uuid);
    create table public.user_travel_preferences(user_id uuid,home_city_id uuid,home_country_id uuid);
    ${resolver}
    ${interestProjection}
    revoke all on function api_private.shared_interest_slugs(uuid) from public,anon,authenticated;
    -- Exact current friend and block policy function bodies; wrappers use
    -- their existing SECURITY INVOKER contracts.
    CREATE OR REPLACE FUNCTION api_private.are_friends(viewer uuid, owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_relationships ur
    WHERE ur.relationship_type = 'friend'
      AND ur.status = 'accepted'
      AND ((ur.user_id = viewer AND ur.target_user_id = owner)
        OR (ur.user_id = owner AND ur.target_user_id = viewer))
  );
$function$
;
    CREATE OR REPLACE FUNCTION public.are_friends(viewer uuid, owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$SELECT api_private.are_friends(viewer => $1, owner => $2)$function$
;
    CREATE OR REPLACE FUNCTION api_private.intimate_is_blocked(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.user_relationships
    where relationship_type = 'block'
      and ((user_id = p_a and target_user_id = p_b) or (user_id = p_b and target_user_id = p_a)));
$function$
;
    CREATE OR REPLACE FUNCTION public.intimate_is_blocked(p_a uuid, p_b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$SELECT api_private.intimate_is_blocked(p_a => $1, p_b => $2)$function$
;
    ${migration}
    create function public.compute_compatibility(p_viewer uuid,p_candidate uuid)
      returns integer language sql stable set search_path to ''
      as $$select api_private.compute_compatibility(p_viewer => $1, p_candidate => $2)$$;
    revoke all on function public.compute_compatibility(uuid,uuid), api_private.compute_compatibility(uuid,uuid) from public,anon;
    grant execute on function public.compute_compatibility(uuid,uuid),api_private.compute_compatibility(uuid,uuid) to authenticated,service_role;
  `);
});
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`truncate public.profiles, public.user_relationships, public.interest_terms,
    public.unified_tags, public.user_interests, public.venue_favorites, public.city_favorites,
    public.venue_checkins, public.event_attendees, public.trips, public.group_memberships,
    public.user_travel_preferences;
    insert into public.profiles (user_id,privacy_settings) values
      ('${viewer}','{}'),('${candidate}','{}'),('${other}','{}');
    insert into public.interest_terms values
      ('${id(1)}','shared',1,true,false,1),('${id(2)}','shared',2,true,false,5),
      ('${id(3)}','shared',3,true,false,10),('${id(4)}','shared',4,true,true,100),
      ('${id(5)}','shared',5,false,false,100),('${id(6)}','shared',6,true,false,100);
    insert into public.unified_tags values
      ('${id(1)}','music','active'),('${id(2)}','art','active'),
      ('${id(3)}','hiking','active'),('${id(4)}','private-pick','active'),
      ('${id(5)}','inactive-term','active'),('${id(6)}','inactive-tag','retired');
    insert into public.user_interests values
      ('${viewer}','${id(1)}'),('${viewer}','${id(2)}'),
      ('${candidate}','${id(1)}'),('${candidate}','${id(3)}');`);
});

describe('viewer-bound compatibility: only mutually visible interests', () => {
  it('retains genuine matches on the 0–100 scale and excludes duplicates', async () => {
    expect(await score()).toBe(33);
    await db.query('delete from public.user_interests where user_id=$1 and tag_id=$2',[candidate,id(3)]);
    await db.query('insert into public.user_interests values ($1,$2),($1,$2)',[candidate,id(2)]);
    expect(await score()).toBe(100);
    expect(await score(viewer,other)).toBe(0);
  });
  it('never changes score or ranking because of hidden identity, private activity, private picks or rarity', async () => {
    const baseline = [await score(), await score(viewer,other)];
    await db.exec(`
      update public.profiles set gender_identity='synthetic', pronouns='test',
        hobbies=array['hidden'], causes_supported=array['hidden'],
        community_roles=array['hidden'], looking_for=array['hidden'];
      update public.interest_terms set member_count=999999;
      insert into public.user_interests values
        ('${viewer}','${id(4)}'),('${candidate}','${id(4)}'),
        ('${viewer}','${id(5)}'),('${candidate}','${id(5)}'),
        ('${viewer}','${id(6)}'),('${candidate}','${id(6)}');
      insert into public.venue_favorites values ('${viewer}','${id(1)}'),('${candidate}','${id(1)}');
      insert into public.city_favorites values ('${viewer}','${id(1)}'),('${candidate}','${id(1)}');
      insert into public.venue_checkins values ('${viewer}','${id(1)}'),('${candidate}','${id(1)}');
      insert into public.event_attendees values ('${viewer}','${id(1)}','going'),('${candidate}','${id(1)}','interested');
      insert into public.trips values ('${viewer}','${id(1)}'),('${candidate}','${id(1)}');
      insert into public.group_memberships values ('${viewer}','${id(1)}'),('${candidate}','${id(1)}');
      insert into public.user_travel_preferences values ('${viewer}','${id(1)}','${id(2)}'),('${candidate}','${id(1)}','${id(2)}');
      insert into public.user_relationships values ('${viewer}','${other}','friend','accepted'),('${candidate}','${other}','friend','accepted');
    `);
    expect([await score(), await score(viewer,other)]).toEqual(baseline);
  });
  it('returns indistinguishable zero for inaccessible, nonexistent, blocked and hidden-test candidates', async () => {
    await settings(candidate,{profile_visibility:'private'});
    expect(await score()).toBe(0);
    expect(await score(viewer,missing)).toBe(0);
    await settings(candidate,{profile_visibility:false});
    expect(await score()).toBe(0);
    await settings(candidate,{profile_visibility:'unknown'});
    expect(await score()).toBe(0);
    await settings(candidate,{});
    await db.query('update public.profiles set is_test_account=true where user_id=$1',[candidate]);
    expect(await score()).toBe(0);
    await db.query('update public.profiles set is_test_account=false where user_id=$1',[candidate]);
    for (const [u,v] of [[viewer,candidate],[candidate,viewer]]) {
      await db.query("insert into public.user_relationships values ($1,$2,'block','accepted')",[u,v]);
      expect(await score()).toBe(0);
      await db.exec('truncate public.user_relationships');
    }
  });
  it('requires both profile and interest audiences, including accepted friends', async () => {
    await settings(candidate,{profile_visibility:'friends',interests_visibility:'friends'});
    expect(await score()).toBe(0);
    await friend();
    expect(await score()).toBe(33);
    await settings(viewer,{interests_visibility:'private'});
    expect(await score()).toBe(0);
    await settings(viewer,{profile_visibility:'private'});
    expect(await score()).toBe(0);
    await settings(viewer,{profile_visibility:'community',interests_visibility:'community'});
    expect(await score()).toBe(33);
    await settings(candidate,{interests_public:false});
    expect(await score()).toBe(0);
    await settings(candidate,{interests_public:true});
    expect(await score()).toBe(33);
  });
  it('fails closed for malformed legacy values, without changing scores for unrelated malformed fields', async () => {
    await settings(candidate,{interests_public:'not-a-bool'});
    expect(await score()).toBe(0);
    await settings(candidate,{interests_visibility:'unknown'});
    expect(await score()).toBe(0);
    await settings(candidate,{location_public:'not-a-bool',pronouns_public:'not-a-bool'});
    expect(await score()).toBe(33);
    await settings(candidate,{interests_visibility:'public',interests_public:'not-a-bool'});
    expect(await score()).toBe(33);
  });
  it('rejects impersonation, null viewer context, and anonymous execution without broadening grants', async () => {
    expect(await score(viewer,candidate,other)).toBe(0);
    expect(await score(viewer,viewer)).toBe(0);
    await db.exec("set role service_role; select set_config('request.jwt.claim.sub','',false)");
    try {
      const x=await db.query<{score:number}>('select public.compute_compatibility($1,$2) score',[viewer,candidate]);
      expect(x.rows[0].score).toBe(0);
    } finally { await db.exec('reset role'); }
    const a=await db.query<{allowed:boolean}>("select has_function_privilege('anon','public.compute_compatibility(uuid,uuid)','execute') allowed");
    expect(a.rows[0].allowed).toBe(false);
    const hidden=await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','api_private.shared_interest_slugs(uuid)','execute') allowed");
    expect(hidden.rows[0].allowed).toBe(false);
  });
});
