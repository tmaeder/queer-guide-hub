do $patch$
declare
  target regprocedure;
  definition text;
  code_definition text;
  marker constant text:='location more events in ';
  anchor constant text:=$old$coalesce(p_description,'')$old$;
  replacement constant text:=$new$coalesce(
      case when p_type='event' then
        left(p_description,nullif(strpos(lower(p_description),'location more events in '),0)-1)
      end,p_description,'')$new$;
begin
  foreach target in array array[
    'api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure,
    'public.entity_tag_candidates(text,text,text,text)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(target);
    code_definition:=regexp_replace(pg_get_functiondef(target),'--[^'||chr(10)||']*','','g');
    if strpos(code_definition,anchor)=0 or strpos(code_definition,marker)>0 then
      raise exception 'Event tag description definition changed for %',target;
    end if;
    execute replace(definition,anchor,replacement);
  end loop;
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
  if exists (
    select 1 from public.entity_tag_candidates('event','Equality March',
      'Join the Rainbow25 flag contingent. Location More events in Washington DC. Karaoke at Freddie''s.',
      'https://example.org/events/equality-march') where slug='karaoke'
  ) or not exists (
    select 1 from public.entity_tag_candidates('event','Open Mic',
      'Join us for karaoke. Location More events in Washington DC.',
      'https://example.org/events/open-mic') where slug='karaoke'
  ) then
    raise exception 'Related listing tag suggestion regression';
  end if;
end $test$;
