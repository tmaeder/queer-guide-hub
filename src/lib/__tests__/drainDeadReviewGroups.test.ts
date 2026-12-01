import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796154065_drain_dead_review_groups.sql'),
  'utf8',
);
const code = sql
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const fn = code.slice(
  code.indexOf('create function api_private.reconcile_dead_review_groups'),
  code.indexOf('end $fn$'),
);

describe('drain dead review groups migration', () => {
  it('the translation detector also accepts the translation stamp, patched exactly once', () => {
    expect(code).toContain("(length(d)-length(replace(d,a,'')))/length(a)<>1");
    expect(code).toMatch(
      /AND \(COALESCE\(\(\(f\.field_provenance -> 'description_i18n'::text\) ->> 'source_hash'::text\)/,
    );
  });

  it('stamps source_hash only when every live locale is verified', () => {
    expect(fn).toMatch(
      /case when cardinality\(r\.unverified\)=0 then jsonb_build_object\('source_hash',r\.h\)/,
    );
    expect(fn).toContain('description_i18n=c.description_i18n-r.stale');
    // a locale is fresh only when made from the current text AND it is the live value
    expect(fn).toContain('a.src=c.description and a.val=c.description_i18n->>k.loc');
  });

  it('city findings close with the image rule of city_quality_profile', () => {
    expect(fn).toContain("nullif(btrim(c.curated_image_url),'') is not null");
    expect(fn).toMatch(/not coalesce\(c\.image_flagged,false\) and not exists/);
    expect(fn).toContain("ia.is_flagged or ia.status in ('flagged','deleted')");
  });

  it('business linkage passes only on the detector rule and is audited', () => {
    expect(fn).toContain('b.organization_id is not null');
    expect(fn).toContain(
      'exists(select 1 from public.venues v where v.organization_id=o.id and v.duplicate_of_id is null)',
    );
    expect(fn).toContain('insert into public.business_brand_quality_events');
    expect(fn).toContain('public.reconcile_superseded_business_findings(v_limit,v_dry)');
  });

  it('foursquare requests close only when moot or independently verified', () => {
    expect(fn).toContain("lower(v.verification_source) not in ('foursquare','foursquare_os')");
    expect(fn).toMatch(/v\.duplicate_of_id is not null or v\.closed_at is not null/);
  });

  it('venue-kind is not decided by this job', () => {
    expect(fn).not.toMatch(/nonvenue_candidate|venue-kind/);
  });

  it('every write is skipped in dry run and every closure is logged', () => {
    expect((fn.match(/if v_dry then continue; end if;/g) ?? []).length).toBe(4);
    expect((fn.match(/insert into public\.admin_review_repairs/g) ?? []).length).toBe(3);
  });

  it('is wired into automatic resolution with an exactly-once anchor and stays internal', () => {
    expect(code).toContain(
      "execute replace(definition,anchor,'jsonb_build_object(''dead_review_groups'',api_private.reconcile_dead_review_groups(v_limit,p_dry_run)) || '||anchor);",
    );
    expect(code).toContain('from public,anon,authenticated');
    expect(fn).toContain(
      "if auth.uid() is not null then raise exception 'Internal actor required';end if;",
    );
  });
});
