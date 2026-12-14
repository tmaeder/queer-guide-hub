-- Retained cruising protection is intentional even after category corrections.
-- The drift diagnostic must detect missing protection for these rows too.
do $retained_gate$
declare
  definition text := pg_get_functiondef('public.release_gate_checks_raw()'::regprocedure);
  previous_rule text := $rule$or coalesce(t.category = 'cruising', false), false)$rule$;
  retained_rule text := $rule$or coalesce(t.category = 'cruising', false)
              or coalesce(t.sensitivity_flags @> '{"keep_cruising_gate":true}'::jsonb, false), false)$rule$;
begin
  if strpos(definition,retained_rule)>0 then return; end if;
  if array_length(string_to_array(definition,previous_rule),1)<>2 then
    raise exception 'Expected exactly one venue safety drift predicate';
  end if;
  execute replace(definition,previous_rule,retained_rule);
end;
$retained_gate$;
