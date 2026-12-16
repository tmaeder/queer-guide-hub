-- Keep grouped cruises within the anonymous three-second statement budget.
-- Reuse the ranked departure rows and evaluate legal risk once per country.
set local lock_timeout='5s';

do $migration$
declare
 definition text:=pg_get_functiondef('public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure);
 old_anchors text[]:=array[
  $old$  grp as (
    select b.id,$old$,
  $old$    select b.*, g.grp_key,$old$,
  $old$    from base b
    join grp g on g.id = b.id and g.grp_rn = 1$old$,
  $old$from base o
                                       join grp og on og.id = o.id
                                      where og.grp_key = b.grp_key and og.grp_rn > 1$old$,
  $old$page_risk as ($old$
 ];
 new_anchors text[]:=array[
  $new$  grp as (
    select b.*,$new$,
  $new$    select b.*,$new$,
  $new$    from grp b
    where b.grp_rn = 1$new$,
  $new$from grp o
                                      where o.grp_key = b.grp_key and o.grp_rn > 1$new$,
  $new$page_risk as materialized ($new$
 ];
 i integer;
begin
 if position('from grp o' in definition)>0 and position('page_risk as materialized' in definition)>0 then return;end if;
 for i in 1..array_length(old_anchors,1) loop
  if (length(definition)-length(replace(definition,old_anchors[i],'')))/length(old_anchors[i])<>1 then
   raise exception 'Grouped cruise performance anchor % changed',i;
  end if;
  definition:=replace(definition,old_anchors[i],new_anchors[i]);
 end loop;
 execute definition;
end $migration$;

