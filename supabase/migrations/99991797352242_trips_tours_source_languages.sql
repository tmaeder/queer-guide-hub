begin;
set local lock_timeout='5s';
-- The source catalogue mixes Italian, French and Spanish into its English feed.
-- Normalize English first; rebuild other locales from that unambiguous source.
do $source_titles$
declare r record;
begin
 for r in
  select t.id,t.event_id,t.title current_title,t.source_name,m.* from public.tour_departures t join (values
  ('mygaytour:tour/viaggio-gruppo-gay-maldive-2027','MALDIVE','Maldives','it'),
  ('mygaytour:tour/viaggio-gruppo-gay-mercatini-di-natale-alsazia-2027','MERCATINI di NATALE in ALSAZIA','Christmas Markets in Alsace','it'),
  ('mygaytour:tour/weekend-gay-barcellona-sitges','Weekend Gay BARCELLONA & SITGES','Gay Weekend in Barcelona & Sitges','it'),
  ('mygaytour:tour/viaggio-gruppo-gay-lapponia-2027','LAPPONIA','Lapland','it'),
  ('mygaytour:tour/viaggio-gruppo-gay-islanda-2027','ISLANDA','Iceland','it'),
  ('mygaytour:tour/weekend-gay-malaga-torremolinos','Weekend Gay MALAGA & TORREMOLINOS','Gay Weekend in Malaga & Torremolinos','it'),
  ('mygaytour:tour/fin-de-semaine-gay-malaga-torremolinos','Fin de Semaine GAY à MALAGA & TORREMOLINOS','Gay Weekend in Malaga & Torremolinos','fr'),
  ('mygaytour:tour/fin-de-semana-gay-paris','14/Mayo/2027 - 16/Mayo/2027 • Fin de Semana GAY en PARÍS','14–16 May 2027 • Gay Weekend in Paris','es'),
  ('mygaytour:tour/viaggio-gruppo-gay-oktoberfest-monaco-2027','GAY OKTOBERFEST a Monaco di Baviera','Gay Oktoberfest in Munich','it'),
  ('mygaytour:tour/weekend-donne-queer-atene','Weekend Donne Queer ATENE','Queer Women’s Weekend in Athens','it'),
  ('mygaytour:tour/weekend-gay-berlino','Weekend Gay BERLINO','Gay Weekend in Berlin','it'),
  ('mygaytour:tour/weekend-gay-vienna','Weekend Gay VIENNA','Gay Weekend in Vienna','it'),
  ('mygaytour:tour/fin-de-semaine-gay-vienne','Fin de Semaine GAY à VIENNE','Gay Weekend in Vienna','fr'),
  ('mygaytour:tour/fin-de-semana-gay-viena','21/Mayo/2027 - 23/Mayo/2027 • Fin de Semana GAY en VIENA','21–23 May 2027 • Gay Weekend in Vienna','es'),
  ('mygaytour:tour/weekend-gay-lisbona','Weekend Gay LISBONA','Gay Weekend in Lisbon','it'),
  ('mygaytour:tour/fin-de-semaine-gay-lisbonne','25/Juin/2027 - 27/Juin/2027 • Fin de Semaine GAY à LISBONNE','25–27 June 2027 • Gay Weekend in Lisbon','fr'),
  ('mygaytour:tour/fin-de-semana-gay-lisboa','Fin de Semana GAY en LISBOA','Gay Weekend in Lisbon','es'),
  ('mygaytour:tour/viaggio-gruppo-gay-messico-2027','MESSICO','Mexico','it'),
  ('mygaytour:tour/viaggio-gruppo-gay-cina-2027','CINA','China','it'),
  ('mygaytour:tour/viaggio-gruppo-gay-isole-faroe-2027','ISOLE FAROE','Faroe Islands','it'),
  ('mygaytour:tour/viaggio-gruppo-capodanno-gay-trentino-alto-adige','Capodanno Gay in TRENTINO - ALTO ADIGE','Gay New Year in Trentino–South Tyrol','it')
  ) m(source_key,original_title,english_title,source_locale) on t.source_key=m.source_key
  where t.title in(m.original_title,m.english_title) for update of t
 loop
  if r.current_title=r.original_title then
   update public.tour_departures set title=r.english_title where id=r.id;
   update public.tour_departures set title_i18n=jsonb_build_object(r.source_locale,r.original_title) where id=r.id;
  end if;
  update public.events set title=case when title=r.original_title then r.english_title else r.source_name||': '||r.english_title end
   where id=r.event_id and data_source='trips-tours' and title in(r.original_title,r.source_name||': '||r.original_title);
 end loop;
end;
$source_titles$;
-- Calendar cards must use the same English title. Only replace untouched imports.
update public.events e set title=case when e.title=t.title_i18n->>'de' then t.title else t.source_name||': '||t.title end from public.tour_departures t
where e.id=t.event_id and e.data_source='trips-tours' and e.title<>t.title
 and e.title in(t.title_i18n->>'de',t.source_name||': '||(t.title_i18n->>'de'));
commit;
