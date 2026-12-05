-- Reviewed every festival brand and its dated editions on 2026-12-05.
-- Brand aliases retain their keys and rows; future imports follow the redirect.
-- Edition merges use the existing reversible audit, source and programme moves.
create temporary table festival_brand_review_plan(
  keeper uuid not null, duplicate uuid primary key, reason text not null, evidence text not null
) on commit drop;
insert into festival_brand_review_plan values
  ('4f76292d-a81d-41b3-83a0-16a284004326','33b1704e-654a-4872-a2e8-99044d19785b','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://pridewa.com.au/'),
  ('9e18d49b-a1c3-459a-bd31-cbf9625b05e6','a81936e8-c718-4cc6-9929-2a0e5b6b3dba','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.antwerppride.com/'),
  ('e0bb2b9d-c280-49ba-ba22-70f19808300c','b4780f08-67b1-46d3-8388-39c960d0269b','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.riogaypride.com.br'),
  ('f2acfcb7-06d3-4c01-8ffb-c62f69ef3124','f4cf4406-181f-4929-8360-5e494c9ed244','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://paradasp.org.br/'),
  ('af29ed92-9f28-43b2-92f1-d10cf386067f','6aaedbde-3707-4830-a631-1f8e219d82ac','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.genevapride.ch/en'),
  ('0085ff1f-7035-4ca6-969a-7dfdb318a18c','90c538f1-04a4-4901-bb3f-fc385eb01c0e','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.easter-berlin.com'),
  ('0085ff1f-7035-4ca6-969a-7dfdb318a18c','ff91b498-e87b-4eec-93a8-2617f7f0a4b5','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.easter-berlin.com'),
  ('33544b7c-d0a7-4286-a0b3-761327e48048','7131e731-cb5d-455a-85e3-802321c6d100','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://csd-berlin.de'),
  ('5a25e8c3-9ab5-4715-b238-ecae171dfbb3','dcadf2ed-74e2-4dc8-9862-845903879008','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.colognepride.de/en/home'),
  ('65881fa2-5f2f-476b-b9f1-ff09fc184a2e','cf8875e3-4fb8-4aa2-b92e-cc68aef538ad','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://csd-frankfurt.de/'),
  ('003db4a6-e61f-49a0-ab71-e7fb991512ba','207aa2cf-3cb4-4b93-98d0-36d88f95ab57','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.hamburg.com/visitors/events/csd-21074'),
  ('003db4a6-e61f-49a0-ab71-e7fb991512ba','1f0cc031-7b11-4101-b1f8-fc4c26a646bc','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.hamburg.com/visitors/events/csd-21074'),
  ('e801b9e4-6924-4d4c-9312-fd75fbe25352','5da20735-a0bb-40af-9bd0-1a22fe9d231c','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.csdmuenchen.de/'),
  ('e801b9e4-6924-4d4c-9312-fd75fbe25352','c11fae09-78de-402a-8233-c02ac0b0ab39','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.csdmuenchen.de/'),
  ('fbea049d-4445-4c1f-9df2-4a4b90d3cf28','460758f9-53cb-4a58-92e0-7489e9798bf3','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.gayout.com'),
  ('95b5993f-553f-49d1-b9d3-992546b17ccd','e3eb114a-b5c2-4c92-960f-be0b1c4b79af','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://madridorgullo.com/en/'),
  ('cc47449c-205d-454a-9d15-4141781cbd8b','d9a4e6b1-ed1b-44f7-a256-06c6b5cf47c4','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://bearcarnival.com/'),
  ('c7b8f3ea-b718-47fd-be30-ca7958a52794','d862d813-5d4c-4050-aed0-d4b92c01d718','Reviewed regional/city alias: the same organiser and named festival is misfiled under the broader region or nearby city; retain the keeper''s actual host city.','https://maspalomaspride.com'),
  ('72e36955-3e34-4224-bbf4-425c4a1ba86d','41a7500b-fdae-45de-b67f-2f6e3eb303e7','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://orgullosevilla.es'),
  ('ad931b07-6b78-4f26-9d1b-2b2d721c1094','e2afad17-3736-491e-938c-7a199dd95bb7','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.mansepride.fi/'),
  ('ee04314c-45fe-458c-a279-9acac1de2900','eca4416e-e1a5-4444-afbc-98496f09ced3','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.pride-marseille.com/'),
  ('fe9d67b4-c6d7-4386-96af-2d28c1b16adb','7192d75a-36d7-49e2-a1b4-4098eb7b90de','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://birminghampride.com'),
  ('dbee27c9-ea85-498c-8986-8a454a662b3d','ee9ce0e1-3088-48ae-b0a4-eb3f87a0480e','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.brighton-pride.org/'),
  ('783522bd-b99f-46a3-844c-ec97e01ee0e1','882afc01-aa09-469b-8fc7-2ee24386a59a','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://thessalonikipride.com/'),
  ('61fc0d24-dfca-41c2-b675-a6d555d37d22','93db8ba5-f952-42c9-b526-f5b835d02cda','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://rainbowfesta.org/'),
  ('6cee54b0-fecd-4791-a1f4-3fba7385de9c','29007ac0-f081-42c3-a471-f98d07bccf02','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://tokyorainbowpride.org/'),
  ('2d075543-c8d3-497c-bf0e-a0dc39664786','00730ac1-301a-4f08-bceb-58a2e8001552','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','null'),
  ('968e7d53-7a7f-46f3-ac4e-b5b4ee2afec2','66733ce8-1fbb-44ea-be63-0af4e710baf7','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.vallartapride.com/'),
  ('0882704a-33d0-4609-b1a1-dad0c633e2b6','c53f61d2-bdf9-4878-82da-8e07bf48e715','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.regnbuedagene.no/'),
  ('d02962c1-e25e-4b79-9e78-3433910274ab','69cb1fa5-3e36-444c-b79d-e49ceae1b9f3','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.lgbtfilmfest.si/en/'),
  ('f58f9c7a-e71a-4ae6-886d-90cab8a1fe13','5734f7ae-956a-4e7a-aaaf-e2e0691a7947','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://denverpride.org/'),
  ('48beb3ea-c132-4f8a-a106-0484fc7780d4','ca708fdd-d3ea-4ecc-9e54-b4d9be56a73e','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://motorcitypride.org/'),
  ('a69a8e8c-a8c2-4641-8d89-ce98fc60e80b','a5ab7cd1-55ea-45d1-b338-7b590397504b','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.longbeachpride.com/'),
  ('7d312b82-afa0-491a-9dfd-7f330f26d34c','853dbdb8-05be-4b32-8bbb-f1704d638117','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://lapride.org/'),
  ('9e18937c-43b7-4b45-b991-4706b7f57ed9','dce26222-ecbb-4a97-9bd0-8387a83bf8f6','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.wehopride.com/'),
  ('21c2a3a9-7451-49a9-8bbc-013c905130ad','12fd1754-e9c4-45a5-9877-074f7594df8f','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://midsouthpride.org/'),
  ('0f5ca45c-2f7b-488c-a642-04f16a4fb67d','ed29df86-1b0b-42c1-9365-af10b8408626','Reviewed regional/city alias: the same organiser and named festival is misfiled under the broader region or nearby city; retain the keeper''s actual host city.','https://www.miamibeachpride.com/'),
  ('5de27980-87bc-43e6-a4bc-644b15b14454','1432bb33-3290-462c-b248-11d22566de9f','Reviewed regional/city alias: the same organiser and named festival is misfiled under the broader region or nearby city; retain the keeper''s actual host city.','https://winterparty.com/'),
  ('7f885e2f-1d1d-4719-8f03-323a360b6a82','454bb475-dcbe-4fa8-82a4-645a0884b5a9','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.pridefest.com/'),
  ('35500bd7-21cb-4f95-8845-0c8825a697f5','a67b1fe2-e714-4128-8d40-47b64cee488c','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.nycpride.org/'),
  ('b21ae7d0-b259-411c-905a-c2bc93973495','ec2c7b31-ceea-4424-a5b2-d41bc8b8788b','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://www.phillypride365.org/'),
  ('5baa85a9-2173-4246-8825-3ce3b7401d41','93e96c29-87ad-4bfb-b09a-abad92d4e903','Reviewed regional/city alias: the same organiser and named festival is misfiled under the broader region or nearby city; retain the keeper''s actual host city.','https://www.stpetepride.org/'),
  ('dd0c7225-c6c8-5bed-b7cb-2483e0a3d704','4a72a841-3c59-5791-a6f9-d7edaab09b4b','Reviewed festival alias: matching annual celebration, city and organiser; retain distinct yearly editions.','https://colorfulev.de/taunuspride/');

create temporary table festival_edition_review_plan(
  keeper uuid not null, duplicate uuid primary key, brand text not null
) on commit drop;
insert into festival_edition_review_plan values
  ('4e732323-12bd-40e4-85dc-5c6caf7e1c0a','cc45a118-9c74-4146-a168-6d36504f6aa4','antwerp-pride'),
  ('570c9b5b-ab58-4ee4-919d-782690fdb2ae','df1a8ff7-3fe1-49b4-9ac1-e3f2809d40d2','atlanta-bear-pride'),
  ('32884984-4eb8-4075-a625-6a53daf31932','fab9fcea-d46d-4c47-83bf-79e166a5dbf4','belgrade-pride'),
  ('a0ca3cea-9841-4155-825d-aee529820d74','7ce0c3ec-c1e7-4cea-a05c-996e3f49fa1d','regnbuedagene'),
  ('96872dab-bb0e-4599-845f-a9c8a9a7e22c','433ca03c-9eaf-40f8-bd07-cc61b3610447','easter-berlin-leather-pride'),
  ('96872dab-bb0e-4599-845f-a9c8a9a7e22c','fe210843-a687-4b1b-9bb0-1e6a3c1449a2','easter-berlin-leather-pride'),
  ('dbe18174-c4e4-42f2-b20b-95a41e94f1f8','502cfb51-aa53-4f5b-9a74-e73abd5c73f0','berlin-pride-csd'),
  ('8e8d048a-6eb3-4edc-bc7d-66c9d46d9be1','abc7864a-7712-4972-afc2-6300a259b102','birmingham-pride'),
  ('abbf02a5-2794-49a3-ae81-cd8ba8e9e676','b5e8b331-bf24-4374-8d1a-974234d7b4af','bologna-pride'),
  ('e393596a-6d08-48b9-b7c6-fddddc4c7e14','b425c85d-17c7-48e3-9d2d-93501dcd6871','brighton-and-hove-pride'),
  ('500ec790-a274-4a80-a9a6-a073ef886f19','dcf55c05-5e6b-444e-9364-4f23c3f1dc8c','bucharest-pride'),
  ('500ec790-a274-4a80-a9a6-a073ef886f19','cf5e5e9c-c0a0-439b-a2eb-1c429c877b65','bucharest-pride'),
  ('42e97be1-fff5-4d09-af12-e5276a95d719','4fe60f79-4778-4954-bbca-e5982ef16788','budapest-pride'),
  ('971836f0-e577-4665-83cf-9af1fb5c0bd5','bd8e7a31-1db9-4ace-8592-fc4c44a2f6ae','charlotte-pride'),
  ('ac9e46a6-24f7-4a04-8cc1-7231789c8f9a','1e1e7b53-7481-4479-99be-5de5078033b3','chicago-pride'),
  ('76343c64-e624-4bb8-b803-d331ea819865','ac39eeb3-a12a-4f1b-bd9b-cec56194eda9','stuttgart-gay-pride'),
  ('7ecb1a15-d64c-4c27-acf3-59d4aa860547','821a1481-49b1-400b-8f95-7a590afa99eb','cologne-pride-csd'),
  ('86734fde-b1bd-4d06-bd24-2ee0e6e3280f','d6a6471a-c1f7-41d8-9d0d-65df0fcd2602','hamburg-pride-csd'),
  ('86734fde-b1bd-4d06-bd24-2ee0e6e3280f','e4e88b9b-7e91-4993-aa16-bc544a329d3b','hamburg-pride-csd'),
  ('86734fde-b1bd-4d06-bd24-2ee0e6e3280f','8ef34990-50a9-4df9-bf4e-2ef8d2c2ecc8','hamburg-pride-csd'),
  ('21b451a5-a84f-4f45-8064-68f756506ed7','14963c08-3c30-4a5d-842e-00d1e720d67c','csd-muenchen'),
  ('21b451a5-a84f-4f45-8064-68f756506ed7','ee04cedf-487c-4818-a49c-690d56dee23e','csd-muenchen'),
  ('7a8f923a-8f99-4290-8710-0487f2a576c9','bf2e6998-af7c-4f9a-83fa-b9f3694eff54','denver-pridefest'),
  ('7a8f923a-8f99-4290-8710-0487f2a576c9','68bb44ee-571f-4675-affb-a67c8b21e7d3','denver-pridefest'),
  ('9c448720-43a2-4efa-b4d0-92756743e777','519950ae-1419-4f81-8891-14a7fd05b9ed','frankfurt-csd'),
  ('c27c3864-500b-4732-a4cf-db37de35c4ef','9446f93c-4d6c-4c16-bc3e-4a80483a75e8','geneva-pride'),
  ('61d480d7-71a5-465b-a70c-dca711e6a7d0','fc77c4b0-bf8f-4406-ae02-eefe07b9b923','rainbow-festa'),
  ('f874fa57-cbfc-4a5c-a99b-0359c9c2ef2f','16cd8aa0-e060-4082-8d2d-966f4f357829','la-pride'),
  ('c12fa036-ff25-4115-8ce0-e521d0b2a05f','27d817c4-b087-4a1c-b470-9547173c41fd','lgbt-film-festival'),
  ('d9ce7696-6b7e-4054-abef-78cf4d6ffbce','7cb2ff5b-d3c8-4d0e-92f0-aad0fff78c3e','lisbon-bear-pride'),
  ('adab01e7-e464-4408-b9d5-412fed172012','049d53ea-bdbf-4e61-bc8d-fbf62b62964e','london-pride'),
  ('86f9b08d-78be-4b76-a2f2-b0e01954e928','18629c23-d1f3-4c52-b479-7d0becacb2e1','long-beach-pride-weekend'),
  ('2f9e3e77-540d-4b55-8172-1f99d1292486','f3026d6e-c7c3-4a71-8fec-b7ed183661f6','mado-madrid-pride'),
  ('18bebe1d-ab16-4ab9-a814-36a71f6f7cba','28c36663-8368-45ab-8683-0b2db51ff407','manse-pride'),
  ('6ac2a4a5-4c9d-4c82-85a1-7de84b3df9f5','0b4b6ee5-37ef-4248-bad5-b7b7d9dfba5f','mexico-city-gay-pride'),
  ('a8fe8ddf-09e4-4671-9d67-3eb677d569b2','11a199a0-31ab-49d9-977d-1c1500e3b726','pride-marseille-marche-des-fiertes'),
  ('50d9bdd8-7134-4962-a54e-e8289a631c26','e78c500d-66ae-4fb8-a150-c35cf846da2a','maspalomas-gay-pride'),
  ('1c05414c-bf59-4b10-8d7e-080ba926bb98','7f3b1c10-0ad2-4d40-9f12-2b35d3c34cb0','midsouth-pride-memphis'),
  ('0169275e-b6a3-4484-8b65-3b016178a57f','6b0b2cb8-fe1c-4cc4-929d-22776ecc48bb','miami-beach-pride-weekend'),
  ('0169275e-b6a3-4484-8b65-3b016178a57f','40397fca-a18a-4941-9ec6-49429597d70e','miami-beach-pride-weekend'),
  ('3f3748c6-d3df-4e64-81e0-7b67f186fa4f','bb58587a-3f2e-43ad-89c6-59be4af67801','pridefest-milwaukee'),
  ('fc5e4b82-c4ce-40e6-bf89-8df3d8044c07','ce528bf1-6f62-4728-be72-0daec7d44a41','nyc-pride-weekend'),
  ('9e414d9d-836c-49ac-837e-280010f0d98a','d83d3570-8c37-4655-85aa-c3ccf29ec7dc','palm-springs-pride'),
  ('0ac39392-6749-45a4-923f-8366ad790dd0','689d2dba-6de5-41bb-b4d3-ad7655e3f4b8','philadelphia-pride-weekend'),
  ('2ab176c5-9a31-48ba-82d4-ce27f19eeb31','b0a8b829-b5bb-4883-9a0d-66fa5b54908a','phuket-pride'),
  ('a23f64c1-669f-4a1e-9d4a-252e1c7857f9','858c2f68-d781-4540-926a-424e3781fff1','pride-cymru'),
  ('1318c7c7-9710-4a12-9cf3-83df47605eda','6a896499-0fde-4f80-84d8-846cc13151e1','puerto-vallarta-pride-weekend'),
  ('68a47e78-1926-49b4-bb18-53db9bee3368','0d43e848-e35f-4848-a4cb-e61f6a61376e','roma-pride'),
  ('a4cd321b-6f52-4288-87b3-4d8adf2c310a','b63255fe-b633-4bd4-a072-fac6d603f12c','rotterdam-pride'),
  ('003fb6ba-f2ba-4b1a-a6b9-10a6f06a6816','b8f24ea5-e635-4d8d-b1ea-2a08ac5718be','s-o-paulo-pride'),
  ('e1ecc851-6eaa-4510-95f7-95fc51f4bae5','2201fd5e-bc56-498a-8d56-ebc7a02af5f0','seville-pride'),
  ('8035c8e5-c29b-44d2-b332-b911bb2ecb33','968df907-6194-4e88-bf86-55727371d3eb','st-pete-pride-weekend'),
  ('5841ad66-6c19-4d68-86a7-e5be5c749792','a5039d76-a491-4f6b-bac7-5ee992a09b34','thessaloniki-pride'),
  ('a4d23945-be64-4146-931f-5f506409f824','eca2a23e-406d-4f3a-863e-7e6c68a348bd','tokyo-pride'),
  ('14be51da-5ce5-411a-b3e3-e04fcda61ede','41f83a36-c9f7-4bfd-8ba5-c91403d9b12e','weho-pride-weekend'),
  ('600dc30e-90f2-4a61-8ccd-77ce55cecab7','5b65460e-84c1-41c5-a9e5-88b2f3b4cbc9','winter-party-festival'),
  ('e557f216-9be2-4477-ab16-456234ac0b6f','d6ea55b0-a2fb-4eff-9c59-4f23e970444d','zurich-pride'),
  ('6d839b5c-8ae9-479c-853d-00b5e9e2cc86','f9d3c531-3773-41b2-97eb-adf00eafd4aa','dallas-pride'),
  ('a130305d-2b72-4acd-8ab8-17783b337b0a','bfe23dec-51a8-4332-9bf2-efdb9d552859','motor-city-pride'),
  ('a130305d-2b72-4acd-8ab8-17783b337b0a','1743f4bb-dbed-4c93-81e7-f57c6e6bb49e','motor-city-pride'),
  ('dd2997c5-7d67-4a4a-b430-19fd0be4ecc9','69901720-b528-40b4-a558-23074b2ac976','salzburg-pride');

create temporary table festival_canonical_link_plan(event_id uuid primary key, brand_id uuid not null) on commit drop;
insert into festival_canonical_link_plan values
  ('eaba8c66-8d88-4af5-b260-edf21a09091e','60708587-52c8-45c4-8582-2da2f8449a9c'),
  ('6d839b5c-8ae9-479c-853d-00b5e9e2cc86','597e9f06-ea19-47de-8af1-c8187aed23be'),
  ('cb4572f1-0d62-4974-b157-f1cd65fca651','60e2ecf6-2a4d-4f6e-b8b9-09008bcc9e38'),
  ('9c448720-43a2-4efa-b4d0-92756743e777','65881fa2-5f2f-476b-b9f1-ff09fc184a2e'),
  ('b0b2550e-4486-4816-81cb-181e2bbc0d10','754a07fd-464d-47e1-872d-414e3b7079bf'),
  ('3495dca4-c59e-4063-9013-4559b9a93caf','0783e80d-fbb8-472e-b6b0-9f75b50f365a'),
  ('f8e5d5e3-e831-475e-b1eb-477859c1f66f','09531072-5c12-42dd-b801-952c494c4921'),
  ('4b0e83a0-6b7a-4f00-a73b-0841d741a953','ab69e089-de87-423d-bc63-05270e4d3a08'),
  ('0ac39392-6749-45a4-923f-8366ad790dd0','b21ae7d0-b259-411c-905a-c2bc93973495'),
  ('2d064427-b556-4894-8c13-643e1e16b6b9','5094f346-f320-4d50-aae3-737f95360f6a'),
  ('8589784a-1e5e-4ba0-8826-5fa4eb099e4d','97d6933b-21f2-4f36-8d9c-ecd4fad0eeb3');

create temporary table festival_date_review_plan(event_id uuid primary key, reviewed_status text not null, evidence text) on commit drop;
insert into festival_date_review_plan values
  ('4e732323-12bd-40e4-85dc-5c6caf7e1c0a','projected',null),
  ('570c9b5b-ab58-4ee4-919d-782690fdb2ae','projected',null),
  ('32884984-4eb8-4075-a625-6a53daf31932','projected',null),
  ('a0ca3cea-9841-4155-825d-aee529820d74','projected',null),
  ('96872dab-bb0e-4599-845f-a9c8a9a7e22c','projected',null),
  ('dbe18174-c4e4-42f2-b20b-95a41e94f1f8','projected',null),
  ('8e8d048a-6eb3-4edc-bc7d-66c9d46d9be1','confirmed','https://birminghampride.com/'),
  ('abbf02a5-2794-49a3-ae81-cd8ba8e9e676','projected',null),
  ('e393596a-6d08-48b9-b7c6-fddddc4c7e14','projected',null),
  ('500ec790-a274-4a80-a9a6-a073ef886f19','projected',null),
  ('42e97be1-fff5-4d09-af12-e5276a95d719','projected',null),
  ('971836f0-e577-4665-83cf-9af1fb5c0bd5','projected',null),
  ('ac9e46a6-24f7-4a04-8cc1-7231789c8f9a','projected',null),
  ('76343c64-e624-4bb8-b803-d331ea819865','projected',null),
  ('7ecb1a15-d64c-4c27-acf3-59d4aa860547','projected',null),
  ('86734fde-b1bd-4d06-bd24-2ee0e6e3280f','projected',null),
  ('21b451a5-a84f-4f45-8064-68f756506ed7','projected',null),
  ('7a8f923a-8f99-4290-8710-0487f2a576c9','projected',null),
  ('c27c3864-500b-4732-a4cf-db37de35c4ef','projected',null),
  ('61d480d7-71a5-465b-a70c-dca711e6a7d0','projected',null),
  ('f874fa57-cbfc-4a5c-a99b-0359c9c2ef2f','projected',null),
  ('adab01e7-e464-4408-b9d5-412fed172012','projected',null),
  ('86f9b08d-78be-4b76-a2f2-b0e01954e928','projected',null),
  ('2f9e3e77-540d-4b55-8172-1f99d1292486','projected',null),
  ('6ac2a4a5-4c9d-4c82-85a1-7de84b3df9f5','projected',null),
  ('a8fe8ddf-09e4-4671-9d67-3eb677d569b2','projected',null),
  ('0169275e-b6a3-4484-8b65-3b016178a57f','confirmed','https://www.miamibeachpride.com/'),
  ('3f3748c6-d3df-4e64-81e0-7b67f186fa4f','projected',null),
  ('fc5e4b82-c4ce-40e6-bf89-8df3d8044c07','projected',null),
  ('9e414d9d-836c-49ac-837e-280010f0d98a','projected',null),
  ('0ac39392-6749-45a4-923f-8366ad790dd0','projected',null),
  ('2ab176c5-9a31-48ba-82d4-ce27f19eeb31','projected',null),
  ('a23f64c1-669f-4a1e-9d4a-252e1c7857f9','confirmed','https://pridecymru.com/tickets/'),
  ('1318c7c7-9710-4a12-9cf3-83df47605eda','projected',null),
  ('68a47e78-1926-49b4-bb18-53db9bee3368','projected',null),
  ('a4cd321b-6f52-4288-87b3-4d8adf2c310a','projected',null),
  ('003fb6ba-f2ba-4b1a-a6b9-10a6f06a6816','projected',null),
  ('8035c8e5-c29b-44d2-b332-b911bb2ecb33','projected',null),
  ('5841ad66-6c19-4d68-86a7-e5be5c749792','projected',null),
  ('a4d23945-be64-4146-931f-5f506409f824','projected',null),
  ('14be51da-5ce5-411a-b3e3-e04fcda61ede','projected',null),
  ('600dc30e-90f2-4a61-8ccd-77ce55cecab7','confirmed','https://winterparty.com/2027/'),
  ('e557f216-9be2-4477-ab16-456234ac0b6f','confirmed','https://zurichpridefestival.ch/festival/'),
  ('6d839b5c-8ae9-479c-853d-00b5e9e2cc86','projected',null),
  ('a130305d-2b72-4acd-8ab8-17783b337b0a','confirmed','https://motorcitypride.org/'),
  ('dd2997c5-7d67-4a4a-b430-19fd0be4ecc9','projected',null);

do $review$
declare
  pair record;
  result jsonb;
  prior_duplicate uuid;
  prior_festival uuid;
  event_count bigint := (select count(*) from public.events);
  source_count bigint := (select count(*) from public.event_sources);
  festival_count bigint := (select count(*) from public.festivals);
begin
  -- Some earlier event merges left their surviving edition without its brand.
  for pair in select * from festival_canonical_link_plan loop
    select festival_id into prior_festival from public.events where id=pair.event_id;
    if found and prior_festival is null then
      update public.events set festival_id=pair.brand_id where id=pair.event_id and duplicate_of_id is null;
    elsif found and prior_festival is distinct from pair.brand_id then
      raise exception 'Canonical edition % already belongs to another brand', pair.event_id;
    end if;
  end loop;

  for pair in select * from festival_edition_review_plan loop
    select duplicate_of_id into prior_duplicate from public.events where id=pair.duplicate;
    if not found then continue; end if;
    if prior_duplicate=pair.keeper then continue; end if;
    if prior_duplicate is not null then
      raise exception 'Reviewed edition % has a different canonical event', pair.duplicate;
    end if;
    if not exists(select 1 from public.events where id=pair.keeper) then continue; end if;
    if exists(select 1 from public.events where id in(pair.keeper,pair.duplicate)
      and (parent_event_id is not null or (id=pair.keeper and duplicate_of_id is not null))) then
      raise exception 'Reviewed pair contains a programme child or noncanonical keeper';
    end if;
    if (select extract(year from start_date) from public.events where id=pair.keeper)
      is distinct from (select extract(year from start_date) from public.events where id=pair.duplicate) then
      raise exception 'Reviewed pair crosses edition years';
    end if;
    result := public.merge_entities(p_type=>'event',p_keep_id=>pair.keeper,p_drop_id=>pair.duplicate);
    update public.entity_merge_audit
      set details=details||jsonb_build_object('festival_review',jsonb_build_object(
        'by','festival-directory-audit-20261205','brand',pair.brand,
        'reason','Reviewed duplicate overview of the same annual festival edition'))
      where id=(result->>'audit_id')::uuid;
  end loop;

  for pair in select * from festival_brand_review_plan loop
    if not exists(select 1 from public.festivals where id=pair.keeper and listed and merged_into_id is null)
      or not exists(select 1 from public.festivals where id=pair.duplicate) then continue; end if;
    if exists(select 1 from public.festivals where id=pair.duplicate
      and merged_into_id is not null and merged_into_id<>pair.keeper) then
      raise exception 'Reviewed brand already points at another keeper';
    end if;
    update public.festivals k set
      description=coalesce(nullif(k.description,''),d.description),
      website=pair.evidence,
      ticket_url=coalesce(nullif(k.ticket_url,''),d.ticket_url),
      images=case when coalesce(cardinality(k.images),0)=0 then d.images else k.images end,
      tags=array(select distinct tag from unnest(coalesce(k.tags,'{}')||coalesce(d.tags,'{}')) tag order by tag)
      from public.festivals d where k.id=pair.keeper and d.id=pair.duplicate;
    -- Flatten existing aliases before moving the parent, keeping one redirect hop.
    update public.festivals set merged_into_id=pair.keeper,updated_at=now()
      where merged_into_id=pair.duplicate;
    update public.festivals set listed=false,merged_into_id=pair.keeper,
      unlisted_reason='Duplicate festival: reviewed 2026-12-05; '||pair.reason,updated_at=now()
      where id=pair.duplicate and merged_into_id is distinct from pair.keeper;
    update public.events set festival_id=pair.keeper where festival_id=pair.duplicate;
    update public.festival_slug_redirects set festival_id=pair.keeper where festival_id=pair.duplicate;
  end loop;

  -- Do not present conflicting source estimates as confirmed organiser dates.
  -- No date range is manufactured or widened: the chosen source range survives.
  update public.events e set date_status=p.reviewed_status,
    field_provenance=coalesce(e.field_provenance,'{}')||jsonb_build_object(
      'festival_date_review',jsonb_build_object('by','festival-directory-audit-20261205',
        'previous_status',e.date_status,'evidence',p.evidence,
        'reason',case when p.evidence is null then 'Conflicting source dates; organiser date needs confirmation'
          else 'Date checked against organiser source' end))
    from festival_date_review_plan p where e.id=p.event_id and e.date_status is distinct from p.reviewed_status;

  perform public.run_festival_brand_link(0);

  if exists(select 1 from festival_brand_review_plan p
    join public.festivals d on d.id=p.duplicate join public.festivals k on k.id=p.keeper
    where d.listed or d.merged_into_id is distinct from p.keeper or not k.listed or k.merged_into_id is not null
      or not exists(select 1 from public.festival_slug_redirects r where r.old_slug=d.slug and r.festival_id=k.id)) then
    raise exception 'Reviewed brand merge or redirect missing';
  end if;
  if exists(select 1 from festival_brand_review_plan p join public.events e on e.festival_id=p.duplicate) then
    raise exception 'Edition remains attached to a reviewed duplicate brand';
  end if;
  if exists(select 1 from festival_edition_review_plan p join public.events d on d.id=p.duplicate
    join public.events k on k.id=p.keeper
    where d.duplicate_of_id is distinct from p.keeper or k.duplicate_of_id is not null
      or not exists(select 1 from public.event_slug_redirects r where r.old_slug=d.slug and r.event_id=k.id)
      or not exists(select 1 from public.entity_merge_audit a
        where a.entity_type='event' and a.keep_id=k.id and a.drop_id=d.id and a.undone_at is null)) then
    raise exception 'Reviewed edition merge, audit or redirect missing';
  end if;
  if event_count<>(select count(*) from public.events)
    or source_count<>(select count(*) from public.event_sources)
    or festival_count<>(select count(*) from public.festivals) then
    raise exception 'Festival cleanup must not delete event, source or brand rows';
  end if;
end;
$review$;
