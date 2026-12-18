-- Glossary: point cock-and-ball-torture-cbt straight at cock-and-ball-torture.
--
-- 99991797550007_glossary_duplicate_merges merged cock-ball-torture-cbt into
-- cock-and-ball-torture. An older merged row, cock-and-ball-torture-cbt, already
-- pointed at cock-ball-torture-cbt, and that migration did not move it, so the
-- row now resolves through two merged rows instead of one. The later
-- glossary_empty_rows_merges_* files move such rows after each merge; this file
-- does the same for the one chain the earlier pass left.
--
-- Only merged_into_id changes. Both slug redirects already point at
-- cock-and-ball-torture, and the alias cock-ball-torture-cbt already sits on it.
-- The watersports -> water-sports chain predates this work and is left alone.

select set_config('app.actor', 'migration:99991797599983_glossary_cbt_merge_chain', true);

update unified_tags m
set merged_into_id = w.id
from unified_tags mid, unified_tags w
where m.slug = 'cock-and-ball-torture-cbt'
  and m.status = 'merged'
  and mid.slug = 'cock-ball-torture-cbt'
  and mid.status = 'merged'
  and m.merged_into_id = mid.id
  and w.slug = 'cock-and-ball-torture'
  and w.status = 'active'
  and mid.merged_into_id = w.id;

-- POSTCONDITION, asserted as an absence so a database rebuilt from migrations,
-- which may not hold these rows, passes too.
do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
  from unified_tags m
  join unified_tags t on t.id = m.merged_into_id
  where m.slug = 'cock-and-ball-torture-cbt'
    and m.status = 'merged'
    and t.status = 'merged';
  if v_bad <> 0 then
    raise exception 'postcondition: cock-and-ball-torture-cbt still points at a merged row';
  end if;
end
$verify$;
