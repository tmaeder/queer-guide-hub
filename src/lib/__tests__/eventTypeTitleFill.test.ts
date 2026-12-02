import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_event_type_title_corroborated\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';

describe('event type title fill', () => {
  it('exists', () => expect(file).toBeTruthy());
  it('needs the title to agree with the classifier; no match = no write', () => {
    expect(sql).toContain("when 'drag' then title ~* '\\mdrag\\M'");
    expect(sql).toContain('else false end');
  });
  it('batch capped at 300 (search trigger cost)', () => {
    expect(sql).toContain('least(coalesce(p_batch, 300), 300)');
  });
  it('stamps only rows it examined, so the cursor cannot skip rows', () => {
    expect(sql).toContain('from _batch b where e.id = b.id and not exists (select 1 from _fill f');
  });
  it('never overrides a human edit', () => {
    expect(sql).toContain("h.actor_kind = 'human' and h.changed_fields && array['event_type']");
  });
  it('is measured by the accuracy sampler', () => {
    expect(sql).toContain("('event_type_title_corroborated', 'person')");
  });
});
