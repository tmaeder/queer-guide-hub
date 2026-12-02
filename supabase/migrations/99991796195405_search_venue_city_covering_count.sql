-- Count featured-city venues without fetching wide search documents.
create index concurrently if not exists search_documents_venue_city_count
  on public.search_documents (lower(city)) include (city)
  where entity_type = 'venue';
