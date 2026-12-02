-- Awareness and anti-violence vocabulary: corrections to rows that already exist.
--
-- First of five. Ported from a branch authored in October; by the time it was
-- ported, another pass had ALREADY rewritten `passing`, `ally`, `safe-space`,
-- `awareness` and `perpetrator`, refiled every category this file used to move, and
-- dropped the stray Fetishes junction on `microaggression`. Those statements are
-- removed rather than left to no-op: a file that claims rows it does not touch
-- misreports itself. Two of those choices differ from the original draft and are
-- deliberately NOT overridden:
--   * `awareness` stays the general sense (public-awareness campaigns); the German
--     nightlife apparatus lives on `awareness-team` and `awareness-concept`.
--   * `perpetrator` is now deprecated and scoped as a consensual role-play role.
--
-- What is left is what the other pass did not reach:
--   1. `allyship` gains a paragraph recording that the word is contested from
--      inside the communities it refers to.
--   2. Three `broader` edges are wrong and still sit at `auto`, i.e. DISPLAYED:
--      human-trafficking -> perpetrator (now a role-play role), code-of-conduct ->
--      contract, trauma -> mental-illness (trauma is not a mental illness).
--      Rejected, not deleted: the unique key makes a rejected row the tombstone
--      that stops re-proposal.
--   3. Two `related` edges, approved (related displays approved-only).

set local statement_timeout = '600s';
select set_config('app.actor', 'migration:99991796066116_awareness_antiviolence_corrections', true);

do $mig$
begin
  update public.unified_tags set
    long_description = long_description || E'\n\n'
      || 'The word is contested from inside the communities it refers to. A trans self-defence '
      || 'zine in circulation argues that bystanders and crowds, including crowds of queer '
      || 'people, mostly do not intervene for trans women, and that allies are therefore worth '
      || 'treating as a deterrent rather than as people who will step in. Other handbooks in the '
      || 'same tradition treat allyship as a practice to be built deliberately. Both positions '
      || 'are about the same observation: the word describes an intention, and only conduct '
      || 'settles it.'
   where slug = 'allyship'
     and nullif(btrim(coalesce(long_description, '')), '') is not null
     and long_description not like '%contested from inside the communities%';

  update public.tag_relations tr set review_status = 'rejected'
   from public.unified_tags s, public.unified_tags t
   where tr.source_tag_id = s.id and tr.target_tag_id = t.id
     and tr.relation_type = 'broader'
     and tr.review_status <> 'rejected'
     and (s.slug, t.slug) in (
       ('human-trafficking', 'perpetrator'),
       ('code-of-conduct',   'contract'),
       ('trauma',            'mental-illness')
     );

  insert into public.tag_relations (source_tag_id, target_tag_id, relation_type, review_status)
  select s.id, t.id, 'related', 'approved'
    from (values ('awareness','awareness-team'), ('safe-space','safer-space')) as v(a, b)
    join public.unified_tags s on s.slug = v.a and s.status = 'active'
    join public.unified_tags t on t.slug = v.b and t.status = 'active'
  on conflict (source_tag_id, target_tag_id, relation_type)
    do update set review_status = 'approved';
end
$mig$;

-- Postconditions assert the end state, never an insert count: on conflict makes
-- a re-run add nothing and still succeed. Edges whose endpoints are absent (a
-- fresh replay DB) are not counted against the file.
do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad from public.unified_tags
   where slug = 'allyship'
     and nullif(btrim(coalesce(long_description, '')), '') is not null
     and long_description not like '%contested from inside the communities%';
  if v_bad <> 0 then
    raise exception 'verify 1: allyship body lacks the contested paragraph';
  end if;

  select count(*) into v_bad from public.tag_relations tr
    join public.unified_tags s on s.id = tr.source_tag_id
    join public.unified_tags t on t.id = tr.target_tag_id
   where tr.relation_type = 'broader' and tr.review_status <> 'rejected'
     and (s.slug, t.slug) in (
       ('human-trafficking','perpetrator'), ('code-of-conduct','contract'), ('trauma','mental-illness'));
  if v_bad <> 0 then
    raise exception 'verify 2: % wrong broader edge(s) still displayed', v_bad;
  end if;

  select count(*) into v_bad
    from (values ('awareness','awareness-team'), ('safe-space','safer-space')) as v(a, b)
    join public.unified_tags s on s.slug = v.a and s.status = 'active'
    join public.unified_tags t on t.slug = v.b and t.status = 'active'
   where not exists (
     select 1 from public.tag_relations tr
      where tr.source_tag_id = s.id and tr.target_tag_id = t.id
        and tr.relation_type = 'related' and tr.review_status = 'approved');
  if v_bad <> 0 then
    raise exception 'verify 3: % related edge(s) missing or unapproved', v_bad;
  end if;
end
$verify$;
