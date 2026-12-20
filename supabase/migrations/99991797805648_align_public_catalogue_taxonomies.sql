-- 99991797805648_align_public_catalogue_taxonomies
--
-- Reconcile confirmed public catalogue values with their managed vocabularies.

do $news$
declare
  definition text:=pg_get_functiondef('public.news_derive_category()'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('public.news_derive_category()'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  anchor constant text:='  if new.category_canonical is not null and new.category_canonical <> ''general'' then';
begin
  if strpos(code_definition,anchor)=0 then raise exception 'News category rules changed'; end if;
  execute replace(definition,anchor,$canonical$
  new.category_canonical:=case new.category_canonical
    when 'health' then 'health-wellness'
    when 'rights' then 'rights-legal'
    else new.category_canonical end;
$canonical$||anchor);
end
$news$;

update public.news_articles n
set category_canonical=case n.category_canonical
  when 'health' then 'health-wellness'
  when 'rights' then 'rights-legal' end
where n.category_canonical in ('health','rights')
  and n.published_at<=now() and n.archived_at is null and n.duplicate_of_id is null;

-- These categories describe active offers in the event vocabularies.
update public.taxonomy_terms t set is_active=true
where t.taxonomy='service_category' and not t.is_active and t.value in (
  'Accessibility','Administration','Aesthetics','Comfort','Communication','Documentation',
  'Food & Beverage','Logistics','Maintenance','Planning','Safety','Services','Technology','Transport')
  and (exists(select 1 from public.event_amenities a where a.is_active and a.category=t.value)
    or exists(select 1 from public.event_services s where s.is_active and s.category=t.value));

-- Keep the publisher's other amenities and their order.
update public.hotels h set amenities=array(
  select api_private.catalogue_hotel_amenity_slug(value) as slug
  from unnest(h.amenities) with ordinality amenity(value,position)
  group by 1 order by min(position)
)
where h.archived_at is null and not h.safety_gated
  and h.amenities&&array['clothing-optional-accepted','clothing optional accepted','wi-fi','free wifi'];

-- Preserve an explicitly stated profession without inferring a drag subcategory.
insert into public.professions(slug,name,description)
values
  ('drag-performer','Drag performer','Artist who performs in drag.'),
  ('content-creator','Content creator','Person who creates published digital content.'),
  ('tattoo-artist','Tattoo artist','Artist who creates tattoos.')
on conflict (slug) do nothing;

-- The managed marketplace group is lubes. Use the same key in both classifier paths.
do $group$
declare
  definition text:=pg_get_functiondef('public.marketplace_subcategory_group(text,text)'::regprocedure);
  code_definition text:=regexp_replace(pg_get_functiondef('public.marketplace_subcategory_group(text,text)'::regprocedure),
    '--[^'||chr(10)||']*','','g');
  anchor constant text:='THEN ''lubricants''';
begin
  if strpos(code_definition,anchor)=0 then raise exception 'Marketplace group rules changed'; end if;
  execute replace(definition,anchor,'THEN ''lubes''');
end
$group$;

update public.marketplace_listings
set subcategory_group='lubes',department=public.marketplace_department_for_group('lubes')
where subcategory_group='lubricants' and status='active' and archived_at is null and duplicate_of_id is null;
