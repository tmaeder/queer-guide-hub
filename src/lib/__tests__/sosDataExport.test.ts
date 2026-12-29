// Runs the export migration in PGlite: a member gets their own SOS data and
// nothing about being someone else's contact.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const migration = readFileSync(
  resolve(
    dir,
    readdirSync(dir).find((f) => f.endsWith('_export_sos_data.sql'))!,
  ),
  'utf8',
);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ME, SAM, ALERT, OTHER_ALERT] = [1, 2, 90, 91].map(uid);

let db: PGlite;
const exported = async (user: string) =>
  (await db.query<{ r: Record<string, unknown> }>(`select api_private.export_my_data('${user}') r`))
    .rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
create role anon; create schema api_private;
create table public.venue_checkins (user_id uuid, venue text);
create table public.sos_settings (user_id uuid, audience text);
create table public.sos_trusted_contacts (user_id uuid, contact_id uuid, active boolean);
create table public.sos_alerts (id uuid, sender_id uuid, lat double precision);
create table public.sos_alert_recipients (alert_id uuid, user_id uuid);
create function api_private.export_my_data(p_user_id uuid) returns jsonb language sql as
  $$ select jsonb_build_object('venue_checkins', (select jsonb_agg(to_jsonb(x)) from public.venue_checkins x where x.user_id = p_user_id)) $$;
revoke all on function api_private.export_my_data(uuid) from public;
insert into venue_checkins values ('${ME}', 'bar');
insert into sos_settings values ('${ME}', 'chosen');
insert into sos_trusted_contacts values ('${ME}', '${SAM}', true);
insert into sos_alerts values ('${ALERT}', '${ME}', 1.5), ('${OTHER_ALERT}', '${SAM}', 9.9);
insert into sos_alert_recipients values ('${ALERT}', '${SAM}'), ('${OTHER_ALERT}', '${ME}');
`);
  await db.exec(migration);
  await db.exec(migration); // a second run must change nothing
}, 60_000);
afterAll(() => db.close());

describe('SOS data in the personal data export', () => {
  it('contains the settings, contacts and sent alerts of the member', async () => {
    expect(await exported(ME)).toEqual({
      venue_checkins: [{ user_id: ME, venue: 'bar' }],
      sos_settings: { user_id: ME, audience: 'chosen' },
      sos_contacts: [{ user_id: ME, contact_id: SAM, active: true }],
      sos_alerts: [{ id: ALERT, sender_id: ME, lat: 1.5, recipients: [SAM] }],
    });
  });

  it('does not reveal who chose the member, or the location of a received SOS', async () => {
    const sam = await exported(SAM);
    expect(sam.sos_contacts).toBeNull();
    expect(JSON.stringify(sam)).not.toContain('1.5');
    expect(JSON.stringify(await exported(ME))).not.toContain('9.9');
  });
});
