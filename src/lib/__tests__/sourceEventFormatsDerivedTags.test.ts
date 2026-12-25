import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798218182_source_event_formats_allow_derived_tags';
const sql = readFileSync(resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`), 'utf8');
const code = sql.replace(/^\s*--.*$/gm, '');
const section = (tag: string) => code.slice(code.indexOf(`$${tag}$`), code.lastIndexOf(`$${tag}$`));

describe(MIGRATION, () => {
  it('lets the producer-derived tags change and keeps other enrichment keys guarded', () => {
    const patch = section('patch');
    expect(patch).toContain(`d := replace(d, a1, $q$-'event_type'-'field_provenance'-'updated_at'-'tags'-'enrichment_status')$q$);`);
    expect(patch).toContain(
      `or coalesce(after_event->'enrichment_status','{}')-'tagging_v1' is distinct from coalesce(r.old_event->'enrichment_status','{}')-'tagging_v1'`,
    );
    expect(patch).toContain('execute d;');
    expect(patch).toMatch(/\/ length\(a1\) <> 2[\s\S]*?\/ length\(a2\) <> 1 then\s+raise exception/);
  });

  it('verifies both halves and raises on failure', () => {
    const verify = section('verify');
    expect(verify).toMatch(/<> 2 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/= 0 then\s+raise exception 'P2 failed/);
  });
});
