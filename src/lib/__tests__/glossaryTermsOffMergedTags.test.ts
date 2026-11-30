import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATION = '99991796020932_glossary_terms_off_merged_tags'
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8')

// Comment-stripped: the header names every slug and the defect, so an
// unstripped search passes with the statement deleted.
const sql = raw
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n')
const statements = sql.slice(0, sql.indexOf('do $verify$'))
const verify = sql.slice(sql.indexOf('do $verify$'))

describe(MIGRATION, () => {
  it('repoints only onto a TERMINAL active row', () => {
    // Repointing onto a row that is itself merged just moves the dead link.
    expect(statements).toMatch(/update public\.glossary_link_terms/)
    expect(statements).toMatch(/m\.status = 'active'\s*\n\s*and m\.merged_into_id is null/)
  })

  it('is guarded on the defect', () => {
    expect(statements).toMatch(/g\.merged_into_id is not null/)
  })

  it('asserts the reached state over the whole table and RAISES', () => {
    expect(verify).not.toMatch(/slug in \(/)
    expect(verify).toMatch(/if v_bad <> 0 then\s*raise exception 'P1 failed/)
    expect(verify).not.toMatch(/where\s+false|if\s+false\s+then|v_bad\s+int\s*:=/i)
  })

  it('touches nothing but glossary_link_terms', () => {
    const updates = statements.match(/update public\.\w+/g) ?? []
    expect(updates).toEqual(['update public.glossary_link_terms'])
  })
})
