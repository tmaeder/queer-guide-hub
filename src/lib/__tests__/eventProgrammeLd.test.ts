import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { programmeLd } from '@/lib/eventProgrammeLd';

const CRAWLER = readFileSync(join(process.cwd(), 'functions/_lib/detail.ts'), 'utf8');

// PostgREST embeds relation selects in parentheses. Commas inside an embedded
// relation do not delimit columns of the event row supplied to the emitter.
function topLevelSelectColumns(select: string): string[] {
  const columns: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < select.length; i++) {
    if (select[i] === '(') depth++;
    if (select[i] === ')') depth--;
    if (select[i] === ',' && depth === 0) {
      columns.push(select.slice(start, i).trim());
      start = i + 1;
    }
  }
  columns.push(select.slice(start).trim());
  return columns;
}

const umbrella = { id: 'u1', slug: 'lila-queer-festival', title: 'lila Queer Festival' };
const child = (
  over: Partial<{
    id: string;
    slug: string | null;
    title: string;
    start_date: string;
    date_precision: 'day' | 'datetime';
  }> = {},
) => ({
  id: 'c1',
  slug: 'lila-donnerstag',
  title: 'lila. 26 — Donnerstag',
  start_date: '2026-09-10T18:00:00Z',
  ...over,
});

describe('programmeLd', () => {
  it('declares subEvent on the umbrella', () => {
    const ld = programmeLd('u1', umbrella, [child()]);
    expect(ld.superEvent).toBeUndefined();
    expect(ld.subEvent).toEqual([
      {
        '@type': 'Event',
        name: 'lila. 26 — Donnerstag',
        url: 'https://queer.guide/events/lila-donnerstag',
        startDate: '2026-09-10T18:00:00Z',
      },
    ]);
  });

  it('uses date-only structured data and preserves an explicitly timed midnight', () => {
    const start_date = '2027-06-26T00:00:00Z';
    const ld = programmeLd('u1', umbrella, [
      child({ id: 'walk', start_date, date_precision: 'day' }),
      child({ id: 'screening', slug: 'screening', start_date, date_precision: 'datetime' }),
    ]);
    expect(ld.subEvent).toEqual([
      expect.objectContaining({ startDate: '2027-06-26' }),
      expect.objectContaining({ startDate: start_date }),
    ]);
  });

  it('declares superEvent on a child', () => {
    // Same arguments as above apart from the id the page was opened with —
    // event_programme resolves both sides to the same root, so that id is the only
    // thing distinguishing the two ends.
    const ld = programmeLd('c1', umbrella, [child()]);
    expect(ld.subEvent).toBeUndefined();
    expect(ld.superEvent).toEqual({
      '@type': 'Event',
      name: 'lila Queer Festival',
      url: 'https://queer.guide/events/lila-queer-festival',
    });
  });

  it('says nothing rather than claiming an empty programme', () => {
    // {} not {subEvent: []} — an empty array asserts a festival HAS no programme,
    // which is a different claim from not having one to declare.
    expect(programmeLd('u1', umbrella, [])).toEqual({});
    expect(programmeLd('u1', null, [child()])).toEqual({});
    expect(programmeLd(undefined, umbrella, [child()])).toEqual({});
  });

  it('never lists the umbrella inside its own subEvent', () => {
    const ld = programmeLd('u1', umbrella, [child({ id: 'u1', slug: 'lila-queer-festival' })]);
    expect(ld).toEqual({});
  });

  it('skips a child with no slug rather than emitting a url ending in null', () => {
    const ld = programmeLd('u1', umbrella, [child({ slug: null })]);
    expect(ld).toEqual({});
  });
});

describe('the crawler emitter does not drift from this one', () => {
  // functions/ and src/ share no module graph, so the relation is written twice.
  // These assert the crawler copy keeps the properties that matter; the shapes are
  // small, and a drift test is the arrangement the boot guard already uses.
  it('emits both properties', () => {
    expect(CRAWLER).toMatch(/eventLd\.superEvent\s*=/);
    expect(CRAWLER).toMatch(/eventLd\.subEvent\s*=/);
  });

  it('withholds a safety-gated child from a public document', () => {
    // The gate hides the child's own page; naming its title and url in the parent's
    // JSON-LD would hand a crawler exactly what the gate exists to withhold.
    const childQuery = CRAWLER.slice(CRAWLER.indexOf('parent_event_id=eq.'));
    expect(childQuery.slice(0, 200)).toContain('safety_gated=is.false');
  });

  it('bounds the child lookup', () => {
    // subEvent is a hint, not a sitemap — the day-part pages are in
    // sitemap-events.xml on their own account.
    const call = CRAWLER.slice(CRAWLER.indexOf('parent_event_id=eq.'));
    expect(call.slice(0, 400)).toMatch(/\n\s*25,/);
  });

  it('asks for the parent only when the row has one', () => {
    // A child already knows its parent id from its own row; an umbrella has to look
    // its children up. Doing both on every event page would double the queries on
    // 48k pages to serve 5.
    expect(CRAWLER).toMatch(/if \(parentId\) \{[\s\S]{0,600}?return;\n {2}\}/);
  });

  it('selects the columns the relation needs on the row supplied to attachProgrammeLd', () => {
    // Match the event detail query and its own row, not an unrelated select or
    // a particular order of columns that can change when fields are added.
    const detail = CRAWLER.match(/^async function eventDetail\([^\n]*\n([\s\S]*?)^\}/m)?.[1];
    expect(detail).toBeDefined();
    const query = detail!.match(
      /const rows = await fetchRows\(\s*env,\s*'events',\s*'([^']+)',\s*`([^`]+)`,\s*1,\s*\);\s*const row = rows\[0\] \?\? null;/,
    );
    expect(query).not.toBeNull();
    const columns = topLevelSelectColumns(query![1]);
    expect(columns).toEqual(expect.arrayContaining(['id', 'parent_event_id']));
    expect(query![2]).toContain('is_public=eq.true');
    expect(query![2]).toContain('duplicate_of_id=is.null');
    expect(query![2]).toContain('review_status.neq.archived');
    const gated = detail!.indexOf('if (row.safety_gated === true) return gatedDetailResult();');
    const attach = detail!.indexOf('await attachProgrammeLd(env, row, eventLd);');
    expect(gated).toBeGreaterThan(-1);
    expect(attach).toBeGreaterThan(gated);
  });

  it('does not confuse related-table columns with the event relation columns', () => {
    expect(
      topLevelSelectColumns('venue_id,title,cities(id,parent_event_id,states(id)),slug'),
    ).toEqual(['venue_id', 'title', 'cities(id,parent_event_id,states(id))', 'slug']);
    expect(topLevelSelectColumns('venue_id,parent_event_id,title,id,cities(slug)')).toEqual([
      'venue_id',
      'parent_event_id',
      'title',
      'id',
      'cities(slug)',
    ]);
  });
});
