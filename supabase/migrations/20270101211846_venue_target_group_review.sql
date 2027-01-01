-- Venue target-group proposals for the review inbox.
--
-- Measured 2027-01-01: 44 of ~100,800 live venues had target_groups. Mapping
-- venue tags through target_groups.aliases is wrong for this corpus:
-- 'latin-american' and 'asian-cuisine' are cuisine, 'drag-show' is a
-- programme, and the '-friendly' / '-owned' tags (queer-friendly alone is on
-- 24k venues) say who is welcome or who owns the place, not who it is for.
-- So the map below is hand-picked: only tags that state the audience.
--
-- Proposals land in entity_review_queue as open rows and are never applied
-- without a human: the registry row is batchable=false, which keeps
-- run_review_queue_autoapprove (confidence >= 0.70 on batchable fields) and
-- approve_entity_review_batch away from them, and confidence is 0.60.
-- Approving unions the groups into venues.target_groups. A rejected proposal
-- with the same groups is not offered again.
--
-- Prod dry run: 1,956 venues proposed, a second call adds 0.

insert into public.review_field_registry
  (entity_type, field, label, target_table, target_column, value_key, apply_mode, apply_args, batchable, risk_gate, active)
values
  ('venue', 'target_groups', 'Target groups', 'venues', 'target_groups', 'value', 'text_array_union', '{}'::jsonb, false, null, true)
on conflict do nothing;

create or replace function api_private.propose_venue_target_groups(p_limit int default 5000)
returns int
language plpgsql
security definer
set search_path = ''
as $f$
declare v_n int;
begin
  with m(tag, tg) as (values
    ('gay-bar','gay'), ('gay-club','gay'), ('gay-sauna','gay'), ('gay','gay'), ('gay-men','gay'),
    ('men-only','men'),
    ('leather','leather-kink'), ('leather-bar','leather-kink'), ('fetish','leather-kink'), ('kink','leather-kink'),
    ('bear-bar','bears'), ('sex-positive','sex-positive'), ('family-friendly','families'),
    ('lgbtq','lgbtq'), ('queer','lgbtq'), ('queer-community','lgbtq'), ('queer-space','lgbtq'),
    ('lgbtq-bar','lgbtq'), ('lgbtq-club','lgbtq'), ('lgbtq-venue','lgbtq')),
  p as (
    select v.id,
           jsonb_agg(distinct to_jsonb(m.tg)) as groups,
           jsonb_agg(distinct jsonb_build_object('tag', m.tag, 'target_group', m.tg, 'source', 'venue tags')) as cites
    from public.venues v
    cross join lateral unnest(v.tags) x
    join m on m.tag = lower(x)
    join public.target_groups g on g.slug = m.tg
    where v.duplicate_of_id is null
      and v.closed_at is null
      and coalesce(v.review_status, '') <> 'archived'
      and v.category <> 'cruising'
      and not v.safety_gated
      and cardinality(coalesce(v.target_groups, '{}'::text[])) = 0
    group by v.id
    limit p_limit)
  insert into public.entity_review_queue (entity_type, entity_id, field, proposed_value, citations, confidence, model)
  select 'venue', p.id, 'target_groups', p.groups, p.cites, 0.60, 'tag-audience-map'
  from p
  where not exists (
    select 1 from public.entity_review_queue q
    where q.entity_type = 'venue' and q.entity_id = p.id and q.field = 'target_groups'
      and (q.status = 'open'
           or (q.status = 'rejected' and q.proposed_value @> p.groups and p.groups @> q.proposed_value)))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end
$f$;

revoke all on function api_private.propose_venue_target_groups(int) from public, anon, authenticated;
grant execute on function api_private.propose_venue_target_groups(int) to service_role;

select api_private.propose_venue_target_groups();
