-- Care instructions such as "without damaging your rubber" do not exclude
-- the material. Keep actual bans and absences in both native writers.
do $patch$
declare
  signature regprocedure;
  definition text;
  former constant text := 'no|not|without|never';
  revised constant text := 'no|not|without(?![[:space:]]+damaging\M)|never';
begin
  foreach signature in array array[
    'public.entity_tag_candidates(text,text,text,text)'::regprocedure,
    'api_private.entity_tags_before_write()'::regprocedure
  ] loop
    definition := pg_get_functiondef(signature);
    if (length(definition)-length(replace(definition,former,'')))/length(former)<>1 then
      raise exception 'Unexpected tag negation guard in %', signature;
    end if;
    execute replace(definition,former,revised);
  end loop;
end $patch$;
