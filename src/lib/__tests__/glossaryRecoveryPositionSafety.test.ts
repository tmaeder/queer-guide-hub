import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(resolve(process.cwd(), 'supabase/migrations/99991798460400_glossary_recovery_position_safety.sql'), 'utf8');

it('replaces only the matched, unreviewed snapshot and keeps evidence unverified', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.unified_tags (
        id uuid primary key, slug text, status text default 'active',
        short_description text, description text, long_description text,
        source_reviewed_at timestamptz, source_review_status text default 'complete',
        human_reviewed boolean default true, seo_indexable boolean default true
      );
      create table public.tag_sources (
        tag_id uuid, source_type text, source_url text, claim_summary text,
        claim_passages text[], is_public boolean, fetched_at timestamptz,
        verified_at timestamptz
      );
    `);
    // Synthetic surrounding text avoids importing substance descriptions into
    // the test. Substitute only the captured hashes, preserving real SQL,
    // IDs, exact old/new phrases and all other integrity gates.
    const cases = [{"id":"75470d64-f266-46c1-9f99-443503ecffdb","slug":"2m2b","h":"60c41f614a15efa43c43f72bedfa6999","sentence":" If someone cannot be woken or is breathing slowly, put them in the recovery position and call emergency help.","mode":"match"},{"id":"45c532dd-bfe4-4e13-a19c-0a8c21a7ecbf","slug":"3-ho-pce","h":"5dc097dfff13b93571dde299c271c699","sentence":" If someone is unresponsive, put them in the recovery position and call emergency help.","mode":"stale"},{"id":"9907f9b4-73cd-42c9-a235-1284d7fe205a","slug":"3-ho-pcp","h":"e423f70abf26552f30a943733d3e7e0d","sentence":" If someone is unresponsive, put them in the recovery position and call emergency help.","mode":"verified"},{"id":"e8a678c3-71dd-440f-8211-22a176bef7f0","slug":"3-meo-pce","h":"e200442ef364076148f77b0c4494bd44","sentence":" If someone is unresponsive, put them in the recovery position and call emergency help.","mode":"reviewed"},{"id":"8dcb9f5b-99b5-4977-8f4e-e392d185d270","slug":"ethylmorphine","h":"3ad9de9de988bc1c453e8348e5fff01e","sentence":" Signs of overdose are pinpoint pupils, slow or stopped breathing, blue lips and no response; call emergency services, give naloxone if you have it and put the person in the recovery position.","mode":"opioid"}];
    let fixtureMigration = migration;
    for (const c of cases) {
      const before = 'Unchanged introduction.' + c.sentence + ' Unchanged ending.';
      const h = createHash('md5').update('short|description|' + before).digest('hex');
      fixtureMigration = fixtureMigration.replace(c.h, h);
      await db.query(`insert into public.unified_tags
        (id, slug, short_description, description, long_description, source_reviewed_at)
        values ($1, $2, 'short', 'description', $3, $4)`,
        [c.id, c.slug, c.mode === 'stale' ? before + ' New reviewer text.' : before,
         c.mode === 'reviewed' ? '2026-12-28T00:00:00Z' : null]);
      await db.query(`insert into public.tag_sources (tag_id, source_type, source_url, verified_at)
        values ($1, 'editorial:knowdrugs-2026-12-25', 'https://example.test/factsheet', $2)`,
        [c.id, c.mode === 'verified' ? '2026-12-28T00:00:00Z' : null]);
    }
    const before = (await db.query<Record<string, unknown>>('select * from public.unified_tags order by slug')).rows;
    await db.exec(fixtureMigration);
    const after = (await db.query<Record<string, unknown>>('select * from public.unified_tags order by slug')).rows;
    for (const c of cases) {
      const old = before.find((r) => r['id'] === c.id);
      const actual = after.find((r) => r['id'] === c.id);
      if (c.mode !== 'match' && c.mode !== 'opioid') {
        expect(actual).toEqual(old);
      } else {
        const changed = String(actual?.['long_description']);
        expect(changed).toContain('Unchanged introduction.');
        expect(changed).toContain('Unchanged ending.');
        expect(changed).not.toContain(c.sentence);
        expect(changed).toContain('unresponsive and breathing normally');
        expect(changed).toContain('not breathing normally (including gasping), start CPR');
        if (c.mode === 'opioid') expect(changed).toContain('naloxone if available without interrupting or delaying CPR');
        expect({ ...actual, long_description: old?.['long_description'] }).toEqual(old);
      }
    }
    const evidence = (await db.query<Record<string, unknown>>("select * from public.tag_sources where source_type = 'editorial:medical'")).rows;
    expect(evidence).toHaveLength(5);
    expect(evidence.every(r => r['verified_at'] === null && r['is_public'] === false)).toBe(true);
    await db.exec(fixtureMigration);
    expect((await db.query<Record<string, unknown>>('select * from public.unified_tags order by slug')).rows).toEqual(after);
    expect((await db.query<Record<string, unknown>>("select * from public.tag_sources where source_type = 'editorial:medical'")).rows).toEqual(evidence);
  } finally {
    await db.close();
  }
}, 30_000);
