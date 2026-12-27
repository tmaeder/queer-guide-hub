import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(__dirname, '../../../supabase/migrations', name), 'utf8').replace(
    /^\s*--.*$/gm,
    '',
  );
const market = read('99991798362783_marketplace_book_facts_and_refresh.sql');
const dates = read('99991798363196_outxout_local_dates.sql');
const places = read('99991798362784_display_events_swiss_places.sql');

describe('marketplace refresh', () => {
  it('fills book facts through the gap merge, which never replaces a value', () => {
    expect(market).toContain("'contact_phone','publisher','book_format','book_language']");
    expect(market).not.toMatch(/set\s+publisher\s*=/i);
    expect(market).toContain("~ '^[a-z]{2}$'");
  });

  it('skips a listing another job has locked instead of waiting for it', () => {
    expect(market).toMatch(
      /select l\.id from public\.marketplace_listings l[^;]+for update skip locked/,
    );
  });

  it('overrules a verdict only for a text-less copy of a live, relevant listing', () => {
    const arm = market.slice(market.indexOf("s.dedup_status = 'duplicate'"));
    expect(arm).toMatch(/btrim\(s\.normalized_data->>'description'\), ''\) is null/);
    expect(arm).toMatch(
      /l\.source_entity_id = s\.source_entity_id\s+and l\.status = 'active' and l\.lgbti_relevance_score >= 0\.5/,
    );
  });
});

describe('Out x Out local dates', () => {
  it('changes the generated sentence only and stops when done', () => {
    expect(dates).toContain(
      "'^.+ takes place( in .+)? on ' || w.utc_day || '\\. See the organiser for programme details\\.$'",
    );
    expect(dates).toContain(
      "coalesce(e.field_provenance#>>'{description,actor_kind}', '') <> 'human'",
    );
    expect(dates).toContain('for update of e skip locked');
    expect(dates).toMatch(/if v_n = 0 then[\s\S]+enabled = false[\s\S]+cron\.unschedule/);
  });
});

describe('DISPLAY places', () => {
  it('uses the postcode table of the importer and merges only the same event', () => {
    const ts = readFileSync(
      join(__dirname, '../../../supabase/functions/source-display-magazin/place.ts'),
      'utf8',
    );
    const table = JSON.parse(places.match(/c_postal constant jsonb := '([^']+)'/)![1]) as Record<
      string,
      string
    >;
    const code = Object.fromEntries(
      [
        ...ts
          .slice(ts.indexOf('const POSTCODES'), ts.indexOf('export const placeKey'))
          .matchAll(/(?:'([^']+)'|([\p{L}]+)): \['(\d{2})'\]/gu),
      ].map((m) => [m[1] ?? m[2], m[3]]),
    );
    expect(table).toEqual(code);
    expect(places).toMatch(
      /k\.start_date = r\.start_date[\s\S]+dedup_despace\(k\.title\) = public\.dedup_despace\(r\.title\)[\s\S]+k\.venue_name/,
    );
    expect(places).toContain('if cardinality(v_keep) = 1 then');
  });

  it('lets a re-read row drop the verdict made before it had any text, but not a later one', () => {
    const patch = read('99991798366723_marketplace_reread_text_supersedes_old_verdict.sql');
    expect(patch).toContain(
      "s.raw_data->>'reader_version' = '2' and s.classification_result->>'classified_at' < '2026-12-27'",
    );
    expect(patch).toMatch(/is null\s+or \(s\.raw_data/);
  });
});
