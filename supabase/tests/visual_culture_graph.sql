-- Run after 20261003134417_visual_culture_graph_foundation.sql.
begin;

do $$
declare
  v_node uuid;
  v_source uuid;
begin
  assert (select count(*) from public.cultural_nodes where artifact_kind = 'flag') = 17,
    'flag registry migration is incomplete';
  assert (select count(*) from public.cultural_nodes where artifact_kind = 'hanky_code') = 16,
    'hanky registry migration is incomplete';
  assert (select count(*) from public.cultural_nodes where artifact_kind = 'historic_symbol') = 15,
    'historic symbol migration is incomplete';

  insert into public.cultural_nodes(slug, node_kind, artifact_kind, name)
  values ('contract-fixture', 'artifact', 'flag', 'Contract fixture')
  returning id into v_node;

  begin
    insert into public.cultural_variants(node_id, slug, label, render_spec, status)
    values (v_node, 'canonical', 'Canonical', '{"renderer":"fixture"}', 'published');
    raise exception 'published source-less cultural variant was accepted';
  exception when check_violation then null;
  end;

  insert into public.cultural_sources(slug, title, source_kind)
  values ('contract-source', 'Contract source', 'community')
  returning id into v_source;

  insert into public.cultural_variants(node_id, source_id, slug, label, render_spec, status)
  values (v_node, v_source, 'canonical', 'Canonical', '{"renderer":"fixture"}', 'published');

  begin
    insert into public.cultural_assignments(
      node_id, entity_type, entity_id, placement, rationale, status
    ) values (
      v_node, 'guide', gen_random_uuid(), 'rail', 'Contract rationale', 'approved'
    );
    raise exception 'unreviewed cultural assignment was approved';
  exception when check_violation then null;
  end;

  assert not has_table_privilege('anon', 'public.user_hanky_signals', 'select'),
    'anon can directly read personal hanky signals';
  assert not has_table_privilege('anon', 'public.user_hanky_consent_events', 'select'),
    'anon can directly read hanky consent history';
end $$;

rollback;
