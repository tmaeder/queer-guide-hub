import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guard for the Hein & Fiete / Chemsex Erste Hilfe / POSCHÜRE glossary pass.
//
// Assertions run against the migration with all `--` comment lines stripped,
// because the header names the refused aliases and the retired names verbatim;
// asserting over the raw file would let the header satisfy a check while the
// statement it is about was gone.
const MIGRATION = '99991797550003_heinfiete_chemsex_anal_health_glossary_pass.sql';

const raw = readFileSync(join(process.cwd(), 'supabase/migrations', MIGRATION), 'utf8');

const sql = raw
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

/** The slice of executable SQL between two needles (start inclusive). */
const between = (from: string, to: string) => {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to, start + from.length);
  expect(start, `missing ${from}`).toBeGreaterThan(-1);
  expect(end, `missing ${to}`).toBeGreaterThan(start);
  return sql.slice(start, end);
};

const creations = between('insert into _hf_new', 'insert into unified_tags (');
const tagInsert = between('insert into unified_tags (', 'insert into tag_category_assignments');
const aliases = between('insert into _hf_alias', 'insert into tag_aliases');
const appends = between(
  'update unified_tags set long_description = long_description ||',
  'do $verify$',
);
const verify = sql.slice(sql.indexOf('do $verify$'));

const NEW_SLUGS = [
  'anal-fissure',
  'anal-abscess',
  'anal-fistula',
  'hemorrhoids',
  'perianal-hematoma',
  'anal-skin-tags',
  'anal-itching',
  'anal-cancer',
  'prostatitis',
  'prostate-cancer',
  'rectal-foreign-body',
  'giardiasis',
  'amoebiasis',
];

const ENRICHED = [
  'g-hole',
  'cathinones',
  'methamphetamine',
  'mephedrone',
  'drug-induced-psychosis',
  'safer-injecting',
  'doxy-pep',
  'prep',
];

describe('heinfiete glossary pass — creations', () => {
  it('creates exactly the thirteen named rows', () => {
    for (const slug of NEW_SLUGS) expect(creations).toContain(`('${slug}',`);
    expect(creations.match(/^\('/gm)?.length).toBe(NEW_SLUGS.length);
  });

  it('creates them unpublished and as utility, never as article', () => {
    expect(tagInsert).toMatch(/'active',\s*false,\s*true,\s*false,\s*false,\s*0,\s*'utility'/);
    expect(tagInsert).not.toContain("'article'");
    // prose_reviewed_at would claim a human review that has not happened.
    expect(sql).not.toMatch(/prose_reviewed_at\s*=/);
  });

  it('skips a slug that already exists as a tag or an alias', () => {
    expect(tagInsert).toMatch(
      /not exists \(select 1 from unified_tags t where t\.slug = n\.slug\)/,
    );
    expect(tagInsert).toMatch(
      /not exists \(select 1 from tag_aliases a where a\.alias_slug = n\.slug\)/,
    );
  });

  it('writes the primary category junction row by hand', () => {
    expect(sql).toMatch(/insert into tag_category_assignments \(tag_id, category_id, is_primary\)/);
  });
});

describe('heinfiete glossary pass — aliases', () => {
  it('derives alias slugs with normalize_tag_slug and approves them', () => {
    expect(sql).toMatch(/public\.normalize_tag_slug\(a\.alias_name\), a\.atype, 'approved'/);
  });

  it('never aliases the refused names', () => {
    expect(aliases).not.toMatch(/'Piles'/i);
    expect(aliases).not.toMatch(/'Affenpocken'/i);
    expect(aliases).not.toMatch(/'Gonorrhoea'/i);
  });

  it('routes the on-demand PrEP names onto prep as covers', () => {
    for (const n of ['On-Demand PrEP', 'Event-Based PrEP', '2-1-1 PrEP']) {
      expect(aliases).toContain(`('${n}','prep','covers')`);
    }
  });
});

describe('heinfiete glossary pass — appended sections', () => {
  it('only ever appends to long_description, never replaces it', () => {
    const writes = appends.match(/set long_description = [^\n]*/g) ?? [];
    expect(writes.length).toBe(7);
    for (const w of writes) expect(w).toMatch(/^set long_description = long_description \|\|/);
  });

  it('guards every append on its own heading being absent', () => {
    const updates = appends.split('update unified_tags').slice(1);
    const appendUpdates = updates.filter((u) => u.includes('long_description ||'));
    expect(appendUpdates.length).toBe(7);
    for (const u of appendUpdates) {
      expect(u).toMatch(/long_description is not null/);
      expect(u).toMatch(/long_description not ilike '%/);
    }
  });

  it('keeps the doxy-PEP regimen and the PrEP 2-1-1 timing in the text', () => {
    expect(appends).toContain('single 200 mg dose of doxycycline');
    expect(appends).toContain('no later than 72 hours');
    expect(appends).toContain('two tablets 2 to 24 hours before sex');
    expect(appends).toContain(
      'not recommended for vaginal or frontal sex or for people with hepatitis B',
    );
  });

  it('fills the enemas description only when it is empty', () => {
    expect(sql).toMatch(
      /where slug = 'enemas' and status = 'active' and coalesce\(btrim\(description\), ''\) = ''/,
    );
  });
});

describe('heinfiete glossary pass — postconditions', () => {
  it('asserts the reached state with positive counts', () => {
    expect(verify).toMatch(/if v_n <> 13 then\s+raise exception 'postcondition A/);
    expect(verify).toMatch(/if v_n <> 16 then\s+raise exception 'postcondition B/);
    expect(verify).toMatch(/if v_n <> 8 then\s+raise exception 'postcondition C/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition B2/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition B3/);
    expect(verify).toMatch(/if v_bad <> 0 then\s+raise exception 'postcondition D/);
  });

  it('checks every enriched row in postcondition C', () => {
    for (const slug of ENRICHED) expect(verify).toContain(`('${slug}',`);
  });

  it('expects the new rows as utility in postcondition A', () => {
    expect(verify).toContain("t.publication_role = 'utility'");
    expect(verify).not.toMatch(/where false|if \(?false\)?/);
  });
});
