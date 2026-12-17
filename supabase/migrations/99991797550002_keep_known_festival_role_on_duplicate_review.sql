begin;

set local lock_timeout = '5s';

do $patch$
declare
  definition text := pg_get_functiondef('api_private.same_verified_festival_occurrence(uuid,uuid)'::regprocedure);
  anchor constant text := 'a.programme_role is not distinct from b.programme_role';
begin
  if length(definition) - length(replace(definition, anchor, '')) <> length(anchor) then
    raise exception 'Verified festival duplicate role predicate changed';
  end if;

  -- Keep the classified copy if the publisher's other import left its role blank.
  execute replace(definition, anchor, '(b.programme_role is null or a.programme_role = b.programme_role)');
end
$patch$;

commit;
