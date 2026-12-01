import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991796153600: venue-link review cases whose event location is a
 * route, area, street, park/square or the event's own city are closed, and the
 * producers stop re-opening them. Text check over comment-stripped SQL.
 */
const MIGRATION = '99991796153600_event_no_fixed_venue';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');

const classifier = sql.slice(
  sql.indexOf('function api_private.event_location_label_kind('),
  sql.indexOf('revoke all on function api_private.event_location_label_kind'),
);
const reconciler = sql.slice(
  sql.indexOf('function api_private.reconcile_event_no_fixed_venue('),
  sql.indexOf('revoke all on function api_private.reconcile_event_no_fixed_venue'),
);

describe('event_no_fixed_venue', () => {
  it('slices are non-empty', () => {
    expect(classifier.length).toBeGreaterThan(500);
    expect(reconciler.length).toBeGreaterThan(500);
  });

  it('refuses labels that may name a real venue before any positive class', () => {
    const noun = classifier.indexOf('hotel|');
    const number = classifier.indexOf("n.v ~ '^\\d' or n.addr_head ~ '\\d'");
    const existing = classifier.indexOf('from public.venues x');
    const firstClass = classifier.indexOf("then 'route'");
    expect(noun).toBeGreaterThan(0);
    expect(number).toBeGreaterThan(0);
    expect(existing).toBeGreaterThan(0);
    expect(noun).toBeLessThan(firstClass);
    expect(number).toBeLessThan(firstClass);
    expect(existing).toBeLessThan(firstClass);
    expect(classifier).toMatch(
      /x\.duplicate_of_id is null and x\.closed_at is null\s+and x\.city_id=p_city_id/,
    );
  });

  it('own_city matches only the event city, not any city in the country', () => {
    expect(classifier).toContain('from public.cities c where c.id=p_city_id');
  });

  it('never writes venue_id in the reconciler', () => {
    expect(reconciler).not.toMatch(/update public\.events/);
    expect(reconciler).not.toMatch(/venue_id\s*=/);
  });

  it('skips manual holds and human revisions, and logs every repair', () => {
    expect(reconciler).toContain(
      "'manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'",
    );
    expect(reconciler).toContain("h.actor_kind='human'");
    expect(reconciler.match(/'event_no_fixed_venue'/g)?.length).toBe(2);
    expect(reconciler).toContain('least(coalesce(p_batch,0),300)');
    expect(reconciler).toMatch(/if p_dry_run is distinct from false then continue;end if;/);
  });

  it('patches both producers and hooks into automatic resolution', () => {
    expect(sql).toContain("('public.event_quality_findings(uuid)'::regprocedure)");
    expect(sql).toContain("('public.find_event_venue_candidates(integer,boolean)'::regprocedure)");
    expect(sql).toContain(
      'event_location_label_kind(v_event.venue_name,v_event.address,v_event.city_id,v_event.country_id) IS NOT NULL THEN CONTINUE',
    );
    expect(sql).toContain(
      "jsonb_build_object(''event_no_fixed_venue'',api_private.reconcile_event_no_fixed_venue(v_limit,p_dry_run))",
    );
    expect(sql).toMatch(
      /insert into public\.automation_accuracy_rules\(reason,verifier\) values\('event_no_fixed_venue','person'\)/,
    );
  });

  it("merges the Hamburger Mary's duplicate through the merge core into the West Hollywood row", () => {
    expect(sql).toContain('perform public._venue_merge_core(v_keep,v_drop,null)');
    expect(sql).toContain(
      "v_keep uuid:='3fcf0e80-008e-4255-97cb-e24b029ec833';v_drop uuid:='efb08345-5d66-4ae5-be71-8fb90404d37b'",
    );
  });

  it('verify block raises on each postcondition', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify.match(/raise exception 'event_no_fixed_venue P\d/g)?.length).toBe(4);
  });
});
