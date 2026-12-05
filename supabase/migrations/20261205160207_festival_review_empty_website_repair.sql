update public.festivals set website=null where slug='mexico-city-gay-pride' and website='null';
do $$ begin assert not exists(select 1 from public.festivals where website='null'),'Malformed empty website remains'; end $$;
