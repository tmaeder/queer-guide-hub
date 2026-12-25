-- 360.ch agenda feed committed its /lieu/ records as venues (PR #7233 stopped
-- the producer). Of the 36 venues it INSERTED (2026-12-19..25), each was read
-- against its 360.ch /lieu/ page:
--
-- Archived here (18): generic event hosts with no queer description on 360.ch,
-- no guide pick, no organization link:
--   La Canopée, Le Cube, Zelig, Turnhalle, Süd, Alhambra, Plan B, L'Usine,
--   Gannet, Audio Club, D!Club, Christ Church, Parc des Bastions, Le Klub
--   (no linked events), and, on the owner's decision, Piscine du Lignon, Vidy,
--   RKC, Loco Factory (public pool / theatre / clubs that host queer events).
--   Their events keep venue_id: the event still happened there.
--
-- Kept, deliberately:
--   * queer venues per their 360.ch page: Lestime (lesbian centre), Livresse
--     (LGBT café-bookshop), Nathan (gay bar), Cruising Canyon (gay sex club),
--     Pink Beach Sauna, Juragai, Groupe Santé Genève (HIV association),
--     MAD (hosts the weekly gay tea dance GameBoy).
--   * Aqualis (gay sex-party club), and hosts with linked queer events
--     (same convention as Kino Rex / Rote Fabrik): Hôtel MOXY, Pavillon ADC,
--     Le Romandie.
--   * Geneva Frontrunners is a running club, not a place (107 upcoming
--     sessions). Organization disposition is a separate change.
--   * the 4 inserted rows already merged away, and the 43 pre-existing venues
--     360.ch only UPDATED.
--
-- Reversible: review_status/seo_indexable before values are stamped at
-- enrichment_status.agenda_360_host_archive. Undo = restore those two columns.
-- Rows that moved since review (no longer approved, or merged)
-- are skipped, not forced.

create temp table _host_archive(id uuid primary key, name text) on commit drop;
insert into _host_archive values
 ('4de199de-9eb6-465c-bf42-715196c162a7','La Canopée'),
 ('1da65434-5660-4aa5-a107-79d69d57729d','Le Cube'),
 ('1c9bb04a-c0d0-4a28-827a-9141d637837d','Zelig'),
 ('ef37ccd8-d099-49ed-a81a-0d029255310b','Turnhalle'),
 ('4e21e7b6-3385-44af-92cc-14bfb7e19329','Süd'),
 ('2bffd994-8385-4c3a-8fac-5f3d20b0aacd','Alhambra'),
 ('5430dec3-1d3f-442e-b572-686ea4637897','Plan B'),
 ('8404e237-740a-4b73-98b5-f17ad61b1736','L’Usine'),
 ('f0812aa8-64f6-4aea-a599-0688e48a81d3','Gannet'),
 ('83d4dae2-0089-404a-8bb7-ee2bb2816659','Audio Club'),
 ('bfa5fdab-ae59-4b54-939d-1a682626447c','D!Club'),
 ('1d8da18c-6005-4e28-8302-cda50c4e5b3b','Christ Church'),
 ('5a91436a-625c-43cc-bff5-75c5631a8ebc','Parc des Bastions'),
 ('de80e131-8dbb-450a-8b29-3595818e097b','Le Klub'),
 ('f77f9ee5-a51d-42d1-917f-a858b1de79b4','Piscine du Lignon'),
 ('ae0c1fae-e42e-4230-9087-745faee7b79c','Vidy'),
 ('77a82b9f-4146-4b5e-8ea0-dd16b9211da5','RKC'),
 ('c46a169d-3de2-463b-82e6-591d982cec56','Loco Factory');

do $pre$
declare r record;
begin
  for r in select h.name, v.review_status, v.duplicate_of_id
           from _host_archive h left join public.venues v on v.id = h.id
  loop
    if r.review_status is distinct from 'approved' or r.duplicate_of_id is not null then
      raise notice 'agenda_360_host_archive: skipping % (status %, merged %)',
        r.name, r.review_status, r.duplicate_of_id is not null;
    end if;
  end loop;
end $pre$;

select set_config('app.actor', 'migration:99991798217753_agenda_360_generic_host_venues_archive', true);

update public.venues v set
  review_status = 'archived',
  seo_indexable = false,
  enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object(
    'agenda_360_host_archive', jsonb_build_object(
      'at', now(),
      'reason', 'generic_event_host_from_agenda_360_ch',
      'by', 'migration:99991798217753',
      'before', jsonb_build_object('review_status', v.review_status, 'seo_indexable', v.seo_indexable))),
  updated_at = now()
from _host_archive h
where v.id = h.id
  and v.review_status = 'approved'
  and v.duplicate_of_id is null;

do $verify$
declare v_bad int; v_done int;
begin
  -- P1: no listed row is still published.
  select count(*) into v_bad
  from _host_archive h join public.venues v on v.id = h.id
  where v.duplicate_of_id is null and v.review_status = 'approved';
  if v_bad <> 0 then
    raise exception 'agenda_360_host_archive P1 failed: % generic hosts still approved', v_bad;
  end if;

  -- P2: every archived row carries its undo snapshot.
  select count(*) into v_bad
  from _host_archive h join public.venues v on v.id = h.id
  where v.review_status = 'archived'
    and not (v.enrichment_status #> '{agenda_360_host_archive,before}' ? 'review_status');
  if v_bad <> 0 then
    raise exception 'agenda_360_host_archive P2 failed: % archived rows lack the before snapshot', v_bad;
  end if;

  -- P3: the kept queer venues were not swept.
  select count(*) into v_bad from public.venues v
  where v.id in ('43f5d6cf-b880-4110-9993-fdb35a59fbdd','da6a8425-f6c6-48eb-bb87-c76460af6306',
                 'c755edcb-2e12-4869-a867-f8325332ddc0','95d5804a-3868-45eb-9e9b-dbfdaef9da01',
                 '206d536e-ce03-46a0-a611-bcd189508e59','e51d3889-810e-4f26-bd32-4b3727d2257d',
                 'f8346084-0907-4a83-8a9c-98374e2075a9','8ef5aa59-f130-49f8-a32c-b7ce6e7a9e64')
    and v.enrichment_status ? 'agenda_360_host_archive';
  if v_bad <> 0 then
    raise exception 'agenda_360_host_archive P3 failed: % kept venues were archived', v_bad;
  end if;

  select count(*) into v_done from public.venues v
  where v.id in (select id from _host_archive) and v.review_status = 'archived';
  raise notice 'agenda_360_host_archive: % of 18 archived', v_done;
end $verify$;
