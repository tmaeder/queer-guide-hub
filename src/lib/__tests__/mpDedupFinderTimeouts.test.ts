import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797150362_mp_dedup_finder_timeouts and the matching change in
// pipeline-deduplicate: find_marketplace_duplicate_candidates timed out
// (~9.4 s against PostgREST's 8 s) and a failed search was still classified.
const ROOT = join(__dirname, '../../..');
const DIR = join(ROOT, 'supabase/migrations');
const file = readdirSync(DIR).find((f) => f.endsWith('_mp_dedup_finder_timeouts.sql'));
const sql = file
  ? readFileSync(join(DIR, file), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
  : '';
const block = (tag: string) => sql.slice(sql.indexOf(`do $${tag}$`), sql.indexOf(`$${tag}$;`));

const fn = readFileSync(join(ROOT, 'supabase/functions/pipeline-deduplicate/index.ts'), 'utf8');

describe('mp_dedup_finder_timeouts migration', () => {
  it('exists', () => {
    expect(file).toBeDefined();
  });

  it('indexes external_url', () => {
    expect(block('idx')).toMatch(
      /create index if not exists marketplace_listings_external_url_idx\s+on public\.marketplace_listings \(external_url\);/,
    );
  });

  it('puts the trigram operator in front of the domain_title similarity check', () => {
    const patch = block('patch');
    expect(patch).toContain(
      "E'      WHERE m.merchant_domain = p_merchant_domain\\n        AND m.title_normalized OPERATOR(extensions.%) v_title_norm\\n        AND extensions.similarity(m.title_normalized, v_title_norm) >= 0.70\\n'",
    );
    expect(patch).toContain("set_config(''pg_trgm.similarity_threshold'', ''0.69'', true)");
    expect(patch).toMatch(/if v_count <> 1 then\s+raise exception/);
  });

  it('drops the hourly backstop batch to 40 in every copy of the command', () => {
    const batch = block('batch');
    expect(batch).toContain("jsonb_set(action, '{command}'");
    expect(batch).toContain("'{ingestion_queue_original,command}'");
    expect(batch).toContain("'{ingestion_queue_original,action,command}'");
    expect(batch.match(/'"batch_size":100', '"batch_size":40'/g)?.length).toBe(3);
  });

  it('verifies the live state', () => {
    const verify = block('verify');
    expect(verify).toContain("to_regclass('public.marketplace_listings_external_url_idx') is null");
    expect(verify).toMatch(/still drains 100 items/);
    expect(verify).toContain('OPERATOR(extensions.%) v_title_norm');
  });
});

describe('pipeline-deduplicate deterministic search failure', () => {
  it('leaves the item pending instead of classifying it', () => {
    expect(fn).toMatch(
      /else if \(r\.error\) \{[^}]*console\.error\(`dedup-\$\{effType\} \$\{item\.id\}:`, r\.error\.message\)\s+hardFailures\+\+\s+continue\s+\}/,
    );
  });
});
