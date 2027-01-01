-- Imports also use "37 Rue d'Anvers Lyon (69007)". Remove only a
-- matching locality and postal code, never a neighbourhood or other note.
do $patch$
declare
  body text := pg_get_functiondef('api_private.directory_address_parts(text,text,text,text,text,text)'::regprocedure);
  anchor text := '  -- Reversed order';
begin
  if position(anchor in body)=0 then raise exception 'Missing locality anchor'; end if;
  execute replace(body,anchor,$new$
  if line ~ ' \([0-9]{4,6}\)$' then
    if postal is null or right(line,length(postal)+3)<>' ('||postal||')' then return; end if;
    line := left(line,-length(postal)-3);
    if length(locality)>1 and lower(right(line,length(locality)+1))=' '||lower(locality) then
      line := left(line,-length(locality)-1);
    end if;
  end if;
  if first_number and (line ~* '\mlocal +#?[0-9]+$' or
    (cc='US' and line ~ ' [A-Z]{2}$' and lower(left(line,-3)) like '% '||lower(locality))) then return; end if;
  -- Reversed order$new$);
end $patch$;
