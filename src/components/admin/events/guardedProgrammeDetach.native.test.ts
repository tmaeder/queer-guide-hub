// @vitest-environment jsdom
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { it } from 'vitest';

interface FixtureRow {
  id: string;
  updated_at: Date;
  parent_event_id: string | null;
  programme_size: number | null;
  field_provenance: {
    unrelated: number;
    parent_event_id: { at: string; value: string | null; source: string };
  };
}

// Isolated copy of the two deployed relationship triggers. Synthetic RLS represents
// the existing staff/ordinary distinction; no production data or grants are used.
it('atomically guards the relationship against stale, ABA, or ineligible snapshots and updates only the derived parent count', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create table events(id uuid primary key,parent_event_id uuid,duplicate_of_id uuid,updated_at timestamptz,is_public boolean,seo_indexable boolean,safety_gated boolean,gated_location_private boolean,age_restriction text,review_status text,field_provenance jsonb,programme_size int, description text, status text);\ncreate function events_programme_link_provenance() returns trigger language plpgsql set search_path to public,pg_temp as $$\nbegin\n if tg_op='UPDATE' and new.parent_event_id is not distinct from old.parent_event_id then return new; end if;\n if tg_op='INSERT' and new.parent_event_id is null then return new; end if;\n new.field_provenance:=coalesce(new.field_provenance,'{}'::jsonb)||jsonb_build_object('parent_event_id',jsonb_build_object('source',coalesce(nullif(current_setting('app.programme_link_source',true),''),'manual'),'value',new.parent_event_id,'at',now()));\n return new;\nend;$$;\ncreate function events_programme_size_sync() returns trigger language plpgsql security definer set search_path to public,pg_temp as $$\ndeclare v_ids uuid[];\nbegin\n if tg_op='INSERT' then v_ids:=array[new.parent_event_id];\n elsif tg_op='DELETE' then v_ids:=array[old.parent_event_id];\n else v_ids:=array[old.parent_event_id,new.parent_event_id]; end if;\n update public.events p set programme_size=k.n from (select u.id,nullif((select count(*)::integer from public.events c where c.parent_event_id=u.id and c.duplicate_of_id is null),0) as n from unnest(v_ids) as u(id) where u.id is not null) k where p.id=k.id and p.programme_size is distinct from k.n;\n return null;\nend;$$;\ncreate trigger trg_events_programme_link_provenance before insert or update of parent_event_id on events for each row execute function events_programme_link_provenance();\ncreate trigger trg_events_programme_size after insert or delete or update of parent_event_id,duplicate_of_id on events for each row execute function events_programme_size_sync();\ncreate role staff;create role ordinary;\nalter table events enable row level security; grant select,update on events to staff,ordinary;\ncreate policy read_all on events for select using(true);create policy staff_update on events for update to staff using(true) with check(true);\n",
    );
    const ids = [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    ];
    const [child, parent, sibling, other] = ids;
    for (const id of ids)
      await db.query(
        "insert into events values($1,null,null,'2026-12-31 07:20:25Z',true,true,false,false,null,'approved','{\"unrelated\":1}',null,'unchanged','active')",
        [id],
      );
    await db.query('update events set parent_event_id=$1 where id in ($2,$3)', [
      parent,
      child,
      sibling,
    ]);
    let before = (await db.query<FixtureRow>('select * from events order by id')).rows;
    let snap = before[0]!;
    const revision = snap.field_provenance.parent_event_id.at;
    const cas =
      "update events set parent_event_id=null where id=$1 and parent_event_id=$2 and updated_at=$3 and field_provenance->'parent_event_id'->>'at'=$4 and field_provenance->'parent_event_id'->>'value'=$2::text and field_provenance->'parent_event_id'->>'source'='manual' and is_public=true and seo_indexable=true and safety_gated=false and gated_location_private=false and duplicate_of_id is null and age_restriction is null and review_status='approved' returning id,parent_event_id";
    const params = [child, parent, snap.updated_at, revision];
    await db.exec('set role ordinary');
    assert.equal((await db.query(cas, params)).rows.length, 0);
    await db.exec('reset role; set role staff');
    assert.equal((await db.query(cas, [child, other, snap.updated_at, revision])).rows.length, 0);
    assert.equal((await db.query(cas, [child, parent, snap.updated_at, 'wrong'])).rows.length, 0);
    await db.exec('reset role');
    await db.query('update events set parent_event_id=$1 where id=$2', [other, child]);
    await new Promise((r) => setTimeout(r, 10));
    await db.query('update events set parent_event_id=$1 where id=$2', [parent, child]);
    await db.exec('set role staff');
    assert.equal((await db.query(cas, params)).rows.length, 0);
    await db.exec('reset role');
    before = (await db.query<FixtureRow>('select * from events order by id')).rows;
    snap = before[0]!;
    const fresh = [child, parent, snap.updated_at, snap.field_provenance.parent_event_id.at];
    await db.query('update events set safety_gated=true where id=$1', [child]);
    await db.exec('set role staff');
    assert.equal((await db.query(cas, fresh)).rows.length, 0);
    await db.exec('reset role');
    await db.query('update events set safety_gated=false where id=$1', [child]);
    await db.exec('set role staff');
    assert.equal((await db.query(cas, fresh)).rows.length, 1);
    assert.equal((await db.query(cas, fresh)).rows.length, 0);
    await db.exec('reset role');
    const after = (await db.query<FixtureRow>('select * from events order by id')).rows;
    assert.equal(after[0]!.parent_event_id, null);
    assert.equal(after[0]!.field_provenance.parent_event_id.value, null);
    assert.equal(after[0]!.field_provenance.parent_event_id.source, 'manual');
    assert.equal(after[0]!.field_provenance.unrelated, 1);
    assert.equal(after[1]!.programme_size, 1);
    assert.deepEqual(
      {
        ...after[0],
        parent_event_id: before[0]!.parent_event_id,
        field_provenance: before[0]!.field_provenance,
      },
      before[0],
    );
    assert.deepEqual({ ...after[1], programme_size: before[1]!.programme_size }, before[1]);
    assert.deepEqual(after.slice(2), before.slice(2));
  } finally {
    await db.close();
  }
}, 20000);
