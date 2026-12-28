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
