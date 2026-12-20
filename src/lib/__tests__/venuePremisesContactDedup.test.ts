import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Venue dedup: same premises + shared contact + same name fingerprint.
 *
 * "Reno's Relax" / "Renos Relax Sauna" (Zurich) and "Mann-O-Mann" / "Man-O-Man Sauna"
 * (St. Gallen) sat side by side on queer.guide: same address, same phone, same category.
 * Every candidate generator keyed on the NAME, and an apostrophe ("Reno's" -> two tokens)
 * or a spelling variant ("Mann"/"Man") put both pairs out of reach. 99991797770653 adds a
 * rule that reads the address and the phone/website as well.
 *
 * Assertions run over COMMENT-STRIPPED SQL: the migration header quotes several of the
 * phrases asserted here, so an unstripped search would pass with the statement deleted.
 */

const FILE = join(
  process.cwd(),
  'supabase',
  'migrations',
  '99991797770653_venue_premises_contact_dedup.sql',
);
const sql = readFileSync(FILE, 'utf8')
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

function body(name: string): string {
  const start = sql.search(
    new RegExp(`create or replace function ${name.replace('.', '\\.')}\\s*\\(`),
  );
  expect(start, `${name} must be defined`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf('end $$;', start);
  const endSql = sql.indexOf('\n$$;', start);
  const stop = [end, endSql].filter((i) => i > start).sort((a, b) => a - b)[0];
  return sql.slice(start, stop);
}

describe('venue_premises_contact_identity', () => {
  const fn = body('api_private.venue_premises_contact_identity');

  it('requires the same city, and the same premises unless the phone agrees', () => {
    expect(fn).toMatch(/a->>'city_id' is distinct from b->>'city_id' then return false/);
    expect(fn).toMatch(
      /if not v_ph and not api_private\.same_venue_premises\(a, b\) then return false/,
    );
  });

  it('never lets house numbers, unit numbers or name digits disagree', () => {
    expect(fn).toMatch(/v_ha <> v_hb then return false/);
    expect(fn).toMatch(/v_ua <> v_ub then return false/);
    expect(fn).toMatch(
      /regexp_replace\(v_fa, '\\D', '', 'g'\) <> regexp_replace\(v_fb, '\\D', '', 'g'\) then return false/,
    );
  });

  it('vetoes a conflicting place id or phone, and a conflicting domain without a shared phone', () => {
    expect(fn).toMatch(/v_ga <> v_gb then return false/);
    expect(fn).toMatch(/v_pa <> v_pb then return false/);
    expect(fn).toMatch(/v_da <> v_db and not v_ph then return false/);
  });

  it('requires a shared contact, and a domain only counts while at most two venues carry it', () => {
    expect(fn).toMatch(/if not \(v_ph or v_dom\) then return false/);
    expect(fn).toMatch(/v_dom := v_na <= 2 and v_nb <= 2/);
  });

  it('requires the same category', () => {
    expect(fn).toMatch(/v_ca is null or v_ca is distinct from v_cb then return false/);
  });

  it('matches the name fingerprint exactly, or one edit apart only when both are >= 4 chars', () => {
    expect(fn).toMatch(/< 3 then return false/);
    expect(fn).toMatch(
      /return v_fa = v_fb\s+or \(least\(length\(v_fa\), length\(v_fb\)\) >= 4 and extensions\.levenshtein\(v_fa, v_fb\) <= 1\)/,
    );
  });
});

describe('where the rule is used', () => {
  it('makes a pair auto-eligible before the name-based refusals', () => {
    const fn = body('api_private.venue_pair_auto_eligible');
    const rule = fn.indexOf('venue_premises_contact_identity(a,b) then return true');
    const nameRefusal = fn.indexOf("dedup_despace(a->>'name')<>public.dedup_despace(b->>'name')");
    expect(rule).toBeGreaterThan(0);
    expect(nameRefusal).toBeGreaterThan(rule);
  });

  it('write guard: address-only candidates are eligible ONLY through the rule', () => {
    const fn = body('api_private.resolve_content_identity');
    expect(fn).toMatch(
      /kind='venue' and hn is not null and c\.city_id=\(d->>'city_id'\)::uuid and c\.house_number=hn/,
    );
    expect(fn).toMatch(/c\.document->>'phone_e164'=d->>'phone_e164'/);
    // same_venue_premises alone must stay gated on an identical name key.
    expect(fn).toMatch(
      /r\.name_key=norm and length\(norm\)>=4\s+and \(api_private\.same_venue_premises\(d,r\.document\)/,
    );
    expect(fn).toMatch(/or api_private\.venue_premises_contact_identity\(d,r\.document\);/);
    // the phone-conflict veto and the human-distinct memory survive the restatement
    expect(fn).toMatch(/d->>'phone_e164'<>r\.document->>'phone_e164' then eligible:=false/);
    expect(fn).toMatch(/q\.decision_kind='human_distinct'/);
  });

  it('patches the sweep with exactly-once anchors: place-id index predicate, new arm, new rung', () => {
    expect(sql).toMatch(/and nullif\(b\.document#>>'\{platform_ids,google\}',''\) is not null/);
    expect(sql).toMatch(/then 'same_premises_contact'/);
    expect(sql).toMatch(/when 'same_premises_contact' then 0\.96/);
    expect(sql).toMatch(/if v_n <> 1 then\s+raise exception/);
  });
});

describe('run_venue_premises_dedup', () => {
  const fn = body('api_private.run_venue_premises_dedup');

  it('only a human "distinct" decision blocks a pair', () => {
    expect(fn).toMatch(/q\.status = 'rejected' and q\.decision_kind = 'human_distinct'/);
  });

  it('merges through the reversible merge_venues and supersedes open queue rows', () => {
    expect(fn).toMatch(/public\.merge_venues\(v_keep, v_drop\)/);
    expect(fn).toMatch(/set status = 'superseded'/);
  });

  it('is scheduled daily and dedup_venue_batch is re-enabled with its cron', () => {
    expect(sql).toMatch(/cron\.schedule\('venue_premises_dedup', '41 17 \* \* \*'/);
    expect(sql).toMatch(/cron\.schedule\('dedup_venue_batch', '22 \* \* \* \*'/);
    expect(sql).toMatch(
      /set enabled = true, consecutive_failures = 0, lifecycle_state = 'active'\s+where slug = 'dedup_venue_batch'/,
    );
  });

  it('postconditions RAISE on the reported pairs and on the negative controls', () => {
    for (const p of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']) {
      expect(sql).toMatch(new RegExp(`raise exception '${p} failed`));
    }
  });
});
