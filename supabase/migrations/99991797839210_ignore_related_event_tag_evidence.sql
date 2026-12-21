do $patch$
declare
  definition text:=pg_get_functiondef('api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure);
  marker constant text:='location more events in ';
  anchor constant text:=$old$regexp_replace(regexp_replace(coalesce(p_description,''),$old$;
  replacement constant text:=$new$regexp_replace(regexp_replace(coalesce(
      case when p_type='event' then
        left(p_description,nullif(strpos(lower(p_description),'location more events in '),0)-1)
      end,p_description,''),$new$;
begin
  if strpos(definition,anchor)=0 or strpos(definition,marker)>0 then
    raise exception 'Literal tag description definition changed';
  end if;
  execute replace(definition,anchor,replacement);
end $patch$;

do $test$
begin
  if exists (
    select 1 from (values
      ('event','karaoke','Equality March','Join the Rainbow25 flag contingent. Location More events in Washington DC. Karaoke at Freddie''s.',false),
      ('event','drag','Equality March','Join the Rainbow25 flag contingent. Location More events in Washington DC. Drag brunch at another venue.',false),
      ('event','karaoke','Open Mic','Join us for karaoke. Location More events in Washington DC.',true),
      ('event','drag','Drag Brunch','Location More events in Washington DC. Karaoke at another venue.',true),
      ('event','karaoke','Open Mic','Join us for karaoke in our new location. More events in that series follow.',true),
      ('venue','karaoke','City Bar','We have weekly karaoke. Location More events in Washington DC.',true)
    ) examples(kind,tag,title,body,expected)
    where (api_private.literal_tag_excerpt(kind,tag,title,body) is not null) is distinct from expected
  ) then
    raise exception 'Related listing tag evidence regression';
  end if;
end $test$;
