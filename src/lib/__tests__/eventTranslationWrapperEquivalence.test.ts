import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const base = readFileSync('supabase/migrations/99991795262696_translation_nas_queue.sql', 'utf8');
const migration = readFileSync(
  'supabase/migrations/99991798536547_event_translation_wrapper_equivalence.sql',
  'utf8',
);
const sourceFunction = (name: string) => {
  const start = base.indexOf(`create or replace function public.${name}(`);
  expect(start).toBeGreaterThan(-1);
  const end = base.indexOf('$$;', start);
  expect(end).toBeGreaterThan(start);
  return base.slice(start, end + 3);
};
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const plain =
  'Park Circle Pride is an annual neighbourhood Pride festival in Park Circle, North Charleston, South Carolina. Its programme has included drag performances, markets, art, workshops, music, community panels and family events. It is independent of Charleston Pride and supports local LGBTQ+ community organisations. The 2027 programme and exact dates have not yet been confirmed on the official festival website.';
const wrapped = '<p>' + plain + '</p>';
const approved = { de: 'Geprüfte deutsche Fassung', it: 'Traduzione italiana verificata' };

it('keeps exact current translations and rebinds only matching pending/sidecar hashes for system paragraph cleanup', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      create table public.events(id uuid primary key,title text,description text,title_i18n jsonb,description_i18n jsonb);
      create table public.venues(id uuid primary key,description text,description_i18n jsonb);
      create table public.content_translations(table_name text,record_id uuid,field_name text,language text,
        value text,status text,source_hash text,editorial_reviewed_value text,updated_at timestamptz default now());
      create table public.translation_jobs(entity_type text,entity_id uuid,field text,target_lang text,source_hash text,
        status text default 'pending',priority int default 0,updated_at timestamptz default now());
      create unique index pending_job on public.translation_jobs(entity_type,entity_id,field,target_lang) where status='pending';
    `);
    for (const fn of [
      'translation_locales',
      'translation_hash',
      'translation_is_source_field',
      'trg_translation_source_changed',
    ])
      await db.exec(sourceFunction(fn));
    await db.exec(`
      create trigger trg_zz_translation_source before update of title,description on public.events
      for each row when (old.title is distinct from new.title or old.description is distinct from new.description)
      execute function public.trg_translation_source_changed();
      create trigger trg_zz_translation_source before update of description on public.venues
      for each row when (old.description is distinct from new.description)
      execute function public.trg_translation_source_changed();
    `);
    await db.exec(migration);
    await db.exec(migration);
    const insertEvent = (n: number, description: string = wrapped, title = 'Festival 2027') =>
      db.query('insert into public.events values($1,$2,$3,$4,$5)', [
        id(n),
        title,
        description,
        { de: 'Festival 2027' },
        approved,
      ]);
    const get = async (n: number) =>
      (
        await db.query<{ description_i18n: object; title_i18n: object }>(
          'select description_i18n,title_i18n from public.events where id=$1',
          [id(n)],
        )
      ).rows[0];
    const setSource = (n: number, text: string) =>
      db.query('update public.events set description=$2 where id=$1', [id(n), text]);
    await insertEvent(1);
    await db.query(
      `insert into public.content_translations(table_name,record_id,field_name,language,value,status,source_hash,editorial_reviewed_value) values
      ('events',$1,'description','de','reviewed','published',public.translation_hash($2),'reviewed'),
      ('events',$1,'description','it','stale','stale',public.translation_hash($2),'old review'),
      ('events',$1,'description','fr','different source','published','different','different review'),
      ('events',$1,'title','de','title','published',public.translation_hash($2),'title')`,
      [id(1), wrapped],
    );
    await db.query(
      `insert into public.translation_jobs(entity_type,entity_id,field,target_lang,source_hash,status,priority) values
      ('events',$1,'description','de',public.translation_hash($2),'pending',90),
      ('events',$1,'description','it',public.translation_hash($2),'running',80),
      ('events',$1,'description','pt',public.translation_hash($2),'pending',75),
      ('events',$1,'description','ru',public.translation_hash($2),'done',70),
      ('events',$1,'description','zh','unrelated','pending',60),
      ('events',$1,'title','de',public.translation_hash($2),'pending',50)`,
      [id(1), wrapped],
    );
    await setSource(1, plain);
    expect(await get(1)).toEqual({
      description_i18n: approved,
      title_i18n: { de: 'Festival 2027' },
    });
    const hashes = (
      await db.query<{ old: string; new: string }>(
        'select public.translation_hash($1) old,public.translation_hash($2) new',
        [wrapped, plain],
      )
    ).rows[0];
    expect(
      (
        await db.query(
          'select field_name,language,value,status,source_hash,editorial_reviewed_value from public.content_translations order by field_name,language',
        )
      ).rows,
    ).toEqual([
      {
        field_name: 'description',
        language: 'de',
        value: 'reviewed',
        status: 'published',
        source_hash: hashes.new,
        editorial_reviewed_value: 'reviewed',
      },
      {
        field_name: 'description',
        language: 'fr',
        value: 'different source',
        status: 'published',
        source_hash: 'different',
        editorial_reviewed_value: 'different review',
      },
      {
        field_name: 'description',
        language: 'it',
        value: 'stale',
        status: 'stale',
        source_hash: hashes.old,
        editorial_reviewed_value: 'old review',
      },
      {
        field_name: 'title',
        language: 'de',
        value: 'title',
        status: 'published',
        source_hash: hashes.old,
        editorial_reviewed_value: 'title',
      },
    ]);
    expect(
      (
        await db.query(
          'select field,target_lang,source_hash,status,priority from public.translation_jobs order by field,target_lang',
        )
      ).rows,
    ).toEqual([
      {
        field: 'description',
        target_lang: 'de',
        source_hash: hashes.new,
        status: 'pending',
        priority: 90,
      },
      {
        field: 'description',
        target_lang: 'it',
        source_hash: hashes.old,
        status: 'running',
        priority: 80,
      },
      {
        field: 'description',
        target_lang: 'pt',
        source_hash: hashes.new,
        status: 'pending',
        priority: 75,
      },
      {
        field: 'description',
        target_lang: 'ru',
        source_hash: hashes.old,
        status: 'done',
        priority: 70,
      },
      {
        field: 'description',
        target_lang: 'zh',
        source_hash: 'unrelated',
        status: 'pending',
        priority: 60,
      },
      {
        field: 'title',
        target_lang: 'de',
        source_hash: hashes.old,
        status: 'pending',
        priority: 50,
      },
    ]);

    // Actual wording changes invalidate and enqueue precisely as before.
    await setSource(1, 'Different confirmed festival dates.');
    expect((await get(1)).description_i18n).toEqual({});
    expect(
      (
        await db.query(
          "select count(*)::int n from public.content_translations where field_name='description' and status<>'stale'",
        )
      ).rows[0],
    ).toEqual({ n: 0 });
    expect(
      (
        await db.query(
          "select count(*)::int n from public.translation_jobs where field='description' and status='pending' and target_lang in('de','fr','it')",
        )
      ).rows[0],
    ).toEqual({ n: 3 });

    // No broad HTML normalization, entities, whitespace, human changes,
    // simultaneous translation edits or other entity/title exceptions.
    const cases = [
      [2, '<p class="copy">' + plain + '</p>', plain],
      [3, '<p><strong>' + plain + '</strong></p>', plain],
      [4, '<p>A &amp; B</p>', 'A &amp; B'],
      [5, '<p>' + plain + '</p>', plain + ' New information.'],
      [6, '<p> text </p>', ' text '],
      [7, '<p>text\nmore</p>', 'text\nmore'],
      [8, plain, wrapped],
    ] as const;
    for (const [n, before, after] of cases) {
      await insertEvent(n, before);
      await setSource(n, after);
      expect((await get(n)).description_i18n).toEqual({});
    }
    await insertEvent(9);
    await db.query('select set_config($1,$2,false)', ['request.jwt.claim.sub', id(99)]);
    await setSource(9, plain);
    expect((await get(9)).description_i18n).toEqual({});
    await db.query('select set_config($1,$2,false)', ['request.jwt.claim.sub', '']);
    await insertEvent(10);
    await db.query('update public.events set description=$2,description_i18n=$3 where id=$1', [
      id(10),
      plain,
      { de: 'different' },
    ]);
    expect((await get(10)).description_i18n).toEqual({});
    await insertEvent(11, wrapped, '<p>Festival 2027</p>');
    await db.query("update public.events set title='Festival 2027' where id=$1", [id(11)]);
    expect((await get(11)).title_i18n).toEqual({});
    await db.query('insert into public.venues values($1,$2,$3)', [id(12), wrapped, approved]);
    await db.query('update public.venues set description=$2 where id=$1', [id(12), plain]);
    expect(
      (await db.query('select description_i18n from public.venues where id=$1', [id(12)])).rows[0],
    ).toEqual({ description_i18n: {} });
  } finally {
    await db.close();
  }
}, 30000);

