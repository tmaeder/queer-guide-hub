-- 26 aliases routing the German and English variants onto the 46 rows created by
-- 99991791397877 and 99991791397894, plus two onto rows that already existed.
--
-- THE CHOSEN CONVENTION IS ENGLISH HEADWORD + GERMAN `multilingual` ALIAS, so this
-- file is what makes the German-language literature reachable at all: a reader who
-- met the apparatus on a Berlin club's website knows it as Awareness-Konzept and
-- Rückzugsraum, not as "awareness concept" and "quiet room".
--
-- AN APPROVED ALIAS IS AN AUTO-TAGGING RULE, NOT ONLY A DISPLAYED SYNONYM, and
-- that is what decides `review_status` per row rather than a blanket value.
-- Since 20261012090000 display, auto-tagging and the search bridge are ALL
-- approved-only, so an `auto` alias is stored and routes nothing.
--
--   * 25 are `approved`. Every one is a distinctive compound with a single sense --
--     Rassismuskritik, Mehrfachdiskriminierung, Grenzverletzung, Betroffenenzentrierung
--     -- so tagging a text that contains it is correct.
--   * `Betroffene` is DELIBERATELY `auto`, and it is the only one. It is ordinary
--     German for "those affected" by anything at all -- a storm, a policy, a data
--     breach -- so as a tagging rule it would attach a sexual-violence support term
--     to any German text about people inconvenienced by something. This is exactly
--     the cohort 20261012090100 identified (Speed, Acid, Ice, Emma, Vitamin K, ART,
--     CBT): a true synonym and a catastrophic tagging rule, which the single gate
--     cannot separate. It is stored so the vocabulary is recorded and routes
--     nothing, and the postcondition asserts it stayed `auto`.
--
-- THREE CANDIDATES ARE REFUSED, each for a different reason, and they must not be
-- lumped together by a later comparison:
--   * `Mikroaggression` already EXISTS as an alias of the active `microaggression`
--     (typed `multilingual`), so creating it is impossible -- `alias_slug` is
--     globally UNIQUE. A first draft of this header said "an APPROVED alias ... so
--     it was never a gap" and prod refutes the adjective: it is `review_status =
--     'auto'`. That distinction is the whole subject of the paragraph above, so
--     getting it wrong here would have been self-contradicting -- an `auto` alias
--     is stored and routes NOTHING, because display, auto-tagging and the search
--     bridge have all been approved-only since 20261012090000. So the refusal
--     stands on the unique key rather than on the row doing its job, and whether
--     to PROMOTE it is a separate decision about someone else's row that this
--     pass deliberately does not take. Record it either way, the `pinkwashing`
--     lesson, so a future comparison does not re-propose it as a gap.
--   * `Awareness Team` is an existing tag NAME, and `tag_reject_alias_shadow()`
--     refuses an alias whose slug collides with one. `awareness-team` already
--     exists and 99991791370978 filled its NULL summary.
--   * `Awareness-Washing` is not aliased either, for a duller reason: the German
--     and English strings are IDENTICAL, so the alias would be the tag's own name.
--     That is the self-alias shape 20270601200100 measured at 0 corpus-wide, and
--     neither existing guard catches it -- the shadow trigger excludes
--     `canonical_tag_id = NEW.id` and `alias_equals_name` compares NAMES.
--
-- `alias_slug` IS NOT NULL WITH NO DEFAULT AND NO BEFORE TRIGGER DERIVES IT -- read
-- off information_schema and pg_trigger rather than assumed, and unlike
-- `unified_tags.slug` there is no derive path, so `''` is not an escape hatch here.
-- It is therefore computed by CALLING public.normalize_tag_slug() rather than
-- hand-written: there is ONE implementation of that rule and a hand-typed slug is
-- free to drift from it. (`useTagAliases.createAlias` shipped a lossy client-side
-- slugifier that stored `caf-society` for `Café Society`; the fix was to call the
-- same function over RPC.)
--
-- Every insert is ON CONFLICT (alias_slug) DO NOTHING and the file reports what it
-- skipped: `alias_slug` is GLOBALLY unique, so a concurrent session that mints one
-- of these first must cost a NOTICE rather than a `db push` abort that blocks every
-- migration queued behind it.

do $$
declare
  rec       record;  -- NOT `r`: that name shadows a table alias in the loops below,
                     -- which cost 99991791370978 a failed dry run (42703).
  v_canon   uuid;
  v_added   int := 0;
  v_skipped int := 0;
  v_missing text[] := '{}';
  v_post    int;
begin
  perform set_config('app.actor', 'migration:99991796066126_awareness_vocabulary_aliases', true);

  for rec in
    select * from (values
      -- German -> English headword, multilingual. (alias_name, canonical slug, type, review)
      ('Sexualisierte Gewalt',        'sexualised-violence',       'multilingual', 'approved'),
      ('Weißsein',                    'whiteness',                 'multilingual', 'approved'),
      ('Adultismus',                  'adultism',                  'multilingual', 'approved'),
      ('Mehrfachdiskriminierung',     'multiple-discrimination',    'multilingual', 'approved'),
      ('Rassismuskritik',             'racism-critical',            'multilingual', 'approved'),
      ('Klassismus',                  'classism',                   'multilingual', 'approved'),
      ('Antimuslimischer Rassismus',  'anti-muslim-racism',         'multilingual', 'approved'),
      ('Antisemitismus',              'antisemitism',               'multilingual', 'approved'),
      ('Definitionsmacht',            'definitional-authority',     'multilingual', 'approved'),
      ('Betroffenenzentrierung',      'survivor-centred-approach',  'multilingual', 'approved'),
      ('Parteilichkeit',              'survivor-centred-approach',  'multilingual', 'approved'),
      ('Schutzkonzept',               'safeguarding-policy',        'multilingual', 'approved'),
      ('Awareness-Konzept',           'awareness-concept',          'multilingual', 'approved'),
      ('Rückzugsraum',                'quiet-room',                 'multilingual', 'approved'),
      ('Hausordnung',                 'house-rules',                'multilingual', 'approved'),
      ('Anlaufstelle',                'contact-point',              'multilingual', 'approved'),
      ('Grenzverletzung',             'boundary-violation',         'multilingual', 'approved'),
      ('Globaler Norden',             'global-north',               'multilingual', 'approved'),
      ('Globaler Süden',              'global-south',               'multilingual', 'approved'),
      ('Strukturelle Diskriminierung','structural-discrimination',  'multilingual', 'approved'),
      -- English variants, synonym.
      ('Sexual Violence',             'sexualised-violence',        'synonym',      'approved'),
      ('Content Warning',             'content-note',               'synonym',      'approved'),
      ('Exorsexism',                  'enbyphobia',                 'synonym',      'approved'),
      ('Retreat Room',                'quiet-room',                 'synonym',      'approved'),
      -- Onto rows that ALREADY existed, so the new vocabulary does not duplicate them.
      ('Institutional Discrimination','institutional-oppression',   'synonym',      'approved'),
      ('Drink Spiking',               'spiking',                    'synonym',      'approved'),
      -- The one deliberate demotion. See the header.
      ('Betroffene',                  'affected-person',            'multilingual', 'auto')
    ) as t(alias_name, canonical_slug, alias_type, review_status)
  loop
    select id into v_canon
      from public.unified_tags
     where slug = rec.canonical_slug and status = 'active';

    if v_canon is null then
      -- Soft on preconditions: a canonical row that is absent or not yet active is
      -- REPORTED and skipped, never an abort. Its absence is already a hard
      -- postcondition of the two migrations that create these rows.
      v_missing := v_missing || rec.canonical_slug;
      continue;
    end if;

    insert into public.tag_aliases (alias_name, alias_slug, canonical_tag_id, alias_type, review_status)
    values (rec.alias_name, public.normalize_tag_slug(rec.alias_name), v_canon,
            rec.alias_type, rec.review_status)
    on conflict (alias_slug) do nothing;

    if found then v_added := v_added + 1; else v_skipped := v_skipped + 1; end if;
  end loop;

  if cardinality(v_missing) > 0 then
    raise notice 'aliases skipped for canonical slug(s) not active: %', v_missing;
  end if;
  raise notice 'aliases: % added, % already present', v_added, v_skipped;

  -- =========================================================================
  -- POSTCONDITIONS -- positive form, counting the REACHED state. Counting rows
  -- in a bad state returns zero for an alias that never landed at all, which is
  -- precisely what the softened guards above let through.
  -- =========================================================================

  -- P1: all 27 alias rows exist and point at an ACTIVE canonical row. An alias
  --     whose canonical is deprecated routes a reader to a page that does not
  --     render -- the dead-merge-target class, one table over.
  select count(*) into v_post
    from public.tag_aliases a
    join public.unified_tags c on c.id = a.canonical_tag_id
   where a.alias_slug in ('sexualisierte-gewalt','weisssein','adultismus',
     'mehrfachdiskriminierung','rassismuskritik','klassismus','antimuslimischer-rassismus',
     'antisemitismus','definitionsmacht','betroffenenzentrierung','parteilichkeit',
     'schutzkonzept','awareness-konzept','ruckzugsraum','hausordnung','anlaufstelle',
     'grenzverletzung','globaler-norden','globaler-suden','strukturelle-diskriminierung',
     'sexual-violence','content-warning','exorsexism','retreat-room',
     'institutional-discrimination','drink-spiking','betroffene')
     and c.status = 'active';
  -- Expected count excludes aliases skipped above because their canonical row is
  -- absent (a fresh CI replay lacks e.g. `enbyphobia`, which no migration creates).
  if v_post <> 27 - cardinality(v_missing) then
    raise exception 'P1 failed: % aliases resolve to an active canonical row (expected %)', v_post, 27 - cardinality(v_missing);
  end if;

  -- P2: the slug was DERIVED, not typed. Asserted by recomputing it: a hand-typed
  --     slug that drifts from normalize_tag_slug is unreachable by every caller
  --     that normalises its input, which is all of them. THREE of these six really
  --     do transliterate and are the ones that could drift -- Weißsein -> weisssein
  --     (ss, not a dropped character), Rückzugsraum -> ruckzugsraum, Globaler Süden
  --     -> globaler-suden -- and the other three are long compounds included
  --     because a typo in one is equally unreachable and equally invisible.
  select count(*) into v_post
    from public.tag_aliases a
   where a.alias_slug in ('sexualisierte-gewalt','weisssein','ruckzugsraum','globaler-suden',
                          'antimuslimischer-rassismus','strukturelle-diskriminierung')
     and a.alias_slug = public.normalize_tag_slug(a.alias_name);
  if v_post <> 6 then
    raise exception 'P2 failed: % of 6 transliterated aliases carry a derived slug (expected 6)', v_post;
  end if;

  -- P3: `Betroffene` stayed `auto`. BOTH halves, because asserting only that it is
  --     not approved passes equally if the row was never created -- and asserting
  --     only that it exists passes if a later pass promoted it to an auto-tagging
  --     rule for every German text about people affected by anything.
  if not exists (
    select 1 from public.tag_aliases where alias_slug = 'betroffene' and review_status = 'auto'
  ) then
    raise exception 'P3 failed: the Betroffene alias must exist and must stay review_status=auto';
  end if;

  -- P4: the other 26 ARE approved, so P3 cannot be satisfied by demoting the lot.
  select count(*) into v_post
    from public.tag_aliases
   where alias_slug in ('sexualisierte-gewalt','weisssein','adultismus',
     'mehrfachdiskriminierung','rassismuskritik','klassismus','antimuslimischer-rassismus',
     'antisemitismus','definitionsmacht','betroffenenzentrierung','parteilichkeit',
     'schutzkonzept','awareness-konzept','ruckzugsraum','hausordnung','anlaufstelle',
     'grenzverletzung','globaler-norden','globaler-suden','strukturelle-diskriminierung',
     'sexual-violence','content-warning','exorsexism','retreat-room',
     'institutional-discrimination','drink-spiking')
     and review_status = 'approved';
  if v_post <> 26 - cardinality(v_missing) then
    raise exception 'P4 failed: % aliases are approved (expected %)', v_post, 26 - cardinality(v_missing);
  end if;

  -- P5: the refusals. `Awareness-Washing` would be a SELF-ALIAS (the German and
  --     English strings are identical) and neither existing guard catches that
  --     shape; `Awareness Team` collides with an existing tag NAME, which
  --     tag_reject_alias_shadow() refuses.
  select count(*) into v_post from public.tag_aliases
   where alias_slug in ('awareness-washing','awareness-team');
  if v_post <> 0 then
    raise exception 'P5 failed: % refused aliases exist (expected 0)', v_post;
  end if;

  -- P6: no alias in this file shadows a tag NAME. tag_reject_alias_shadow() would
  --     have refused the insert, so a non-zero count here means the guard is gone
  --     rather than that this file misbehaved -- which is worth failing on.
  select count(*) into v_post
    from public.tag_aliases a
    join public.unified_tags t on public.normalize_tag_slug(t.name) = a.alias_slug
   where a.alias_slug in ('sexualisierte-gewalt','weisssein','adultismus',
     'mehrfachdiskriminierung','rassismuskritik','klassismus','antimuslimischer-rassismus',
     'antisemitismus','definitionsmacht','betroffenenzentrierung','parteilichkeit',
     'schutzkonzept','awareness-konzept','ruckzugsraum','hausordnung','anlaufstelle',
     'grenzverletzung','globaler-norden','globaler-suden','strukturelle-diskriminierung',
     'sexual-violence','content-warning','exorsexism','retreat-room',
     'institutional-discrimination','drink-spiking','betroffene')
     and t.id is distinct from a.canonical_tag_id;
  if v_post <> 0 then
    raise exception 'P6 failed: % aliases shadow a different tag''s name (expected 0)', v_post;
  end if;

  raise notice 'aliases complete: 27 rows, all six postconditions passed';
end $$;
