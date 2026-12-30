-- Source-scoped DML configuration, applied after the source migrations.
-- Keep the whole scan budget separate from the 120-second resumable node budget.
-- Prepared/applied as DML during the coordinated production migration hold.
update public.pipeline_definitions set timeout_seconds=10800,
 edges=(select jsonb_agg(e||'{"sourceHandle":"out","targetHandle":"in"}'::jsonb order by ord)
 from jsonb_array_elements(edges)with ordinality as t(e,ord))
where name='queer-connect-weekly';
update public.pipeline_node_types set input_ports='[{"id":"in","label":"Sequence","type":"data"}]'::jsonb
where slug='source-queer-connect';
