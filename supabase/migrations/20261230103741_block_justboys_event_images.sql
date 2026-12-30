create or replace function api_private.block_justboys_event_images()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  blocked_host constant text := '^[[:space:]]*(https?:)?//([^/?#@]*@)?([a-z0-9-]+[.])*justboys[.]at[.]?([:/?#]|$)';
begin
  if new.images is not null then
    new.images := array(
      select url from unnest(new.images) with ordinality as image(url, position)
      where url is null or url !~* blocked_host
      order by position
    );
  end if;
  if new.logo_url ~* blocked_host then
    new.logo_url := null;
  end if;
  return new;
end;
$$;

create trigger filter_justboys_event_images
before insert or update of images, logo_url on public.events
for each row execute function api_private.block_justboys_event_images();

-- Run existing references through the same filter.
update public.events
set images = images
where images::text ilike '%justboys.at%' or logo_url ilike '%justboys.at%';
