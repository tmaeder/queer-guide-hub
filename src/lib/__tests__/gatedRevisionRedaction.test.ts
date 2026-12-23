import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = [
  '99991798048347_redact_gated_content_revisions.sql',
  '99991798050927_redact_gated_revision_payload_once.sql',
].map((name) => readFileSync(resolve('supabase/migrations', name), 'utf8')).join('\n');

describe('gated revision location redaction', () => {
  it('redacts both sides before history is stored or repaired', () => {
    expect(migration).toMatch(/before insert or update of before,after on public\.content_revisions/i);
    expect(migration).toContain('new.before:=api_private.redact_gated_revision_payload(new.before)');
    expect(migration).toContain('new.after:=api_private.redact_gated_revision_payload(new.after)');
    expect(migration).toContain("cleaned.value - array['city_raw','lat_f','lng_f']");
    expect(migration).toContain('api_private.strip_gated_location_metadata');
  });

  it('covers existing gated entities and deleted historical gated entities', () => {
    expect(migration).toContain("new.source_table not in ('events','venues','organizations')");
    expect(migration).toContain('select safety_gated from public.%I where id=$1');
    expect(migration).toContain("gated is true or new.before->>'safety_gated'='true' or new.after->>'safety_gated'='true'");
    expect(migration).toContain("jsonb_object_agg(key,'null'::jsonb)");
  });

  it('restricts callable functions and fixes the security definer search path', () => {
    expect(migration).toMatch(/security definer\s+set search_path=''/i);
    expect(migration).toContain('from public,anon,authenticated');
  });
});
