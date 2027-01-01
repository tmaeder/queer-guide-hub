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
      create table venues(like hotels,organization_id uuid,city_raw text,timezone text,country_id uuid,gated_location_private boolean,city_place_id bigint);
      create table venue_sources(id uuid,venue_id uuid,source_slug text,is_primary boolean,payload_hash text);
      grant select,update on venues,venue_sources to service_role;
      create table organizations(like hotels,primary_venue_id uuid,city_raw text);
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
    await db.exec(
      readFileSync(
        'supabase/migrations/20270101125222_restore_reviewed_restroom_place_id.sql',
        'utf8',
      ),
    );
    await db.exec(`
      insert into venues(id,country_id,city_id,city,data_source,safety_gated,gated_location_private)
        values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'Town','refuge-restrooms',false,false);
      insert into venue_sources select gen_random_uuid(),id,data_source,true,'original' from venues;
      insert into review_queue select id,'venue','resolved','city_link_conflict',
        jsonb_build_object('verified_source','original','verified_transitions',jsonb_build_array(
          api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
          api_private.reviewed_location_key('venues',to_jsonb(v)||jsonb_build_object('city_id',id))))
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
    await db.exec('update venues set city_id=id');
    expect((await db.query('select city_id<>id as kept from venues')).rows).toEqual([
      { kept: true },
    ]);
    await db.exec("update venue_sources set payload_hash='changed'; update venues set city_id=id");
    expect((await db.query('select city_id=id as allowed from venues')).rows).toEqual([
      { allowed: true },
    ]);
    // Verify the later exact native source-set protection for public city links.
    // Every venue/source/receipt below is synthetic and never reaches a real DB.
    await db.exec(`
      reset role;
      insert into venues(id,country_id,city_id,city_place_id,city,state,postal_code,address,
        latitude,longitude,timezone,city_raw,data_source,safety_gated,gated_location_private)
      select md5(label)::uuid,gen_random_uuid(),gen_random_uuid(),101,'Verified town','Verified region',
        '12345','Verified address',12.1,34.2,'Etc/UTC','Verified raw city',source,false,false
      from (values
        ('nude exact','nude-places'),('google exact','google'),('google place only','google'),
        ('secondary changed','google'),('secondary added','google'),('primary changed','google'),
        ('secondary empty','google'),('no matching primary','google'),('missing receipt','google'),
        ('wrong transition','google'),('pending review','google'),('unsupported source','unrelated'),
        ('gated','google'),('private','google'),('new gated','google'),
        ('country changed','google'),('new organization','google'),('duplicate','google'),
        ('non-service','google'),('restroom place restored','refuge-restrooms'),
        ('restroom second source','refuge-restrooms'),('restroom place only','refuge-restrooms')
      ) cases(label,source);
      -- Every synthetic venue has a primary; city-link cases also have exactly
      -- one secondary source except google place only (a valid one-source set).
      insert into venue_sources(id,venue_id,source_slug,is_primary,payload_hash)
      select gen_random_uuid(),id,
        case when id=md5('no matching primary')::uuid then 'wrong-primary' else data_source end,
        true,'primary-hash'
      from venues where city_place_id=101;
      insert into venue_sources(id,venue_id,source_slug,is_primary,payload_hash)
      select gen_random_uuid(),id,'secondary',false,
        case when id=md5('secondary empty')::uuid then '' else 'secondary-hash' end
      from venues where city_place_id=101 and data_source<>'refuge-restrooms'
        and id<>md5('google place only')::uuid;
      update venues set safety_gated=true where id=md5('gated')::uuid;
      update venues set gated_location_private=true where id=md5('private')::uuid;
      update venues set duplicate_of_id=gen_random_uuid() where id=md5('duplicate')::uuid;
      insert into review_queue
      select v.id,'venue',
        case when v.id=md5('pending review')::uuid then 'pending' else 'resolved' end,
        'city_link_conflict',
        jsonb_build_object('verified_source','primary-hash',
          'verified_sources',(
            select md5(jsonb_agg(jsonb_build_array(s.id,s.source_slug,s.is_primary,s.payload_hash)
              order by s.id)::text) from venue_sources s where s.venue_id=v.id
          ),
          'verified_transitions',jsonb_build_array(
            api_private.reviewed_location_key('venues',to_jsonb(v)) || ':' ||
            api_private.reviewed_location_key('venues',to_jsonb(v) ||
              case
                when v.id in (md5('google place only')::uuid,md5('restroom place only')::uuid)
                  then jsonb_build_object('city_place_id',202)
                else jsonb_build_object('city_place_id',202,'city_id',v.id,'city','Imported town',
                  'city_raw','Imported raw city','state','Imported region','postal_code','00000',
                  'address','Imported address','latitude',56.3,'longitude',78.4,'timezone','Etc/GMT+1')
              end ||
              case
                when v.id=md5('country changed')::uuid then jsonb_build_object('country_id',v.id)
                when v.id=md5('new organization')::uuid then jsonb_build_object('organization_id',v.id)
                when v.id=md5('new gated')::uuid then '{"safety_gated":true}'::jsonb
                else '{}'::jsonb
              end
            )
          )
        )
      from venues v where v.city_place_id=101 and v.id<>md5('missing receipt')::uuid;
      -- Only source evidence changes here: the transition receipt stays exactly
      -- the same, proving source-set mismatches cannot masquerade as verified.
      update venue_sources set payload_hash='new secondary'
        where venue_id=md5('secondary changed')::uuid and not is_primary;
      update venue_sources set payload_hash='new primary'
        where venue_id=md5('primary changed')::uuid and is_primary;
      insert into venue_sources(id,venue_id,source_slug,is_primary,payload_hash)
      values (gen_random_uuid(),md5('secondary added')::uuid,'third-source',false,'third-hash'),
        (gen_random_uuid(),md5('restroom second source')::uuid,'second-source',false,'second-hash');
      set role service_role;
    `);
    const fullReplay = `
      update venues set city_place_id=202,city_id=id,city='Imported town',
        city_raw='Imported raw city',state='Imported region',postal_code='00000',
        address='Imported address',latitude=56.3,longitude=78.4,timezone='Etc/GMT+1'
    `;
    const fullKept = {
      city_place_id: 101,
      city: 'Verified town',
      city_raw: 'Verified raw city',
      state: 'Verified region',
      postal_code: '12345',
      address: 'Verified address',
      latitude: '12.1',
      longitude: '34.2',
      timezone: 'Etc/UTC',
      kept: true,
    };
    const fullImported = {
      city_place_id: 202,
      city: 'Imported town',
      city_raw: 'Imported raw city',
      state: 'Imported region',
      postal_code: '00000',
      address: 'Imported address',
      latitude: '56.3',
      longitude: '78.4',
      timezone: 'Etc/GMT+1',
      kept: false,
    };
    const readVenue = async (label: string) =>
      (
        await db.query(
          `select city_place_id::integer,city,city_raw,state,postal_code,address,
             latitude::text,longitude::text,timezone,city_id<>id as kept
           from venues where id=md5($1)::uuid`,
          [label],
        )
      ).rows;
    for (const label of ['nude exact', 'google exact', 'restroom place restored']) {
      await db.query(fullReplay + ' where id=md5($1)::uuid', [label]);
      expect(await readVenue(label), label).toEqual([fullKept]);
    }
    await db.query('update venues set city_place_id=202 where id=md5($1)::uuid', [
      'google place only',
    ]);
    expect(await readVenue('google place only')).toEqual([fullKept]);
    // The historical restroom trigger itself does not include a standalone
    // city_place_id change. The replacement only restores it when the
    // existing location trigger actually fires.
    await db.query('update venues set city_place_id=202 where id=md5($1)::uuid', [
      'restroom place only',
    ]);
    expect(await readVenue('restroom place only')).toEqual([{ ...fullKept, city_place_id: 202 }]);
    for (const label of [
      'secondary changed',
      'secondary added',
      'primary changed',
      'secondary empty',
      'no matching primary',
      'missing receipt',
      'pending review',
      'unsupported source',
      'gated',
      'private',
      'duplicate',
      'restroom second source',
    ]) {
      await db.query(fullReplay + ' where id=md5($1)::uuid', [label]);
      expect(await readVenue(label), label).toEqual([fullImported]);
    }
    for (const [label, extra] of [
      ['new gated', ',safety_gated=true'],
      ['country changed', ',country_id=id'],
      ['new organization', ',organization_id=id'],
    ]) {
      await db.query(fullReplay + extra + ' where id=md5($1)::uuid', [label]);
      expect(await readVenue(label), label).toEqual([fullImported]);
    }
    await db.query(
      fullReplay.replace("city_raw='Imported raw city'", "city_raw='Changed receipt'") +
        ' where id=md5($1)::uuid',
      ['wrong transition'],
    );
    expect(await readVenue('wrong transition')).toEqual([
      { ...fullImported, city_raw: 'Changed receipt' },
    ]);
    await db.exec('reset role');
    await db.query(fullReplay + ' where id=md5($1)::uuid', ['non-service']);
    expect(await readVenue('non-service')).toEqual([fullImported]);
  } finally {
    await db.close();
  }
}, 90000);
