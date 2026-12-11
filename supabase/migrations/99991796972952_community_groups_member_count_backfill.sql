-- community_groups.member_count disagreed with group_memberships on the seeded
-- groups. They were inserted with invented counts and no membership rows, and
-- nothing recomputes the count from the rows: trg_update_group_member_count
-- (attached to prod by hand, in no migration) reacts to membership changes, and
-- these groups never had any, so the invented number never moved. Measured 2026-12-10:
-- "LGBTQ+ Professionals" 23, "Mental Health & Wellness" 19, "Queer Gaming Squad"
-- 16, "Art & Creativity Collective" 10, "Rainbow Parents" 7, all with 0
-- memberships; "LGBTQ+ Book Club" 13 with 1. Groups created by real users were
-- already correct (e.g. "Gleis 9 3/4" 2 = 2), which is also the evidence that
-- the trigger counts every membership row: the table has no status column.
--
-- One-shot recompute from the real rows. The trigger keeps it right afterwards.

update public.community_groups g
   set member_count = m.n
  from (
    select g2.id,
           (select count(*)::int from public.group_memberships gm where gm.group_id = g2.id) as n
      from public.community_groups g2
  ) m
 where m.id = g.id
   and g.member_count is distinct from m.n;

-- Postcondition: no group disagrees with its own membership rows.
do $verify$
declare
  v_bad int;
  v_total int;
begin
  select count(*) into v_total from public.community_groups;
  select count(*) into v_bad
    from public.community_groups g
   where g.member_count is distinct from
         (select count(*)::int from public.group_memberships gm where gm.group_id = g.id);
  if v_bad <> 0 then
    raise exception 'member_count backfill failed: % of % groups still disagree', v_bad, v_total;
  end if;
end
$verify$;
