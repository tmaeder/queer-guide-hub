-- Recognize only explicit publisher formats; retain existing ambiguity and ownership guards.
set local lock_timeout='5s';
do $patch$
declare
 definition text:=pg_get_functiondef('api_private.source_explicit_event_format(text)'::regprocedure);
 anchor text:=$old$\mdrag[ -]+(show|brunch|bingo|queen show|performance|cabaret)\M$old$;
 replacement text:=$new$\mdrag[ -]+(show|brunch|bingo|performance|cabaret|lunch|dinner[ -]+show|competitions?|revue|king[ -]+show|queen[ -]+(show|brunch|bingo|charity[ -]+bingo|game[ -]+show))\M$new$;
begin
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then
  raise exception 'Explicit drag format contract changed';
 end if;
 execute replace(definition,anchor,replacement);
end $patch$;

