-- Display-only addition to the existing admin preview. The event merge's
-- choices, revision, guards, permissions and stored values remain unchanged.
-- Expose only the known date precision and pending-time markers, never full
-- provenance or any private receipt/source content.
do $patch$
declare d text;d_code text;a text;b text;masked text;anchor_pos integer;
begin
 select pg_get_functiondef('public.admin_event_merge_preview(uuid,uuid[])'::regprocedure),
  regexp_replace(pg_get_functiondef('public.admin_event_merge_preview(uuid,uuid[])'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$      'start_date', row_data->'start_date', 'timezone', row_data->'timezone', 'city', row_data->'city',$a$;
 b:=a||$b$
      'end_date', row_data->'end_date',
      'field_provenance', jsonb_build_object(
        'start_date', jsonb_strip_nulls(jsonb_build_object(
          'precision', case when row_data#>>'{field_provenance,start_date,precision}' in ('date','day','minute','datetime') then row_data#>'{field_provenance,start_date,precision}' end,
          'time_status', case when row_data#>>'{field_provenance,start_date,time_status}'='pending' then 'pending' end)),
        'end_date', jsonb_strip_nulls(jsonb_build_object(
          'precision', case when row_data#>>'{field_provenance,end_date,precision}' in ('date','day','minute','datetime') then row_data#>'{field_provenance,end_date,precision}' end,
          'time_status', case when row_data#>>'{field_provenance,end_date,time_status}'='pending' then 'pending' end))),$b$;
 if position(b in d_code)=0 then
  if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Event merge date preview projection anchor changed';end if;
  select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
   into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
  anchor_pos:=strpos(masked,a);
  if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable preview anchor cannot be mapped to original definition';end if;
  execute overlay(d placing b from anchor_pos for length(a));
 end if;
end $patch$;
