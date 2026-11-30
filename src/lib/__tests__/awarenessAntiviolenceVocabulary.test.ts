import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Guards the three migrations that create the awareness / anti-violence vocabulary.
 *
 * ASSERTED OVER COMMENT-STRIPPED SQL. Every one of these files explains its own
 * refusals in its header and quotes the strings being asserted -- `sex-change-surgery`,
 * `Mikroaggression`, `Awareness Team`, the old `partiality-for-the-affected` coinage.
 * A `toContain` over the raw text therefore passes with the executable statement
 * deleted, and the mirror form FAILS on correct code. This is the trap the
 * wikipediaSocietyPass and canonicalGlossaryPass suites both recorded; scope every
 * assertion to what executes.
 *
 * It also caught a defect in a scratch scanner during this pass: an apostrophe in a
 * prose comment ("the file's own check") opens a literal that a naive walker runs to
 * the next apostrophe, which silently found 12 of 29 rows in one file and 0 of 17 in
 * the other -- and reported no problems for both. A row-count control is what
 * surfaced it, which is why the counts below are exact rather than lower bounds.
 */

const MIG_DIR = resolve(__dirname, '../../../supabase/migrations');
const ROUND_1 = '99991796066121_awareness_antiviolence_vocabulary.sql';
const ROUND_2 = '99991796066123_antiracism_gender_contested_vocabulary.sql';
const ALIASES = '99991796066126_awareness_vocabulary_aliases.sql';

const raw = (f: string) => readFileSync(resolve(MIG_DIR, f), 'utf8');

/** Drop whole-line `--` comments. All commentary in these files is full-line. */
const code = (f: string) =>
  raw(f)
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');

/**
 * Walk SQL string literals, honouring '' escapes. A regex over quote characters
 * desyncs on the first escaped apostrophe inside prose, and these bodies are full
 * of them (someone''s, file''s, tag''s).
 */
function literals(sql: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] !== "'") continue;
    let j = i + 1;
    let buf = '';
    for (;;) {
      if (j >= sql.length) return out;
      if (sql[j] === "'") {
        if (sql[j + 1] === "'") {
          buf += "'";
          j += 2;
          continue;
        }
        break;
      }
      buf += sql[j];
      j++;
    }
    out.push(buf);
    i = j;
  }
  return out;
}

/** Every created row, as (name, slug, body) read out of the real VALUES tuples. */
function createdRows(f: string): { name: string; slug: string; body: string }[] {
  const lits = literals(code(f));
  const rows: { name: string; slug: string; body: string }[] = [];
  for (let k = 0; k < lits.length; k++) {
    if (lits[k] !== 'concept' || lits[k + 1] !== 'active') continue;
    const name = lits[k - 2];
    const slug = lits[k - 1];
    if (!name || !slug) continue;
    const after = lits.slice(k + 2, k + 9);
    const body = after.filter((v) => v.length > 150).sort((a, b) => b.length - a.length)[0] ?? '';
    rows.push({ name, slug, body });
  }
  return rows;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

describe('awareness / anti-violence vocabulary: the created rows', () => {
  const r1 = createdRows(ROUND_1);
  const r2 = createdRows(ROUND_2);

  it('creates exactly 29 and 17 rows', () => {
    // Exact, not a floor. A scan that finds nothing also finds nothing wrong, and
    // that is how a comment-desynced walker reported a clean file.
    expect(r1).toHaveLength(29);
    expect(r2).toHaveLength(17);
  });

  it('every row derives its own slug from its own name', () => {
    // `normalize_tag_input()` re-derives the slug whenever a name changes, and the
    // title-caser runs after it. A slug that disagrees with its name is a page that
    // moves the first time anyone edits the display name -- the hiv-aids finding.
    for (const { name, slug } of [...r1, ...r2]) {
      expect(slugify(name), `name "${name}" must derive slug "${slug}"`).toBe(slug);
    }
  });

  it('every row clears the >200 char body floor its own postcondition asserts', () => {
    for (const { slug, body } of [...r1, ...r2]) {
      expect(body.trim().length, `${slug} body length`).toBeGreaterThan(200);
    }
  });

  it('every body is sentence register, ending in terminal punctuation', () => {
    // The structural standard published at styleguide v1.4.0: a LABEL register
    // (noun phrase, no terminal mark) and a SENTENCE register are both legal, and
    // these are all sentence register. Mixing them inside one pass is what makes
    // the corpus look chaotic when it is actually bimodal.
    for (const { slug, body } of [...r1, ...r2]) {
      expect(body.trim(), `${slug} body ending`).toMatch(/[.!?]["']?$/);
    }
  });

  it('sets publication_role explicitly on every insert', () => {
    // NOT NULL with NO default. On a NULL, validate_tag_entity_target() compares
    // `NULL <> 'entity_redirect'`, which is NULL, so its early return is skipped and
    // the next branch raises an error about entity redirects -- an error about a
    // feature these files do not use.
    for (const f of [ROUND_1, ROUND_2]) {
      const inserts = code(f).match(/insert into public\.unified_tags \(/g) ?? [];
      expect(inserts.length, `${f} insert count`).toBeGreaterThan(0);
      const roles = code(f).match(/'utility'/g) ?? [];
      expect(roles.length, `${f} explicit publication_role`).toBe(f === ROUND_1 ? 29 : 17);
    }
  });

  it('sets seo_indexable false explicitly and never writes is_adult', () => {
    // SCOPED TO THE INSERT COLUMN LISTS, not the whole file. The first draft of
    // this assertion banned /\bis_adult\s*=/ file-wide and FAILED on correct code,
    // because each migration's own P4 postcondition reads `and is_adult = true` --
    // it exists precisely to prove the column was DERIVED rather than written. A
    // negative assertion wider than its claim fails on the good case here, and the
    // mirror form would pass with the real write restored.
    for (const f of [ROUND_1, ROUND_2]) {
      const src = code(f);
      const columnLists = [...src.matchAll(/insert into public\.unified_tags \(([^)]*)\)/g)].map(
        (m) => m[1],
      );
      expect(columnLists.length, `${f} must have insert column lists`).toBeGreaterThan(0);
      for (const cols of columnLists) {
        // seo_indexable DEFAULTS TO TRUE, so omitting it publishes unreviewed pages
        // to crawlers -- the publish-on-create half of the revive trap.
        expect(cols, `${f}: seo_indexable must be explicit`).toContain('seo_indexable');
        // is_adult is DERIVED by unified_tags_recompute_is_adult() from the
        // category; writing it is undone by the next junction change.
        expect(cols, `${f}: is_adult must never be written`).not.toContain('is_adult');
        // nor may the category junction be written by hand (23505 since the seal)
        expect(cols).not.toContain('category_assignments');
      }
      // and no UPDATE anywhere sets it either
      expect(src).not.toMatch(/set[^;]*\bis_adult\b\s*=/);
    }
  });

  it('writes NO tag_category_assignments row by hand', () => {
    // Both category triggers fire on INSERT since 50700101100000, so the primary
    // junction row is written for you and a hand-written one now raises 23505.
    for (const f of [ROUND_1, ROUND_2]) {
      expect(code(f)).not.toMatch(/insert into public\.tag_category_assignments/);
    }
  });

  it('never writes ontology or localisation review status', () => {
    // Those two columns block publication_role at 'utility' for 322 of the 367-row
    // safety cohort, and writing them from a migration asserts a human review that
    // did not happen.
    //
    // SCOPED TO THE COLUMN LISTS, not matched by a trailing-delimiter regex. The
    // first draft banned /ontology_review_status\s*[,=]/ and a mutation that added
    // the column as the LAST entry in the list SURVIVED -- there the column is
    // followed by a newline and `)`, so neither delimiter matches. An assertion
    // keyed on punctuation that happens to follow the thing it bans is an anchor
    // wider than its claim in the one position that evades it.
    for (const f of [ROUND_1, ROUND_2]) {
      const src = code(f);
      const columnLists = [...src.matchAll(/insert into public\.unified_tags \(([^)]*)\)/g)].map(
        (m) => m[1],
      );
      expect(columnLists.length).toBeGreaterThan(0);
      for (const cols of columnLists) {
        expect(cols, `${f}: ontology_review_status must not be written`).not.toContain(
          'ontology_review_status',
        );
        expect(cols, `${f}: localisation_review_status must not be written`).not.toContain(
          'localisation_review_status',
        );
      }
      // nor by a later UPDATE in the same file
      expect(src).not.toMatch(/set[^;]*\bontology_review_status\b\s*=/);
      expect(src).not.toMatch(/set[^;]*\blocalisation_review_status\b\s*=/);
    }
  });

  it('no postcondition slug list is narrower than the count it compares against', () => {
    // THE GAP A MUTATION FOUND. Narrowing P1's IN-list from 29 slugs to 28 leaves
    // its count, its message and its `<> 29` comparison all intact, so every
    // assertion anchored on those stayed green -- the recorded class of "anchoring
    // on the condition is not enough when the PREDICATE's scope can be shrunk".
    //
    // THE OBVIOUS FIX WAS TOO STRONG AND FAILED ON CORRECT CODE: asserting every
    // list equals the created set is wrong, because round 2 legitimately scopes two
    // postconditions to the 4 contested rows out of 17. The invariant that holds is
    // the CORRESPONDENCE -- pair each list with the number its `if v_post <> N`
    // tests, and require the list to be the whole cohort whenever N is the cohort
    // size. A subset check (N = 4) and a bad-state check (N = 0) both stay legal.
    for (const f of [ROUND_1, ROUND_2]) {
      const src = code(f);
      const created = new Set(createdRows(f).map((r) => r.slug));
      // split into one chunk per postcondition, each ending at its own comparison
      const chunks = src.split(/select count\(\*\) into v_post/).slice(1);
      expect(chunks.length, `${f}: must have counted postconditions`).toBeGreaterThan(3);
      let sawCohortWide = 0;
      for (const chunk of chunks) {
        const listMatch = chunk.match(/\bt?\.?slug in \(([^)]*)\)/);
        const cmpMatch = chunk.match(/if v_post <> (\d+) then/);
        if (!listMatch || !cmpMatch) continue;
        const list = [...listMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
        const n = Number(cmpMatch[1]);
        // the refusal postcondition names only slugs the file must NOT create
        if (!list.some((s) => created.has(s))) continue;
        // no stray or typo'd slug may appear in a cohort postcondition
        for (const s of list) {
          expect(
            created,
            `${f}: postcondition names ${s}, which the file does not create`,
          ).toContain(s);
        }
        if (n === created.size) {
          sawCohortWide++;
          expect(
            new Set(list),
            `${f}: a postcondition comparing against ${n} covers ${list.length} slugs`,
          ).toEqual(created);
        }
      }
      expect(sawCohortWide, `${f}: must assert the whole cohort at least once`).toBeGreaterThan(0);
    }
  });

  it('resolves category ids by slug and ABORTS on a missing one', () => {
    // A category slug guessed from a display name is wrong: the canonical glossary
    // pass found `gender` and `expression-style` do not exist. A missing slug is a
    // typo in the file, which no later corpus state repairs, so it is the one
    // precondition allowed to abort.
    for (const f of [ROUND_1, ROUND_2]) {
      const src = code(f);
      expect(src).toMatch(/from public\.tag_categories where slug = '/);
      expect(src).toMatch(/raise exception 'category slug\(s\) not found: %'/);
    }
  });

  it('is soft on preconditions: every insert is ON CONFLICT DO NOTHING', () => {
    // A concurrent session that creates one of these first must cost a NOTICE, not
    // a `db push` abort that takes every migration queued behind it.
    for (const f of [ROUND_1, ROUND_2]) {
      const src = code(f);
      const inserts = (src.match(/insert into public\.unified_tags \(/g) ?? []).length;
      const guards = (src.match(/on conflict \(slug\) do nothing/g) ?? []).length;
      expect(guards, `${f}: every insert guarded`).toBe(inserts);
    }
  });
});

describe('awareness / anti-violence vocabulary: the refusals', () => {
  it('refuses sex-change-surgery, critical-whiteness, powersharing and dsd', () => {
    // Scoped to the POSTCONDITION, because the header quotes all four while
    // explaining why they are refused -- and a raw-text assertion would be
    // satisfied by that prose with the check deleted.
    const src = code(ROUND_1);
    const at = src.indexOf('P5 failed');
    expect(at, 'P5 must exist').toBeGreaterThan(-1);
    const block = src.slice(src.lastIndexOf('select count(*)', at), at + 40);
    for (const slug of ['sex-change-surgery', 'critical-whiteness', 'powersharing', 'dsd']) {
      expect(block, `P5 must cover ${slug}`).toContain(`'${slug}'`);
    }
    expect(block).toMatch(/if v_post <> 0 then/);
  });

  it('creates none of the four refused slugs', () => {
    const made = [...createdRows(ROUND_1), ...createdRows(ROUND_2)].map((r) => r.slug);
    for (const slug of ['sex-change-surgery', 'critical-whiteness', 'powersharing', 'dsd']) {
      expect(made).not.toContain(slug);
    }
  });

  it('mints no English coinage where an established term exists', () => {
    // The approved plan proposed `partiality-for-the-affected` for Parteilichkeit.
    // It was dropped for `survivor-centred-approach`, which is established English
    // in this field, with Parteilichkeit carried as an alias instead.
    const made = [...createdRows(ROUND_1), ...createdRows(ROUND_2)].map((r) => r.slug);
    expect(made).not.toContain('partiality-for-the-affected');
    expect(made).toContain('survivor-centred-approach');
    expect(code(ALIASES)).toContain("('Parteilichkeit',");
  });

  it('attributes nothing to the two files declared unread', () => {
    // `learning good consent2.pdf` is an image-only 2009 scan with no text layer,
    // and TransSelfDefense_DIGITAL.pdf is an image-only comics zine whose OCR
    // carries visible noise. Both are NAMED as unread rather than quietly dropped.
    for (const f of [ROUND_1, ROUND_2, ALIASES]) {
      const src = code(f);
      for (const term of ['posturing', 'raising the stakes', 'grip break', 'training family']) {
        expect(src.toLowerCase(), `${f} must not use ${term}`).not.toContain(term);
      }
    }
    // and the declaration itself is in round 1's header, where a reader will find it
    expect(raw(ROUND_1)).toContain('DECLARED UNREAD');
  });

  it('keeps multiple-discrimination a sibling of intersectional, never an alias', () => {
    const made = createdRows(ROUND_2).map((r) => r.slug);
    expect(made).toContain('multiple-discrimination');
    // WHITESPACE-NORMALISED. The VALUES list is column-aligned with padding, so an
    // assertion carrying the exact spacing fails on correct code the first time
    // anyone reformats the file -- and this one did, on its first run.
    const aliasPairs = code(ALIASES).replace(/[ \t]+/g, ' ');
    expect(aliasPairs).toContain("('Mehrfachdiskriminierung', 'multiple-discrimination'");
    // Nothing in the alias file may route anything onto `intersectional`: the
    // sources use interlocking STRUCTURES and being affected by SEVERAL FORMS
    // distinctly, and aliasing one onto the other destroys the reason both words
    // exist. Asserted over the alias file ONLY -- round 2's header legitimately
    // discusses intersectionality at length.
    expect(aliasPairs).not.toContain("'intersectional'");
  });
});

describe('awareness / anti-violence vocabulary: the contested-terminology cohort', () => {
  const src = code(ROUND_2);

  it('documents all four contested terms rather than omitting them', () => {
    const made = createdRows(ROUND_2).map((r) => r.slug);
    for (const slug of ['transgendered', 'transgenderism', 'post-op', 'pre-op']) {
      expect(made, `${slug} must be documented`).toContain(slug);
    }
  });

  it('marks them sensitive AND leaves them anon-readable', () => {
    // Both halves. `is_sensitive` alone with an unverified status ANON-GATES the
    // row -- measured: tag_is_anon_gated(true,'unverified') is TRUE and
    // tag_is_anon_gated(true,'reviewed') is FALSE -- which would hide the
    // definition from exactly the person looking the word up.
    expect(src).toMatch(/is_sensitive, sensitive_topics/);
    expect(src).toMatch(/'reviewed'/);
    const at = src.indexOf('P4 failed');
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(src.lastIndexOf('select count(*)', at), at);
    expect(block).toContain('is_sensitive = true');
    expect(block).toContain('not public.tag_is_anon_gated(is_sensitive, verification_status)');
  });

  it('each contested entry states what is wrong with the term', () => {
    const rows = createdRows(ROUND_2).filter((r) =>
      ['transgendered', 'transgenderism', 'post-op', 'pre-op'].includes(r.slug),
    );
    expect(rows).toHaveLength(4);
    // A row that merely records the word without saying why it is not used is a
    // row that publishes it as usable.
    expect(rows.find((r) => r.slug === 'transgendered')!.body).toMatch(/adjective/i);
    expect(rows.find((r) => r.slug === 'transgenderism')!.body).toMatch(/suffix|ideolog/i);
    expect(rows.find((r) => r.slug === 'post-op')!.body).toMatch(/genital|owed/i);
    expect(rows.find((r) => r.slug === 'pre-op')!.body).toMatch(/presum|assum/i);
  });

  it('reports rather than asserts the state of intersex, a row it does not touch', () => {
    // A `raise exception` about a row this file never writes is a precondition
    // wearing a postcondition's clothes, and its blast radius is the whole repo.
    const at = src.indexOf("slug = 'intersex'");
    expect(at).toBeGreaterThan(-1);
    const after = src.slice(at, at + 600);
    expect(after).toMatch(/raise notice/);
    expect(after.slice(0, after.indexOf('raise notice'))).not.toMatch(/raise exception/);
  });
});

describe('awareness vocabulary aliases', () => {
  const src = code(ALIASES);

  it('derives every alias_slug by CALLING normalize_tag_slug', () => {
    // alias_slug is NOT NULL with no default and NO before-trigger derives it, so
    // unlike unified_tags.slug there is no derive path and '' is not an escape
    // hatch. A hand-typed slug is free to drift from the one function every caller
    // normalises through -- which is how `caf-society` was stored for `Café Society`.
    expect(src).toContain('public.normalize_tag_slug(rec.alias_name)');
    // and never a hand-written slug column value
    expect(src).not.toMatch(/alias_slug\s*\)\s*values\s*\(\s*'/);
  });

  it('keeps Betroffene at review_status auto, and the other 26 approved', () => {
    // An approved alias is an AUTO-TAGGING RULE. `Betroffene` is ordinary German
    // for "those affected" by anything, so approving it would attach a
    // sexual-violence support term to any German text about people inconvenienced
    // by something -- the Speed / Acid / Vitamin K cohort.
    // whitespace-normalised for the same reason as the sibling assertion above:
    // this VALUES list is column-aligned and the padding is not the claim.
    expect(src.replace(/[ \t]+/g, ' ')).toContain(
      "('Betroffene', 'affected-person', 'multilingual', 'auto')",
    );
    const approved = (src.match(/'approved'\)/g) ?? []).length;
    expect(approved).toBe(26);
    const auto = (src.match(/'auto'\)/g) ?? []).length;
    expect(auto).toBe(1);
  });

  it('asserts Betroffene stayed auto in BOTH directions', () => {
    const at = src.indexOf('P3 failed');
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(src.lastIndexOf('if not exists', at), at);
    // existence AND status, because "not approved" passes if the row was never made
    expect(block).toContain("alias_slug = 'betroffene'");
    expect(block).toContain("review_status = 'auto'");
  });

  it('requires every alias to resolve to an ACTIVE canonical row', () => {
    // An alias whose canonical is deprecated routes a reader to a page that does
    // not render -- the dead-merge-target class, one table over.
    const at = src.indexOf('P1 failed');
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(src.lastIndexOf('select count(*)', at), at);
    expect(block).toContain('join public.unified_tags c on c.id = a.canonical_tag_id');
    expect(block).toContain("c.status = 'active'");
  });

  it('refuses the self-alias and the name-shadow candidates', () => {
    const at = src.indexOf('P5 failed');
    expect(at).toBeGreaterThan(-1);
    const block = src.slice(src.lastIndexOf('select count(*)', at), at);
    expect(block).toContain("'awareness-washing'");
    expect(block).toContain("'awareness-team'");
    expect(block).toMatch(/if v_post <> 0 then/);
  });

  it('names its loop variable rec, never r', () => {
    // `r.slug` inside a guard that aliases a table `r` resolves to the UNASSIGNED
    // record (55000), which cost the sibling corrections migration a failed dry run.
    expect(src).toMatch(/\brec\s+record;/);
    expect(src).not.toMatch(/^\s*r\s+record;/m);
  });

  it('is soft on a missing canonical and hard on the reached state', () => {
    expect(src).toMatch(/v_missing := v_missing \|\| rec\.canonical_slug;\s*\n\s*continue;/);
    expect(src).toMatch(/raise notice 'aliases skipped for canonical slug\(s\) not active/);
    // six postconditions, every one a positive count of the reached state
    expect((src.match(/raise exception 'P\d/g) ?? []).length).toBe(6);
  });
});
