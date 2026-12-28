-- An explicit manual hold also protects intentionally empty location fields.
do $patch$
declare
  definition text := pg_get_functiondef('api_private.prefill_new_review_location()'::regprocedure);
  previous text := E'begin\n  if tg_op = ''UPDATE'' then';
  revised text := E'begin\n  if new.ai_validation_result->>''manual_hold'' = ''true'' then\n    return new;\n  end if;\n\n  if tg_op = ''UPDATE'' then';
begin
  if position(revised in definition) > 0 then return; end if;
  if length(definition) - length(replace(definition, previous, '')) <> length(previous) then
    raise exception 'Expected one location prefill entry point';
  end if;
  execute replace(definition, previous, revised);
end
$patch$;
