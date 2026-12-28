import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    process.cwd(),
    'supabase/migrations/99991798468000_gaybasel_agenda_is_not_ticket.sql',
  ),
  'utf8',
);
const agenda = 'https://www.gaybasel.org/events/12345/example';
const id = '00000000-0000-0000-0000-000000000001';

it('does not turn a GayBasel source detail into a ticket; explicit other ticket and other publishers stay intact', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.ingestion_staging(id uuid primary key,source_name text,normalized_data jsonb);
      create function public.url_host(p_url text) returns text language sql immutable as $$
        select nullif(regexp_replace(substring(lower(btrim(p_url)) from '^(?:[a-z][a-z0-9+.-]*://)?(?:[^/@?#]*@)?([^/?#:]+)'), '^www\\.', ''), '')
      $$;
      -- Isolated native commit projection with the exact production fallback
      -- assignment. No source receipts or existing public records are edited.
      create function public.commit_event_staging_item(p_staging_id uuid,p_actor text)
      returns table(website text,ticket_url text) language plpgsql as $$
      declare v_stage record;v_norm jsonb;v_website text;v_ticket_url text;
      begin
       select * into v_stage from public.ingestion_staging where id=p_staging_id;
       v_norm:=v_stage.normalized_data;
       v_website:=nullif(btrim(v_norm->>'website'),'');
       v_ticket_url  := nullif(btrim(coalesce(v_norm->>'ticket_url', v_norm->'urls'->>0)), '');
       return query select v_website,v_ticket_url;
      end$$;
    `);
    const project = async (source: string, ticket?: string | null) => {
      const normalized = {
        website: agenda,
        urls: [agenda],
        ...(ticket !== undefined ? { ticket_url: ticket } : {}),
      };
      await db.query(
        'insert into ingestion_staging values($1,$2,$3) on conflict(id) do update set source_name=excluded.source_name,normalized_data=excluded.normalized_data',
        [id, source, normalized],
      );
      const result = (
        await db.query<{ website: string; ticket_url: string | null }>(
          'select * from public.commit_event_staging_item($1,$2)',
          [id, 'test'],
        )
      ).rows[0];
      const persisted = (
        await db.query<{ normalized_data: unknown }>(
          'select normalized_data from ingestion_staging where id=$1',
          [id],
        )
      ).rows[0].normalized_data;
      expect(persisted).toEqual(normalized);
      return result;
    };
    expect(await project('gaybasel')).toEqual({
      website: agenda,
      ticket_url: agenda,
    });
    await db.exec(migration);
    await db.exec(migration);
    expect(await project('gaybasel')).toEqual({
      website: agenda,
      ticket_url: null,
    });
    expect(await project('gaybasel', null)).toEqual({
      website: agenda,
      ticket_url: null,
    });
    expect(await project('gaybasel', agenda)).toEqual({
      website: agenda,
      ticket_url: null,
    });
    expect(
      await project('gaybasel', 'https://gaybasel.org/events/999/old'),
    ).toEqual({ website: agenda, ticket_url: null });
    expect(
      await project('gaybasel', 'https://organizer.example/verified-ticket'),
    ).toEqual({
      website: agenda,
      ticket_url: 'https://organizer.example/verified-ticket',
    });
    expect(await project('another-publisher')).toEqual({
      website: agenda,
      ticket_url: agenda,
    });
  } finally {
    await db.close();
  }
});
