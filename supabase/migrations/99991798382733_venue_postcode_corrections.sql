-- 26 venue postcodes that contradict the venue's own address.
--
-- Found while matching venues without a map position against Overture Addresses
-- 2026-12-16.0: street and house number matched, the postcode did not. All 50
-- such rows were read by hand. Evidence per row:
--   address        the venue's own address text states this postcode, and the
--                  address point agrees (15)
--   address point  the address has no postcode; the only matching point in the
--                  city has this one (7)
--   web            checked against the official or tourism listing (4): Hallenbad
--                  Rialto 4054 (bs.ch), Maritime Museum V8W 3M6 (mmbc.bc.ca),
--                  Villa Merian 4052 Muenchenstein (basel.com), Blu on the
--                  Water 02818 (visitrhodeisland.com)
--
-- The other 24 are not touched: no postcode stored, stored one not disproved, or
-- the city link itself is wrong (haz-queer-zuerich-1, wilsch-winterthurer-lesben-
-- und-schwule, kysthotellet, foley-square). Guarded on the old value.

create temporary table _venue_postcodes on commit drop as
select * from (values
    ('02505641-56bb-4a03-8581-d0a4aeeaa715'::uuid, 'aspen-mountain-lodge', '81612', '81611', 'address'),
    ('13ec681e-53ee-413c-aacf-42137980da7a'::uuid, 'bar-st-matthew-s-1', 'G1R 3P4', 'G1R 5M2', 'address'),
    ('1b9dcd90-8780-4d69-a2e9-045b6e52aff7'::uuid, 'pride-community-center-of-north-central-florida', '32605', '32606', 'address'),
    ('1d7d3868-8db4-433f-a7f5-6c53fd068bda'::uuid, 'dimensions-health-services-for-queer-youth', '94103', '94114', 'address'),
    ('1df70abf-a87e-4673-895f-1e0e3b3d2bfc'::uuid, 'home2-suites-by-hilton-youngstown-west-austintown', '44440', '44515', 'address'),
    ('5e2905ce-4279-4e76-812b-0edc38d87d5d'::uuid, 'cheer-san-francisco', '94103', '94114', 'address'),
    ('60c66b4e-7320-4df4-a210-b8acfd8b571a'::uuid, 'cedar-springs-tap-house-1', '75242', '75219', 'address'),
    ('7c841c56-9a03-42ea-983f-2720a6e46b3e'::uuid, 'shanti-project', '94103', '94109', 'address'),
    ('a24e7e46-9a60-41bd-8890-4640095ffb87'::uuid, 'marley-m-taylor-d-p-m', '94022', '94024', 'address'),
    ('a8370ead-41ea-4781-b99f-cc15749f1220'::uuid, 'san-francisco-community-health-center', '94103', '94109', 'address'),
    ('d37c563e-c3f3-49b3-a9a6-9357ea9ced9b'::uuid, 'poison-girl', '77002', '77006', 'address'),
    ('dea165f5-f095-4237-89c2-32876e91528f'::uuid, 'twin-ponds-lodge', '04926', '04910', 'address'),
    ('e1b9e40c-45f8-4569-a96f-542dd34346f4'::uuid, 'aguilas', '94103', '94102', 'address'),
    ('f00d489d-9da1-455d-b0a7-66c4f4598cd9'::uuid, 'qwocmap-queer-women-of-color-media-arts-project', '94103', '94129', 'address'),
    ('f49ceca9-8ecf-4f54-8055-afa3303cde8d'::uuid, 'seniors-at-home-san-mateo', '94401', '94404', 'address'),
    ('2a38ac02-da3c-4a54-bda7-4d2659e11d21'::uuid, 'lolo-hawaiian-bbq', '84508', '84058', 'address point'),
    ('2c539552-5b08-4370-8ee8-f29cae22957d'::uuid, 'nouria-irving', '04268', '04270', 'address point'),
    ('41d37911-6b0e-486b-87f2-a8d3fbf3b894'::uuid, 'flying-j-truck-stop', '46356', '46341', 'address point'),
    ('71683078-52de-4f29-8159-012fd7bce5d5'::uuid, 'art-cinema-offoff', '1120', '9000', 'address point'),
    ('92a2bf6e-3f74-482b-a1b7-87b08fd7fa76'::uuid, 'pembroke-travel-plaza', '14056', '14036', 'address point'),
    ('9dad4399-6794-43f3-a724-44a214610163'::uuid, 'sidecar-doughnuts-and-coffee', '92101', '92130', 'address point'),
    ('df29fbc1-bc9a-4239-ba2d-e173724d7b07'::uuid, 'adelante-healthcare-wickenburg', '85358', '85390', 'address point'),
    ('299536ec-1144-4666-ad2d-cd3173aa8ee4'::uuid, 'rialto', '4045', '4054', 'web'),
    ('9300d7f4-676f-4fc8-bafd-c040d32be818'::uuid, 'the-maritime-museum-of-british-columbia', 'V8W 1N8', 'V8W 3M6', 'web'),
    ('17310519-66fd-4a5b-a489-6df42603ea3e'::uuid, 'villa-merian', '4142', '4052', 'web'),
    ('cc3f7442-fe02-4102-8661-83ff8b88184d'::uuid, 'blu-on-the-water', '02840', '02818', 'web')
) as p(id, slug, old_code, new_code, evidence);

do $mig$
begin
  perform set_config('app.actor', 'migration:99991798382733_venue_postcode_corrections', true);
  update public.venues v
     set postal_code = p.new_code
    from _venue_postcodes p
   where v.id = p.id and v.postal_code = p.old_code;
end
$mig$;

do $verify$
declare
  v_left int;
begin
  select count(*) into v_left
    from _venue_postcodes p join public.venues v on v.id = p.id and v.postal_code = p.old_code;
  if v_left <> 0 then
    raise exception 'venue postcodes: % rows still carry the old value', v_left;
  end if;
end
$verify$;
