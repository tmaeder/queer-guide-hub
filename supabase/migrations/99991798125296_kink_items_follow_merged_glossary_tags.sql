-- Checklist items whose glossary tag was merged away point at a redirect, and the
-- hover preview (active tags only) comes back empty for them. Follow the merge
-- chain to the live tag. Data-driven, so a rebuild or a later merge composes.
with recursive chain as (
  select ki.id as item_id, t.id as tag_id, t.slug, t.status, t.merged_into_id, 0 as depth
  from public.kink_items ki
  join public.unified_tags t on t.slug = ki.glossary_tag_slug
  where t.status = 'merged' and t.merged_into_id is not null
  union all
  select c.item_id, m.id, m.slug, m.status, m.merged_into_id, c.depth + 1
  from chain c
  join public.unified_tags m on m.id = c.merged_into_id
  where c.status = 'merged' and c.depth < 10
)
update public.kink_items ki
set glossary_tag_slug = c.slug
from chain c
where c.item_id = ki.id
  and c.status = 'active';

do $verify$
declare
  v_bad int;
begin
  -- Postcondition: no active item may point at a merged tag whose chain ends in an active tag.
  select count(*) into v_bad
  from public.kink_items ki
  join public.unified_tags t on t.slug = ki.glossary_tag_slug
  join public.unified_tags m on m.id = t.merged_into_id
  where ki.is_active and t.status = 'merged' and m.status = 'active';
  if v_bad <> 0 then
    raise exception 'kink_items still point at % merged glossary tag(s)', v_bad;
  end if;
end
$verify$;
