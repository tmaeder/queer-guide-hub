import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { formatEventMergeBound, formatUnattributedMergeDate } from '../eventMergeDatePreview';

it('formats recorded calendar days and actual local instants independently of the operator timezone', () => {
  const originalZone = process.env.TZ;
  try {
    for (const viewer of ['Europe/Zurich', 'America/Los_Angeles', 'America/New_York']) {
      process.env.TZ = viewer;
      const la = {
        start_date: '2027-02-25T00:00:00Z',
        end_date: '2027-02-26T00:00:00Z',
        timezone: 'America/Los_Angeles',
      };
      const ny = {
        start_date: '2027-06-13T00:00:00Z',
        end_date: '2027-06-14T00:00:00Z',
        timezone: 'America/New_York',
      };
      expect(formatEventMergeBound(la, 'start_date')).toBe('Feb 25, 2027 • All Day');
      expect(formatEventMergeBound(ny, 'start_date')).toBe('Jun 13, 2027 • All Day');
      expect(formatEventMergeBound(la, 'end_date')).toBe('Feb 26, 2027 • All Day');
      expect(
        formatEventMergeBound(
          { ...la, field_provenance: { start_date: { precision: 'minute' } } },
          'start_date',
        ),
      ).toBe('Feb 24, 2027 • 4:00 PM PST');
      expect(
        formatEventMergeBound(
          {
            ...ny,
            field_provenance: {
              start_date: { precision: 'day' },
              end_date: { precision: 'minute' },
            },
          },
          'end_date',
        ),
      ).toBe('Jun 13, 2027 • 8:00 PM EDT');
      expect(
        formatEventMergeBound(
          {
            ...la,
            timezone: 'Europe/Zurich',
            field_provenance: { start_date: { precision: 'datetime' } },
          },
          'start_date',
        ),
      ).toBe('Feb 25, 2027 • 1:00 AM GMT+1');
      expect(
        formatEventMergeBound(
          {
            ...la,
            field_provenance: { start_date: { precision: 'date', time_status: 'pending' } },
          },
          'start_date',
        ),
      ).toBe('Feb 25, 2027 • Time pending');
      expect(
        formatEventMergeBound(
          {
            ...la,
            timezone: 'Not/AZone',
            field_provenance: { start_date: { precision: 'minute' } },
          },
          'start_date',
        ),
      ).toBe('Feb 25, 2027 • 12:00 AM UTC');
      expect(
        formatEventMergeBound(
          { ...la, timezone: null, field_provenance: { start_date: { precision: 'minute' } } },
          'start_date',
        ),
      ).toBe('Feb 25, 2027 • 12:00 AM UTC');
      expect(
        formatEventMergeBound(
          {
            ...la,
            start_date: '2027-02-25T19:30:00',
            field_provenance: { start_date: { precision: 'minute' } },
          },
          'start_date',
        ),
      ).toBe('2027-02-25T19:30:00 (timezone unavailable)');
      expect(formatUnattributedMergeDate(la.start_date)).toBe(
        '2027-02-25T00:00:00.000Z (source precision unavailable)',
      );
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

it('actual preview projection exposes only allowlisted date precision markers, with identical revision/choices/guards and ACL', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create schema api_private;
  create table events(id uuid primary key,title text,slug text,status text,start_date timestamptz,end_date timestamptz,timezone text,city text,field_provenance jsonb);
  create function api_private.assert_merge_admin() returns void language plpgsql security definer set search_path='' as $f$begin
    if current_setting('t.admin',true) is distinct from 'yes' then raise exception 'admin only' using errcode='42501';end if;end $f$;
  create function public.admin_event_merge_preview(p_keep_id uuid,p_drop_ids uuid[]) returns jsonb language plpgsql stable security definer set search_path='' as $f$
  declare item record;row_data jsonb;records jsonb:='[]';fingerprint text:='';picked jsonb;
  begin perform api_private.assert_merge_admin();
  for item in select e.id,to_jsonb(e) as data from public.events e where e.id=p_keep_id or e.id=any(p_drop_ids) order by e.id loop
    row_data:=item.data;fingerprint:=fingerprint||row_data::text;
    picked:=jsonb_build_object('start_date',row_data->'start_date','end_date',row_data->'end_date','timezone',row_data->'timezone');
    records := records || jsonb_build_object(
      'id', item.id, 'title', row_data->'title', 'slug', row_data->'slug', 'status', row_data->'status',
      'start_date', row_data->'start_date', 'timezone', row_data->'timezone', 'city', row_data->'city',
      'values',picked);
  end loop;
  return jsonb_build_object('records',records,'revision',md5(fingerprint),'automatic',jsonb_build_object('start_date','unmodified'),
    'warnings',jsonb_build_array(jsonb_build_object('code','start')),'blockers',jsonb_build_array(jsonb_build_object('code','visibility')));
  end $f$;
  revoke all on function public.admin_event_merge_preview(uuid,uuid[]) from public,anon;
  grant execute on function public.admin_event_merge_preview(uuid,uuid[]) to authenticated;`);
    const a = 'ff000000-0000-0000-0000-000000000001',
      b = 'ff000000-0000-0000-0000-000000000002';
    await db.query('insert into events values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      a,
      'A',
      'a',
      'active',
      '2027-02-25T00:00:00Z',
      '2027-02-26T00:00:00Z',
      'America/Los_Angeles',
      'LA',
      {
        start_date: { precision: 'day', time_status: 'pending', receipt: 'sensitive fixture' },
        end_date: { precision: 'minute', source: 'private fixture' },
        other: { note: 'do not return' },
      },
    ]);
    await db.query('insert into events values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      b,
      'B',
      'b',
      'active',
      '2027-06-13T00:00:00Z',
      null,
      'America/New_York',
      'NY',
      {
        start_date: {
          precision: 'unrecognised',
          time_status: 'unexpected',
          receipt: 'sensitive fixture',
        },
      },
    ]);
    const read = () =>
      db.query<{ p: Record<string, unknown> }>('select public.admin_event_merge_preview($1,$2) p', [
        a,
        [b],
      ]);
    await db.exec("select set_config('t.admin','yes',false);set role authenticated");
    const before = (await read()).rows[0].p;
    await db.exec('reset role');
    await db.exec(
      readFileSync(
        'supabase/migrations/99991798536548_event_merge_preview_date_precision.sql',
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        'supabase/migrations/99991798536548_event_merge_preview_date_precision.sql',
        'utf8',
      ),
    );
    await db.exec('set role authenticated');
    const after = (await read()).rows[0].p;
    expect(after.revision).toEqual(before.revision);
    expect(after.automatic).toEqual(before.automatic);
    expect(after.warnings).toEqual(before.warnings);
    expect(after.blockers).toEqual(before.blockers);
    const records = after.records as Record<string, unknown>[];
    expect(records[0].field_provenance).toEqual({
      start_date: { precision: 'day', time_status: 'pending' },
      end_date: { precision: 'minute' },
    });
    expect(records[1].field_provenance).toEqual({ start_date: {}, end_date: {} });
    expect(records[0].values).toEqual((before.records as Record<string, unknown>[])[0].values);
    expect(JSON.stringify(after)).not.toContain('sensitive fixture');
    expect(JSON.stringify(after)).not.toContain('private fixture');
    await db.exec("select set_config('t.admin','no',false)");
    await expect(read()).rejects.toThrow(/admin only/);
    await db.exec('reset role;set role anon');
    await expect(read()).rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
}, 30000);

