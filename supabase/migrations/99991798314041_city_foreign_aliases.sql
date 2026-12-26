-- City aliases were harvested from the Wikidata entry a city was linked to. For some that was another
-- place: Geneva, Alabama answered to "Genf", Par in Cornwall to "Lutetia", Saint Peters to "Leningrad".
-- Later repairs corrected the link and left the aliases. The city resolver and the CMS search trust them,
-- so content about the other place could be filed here.
--
-- Read on 2026-12-26: every city that has at least five aliases and no Wikidata entry (71), every city
-- whose entry changed after its aliases were stored, and every pair of cities with the same name and
-- mostly the same aliases. Spellings of the same name in other scripts are right for both and stay.
-- Removed aliases are kept in the provenance. The city's own name always stays.
create temp table _alias_fix(slug text,pattern text,keep text) on commit drop;
insert into _alias_fix values
 -- All aliases belong to another place.
 ('geneva-1','.',null),('lugano','.',null),('dundee','.',null),('martin-us-a6862','.',null),('mclean','.',null),
 ('n-yf','.',null),('par-gb-n8jw1','.',null),('saint-peters-gb-y5sot','.',null),('se-mo-0e2v0','.',null),
 ('kos-gr-9jvjc','.',null),('guara','.',null),('valley-falls-us-afg1f','.',null),('santa-rosa','.',null),
 ('tmp-1d97c4a1-8f34-4aa0-a335-6add08871a00','.',null),('campina-es-11vpe','.',null),('ceres-br-qxru0','.',null),
 ('naco','.',null),('rensselaer-us-zccdb','.',null),('koblenz-de-b3qvt','.',null),
 ('mt-shasta','.','^(Mount|Mt\.?) Shasta$'),('salt-lake-city-united-states','.','^(Salt Lake|SLC)$'),
 ('oklahoma-city','.','^(OKC|OK City|Cidade de Oklahoma|Città di Oklahoma|Ciudad de Oklahoma)$'),
 -- Single aliases of another place.
 ('bellevue','Taymar',null),('belmont-us-iv6zo','Schönenberg',null),('cannes-fr-l6853','Écluse',null),
 ('marquette-us-978oo','(Markette|lez)',null),('raleigh-us-nygbl','(County|comté|Condado|contea|Hrabstwo)',null),
 ('swindon-gb-z8tr0','Village',null),('worle','Worleston',null),('sugar-hill','N\.?H\.?$',null),
 ('warren','Salt ?lick',null),('woodland-park','(West Paterson|^WP$)',null),('san-miguel','(Mayumo|Municipality)',null),
 ('san-mart-n','(Libertador|General)',null),('santa-ana','Distri(ct|to)',null),('santa-cruz','(Sta\.|Municipality)',null),
 ('santa-cruz-1','(Sta\.|Municipality)',null),('santa-rosa-1','(Sta\.|Municipality)',null),('joplin','Hazelis',null),
 ('bethlehem-us-ylvwu','Village',null),('newcastle','upon Tyne',null),('wiesbaden-de-v4159','(Cassel|Kastel)',null),
 ('untitled-19','(Heping|hépíng)',null),('hilton-head-island','Wassaw',null),
 -- Things, not names of the city.
 ('ryde','Electoral',null),('blue-mountains','Electoral',null),('pittwater','Electoral',null),
 ('gosford','Electoral',null),('lismore','Electoral',null),('coffs-harbour','Electoral',null),
 ('albany','heritage',null),('moosic','Cemetery',null),('eureka-springs','Dam$',null),('blossburg','Mine$',null),
 ('bethany-beach','canal',null),('gays-mills','Ridge$',null),('city-of-niagara-falls','Council$',null),
 ('warner-robins','Air Park',null),('damascus','Mint of',null);

do $fix$
declare v_cities integer; v_aliases integer;
begin
 create temp table _gone on commit drop as
 select c.id,array_agg(a.alias order by a.alias) aliases,array_agg(a.id) ids
 from _alias_fix f join public.cities c on c.slug=f.slug and c.duplicate_of_id is null
 join public.city_aliases a on a.city_id=c.id
 where a.alias ~* f.pattern and (f.keep is null or a.alias !~* f.keep)
  and public.normalize_name(a.alias)<>public.normalize_name(c.name) and a.alias is distinct from c.name_local
 group by c.id;
 update public.cities c set field_provenance=coalesce(c.field_provenance,'{}'::jsonb)||jsonb_build_object('aliases_removed',
  jsonb_build_object('at',now(),'by','migration:99991798314041','reason','belong to another place','aliases',to_jsonb(g.aliases)))
 from _gone g where g.id=c.id;
 get diagnostics v_cities=row_count;
 delete from public.city_aliases a using _gone g where a.id=any(g.ids);
 get diagnostics v_aliases=row_count;
 raise notice '% aliases removed from % cities',v_aliases,v_cities;

 -- Rogers: text, coordinates and Wikipedia article are Rogers, Arkansas; only the region said Texas.
 update public.cities set region_name='Arkansas' where slug='rogers' and region_name='Texas' and wikipedia_title='Rogers, Arkansas';

 if exists(select 1 from public.city_aliases a join public.cities c on c.id=a.city_id
   where c.slug='geneva-1' and lower(a.alias) in ('genf','genève')) then raise exception 'Geneva, Alabama still answers to Genf';end if;
 if exists(select 1 from public.cities where slug='rogers' and wikipedia_title='Rogers, Arkansas'
   and (region_name='Texas' or region_code='US-TX')) then
  raise exception 'Rogers is still in Texas';end if;
end $fix$;
