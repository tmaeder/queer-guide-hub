-- Correct only the two already-reviewed public spellings in the existing city.
-- Source: official municipality https://prefeitura.sp.gov.br/w/carnaval-de-rua-2027-tem-780-blocos-inscritos-alta-de-quase-14-em-rela%C3%A7%C3%A3o-a-2026-veja-hor%C3%A1rios-e-trajetos
-- No relocation, event-date, publication, visibility, or identity changes.
do $fix$
declare
  v_expected integer;
begin
  select count(*) into v_expected
  from public.events e
  join public.cities c on c.id = e.city_id
  where (e.id, e.slug) in (
    ('4659af11-2a5c-4d20-9276-e119b4a8bcf9'::uuid, 'high-carnival-festival-s-o-paulo-2027'),
    ('d655e340-c72c-4dac-8e4a-ec6ef7bf0db1'::uuid, 'komplexo-tempo-karnaval-sao-paulo-2027')
  )
  and c.id = '01111a29-40ee-4497-82e5-a1be74bf93ba'::uuid
  and c.wikidata_qid = 'Q174' and c.name = 'São Paulo'
  and e.duplicate_of_id is null and e.is_public is true
  and e.safety_gated is false and e.gated_location_private is false
  and e.status = 'active' and e.review_status = 'approved'
  and e.city in ('Sao Paulo', 'São Paulo');
  if v_expected <> 2 then
    raise exception 'Expected two eligible public São Paulo spelling records';
  end if;

  update public.events e
  set city = 'São Paulo'
  from public.cities c
  where c.id = e.city_id and c.name = 'São Paulo' and c.wikidata_qid = 'Q174'
  and (e.id, e.slug) in (
    ('4659af11-2a5c-4d20-9276-e119b4a8bcf9'::uuid, 'high-carnival-festival-s-o-paulo-2027'),
    ('d655e340-c72c-4dac-8e4a-ec6ef7bf0db1'::uuid, 'komplexo-tempo-karnaval-sao-paulo-2027')
  )
  and e.city_id = '01111a29-40ee-4497-82e5-a1be74bf93ba'::uuid
  and e.duplicate_of_id is null and e.is_public is true
  and e.safety_gated is false and e.gated_location_private is false
  and e.status = 'active' and e.review_status = 'approved'
  and e.city = 'Sao Paulo';

  select count(*) into v_expected
  from public.events e join public.cities c on c.id = e.city_id
  where c.name = 'São Paulo' and c.wikidata_qid = 'Q174'
  and (e.id, e.slug) in (
    ('4659af11-2a5c-4d20-9276-e119b4a8bcf9'::uuid, 'high-carnival-festival-s-o-paulo-2027'),
    ('d655e340-c72c-4dac-8e4a-ec6ef7bf0db1'::uuid, 'komplexo-tempo-karnaval-sao-paulo-2027')
  )
  and e.city_id = '01111a29-40ee-4497-82e5-a1be74bf93ba'::uuid
  and e.duplicate_of_id is null and e.is_public is true
  and e.safety_gated is false and e.gated_location_private is false
  and e.status = 'active' and e.review_status = 'approved'
  and e.city = 'São Paulo';
  if v_expected <> 2 then
    raise exception 'São Paulo spelling correction verification failed';
  end if;
end
$fix$;
