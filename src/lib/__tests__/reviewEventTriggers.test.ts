import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');

it('keeps URL policy and forced tag review while skipping location-only work', async () => {
  const db = new PGlite();
  try {
    const urls = read('99991797690238_listing_source_url_guard');
    await db.exec(`
 create schema api_private;
 create table listing_source_hosts(host text,path_prefix text,kind text);
 insert into listing_source_hosts values ('example.org','','ticketing'),('example.org','/book','booking'),('sub.example.org','/book','listing');
 create table events(title text,description text,website text,event_type text,tags text[],target_groups text[],accessibility_attributes text[],venue_id int,processed int default 0);
 create table venues(processed int default 0);
 create function api_private.entity_tags_before_write() returns trigger language plpgsql as $fn$
 DECLARE
 v_row jsonb:=to_jsonb(NEW);
 attrs jsonb:=v_row->'accessibility_attributes';
 BEGIN
 NEW.processed:=NEW.processed+1;
 RETURN NEW;
 END $fn$;
 create trigger tag before insert or update on events for each row execute function api_private.entity_tags_before_write();
 create trigger tag before insert or update on venues for each row execute function api_private.entity_tags_before_write();
 `);
    await db.exec(
      urls.slice(
        urls.indexOf('create or replace function public.url_host'),
        urls.indexOf('-- One regex over the registry'),
      ),
    );
    await db.exec('alter function public.listing_source_kind(text) rename to prior_kind');
    await db.exec(read('99991798451648_review_event_trigger_fast_paths'));
    await db.exec(read('99991798461154_speed_listing_url_checks'));
    expect(
      (
        await db.query(
          `select u from unnest(array[null,'','https://www.example.org','https://sub.example.org/book/1','https://notexample.org/book','https://Example.org/Book?x','https://example.org/no']) u where prior_kind(u) is distinct from listing_source_kind(u)`,
        )
      ).rows,
    ).toEqual([]);
    await db.exec(
      'insert into events default values; update events set venue_id=1; insert into venues default values; update venues set processed=processed',
    );
    expect((await db.query('select processed from events')).rows).toEqual([{ processed: 1 }]);
    expect((await db.query('select processed from venues')).rows).toEqual([{ processed: 2 }]);
    for (const field of [
      'title',
      'description',
      'website',
      'event_type',
      'tags',
      'target_groups',
      'accessibility_attributes',
    ]) {
      await db.exec('update events set ' + field + "='{changed}'");
    }
    for (const mode of ['legacy', 'source', 'review'])
      await db.exec("set app.entity_tag_mode='" + mode + "'; update events set venue_id=2");
    expect((await db.query('select processed from events')).rows).toEqual([{ processed: 11 }]);
  } finally {
    await db.close();
  }
}, 30000);

it('skips empty taxonomy arrays and rechecks populated arrays on unrelated updates', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table event_types(slug text);
      insert into event_types values ('party');
      create table events(id int, event_type text, target_groups text[], accessibility_attributes text[],
        age_restriction text, admission_rules text);
      create function normalize_event_target_groups(text[]) returns text[] language plpgsql as $$
      begin
        if coalesce(cardinality($1),0)=0 then raise exception 'unexpected group lookup'; end if;
        return array_remove($1,'unknown');
      end $$;
      create function normalize_event_accessibility(text[]) returns text[] language plpgsql as $$
      begin
        if coalesce(cardinality($1),0)=0 then raise exception 'unexpected accessibility lookup'; end if;
        return array_remove($1,'unknown');
      end $$;
      create function conditional_age_rule(text) returns text language sql as 'select $1';
      create function normalize_age_restriction(text) returns text language sql as 'select null::text';
      insert into events values (3,' PARTY ','{group,unknown}','{ramp,unknown}','After 8pm',null);
    `);
    await db.exec(read('99991798458821_skip_empty_event_taxonomy'));
    await db.exec(`
      create trigger taxonomy before insert or update on events for each row execute function normalize_event_taxonomy();
      insert into events values (1,'invalid',null,null,null,null),(2,' PARTY ','{}','{}',null,null);
      update events set id=id;
    `);
    expect(
      (
        await db.query(
          'select event_type,target_groups,accessibility_attributes,admission_rules from events order by id',
        )
      ).rows,
    ).toEqual([
      {
        event_type: 'other',
        target_groups: null,
        accessibility_attributes: null,
        admission_rules: null,
      },
      {
        event_type: 'party',
        target_groups: [],
        accessibility_attributes: [],
        admission_rules: null,
      },
      {
        event_type: 'party',
        target_groups: ['group'],
        accessibility_attributes: ['ramp'],
        admission_rules: 'After 8pm',
      },
    ]);
  } finally {
    await db.close();
  }
}, 30000);

it('checks identical website and ticket URLs once per row and respects later policy changes', async () => {
  const db = new PGlite();
  try {
    const urls = read('99991797690238_listing_source_url_guard');
    await db.exec(`
      create table listing_source_hosts(host text,path_prefix text,kind text);
      insert into listing_source_hosts values ('tickets.org','','ticketing'),('index.org','/events','listing'),('book.org','','booking');
      create table events(id int,website text,ticket_url text,enrichment_status jsonb);
    `);
    await db.exec(
      urls.slice(
        urls.indexOf('create or replace function public.url_host'),
        urls.indexOf('create or replace function public.listing_source_kind'),
      ),
    );
    await db.exec(read('99991798461154_speed_listing_url_checks'));
    await db.exec(`
      alter function listing_source_kind(text) rename to real_kind;
      create sequence lookups;
      create function listing_source_kind(text) returns text language plpgsql strict as $$
      begin perform nextval('lookups'); return real_kind($1); end $$;
      create trigger sanitize before insert or update on events for each row execute function sanitize_website_field();
      insert into events values
        (1,'tickets.org','tickets.org'),(2,'index.org/events','index.org/events'),
        (3,'index.org/news','book.org'),(4,null,'index.org/events'),(5,'book.org','tickets.org');
    `);
    expect((await db.query('select last_value::int as n from lookups')).rows).toEqual([{ n: 7 }]);
    expect((await db.query('select website,ticket_url from events order by id')).rows).toEqual([
      { website: 'tickets.org', ticket_url: 'tickets.org' },
      { website: null, ticket_url: null },
      { website: 'index.org/news', ticket_url: null },
      { website: null, ticket_url: null },
      { website: null, ticket_url: 'tickets.org' },
    ]);
    await db.exec(
      "update listing_source_hosts set kind='booking' where host='tickets.org'; update events set id=id where id=1",
    );
    expect(
      (
        await db.query(
          "select website,ticket_url,enrichment_status->'listing_url_removed'->>'ticket_url' as removed from events where id=1",
        )
      ).rows,
    ).toEqual([{ website: null, ticket_url: null, removed: 'tickets.org' }]);
  } finally {
    await db.close();
  }
}, 30000);
