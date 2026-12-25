-- Queer places listed on 360.ch that never reached venues: PR #7233 stopped
-- the agenda feed from staging venues, and these rows were rejected with the
-- generic hosts. All 235 rejected /lieu/ pages were read; these three are
-- physical queer places with no live venue row yet:
--
--   Checkpoint Genève  rue de Lausanne 54, Geneva. "Centre de conseil et de
--                      dépistage VIH et IST destinés aux hommes ayant des
--                      relations sexuelles avec des hommes, ainsi qu'aux trans."
--                      Organization 01845985 already exists; the venue links to
--                      it, like Checkpoint Bern / Zürich / Vaud.
--   Qlub Queer         rue de l'Hôtel-de-Ville 8, Martigny. "Espace d'accueil,
--                      de soutien et de visibilité pour les personnes LGBTIQ+
--                      du Bas-Valais."
--   L'Entourloop       Rue du Collège 4, La Chaux-de-Fonds. "Bar LGBT+ friendly."
--
-- Not added: Frauenraum / Queerfeministischer Raum (venue fa92af64 exists);
-- associations without a place of their own (QueerVS, Togayther, Sarigai,
-- Queer Bienne, Antenne LGBTI, Asile LGBTIQ+, Swiss Gay Fetish, Queersicht,
-- Frontrunners Lausanne); hosts whose 360.ch page carries no queer description
-- (Lily Bar, La Queen, Queen Residential Club; Prime's is a sports bar).
-- Coordinates are left to the geocoder; nothing is guessed.

insert into public.venues (name, slug, category, address, postal_code, city, city_id, country, country_id,
                           phone, website, description, tags, organization_id, data_source)
select x.name, x.slug, x.category, x.address, x.postal_code, c.name, c.id, 'CH', c.country_id,
       x.phone, x.website, x.description, x.tags,
       (select o.id from public.organizations o where o.id = x.org_id and o.duplicate_of_id is null),
       'agenda-360-ch'
  from (values
    ('Checkpoint Genève', 'checkpoint-geneve', 'community_center', 'Rue de Lausanne 54', '1202',
     '4a0387c6-8b78-495a-9b75-723b2718935c'::uuid, '+41229064040', 'https://mycheckpoint.ch/fr/emplacement/geneve',
     'HIV and STI testing and counselling centre for men who have sex with men and for trans people. Tests and consultations without an appointment.',
     array['community-center','sexual-health','queer-friendly'], '01845985-6542-49e5-93ab-0335a3ee93af'::uuid),
    ('Qlub Queer', 'qlub-queer', 'community_center', 'Rue de l''Hôtel-de-Ville 8', '1920',
     '018821ce-829b-4df1-a962-ecf5aeafe812'::uuid, null, 'https://qlubqueer.ch/',
     'Drop-in, support and visibility space for LGBTIQ+ people in the Lower Valais, opened after a homophobic attack in 2021.',
     array['community-center','queer-friendly'], null::uuid),
    ('L''Entourloop', 'lentourloop', 'bar', 'Rue du Collège 4', '2300',
     '3fe2419c-3e47-4189-8469-d311b498a643'::uuid, '+41329686832', 'https://www.facebook.com/lentourloopbar',
     'LGBT+ friendly bar with live music, billiards, table football and bar games.',
     array['bar','queer-friendly'], null::uuid)
  ) as x(name, slug, category, address, postal_code, city_id, phone, website, description, tags, org_id)
  join public.cities c on c.id = x.city_id
 where not exists (select 1 from public.venues v
                    where v.duplicate_of_id is null
                      and (v.slug = x.slug
                           or (v.city_id = x.city_id and lower(v.name) = lower(x.name))));

do $verify$
declare v_missing int;
begin
  select count(*) into v_missing
    from (values ('Checkpoint Genève', '4a0387c6-8b78-495a-9b75-723b2718935c'::uuid),
                 ('Qlub Queer', '018821ce-829b-4df1-a962-ecf5aeafe812'::uuid),
                 ('L''Entourloop', '3fe2419c-3e47-4189-8469-d311b498a643'::uuid)) t(name, city_id)
   where exists (select 1 from public.cities where id = t.city_id)
     and not exists (select 1 from public.venues v
                      where v.duplicate_of_id is null and v.city_id = t.city_id and lower(v.name) = lower(t.name));
  if v_missing <> 0 then
    raise exception 'agenda_360_queer_venues_add: % venues missing after insert', v_missing;
  end if;
end $verify$;
