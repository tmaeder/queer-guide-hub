import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATION = '99991795983281_health_check_zero_invariants'
const raw = readFileSync(
  join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`),
  'utf8',
)

// Assert over COMMENT-STRIPPED sql. This migration's header quotes almost
// every phrase under test — the defect text, the old coordinates, the words
// "detach" and "OR, not an AND" — so an unstripped `toContain` passes with the
// executable statement deleted. Strip only line-leading comments: a mid-line
// `--` inside a string literal is content.
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')

const statements = sql.slice(0, sql.indexOf('do $verify$'))
const verify = sql.slice(sql.indexOf('do $verify$'))

describe(`${MIGRATION}: writes`, () => {
  it('declares an actor — load-bearing, one row is human_reviewed', () => {
    // log_unified_tag_change() RAISEs when an undeclared system:% actor
    // modifies a human_reviewed row, and `non-governmental-organizations` is
    // one. Without this the whole P3 statement aborts.
    expect(statements).toMatch(
      /set_config\(\s*'app\.actor'\s*,\s*'migration:99991795983281[^']*'\s*,\s*true\s*\)/,
    )
  })

  it('trims with an EXPLICIT character set, never bare btrim', () => {
    // btrim() with no second argument trims SPACES ONLY. A pass that omitted
    // the set found 12 of 19 rows and missed every newline-prefixed one.
    const bare = statements.match(/btrim\(\s*description\s*\)/g) ?? []
    expect(bare).toHaveLength(0)
    expect(statements).toContain("btrim(description, E' \\t\\n\\r')")
  })

  it('collapses only spaces and tabs — never newlines', () => {
    // paragraphsHtml() splits crawler prose on real newlines, so a \n in the
    // collapse class welds paragraphs into one block.
    expect(statements).toContain("'[ \\t]{2,}'")
    expect(statements).not.toMatch(/regexp_replace\([^)]*\\n[^)]*\{2,\}/)
  })

  it('P3 hands the scrape-timestamp row to P4 instead of merely tidying it', () => {
    // Without the exclusion P3 collapses the double space inside
    // "July  6, 2023" and leaves a timestamp standing as a definition, which
    // satisfies the whitespace invariant while the worse one survives.
    expect(statements).toMatch(/slug\s*<>\s*'sensation-stimulation-devices'/)
    expect(statements).toMatch(/set description = null[\s\S]{0,200}?'\^Updated\\s'/)
  })

  it('repoints dead links and merge chains at a TERMINAL active row', () => {
    // Collapsing onto a row that is itself merged just moves the defect.
    const terminalGuards = statements.match(
      /m\.status = 'active'\s*\n\s*and m\.merged_into_id is null/g,
    ) ?? []
    expect(terminalGuards).toHaveLength(2)
  })

  it('detaches the Santiago event and keeps no guessed replacement', () => {
    expect(statements).toMatch(
      /update public\.events[\s\S]*?set venue_id = null[\s\S]*?51838f29-4cb0-414d-8fcc-91493906195e/,
    )
    expect(statements).toContain('venue_name_is_a_place_name')
  })

  it('fixes the Sauna Le 9 VENUE COORDINATES and never touches its link', () => {
    // The damaging remedy here is a detach: the event and venue agree on name
    // AND city, and it is the venue's coordinates that disagree with both.
    expect(statements).toMatch(/update public\.venues[\s\S]*?set latitude\s*=\s*43\.57457460/)
    expect(statements).toMatch(/longitude = 6\.99040690/)
    // The sauna event id must appear NOWHERE in the write statements — any
    // mention of it there is a link change.
    expect(statements).not.toContain('cfb842c3-350d-4405-90a5-75f9586afd3e')
  })

  it('guards the coordinate write on the defect, so a prior fix is a no-op', () => {
    expect(statements).toMatch(/round\(v\.latitude::numeric, 3\)\s*=\s*43\.308/)
    expect(statements).toMatch(/round\(v\.longitude::numeric, 3\)\s*=\s*1\.222/)
  })

  it('preserves the values it overwrites', () => {
    // A repair that records nothing is a deletion.
    expect(statements).toMatch(/'from', jsonb_build_object\('latitude', v\.latitude/)
    expect(statements).toContain('detached_venue_id')
  })
})

describe(`${MIGRATION}: postconditions`, () => {
  it('reads the sentinel rather than restating its predicate', () => {
    // A hand-rolled mirror of a gate is how a migration aborts db push on a
    // number the gate itself would never have reported.
    expect(verify).toContain('public.event_venue_link_signals()')
    expect(verify).toMatch(/probe_ok/)
  })

  it('gates the DENOMINATOR, not just the count', () => {
    // "zero over 100 km" is equally true of an empty corpus and a clean one.
    expect(verify).toMatch(/links_checkable[\s\S]{0,40}?=\s*0 then/)
    expect(verify).not.toMatch(/links_checkable[\s\S]{0,120}?<\s*1000/)
  })

  it('asserts the Sauna link SURVIVES — P5 alone is satisfied by detaching it', () => {
    expect(verify).toMatch(
      /cfb842c3-350d-4405-90a5-75f9586afd3e[\s\S]{0,200}?e1922d3b-dd42-4e8c-8c95-02633bffe0d4/,
    )
    expect(verify).toMatch(/v_bad <> 1[\s\S]{0,200}?P5c failed/)
  })

  it('asserts the trim did not eat body text', () => {
    expect(verify).toMatch(/P3b failed/)
    expect(verify).toMatch(/from _p3_before b/)
    expect(verify).not.toMatch(/length\(description\) < 300/)
  })

  it('every postcondition RAISES, not merely holds a condition', () => {
    // Asserting a needle is present passes with `raise exception` replaced by
    // `null;` — the branch stops failing while every string check stays green.
    const raises = verify.match(/raise exception/g) ?? []
    expect(raises.length).toBeGreaterThanOrEqual(8)
    for (const label of ['P1 failed', 'P2 failed', 'P3 failed', 'P3b failed', 'P4 failed', 'P5c failed']) {
      expect(verify).toMatch(new RegExp(`raise exception\\s*'${label}`))
    }
  })

  it('no postcondition is short-circuited', () => {
    // Anchoring on the condition is not enough when the PREDICATE can be
    // neutered instead.
    expect(verify).not.toMatch(/where\s+false/i)
    expect(verify).not.toMatch(/if\s+false\s+then/i)
    expect(verify).not.toMatch(/if\s+true\s+then/i)
    // A pre-seeded counter makes `v_bad <> 0` unreachable.
    expect(verify).not.toMatch(/v_bad\s+int\s*:=/)
  })

  it('checks the whole whitespace cohort, not just the rows it wrote', () => {
    // Scoping P3 to a slug list passes while a row minted tomorrow carries
    // the same defect.
    const p3 = verify.slice(verify.indexOf('P3 failed') - 500, verify.indexOf('P3 failed'))
    expect(p3).not.toContain('slug in (')
    expect(p3).toContain("status = 'active'")
  })
})
