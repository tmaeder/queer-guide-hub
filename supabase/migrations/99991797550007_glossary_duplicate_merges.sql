-- Glossary duplicate merges, found during the Hein & Fiete comparison pass
-- (99991797550006).
--
-- Ten duplicate rows are merged into the row that already holds the concept.
-- Each pair was read side by side (description, body, assignments, aliases,
-- relations, Wikidata id) before deciding; the winner is the row with the
-- assignments, the clean slug or the published article.
--
--   loser                       -> winner                  why
--   cock-ball-torture-cbt       -> cock-and-ball-torture   same practice; winner has the Wikidata id and 18 aliases
--   enema-play                  -> enemas                  both bodies are the same one-line link; winner has 35 aliases
--   anal-fisting                -> fisting                 stub (one link); fisting has 255 assignments and covers anal fisting
--   anal-fingering              -> fingering               stub (one link); fingering already defines anal fingering
--   erectile-dysfunction-ed     -> erectile-dysfunction    same condition; winner is the published article
--   antiretroviral-therapy-art  -> antiretroviral-therapy  same therapy; winner is the published article
--   pansexual-flag              -> pansexual-pride-flag    same flag; winner is the published article
--   bear-flag                   -> bear-brotherhood-flag   same flag
--   bear-flag-gay-culture       -> bear-brotherhood-flag   same flag
--   herpes-simplex-virus        -> herpes                  the virus and the infection; winner already covers HSV-1/HSV-2
--
-- Nothing a reader could see is lost. Before merging, facts that only the loser
-- carried are added to the winner, guarded on absence:
--   * erectile-dysfunction: the poppers/nitrites warning and the chemsex
--     context (from erectile-dysfunction-ed).
--   * antiretroviral-therapy: U=U and long-acting injections (from -art).
--   * bear-brotherhood-flag: not the California "Bear Flag" (from bear-flag).
--   * cock-and-ball-torture: its body was a one-line stub pointing at
--     ballbusting; it takes the loser's full body, and keeps the pointer.
--
-- The loser's aliases are moved to the winner before the merge. merge_tag_concept
-- does not move them, and 86 aliases already sit on merged rows corpus-wide.
-- Review status is kept as it is (the rejected "CBT" alias stays rejected: it is
-- a tombstone against the CBT-therapy sense).
--
-- One alias is repointed without a merge: "S/M" sat on `algolagnia` (pain as
-- pleasure, a clinical term) and belongs on `sadomasochism`. It stays `auto`:
-- an approved alias is an auto-tagging rule, and "S/M" is also a clothing size.
--
-- LOOKED AT AND DELIBERATELY NOT MERGED (different concepts that look alike):
--   * chastity / chastity-device / chastity-cage / chastity-belt: a practice and
--     three kinds of gear.
--   * piss-play / golden-shower / urophilia: a practice, one specific act, and
--     the interest. Merging piss-play (51 assignments) into urophilia would
--     rename what venues and events are tagged with; that is an editorial call.
--   * sadomasochism / algolagnia; douche / douching; antiretroviral (the drug
--     class) / antiretroviral-therapy; genital-herpes / herpes (narrower);
--     rainbow-flag / pride-flag (one flag vs flags in general);
--     adult-baby / diaper-lover / adult-baby-diaper-lover-abdl (two interests
--     and their umbrella); master / slave / m-s-master-slave (two roles and the
--     relationship).
--   Two identifier problems were seen there and are left for a separate pass:
--   pride-flag and rainbow-flag share Q51401, and adult-baby and diaper-lover
--   share Q1328245.
--
-- Every merge is reversible with unmerge_tag_concept(audit_id).

-- Each merge rewrites tag arrays on 13 content tables; measured on prod at
-- about 10 s per merge, so ten merges exceed the default 2 min timeout.
-- Same setting as 99991792821318.
set local statement_timeout = '30min';
select set_config('app.actor', 'migration:99991797550007_glossary_duplicate_merges', true);

-- ---------------------------------------------------------------------------
-- PART A -- carry facts onto the winners first.
-- ---------------------------------------------------------------------------

update unified_tags set long_description = long_description ||
 '<h2>Medicines, poppers and chemsex</h2><p>Erection medicines such as sildenafil and tadalafil help most people, but they must never be combined with poppers or other nitrites: together they can cause a dangerous drop in blood pressure. Some drugs used in chemsex, crystal meth in particular, commonly cause erection problems, and combining erection medicines with stimulants for long sessions raises the risk of priapism.</p>'
where slug = 'erectile-dysfunction' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Medicines, poppers and chemsex</h2>%';

update unified_tags set long_description = long_description ||
 '<h2>Undetectable means untransmittable</h2><p>People on effective treatment whose viral load stays undetectable do not transmit HIV through sex (U=U). Treatment is usually a daily pill; long-acting injections given every one or two months are an option in some places.</p>'
where slug = 'antiretroviral-therapy' and status = 'active' and long_description is not null
  and long_description not ilike '%<h2>Undetectable means untransmittable</h2>%';

update unified_tags set long_description = long_description ||
 '<p>Not to be confused with the flag of California, which is also nicknamed the Bear Flag.</p>'
where slug = 'bear-brotherhood-flag' and status = 'active' and long_description is not null
  and long_description not ilike '%flag of California%';

update unified_tags w set long_description =
  l.long_description || '<p>See the <a href="/tags/ball-busting">Ballbusting</a> guide for the testicular-impact context.</p>'
from unified_tags l
where w.slug = 'cock-and-ball-torture' and w.status = 'active'
  and l.slug = 'cock-ball-torture-cbt' and l.status = 'active'
  and l.long_description like '<h2>What CBT names</h2>%'
  and w.long_description not like '%<h2>What CBT names</h2>%';

-- ---------------------------------------------------------------------------
-- PART B -- move the losers' aliases, then merge.
-- ---------------------------------------------------------------------------

create temporary table _dup_pairs (src text primary key, tgt text not null) on commit drop;
insert into _dup_pairs (src, tgt) values
  ('cock-ball-torture-cbt', 'cock-and-ball-torture'),
  ('enema-play', 'enemas'),
  ('anal-fisting', 'fisting'),
  ('anal-fingering', 'fingering'),
  ('erectile-dysfunction-ed', 'erectile-dysfunction'),
  ('antiretroviral-therapy-art', 'antiretroviral-therapy'),
  ('pansexual-flag', 'pansexual-pride-flag'),
  ('bear-flag', 'bear-brotherhood-flag'),
  ('bear-flag-gay-culture', 'bear-brotherhood-flag'),
  ('herpes-simplex-virus', 'herpes');

-- An alias on the loser that spells the winner's own name would become an
-- alias equal to its tag name, which tag_hygiene_stats() counts as junk.
delete from tag_aliases a
using _dup_pairs p
join unified_tags l on l.slug = p.src and l.status = 'active'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where a.canonical_tag_id = l.id
  and lower(a.alias_name) = lower(w.name);

update tag_aliases a
set canonical_tag_id = w.id
from _dup_pairs p
join unified_tags l on l.slug = p.src and l.status = 'active'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where a.canonical_tag_id = l.id
  and lower(a.alias_name) <> lower(w.name);

-- The merge trigger inserts into tag_slug_redirects, whose id sequence can lag
-- in a database rebuilt from migrations; realign it first (no-op on prod).
select setval('public.tag_slug_redirects_id_seq',
              greatest((select coalesce(max(id), 1) from public.tag_slug_redirects),
                       (select last_value from public.tag_slug_redirects_id_seq)));

do $merge$
declare
  r record;
  v_src uuid; v_tgt uuid;
begin
  for r in select src, tgt from _dup_pairs order by src loop
    select id into v_src from unified_tags where slug = r.src and status = 'active';
    select id into v_tgt from unified_tags where slug = r.tgt and status = 'active';
    if v_src is null or v_tgt is null then
      raise notice 'skip merge % -> % (already done or missing)', r.src, r.tgt;
      continue;
    end if;
    -- Two primary junction rows on one tag violate
    -- tag_category_assignments_one_primary_per_tag, and the merge repoints the
    -- loser's rows when the categories differ. Demote the loser's first.
    update tag_category_assignments set is_primary = false where tag_id = v_src and is_primary;
    perform public.merge_tag_concept(v_tgt, v_src, 'migration:99991797550007', 'glossary-duplicate-merges-2026-12-17');
  end loop;
end
$merge$;

-- ---------------------------------------------------------------------------
-- PART C -- repoint "S/M" from algolagnia to sadomasochism.
-- ---------------------------------------------------------------------------

update tag_aliases a
set canonical_tag_id = s.id
from unified_tags s, unified_tags g
where s.slug = 'sadomasochism' and s.status = 'active'
  and g.slug = 'algolagnia'
  and a.alias_slug = 'sm' and a.canonical_tag_id = g.id;

-- ---------------------------------------------------------------------------
-- POSTCONDITIONS (reached state, so a concurrent identical fix satisfies them).
-- ---------------------------------------------------------------------------

do $verify$
declare
  v_n int;
  v_bad int;
begin
  -- A: every loser is merged into its winner, and every winner is active.
  select count(*) into v_n
  from _dup_pairs p
  join unified_tags l on l.slug = p.src
  join unified_tags w on w.slug = p.tgt
  where l.status = 'merged' and l.merged_into_id = w.id and w.status = 'active';
  if v_n <> 10 then
    raise exception 'postcondition A: expected 10 merged pairs, found %', v_n;
  end if;

  -- B: no alias is left on a loser.
  select count(*) into v_bad
  from _dup_pairs p
  join unified_tags l on l.slug = p.src
  join tag_aliases a on a.canonical_tag_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition B: % alias(es) still point at a merged loser', v_bad;
  end if;

  -- C: no assignment is left on a loser.
  select count(*) into v_bad
  from _dup_pairs p
  join unified_tags l on l.slug = p.src
  join unified_tag_assignments u on u.tag_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition C: % assignment(s) still on a merged loser', v_bad;
  end if;

  -- D: each winner has exactly one primary category row, matching category_id.
  select count(*) into v_bad
  from (select distinct tgt from _dup_pairs) p
  join unified_tags w on w.slug = p.tgt
  where (select count(*) from tag_category_assignments a where a.tag_id = w.id and a.is_primary) <> 1
     or not exists (select 1 from tag_category_assignments a
                    where a.tag_id = w.id and a.is_primary and a.category_id = w.category_id);
  if v_bad <> 0 then
    raise exception 'postcondition D: % winner(s) with a wrong primary category row', v_bad;
  end if;

  -- E: the carried facts are on the winners.
  select count(*) into v_n
  from unified_tags
  where (slug = 'erectile-dysfunction' and long_description ilike '%never be combined with poppers%')
     or (slug = 'antiretroviral-therapy' and long_description ilike '%(U=U)%')
     or (slug = 'bear-brotherhood-flag' and long_description ilike '%flag of California%')
     or (slug = 'cock-and-ball-torture' and long_description like '<h2>What CBT names</h2>%'
         and long_description ilike '%/tags/ball-busting%');
  if v_n <> 4 then
    raise exception 'postcondition E: expected 4 winners carrying the loser facts, found %', v_n;
  end if;

  -- F: "S/M" sits on sadomasochism and is still not approved.
  select count(*) into v_n
  from tag_aliases a join unified_tags s on s.id = a.canonical_tag_id
  where a.alias_slug = 'sm' and s.slug = 'sadomasochism' and a.review_status is distinct from 'approved';
  if v_n <> 1 then
    raise exception 'postcondition F: S/M is not on sadomasochism as a non-approved alias';
  end if;

  -- G: none of the deliberately unmerged rows was merged by this file. Asserted
  -- as an absence rather than as "15 rows active": a database rebuilt from
  -- migrations (CI's Critical paths) does not hold every one of them, and their
  -- existence is not something this file creates.
  select count(*) into v_bad
  from unified_tags
  where slug in ('chastity', 'chastity-device', 'chastity-cage', 'chastity-belt',
                 'piss-play', 'golden-shower', 'urophilia', 'algolagnia', 'sadomasochism',
                 'douche', 'douching', 'antiretroviral', 'genital-herpes',
                 'rainbow-flag', 'pride-flag')
    and deprecation_reason ilike '%glossary-duplicate-merges%';
  if v_bad <> 0 then
    raise exception 'postcondition G: % deliberately kept row(s) were merged', v_bad;
  end if;
end
$verify$;
