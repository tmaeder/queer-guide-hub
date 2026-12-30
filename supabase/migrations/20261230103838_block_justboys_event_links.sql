create or replace function api_private.block_justboys_event_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  blocked_host constant text := '^[[:space:]]*((https?:)?//)?([^/?#@]*@)?([a-z0-9-]+[.])*justboys[.]at[.]?([:/?#]|$)';
begin
  if new.website ~* blocked_host then
    new.website := null;
  end if;
  if new.ticket_url ~* blocked_host then
    new.ticket_url := null;
  end if;
  return new;
end;
$$;

create trigger zz_filter_justboys_links
before insert or update of website, ticket_url on public.events
for each row execute function api_private.block_justboys_event_links();

update public.events
set website = website, ticket_url = ticket_url
where website ilike '%justboys.at%' or ticket_url ilike '%justboys.at%';

create trigger zz_filter_justboys_links
before insert or update of website, ticket_url on public.festivals
for each row execute function api_private.block_justboys_event_links();

update public.festivals
set website = website, ticket_url = ticket_url
where website ilike '%justboys.at%' or ticket_url ilike '%justboys.at%';
