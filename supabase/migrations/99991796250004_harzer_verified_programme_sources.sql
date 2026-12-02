-- Follow the co-organiser's individual calendar records, including the postponed closing film.
update public.festival_programme_monitors
set source_urls=source_urls || array[
 'https://csdmagdeburg.de/event/?id=30969',
 'https://csdmagdeburg.de/event/?id=30970',
 'https://csdmagdeburg.de/event/?id=30942',
 'https://csdmagdeburg.de/event/?id=30968',
 'https://csdmagdeburg.de/event/?id=30967'
]::text[]
where festival_id=(select id from public.festivals where slug='harzer-queer-film-festival')
  and not ('https://csdmagdeburg.de/event/?id=30942'=any(source_urls));
