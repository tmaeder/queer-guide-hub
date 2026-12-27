-- Map positions for 41 venues that had an exact address but no coordinates.
--
-- The Photon geocoder is retired and the daily Overture run
-- (scripts/data-quality/open-geocoding) leaves these rows: their address points
-- carry a licence that is not on its list, or no postcode. All 41 points come
-- from Overture Addresses release 2026-12-16.0 and match street, house number
-- and country, plus the postcode or, where the dataset has none, the city.
--
-- Licences are public domain (US local government data, PDDL-1.0,
-- DL-DE-ZERO-2.0) or already accepted by the daily run. Points with an unclear
-- or attribution-only licence are not included. Dataset, licence and address id
-- are stored in enrichment_status.geocode.
--
-- One match was left out by hand: agrioma-group-llc, a private apartment.
-- Fill only: a row that has coordinates or a changed address by now is skipped.

create temporary table _open_address_points on commit drop as
select * from (values
    ('178a7d35-6d55-4773-a52c-6ff2c25db990'::uuid, 'cafe-freiraum', 'Kortumstraße 143', 51.485781, 7.219844, '938109e4-4250-4ba6-8c43-a659d51d8997', 'de/nw/statewide', 'DL-DE-ZERO-2.0'),
    ('0bb69644-2c2f-4d81-954d-d4201b321f94'::uuid, 'jerseys-mikes', '2496 Riva Rd Unit 440', 38.982356, -76.544885, '1ab03ba1-1aaa-405f-81c0-15a8fadff841', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('edcb623c-d872-40e3-b5b3-d6163a5c68b2'::uuid, 'mackenzie-river-pizza-co', '103 Alaska Frontage Rd', 45.766393, -111.184128, 'a0ac7efc-a6cf-4ec7-81c4-686fc4bec62a', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('bc52adf7-9878-43c1-b781-d1e8feb72fcd'::uuid, 'vivent-health-beloit', '136 West Grand Avenue suite 290, Beloit, WI 53511, USA', 42.501042, -89.037502, 'd034ac7d-b6fd-4154-9458-4570b45c0c51', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('9770b97f-35bc-4da7-8315-a9a2e36cdb6b'::uuid, 'richard-zieman-attorney-at-law', '1860 El Camino Real, Suite 438A, Burlingame, California, 94010', 37.596471, -122.384218, '71635e56-3e4e-497e-a15c-b83502d31c34', 'us/ca/san_mateo', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('f64ae0e0-da16-49ae-b27a-7294765bea31'::uuid, 'boar-s-rut-men-s-campground', '2155 Maul Road, Camden, AR 71701', 33.596540, -92.875647, 'd4382f0a-396d-4334-b71f-d02cd0cab2e0', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('e72589fd-2504-44df-b9d9-ca32b3950acb'::uuid, 'carmel-river-inn-and-cottages-carmel-ca', '26600 Oliver Rd, Carmel-By-The-Sea, CA 93923, USA', 36.537234, -121.913258, '6d4ace40-a014-44aa-bd39-e5b565997ac7', 'us/ca/monterey', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('04241324-d232-4664-89e1-a7a67ecafdb5'::uuid, 'am-pm-2', '6890 Portal Way, Ferndale, WA 98248', 48.891383, -122.600842, '08a63be6-e369-4cab-98b0-ab9853bdb725', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('c41a18fe-4adf-416e-b045-f765e37a0496'::uuid, 'silverwood-lake-state-recreation-area', '14651 Cedar Cir, Hesperia, California', 34.286906, -117.358945, '6a659227-b0ae-4dac-b856-7ba1cc4cfcaf', 'us/ca/san_bernardino', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('5c855608-ff85-4ed9-8694-8ea40d3e82e6'::uuid, 'tennessee-williams-museum', '513 Truman Ave, Key West, Florida Keys, Florida', 24.551391, -81.798822, 'be3d5358-7c7a-4823-a4ad-3fe3e3718fc2', 'us/fl/monroe', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('b3c55ff9-70b8-46b2-b2be-6f5ab0d39710'::uuid, 'the-cabaret-at-la-te-da', '1125 Duval St, Key West, Florida Keys, Florida', 24.549628, -81.798136, '728df38d-6d12-44b3-8fcb-d8e5bfdc35e0', 'us/fl/monroe', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('615bf6d9-0407-47ee-b5e5-775d80340f1d'::uuid, 'fantasy-fest', '1111 12th St Ste 211, Key West, Florida Keys, Florida', 24.564478, -81.768637, '08e98961-24ad-4909-a72d-05ad2fc2e1fd', 'us/fl/monroe', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('c3738330-9773-41c9-a0c5-5c878d448a8c'::uuid, 'backward-flag-brewing-co', '699 Challenger Way, Forked River, New Jersey 08731, USA', 39.824997, -74.206725, '8266c4ab-882e-4b15-b3b2-52a2bda0bf08', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('8b3242cb-4015-459a-abbe-2d4adf44105b'::uuid, 'the-lady-s-room', '9057 Ulmerton Road, Largo, FL 33771, USA', 27.895123, -82.764841, '4e3f7eb4-e411-470a-a075-504eeb4a64fa', 'us/fl/pinellas', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('735c8fb9-6273-48bc-bc8a-0564f49c405d'::uuid, 'village-guest-suite', '4312 F St, Amana, IA 52203, USA', 41.801815, -91.872882, 'bff8fa00-9e6c-44bf-8b91-5d587477e3c5', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('b0092f25-ef3e-4309-9345-70428957cc29'::uuid, 'somewhere-in-time-1', '804 West North Street', 40.742836, -84.116854, 'd36a4d95-7cf4-49e1-85e5-61164758796e', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('9e8ddcdd-7d03-4347-8a01-3c1d12b30681'::uuid, 'dr-clifford-king-m-d-ph-d', '2275 Deming Way suite 200, Middleton, WI 53562, USA', 43.099230, -89.518422, '06d4b77f-4075-4f6e-9bbd-3d52e807aa3f', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('72f971f5-85e9-4bf4-8791-0b3862cbada5'::uuid, 'surfside-inn', '685 Old Montauk Highway, Montauk', 41.027078, -71.963082, '6025d27b-790c-4084-b424-395f24f1ce25', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('23572e22-08bc-40f9-9313-23018e6b5c05'::uuid, 'jon-henry-general-store', '9383 North Congress Street, New Market, VA, USA', 38.648126, -78.671870, '8e8b18bf-eb47-4311-97a8-8ba962108a80', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('30de5414-2e23-4b58-a775-386be44d2f46'::uuid, 'lavender-seniors-of-the-east-bay', '4100 Redwood Rd, Suite 20A #240, Oakland Hills, Oakland, California, 94619', 37.798265, -122.182644, '029cfdd5-4446-4597-acf7-b3ac57ebbea1', 'us/ca/alameda', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('a8ef98ec-3e64-4e8c-991e-e9727876b04f'::uuid, 'east-bay-aids-center-ebac', '3100 Summit Street, 2nd Floor @ Alta Bates Medical Center, Oakland, California, 94609', 37.820229, -122.264152, '831ab5d6-9488-4b63-820e-1e5726d414e2', 'us/ca/alameda', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('b7d98530-f793-443f-8d9e-02d57a2d864a'::uuid, 'india-b-gomez-ph-d', '2940 Summit St, Ste 2D, Temescal, Oakland, California, 94609', 37.818392, -122.264283, '41bf8d2d-27fa-408d-bfd2-e1bbbf9c5476', 'us/ca/alameda', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('100a624e-1d3b-410f-862c-7eaca0ef022c'::uuid, 'bay-area-physical-therapy', '380 Civic Drive, Suite 100, Pleasant Hill, California, 94523', 37.962625, -122.072099, '0323f8e4-acf0-4497-a9e2-456ebc63ce15', 'us/ca/contra_costa', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('290cf028-51c9-4d5c-a0c9-8182a1cfb27e'::uuid, 'kyanite-consulting', '511 Spur Ridge, Princeton, TX, USA', 33.154715, -96.511055, 'e1c17042-8c97-4e40-b62b-d3c0a13b03cf', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('ee784ba0-c4fd-45df-9826-3a8d3d118a47'::uuid, 'hackensack-meridian-health-theatre-red-bank', '99 Monmouth Street', 40.348916, -74.070180, '21748483-977c-4589-a172-85e4e6b083fa', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('15bc13dd-a234-48ff-b6c9-4927c1142130'::uuid, 'curative-care-center-rockledge', '1978 Rockledge Blvd suite 103, Rockledge, FL 32955, USA', 28.324177, -80.715711, '75076b5e-687f-41c1-9807-d16af7ef105b', 'us/fl/brevard', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('fbf52986-da8a-28b2-ca0c-fbad8a7f207c'::uuid, 'the-polished-pigeon-san-diego', '1450 Market St', 32.711803, -117.150991, '44e611a2-b08a-4d9b-8432-0be4ec8bdfed', 'us/ca/san_diego', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('7d87f492-abf7-4d7f-a6e6-a668ea04c513'::uuid, 'aids-legal-referral-panel', '1663 Mission Street, Suite 500, SoMa, San Francisco, California, 94103', 37.771147, -122.419191, '1bbdae11-0d86-4e84-bf04-48e3a7027139', 'us/ca/san_francisco', 'PDDL-1.0'),
    ('5db4c5b0-eed0-40c1-8bec-9866b92f2b7c'::uuid, 'health-trust', '3180 Newberry Drive, Suite 200, Willow Glen, San Jose, California, 95118', 37.273189, -121.880159, '9ad29565-5108-4a13-97fd-a81d2159d769', 'us/ca/santa_clara', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('c70121df-e77e-40c9-b56e-a24c9db45d4b'::uuid, 'seniors-at-home-san-rafael', '600 5th Avenue, @ Dr. George Sugarman Swift Building, San Rafael, California, 94901', 37.973207, -122.520675, '027a123e-7f14-4c9a-93ee-86f9338c1c48', 'us/ca/marin', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('cdf28013-a891-448f-b125-1a4c6d7ff8e9'::uuid, 'sculpted-body-studio', '2416 San Ramon Valley Blvd, Suite 200, Located Inside Ma Jolie Salon, San Ramon, California, 94583', 37.774895, -121.975170, '5374caa0-5f3d-4cb8-b84e-dd43799b0d3a', 'us/ca/contra_costa', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('6e327563-a4c7-4f05-931b-85c6e2faee32'::uuid, 'bj-s-wholesale-club', '124 Allensville Road', 35.880482, -83.567804, 'b56fa0ee-8619-480a-a104-48882a9939b1', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('c56f30d8-f534-491f-bca0-48c4d0385564'::uuid, 'up4drea', '1135 North Bragg Boulevard, Spring Lake, NC, USA', 35.180883, -78.984718, 'e90c9ba2-c0e1-4ac7-b3e4-7054b2b69334', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('6a18b469-ddc4-47da-ae19-79a42dc5b03a'::uuid, 'psychic-reality', '345 Georgia St, @ The Corner Of Marin, Vallejo, California, 94590', 38.100992, -122.256856, '9fb2a838-f758-4e71-9e4e-21e0046b476f', 'us/ca/solano', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('54a7f13e-37b9-4598-b5d8-a09bc7946373'::uuid, 'lord-higel-house', '409 Granada Ave', 27.098504, -82.451482, 'ffa69021-4a9d-4c49-980a-72d5241695eb', 'us/fl/sarasota', 'LicenseRef-Public-Domain-US-FL-Law'),
    ('7a00aa61-3f01-49ac-9113-41bf8295cab5'::uuid, 'crane-center-for-transgender-surgery-austin', '4407 Bee Cave Rd suite 612, Austin, Texas 78746, USA', 30.285993, -97.813341, '4d552955-cc54-49f5-bbc7-08a24c9d5675', 'National Address Database', 'LicenseRef-Public-Domain-US'),
    ('3b61e45c-7ba3-45dc-8ab7-8df5d4b46aba'::uuid, 'wilbur-hot-springs', '3375 Wilbur Springs Rd, Williams, California', 39.037469, -122.422456, '1b646d8c-1019-4174-bfde-d7ba6b2a873c', 'us/ca/colusa', 'LicenseRef-Public-Domain-US-CA-Law'),
    ('1e7d93eb-2cf6-407e-ad4a-4abe389af900'::uuid, 'hostal-alem-do-horizonte', 'Patricio Lynch 1433, 1101432 Iquique, Tarapacá, Chile', -20.221727, -70.151743, '0f49fe93-60db-4ad9-bd6c-ab8ec3a8042f', 'cl/countrywide', 'CC-BY-4.0'),
    ('1d8f12ae-a22a-4669-ad83-7566820fae9e'::uuid, 'hotel-carpa-manzano', '336 Lautaro Navarro, Magallanes', -53.156552, -70.899155, '3dceae28-47e7-4327-9d8d-cafacf98b0db', 'cl/countrywide', 'CC-BY-4.0'),
    ('8669b4f0-ff6a-4b88-8d91-0df63be9e739'::uuid, 'fortezza-da-basso', 'Viale Filippo Strozzi 1', 43.780731, 11.248820, '07bf701d-4307-4621-8688-1425fa2258f6', 'it/countrywide', 'CC-BY-4.0'),
    ('24d9866c-24d0-4fb3-b275-d756720e0eaf'::uuid, 'le-borette-bioagriturismo', '400 Contrada Schito, Schito-case Duca', 43.032990, 13.333810, '4ec0b6d4-e820-47e7-af69-8aebe230bea0', 'it/countrywide', 'CC-BY-4.0')
) as p(id, slug, address, latitude, longitude, point_id, dataset, license);

do $mig$
begin
  perform set_config('app.actor', 'migration:99991798372516_open_address_venue_points', true);

  update public.venues v
     set latitude = p.latitude,
         longitude = p.longitude,
         enrichment_status = coalesce(v.enrichment_status, '{}'::jsonb) || jsonb_build_object('geocode',
           jsonb_build_object('state', 'accepted', 'source', 'overture-addresses', 'release', '2026-12-16.0',
                              'id', p.point_id, 'dataset', p.dataset, 'license', p.license,
                              'at', '2026-12-27T11:35:00Z'))
    from _open_address_points p
   where v.id = p.id
     and v.duplicate_of_id is null
     and v.latitude is null and v.longitude is null
     and v.address = p.address;
end
$mig$;

do $verify$
declare
  v_missing int;
begin
  select count(*) into v_missing
    from _open_address_points p
    join public.venues v on v.id = p.id
   where v.duplicate_of_id is null
     and v.address = p.address
     and (v.latitude is null or v.longitude is null);
  if v_missing <> 0 then
    raise exception 'open address points: % venues still lack coordinates', v_missing;
  end if;
end
$verify$;
