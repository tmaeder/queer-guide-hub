import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('preserves only reviewed location transitions on matching service imports', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create role service_role;
      create role anon;
      create role authenticated;
      grant usage on schema api_private to service_role;
      create table review_queue(entity_id uuid,entity_type text,status text,review_type text,details jsonb);
      create table hotels(id uuid,city_id uuid,city text,state text,postal_code text,address text,
        latitude numeric,longitude numeric,data_source text,safety_gated boolean,duplicate_of_id uuid);
      create table venues(like hotels,review_status text,city_place_id bigint,organization_id uuid,city_raw text,timezone text,country_id uuid,gated_location_private boolean);
      create table venue_sources(id uuid,venue_id uuid,source_slug text,is_primary boolean,payload_hash text);
      grant select,update on venues,venue_sources to service_role;
      create table organizations(like hotels,primary_venue_id uuid,city_raw text,website text,gated_location_private boolean);
      create table events(like hotels,city_raw text,country_id uuid,timezone text,description text,city_place_id bigint,country text,currency text,price_min numeric,price_max numeric);
      grant select on review_queue to service_role;
      grant select, update on hotels,events to service_role;
    `);
    await db.exec(
      readFileSync('supabase/migrations/20270101113019_protect_reviewed_miches_links.sql', 'utf8'),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101114119_preserve_verified_event_country.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101122334_preserve_reviewed_public_restrooms.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101125222_restore_reviewed_restroom_place_id.sql',
        'utf8',
      ),
    );
    await db.exec(`
      insert into venues(id,country_id,city_id,city,data_source,safety_gated,gated_location_private,city_place_id)
        values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Town','refuge-restrooms',false,false,3890596);
      insert into venue_sources select gen_random_uuid(),id,data_source,true,'original' from venues;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_source','original','verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
          api_private.reviewed_location_key('venues',to_jsonb(v)||jsonb_build_object('city_id',id,'city_place_id',null))))
        from venues v;
      insert into events(id,city_id,country_id,country,currency,timezone,city,data_source,safety_gated)
        values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'IL','ILS','Asia/Jerusalem','Tel Aviv','gaycities',false);
      insert into review_queue select id,'city','resolved','city_link_conflict',
        jsonb_build_object('verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('events',to_jsonb(e)) || ':' ||
          api_private.reviewed_location_key('events',to_jsonb(e)||jsonb_build_object(
            'city_id',id,'country_id',id,'timezone','America/New_York','city','Long Island'))))
        from events e;
      insert into hotels(id,city_id,city,state,postal_code,data_source,safety_gated)
        values(gen_random_uuid(),gen_random_uuid(),'Town','Region','12345','bareinspiration',false);
      insert into review_queue select id,'hotel','resolved','city_link_conflict',
        jsonb_build_object('verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('hotels',to_jsonb(h)) || ':' ||
          api_private.reviewed_location_key('hotels',to_jsonb(h)||'{"state":"Wrong","postal_code":"00000"}'::jsonb)))
        from hotels h;
      set role service_role;
      update hotels set state='Wrong', postal_code='00000';
    `);
    expect((await db.query('select state, postal_code from hotels')).rows).toEqual([
      { state: 'Region', postal_code: '12345' },
    ]);
    await db.exec("update hotels set state='Wrong', postal_code='00000', address='New evidence'");
    expect((await db.query('select state from hotels')).rows).toEqual([{ state: 'Wrong' }]);
    const replay =
      "update events set city_id=id,country_id=id,country='US',currency='USD',timezone='America/New_York',city='Long Island'";
    await db.exec(replay);
    expect(
      (
        await db.query(
          'select city, country, currency, timezone, country_id<>id as kept from events',
        )
      ).rows,
    ).toEqual([
      { city: 'Tel Aviv', country: 'IL', currency: 'ILS', timezone: 'Asia/Jerusalem', kept: true },
    ]);
    await db.exec(replay + ",description='Changed venue'");
    expect((await db.query('select city from events')).rows).toEqual([{ city: 'Long Island' }]);
    await db.exec('update venues set city_id=id,city_place_id=null');
    expect(
      (await db.query('select city_id<>id and city_place_id=3890596 as kept from venues')).rows,
    ).toEqual([{ kept: true }]);
    await db.exec(
      "update venue_sources set payload_hash='changed'; update venues set city_id=id,city_place_id=null",
    );
    expect((await db.query('select city_id=id as allowed from venues')).rows).toEqual([
      { allowed: true },
    ]);
    await db.exec('reset role');
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101124236_preserve_reviewed_public_city_links.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101125004_extend_verified_public_city_sources.sql',
        'utf8',
      ),
    );
    await db.exec(`
      insert into venues(id,country_id,city_id,city,data_source,safety_gated,gated_location_private)
        values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Town','google',false,false);
      insert into venue_sources select gen_random_uuid(),id,data_source,true,'original' from venues where data_source='google';
      update venues set data_source='nude-places' where data_source='refuge-restrooms';
      update venues set city_place_id=1;
      update venue_sources set source_slug='nude-places' where source_slug='refuge-restrooms';
      insert into venue_sources select gen_random_uuid(),id,'secondary',false,'original' from venues;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"city_place_id":2}'::jsonb)))
        from venues v;
      set role service_role;
      update venues set city_place_id=2;
    `);
    const place = 'select city_place_id::int as place from venues';
    expect((await db.query(place)).rows).toEqual([{ place: 1 }, { place: 1 }]);
    await db.exec(`
      update venue_sources set payload_hash='revised' where not is_primary;
      update venues set city_place_id=2;
    `);
    expect((await db.query(place)).rows).toEqual([{ place: 2 }, { place: 2 }]);
    await db.exec('reset role');
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101133145_prevent_archived_partial_coordinate_replays.sql',
        'utf8',
      ),
    );
    await db.exec(`
      update venues set data_source='unknown',review_status='archived';
      update venue_sources set source_slug='unknown' where is_primary;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"latitude":39,"longitude":-86}'::jsonb)))
        from venues v;
      set role service_role;
      update venues set latitude=39,longitude=-86;
    `);
    const pins = 'select count(latitude)::int as n from venues';
    expect((await db.query(pins)).rows).toEqual([{ n: 0 }]);
    await db.exec(`
      update venues set latitude=39,longitude=-86,review_status='approved' where city_place_id=2;
    `);
    expect((await db.query(pins)).rows).toEqual([{ n: 2 }]);
    await db.exec(`
      reset role;
      create function public.auto_approve_on_city_link() returns trigger language plpgsql as $$
      begin
        if old.review_status='pending' and new.review_status=old.review_status and old.city_id is distinct from new.city_id then
          new.review_status:='approved';
        end if;
        return new;
      end $$;
      create trigger trg_venues_auto_approve before update of city_id on venues
        for each row execute function public.auto_approve_on_city_link();
    `);
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101134126_preserve_verified_locality_corrections.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101134331_protect_verified_ensemble_locality.sql',
        'utf8',
      ),
    );
    await db.exec('alter table venues add external_id text');
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101161050_protect_reviewed_branch_localities.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101162335_protect_verified_street_addresses.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270102073200_reject_rounded_unverified_venue_pins.sql',
        'utf8',
      ),
    );
    await db.exec(`
      begin;
      update venues set review_status='approved',data_source='spartacus',organization_id=id,external_id=id::text,postal_code='17700';
      update venue_sources set source_slug='spartacus' where is_primary;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"postal_code":"17773"}'::jsonb)))
        from venues v;
      set local role service_role;
      update venues set postal_code='17773';
    `);
    const verifiedBranches = "select count(*)::int as n from venues where postal_code='17700'";
    expect((await db.query(verifiedBranches)).rows).toEqual([{ n: 2 }]);
    await db.exec(
      "update venue_sources set payload_hash='new-branch' where is_primary;update venues set postal_code='17773'",
    );
    expect((await db.query(verifiedBranches)).rows).toEqual([{ n: 0 }]);
    await db.exec(`
      reset role;
      update venues set organization_id=null,address='Street 2';
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"address":"Restaurants"}'::jsonb)))
        from venues v;
      set local role service_role;
      update venues set address='Restaurants';
    `);
    const streets = "select count(*)::int as n from venues where address='Street 2'";
    expect((await db.query(streets)).rows).toEqual([{ n: 2 }]);
    await db.exec("update venues set address='Street 3'");
    expect((await db.query(streets)).rows).toEqual([{ n: 0 }]);
    await db.exec(
      "update venues set address='Street 2';update venue_sources set payload_hash='changed-address';update venues set address='Restaurants'",
    );
    expect((await db.query(streets)).rows).toEqual([{ n: 0 }]);
    await db.exec(`
      reset role;
      update venues set latitude=null,longitude=null;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'rejected_rounded_pins',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"latitude":42.12345,"longitude":23.12345}'::jsonb)))
        from venues v;
      set local role service_role;
      update venues set latitude=42.123451,longitude=23.123451;
    `);
    expect((await db.query(pins)).rows).toEqual([{ n: 0 }]);
    await db.exec('update venues set latitude=42.124,longitude=23.12345');
    expect((await db.query(pins)).rows).toEqual([{ n: 2 }]);
    await db.exec(
      "update venues set latitude=null,longitude=null;update venue_sources set payload_hash='updated';update venues set latitude=42.12345,longitude=23.12345",
    );
    expect((await db.query(pins)).rows).toEqual([{ n: 2 }]);
    await db.exec('rollback');
    await db.exec(`
      update venues set review_status='pending',data_source='yelp',latitude=null,longitude=null;
      update venues set data_source='lavenderatlas' where id=(select id from venues limit 1);
      update venue_sources s set source_slug=v.data_source from venues v where s.venue_id=v.id and s.is_primary;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_sources',(
          select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash) order by s.id)::text)
          from venue_sources s where s.venue_id=v.id),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v)||'{"latitude":39,"longitude":-86}'::jsonb)))
        from venues v;
      set role service_role;
      update venues set latitude=39,longitude=-86;
    `);
    expect((await db.query(pins)).rows).toEqual([{ n: 0 }]);
    await db.exec('update venues set city_id=gen_random_uuid()');
    const pending = "select count(*)::int as n from venues where review_status='pending'";
    expect((await db.query(pending)).rows).toEqual([{ n: 2 }]);
    await db.exec('update venues set city_id=null; update venues set city_id=gen_random_uuid()');
    expect((await db.query(pending)).rows).toEqual([{ n: 0 }]);
    await db.exec(`
      reset role;
      alter table venues add primary key(id);
      create table cities(id uuid primary key, country_id uuid, name text, latitude numeric, longitude numeric,
        region_code text,duplicate_of_id uuid,shell_status text);
      insert into cities select city_id,country_id,city,10,20,'XX',null,'real' from venues;
      create function api_private.reconcile_city_links() returns bigint language sql as $$
        select count(*) from review_queue q
        cross join lateral (select 'venue' kind,'distant city' issue,false restricted,q.entity_id entity) s
        where q.details ? 'fixture'
        and (not q.details ? 'postal_context_v1')
      $$;
    `);
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101135225_recheck_verified_rural_localities.sql',
        'utf8',
      ),
    );
    await db.exec(`
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('fixture',true,'rural_context_v1',api_private.rural_distance_context(id)) from venues;
    `);
    const matches = 'select api_private.reconcile_city_links()::int as n';
    expect((await db.query(matches)).rows).toEqual([{ n: 2 }]);
    await db.exec(
      "update venue_sources set payload_hash='new' where venue_id=(select id from venues limit 1)",
    );
    expect((await db.query(matches)).rows).toEqual([{ n: 1 }]);
    await db.exec('update cities set latitude=11');
    expect((await db.query(matches)).rows).toEqual([{ n: 0 }]);
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101141300_protect_reviewed_mobile_unit_locations.sql',
        'utf8',
      ),
    );
    await db.exec(`
      grant select,update on organizations to service_role;
      insert into organizations(id,city_id,address,website,safety_gated,gated_location_private)
        values(gen_random_uuid(),gen_random_uuid(),'Mobile medical unit','https://example.org',false,false);
      insert into review_queue select id,'organization','resolved','city_link_conflict',
        jsonb_build_object('verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('organizations',to_jsonb(o)) || ':' ||
          api_private.reviewed_location_key('organizations',to_jsonb(o)||'{"latitude":44,"longitude":21}'::jsonb)))
        from organizations o;
      set role service_role;
      update organizations set latitude=44,longitude=21;
    `);
    const mobile = 'select latitude::int as lat from organizations';
    expect((await db.query(mobile)).rows).toEqual([{ lat: null }]);
    await db.exec(
      "update organizations set latitude=44,longitude=21,website='https://new.example.org'",
    );
    expect((await db.query(mobile)).rows).toEqual([{ lat: 44 }]);
    await db.exec(`
      reset role;
      alter table cities add column geonames_id integer,add column field_provenance jsonb;
      alter table venues add column needs_attention boolean,add column website text;
      grant select,update on cities to service_role;
      update cities set geonames_id=1,field_provenance=jsonb_build_object(
        'verified_settlement',jsonb_build_object('region',region_code,'locality',name,
          'geonames_id',1,'point',jsonb_build_array(latitude,longitude),'rejected_point',jsonb_build_array(30,40)));
      update venues set city='Rejected city';
      insert into review_queue select id,'venue','pending','verify_venue_location',
        jsonb_build_object('previous_city_id',city_id,'rejected_location',
          jsonb_build_array(api_private.reviewed_location_key('venues',to_jsonb(v)))) from venues v;
      update venues set city_id=null,city=null,needs_attention=true;
    `);
    await db.exec(
      readFileSync('supabase/migrations/20270101142621_guard_reviewed_city_centres.sql', 'utf8'),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101155810_preserve_reviewed_organization_country.sql',
        'utf8',
      ),
    );
    await db.exec(`
      alter table organizations add country_id uuid,add timezone text,add city_place_id bigint;
      update organizations set country_id=gen_random_uuid(),timezone='Europe/Warsaw',city_place_id=1,primary_venue_id=id;
      insert into review_queue select id,'organization','resolved','city_link_conflict',
        jsonb_build_object('verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('organizations',to_jsonb(o)) || ':' ||
          api_private.reviewed_location_key('organizations',to_jsonb(o)||jsonb_build_object(
            'city_id',id,'country_id',id,'city_place_id',2,'timezone','Europe/Kyiv'))))
        from organizations o;

      set role service_role;
      update organizations set country_id=id,city_id=id,city_place_id=2,timezone='Europe/Kyiv';
    `);
    const org =
      'select country_id=id as changed,timezone,city_place_id::int as place from organizations';
    expect((await db.query(org)).rows).toEqual([
      { changed: false, timezone: 'Europe/Warsaw', place: 1 },
    ]);
    await db.exec(
      "update organizations set country_id=id,city_id=id,city_place_id=2,timezone='Europe/Kyiv',address='New evidence'",
    );
    expect((await db.query(org)).rows).toEqual([
      { changed: true, timezone: 'Europe/Kyiv', place: 2 },
    ]);
    await db.exec(`
      set role service_role;
      update cities set latitude=30,longitude=40;
      update venues v set city_id=c.id,city='Rejected city' from cities c where c.country_id=v.country_id;
    `);
    expect((await db.query('select count(city)::int as n from venues')).rows).toEqual([{ n: 0 }]);
    const links = 'select count(city_id)::int as n from venues';
    const moved = 'select count(*)::int as n from cities where latitude=30';
    expect((await db.query(links)).rows).toEqual([{ n: 0 }]);
    expect((await db.query(moved)).rows).toEqual([{ n: 0 }]);
    await db.exec(`
      update cities set latitude=30,longitude=41;
      update venues v set city_id=c.id,address='Confirmed address' from cities c where c.country_id=v.country_id;
    `);
    expect((await db.query(links)).rows).toEqual([{ n: 2 }]);
    expect((await db.query(moved)).rows).toEqual([{ n: 2 }]);
  } finally {
    await db.close();
  }
}, 90000);
