import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const previous = read('supabase/migrations/99991797970906_org_cover_photo_backfill.sql');
const patch = read('supabase/migrations/99991798464601_org_cover_reuse_permission.sql');
const worker = read('supabase/functions/org-imagery/index.ts');

it('refuses website-only provenance before a public mirror or proposal is written', () => {
  const gate = worker.indexOf("if (c.source === 'venue_website') {");
  expect(gate).toBeGreaterThan(0);
  expect(worker.slice(gate, worker.indexOf('if (dryRun)', gate))).toContain(
    "refuse(o, 'reuse_permission_unverified', c.url)",
  );
  expect(worker.indexOf('await mirrorBytes', gate)).toBeGreaterThan(gate);
  expect(worker.indexOf('await registerAsset', gate)).toBeGreaterThan(gate);
  expect(worker.indexOf(".from('entity_review_queue').insert", gate)).toBeGreaterThan(gate);
});

it('patches the actual org_cover write arm and rejects hidden or relabelled website provenance', async () => {
  const db = new PGlite();
  const org = '11111111-1111-4111-8111-111111111111';
  const website = '22222222-2222-4222-8222-222222222222';
  const licensed = '33333333-3333-4333-8333-333333333333';
  try {
    const oldArm = previous.slice(
      previous.indexOf("when 'org_cover' then"),
      previous.indexOf('$arm$;'),
    );
    await db.exec(`
      create table public.review_field_registry (field text, apply_mode text);
      create table public.organizations (
        id uuid primary key, safety_gated boolean default false, duplicate_of_id uuid,
        primary_venue_id uuid, roles text[], cover_image_url text
      );
      create table public.image_assets (id uuid primary key, source text, license text);
      create table public.image_asset_links (
        asset_id uuid, entity_type text, entity_id uuid, role text,
        primary key(asset_id,entity_type,entity_id,role)
      );
      create function public._apply_review_value(p_reg public.review_field_registry, p_entity_id uuid, p_proposed jsonb)
      returns void language plpgsql as $function$
      declare v_val jsonb;
      begin
        case p_reg.apply_mode
        ${oldArm}
        else raise exception 'unsupported apply mode';
        end case;
      end
      $function$;
    `);
    await db.query('insert into public.organizations(id) values ($1)', [org]);
    await db.query('insert into public.image_assets values ($1, $2, $3), ($4, $5, $6)', [
      website,
      'venue_website',
      "Photo from the organisation's website",
      licensed,
      'wikimedia',
      'CC BY-SA 4.0',
    ]);
    await db.exec(patch);
    await db.exec(patch); // idempotent
    const apply = (proposal: Record<string, unknown>) =>
      db.query(
        "select public._apply_review_value(row('cover_photo','org_cover')::public.review_field_registry,$1,$2::jsonb)",
        [org, JSON.stringify(proposal)],
      );
    const url = 'https://example.test/cover.jpg';
    const invalid = [
      { url, source: 'venue_website', license: 'CC BY 4.0', asset_id: licensed },
      { url, source: 'wikimedia', license: "Photo from the organisation's website" },
      { url, source: 'wikimedia', license: 'CC BY-SA 4.0', asset_id: website },
    ];
    for (const item of invalid) {
      await expect(apply(item)).rejects.toThrow(
        'Organization cover reuse permission is unverified',
      );
      expect((await db.query('select cover_image_url from public.organizations')).rows).toEqual([
        { cover_image_url: null },
      ]);
      expect((await db.query('select * from public.image_asset_links')).rows).toEqual([]);
    }
    // The new gate does not replace other safety checks or approve anything
    // automatically. Existing explicitly licensed human-review path still works.
    await db.query('update public.organizations set safety_gated=true where id=$1', [org]);
    const allowed = { url, source: 'wikimedia', license: 'CC BY-SA 4.0', asset_id: licensed };
    await expect(apply(allowed)).rejects.toThrow('may not carry a cover photo');
    await db.query('update public.organizations set safety_gated=false where id=$1', [org]);
    await apply(allowed);
    expect((await db.query('select cover_image_url from public.organizations')).rows).toEqual([
      { cover_image_url: url },
    ]);
    expect(
      (await db.query('select asset_id, entity_type from public.image_asset_links')).rows,
    ).toEqual([{ asset_id: licensed, entity_type: 'organization' }]);
  } finally {
    await db.close();
  }
}, 30_000);
