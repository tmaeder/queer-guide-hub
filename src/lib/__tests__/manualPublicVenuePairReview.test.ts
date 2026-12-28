import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798492400_manual_public_venue_pair_review.sql',
  'utf8',
);
const keep = '00000000-0000-0000-0000-000000000001',
  drop = '00000000-0000-0000-0000-000000000002',
  alias = '00000000-0000-0000-0000-000000000003';
const fixture = `
create schema api_private; create schema auth;
create role anon;create role authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create table public.user_roles(user_id uuid,role text);
create table public.venues(id uuid primary key,name text,slug text,address text,phone text,
city text,postal_code text,country_id uuid,latitude numeric,longitude numeric,category text,organization_id uuid,
review_status text,seo_indexable bool,safety_gated bool,gated_location_private bool,closure_status text,closed_at timestamptz,duplicate_of_id uuid);
create table public.venue_slug_redirects(old_slug text primary key,venue_id uuid);
create table public.venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,source_url text,payload_hash text,payload jsonb);
create table public.dedup_review_queue(id uuid primary key default gen_random_uuid(),entity_type text,keep_id uuid,drop_id uuid,source text,reason text,confidence numeric,status text,cluster jsonb);
create unique index review_pair on public.dedup_review_queue(entity_type,least(keep_id,drop_id),greatest(keep_id,drop_id)) where status='open';
create function public.haversine_m(a numeric,b numeric,c numeric,d numeric) returns numeric language sql immutable as $$select sqrt((a-c)^2+(b-d)^2)*111000$$;
-- Original entrypoint anchors; the actual merging operation is isolated in the fixture.
create function api_private.approve_dedup_review(p_id uuid,p_keep_id uuid default null)
returns jsonb language plpgsql as $f$ declare q record;v_keep uuid;v_drop uuid; begin
  select * into q from public.dedup_review_queue where id=p_id and status='open' for update;
  if not found then raise exception 'not open'; end if;
  v_keep := q.keep_id; v_drop := q.drop_id;
  update public.venues set duplicate_of_id=v_keep where id=v_drop;
  update public.dedup_review_queue set status='approved' where id=p_id;
  return jsonb_build_object('approved',true);
end $f$;
create function public.preview_dedup_review_merge(p_id uuid,p_keep_id uuid default null)
returns jsonb language plpgsql stable as $f$ declare q record;ka uuid;kb uuid; begin
  select * into q from public.dedup_review_queue where id=p_id and status='open';
  ka:=coalesce(p_keep_id,q.keep_id);
  kb := CASE WHEN ka=q.keep_id THEN q.drop_id ELSE q.keep_id END;
  return jsonb_build_object('revision',md5(ka::text||kb::text),'keep_id',ka);
end $f$;
create function api_private.approve_dedup_review_fields(p_id uuid,p_keep_id uuid,p_choices jsonb,p_revision text)
returns jsonb language plpgsql as $f$ declare q record;preview jsonb;actual_keep uuid;result jsonb; begin
  IF jsonb_typeof(p_choices) IS DISTINCT FROM 'object' OR p_choices='{}'::jsonb THEN
    RAISE EXCEPTION 'expected field choices'; END IF;
  select * into q from public.dedup_review_queue where id=p_id and status='open' for update;
  IF NOT FOUND THEN RAISE EXCEPTION 'review pair is no longer open'; END IF;
  preview:=public.preview_dedup_review_merge(p_id,p_keep_id);
  if p_revision is distinct from preview->>'revision' then raise exception 'stale preview' using errcode='PT409'; end if;
  actual_keep := (preview->>'keep_id')::uuid;
  result:=api_private.approve_dedup_review(p_id,actual_keep);
  perform set_config('app.merge_gap_skip','',true);
  return result;
end $f$;
insert into user_roles values('00000000-0000-0000-0000-000000000050','admin');
insert into venues values
('00000000-0000-0000-0000-000000000001','Poste House','poste-house','23 Cumberland Street, Liverpool','+441512364130','Liverpool','L1 6BU','00000000-0000-0000-0000-000000000010',53.40782110,-2.98674180,'bar',null,'approved',true,false,false,'open',null,null),
('00000000-0000-0000-0000-000000000002','The Poste House','the-poste-house-1','Cumberland Street 23','+44 151 236 4130','Alnwick','NE64 6EG','00000000-0000-0000-0000-000000000010',53.40782100,-2.98674200,'bar',null,'approved',true,false,false,'open',null,null),
('00000000-0000-0000-0000-000000000003','Historic alias','the-poste-house','Cumberland Street 23','+441512364130','Liverpool','L1 6BU','00000000-0000-0000-0000-000000000010',53.40782110,-2.98674180,'bar',null,'approved',true,false,false,'open',null,'00000000-0000-0000-0000-000000000001');
insert into venue_sources values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','provider','a','https://publisher.example/a','hash-a','{}');
`;

it('submits exactly one reviewed venue pair without merging; only the unchanged individual preview can approve', async () => {
  const db = new PGlite();
  try {
    await db.exec(fixture);
    await db.exec(migration);
    await db.exec(migration);
    const preview = async (k = keep, d = drop) =>
      (
        await db.query<{ value: { revision: string; existing_review_id: string | null } }>(
          'select public.admin_venue_pair_proposal_preview($1,$2) value',
          [k, d],
        )
      ).rows[0].value;
    const submit = async (revision: string, confirm = true) =>
      (
        await db.query<{ value: { review_id: string; existing: boolean } }>(
          'select public.admin_submit_venue_pair_proposal($1,$2,$3,$4,$5,$6) value',
          [
            keep,
            drop,
            revision,
            'https://publisher.example/poste-house',
            'Same public business name, street number and exact telephone. Other city erroneous.',
            confirm,
          ],
        )
      ).rows[0].value;
    await expect(preview()).rejects.toThrow('Admin only');
    await db.exec("select set_config('test.uid','00000000-0000-0000-0000-000000000050',false)");
    await expect(preview(drop, keep)).rejects.toThrow('existing aliases');
    await expect(preview(alias, drop)).rejects.toThrow('unavailable');
    await db.query("update venues set closure_status='closed' where id=$1", [drop]);
    await expect(preview()).rejects.toThrow('unavailable');
    await db.query("update venues set closure_status='open',name='Another business' where id=$1", [
      drop,
    ]);
    await expect(preview()).rejects.toThrow('identity');
    await db.query("update venues set name='The Poste House',organization_id=$2 where id=$1", [
      drop,
      alias,
    ]);
    await expect(preview()).rejects.toThrow('unavailable');
    await db.query('update venues set organization_id=null where id=$1', [drop]);
    await db.query(
      "insert into dedup_review_queue(entity_type,keep_id,drop_id,status) values('venue',$1,$2,'rejected')",
      [keep, drop],
    );
    await expect(preview()).rejects.toThrow('reviewed decision');
    await db.exec("delete from dedup_review_queue where status='rejected'");
    const initial = await preview();
    await expect(submit(initial.revision, false)).rejects.toThrow('Confirm');
    await db.query('update venues set safety_gated=true where id=$1', [drop]);
    await expect(preview()).rejects.toThrow('unavailable');
    await db.query("update venues set safety_gated=false,phone='123456789' where id=$1", [drop]);
    await expect(preview()).rejects.toThrow('identity');
    await db.query("update venues set phone='+44 151 236 4130' where id=$1", [drop]);
    await db.exec("update venue_sources set payload_hash='changed'");
    await expect(submit(initial.revision)).rejects.toThrow('changed');
    const current = await preview();
    const { review_id } = await submit(current.revision);
    expect(await submit(current.revision)).toEqual({ review_id, existing: true });
    expect(
      (
        await db.query(
          "select status,confidence,cluster->>'auto_eligible' as auto_eligible from dedup_review_queue",
        )
      ).rows,
    ).toEqual([{ status: 'open', confidence: '0', auto_eligible: 'false' }]);
    expect(
      (await db.query('select duplicate_of_id from venues where id=$1', [drop])).rows[0],
    ).toEqual({ duplicate_of_id: null });
    await expect(
      db.query('select api_private.approve_dedup_review($1)', [review_id]),
    ).rejects.toThrow('individual review');
    await expect(
      db.query('select api_private.approve_dedup_review($1,$2)', [review_id, keep]),
    ).rejects.toThrow('individual merge preview');
    await expect(
      db.query('select public.preview_dedup_review_merge($1,$2)', [review_id, drop]),
    ).rejects.toThrow('exact proposed keeper');
    const review = (
      await db.query<{ value: { revision: string } }>(
        'select public.preview_dedup_review_merge($1,$2) value',
        [review_id, keep],
      )
    ).rows[0].value;
    await expect(
      db.query('select api_private.approve_dedup_review_fields($1,$2,$3,$4)', [
        review_id,
        keep,
        {},
        'stale',
      ]),
    ).rejects.toThrow('stale preview');
    await expect(
      db.query('select api_private.approve_dedup_review_fields($1,$2,$3,$4)', [
        review_id,
        keep,
        { postal_code: drop },
        review.revision,
      ]),
    ).rejects.toThrow('canonical identity and location');
    await db.exec("update venue_sources set payload_hash='new-change'");
    await expect(
      db.query('select api_private.approve_dedup_review_fields($1,$2,$3,$4)', [
        review_id,
        keep,
        {},
        review.revision,
      ]),
    ).rejects.toThrow('stale evidence');
    await db.exec("update venue_sources set payload_hash='changed'");
    await db.query('select api_private.approve_dedup_review_fields($1,$2,$3,$4)', [
      review_id,
      keep,
      {},
      review.revision,
    ]);
    expect(
      (
        await db.query('select duplicate_of_id from venues where id in($1,$2) order by id', [
          drop,
          alias,
        ])
      ).rows,
    ).toEqual([{ duplicate_of_id: keep }, { duplicate_of_id: keep }]);
    expect((await db.query('select status from dedup_review_queue')).rows).toEqual([
      { status: 'approved' },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
