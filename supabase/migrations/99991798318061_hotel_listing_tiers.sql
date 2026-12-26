-- /hotels lists 12 rows from the old `hotels` table while about 9,400 public hotels sit in `venues`,
-- most of them mainstream hotels imported from one directory. This is the data half of moving the page to
-- venues; no page reads any of it yet. Four parts:
--
-- 1. hotel_queer_evidence: what the listing itself says about queer guests, read by hand on 2026-12-26.
--      queer       run for or by queer people, or for men / women only
--      welcoming   the listing names queer guests, but the house is for everyone
--      none        the only signal was a stray tag or word
--      not_lodging a pub, bar or agency with "Hotel" in the name; never listed as a hotel
--    A house nobody has read has no row. service_role only: it also covers login-only venues.
-- 2. hotel_listing_tier(): 1 = queer or welcoming, 2 = has a real description or its own photo, 3 = only
--    listed, NULL = not lodging. "X is a hotel in Y" and the import's placeholder picture are not details.
-- 3. Merges hotels stored twice: same name at the same address (spelled differently), or at the same spot
--    with the same phone or website. Same name but another house number stays apart. Reversible with
--    unmerge_venues. The kept row takes over what only the other one had.
-- 4. Carries over details that only the old `hotels` rows held.
create table if not exists public.hotel_queer_evidence (
  venue_id uuid primary key references public.venues(id) on delete cascade,
  kind text not null check (kind in ('queer','welcoming','none','not_lodging')),
  note text,
  reviewed_by uuid,
  reviewed_at timestamptz not null default now()
);
alter table public.hotel_queer_evidence enable row level security;
revoke all on public.hotel_queer_evidence from public,anon,authenticated;
grant select,insert,update,delete on public.hotel_queer_evidence to service_role;
comment on table public.hotel_queer_evidence is 'Hand-read verdict on a hotel venue''s queer connection. No row = not read. service_role only.';

create or replace function public.hotel_listing_tier(p_kind text,p_description text,p_images text[])
returns smallint language sql immutable parallel safe set search_path to '' as $$
 select case
  when p_kind='not_lodging' then null
  when p_kind in ('queer','welcoming') then 1
  when length(btrim(coalesce(p_description,'')))>=40
   and p_description !~ '^.{1,140} is (an? (hotel|venue) in|listed under) .{1,90}$' then 2
  when exists(select 1 from unnest(p_images) i where i ~ '^https?://' and i !~* 'placeholder') then 2
  else 3 end::smallint
$$;
revoke all on function public.hotel_listing_tier(text,text,text[]) from public,anon,authenticated;
grant execute on function public.hotel_listing_tier(text,text,text[]) to service_role;

do $hotels$
declare r record; d public.venues; v_stub constant text:='^.{1,140} is an? (hotel|venue) in .{1,90}$'; v_bad int;
begin
 perform set_config('app.actor','migration:99991798318061_hotel_listing_tiers',true);

 create temp table _pairs on commit drop as select * from (values
   (1,'8d924cac-873f-4197-a298-953c80c282ca'::uuid,'f828c27a-6579-4a55-9617-b5ee5b1c9b21'::uuid),
   (2,'8d924cac-873f-4197-a298-953c80c282ca'::uuid,'35ffcbe4-bd73-442b-996c-823f4b6ac8f5'::uuid),
   (3,'9c4874bd-1003-4301-b08e-f8762710efa9'::uuid,'1fc4bac2-194e-4b4b-aa1e-48e720468379'::uuid),
   (4,'9c4874bd-1003-4301-b08e-f8762710efa9'::uuid,'fa967f27-15ff-4bb4-a7e5-9afe880d462b'::uuid),
   (5,'9c4874bd-1003-4301-b08e-f8762710efa9'::uuid,'da23672c-67d2-417d-8231-fe6214d6c262'::uuid),
   (6,'0c4c41db-010d-491d-b793-5b7a08ee7038'::uuid,'077504a9-254f-4fbb-a002-c81c684103d4'::uuid),
   (7,'0c4c41db-010d-491d-b793-5b7a08ee7038'::uuid,'30368b12-c754-4ae0-96df-5360cb56a05d'::uuid),
   (8,'6685dbd9-c5ee-474c-9cfe-20909a1a4ee5'::uuid,'300e9adb-038a-4d34-ac52-cd4538a6db85'::uuid),
   (9,'6685dbd9-c5ee-474c-9cfe-20909a1a4ee5'::uuid,'630f445c-656f-4b05-9806-0ffee1ebec81'::uuid),
   (10,'a824f7e1-a0bc-432f-a2cb-cf186dc913e6'::uuid,'520c377d-4355-434e-ba15-82a901d8011c'::uuid),
   (11,'a824f7e1-a0bc-432f-a2cb-cf186dc913e6'::uuid,'23b76d4a-65bc-487e-8f59-e8073dab15eb'::uuid),
   (12,'fb86c5fc-695c-4049-91b7-5d15b5100d53'::uuid,'07ef81b1-0201-4e44-a64e-24c6cf19b76d'::uuid),
   (13,'fb86c5fc-695c-4049-91b7-5d15b5100d53'::uuid,'64c6e805-4d25-478e-a865-c982f024214b'::uuid),
   (14,'fb86c5fc-695c-4049-91b7-5d15b5100d53'::uuid,'c1d54917-cfd5-4350-9f3d-aff864a8cbcb'::uuid),
   (15,'74ed6111-12b6-456c-92ef-d9fcdf7bec85'::uuid,'e7c1f022-b1c8-4566-8483-70ee0df33766'::uuid),
   (16,'74ed6111-12b6-456c-92ef-d9fcdf7bec85'::uuid,'e33b60c3-d6ca-470e-83c9-b6efe451f535'::uuid),
   (17,'74ed6111-12b6-456c-92ef-d9fcdf7bec85'::uuid,'4179f71d-768b-48b9-b71d-c3e5a20829dd'::uuid),
   (18,'6e15ebef-4bd4-4c90-b8c6-f57db34c18c6'::uuid,'4c9e9b82-aa95-4e8b-b2b5-a09e55a9c779'::uuid),
   (19,'c0aa61c2-e8c1-4ed8-847f-452999970998'::uuid,'b568eb2d-4cb1-41c4-9fc3-9704138219b4'::uuid),
   (20,'69c87464-f3d6-4a04-8f1b-115b4eadc4af'::uuid,'da6ef71d-4f79-4d70-a1ef-430b15cb33f0'::uuid),
   (21,'bb294656-2f5c-479a-b812-fee1a60a0192'::uuid,'8daf58a9-793b-4858-acef-87b8676ded5c'::uuid),
   (22,'086376c3-bb8d-4b1c-9eeb-3f553f9ef083'::uuid,'35dcab1f-82f3-43db-a852-868268084cb1'::uuid),
   (23,'086376c3-bb8d-4b1c-9eeb-3f553f9ef083'::uuid,'f2034a51-3a23-4e82-9ef9-898499b57fc9'::uuid),
   (24,'0212d65a-90bf-47c7-905f-586fcd652ee4'::uuid,'07313ddc-7181-4439-9c16-1160311e1b1d'::uuid),
   (25,'e2a14689-f8f0-41b8-aac2-17b92eea7a20'::uuid,'02e1568f-c542-4f69-aaff-bbb073c7692d'::uuid),
   (26,'0628a625-33a5-4c31-8ea5-4e9691173a59'::uuid,'87e85598-9d19-4ff0-95c4-50c6f68bbb80'::uuid),
   (27,'56c68932-b291-40c7-8d4a-d6f8c52c1453'::uuid,'176408a2-cd6c-49de-bf3a-4dcf56c29f3d'::uuid),
   (28,'583002d5-9255-47b8-92c4-ae40acc29015'::uuid,'debf8348-1f18-4df3-9ccf-6e0870bc8499'::uuid),
   (29,'583002d5-9255-47b8-92c4-ae40acc29015'::uuid,'1816cd5b-997b-4d74-b71f-6f4f698f2ace'::uuid),
   (30,'1b97fe76-bf28-4dc7-8ee1-c1c6c505cdfe'::uuid,'a8747465-fb40-4f33-b52e-a7c1bb2c3630'::uuid),
   (31,'2147de73-0258-458d-bd95-c085f6e60e4a'::uuid,'665907aa-17fe-4d71-9cd0-f9275b9d0dd1'::uuid),
   (32,'268e4c8d-e45e-4f55-b7ed-91189b7b6005'::uuid,'7dbc1aea-7eb2-42fd-a781-8fd99133d101'::uuid),
   (33,'284d3928-05f4-4082-8a74-91b655f145db'::uuid,'3377ae87-57fd-4986-a707-ca246d3b7e11'::uuid),
   (34,'2ebbad72-0ff3-4dcb-bf47-8a37da895a87'::uuid,'eaace5a4-78bf-4fe9-a1fe-296a10c83e9b'::uuid),
   (35,'8d903d90-5922-4fc8-a631-afa2ec0250be'::uuid,'a4080a0e-97fc-4702-a5ff-ecdf1187f61a'::uuid),
   (36,'8d903d90-5922-4fc8-a631-afa2ec0250be'::uuid,'493a001e-d02a-45f8-b395-8a3c98d0c3fa'::uuid),
   (37,'34f99a1a-3e56-4e96-93c7-3a9947676d06'::uuid,'2463e8c1-d889-49d9-913d-8a2e2a8c7d18'::uuid),
   (38,'3dbbebf0-6ede-438b-942b-67ed542f12b0'::uuid,'f63fbb4b-e0f3-48b3-a4b1-7db6b38776d8'::uuid),
   (39,'ba029140-68ce-4b99-8e61-1e8ac9d97793'::uuid,'45b6e15c-16a3-404c-9e28-9e3446f3aed0'::uuid),
   (40,'e1de1393-0201-4244-a296-3bcd843ec1cd'::uuid,'47a93517-8041-4364-8402-ed842777c10e'::uuid),
   (41,'603e6541-c57e-4c15-bda3-65142f82f179'::uuid,'eadf84c7-b0a9-4224-8a2b-d941fbedb920'::uuid),
   (42,'74d6d959-23ed-4932-9a4c-d6a2d94b4dd9'::uuid,'6476bce1-23c4-4001-ae79-baefbd273854'::uuid),
   (43,'8904ef37-68f1-48ea-abbb-501a7bf078a6'::uuid,'697d2408-b716-4cde-97b9-13e091daa7af'::uuid),
   (44,'96bf695b-ce05-45b8-a788-885cbdccf568'::uuid,'7eef5c9a-f935-4775-909b-0e7d02d7a798'::uuid),
   (45,'c9e611bb-0310-49d1-9460-0feb3754dd89'::uuid,'07d50223-ad7a-4da3-b869-9743a78f9b0d'::uuid),
   (46,'a9163380-01a7-4af3-ab23-5837862a55d5'::uuid,'84c1b328-4491-4406-8e7e-57206f14431b'::uuid),
   (47,'ac4c9a60-dc48-49d4-893f-4c4c8ae13e06'::uuid,'7d04af04-18ba-426d-93e8-ac1152113bbf'::uuid),
   (48,'b19978f9-85fb-4764-920b-981c2c64ee02'::uuid,'7fcda5ba-0b98-49e0-aafb-1f7c1915021f'::uuid),
   (49,'e2d1cdd0-ecca-42bc-9142-690967db817e'::uuid,'392caf6d-61b3-40bd-acb8-8bd2d18e11e9'::uuid),
   (50,'c72d2d5f-536b-4b49-87fe-4c0454558adf'::uuid,'d13c99b1-353a-48bc-8fcb-21ed9a56998a'::uuid),
   (51,'a66bc422-cf7f-40b9-b192-8480809e87c5'::uuid,'c59bd11e-7747-40b3-a4bc-fc69f441bef7'::uuid),
   (52,'b0695c49-cb2f-4153-b1ac-1e7179c5d2d4'::uuid,'e9150cde-ecc5-4e49-a851-c3a67f70ae45'::uuid),
   (53,'f2d1169f-5e85-4007-be95-29c2211ff20c'::uuid,'7f0452ab-7289-4d06-b9e0-80c282511400'::uuid),
   (54,'3c817e79-5f8e-4d88-83b5-82e87c7a6f27'::uuid,'6033d7a5-d8aa-487f-8b07-560973368d68'::uuid),
   (55,'6b61c846-318f-439e-abe3-fac4beb6eafc'::uuid,'4d6a8fd8-0981-482f-90c2-28d78a35891d'::uuid),
   (56,'c363304c-62f8-46cd-b645-96e8b405dc26'::uuid,'f430f43b-8356-4255-9a5e-31cbaf389c9d'::uuid),
   (57,'fab9ce1d-1559-4bf5-88eb-6ebd0960a9cc'::uuid,'01552904-a339-476b-8d1e-b4279d7f6f2e'::uuid),
   (58,'f46bd5b8-b726-4eb8-ab40-3f99b35b1318'::uuid,'80ca5da3-bff0-4fba-862e-b9ef7488576a'::uuid),
   (59,'20a012f1-67a5-495d-aa51-c3b70b12bf70'::uuid,'cae76fae-733d-4328-ac6a-507221748043'::uuid),
   (60,'20a012f1-67a5-495d-aa51-c3b70b12bf70'::uuid,'7dd02533-3a83-470e-a928-61de14630500'::uuid),
   (61,'4f18f7c0-33f7-47e6-9458-5ac159e04383'::uuid,'34942b28-1faa-4ddc-990f-f33cd83f91e7'::uuid),
   (62,'b44b807e-104a-4003-b8d3-b698022ec02b'::uuid,'85c5ec22-16eb-4823-8286-36bfd1f12a22'::uuid),
   (63,'bf9d24bb-ec7b-49cd-b403-7390c58f0353'::uuid,'d7bcbaae-81c3-4504-b238-c7d22ef2f685'::uuid),
   (64,'6161ba54-b171-4037-aec5-1c78f4347ca5'::uuid,'89f5b770-7cbd-42f5-80ad-7c5578f0df36'::uuid),
   (65,'819d0610-e558-47eb-9d85-3e3b4d809204'::uuid,'a055a5ff-5461-45df-b82f-959f495f3f26'::uuid),
   (66,'6ffc56e6-15ff-4bba-9c31-20a865821098'::uuid,'87cee743-ae34-40f4-9dc3-1cc46f2ae57e'::uuid),
   (67,'ed6e336d-74b3-46c3-ae6d-b003a88bc4d4'::uuid,'ace49f2e-6867-4e27-b0ed-61e962a6d970'::uuid)
 ) t(n,keep_id,drop_id);

 for r in select p.* from _pairs p
  join public.venues k on k.id=p.keep_id and k.duplicate_of_id is null
  join public.venues x on x.id=p.drop_id and x.duplicate_of_id is null
  order by p.n
 loop
  select * into d from public.venues where id=r.drop_id;
  perform public._venue_merge_core(r.keep_id,r.drop_id,null);
  update public.venues k set
   website=coalesce(nullif(k.website,''),d.website), phone=coalesce(nullif(k.phone,''),d.phone),
   email=coalesce(nullif(k.email,''),d.email), address=coalesce(nullif(k.address,''),nullif(d.address,'')),
   description=case when k.description is null or k.description ~ v_stub
     then coalesce(case when d.description !~ v_stub then d.description end,k.description) else k.description end,
   images=case when cardinality(coalesce(k.images,'{}'))=0 then d.images else k.images end,
   star_rating=coalesce(k.star_rating,d.star_rating), price_range=coalesce(k.price_range,d.price_range),
   organization_id=coalesce(k.organization_id,d.organization_id),
   amenities=(select array_agg(distinct a order by a) from unnest(coalesce(k.amenities,'{}')||coalesce(d.amenities,'{}')) a),
   -- Only what describes the guests or the house: a tag like "cabaret" refiles the hotel as a bar.
   tags=coalesce(k.tags,'{}')||array(select a from unnest(d.tags) a where a in
     ('men-only','clothing-optional','adults-only','gay-owned','lgbtq-owned','leather') and a<>all(coalesce(k.tags,'{}')))
  where k.id=r.keep_id;
  update public.organizations o set primary_venue_id=r.keep_id
  where o.primary_venue_id=r.drop_id and o.duplicate_of_id is null
   and o.id=(select organization_id from public.venues where id=r.keep_id);
 end loop;

 -- After a merge the category guard counts both rows' sources and may refile a hotel with bars as a bar;
 -- one kept row (bungalows) was filed as an outdoor place. Both were read by hand as lodging.
 update public.venues k set category='hotel',enrichment_status=jsonb_set(coalesce(k.enrichment_status,'{}'),'{category_backfill}',
   coalesce(k.enrichment_status->'category_backfill','{}')||jsonb_build_object('from',k.category,'applied','hotel','status','applied',
    'source','hotel_listing_tiers','decided_at',now(),'decided_by','hand_read'))
 where k.id in (select keep_id from _pairs) and k.duplicate_of_id is null and k.category<>'hotel';

 -- The street was renamed; the stored spelling was also broken. The description was "… is a venue in …".
 update public.venues set address='Av. 8 de Marzo, 33, 35100 Maspalomas',star_rating=coalesce(star_rating,4),price_range=coalesce(price_range,3),
  description='Hotel for LGBTQ+ guests near the Yumbo Centrum in Playa del Inglés, with 64 rooms: 16 one-bedroom apartments with kitchens and 48 renovated junior suites, some with sea views. All rooms have a terrace and Wi-Fi. There is a pool with a nude area, a snack bar and a 24-hour front desk. Pets are allowed.'
 where id='8d924cac-873f-4197-a298-953c80c282ca' and duplicate_of_id is null and address like 'Calle Alf%Provisional 33';
 update public.venues set star_rating=5 where id in ('d4a549c8-0338-4174-a01c-11ef7009ab9f','c2090459-be9f-4908-b468-675309a479cb') and star_rating is null and duplicate_of_id is null;

 for r in select * from (values
  ('8d924cac-873f-4197-a298-953c80c282ca'::uuid,array['bar','cocktails','pool','wifi']),
  ('d4a549c8-0338-4174-a01c-11ef7009ab9f'::uuid,array['pool']),
  ('bb294656-2f5c-479a-b812-fee1a60a0192'::uuid,array['beach-access','pool','spa']),
  ('0c4c41db-010d-491d-b793-5b7a08ee7038'::uuid,array['bar','hot-tub','pool']),
  ('9c4874bd-1003-4301-b08e-f8762710efa9'::uuid,array['air-conditioning'])) t(id,am)
 loop
  update public.venues v set amenities=(select array_agg(distinct a order by a) from unnest(coalesce(v.amenities,'{}')||r.am) a)
  where v.id=r.id and v.duplicate_of_id is null and not coalesce(v.amenities,'{}') @> r.am;
 end loop;

 -- A venue merged since the reading passes its verdict on to the row that replaced it.
 insert into public.hotel_queer_evidence(venue_id,kind)
 select distinct on (id) id,kind from (
  select coalesce(v.duplicate_of_id,v.id) id,e.kind from (
  select unnest(array[
    '011a20fd-ff63-4183-bb2c-5abf851720b1','0212d65a-90bf-47c7-905f-586fcd652ee4','0628a625-33a5-4c31-8ea5-4e9691173a59',
    '0752f442-37c0-42e3-954f-dbf939bd3cfb','07ff63e9-c60e-4783-a55e-fbbdb3a97193','08559ee5-a6d0-492b-92a4-55ea3c93a7d1',
    '086376c3-bb8d-4b1c-9eeb-3f553f9ef083','09e8dd31-3216-48a0-bfbb-6f59fe927666','0a714fd0-60c5-4ce6-b8b1-7de4905a1d24',
    '0c4c41db-010d-491d-b793-5b7a08ee7038','11afc857-2fc8-40ae-84ca-15b79345d4e4','11c88aaa-11c1-4bfe-80fb-520601336a34',
    '12400cc2-7dbd-47c9-b706-8b31bf314cce','133bc2ca-42b1-489d-97e9-f9eaf1abd607','16d040bb-18bb-4a25-9723-6e7cc9660c0f',
    '19286f8f-35ca-4c18-8da0-3192f2dc634f','1b97fe76-bf28-4dc7-8ee1-c1c6c505cdfe','1bd45178-c706-47bb-9e61-0f457d84d906',
    '1cbb07b1-0353-4412-85b7-de3ab0e8b417','1e356c51-2cc8-4979-8bf4-a81f6a34e17a','1ea5aaaa-fefe-4c75-97ed-36550b7593fe',
    '1ee9dc56-fb8b-4908-884b-8cbba337265b','20968268-7f04-4b92-89c6-f2bc205008c4','20a012f1-67a5-495d-aa51-c3b70b12bf70',
    '2147de73-0258-458d-bd95-c085f6e60e4a','22155490-f4b3-4af9-b5a4-85bb65670137','2454e267-c836-42ef-9cdb-255e359ff49d',
    '268e4c8d-e45e-4f55-b7ed-91189b7b6005','29313f83-2973-41c3-af83-d967a2374073','2b886606-0bf0-4d08-91ce-841d1cea0cf0',
    '2efa2426-1e46-4b06-b4c0-63a8f54908cb','31dad101-b40c-47c4-8fe0-6d50872c5ff7','33d05fa3-d692-4dd9-b5f0-3a51e32eb919',
    '347ba128-b010-402f-8380-f825d94d07eb','34f99a1a-3e56-4e96-93c7-3a9947676d06','372f1a1a-e08c-4b76-9be4-c9024454be6c',
    '38b10f99-b011-4598-8e19-1232bcfa00dd','3aab8112-05ee-481f-8ee8-10c7fb48bc4c','3c068a48-106b-495e-9a41-68d50b272e18',
    '3c817e79-5f8e-4d88-83b5-82e87c7a6f27','3dbbebf0-6ede-438b-942b-67ed542f12b0','424c288f-4bbb-4353-ba14-12529ccb73dd',
    '4300d296-e68a-4443-a316-dde1d507f5e5','43bd6075-6030-4780-89ee-d52716814cab','473de9eb-48cd-489d-86c0-d0d6393e0fda',
    '4ed80e5b-2567-43ee-b6a5-2c6ddc40f4c8','4f18f7c0-33f7-47e6-9458-5ac159e04383','4fe7c1d7-fe0f-4a88-8e88-240ebbcb9d46',
    '50c1ac5a-af3f-4af2-a094-ca0706f93b01','51580eb6-0d48-4685-8ea5-46bf7bbbf410','52397355-016f-4fd3-ac5f-2d5b1cb39b6f',
    '52517ad5-e7c7-4539-bfbd-217823768946','5352ccfe-9706-43a8-b1d6-bf1c4dc1934c','54526c8c-9e5c-4fea-8bda-eef2bdfabe0c',
    '568fadb5-cd45-4c89-af40-8d6c40d3c277','56c68932-b291-40c7-8d4a-d6f8c52c1453','583002d5-9255-47b8-92c4-ae40acc29015',
    '5bcfbe54-abf5-4447-bed5-4d0f40c23ceb','5c7eacac-7f20-4710-8b15-e997741f475d','5d2b5e6f-3b54-40f1-8fe2-a49cd7b3fd53',
    '5dd1121c-42ce-476a-b129-8c68749d849e','5fbedd22-166f-4ef1-8b19-f0b6418309b1','603e6541-c57e-4c15-bda3-65142f82f179',
    '6161ba54-b171-4037-aec5-1c78f4347ca5','642ef47d-c82e-438e-9acb-40aea97447cc','65c6d7cb-de8a-4a13-a694-ba4d98746951',
    '65fce8fa-a7f3-4942-9533-878b8ddf9800','6685dbd9-c5ee-474c-9cfe-20909a1a4ee5','69c87464-f3d6-4a04-8f1b-115b4eadc4af',
    '6b61c846-318f-439e-abe3-fac4beb6eafc','6bfc49a5-c9e1-42e2-a487-0c6ae7514f0d','6ddfeb73-50b4-416d-8933-d4d7b311dc7b',
    '6e15ebef-4bd4-4c90-b8c6-f57db34c18c6','745892a3-471d-4d15-96bd-7ebb3b5b1ac8','74d6d959-23ed-4932-9a4c-d6a2d94b4dd9',
    '74ed6111-12b6-456c-92ef-d9fcdf7bec85','769e78fa-ea40-4732-a997-7390a1f12d4e','76b1e6b7-cfe7-4dfe-9674-80a1415ba337',
    '76d6f72f-0a9e-4eb1-b736-b7393bf44e84','792d8727-7380-43eb-9e85-beff485ed1a4','7a8502af-727c-4e32-8795-a608debf9059',
    '7e779acf-d8d5-4cae-9c23-deba8304236b','7ed07f62-39e2-459e-a0e9-a58dc65f1600','7fec8998-0286-48ae-9687-f015984d700b',
    '819d0610-e558-47eb-9d85-3e3b4d809204','82a1438e-0215-4d19-bd4e-eb41d5160690','86b95d39-5a87-4bd7-8e7e-fee2ebb50423',
    '87055ef3-b448-4971-9994-e27688ae977a','8904ef37-68f1-48ea-abbb-501a7bf078a6','8a0f7074-3976-4910-b072-a5cdd4c617dc',
    '8c9dd9b0-faad-43ef-add3-a969941efe9b','8d3859b5-2631-4227-ad25-24e337d93623','8d903d90-5922-4fc8-a631-afa2ec0250be',
    '8d924cac-873f-4197-a298-953c80c282ca','8e5aff7e-e953-40d3-99a0-82ca77e25aed','8e870531-8db0-48d8-9c3a-90b5d955d7a6',
    '90dbf4b3-f27d-4af0-b703-0aee019ec8ee','9141d375-71dc-4880-82dc-ed8c9b3133eb','934db393-6b5c-45a7-a070-7bf1688ce6e1',
    '9360b032-f93c-49a2-b709-fbbeab7f8c84','93849d9a-924b-4776-aa19-e6e6a27238f8','94a12ce9-08df-4767-82ce-023eace39742',
    '96bf695b-ce05-45b8-a788-885cbdccf568','97f5008e-3d59-4fa8-9920-2b1139d8ffbf','9bc75311-fae6-4804-82c4-a36d3203a305',
    '9c4874bd-1003-4301-b08e-f8762710efa9','9f319918-b04f-40ff-806f-fa7eac186b83','a112a9b6-8f4e-4dcf-a60f-585296ad743e',
    'a3bb6967-7e6b-41a6-bf9e-47f1ff6fe952','a4ac3765-38f1-4864-a7f8-c872d7eede60','a799d5ad-0cd2-4bd1-ba8f-9de15fcf5feb',
    'a824f7e1-a0bc-432f-a2cb-cf186dc913e6','a8c00c21-fb49-45f4-851f-93ec7fa429c3','a9163380-01a7-4af3-ab23-5837862a55d5',
    'ab1f22f0-a95a-437b-a1d7-5abf286166d1','ac30ee7d-9bf3-4b80-8109-47b8a1f03150','ac4c9a60-dc48-49d4-893f-4c4c8ae13e06',
    'ac90bdd6-381e-4ebc-9bb8-6ccd5a4d80b3','b062c617-121a-4473-91f0-c9f58a4560b1','b0695c49-cb2f-4153-b1ac-1e7179c5d2d4',
    'b19978f9-85fb-4764-920b-981c2c64ee02','b2e9dfcb-0591-4da7-a019-fcaadd87570e','b44b807e-104a-4003-b8d3-b698022ec02b',
    'b53553ce-a475-492b-804d-de2aba67269f','b98d72b6-2ce6-4e9a-8158-2eadb8fbff6f','ba029140-68ce-4b99-8e61-1e8ac9d97793',
    'bb294656-2f5c-479a-b812-fee1a60a0192','be73150d-b91e-406b-affc-4b559078681e','be9aba16-39ac-4be6-91ea-f862f169b55c',
    'bed697fc-3503-43e6-84f9-5dc5a8edef11','bf9d24bb-ec7b-49cd-b403-7390c58f0353','c0aa61c2-e8c1-4ed8-847f-452999970998',
    'c2b561bb-e93c-4fd2-a569-37396271eb62','c41f0d0f-2cbb-42a3-83c7-5445a5218a16','c72d2d5f-536b-4b49-87fe-4c0454558adf',
    'c9e611bb-0310-49d1-9460-0feb3754dd89','caa537a5-a131-426b-8b56-75f1946a3af9','caabccc3-2305-4bdd-ac42-9aa696184e7d',
    'cac36c0f-7d37-4d69-a197-fce2bb8c0e31','cb122555-36dd-4a78-b428-35a2bcba3ade','cb481c71-dd2c-4802-b498-68f2739857a8',
    'cccb84c5-7297-47aa-8913-455808b46c43','ce97d6e0-4035-44e6-a0dd-6297ecc5f9b7','cf717fb2-9794-425a-ad2e-7c915ba64400',
    'd1f40f88-703c-42cd-a570-fa1f9dd62ade','d3e0ee39-3714-4592-9566-139d23ea790c','d6f907b9-daf2-433d-b188-e01565bbbb51',
    'd87a6595-066a-4978-9245-4b683311c675','d8b3061d-9a5e-4431-b228-932ba70132ac','dd5dcd62-82a6-46ea-a817-1baa62ee24a4',
    'e04699ce-3bba-4eb2-b028-603184284119','e0a0b329-a236-47a6-92f9-039d6efc1a80','e1de1393-0201-4244-a296-3bcd843ec1cd',
    'e2726fbe-59f4-430a-bc7c-0a59ce6c68e9','e2a14689-f8f0-41b8-aac2-17b92eea7a20','e2d1cdd0-ecca-42bc-9142-690967db817e',
    'e539de75-7e9b-4e05-8294-5231956223ea','e68c6f75-c6d7-4d30-940e-a6401f7e5ee4','e910aed8-20c1-41c6-9e44-d55620925ae3',
    'ed6e336d-74b3-46c3-ae6d-b003a88bc4d4','ee9a7500-faac-4ff0-ba37-712ebf218873','f0408078-f51d-4600-b101-98f6f3436001',
    'f08be76f-d6ad-4f3d-ae0a-4368cf0a1412','f22277ad-03b4-43b3-ac44-7b22e368d9c7','f2d1169f-5e85-4007-be95-29c2211ff20c',
    'f4d4a02d-48aa-4a55-aa57-b15626119db9','f5a7bffb-68b4-4f71-878d-2965d3e5a31d','f64ae0e0-da16-49ae-b27a-7294765bea31',
    'f65787aa-d7a0-4920-be44-099166235193','f766e9ab-0a03-4b8b-ace2-0c6c251dc6f7','f88443b6-9af9-4c97-9fdf-65d005a5a753',
    'f8b7990f-ee2d-4a01-af43-1988665ab4a8','f98dbf6c-0726-4544-9797-8eb795faf4cc','fab9ce1d-1559-4bf5-88eb-6ebd0960a9cc',
    'faf50d5d-ef16-4ec1-a477-798f05988e17','fb050938-ce8a-418f-b3b4-edc2d7e48f5d','fb86c5fc-695c-4049-91b7-5d15b5100d53']::uuid[]),'queer'
  union all
  select unnest(array[
    '03b562a3-1b1e-41ce-acca-928656d4024c','1eed9a25-2783-497c-a154-ccd84ac2fe70','284d3928-05f4-4082-8a74-91b655f145db',
    '29e4e352-a38b-4cc8-a469-93197da1bb5f','2e45a3ec-a0ac-4b2e-99e7-0e080280edf7','2ebbad72-0ff3-4dcb-bf47-8a37da895a87',
    '2ed96698-0908-4b2b-a805-d73cc6a7fa70','345706da-a907-4356-a020-98d854a5b8e1','39a5f1e1-9769-438d-959d-11386b04510a',
    '3da6b4c1-5f55-4b8d-a327-e5e5de55aa94','42683c70-4420-4d69-b568-160ad55dd164','432df6ac-f3b8-4772-9116-2c060e2322b2',
    '43a580f4-d479-47e8-8956-294e3704b25f','4a5d8fad-14e6-4331-a006-b46b91d92683','4b154989-e8d6-447c-b7ea-ea7710244dc3',
    '4b626ce1-7c9f-4b6f-a495-61bedffa4249','4b8843c5-eead-4233-882b-b5ea53bd8fee','4f012aab-03fc-49ad-b907-c4101d510e39',
    '5358ea93-2729-490a-b45b-4382990d4fe8','54721e06-5f8e-458a-8d35-0eedbdb2ef40','5727bb6d-8f5b-40d4-a916-f4c0349c6a19',
    '63e8f47d-b539-41ff-9d31-88e2eb0a84ef','6863d49f-6291-4e4c-bb78-6d37f81e0d8f','6a611f26-a0a8-472f-a0aa-c2684e27433a',
    '6d4b5ae1-690a-4067-8da7-efa48f1001cd','6ffc56e6-15ff-4bba-9c31-20a865821098','70bfc4de-59b9-4f45-b9e4-c0e87217e6f5',
    '7349051d-0181-4c0c-9b64-14f40b329c8e','7935ddad-5031-42ab-9e84-c941998d57e2','7ce3a31f-b742-4a61-9ac0-108d4d567c44',
    '7e685290-2741-409d-a9d0-f0b983dd1dab','7fc0012d-b281-4851-802d-4e0c283551bb','8e9f0e9a-fa59-4148-85be-29ad12e9b2cd',
    '98a2c85a-35a9-40e7-b0e7-4d62f92224cf','9a16a1e2-753a-49e3-b9f6-4afb9ad200c9','9a97bfec-698b-4d89-9ef6-3b98c08fe520',
    '9b0e92c8-eb5f-4958-ad78-6be3977bedfc','a66bc422-cf7f-40b9-b192-8480809e87c5','ae7d09b8-4a52-4a22-b331-1c7a2ef8de16',
    'af5fddff-6ed6-4485-9ac0-e0c3da2bb1f8','b2c81b62-1ca1-49fa-9d63-162ad212378c','b5df8455-6db4-44f8-b328-6afb40ff7ca1',
    'b958e161-7dcc-4068-b0f5-264a50e0c977','c2090459-be9f-4908-b468-675309a479cb','c363304c-62f8-46cd-b645-96e8b405dc26',
    'c459737c-0edb-4e2c-9e5f-11d99df22618','ca4afa07-398f-4f7f-a708-3b0171477f91','cc0e1dfa-4676-43f8-8ed5-41b4013422c7',
    'cd5511ba-a596-4fa9-b477-56810fdb8988','d4a549c8-0338-4174-a01c-11ef7009ab9f','d4f5487e-e664-4c65-97ee-396964c7774d',
    'd678f132-a365-40b5-af18-cadb2d1628d4','d7dddc82-0b34-4e77-a72a-4daf683cde12','dcaf9180-8bc9-41a6-95e9-c4cddbe72d4f',
    'dd6868f0-e6b9-4b5f-86e0-d8c9be53d1af','de0cc790-6742-492c-82ef-cf7d21fbec76','dfe1e202-4f21-43b5-85f4-2aa4cb03c875',
    'e17c5c8e-def5-483a-b5b2-23a7772dca2d','e4f11e1a-5374-4117-b8a0-75e6f871ab97','ee98fa1a-5ff4-45ad-9025-87bca2d40ca4',
    'f46bd5b8-b726-4eb8-ab40-3f99b35b1318','f538cb75-ea46-4326-ac2a-58adff5deea3','f611f43a-7bcf-4f60-89b7-de4fcd4e2b58',
    'fa3f8090-347d-44f2-890d-f30c204fea9a','ff8d454f-54e6-4edc-9d96-9c347e79eb4e']::uuid[]),'welcoming'
  union all
  select unnest(array[
    '01d6f58c-564c-46d3-9efd-05f5fac54773','056cf641-a4ff-4df3-b140-cafe20b66b23','0d083ee9-726a-4087-8941-780778d47d65',
    '1015e8f4-0167-48a9-9750-ba22cb8571cd','15d2c37f-c134-4245-9bd2-888bd3c7c072','1a917075-9267-426f-8ef5-54a1c36a3a92',
    '1ccc0a06-edf7-43e2-84a5-d6f09d57fb3b','1f0e98ea-0f0d-4728-861e-553fc57f59ca','2d8ed0fe-35ee-44dc-87f6-2c08dac7b0ce',
    '4b7749d5-53d9-4a40-a506-6009e98fe425','64b048fc-5a07-4550-924e-13f693102466','871ab566-9db9-4c02-96d0-8f72437a505d',
    '8f04b367-8dd6-41dd-812e-f62c3371ebfd','90e1e54f-3077-4def-bb8d-5921746ab9d3','992a14bf-0d7a-4454-a84e-4a7df2b23e86',
    'a86762a2-2709-4c86-8b3d-ef099f102c4b','b3f68f32-5205-497d-bb72-895f01b2303b','ce9ab96e-d853-4135-8c49-ca0903edc3d9',
    'd77351f6-5eb5-4a52-a620-be50dfd09bc7','d8965fc5-29bc-4927-b3d8-8da7620e9124','efa8a60e-2354-4acf-9693-fcded1b40815']::uuid[]),'none'
  union all
  select unnest(array[
    '008840b6-308d-4426-83fb-7a9a2bdd2772','17668a79-ac95-4279-8436-f9041ded0a89','188c1498-2efe-4f25-9bb2-e408a7f68c16',
    '19bb4cd8-3f4a-482c-984f-4c731e5fbc9b','1f8c5d67-619a-4bce-b9f4-e5eea59590b7','2261cbdc-55ed-4488-b79f-a07740c3b92b',
    '3c11680e-513f-4183-a7d4-c312836a86a5','3d5d26ea-d984-44c2-83a2-bb28760f2bea','4feda8a7-9757-422c-846d-c38dfafa300a',
    '5de27409-9c8c-44a6-9e9c-97e57c2093cd','7044742b-e9ee-4518-ac38-95381a71fa0c','74ffa314-c012-4743-bc5c-38e10fbd44db',
    '78c58c02-c8ae-41d4-bab7-ef31cf4bfbce','85308385-8e5e-4014-8e6a-11122dc9fc3e','8ff16e49-915a-4707-b205-8e3b8a80d8c0',
    '9161a4ea-4c08-46f5-8cb8-c3a9a5bd3a48','afac97c9-d5ec-4b72-a919-0bbdcf2a0940','b35acfd6-b592-4c61-a214-154474467953',
    'cb22d3f4-8031-4557-ba1e-0f47a37608d6','d2fc3ce1-1464-4f31-b4bd-0cd94d379ce8','d3328d1f-7c04-40a8-90b7-e68c8ee1f5a2',
    'd3ee33f9-6e13-45c8-8fa4-e260be7efbe5','dbbbffcf-8d68-4c1a-9f93-73222fcefdc2','e1a1c089-39de-4695-b4b6-d6176788322e',
    'e40bdbd8-1604-4858-84f9-c99444469c06','e4512679-afd8-4d38-82a8-02c7b5e9af98','eab0c17d-bd47-4f5d-a819-b62e7fd410f0',
    'f24a9f3b-8564-41a3-853a-b2ab6a88b842','fa7c94cb-9c97-4fd3-b5a3-d0f161aff89d','fd96116d-88b5-4028-8118-02fa2489fe3f',
    'fec14153-93ac-470c-8e4d-d6df1d5310b8']::uuid[]),'not_lodging'
  ) e(id,kind) join public.venues v on v.id=e.id) x
 order by id,array_position(array['queer','welcoming','none','not_lodging'],kind)
 on conflict (venue_id) do nothing;

 select count(*) into v_bad from _pairs p join public.venues x on x.id=p.drop_id join public.venues k on k.id=p.keep_id
 where x.duplicate_of_id is null and k.duplicate_of_id is null;
 if v_bad>0 then raise exception '% duplicate hotels are still separate',v_bad;end if;
 select count(*) into v_bad from _pairs p join public.venues k on k.id=p.keep_id where k.duplicate_of_id is null and k.category<>'hotel';
 if v_bad>0 then raise exception '% kept hotels changed category',v_bad;end if;
 select count(*) into v_bad from public.hotel_queer_evidence e join public.venues v on v.id=e.venue_id where v.duplicate_of_id is not null;
 if v_bad>0 then raise exception '% verdicts sit on a merged venue',v_bad;end if;
 if (select count(*) from public.hotel_queer_evidence where kind in ('queer','welcoming'))<200 then
  raise exception 'too few hotels carry a verdict';end if;
end $hotels$;
