create or replace function public.rejected_directory_image(url text)
returns boolean language sql immutable strict set search_path = '' as $$
  select btrim(url) = '[object Object]' or url ~* '^[[:space:]]*((https?:)?//)?([^/?#@]*@)?(([a-z0-9-]+[.])*justboys[.]at[.]?([:/?#]|$)|qc-social[.]storage[.]googleapis[.]com/|storage[.]googleapis[.]com/qc-social/|(www[.])?queer-connect[.]com/wp-content/uploads/|agwpullzone[.]b-cdn[.]net/venueplaceholderimgs/)'
$$;

insert into api_private.directory_check_backup(run_day,entity,row_id,field,original)
select (now() at time zone 'Europe/Zurich')::date,'events',id,'images',to_jsonb(images)
from public.events where '[object Object]'=any(images)
on conflict do nothing;

update public.events set images=array_remove(images,'[object Object]')
where '[object Object]'=any(images);
