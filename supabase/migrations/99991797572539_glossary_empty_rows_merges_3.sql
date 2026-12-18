-- Glossary: merge empty duplicate rows, part 3 of 6 (22 merges).
--
-- Part of sorting the 185 active tags with an empty description
-- (docs/audits/2026-12-18-empty-glossary-rows.md). Each row merged here has no
-- description and is a narrower spelling, combination or variant of a term that
-- already has one; the target is listed beside it. merge_tag_concept moves the
-- tag arrays, assignments and category rows, retires the row as 'merged' and
-- mints an alias from its slug, so the old URL and the old word still lead to
-- the right page. Definitions for the three targets that were empty
-- (interrogation-play, big-toys, futomomo) are written by
-- 99991797572536_glossary_empty_rows_definitions, which runs first.
--
-- What this file does around each merge, because merge_tag_concept does not:
--   * deletes the row's auto (unreviewed) aliases. They are Wikidata sitelinks
--     of the row's own entity, often the wrong sense for the target (police
--     interrogation, a medicine name on a role-play row), and inert anyway;
--   * deletes an alias equal to the target's name and moves the row's approved
--     aliases to the target;
--   * moves merged rows and slug redirects that pointed at the row to the target,
--     so no merge chain or redirect to a retired tag is left behind;
--   * sets the alias minted from an ordinary word back to unreviewed, because an
--     approved alias is also an auto-tagging rule. "Kicking" or "ice cubes" in a
--     news text must not tag it as kink. Listed per file below.
--
-- Five rows from the first draft of the list are deliberately NOT merged:
-- aggression, 1950s-household, corporal-punishment, interrogation and gloves.
-- Their tagged news articles and marketplace products would be mis-tagged as
-- rough sex, domestic discipline, kink punishment, interrogation play or a glove
-- fetish. Postcondition H keeps it that way.
--
-- At about 10 seconds per merge on prod this file takes about 4 minutes.
-- Postconditions are asserted as absences, so a database rebuilt from
-- migrations, which does not hold every one of these rows, passes too.

set local statement_timeout = '30min';
select set_config('app.actor', 'migration:99991797572539_glossary_empty_rows_merges_3', true);

create temporary table _pairs (src text primary key, tgt text not null) on commit drop;
insert into _pairs (src, tgt) values
  ('body-hair', 'hairy'),
  ('emotional-masochism', 'masochism'),
  ('emotional-sadism', 'sadism'),
  ('face-sitting-smothering', 'face-sitting'),
  ('foot-torment', 'foot-play'),
  ('gagging-choked-by-cock', 'throat-fucking'),
  ('geeks', 'nerds-geeks'),
  ('glass-dildo', 'dildo'),
  ('hot-oil-massages', 'erotic-massage'),
  ('human-doll', 'doll'),
  ('ice-cubes', 'temperature-play'),
  ('impregnation-fantasy', 'breeding'),
  ('military-interrogation', 'interrogation-play'),
  ('labret', 'body-modification'),
  ('librarians', 'roleplay'),
  ('medieval-devices', 'restraints'),
  ('mistresses-with-strap-ons', 'strap-on'),
  ('neck-biting', 'biting'),
  ('nipple-piercing', 'body-modification'),
  ('gates-of-hell', 'cock-and-ball-torture'),
  ('large-objects', 'big-toys'),
  ('advocacy-campaign', 'lgbtq-advocacy');

-- Unreviewed aliases on the rows being merged: deleted, not moved.
delete from tag_aliases a
using _pairs p
join unified_tags l on l.slug = p.src and l.status = 'active'
where a.canonical_tag_id = l.id
  and a.review_status = 'auto';

-- An alias equal to the target's own name would duplicate it.
delete from tag_aliases a
using _pairs p
join unified_tags l on l.slug = p.src and l.status = 'active'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where a.canonical_tag_id = l.id
  and lower(a.alias_name) = lower(w.name);

-- Every remaining alias (approved or rejected) moves to the target.
update tag_aliases a
set canonical_tag_id = w.id
from _pairs p
join unified_tags l on l.slug = p.src and l.status = 'active'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where a.canonical_tag_id = l.id;

select setval('public.tag_slug_redirects_id_seq',
              greatest((select coalesce(max(id), 1) from public.tag_slug_redirects),
                       (select last_value from public.tag_slug_redirects_id_seq)));

do $merge$
declare
  r record;
  v_src uuid; v_tgt uuid;
begin
  for r in select src, tgt from _pairs order by src loop
    select id into v_src from unified_tags where slug = r.src and status = 'active';
    select id into v_tgt from unified_tags where slug = r.tgt and status = 'active';
    if v_src is null or v_tgt is null then
      raise notice 'skip merge % -> % (already done or missing)', r.src, r.tgt;
      continue;
    end if;
    -- Two primary junction rows on one tag violate
    -- tag_category_assignments_one_primary_per_tag; demote the loser's first.
    update tag_category_assignments set is_primary = false where tag_id = v_src and is_primary;
    -- A 'broader' edge on the loser that would close a cycle once it is
    -- repointed to the target. merge_tag_repoint_relations already drops the
    -- self-relation, but its cycle guard tests the opposite direction, so
    -- trg_tag_relations_no_cycle then aborts the whole migration (this is what
    -- stopped part 3 on 2026-12-18: nipple-piercing -> piercings would have
    -- become body-modification -> piercings while piercings -> body-modification
    -- exists). The edge alias is tr, not r: r is this loop's record and would
    -- shadow it. Outgoing loser -> T closes a cycle when the target is an
    -- ancestor of T; incoming S -> loser closes one when S is an ancestor of
    -- the target.
    delete from tag_relations d
    where d.relation_type = 'broader'
      and d.source_tag_id = v_src
      and d.target_tag_id <> v_tgt
      and exists (
        with recursive up(id) as (
          select d.target_tag_id
          union
          select tr.target_tag_id from tag_relations tr join up on tr.source_tag_id = up.id
          where tr.relation_type = 'broader'
        )
        select 1 from up where up.id = v_tgt);
    delete from tag_relations d
    where d.relation_type = 'broader'
      and d.target_tag_id = v_src
      and d.source_tag_id <> v_tgt
      and exists (
        with recursive up(id) as (
          select v_tgt
          union
          select tr.target_tag_id from tag_relations tr join up on tr.source_tag_id = up.id
          where tr.relation_type = 'broader'
        )
        select 1 from up where up.id = d.source_tag_id);
    perform public.merge_tag_concept(v_tgt, v_src, 'migration:99991797572539', 'glossary-empty-rows-2026-12-18');
  end loop;
end
$merge$;

-- Merged rows that pointed at a row merged here now point at its target.
update unified_tags m
set merged_into_id = w.id
from _pairs p
join unified_tags l on l.slug = p.src and l.status = 'merged'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where m.merged_into_id = l.id;

-- Slug redirects that pointed at a row merged here now point at its target.
update tag_slug_redirects r
set tag_id = w.id
from _pairs p
join unified_tags l on l.slug = p.src and l.status = 'merged'
join unified_tags w on w.slug = p.tgt and w.status = 'active'
where r.tag_id = l.id;

-- Ordinary words: the alias is kept but not approved, so it does not auto-tag
-- news or products that use the word. The old URL still redirects through the
-- merged row itself. This raises the advisory unreviewed_typed_alias count on
-- purpose, the same choice made for street names such as Speed and Acid.
update tag_aliases
set review_status = 'auto'
where alias_slug in ('hot-oil-massages', 'ice-cubes', 'librarians', 'medieval-devices', 'military-interrogation')
  and review_status = 'approved';

do $verify$
declare
  v_bad int;
begin
  -- A: no listed pair is still unmerged while both rows are active.
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src and l.status = 'active'
  join unified_tags w on w.slug = p.tgt and w.status = 'active';
  if v_bad <> 0 then
    raise exception 'postcondition A: % pair(s) not merged', v_bad;
  end if;

  -- A2: every row merged by this pass sits on its intended target.
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src
  join unified_tags w on w.slug = p.tgt
  where l.status = 'merged'
    and l.deprecation_reason ilike '%glossary-empty-rows%'
    and l.merged_into_id is distinct from w.id;
  if v_bad <> 0 then
    raise exception 'postcondition A2: % row(s) merged into the wrong target', v_bad;
  end if;

  -- B: no alias is left on a merged row.
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src and l.status = 'merged'
  join tag_aliases a on a.canonical_tag_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition B: % alias(es) still on a merged row', v_bad;
  end if;

  -- C: no assignment is left on a merged row.
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src and l.status = 'merged'
  join unified_tag_assignments u on u.tag_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition C: % assignment(s) still on a merged row', v_bad;
  end if;

  -- D: each target has exactly one primary category row, matching category_id.
  select count(*) into v_bad
  from (select distinct tgt from _pairs) p
  join unified_tags w on w.slug = p.tgt and w.status = 'active'
  where (select count(*) from tag_category_assignments a where a.tag_id = w.id and a.is_primary) <> 1
     or not exists (select 1 from tag_category_assignments a
                    where a.tag_id = w.id and a.is_primary and a.category_id = w.category_id);
  if v_bad <> 0 then
    raise exception 'postcondition D: % target(s) with a wrong primary category row', v_bad;
  end if;

  -- E: no merged row points at a row merged here (no chains).
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src and l.status = 'merged'
  join unified_tags m on m.merged_into_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition E: % merge chain(s) through a row merged here', v_bad;
  end if;

  -- F: no slug redirect points at a row merged here.
  select count(*) into v_bad
  from _pairs p
  join unified_tags l on l.slug = p.src and l.status = 'merged'
  join tag_slug_redirects r on r.tag_id = l.id;
  if v_bad <> 0 then
    raise exception 'postcondition F: % redirect(s) still point at a merged row', v_bad;
  end if;

  -- G: the ordinary-word aliases are not auto-tagging rules.
  select count(*) into v_bad
  from tag_aliases
  where alias_slug in ('hot-oil-massages', 'ice-cubes', 'librarians', 'medieval-devices', 'military-interrogation')
    and review_status = 'approved';
  if v_bad <> 0 then
    raise exception 'postcondition G: % ordinary-word alias(es) still approved', v_bad;
  end if;

  -- H: the five rows deliberately left out were not merged by this pass.
  select count(*) into v_bad
  from unified_tags
  where slug in ('aggression', '1950s-household', 'corporal-punishment', 'interrogation', 'gloves')
    and deprecation_reason ilike '%glossary-empty-rows%';
  if v_bad <> 0 then
    raise exception 'postcondition H: % deliberately unmerged row(s) were merged', v_bad;
  end if;
end
$verify$;
