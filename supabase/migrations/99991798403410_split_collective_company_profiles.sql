-- Company profiles that collected venues of other businesses.
--
-- The profile backfill of July/August 2026 linked venues to profiles that have
-- nothing to do with them: different name, city and website. 231 links on
-- 68 profiles were compared by name, city and website (2026-12-27).
-- The hourly media_inheritance job then copied the profile's logo to them, so
-- venues showed the logo of a stranger's bar.
--
-- 1. The venues are unlinked; nothing else about them changes. Most venues
--    have no company profile, so an unlinked venue is an ordinary venue.
-- 2. A logo a venue inherited from that profile is removed and may be looked
--    up again. Logos from any other source stay.
-- 3. Three profiles whose main venue was merged move to the surviving venue.
-- 4. Two HIV/STI testing services (European Test Finder) had been written onto
--    profiles of a bar and a sauna on other continents. They keep their own
--    name, address and contact data and lose the foreign main venue, its
--    cover image and state, the 'venue' role and the foreign slug. The old
--    address redirects.
--
-- Only links that still point at the recorded profile are touched, so a
-- correction made in the meantime stands. content_revisions keeps every
-- previous value. Venues with the same name in another city are not included;
-- they need an individual check.

do $$
declare
  changed integer;
begin
  set local lock_timeout = '15s';
  perform set_config('app.actor', 'migration:split_collective_company_profiles', true);
  perform set_config('app.logo_quality_writer', 'on', true);

  create temp table foreign_link on commit drop as
  select p.org_id, v.venue_id from (values
  ('00e25e2b-1f71-449e-a9df-3de6b93a7347','{07599abe-2b24-4896-b9c0-c1a19cc77988}'),
  ('08164069-e392-4ece-9a7d-69cbabcb73fa','{1375a432-bd96-4bfe-ac16-20fab4a06217,1673cc39-fd79-44d4-9a4c-4cfa5000ee76,18f87cda-9893-4459-bd0b-930478dd393f,1a7220e7-856d-46f0-b2c0-7f7490937e68,1c7fccd7-355a-4cdd-bcf9-4aa4a1b42e91,1d964545-6c39-4332-837c-21c8f32d808f,26397d3e-914d-40f2-994d-ca38be588385,2a7e8646-d1f3-450d-948d-8bffe3a3f1f4,2c17da50-08b6-4d11-9762-b76b30293e8e,2f1b342f-87e1-46d7-9db0-cfe8ea92a20c,33319815-c6d5-4a07-8e68-664d88a68041,572c1703-73f3-45f4-8df5-ace3650c3e00}'),
  ('15ef2f77-3cf6-42f8-88e9-13d6c7822a59','{01a82063-0e5b-43b0-ae0b-9aa8e8d2fb0c,054c74ca-4e1c-4351-899a-6a186a1a70b5,11a8e427-93f3-464d-9e3a-c956f49a88d4,1336f7c8-c479-455a-b93b-41a4a7dc41a0,19de185a-158e-49ae-9e99-4f9d4fc40040,19e24a18-c138-408c-a3b4-4cf6b1b0fd94,21c85647-295a-4552-aafb-f5ea69490510,27b1475f-2ff8-42b6-b899-1690cb7a8ac6,2eee1a16-c2d6-471b-8e06-93f305b54b4e,31d1d98a-1dc9-40d7-b30b-3666fed4d8f6,37327834-9d06-495f-8ee8-fb132fc7ec99,386e7895-2489-4093-8432-7f6310cf2171,576ddcc9-c442-4278-bc52-6568c5c5bf96,58089b82-c3b8-4087-8493-42d8f4aba90c,58c15eac-810a-443a-9027-87db5ead2f7c,5aa6d2e8-aa17-4fdb-b4d9-cb269119bb29,5cf85fa5-1297-4620-a143-5cb238d91134,5d3dddaa-d876-47be-b41b-b9d315e3fd08}'),
  ('1859b5b3-baa3-497e-81e3-f6dad7413930','{17ce591e-ac42-462e-ae83-81faa7af8d48,23a6d059-787d-47e7-b316-c189e340d369,2b8977a9-80a4-48eb-9a73-8cfc68806429,4d1bf0f6-2702-448a-9d26-9929455bbb1f,58c2ceac-d6e2-429c-908c-bcfb7c112415,5db4da91-ef4e-4207-a4d8-912a710657c9}'),
  ('20d38f13-2e85-4ce3-b28a-728593a5d394','{1549f520-f32d-4069-a003-affed41d2ec8,2ae08099-02b2-4c52-85eb-29012be28bfa,5eaddfe7-0b5a-4c7c-8a94-a0969ad0cb92,618fba4d-01ea-4daf-8988-2fab7ddfdd07}'),
  ('215eb459-4b59-4b82-8061-83e2db9390eb','{4d092b1b-fe9b-4409-8f7b-48fa53211a04}'),
  ('2402b475-8b01-4a48-ac7a-d730522457a6','{232fe887-3d48-42d8-844e-f5f8875f8e32,29df3dea-4deb-4b86-ae3d-ceb8a94fa1c3,2ded27e8-b0e6-4053-b5e8-dcf8cad42836,2df7d212-f9fe-41cc-89d7-90ca72726045,46ce0bed-ca0c-4dad-a6c4-41a27afaeb10,5ce60f6a-f8cc-4dfc-9a32-001264ef3b92,5ff63704-926a-4fb0-9591-e1f44f230c9a}'),
  ('28f80834-8cee-42df-9de1-b80b8094c935','{07a49e28-895b-41cb-958b-2e7a0cc39451}'),
  ('2a9b92db-83da-4759-8674-508144956f38','{133cc534-dae8-469a-b245-6c5d34cde97a,1763fd38-2b78-4ef2-828a-31b6128bb398,2fa42312-5945-424a-aeb9-52a5e2a77763,3932a921-d349-46ef-84f7-667f6a4f553a}'),
  ('2ae896e4-fff8-4997-9646-bfc4697f3120','{3a43eb63-37cb-4319-a720-670a508c89e7,3f91cf63-e32b-474c-96a8-edc70e4ee3fc}'),
  ('3546c717-cbf0-487a-bcd5-cc46ae117a77','{b755596f-1a5e-45f5-81fe-678515019a48}'),
  ('3adf5cc7-2db2-479c-a7a0-f4550017e9a3','{13e2b0d0-943a-46e9-bc98-f27dfa17e2c0,69cf492f-4c0a-4354-841e-de9a99794a30,2871ec37-251e-4291-bede-8a0791524c21}'),
  ('3ea58420-7d5e-4c56-9a4d-a66b10998b5f','{3511ee0c-53d4-4ec0-8214-e6d5926e6b56}'),
  ('3ff20c36-8e0e-4469-a7d9-3d96d9ea53d0','{064f325d-0b2d-43eb-a211-a0b85d8b2759}'),
  ('40e07028-051e-4eb9-baf6-0d780841d914','{054067eb-1d8b-4a42-ab71-f279fa391063,064d77d6-5989-4993-8730-78adf532b9ff,35e4f48b-cb53-4105-aaea-dfa91fab5fdd}'),
  ('49e7e554-9974-4471-9fa2-fa22efddf016','{03084a64-a9de-4ba9-8da2-43c6a8aee891}'),
  ('4a6241d9-c8f5-4da3-a524-32b16c6ce6d8','{0605c927-3301-4139-82f2-71e50499d2bb,124793cb-b07f-4592-b2f5-dc37e6ec7283,1be9fba6-b1b9-44fd-a432-edf167bef8af,3379bb2d-86e7-40da-94c4-9b6093faf50f,46af46d4-6cb0-4fa8-acb3-6212630a8b16,4efb46f0-0fe9-4364-b673-5d030fe127dc}'),
  ('4fd07835-6bfd-4a01-9ab9-79d410b6042d','{1e9e67e3-a954-4087-99f1-39d4cfc3d93f,358f9184-f515-4000-9248-1d798a099a9f,447cdf9d-895e-403d-bae9-b8e2ef0c3dc5}'),
  ('53973899-8247-42ea-862d-4d660990d6d7','{0399e43a-faa9-41a3-ad73-42df13c93811,052b4ce2-23d5-400d-b771-f75b00a143fb,1660049d-12c8-412e-809b-e4be7f71c6fa}'),
  ('57bfde48-8a6a-4a47-89cf-7924c28d5eea','{0f524ea8-1689-464d-ad49-3bbbfa33a1ea,3ddd5c9c-a814-4d3c-93a5-3ccefe6dd173}'),
  ('5c990618-be7c-479e-964f-6b71f0e9cfd4','{04751d12-6c6e-45d5-94ac-9a10421f9c51,12abad70-3761-4f85-9e56-a27dfb0d7425,4fc4d13f-d813-4734-81c1-bffbc5d1cd07}'),
  ('5e0aefef-eef2-4dc2-ac5c-ac1732e7aad9','{0fac7990-b855-4478-a673-4d3d221c2d69,2cedf47a-d7a6-4795-992c-3708a6a9a40c,507f5757-75b1-4da3-992f-7342442fee2d,50cdc6a0-f37d-481d-968c-4f215adfdd62}'),
  ('5ea21016-f9ed-436d-adde-07211a844e52','{12835b96-bccf-4eff-b0fe-acdf9c845524,2189f355-5d4e-4d7c-a9dd-789da9856f19}'),
  ('60162850-318b-48da-87d5-c5283f459783','{0e8fbfd9-d44e-422b-a577-ee10ab0433f8}'),
  ('64b23f80-b5bc-4df0-be13-fdd34f40bfeb','{091bf0cc-c0a8-4c3e-b629-b9393aa70d8e,11d89935-df66-4ece-a398-3d65c9f1f17d,12985a1e-e03e-4972-b671-e24b13f21bbc,2640a798-cb5c-4a19-9b8f-e1f1d6cddf65,499ae209-81d6-4cd8-878b-aa18d410022a,582c64a8-46a5-41c8-89d5-57204256ed80,5d0a07da-21a7-4d59-8e12-c81892c7c8ff}'),
  ('69b12b79-cf0f-479e-85df-b6a19628ae7a','{0a9e6b28-443b-47cb-98ac-22075172f585,1c9bd350-b0f1-480b-bf08-28c6e04af32e,40d9b3dd-ab4a-499a-afb9-5e94ae01ae30,43640d8c-d42c-4a78-9451-80ef9af5b88e,4624fe21-4b65-4f69-84de-873bfbd01312,4eb0e892-f374-4bde-ab49-5631cca7e2e0,5123d54f-d748-4101-acb4-1c03c8d5e4fb,5eb551ca-ad24-436c-8107-7f68c01a1146}'),
  ('6f0ad7df-4c31-4d98-bc23-830037813f3a','{00d7bf57-8317-4d28-aa13-8797edbfc3d0,13441469-ceb3-42e3-9963-34ac30de889c,1e32a3f3-9f84-4c52-9e7f-8986c0f922ce,21bd6100-2e0c-405d-975a-bce74d363c4d,238f1a41-fe65-4b7a-a684-a73110363977,24982f70-2260-4a1e-a74f-4e2e47f79d9b}'),
  ('7112b4a2-06a7-4fc1-b127-5468945f422e','{041406ac-70fc-4915-ab69-1393b8867611,0ef8d319-cb32-418a-ab29-97e2c7a3cb1e,3ef4bfd5-5834-4022-ab48-ba7771c0437b}'),
  ('73aa72c8-29d6-42f3-bcfc-ae42109000a4','{3289091a-08d6-4bb9-af08-59226e7c188a}'),
  ('77dce072-e448-4335-ae01-60c423b117ec','{0498cf20-0f72-4c41-ab2f-74a2119a50c9,571898c7-7ec0-4937-9c0f-d242e5a36e4c,4efa128a-94d9-44d7-9459-6ff690a7196c,0bcb4c84-6c50-468b-ba73-bb2176c79635,3a07fc14-46ec-4206-b3f7-ea720b31211f}'),
  ('7a018a0f-6c3c-4dd3-92fd-99fbbf2ad3d1','{5921dfa3-74fc-435c-a3e7-f641d6c04b3a}'),
  ('7cbca97c-7247-487b-9350-b9a6f5f26e3a','{5d2ca044-7f35-49ef-9e12-f92db738d0a5}'),
  ('7ce5a39c-c5d9-4ab1-b120-e2a7b835eabd','{114eae84-f341-46bf-9452-49099ab6c443,2261cbdc-55ed-4488-b79f-a07740c3b92b,2b8667d7-a598-49a4-9d34-57d3ae1a05cb,2e218fb3-4658-462e-a130-96dea7828bf7,4305002d-476a-4102-869c-f3d033a56452}'),
  ('80120734-9cdb-401e-87ba-ac1bf51284a3','{3ee6c284-3035-4dc2-a4fd-fa5e0c2d90bd,415ede6a-0782-4179-a468-8ac50b490a44}'),
  ('82fe60d3-375b-4296-b647-96d466372f46','{078d4b7d-dc68-44d0-8bca-e5380cd1bf15,175e9089-b119-4817-ab0f-daaf0eb21eac,223e5fbf-999d-43bf-ab47-3e37fdee4dfc,26f81bac-42e1-460c-9436-02f6920ebc2c,28513e01-e79e-48b0-a9e0-9266247972d9,39c98778-63cc-482a-8058-51e53bf49816,4c37a737-1459-4bec-b562-8c0d5861e97a}'),
  ('834573e0-026f-4330-86c4-d21d1a3818d3','{46d26016-ca32-4fd0-848e-9310852f132d}'),
  ('83f10402-b35c-4b83-9cc3-38cf79b27389','{2b8daa91-0e09-4e26-b1da-30200b6a3196,2f7393eb-a9af-4258-bd1a-c01dff9d954c,366f9960-281d-40fc-885c-d7750cb87571,3e9058f7-3032-4141-931f-9c773ce6548a,44aad0ba-1664-4699-b616-0e44dce2a749,4f7a7953-d48e-424e-b1f2-8f32b470fe43,5483acc3-6a85-4c56-acf3-1e50977b2883,5d58547f-f058-412d-9e2b-6e83bdcd0f26,76873403-9bbc-4af7-a7db-f8c47179ef49}'),
  ('8b360fb3-91bf-4b39-acc6-24b3ca244d4d','{0bd7ac0e-580e-447d-bf8d-8fb1feead7c0,2162640a-a590-4092-a906-86ab415d114d,4b4f2fa8-315c-40a6-aaa3-508e0c8e057a,5ff782e9-d2b8-4354-a1dd-57444d212563}'),
  ('8d633965-7564-4150-b87f-307314e05cee','{205152db-cf2b-4dbd-b0e6-6183af1a7b56,21b72019-4930-419f-9ef6-6d9b6ffba480,617157f7-a6e7-4d15-ac34-dc00f8b50bf0}'),
  ('94b47e30-46df-423b-b2bf-5f3b1a783834','{e7b9798d-3702-4c8c-8f8d-918cf104856f,33b9cac9-1218-4a5a-9d9b-c3ea7fbfde1e,280694bb-47b6-4255-8296-96dae14e53ab}'),
  ('9ad4cf6f-99c2-4288-bcf5-2002e5ec10b1','{07c865f3-b140-4424-8f7a-f18e3a559859}'),
  ('a1e90670-72e6-49e6-92a1-62b579321e3f','{0970f633-2414-467d-8d59-84eb42339fe4,4cd0f7e3-e23c-401c-b23c-8cc0f30d13c7}'),
  ('a30b62ec-5557-4c70-9c55-b2d577a4933c','{4dc65f5c-9298-466b-a638-5490a6c5e881}'),
  ('a447547a-a96a-43c8-945e-6f6fe5ac3a2b','{3ec91468-df1d-4ee5-b708-96cb5f5c593f}'),
  ('a4ff7eaf-487d-4163-8ff4-a65a65d899c2','{3790dd03-a8a9-49c5-8ab6-fdbf4b9515e5,40af98fc-bbdf-40b0-9907-ca57b1ee7132,05de82f7-9968-45b9-bb5c-d5997bb6945e}'),
  ('a61f2426-a2ec-4d47-a8aa-21589d9d82a8','{0219d6e1-214e-4e2c-8cc6-f90a377d733b}'),
  ('a662049d-3632-492e-9f5f-4919f429a8a9','{05842641-ac71-4058-909d-c543262257b7,082df62e-1b45-43c7-81b6-6bd5966e9739,12e02ea4-5ecc-4fa5-9f26-b4745a4a33f1,1bba113b-2d1c-4485-86f8-40f50b79c734,43480d67-aec1-4407-83cf-aa0a9c46c118}'),
  ('a6694dcd-906c-4b8f-b137-fdb1dbea8a2d','{0195d266-ae8e-427e-99cd-ae2bdbec1f79,04e92d23-d8f5-4078-8c14-2e45fbc1a90a,34a65cda-7ff4-431e-ba2e-bb4bdd212453,3dd553e5-aa66-4774-8362-48e9372472da,540df74a-f0be-4397-b632-96c2a19d5dc1}'),
  ('a9a24638-17e9-4d23-b639-953935ace4e0','{1d4090f1-7ce8-4684-895e-d91c6fa3a1a9,2cb3e243-c733-4073-98a8-b38728ad92e2,44a5c1ff-4751-4ee8-80e0-81bc698030d7,48f60718-6e28-4ec6-9895-ce8af1f7c34a,5e4af114-55ad-4ae1-98bb-c771906e1438,6095801b-c92c-4f52-adf8-458f2ef4aa8b}'),
  ('b1dc0614-e43c-41c6-bfa1-0006cdd643c3','{33878e5c-6f89-4f3a-96c1-5d29af2e7160,461d1807-c90c-40b8-ba7d-7927410c336b,4b9b2a92-5e54-4141-88ca-e1b021b1fc38}'),
  ('b48c74c2-6eb5-409b-b956-cfe4acc41af3','{0734ffbe-c88e-4d06-b696-a2b12d11c1bb,4219a840-1e43-4544-a7b2-03dc9817d903,4d957f14-eaff-4cbc-b336-43ce80e5380c}'),
  ('b50cc1b9-5f61-4ae8-89cd-557e6b03df96','{30cabdd5-0bcd-4133-87f3-758efa73653c,3de7846a-f5bd-4884-81b8-1c2504eb65ac,409bdfb9-fcf2-423a-8025-a7623d9c6f04,4c4e6f48-b24a-4111-8ad0-625f80591287,4f3f5005-7914-43b4-a4bd-9e9042586d3e,559d4333-6eea-477d-a382-8abcee6fed10}'),
  ('b7376167-fcdf-47c7-a80c-74a4e073f197','{de057fe4-a382-4594-bcba-43436f40a85f}'),
  ('b7ad2461-534b-4ba7-9ed2-06897a3c4ff3','{e4cb56b5-8160-4be0-8e5c-b6b5fc4fcf40}'),
  ('b8ad36ba-57f2-40fb-9e32-587846df5201','{1531f8e9-4ebe-46c2-97a5-5cdadde8c5ee}'),
  ('c4f8b9f4-c240-4659-92b4-85ca09bf7e0b','{07165764-bfbb-4234-8c5f-fbcfb7f223f0,0ad694f2-2771-48f9-8b8c-58912fd449b1,1d6a7c64-0430-42e7-b804-f36bb810f187}'),
  ('cd8aa879-bc0b-4093-9791-4977f34497c1','{011665f4-7d03-4802-840c-dc79faac6eb9}'),
  ('d16497e6-7ffb-436f-95c1-98f162292d5b','{06a60abb-7170-4a44-aa2c-a4adae5b5eb9,0a61f8e7-4a40-4917-97c1-d6fcbcc0e117,2c45c275-eb53-4193-be7a-025600ddea7b,351dc1a7-8d8b-465e-8be7-f5fe8cda5d4a,41159a3e-df83-4a13-8a22-9728531b96de}'),
  ('ddd6f4f4-078c-4493-9b0d-d84a2759796d','{1c3b9e45-743c-4c80-86c0-2624137e1ef9,1ce96158-a259-4c3c-b3d9-29f23b773901}'),
  ('df1ea85c-2378-4828-afec-b5079b56a736','{1a9c646a-1f31-472a-87e5-6acb7301e0dc,3b53fa03-1403-4f10-bd2c-dc82f3764179}'),
  ('e3a4bb7c-60aa-467e-82bd-c9de0382de21','{27fae509-c199-43a9-b918-0b9059cccff4}'),
  ('e5d862e4-17c0-4792-bb44-50ac0ba29161','{33c7a29c-fc76-4196-a0c5-45e75b69dd1e,3e684e27-e1e6-423d-868c-91debb72b82b}'),
  ('ef481bb8-9cbf-4385-8f83-d9e800706378','{251e07c0-6fdc-46b0-b2a5-2ee9db9b73d0,47c5b0a4-6ad0-4add-815e-eb2abd30cc5c,52e7cefe-cc58-405b-8595-7d448a99691f,6103ed3d-e199-4993-981f-4438d4b225c3}'),
  ('f05b954f-d295-4932-acb7-fc9c83aedf78','{0217ce2d-33fc-4b35-a5d6-ddc414cf592f,1ad48a5f-c199-4ccd-8e4a-1a9349fa8355,3939f011-e531-489f-905a-3a40207c9e09,3f615555-0f65-4913-8356-a6b924952f15,4c030bb3-98f3-4a99-8205-6acd304f9ccd,5efdab66-d690-46cf-b814-66b6b9b40126}'),
  ('f485ce2f-ff90-4548-884d-523a91a3a01c','{00f5a155-0412-41e9-bffb-36e50b8de19f,420aab28-8c54-49ed-a1ab-c0c2dcb69f16}'),
  ('f514877c-305d-4de7-bf88-ab5a8389cae8','{191d79f3-aea9-45ff-a296-3df9494abc7a,262cfa67-bd5b-46f7-b4d0-93a08a6d10e0,46815b71-ca87-46c3-9efc-0aac378ca1a0,497326e5-d317-4c45-a36b-67ce8bd7a1b7}'),
  ('f894cea3-56b4-4ab1-b600-c66fc8e2896c','{27a262a2-3ee0-4c9e-bc3f-0b3d6624687e,39b252ca-0e34-4987-b1b2-f0f8aa57b881}'),
  ('fb3d543a-d6b1-421b-9022-c42647579547','{5f7f2414-0ba2-4dac-aecc-9f68329b78a1}')
  ) raw(org, venues)
  cross join lateral (select raw.org::uuid as org_id, raw.venues::uuid[] as venues) p
  cross join lateral unnest(p.venues) v(venue_id);

  create temp table support_service on commit drop as
  select * from (values
    ('83f10402-b35c-4b83-9cc3-38cf79b27389'::uuid, 'bahcesehir-universitesi-gonullu-danismanlik-ve-test-merkezi'),
    ('3adf5cc7-2db2-479c-a7a0-f4550017e9a3'::uuid, 'fundacao-portuguesa-a-comunidade-contra-a-sida')) s(org_id, slug);

  update public.venues v set logo_url = null, logo_fetched_at = null,
    enrichment_status = (v.enrichment_status - 'logo_inherited') || jsonb_build_object('logo_inherited_removed',
      jsonb_build_object('at', now(), 'from', 'organizations:' || f.org_id, 'reason', 'foreign_company_profile'))
  from foreign_link f
  where v.id = f.venue_id
    and v.enrichment_status #>> '{logo_inherited,from}' = 'organizations:' || f.org_id;
  get diagnostics changed = row_count;
  raise notice 'inherited logos removed: %', changed;

  update public.venues v set organization_id = null
  from foreign_link f where v.id = f.venue_id and v.organization_id = f.org_id;
  get diagnostics changed = row_count;
  raise notice 'venues unlinked: %', changed;

  -- The main venue was merged: follow it to the survivor.
  update public.venues v set organization_id = m.org_id
  from (values ('a4ff7eaf-487d-4163-8ff4-a65a65d899c2'::uuid, '5d7acc92-0963-41f3-8d2a-0d898651afcf'::uuid)) m(org_id, venue_id)
  where v.id = m.venue_id and v.organization_id is null and v.duplicate_of_id is null;
  update public.organizations o set primary_venue_id = v.id
  from public.venues old, public.venues v
  where o.id in ('94b47e30-46df-423b-b2bf-5f3b1a783834', 'a4ff7eaf-487d-4163-8ff4-a65a65d899c2',
      'b8ad36ba-57f2-40fb-9e32-587846df5201')
    and old.id = o.primary_venue_id and v.id = old.duplicate_of_id
    and v.duplicate_of_id is null and v.organization_id = o.id;

  insert into public.org_slug_redirects (old_slug, organization_id)
  select o.slug, o.id from public.organizations o join support_service s on s.org_id = o.id
  where o.slug is distinct from s.slug and o.primary_venue_id in (select venue_id from foreign_link)
  on conflict (old_slug) do nothing;
  update public.organizations o set
    slug = s.slug, primary_venue_id = null, roles = array_remove(o.roles, 'venue'), state = null,
    cover_image_url = case when o.field_provenance #>> '{cover_image_url,from}' = 'venues:' || o.primary_venue_id
      then null else o.cover_image_url end,
    field_provenance = case when o.field_provenance #>> '{cover_image_url,from}' = 'venues:' || o.primary_venue_id
      then o.field_provenance - 'cover_image_url' else o.field_provenance end
  from support_service s
  where o.id = s.org_id and o.primary_venue_id in (select venue_id from foreign_link);

  if exists (select 1 from public.venues v join foreign_link f on f.venue_id = v.id and f.org_id = v.organization_id) then
    raise exception 'a foreign venue is still linked';
  end if;
  if exists (select 1 from public.venues v join foreign_link f on f.venue_id = v.id
      where v.enrichment_status #>> '{logo_inherited,from}' = 'organizations:' || f.org_id) then
    raise exception 'a foreign venue still carries the inherited logo';
  end if;
  if exists (select 1 from public.organizations o join foreign_link f on f.org_id = o.id and f.venue_id = o.primary_venue_id) then
    raise exception 'a profile still has a foreign main venue';
  end if;
end $$;
