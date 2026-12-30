-- Public destinations only. Keep source records intact for deduplication.
create or replace function public.clean_directory_destination(raw_url text, entity text, field_name text)
returns text language plpgsql immutable strict set search_path = '' as $$
declare
  host text := coalesce(rtrim(public.url_host(regexp_replace(raw_url,'^//','https://')), '.'),'');
  main text := split_part(raw_url, '#', 1);
  pos int := strpos(main, '?');
  params text;
begin
  if host ~ '(^|[.])justboys[.]at$'
    or (host = 'hello.lov.dating' and raw_url like '%/lander/%')
    or (host like '%.adultfriendfinder.com' and raw_url like '%/go/page/landing_page%')
    or (field_name = 'ticket_url' and main ~* '(/ical/?|[.]ics)([?]|$)')
    or (entity in ('events','festivals') and (
      host in ('360.ch','qmeet.nl','queersocialclub.com','qalendar.cz','bern.lgbt','gaybasel.org',
        'agendaq.fr','qcal.app','queer-kalender.nl','display-magazin.ch','outxout.com','gayout.com',
        'kompass.lgbt','gaytravel4u.com','gaytravel4u.de','travelgay.com','agendalgbt.com','guidle.com',
        'gayagenda.ch','sfstation.com','travelgayhotels.com','queer-connect.com','queercalendar.app',
        'siegessaeule.de','patroc.com','spartacus.gayguide.travel')
      or (host = 'misterbandb.com' and main ~* '/(gay-events|gay-pride|pride)/')
      or (host = 'pinkuk.com' and main like '%/events/%')))
    or (host ~ '(^|[.])gaycities[.]com$' and main ~* '/(bars?|bardetail|events|venues|places|hotels|clubs)/')
    or (entity in ('venues','organizations') and (
      host in ('netgay.com.br','gayperu.com')
      or (host = 'gaybasel.org' and main like '%/locations/%')
      or (host = 'agendaq.fr' and main ~* '/((agenda|lieux|businesses|places)/|www[.])')
      or (host = 'bern.lgbt' and entity = 'venues')
      or (host = 'gaygdl.com' and main like '%/patrocinador.php%')))
  then return null; end if;
  if pos = 0 or main !~* '[?&](amp;)?(aff[^=&#]*|subaff[0-9]*|awc|awinaffid|irclickid|clickref|offerit[^=&#]*|aid|label|partner[_a-z]*|marker|tag|ref|pid)=' then return raw_url; end if;

  -- Retain opaque ticket identifiers, fragments, repeated parameters and our partner IDs.
  select string_agg(part,'&' order by ord) into params
  from regexp_split_to_table(substr(main,pos+1),'&(?:amp;)?','i') with ordinality p(part,ord)
  cross join lateral (select lower(split_part(part,'=',1)) as key, substr(part,strpos(part,'=')+1) as val) a
  where part <> '' and not (
    key ~ '^(aff(iliate)?([-_]?(id|code|key|ref|tag|link|source))?|afflky|afftrack|subaff[0-9]*|awc|awinaffid|irclickid|clickref|offerit_code|offerit_conversion_variables[.]subaff)$'
    or (key='aid' and not (host ~ '(^|[.])booking[.]com$' and val='2381426'))
    or (key='label' and host ~ '(^|[.])booking[.]com$' and val !~ '^queerguide-452012(-|$)')
    or (key in ('partner_id','partnerid','partner','partner_code') and not (host ~ '(^|[.])getyourguide[.]com$' and val='2PBDXWH'))
    or (key='marker' and val !~ '^452012([.]|$)')
    or (key='tag' and host ~ '(^|[.])amazon[.]')
    or (key='ref' and host in ('universe.com','events.glistrr.com'))
    or (key='pid' and host like '%.adultfriendfinder.com')
  );
  return left(main,pos-1) || coalesce('?'||params,'') || substr(raw_url,length(main)+1);
end;
$$;

create or replace function public.rejected_directory_image(url text)
returns boolean language sql immutable strict set search_path = '' as $$
  select url ~* '^[[:space:]]*((https?:)?//)?([^/?#@]*@)?(([a-z0-9-]+[.])*justboys[.]at[.]?([:/?#]|$)|qc-social[.]storage[.]googleapis[.]com/|storage[.]googleapis[.]com/qc-social/|(www[.])?queer-connect[.]com/wp-content/uploads/|agwpullzone[.]b-cdn[.]net/venueplaceholderimgs/)'
$$;

create or replace function api_private.clean_imported_directory_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.website := public.clean_directory_destination(new.website,tg_table_name,'website');
  if tg_table_name in ('events','festivals') then
    new.ticket_url := public.clean_directory_destination(new.ticket_url,tg_table_name,'ticket_url');
  elsif tg_table_name in ('venues','hotels') then
    new.booking_url := public.clean_directory_destination(new.booking_url,tg_table_name,'booking_url');
  end if;
  if new.images is not null then
    new.images := array(select url from unnest(new.images) with ordinality i(url,ord)
      where public.rejected_directory_image(url) is not true order by ord);
  end if;
  if tg_table_name in ('events','venues','organizations') then
    if public.rejected_directory_image(new.logo_url) then new.logo_url := null; end if;
  end if;
  if tg_table_name='organizations' then
    if public.rejected_directory_image(new.cover_image_url) then new.cover_image_url := null; end if;
  end if;
  return new;
end;
$$;

lock table public.organizations, public.venues, public.events, public.festivals, public.hotels in share row exclusive mode nowait;

create trigger a00_imported_directory_fields before insert or update of website, ticket_url, images, logo_url
on public.events for each row execute function api_private.clean_imported_directory_fields();
create trigger a00_imported_directory_fields before insert or update of website, ticket_url, images
on public.festivals for each row execute function api_private.clean_imported_directory_fields();
create trigger a00_imported_directory_fields before insert or update of website, booking_url, images, logo_url
on public.venues for each row execute function api_private.clean_imported_directory_fields();
create trigger a00_imported_directory_fields before insert or update of website, images, logo_url, cover_image_url
on public.organizations for each row execute function api_private.clean_imported_directory_fields();
create trigger a00_imported_directory_fields before insert or update of website, booking_url, images
on public.hotels for each row execute function api_private.clean_imported_directory_fields();
