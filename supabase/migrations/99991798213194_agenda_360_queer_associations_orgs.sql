-- Queer associations listed on 360.ch as /lieu/ records. They have no place
-- of their own, so they are organizations, not venues. Checked absent before
-- writing (by name and website domain). Each is minted through org_mint and
-- skipped when an organization with the same website domain or name exists.
--
-- Already present, not added: Swiss Gay Fetish (org d716ce2c).
-- Queersicht also has a venue row (3107960c, "Queersicht LGBTI*-Filmfestival")
-- that describes the festival rather than a place; it is left untouched here.
--
-- Websites were checked to answer on 2026-12-25; QueerVS uses queervs.ch (the
-- 360.ch record still names its old domain alpagai.ch, which now redirects).

create temp table _queer_orgs(name text, website text, city_id uuid, role text, description text) on commit drop;
insert into _queer_orgs values
 ('QueerVS', 'https://www.queervs.ch/', '1360a1bc-f631-4831-ae3e-ff5a0b22ff46', 'community',
  'LGBTQIA+ association of the canton of Valais, formerly Alpagai.'),
 ('Togayther', 'https://www.facebook.com/association.togayther', '76df911d-f276-40af-9d4a-0b494cf17dc8', 'community',
  'Neuchâtel association for gay, lesbian, bi and trans people of all ages. Meetings alternate between Neuchâtel and La Chaux-de-Fonds.'),
 ('Sarigai', 'https://sarigai.ch/', '82a52e2b-7974-4a21-a551-40e11e8dadda', 'community',
  'LGBTIQ+ association of the canton of Fribourg.'),
 ('QueerBienne', 'https://www.queerbienne.ch/', '0f9fe48d-c019-4131-894a-be588ea02df5', 'community',
  'LGBTIQ+ association in Biel/Bienne.'),
 ('Antenne LGBTI Genève', 'https://antenne-lgbti.epg.ch/', '4a0387c6-8b78-495a-9b75-723b2718935c', 'support',
  'LGBTI chaplaincy of the Protestant Church of Geneva.'),
 ('Asile LGBTIQ+', 'https://asile-lgbt.ch/', '4a0387c6-8b78-495a-9b75-723b2718935c', 'support',
  'Association supporting LGBTIQ+ asylum seekers and refugees in Switzerland.'),
 ('Queersicht', 'https://queersicht.ch/', 'cbd7c40b-2cc5-418e-bb71-9efe0e1a697c', 'organizer',
  'LGBTIAQ+ film festival in Bern.'),
 ('Frontrunners Lausanne', 'https://www.instagram.com/frontrunners.lausanne/', 'c8b840da-855d-4a58-baf1-a949d0c7460f', 'community',
  'LGBTQ+ running club in Lausanne. Runs start at Vidy in summer and at Ouchy in winter.');

do $mig$
declare r record; v_id uuid; v_country uuid; v_added int := 0;
begin
  perform set_config('app.actor', 'migration:99991798213194_agenda_360_queer_associations_orgs', true);
  for r in select * from _queer_orgs loop
    if exists (select 1 from public.organizations o
                where o.duplicate_of_id is null
                  and (lower(o.name) = lower(r.name)
                       or (r.website !~ '(facebook|instagram)\.com'
                           and o.website_domain = public.org_normalize_domain(r.website)))) then
      raise notice 'agenda_360_queer_orgs: % already exists, skipped', r.name;
      continue;
    end if;
    select country_id into v_country from public.cities where id = r.city_id;
    if not found then
      raise notice 'agenda_360_queer_orgs: city for % absent, skipped', r.name;
      continue;
    end if;
    v_id := public.org_mint(r.name, r.website, r.city_id, v_country, null, r.role,
      jsonb_build_object('source', 'agenda-360-ch', 'by', 'migration:99991798213194'));
    update public.organizations set description = coalesce(description, r.description) where id = v_id;
    v_added := v_added + 1;
  end loop;
  raise notice 'agenda_360_queer_orgs: % added', v_added;
end $mig$;

do $verify$
declare v_missing int;
begin
  select count(*) into v_missing from _queer_orgs q
   where exists (select 1 from public.cities where id = q.city_id)
     and not exists (select 1 from public.organizations o
                      where o.duplicate_of_id is null
                        and (lower(o.name) = lower(q.name)
                             or (q.website !~ '(facebook|instagram)\.com'
                                 and o.website_domain = public.org_normalize_domain(q.website))));
  if v_missing <> 0 then
    raise exception 'agenda_360_queer_orgs: % organizations missing', v_missing;
  end if;
end $verify$;
