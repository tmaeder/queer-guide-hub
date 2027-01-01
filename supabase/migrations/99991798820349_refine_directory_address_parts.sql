-- Match imported lines which include a terminal postcode or inline unit.
-- Keep the country-order and tail rules in one place.
begin;
do $patch$
declare
  body text := pg_get_functiondef('api_private.directory_address_parts(text,text,text,text,text,text)'::regprocedure);
  anchor text := '  if first_number then';
begin
  if position(anchor in body)=0 then raise exception 'Missing address parser anchor'; end if;
  body := replace(body,anchor,$new$
  if line ~* '\m(km|local)\.? *[0-9]+$' or line ~* '\msoi *[0-9]+$'
    or (cc in ('GR','SE','CZ','SK') and line ~ '\s[0-9]{3} [0-9]{2}$') then return; end if;
  if length(postal)>=3 and right(line,length(postal)+1)=' '||postal then
    line := left(line,-length(postal)-1);
  end if;
  -- Reversed order is safe only for a recognisable road name.
  if cc in ('DE','CH','AT','NL','BE') and line ~* '^[0-9]+[a-z]? .+(strasse|straße|str\.|gasse|platz|weg|allee|straat|laan|damm)$' then
    first_number := true;
  elsif cc in ('FR','BE') and line ~* '^(rue|avenue|boulevard|place|route|quai) .+ [0-9]+[a-z]?$' then
    first_number := false;
  end if;
  if first_number then
    matches := regexp_match(line,'^(.+)\s+((?:#?(?:building|suite|unit|floor|apt\.?)\s*#?\s*[-[:alnum:]]+|[0-9]+(?:st|nd|rd|th)? floor))$','i');
    if matches is not null then
      line := matches[1];
      extra := concat_ws(', ',matches[2],extra);
    end if;
    if line ~* '\m(building|suite|unit|floor|apt|bis|ter)\M' then return; end if;
$new$);
  execute body;
end $patch$;
commit;
