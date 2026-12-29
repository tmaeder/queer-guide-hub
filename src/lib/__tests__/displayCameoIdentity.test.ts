import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { cameoIdentityHeld } from '../../../supabase/functions/_shared/display-cameo-identity';
import {
  parseCameoProgramme,
  verifyCameoSessions,
  loadCameoProgramme,
} from '../../../supabase/functions/source-display-magazin/cameo-programme';
const ticket = (id: number) => `https://www.advance-ticket.ch/omniticket/kinocameo/${id}`;
const makeRow = (
  film: string,
  path: string,
  date: string,
  time: string,
  id: number,
) => `<tr class=" views-field-row" >
<td class="views-field views-field-title"><a href="/film/${path}">${film} </a> </td>
<td class="views-field views-field-screening-date"><time datetime="2027-01-03T12:15:00Z">${date}</time></td>
<td class="views-field views-field-screening-date-1"><time datetime="2027-01-03T13:15:00Z">${time}</time></td>
<td class="views-field-reservation-url__uri views-field views-field-screening-date-1"><a href="${ticket(id)}" target="_blank">Ticket</a></td></tr>`;
const rows = [
  makeRow(
    'Şerife Tavşan (Madame Şerife)',
    'serife-tavsan-madame-serife',
    'So 03.01.27',
    '13:15',
    232629,
  ),
  makeRow('Coward', 'coward', 'Fr 08.01.27', '12:15', 421388),
  makeRow('Fjord', 'fjord', 'So 10.01.27', '11:00', 902445),
  makeRow('Minotaur', 'minotaur', 'Do 14.01.27', '17:30', 334789),
  makeRow('We Are All Strangers', 'we-are-all-strangers', 'So 03.01.27', '15:45', 886754),
];
const page = (rs = rows) =>
  `<div class="view-film-screenings-all"><table>${rs.join('')}</table></div>`;
const raw = (id = 886754, day = '2027-01-03', clock = '15:45', title = 'We Are All Strangers') => ({
  id: 27017,
  title,
  kultur_art: 'kino',
  description: 'Publisher fixture',
  venue: { venue: 'Kino Cameo', city: 'Winterthur' },
  tickets: ticket(id),
  start_date: `${day} ${clock}:00`,
  source_session: { date: day, start: clock, venue: 'Kino Cameo', city: 'Winterthur' },
});
const normal = (r: Record<string, unknown>) => ({
  title: r.title,
  event_type: 'film',
  venue_name: 'Kino Cameo',
  ticket_url: r.tickets,
  start_date: new Date(`${String(r.start_date).replace(' ', 'T')}+01:00`).toISOString(),
  location: { city: 'Winterthur', timezone: 'Europe/Zurich' },
  metadata: { cameo_programme: r.cameo_programme },
});
const wrap = (r: Record<string, unknown>) => ({ data: r });
const verified = async (r = raw()) =>
  (await verifyCameoSessions([wrap(r)], async () => page()))[0].data;

it('exact official row verifies a distinct screening, not the wrong four ticket identities or uncertain data', async () => {
  expect(parseCameoProgramme(page()).size).toBe(5);
  const weeklyRows = [
    makeRow('A Happy Family', 'happy-family', 'Mo 08.02.27', '17:45', 746222),
    makeRow('Gardi Hutter – Da zero', 'gardi-hutter-da-zero', 'Mo 22.02.27', '18:00', 950220),
  ].map((r) => r.replace('class=" views-field-row"', 'class="week-top views-field-row"'));
  const weekly = parseCameoProgramme(page(weeklyRows));
  expect(weekly.get(ticket(746222))).toMatchObject({ title: 'A Happy Family', time: '17:45' });
  expect(weekly.get(ticket(950220))).toMatchObject({
    title: 'Gardi Hutter – Da zero',
    time: '18:00',
  });
  expect(parseCameoProgramme(page([weeklyRows[0].replace('week-top', 'unknown')])).size).toBe(0);

  const good = await verified();
  expect(cameoIdentityHeld('display-magazin', good, normal(good))).toBe(false);
  for (const [id, day, clock] of [
    [232629, '2027-01-03', '13:15'],
    [421388, '2027-01-08', '12:15'],
    [902445, '2027-01-10', '11:00'],
    [334789, '2027-01-14', '17:30'],
  ] as const) {
    const bad = await verified(raw(id, day, clock));
    expect(bad.cameo_programme).toHaveProperty('status', 'contradicted');
    expect(cameoIdentityHeld('display-magazin', bad, normal(bad))).toBe(true);
    expect(bad.tickets).toBe(ticket(id));
  }
  for (const html of [
    null,
    'challenge',
    page(rows.slice(0, 4)),
    page([...rows, rows[4]]),
    page([rows[4].replace('15:45</time>', 'garbage</time>')]),
  ]) {
    const missed = (await verifyCameoSessions([wrap(raw())], async () => html))[0].data;
    expect(cameoIdentityHeld('display-magazin', missed, normal(missed))).toBe(true);
  }
  const badDesc = await verified({ ...raw(), description: 'A synopsis naming Andrew Haigh' });
  expect(cameoIdentityHeld('display-magazin', badDesc, normal(badDesc))).toBe(true);
  for (const n of [
    { ...normal(good), start_date: '2027-01-03T14:45:01Z' },
    { ...normal(good), title: 'Other film' },
    { ...normal(good), ticket_url: ticket(232629) },
    { ...normal(good), metadata: {} },
  ])
    expect(cameoIdentityHeld('display-magazin', good, n)).toBe(true);
  let calls = 0;
  const unrelated = { ...raw(), venue: { venue: 'Other venue', city: 'Winterthur' } };
  expect(
    await verifyCameoSessions([wrap(unrelated)], async () => {
      calls++;
      return page();
    }),
  ).toEqual([wrap(unrelated)]);
  expect(calls).toBe(0);
  expect(cameoIdentityHeld('other-publisher', good, normal(good))).toBe(false);
  expect(
    cameoIdentityHeld('display-magazin', unrelated, {
      ...normal(unrelated),
      venue_name: 'Other venue',
    }),
  ).toBe(false);
  const load = await loadCameoProgramme((async (url, init) => {
    expect(url).toBe('https://kinocameo.ch/spielplan');
    expect(init?.redirect).toBe('error');
    return new Response(page(), { headers: { 'content-type': 'text/html' } });
  }) as typeof fetch);
  expect(load).toBe(page());
  for (const response of [
    new Response('blocked', { status: 403 }),
    new Response('x'.repeat(600000), { headers: { 'content-type': 'text/html' } }),
  ])
    expect(await loadCameoProgramme((async () => response) as typeof fetch)).toBeNull();
});
it('actual migration blocks direct commit before any mutation, machine review, stale human approvals and autonomy; normal unrelated/verified still flow', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
  create table ingestion_staging(id uuid primary key,source_name text,raw_data jsonb,normalized_data jsonb,review_status text,disposition text,reviewed_by uuid,updated_at timestamptz);
  create table ingestion_events(staging_id uuid,stage text,new_status text,actor text,payload jsonb);
  create table pipeline_explanations(key text primary key,title text not null,body text not null,what_now text,severity text not null);
  create table events(id uuid);create table admin_review_cases(id uuid,item jsonb,fingerprint text);
  create function api_private.bearadise_programme_membership_held(text,jsonb,jsonb) returns boolean language sql as $$select false$$;
  create function public.commit_event_staging_item(p_staging_id uuid,p_actor text default 'pipeline-commit') returns table(event_id uuid,action text) language plpgsql as $f$
  declare v_stage record;v_norm jsonb;begin select * into v_stage from ingestion_staging where id=p_staging_id for update;
  if v_stage.disposition='committed' then event_id:=p_staging_id; action:='noop';return next;return;end if;
  --  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);
  insert into events values(p_staging_id);event_id:=p_staging_id;action:='inserted';return next;end $f$;
  create function public.commit_event_staging_batch(p_limit integer default 50) returns table(staging_id uuid,event_id uuid,action text) language plpgsql as $f$
  declare r record;res record;begin for r in select id from ingestion_staging where true
      AND NOT api_private.bearadise_programme_membership_held(source_name,raw_data,normalized_data)
      and review_status in('auto','approved') loop select * into res from public.commit_event_staging_item(r.id,'batch');
  staging_id:=r.id;event_id:=res.event_id;action:=res.action;return next;end loop;end $f$;
  create function api_private.jev_context(p_id uuid,p_lock boolean default false) returns jsonb language plpgsql as $f$
  declare q text:='staging';c admin_review_cases;s jsonb;begin select * into c from admin_review_cases where id=p_id;
  select to_jsonb(x) into s from ingestion_staging x where id=p_id;
 if api_private.bearadise_programme_membership_held(s->>'source_name',s->'raw_data',s->'normalized_data') then return '{"existing":true}';end if;
 return '{"normal":true}';end $f$;
  create function api_private.run_review_autonomy(p_limit int,p_dry_run bool) returns bigint language sql as $f$
  select count(*) from ingestion_staging s where true
   and not api_private.bearadise_programme_membership_held(s.source_name,s.raw_data,s.normalized_data)
  $f$;
  create function api_private.review_job_reason_needs_input(p_reason text,p_attempt int,p_source text) returns boolean language sql as $f$
  select p_reason in ('city_lifecycle_requires_human_review'::text)$f$;`);
    const migration = readFileSync(
      'supabase/migrations/99991798536544_display_cameo_film_identity.sql',
      'utf8',
    );
    await db.exec(migration);
    await db.exec(migration);
    const installed = (
      await db.query<{ definition: string }>(
        "select pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure) definition",
      )
    ).rows[0].definition;
    expect(installed).toContain("--  v_norm := coalesce(v_stage.normalized_data, '{}'::jsonb);");
    expect(installed).toContain('IF api_private.display_cameo_film_identity_held');

    expect(
      (
        await db.query(
          "select severity from pipeline_explanations where key='pipeline-validate:W_DISPLAY_CAMEO_FILM_IDENTITY_REVIEW'",
        )
      ).rows,
    ).toEqual([{ severity: 'warning' }]);

    const good = await verified(),
      bad = await verified(raw(232629, '2027-01-03', '13:15'));
    const id = (i: number) => `ff000000-0000-0000-0000-${String(i).padStart(12, '0')}`;
    for (const [i, r, n, role, actor, source, disposition] of [
      [1, bad, normal(bad), 'auto', null, 'display-magazin', 'pending'],
      [2, bad, normal(bad), 'approved', id(90), 'display-magazin', 'pending'],
      [3, good, normal(good), 'auto', null, 'display-magazin', 'pending'],
      [4, bad, normal(bad), 'auto', null, 'other-publisher', 'pending'],
      [5, bad, normal(bad), 'approved', id(90), 'display-magazin', 'committed'],
      [
        6,
        good,
        { ...normal(good), start_date: '2027-01-03T14:46:00Z' },
        'auto',
        null,
        'display-magazin',
        'pending',
      ],
    ] as const) {
      await db.query('insert into ingestion_staging values($1,$2,$3,$4,$5,$6,$7,now())', [
        id(i),
        source,
        r,
        n,
        role,
        disposition,
        actor,
      ]);
      await db.query('insert into admin_review_cases values($1,$2,$3)', [id(i), {}, 'fingerprint']);
    }
    expect((await db.query('select api_private.run_review_autonomy(20,true) n')).rows[0]).toEqual({
      n: 2,
    });
    for (const i of [1, 2, 6])
      expect(
        (await db.query('select api_private.jev_context($1,false) c', [id(i)])).rows[0],
      ).toMatchObject({
        c: { blocker: 'display_cameo_film_identity_requires_review', record: null, urls: [] },
      });
    expect(
      (
        await db.query('select api_private.review_job_reason_needs_input($1,1,$2) ok', [
          'display_cameo_film_identity_requires_review',
          'display-magazin',
        ])
      ).rows[0],
    ).toEqual({ ok: true });
    for (const i of [1, 2, 6])
      expect(
        (await db.query('select action from public.commit_event_staging_item($1)', [id(i)]))
          .rows[0],
      ).toEqual({ action: 'deferred' });
    expect((await db.query('select count(*)::int n from events')).rows[0]).toEqual({ n: 0 });
    expect(
      (
        await db.query('select review_status,reviewed_by from ingestion_staging where id=$1', [
          id(2),
        ])
      ).rows[0],
    ).toEqual({ review_status: 'approved', reviewed_by: id(90) });
    expect(
      (await db.query('select review_status from ingestion_staging where id=$1', [id(1)])).rows[0],
    ).toEqual({ review_status: 'pending_review' });
    await db.query('select * from public.commit_event_staging_item($1)', [id(2)]);
    expect((await db.query('select count(*)::int n from ingestion_events')).rows[0]).toEqual({
      n: 3,
    });
    for (const i of [3, 4])
      expect(
        (await db.query('select action from public.commit_event_staging_item($1)', [id(i)]))
          .rows[0],
      ).toEqual({ action: 'inserted' });
    expect(
      (await db.query('select action from public.commit_event_staging_item($1)', [id(5)])).rows[0],
    ).toEqual({ action: 'noop' });
    expect((await db.query('select count(*)::int n from events')).rows[0]).toEqual({ n: 2 });
  } finally {
    await db.close();
  }
}, 30000);

