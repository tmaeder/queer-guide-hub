import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = (name) =>
  readFileSync(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8');
const existingFixture = readFileSync(
  new URL('../../supabase/tests/isolated/review_translation_autoapply.sql', import.meta.url),
  'utf8',
);
const bootstrap = existingFixture
  .split('\\ir :native_translation_merge')[0]
  .replace(/^\\set ON_ERROR_STOP on\n/, '');
const nativeMerge = sql('99991797071187_i18n_translation_atomic_merge.sql')
  .match(/create or replace function public\.merge_i18n_translation\([\s\S]*?\n\$fn\$;/)[0];
const registry = sql('99991797690238_listing_source_url_guard.sql');
const speed = sql('99991798461154_speed_listing_url_checks.sql');
const dependency = sql('99991798465000_translation_source_link_dependency.sql');

test('translation defers unsafe legacy listing links without touching facts, receipt, or review case', async () => {
  const db = new PGlite();
  try {
    await db.exec(bootstrap);
    await db.exec(nativeMerge);
    await db.exec(sql('99991797346919_review_translation_autoapply.sql'));
    await db.exec(sql('99991797395908_review_retired_tag_translations.sql'));
    await db.exec(sql('99991797971447_translation_autoapply_slim_audit.sql'));
    await db.exec(`
      alter table events add website text,add ticket_url text,add website_domain text,
        add enrichment_status jsonb default '{}';
      create table listing_source_hosts(host text,path_prefix text,kind text,reason text);
      insert into listing_source_hosts values
        ('pinkuk.com','/events/','listing','directory'),
        ('eventbrite.com','','ticketing','organizer tickets');
      create table event_sources(event_id uuid,source_url text,payload_hash text);
      insert into events(id,title,website,ticket_url,title_i18n)
        values (fixture_id('legacy'),'Mighty Hoopla 2027',
          'https://pinkuk.com/events/legacy','https://pinkuk.com/events/legacy','{"fr":"Mighty Hoopla 2027"}'),
        (fixture_id('description'),'Example Festival 2027',
          'https://pinkuk.com/events/description','https://pinkuk.com/events/description','{}'),
        (fixture_id('safe'),'Example Festival 2027',
          'https://organizer.example/events/festival','https://eventbrite.com/e/123','{"fr":"Existing"}'),
        (fixture_id('unsafe'),'Example Festival 2027',
          'https://organizer.example/events/another','https://eventbrite.com/e/123','{}'),
        (fixture_id('unsafe-locale'),'Example Festival 2027',
          'https://organizer.example/events/locale','https://eventbrite.com/e/123','{"fr":"Original"}'),
        (fixture_id('human-hold'),'Example Festival 2027',
          'https://pinkuk.com/events/hold','https://pinkuk.com/events/hold','{}'),
        (fixture_id('editorial'),'Example Festival 2027',
          'https://pinkuk.com/events/editorial','https://pinkuk.com/events/editorial','{}'),
        (fixture_id('human-approved'),'Example Festival 2027',
          'https://pinkuk.com/events/human','https://pinkuk.com/events/human','{}');
      insert into event_sources values(fixture_id('legacy'),'https://pinkuk.com/events/legacy','original-receipt');
      insert into ai_suggestions(id,entity_type,entity_id,locale,current_value,proposed_value,review_notes)
      values(fixture_id('legacy-proposal'),'events',fixture_id('legacy'),'de',
       '{"value":"Mighty Hoopla 2027"}','{"field":"title","value":"Mighty Hoopla 2027"}',
       'auto-apply failed: Translation changed source facts or other locales'),
      (fixture_id('description-proposal'),'events',fixture_id('description'),'de',
       '{"value":"English description."}','{"field":"description","value":"Deutsche Beschreibung."}',''),
      (fixture_id('safe-proposal'),'events',fixture_id('safe'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}',''),
      (fixture_id('unsafe-proposal'),'events',fixture_id('unsafe'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}',''),
      (fixture_id('unsafe-locale-proposal'),'events',fixture_id('unsafe-locale'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}',''),
      (fixture_id('hold-proposal'),'events',fixture_id('human-hold'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}','Manual hold'),
      (fixture_id('editorial-proposal'),'events',fixture_id('editorial'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}',''),
      (fixture_id('human-approved-proposal'),'events',fixture_id('human-approved'),'de',
       '{"value":"Example Festival 2027"}','{"field":"title","value":"Beispielfestival 2027"}','Confirmed translation');
      update ai_suggestions set status='approved',approved_at=now(),reviewer_id=fixture_id('reviewer') where id=fixture_id('human-approved-proposal');
      -- The affected production rows are machine-approved with no reviewer.
      update ai_suggestions set status='approved',approved_at=now() where id=fixture_id('legacy-proposal');
      insert into admin_review_cases(id,item,members)
      values(fixture_id('legacy-case'),
        jsonb_build_object('id',fixture_id('legacy-proposal'),'queue_type','ai-suggestions'),
        jsonb_build_array(jsonb_build_object('id',fixture_id('legacy-proposal'),'queue_type','ai-suggestions')));
      create temp table original_event as select * from events where id=fixture_id('legacy');
    `);
    await db.exec(registry.match(/create or replace function public\.url_host[\s\S]*?\$\$;/)[0]);
    await db.exec(registry.match(/create or replace function public\.url_path[\s\S]*?\$\$;/)[0]);
    await db.exec(speed.match(/create or replace function public\.listing_source_kind[\s\S]*?\$\$;/)[0]);
    await db.exec(speed.match(/CREATE OR REPLACE FUNCTION public\.sanitize_website_field[\s\S]*?\$function\$\s*;/)[0]);
    await db.exec(`
      create trigger sanitize_website_before_upsert before insert or update on events
      for each row execute function public.sanitize_website_field();

      -- Reproduce the actual failed write before patching; the strict rollback
      -- preserves source facts and all translations, exactly as production.
      do $$begin
       begin
        perform public.auto_apply_ai_translation(fixture_id('legacy-proposal'));
        raise exception 'Expected pre-fix translation failure';
       exception when raise_exception then
        assert sqlerrm='Translation changed source facts or other locales',sqlerrm;
       end;
       assert not exists(select 1 from events e join original_event o using(id)
        where to_jsonb(e) is distinct from to_jsonb(o));
      end$$;
    `);
    await db.exec(dependency);
    await db.exec(dependency); // migration is retry-safe
    await db.exec(`
      do $checks$
      declare r jsonb;
      begin
       r:=public.auto_apply_ai_translation(fixture_id('legacy-proposal'));
       assert r->>'reason'='source_link_review_required',r::text;
       assert r->'blocking_fields'='["website","ticket_url"]'::jsonb;
       assert (select status='approved' and approved_at is not null and applied_at is null and reviewer_id is null
         and review_notes='auto-apply deferred: source link review required before translation'
         from ai_suggestions where id=fixture_id('legacy-proposal'));
       assert (select active from admin_review_cases where id=fixture_id('legacy-case'));
       assert not exists(select 1 from events e join original_event o using(id)
        where to_jsonb(e) is distinct from to_jsonb(o));
       assert (select payload_hash='original-receipt' from event_sources where event_id=fixture_id('legacy'));
       assert not exists(select 1 from jsonb_array_elements(
          api_private.process_automatic_translations(50,true)->'results') candidate
          where candidate->>'id'=fixture_id('legacy-proposal')::text),
          'Unchanged dependency returned to retry queue';

       -- A separately reviewed link correction (fixture only) unblocks the
       -- existing proposal; its identical proper-name translation is valid.
       update events set website='https://organizer.example/mighty-hoopla',ticket_url=null
         where id=fixture_id('legacy');
       assert exists(select 1 from jsonb_array_elements(
          api_private.process_automatic_translations(50,true)->'results') candidate
          where candidate->>'id'=fixture_id('legacy-proposal')::text),'Corrected event stayed blocked';
       assert public.auto_apply_ai_translation(fixture_id('legacy-proposal'))->>'status'='applied';
       assert (select title_i18n='{"de":"Mighty Hoopla 2027","fr":"Mighty Hoopla 2027"}'
         and website='https://organizer.example/mighty-hoopla' and ticket_url is null
         from events where id=fixture_id('legacy'));
       assert (select payload_hash='original-receipt' from event_sources where event_id=fixture_id('legacy'));
       assert not (select active from admin_review_cases where id=fixture_id('legacy-case'));

       assert public.auto_apply_ai_translation(fixture_id('description-proposal'))->>'reason'='source_link_review_required';
       -- Same dependency for a real translated description, not just identical names.
       update events set website='https://organizer.example/description',ticket_url=null where id=fixture_id('description');
       assert public.auto_apply_ai_translation(fixture_id('description-proposal'))->>'status'='applied';
       assert (select description_i18n->>'de'='Deutsche Beschreibung.' and description_i18n->>'fr'='French text'
         from events where id=fixture_id('description'));

       assert public.auto_apply_ai_translation(fixture_id('safe-proposal'))->>'status'='applied';
       assert (select website='https://organizer.example/events/festival' and ticket_url='https://eventbrite.com/e/123'
        and title_i18n->>'fr'='Existing' from events where id=fixture_id('safe'));

       assert public.auto_apply_ai_translation(fixture_id('hold-proposal'))->>'reason'='protected_or_below_threshold';
       assert (select review_notes='Manual hold' and status='pending' from ai_suggestions where id=fixture_id('hold-proposal'));
       assert public.auto_apply_ai_translation(fixture_id('human-approved-proposal'))->>'reason'='source_link_review_required';
       assert (select review_notes='Confirmed translation' and status='approved' and reviewer_id=fixture_id('reviewer') and applied_at is null from ai_suggestions where id=fixture_id('human-approved-proposal'));
       assert public.auto_apply_ai_translation(fixture_id('editorial-proposal'))->>'reason'='source_link_review_required';
       insert into content_translations values('events',fixture_id('editorial'),'title','de','Human translation',fixture_id('reviewer'),null);
       assert exists(select 1 from jsonb_array_elements(
         api_private.process_automatic_translations(50,true)->'results') candidate
         where candidate->>'id'=fixture_id('editorial-proposal')::text),'A newly reviewed separate locale was hidden';
       assert public.auto_apply_ai_translation(fixture_id('editorial-proposal'))->>'status'='superseded';
       assert (select title_i18n='{}' and website='https://pinkuk.com/events/editorial' from events where id=fixture_id('editorial'));

       -- The sanitizer must still refuse newly written directory links.
       insert into events(id,website,ticket_url) values(fixture_id('new'),'https://pinkuk.com/events/new','https://pinkuk.com/events/new');
       assert (select website is null and ticket_url is null and enrichment_status#>>'{listing_url_removed,website}'='https://pinkuk.com/events/new'
         from events where id=fixture_id('new'));
      end $checks$;

      create function fixture_bad_translation() returns trigger language plpgsql as $$
      begin
       if new.id=fixture_id('unsafe') then new.title:=new.title||' Changed';
       elsif new.id=fixture_id('unsafe-locale') then new.title_i18n:=new.title_i18n||'{"fr":"Wrong"}';
       end if;
       return new;
      end$$;
      create trigger fixture_bad_translation before update of title_i18n on events for each row execute function fixture_bad_translation();
      do $$begin
       begin perform public.auto_apply_ai_translation(fixture_id('unsafe-proposal'));
        raise exception 'Unsafe mutation was allowed';
       exception when raise_exception then
        assert sqlerrm='Translation changed source facts or other locales',sqlerrm;
       end;
       assert (select title='Example Festival 2027' and title_i18n='{}' from events where id=fixture_id('unsafe'));
       assert (select status='pending' and applied_at is null from ai_suggestions where id=fixture_id('unsafe-proposal'));
       begin perform public.auto_apply_ai_translation(fixture_id('unsafe-locale-proposal'));
        raise exception 'Unsafe locale mutation was allowed';
       exception when raise_exception then
        assert sqlerrm='Translation changed source facts or other locales',sqlerrm;
       end;
       assert (select title='Example Festival 2027' and title_i18n='{"fr":"Original"}' from events where id=fixture_id('unsafe-locale'));
       assert (select status='pending' and applied_at is null from ai_suggestions where id=fixture_id('unsafe-locale-proposal'));
       assert not has_function_privilege('authenticated','public.auto_apply_ai_translation(uuid)','execute');
      end$$;
    `);
    const result = await db.query("select count(*)::int n from ai_suggestions where status='applied'");
    assert.equal(result.rows[0].n, 3);
    await db.exec('rollback');
  } finally {
    await db.close();
  }
});
