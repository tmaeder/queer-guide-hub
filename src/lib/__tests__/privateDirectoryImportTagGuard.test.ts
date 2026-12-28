import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    process.cwd(),
    'supabase/migrations/99991798467800_private_directory_import_tag_guard.sql',
  ),
  'utf8',
);
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('prevents only unsupported machine directory proposals; preserves other evidence and existing review decisions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create schema auth;
      create role anon;
      create role authenticated;
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('fixture.user',true),'')::uuid
      $$;
      create function public.url_host(p_url text) returns text language sql immutable as $$
        select nullif(regexp_replace(substring(lower(btrim(p_url)) from '^(?:[a-z][a-z0-9+.-]*://)?(?:[^/@?#]*@)?([^/?#:]+)'), '^www\\\\.', ''), '')
      $$;
      create table public.venue_sources(venue_id uuid, source_slug text, source_url text);
      create table public.venues(id uuid primary key, category text, safety_gated boolean, data_source text,
        website text, evidence_url text, tags text[], gated_location_private boolean default false);
      create table public.proposals(entity_type text,entity_id uuid,tag_id uuid,tag text,metadata jsonb,
        reviewed boolean default false, primary key(entity_id,tag));
      create function api_private.queue_entity_tag(p_type text,p_id uuid,p_tag_id uuid,p_label text,p_metadata jsonb)
      returns void language sql as $$
        insert into public.proposals values(p_type,p_id,p_tag_id,p_label,p_metadata,false)
        on conflict(entity_id,tag) do nothing
      $$;
      -- Isolated producer fixture retains both exact imported-tag enqueue
      -- anchors from the actual trigger, and a separate non-imported case.
      create function api_private.entity_tags_before_write() returns trigger language plpgsql as $$
      declare v_type text:='venue';v_row jsonb:=to_jsonb(NEW);
        v_url text:=NEW.evidence_url;v_tag text;v_id uuid:='00000000-0000-0000-0000-000000000999';
        v_slug text;v_requires_review boolean;
      begin
        foreach v_tag in array NEW.tags loop
          v_slug:=v_tag;
          v_requires_review:=v_tag='provider-claim';
          if v_requires_review then
            PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,v_slug,
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag',
         'fingerprint',md5(coalesce(v_url,'')||'|'||v_tag),
         'review_requirement','explicit-provider-or-programme-evidence'));
          elsif v_tag='catalogue-copy' then
            perform api_private.queue_entity_tag(v_type,NEW.id,v_id,v_slug,jsonb_build_object('origin','catalogue-source-copy'));
          else
            PERFORM api_private.queue_entity_tag(v_type,NEW.id,v_id,coalesce(v_slug,btrim(v_tag)),
       jsonb_build_object('raw_label',v_tag,'source_url',v_url,'origin','imported-tag','fingerprint',md5(coalesce(v_url,'')||'|'||v_tag)));
          end if;
        end loop;
        return NEW;
      end$$;
      create trigger producer before insert or update on public.venues
        for each row execute function api_private.entity_tags_before_write();
    `);
    const insert = async (n: number, overrides: Record<string, unknown> = {}) => {
      const row = {
        id: id(n),
        category: 'cruising',
        safety_gated: true,
        data_source: 'gays-cruising',
        website: null,
        evidence_url: 'https://gays-cruising.com/fixture',
        tags: ['provider-claim', 'outdoor'],
        ...overrides,
      };
      await db.query(
        'insert into public.venues(id,category,safety_gated,data_source,website,evidence_url,tags) values($1,$2,$3,$4,$5,$6,$7)',
        [
          row.id,
          row.category,
          row.safety_gated,
          row.data_source,
          row.website,
          row.evidence_url,
          row.tags,
        ],
      );
    };
    await insert(1);
    await db.query("update proposals set reviewed=true where entity_id=$1 and tag='outdoor'", [
      id(1),
    ]);
    await db.exec(migration);
    await db.exec(migration); // both anchors are patched exactly once
    await insert(2); // privacy flag is set by a later trigger in production
    await insert(3, { evidence_url: null }); // first insert has no saved source yet
    await insert(4, { category: 'bar', website: 'https://venue.example/' });
    await insert(5, { website: 'https://venue.example/' });
    await insert(6, { safety_gated: false });
    await insert(7, { data_source: 'another-publisher' });
    await insert(8, { evidence_url: 'https://venue.example/source' });
    await db.query("insert into public.venue_sources values($1,'independent',null)", [id(9)]);
    await insert(9);
    await db.query(
      "insert into public.venue_sources values($1,'gays-cruising','https://another.example/source')",
      [id(10)],
    );
    await insert(10);
    await db.exec("select set_config('fixture.user','00000000-0000-0000-0000-000000000111',false)");
    await insert(11);
    await db.exec(
      "select set_config('fixture.user','',false);select set_config('app.entity_tag_mode','review',false)",
    );
    await insert(12);
    await db.exec("select set_config('app.entity_tag_mode','',false)");
    await insert(13, { tags: ['outdoor', 'catalogue-copy'] });
    await db.query("update venues set tags=array['another'] where id=$1", [id(1)]);
    const result = (
      await db.query<{ entity_id: string; tag: string; reviewed: boolean }>(
        'select entity_id,tag,reviewed from proposals order by entity_id,tag',
      )
    ).rows;
    expect(result.filter((r) => r.entity_id === id(1))).toEqual([
      { entity_id: id(1), tag: 'outdoor', reviewed: true },
      { entity_id: id(1), tag: 'provider-claim', reviewed: false },
    ]);
    expect(result.filter((r) => [id(2), id(3)].includes(r.entity_id))).toEqual([]);
    for (const n of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      expect(result.filter((r) => r.entity_id === id(n)).map((r) => r.tag)).toEqual([
        'outdoor',
        'provider-claim',
      ]);
    }
    expect(result.filter((r) => r.entity_id === id(13)).map((r) => r.tag)).toEqual([
      'catalogue-copy',
    ]);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          "select has_function_privilege('authenticated','api_private.skip_gated_directory_import_tag(text,uuid,text,boolean,text,text,text)','EXECUTE') allowed",
        )
      ).rows[0].allowed,
    ).toBe(false);
  } finally {
    await db.close();
  }
});
