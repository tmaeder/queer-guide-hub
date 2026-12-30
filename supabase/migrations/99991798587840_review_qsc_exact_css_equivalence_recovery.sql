-- One-time recovery of the exact 85 untouched CSS-only manifests.
-- Existing applied migrations are untouched. Two timestamp-drift records excluded.
-- A transaction-local temporary exact trigger implementation preserves only the
-- already-accepted, automated default-deny venue-location decision for literal CSS
-- equivalence. Native invalidation is restored before this single DO statement ends.
DO $qsc_once$
DECLARE
  prior_def text;
  prior_meta jsonb;
  after_meta jsonb;
BEGIN
  SELECT pg_get_functiondef(p.oid),to_jsonb(p) INTO STRICT prior_def,prior_meta
    FROM pg_proc p WHERE p.oid='api_private.invalidate_changed_event_location_review()'::regprocedure;
  IF md5(prior_def) <> 'c5a4c2c2ec02c567f07fc70e6952a428' THEN
    RAISE EXCEPTION 'QSC CSS: native venue location invalidation definition drifted';
  END IF;
  CREATE TEMP TABLE qsc_css85_guard(
    id uuid PRIMARY KEY,before_md5 text NOT NULL,after_md5 text NOT NULL,version_at timestamptz NOT NULL,
    map_before_md5 text NOT NULL,map_after_md5 text NOT NULL,old_row_md5 text NOT NULL,
    source_md5 text NOT NULL,accepted_md5 text NOT NULL
  ) ON COMMIT DROP;
  INSERT INTO pg_temp.qsc_css85_guard VALUES
    ('0ce9ce1d-21ef-4470-930b-20ab83d07464'::uuid,'60b68cdb8366bac0611fa3a837b54883','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:04:18.233271+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'a95f0546b5c70a88bdd5455c43862951','4a77ff066ad1362c5cabd4021ac84ceb','edbcabe236c2eefac30211defc991ef4'),
    ('1d6c8697-b9aa-4d35-9c48-dfcdab0508cb'::uuid,'7118d0ba513fa493efdc645f31814149','c1443147931bd28586d5350cfd696181','2026-12-28 07:58:31.271426+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'13c6392ff1acd19a0c6abc661228b0f0','e09d4211d8dc1634b8a158da1b9d9b99','f016da21bf47c66b02273a4aedd04b69'),
    ('1fe0b59d-7b33-481c-8e50-972dd8eb51f4'::uuid,'855010f7055dcc5532d41cda5639562c','db4e42677f8a9787da6f7181026d4602','2026-12-25 00:33:24.65955+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'cd35d02dee1af5927db53acd33fab176','0dc65b3f4c104f7aed042045730e79ab','203cea283980ae3cf0210ae3f54c1108'),
    ('2353ab65-83b6-4945-bc14-686680b02ffe'::uuid,'d03507f89cb1bc640e2c2a9971936904','e58d8d7fd0f4e35c87cdfaa6fe443cc1','2026-12-22 16:01:44.391142+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'ccde22e80a5fc76f5558a5f26d114372','d7b8c3c524f1b01ec7400c45cd1eb6ae','409de31ccc47a5861c06056b757c057e'),
    ('24498940-0c40-4fae-9650-559a74258373'::uuid,'85e267159acbabd754e6b11ddb910d43','8a1d62277ac9deff8ccc4a99d1345da8','2026-12-29 11:06:17.736291+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'ae14f081414107cbb5273a78e02e475b','60ef0dd06e516e64be4f6388b2f501a0','2702d0672a8329569090706b1a865d57'),
    ('24e32121-95a2-4ea5-bb1a-aec3489e8ba5'::uuid,'afb28683b23faea581b275b8d8e9823a','eb2d3c1de80da3b262882776d9a7a32d','2026-12-24 11:33:33.589136+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'83da4903a4b55e000b84938309593398','aaa5639e8014cd9c667857f646f67978','26b10a823d5171d5856ce1e9f8a1a4ff'),
    ('2d2f77f3-719d-4753-8bc5-4714e7f56f67'::uuid,'bcb6caf2755d3b11d2ee4ed843372859','e992175823a12301a4981b9e08fec36c','2026-12-24 12:23:27.074983+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'3f6af78eb12f973fa500bdb4ae82309e','45c0930c79adff2fbbc5c2625d3c4044','b8ba85aea583cca2b52aec23c2d2d15d'),
    ('2df4c0c6-44ce-4ec6-9cfd-773ede2ec6e8'::uuid,'ec95046cba7fc6329f6c511cd64b22c1','3bc672203df0b77d2f99c217cff3798b','2026-12-21 06:23:42.255301+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'2b4a56cbe971d67ac5e647e9dcf04e72','4c021ae0422562d123e521180a777a9e','656381ec8872cb212bfeb9493c538aab'),
    ('2ed9595f-53f2-4ce5-83b9-4fedf5e85755'::uuid,'d43fc4133ee4d226e6df9b7ed5f40274','eb2d3c1de80da3b262882776d9a7a32d','2026-12-24 21:38:18.676252+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'a373f7aae5c31013f3b47f750530c3a6','5dc65c5428ba2f1da736d0ce593d2e1d','65e77bd0985e273673616b1e887da6b0'),
    ('3442c2d0-e76b-4d2a-b266-5466743cdecf'::uuid,'4958683515f131ac1addbf83c4132afb','45ce14d32e6055cd542970edb00cdad9','2026-12-24 05:13:34.364115+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'4c4882dfa1b6bf172d7223683e1a254a','f662af3bb86f40366087b52727228dda','8000509cf742b7546cdd437ff7153526'),
    ('36313898-b5c0-4223-8406-d511dc18db15'::uuid,'8a1eb6b8953f0a08162611bad47f6066','b6808cf40ae09649828229c0cee0dfe2','2026-12-29 11:07:17.909538+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f0727c071c4b381cafed95db9236b212','d35add6750e03a80494be6da92ea47f2','4191b80752b8ce70d15754950439a4b5'),
    ('37302a69-2c6f-4346-aff7-3581b3013452'::uuid,'dc58e8c6205c329b8a47c111514cd5a8','c11800e7c5ae625058bf7879c0416392','2026-12-21 05:49:58.145182+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'1a6f153f9ae74a3c89f2602a7c0ef5cf','06df6c94dfefebfdefb5823581b06b32','3914d189f8baa1e0af9f5df99c28ede9'),
    ('38c219d5-b714-4aa7-958f-33e18ce7869d'::uuid,'8b9b59b77b16d137d0c7b2ee71b8d872','a317bec68efb271b9ac65639d4b3ad7d','2026-12-21 05:21:36.621695+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'466f8fde8e8c378419500c2fccf4b6d5','ce7a1d6ccc2040658ca73987477be1ff','3c7daf8fd06b88372b3497fba7cb7f01'),
    ('3af8f4c6-8a46-4203-95f9-1848f0f79cbe'::uuid,'c3f06edfca0d5c736c8a64a1edb817a6','ad75ee8d5a3c58707f3ca1c8260117b5','2026-12-27 21:30:34.853122+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'b75895942b308f9b1754a0a2e387c5b4','defa4eeaae9787302855a8000f74d4d9','9b1d82a04860fc1a8adb22af6a962cd3'),
    ('3ca2ffb1-a72d-4991-bb1b-03030c3ae1eb'::uuid,'c10e5b19e3ddf2117dc6ad35e27e6f83','e992175823a12301a4981b9e08fec36c','2026-12-24 08:08:21.16012+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'833882fdab1a4ba621e900bf54ae450d','92eb27dfafc2b751dc21c8201c556ce3','96ea37a924707078157bc0b3b53e5295'),
    ('43a7cf0c-3b85-48b2-bca3-e4b5b6293bc3'::uuid,'4450a0fab9cbf9f46fd6afb58bc5791d','8a1d62277ac9deff8ccc4a99d1345da8','2026-12-29 11:01:19.969131+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'86228aa8039051856f3c15f90c0a4fa3','b2081d9fa5dc4fe182553313fc9e79b7','fc2761d5d4197aa400a40c2aafeb349b'),
    ('472796e1-6c95-4d66-b69c-06c652407c30'::uuid,'396ac4742fd39e0a67d86cf2c5823754','0803c066aa4e7fee97a73b20b9003486','2026-12-21 05:12:20.832043+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'c645f62baaf027507a6cc072e11eb868','b3c2396d54d9fc6ed3bf95b6389e371c','41db21664bafab7bb45f151b9a424212'),
    ('4dcbda72-bf04-40e4-8abf-691d0c3d635e'::uuid,'8e3108f1fedf807b40db5b238eed9711','3bc672203df0b77d2f99c217cff3798b','2026-12-21 05:01:08.914657+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f820eaace61f648f88902da325774f0b','1b8acfd43c3c028769a719891efc23c5','7413065f8a1b320260e67f507f891793'),
    ('4f7b9358-339e-4e23-a685-48b7b31b0721'::uuid,'4fb4b9c7e741640907115445d6c3b116','693d692bc01d427ddb3bb979b14e9ba9','2026-12-24 13:13:20.320972+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'7e01b46ece3143140d5919c48ef4f851','654089a98c3089ce76a0236b3c8a5441','64c1622d99b2f9d4296d4154c7a48e39'),
    ('5523cf20-9312-4763-9dda-7f722b7af88c'::uuid,'67bfb2c2e80bea676110dc4d9031e71c','225f37ab50fa90dec1b9bd22069e5fa6','2026-12-25 03:18:30.828027+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'b4d04eac67a6b39affff830921a58c0c','047b328aaa9152930390dacb70bd1cd3','c46f8a2d242666f403c11b5c562ff58d'),
    ('560d9e14-7e0c-446c-8bc0-441e6fbb54f6'::uuid,'fefe2a102dfba089015ebb8858357dfa','2cd212d58d75b30771fe3322debe0610','2026-12-21 05:14:50.576959+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'139f54c815fa5e0cd3c40c4073f7a703','4047ad5a7a3d45f219717ae36d6f6dd5','5a73a0313b38bee29dc31f2642e4c713'),
    ('59859552-a6f4-4a25-a90d-0a6e127cee53'::uuid,'8ff347554b76e40f228e1bcd216d64f3','a1a286a152784dce576fa511d7ee915d','2026-12-21 06:23:42.255301+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'4abe794ca974be2fec86957d5bd6f4e4','103abfc13b497bfe1116a6e8aa993e8b','1e676b907900b0c84d0eedad6f75c8c5'),
    ('5b2d4f1f-9b83-4c12-891d-4ada64feb6c2'::uuid,'bee3ab7c671614e866fbacfb1c02f576','2dbf109913dc280f6b87f063e321c7fb','2026-12-21 07:12:46.552286+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'53c97cd565a2bcdf85c0a605b37d5e48','981b7eb7676049dc10fd5413051cceb6','6e5f79e13c210b9fa301b3f18959c277'),
    ('5d805681-582c-487a-b756-138873a81662'::uuid,'bc441d3b810c7588ab31e9327b85c272','6870643dd314be4a1f4be6346ec12e54','2026-12-24 21:48:20.318596+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'5520a3a28d990ce0cc813b8c2853241d','be3878384d054d80dac3749ebbe5df4d','02a44e82a75913575f0d6948d32d1f4c'),
    ('5f60a3bf-a848-4a43-b915-4a1192bdbc5b'::uuid,'5de8e5505c49bcdeda76b032b83e069c','aaecad549afb96370c239085812a3044','2026-12-21 05:33:04.390917+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'c319ebb720b590f0bac9cb453c13319c','e6167cc864e0800749714b354d0c12f3','8443f510608fae1136d55847b10b17a2'),
    ('6135194a-09d5-4ee4-a6a2-f353b0846eda'::uuid,'232bc5dfb50ff5e4fbed31ffe86fadec','27ea5bf709f0291e263cc34fd8f49efb','2026-12-21 05:05:42.451127+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'46b4543bc0a2d4a22d38b30a5ab06c2c','d2ab2a34dd2fa021788e8aa718bc7ae9','37b5bbb074c9f34323a43f9142fbf738'),
    ('625ed2a1-6e10-4ebc-aa27-42089af9245b'::uuid,'1c611dc5a5d22c53ffff15f932c9b59a','225f37ab50fa90dec1b9bd22069e5fa6','2026-12-21 05:35:42.478191+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'c92adfd2f315b07c2959a1aee4386d7c','bc60d762768f97f21571c274106e96fd','f70eaf6b8df3547a003b284e2609db45'),
    ('65169a3c-7ee3-43c2-93c4-4c291472de3f'::uuid,'f0139a35af49cf35490c8e1835d0dd06','21415c8dfecc66143e112fdb47c4b172','2026-12-24 06:48:38.080561+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'4f67dc6c204d0065779e243afa7ad12f','92683fa983c72ec5e39ea215aed95aa9','438101d4e265494d56ffbd7ee2e061a0'),
    ('6904575c-5be5-44cf-b83f-c3ef80b903d4'::uuid,'0d094912c2ca8f22d0908059ea516bde','6870643dd314be4a1f4be6346ec12e54','2026-12-24 14:38:39.923694+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'b8dc23afff8acfbee37887829b16c59c','bdd0d0d319840c71ef3c0678f1956a2e','c1c354e1de393854e65ca672c949d0c0'),
    ('73004821-11d2-49ab-a6e1-e90ffe285d23'::uuid,'eb6d37280e0f3d622dd9a7646b72c4d7','3e2bc3d7c09fab3b58595ffa16804d9d','2026-12-28 00:53:30.415602+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'58c0b0f270eb5b3f75179d309466102e','ad3b5bddb39dcbf29a2eadc2d88b7482','f267c5ceed624da0dee0e561ce7d5666'),
    ('74cc49b4-b20c-4461-b5f5-c503fdd185c5'::uuid,'e8b2e70fef03a8d81e1da2ba31cdf841','b380c2a85452b02667c1bfe184822d02','2026-12-29 11:04:18.233271+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'de4f8e0a4501fc810fab29c5301c0b57','2ee6a99321e9e19eaa98d37670c1e5fd','89b2fc9dcf9265f068239789869523be'),
    ('82f7d429-a733-4ef1-8215-d1534c859ae7'::uuid,'fb5f48d3937a6ffc63155f4beb0a3148','6870643dd314be4a1f4be6346ec12e54','2026-12-24 18:48:12.984646+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f4de892cdea276a12b7f65111926f60c','5211895d420492f9507136793c0364ff','c1bbb5f348c3d3a85f9f1ddbc99f8f36'),
    ('8328341e-14fd-43f4-902b-1800c16e3674'::uuid,'cd22f41cd3f760a34ac1f15c8a5e8b65','5ed4bc1806350a766ee95ca6676d27ba','2026-12-21 06:05:43.018573+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'7eb6008d799f3cb48fceb2629ed7194d','d48c79e2468e4e7d7c299fe5841e462a','4e2e4cb5e278a5f2d388ab499d271517'),
    ('865ffefa-319a-4306-b744-a3de706ce619'::uuid,'285fb4fe72fa5b6f441a7eaa69f7ec19','93aca38a014a5dc0f631e3be8b60fcbb','2026-12-25 08:13:12.69636+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'345f703a71b93cd39e2a5c503aa29358','3c6c21d7a13d802ae531f2fd0187abef','bb073631a23015a859cf085a00553dea'),
    ('88c56e43-e05d-4174-96df-f7d3c5a239d7'::uuid,'4f4690c41f1787458f971fb01f9ed664','c11800e7c5ae625058bf7879c0416392','2026-12-21 05:39:11.932277+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'34252f2eb629a3d798ff46c0f9551ac9','e996e6e4f08ab61a4bada047e0566128','7325e136539386f84bf50a0bde812af8'),
    ('8bbfb2a9-6d01-434e-b743-8a4d98c3aeb5'::uuid,'d3e32fdb4f025b24c5401fc3f5f09594','6870643dd314be4a1f4be6346ec12e54','2026-12-21 05:07:45.299155+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'22cfff20927c9089175d981ab0e47731','ef494ad101fab3c31e15b4076bfb3655','595d913bb73667fe5fcc8518600b0e03'),
    ('8d039684-7c05-487c-b9e3-f81e36d54125'::uuid,'476553026fed54468969a65bb9be3fa1','93aca38a014a5dc0f631e3be8b60fcbb','2026-12-24 10:43:41.115262+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'3a7deda6c829b2d94e41936cc2c1ddf1','56477fe24eab4cecb4a8d5b256c14d98','782489e9e0fddc11f278f5dbe1c24258'),
    ('8ea2c794-e7b6-4962-b030-7c37b031453b'::uuid,'f70485fb74e3149bf259db07481263cf','12342a6a931f4cf85e2063f86cf7ca9e','2026-12-24 05:28:21.243572+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'efa513d4e2546226260c180af4c59013','ff67e4959924f38011f13e6d49ae4113','b399fed3ff755e5bea905c7ffadd6959'),
    ('92847748-d4c9-4abf-81da-ead0667e5010'::uuid,'0143e20b55f8f7fde51f77314b23ea23','693d692bc01d427ddb3bb979b14e9ba9','2026-12-22 16:10:17.482214+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'cd80d5aa924a361da7393c6e03bd4016','d7348e8f1cc6f981a21f21bc56ae7b4f','e11acdf364bdf25b441e99ff10325fc2'),
    ('959c4b91-ef3d-4647-b340-e39cb6ddafda'::uuid,'f3a40d0ba6b68fcbcc0aeec2cea7ea6a','0e91a08aa7cfdf74faf21b92bbf85b4c','2026-12-22 16:57:01.717725+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'7c7ce430986d65cd4717e3be4e7f177c','451ae1928513e467beca5c1d0a3ea26b','0ff5f65aed9ccf6c4c3882bf2a87763c'),
    ('9ddf6e6a-034f-41eb-a81c-154ab74938d9'::uuid,'e4fc9aa1efe384c956013816abd2dbad','3fdad050f6a08a69b22ae7152e7a2b05','2026-12-24 11:03:28.841216+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'3493e44c34267d53236b46f8aa66d04b','96ebfd4461bab2a5c345bbc0b3ba665f','b076b7512da4b35a2048d55142387175'),
    ('a526009f-33fd-4682-9e8b-348921d86d57'::uuid,'8fd712a38bb41472533e7577ad0a1798','3bc672203df0b77d2f99c217cff3798b','2026-12-21 06:41:44.879346+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'8a53819f7c4638e8f65e003b8330bf2e','80c723cff46baae410af22a831fcce26','ae6ffc52610f40033778575d59e20cf9'),
    ('a5bc11ed-29d3-4fc0-854d-d8ef5c5dee68'::uuid,'38e372caca67384af8f4bb7f6098662d','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:06:17.736291+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'ced30ef8dc1059fa38d68a162de08984','dee860661c0bbfb704de7b059e68cf7e','8a2854daffe1a8373298ceedf49ca961'),
    ('a7ad5518-4689-41ab-b6ec-53108d99130d'::uuid,'9dc4436d56e061c00c8e23de09e24a61','34a4cf256a58f765ef4ef461b4d7fcac','2026-12-21 07:34:10.713563+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'30949c68c271d6cdfaf6c03f017b971a','b755f96d2b9cbff58132bf5b8ea3f17a','3522e4396f894ba3d8f7f31c9109d61f'),
    ('a82b0722-4352-4664-b4ce-ffed191a2bee'::uuid,'4c219826dafb86f9433d40a5335a667e','6870643dd314be4a1f4be6346ec12e54','2026-12-21 05:42:17.171284+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f3501de26822dd2909029e2358589f8a','372e4fe1dc3cc33e9f864c956c193655','354901a07368f43f53e7beaa3a2f13eb'),
    ('a9ed322f-70f6-438b-82a2-d167e6075584'::uuid,'926f70dff1ac5b05d845b4d4728e7506','36a4fc7d23831c769d0960fccbc895fc','2026-12-27 21:36:32.788152+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'4acf2a4ef45d406f0668a1469f733b78','023481319fcc031cb787c05a2b6606d7','6172f8ef3e3108887688a9ee2370bfc6'),
    ('ae2cad82-197c-4365-8e6a-f7bd5b0f86ca'::uuid,'44e5e39f523bdabe3cc0a1c0d83b09e1','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:07:17.909538+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f1641f20b20adfe8fee685dab28ccfce','e81fefa7fa7eb31a68913c8603ba08c5','87b891cbc46f6f677dbc5a1872d33c7f'),
    ('aed61847-d126-49ad-87fb-4e4566530d2b'::uuid,'86a71722843b9fd4acf41d7759c95384','b1781a34b493dc2a3e98ff6d2218b941','2026-12-24 15:43:18.462979+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'474f23099d26f7fd083188c245296291','6d8bd721eb8814f1831b23f30d5fb679','9a40f2a90a368e167bf7a3d7bc8a2949'),
    ('afeb8dd9-3b9f-4e98-9d92-5853a0632cdc'::uuid,'ec86ce43360b0f29004751c48870b2e4','c11800e7c5ae625058bf7879c0416392','2026-12-21 06:41:44.879346+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'948ed5efac497db8ef5d4977547f8028','720e2cbdfe026e72099d62713afac03b','3b2bf7a58110934ac2829e9e3b7e4b26'),
    ('affacdcc-3daf-4f14-bf7e-6075259a5e80'::uuid,'89543e39bf72ef07e9890fec4ae19546','aafad34390a186c8de2e8288f8539704','2026-12-27 21:28:32.373277+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'24f2089a90b3c78281c1f38bd177cf11','2cad56d2df938011e3d05206814e1770','f1b2b6144847a89d9307fbf68852cc28'),
    ('b1c09320-d82d-4808-b229-b86e0baa54f5'::uuid,'a494d0f754709e924329e8d4e04cc5ee','3bc672203df0b77d2f99c217cff3798b','2026-12-21 05:46:52.760203+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'d2559d24c822bca82d947d1f5fede9f8','53f8f556a153eb2022b8d1d2b81d91cb','6646d4d033cc11d124dd25dd1b5e4438'),
    ('b22c1345-d67c-49ce-bd97-e26789913522'::uuid,'0325823f9996c79ba0e06d67b18c6460','f3a3fa66c3dc73eaa8ddfeb1109e5d1d','2026-12-21 04:59:36.733428+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'51ba5d348c15a4f620dad10fbbb9f7e0','111d0bc52959d836d0c42c454a1023b5','9f9e1f22f3fca80658c3138ae60462d6'),
    ('b251c506-36ab-4e65-8a97-ae8221bc6a57'::uuid,'1fd03c13b57e5596dc78960bb39bf5ef','c11800e7c5ae625058bf7879c0416392','2026-12-21 06:01:14.544703+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'252b03dba5e787ec00c18e02858a0046','b240bff4a8443828496fb5bb0edd02d7','466427e5ec9ee66e0bcbbf846cddf1c8'),
    ('b2921cdc-3e45-47c7-8c1b-6c45f05288ca'::uuid,'86f324eccb0d1d484d949211370c70c9','a9cd7f1f3ce46e5f206d2bea788f12d9','2026-12-22 16:03:41.888186+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'41c967aa97e6d1d6d2b6f58a3e46c89b','104cde7430300f2bec4e525e30be123b','b37032b48cb83778e33a02ffe4b133fe'),
    ('bb23ce47-2b23-492e-9150-1869824090d1'::uuid,'80f91296e5232e0b70f6db497d3a6897','2deb29b6016b2c103ead0550aef2fe57','2026-12-24 08:08:21.366538+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'48298b2dc6c514c7ef4a2da46c05af54','fda43ca75712614b20a3f571e650fd79','cf8788204c63d46dd3711c4fdcefd08a'),
    ('bbba452c-918b-4470-a387-bcceae4fd051'::uuid,'a6a27ef22ea4917e83147b9fafd9209a','218a72aa2e9e756d35c0b00c47fed22d','2026-12-29 11:05:14.113217+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'1d5bc582fd8aa559a20b08eed2b01277','fcd10674ce550d8ea773e7200d85289b','005adbbac841a10f08e7ae8e55b5f6e3'),
    ('bf618037-4c15-4416-97b9-b4a9c7c1208c'::uuid,'8a989e27b307b56b39e6b166a972ec9c','8a1d62277ac9deff8ccc4a99d1345da8','2026-12-29 11:08:17.565156+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'8084abbdbc2bc570018907a3b9331e55','a24da63233d8a48779f2fde4b62dacce','c51071bba94c5d433c753b2b40633df2'),
    ('bfbdd507-5fbe-4fd3-817a-1bbb2fb5b441'::uuid,'0c5469ce09b61b743daef3906bc11622','9915a31bf4ffb2020a1057babf62e2f0','2026-12-24 13:53:25.622315+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f2c5ddef100758fb818898fae9228f10','df9ef210eb346e51388f060625ade6e0','9fd20e8a6c71be07e2d983d4f9f9761f'),
    ('c0aa9b83-09eb-4919-a371-efe28bd78d58'::uuid,'0915a1ef70c3aa050ced18ab19524a8b','c11800e7c5ae625058bf7879c0416392','2026-12-25 05:38:06.806799+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'2cd220fc439964eee772050dd9932129','fbb10abf0e5981c618a81334c0e06d66','2ea1fcffba2ae1fae4f01af25d47ac0b'),
    ('c3b2d4aa-0a75-4512-b049-7e2ca9c23887'::uuid,'72d54cb40d86027593902835bb56ca2b','6e52f1b4d954b0130ab6e85b7b3a8b2f','2026-12-21 05:40:47.002153+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'d943012bd04c0e582935a60b7f2183b6','7a6b6eb18414aa469690c03348d1ddd1','d4540181ecc328213ac6c0a1338986f8'),
    ('c7e4a74e-c53e-4eed-857e-62502ad363a1'::uuid,'6296c2ea532a538a7152849497982562','5473fb490096d9fec76a64bfe07d894a','2026-12-27 21:32:02.884517+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'248ff91a6b813eadf23c8404489f0fa0','4b5f56af5b4e659a4934ec20f0444d13','56598eb738ab63c61b7fcba41d182222'),
    ('c8d38f0c-99ef-4c49-a035-030c4d395e94'::uuid,'9f95035ba35addb785d8e5136ee2baee','8a1d62277ac9deff8ccc4a99d1345da8','2026-12-29 11:03:16.684266+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'4abc5b280dd061a3cfd7c1547d7248f1','5d34b49d4769f06f9402b64e66cc9bc0','5cb411961d5dff625f96e2d77938ec0d'),
    ('cd537f8f-6abb-41b0-a989-8f4948d4ca3d'::uuid,'8e101ab34147b614dd43690cd310f5bb','8b77494212cd07354cbd34359c5063c7','2026-12-22 16:15:59.593337+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'d801665256553a88b4702ad44ebe8fb8','14d6f6451262de008d341ba408cb33ac','6af4097885af382191b34e23331c43e0'),
    ('d5d6725a-e5ee-455d-90c3-a772a1aad291'::uuid,'3d90e0f420bc0df007cad266430a2e63','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:05:17.130942+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'65db5fe4c51c5c4d319d2b3ed708364e','4eb0fce5c90a70c936fbd50c9d4f00ce','711cb0f32252a7ccb9f4cf4636f20c8f'),
    ('dae0bf46-33b8-4ad7-b313-84653eb622cc'::uuid,'11ee8f2e9e133ee4e928525486951727','21f03c34b781288b46f8ce2c6cb082da','2026-12-27 21:28:32.373277+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'90f52a9e44332ed35c964a13b5644704','acd9fa694bf8720e642eea41358f74f1','c70354b7ace70d3de1ec91445fb3a90c'),
    ('db95ccab-ae83-4ee0-a6b0-31e61cc8c3a7'::uuid,'a5ba8e75d53ea0b22713250735a4593f','33e4cd6888aaf5b7b45dd8b01d235181','2026-12-21 05:19:52.514064+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'1ebd858b9703269a881956a324d80555','901386366404948cf2a1d6df8ac81e0c','8031e71143830e7cbf0fb57d72a51633'),
    ('dbdc49b3-2735-4a17-9d62-1fdf01771051'::uuid,'31f9f2953e243cb1f9563cf3cc85b5a0','09a38aac801859d347a495eccf641631','2026-12-28 01:38:03.587901+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'dac590276de2f8cd529e52dcda352019','4418d7228b86ef24f9776b341c48b4ac','13c71ef646a8a40c678d12895a03124f'),
    ('dd20b3d7-b6b5-43be-93e0-1270bea3566f'::uuid,'1a325bcc1865940e86912d6a8971fef7','92458955a0ee170e953735ce4e4c2c8d','2026-12-28 01:38:02.615109+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'f0fa8ed5364cb8277001af47ba78db65','1afdf352eb9dd3b915a5dd37a81e31b5','f950b8ba2f3cf755f4c87636a57fc1f8'),
    ('dd402c4d-8fb2-4cb9-bdf9-584a8e488fe3'::uuid,'ab19c5c545bbf7aa0fcba32cc0149725','cc80086a37d49028fbf9f63a3a37f0f7','2026-12-24 03:48:36.97475+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'299954513f3870decdd876dc516d6a0b','9a944042c4ce87242c1e46b166ba1d4a','5a76403c542cf78de220ca4dd8057862'),
    ('dead430d-c1ad-4c33-b3a1-0cd9a40bcede'::uuid,'43cc1e7e00bf790e2fda787734fa634c','8a1d62277ac9deff8ccc4a99d1345da8','2026-12-29 11:00:23.134725+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'372ef24de263fd42b1b29bbe0e022afd','e19b94dd05c76cf0399685005d9d0a42','b082a5af1b45f40ebbfc7f74ea17e6b4'),
    ('dfa24894-8192-4c24-b9bb-00472b33627d'::uuid,'6fb87947e3ab9081ecefb062dda43606','11c5747114d95692254227d327f73c84','2026-12-21 05:10:44.543328+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'64816e085deacc8ae42ea2242bfff745','7a3e0aae24e56454a319fd97f4f38ad6','80c9f4701d8944c15be2dc0832d1b607'),
    ('e8251570-bbc5-4299-9a1c-8691e26e1a5d'::uuid,'c394d7afc05b5a284fe134f7205c0d47','c11800e7c5ae625058bf7879c0416392','2026-12-21 06:43:12.966083+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'95caa9da4b904da5aaa4d3440d83a538','9aeb67635aab7f2e1f31859bdcd050b5','2c89ddffbf94b05c90dc319960bae9db'),
    ('e8cf4b9f-7e9c-4452-9d61-e255675fecb6'::uuid,'c7f2f089cf06a84ca572a076b1e3794c','77efc30a75a60073eb230124b2bf9c4b','2026-12-24 11:48:23.704002+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'5aa68c0d592bbd90bcb5b31061765058','c499909458ed7ce85cc819fc23da927f','87d1d645a8457b84616a9dd05eb129bb'),
    ('ef07f67c-32ca-44f7-b5e1-407d93ae5a1d'::uuid,'47a436809a7aa16e7831aea8ffeb59fb','88fefe23c7d9d94444b5a4c238379a7f','2026-12-21 06:04:06.683864+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'b82b91e26e594db0e7998a8855e22731','3f3a6db64c8ca2eb705ac194b7b972ae','dde3bccb28940619d8e22faecf5a19fe'),
    ('ef61e61e-21cb-476d-9d11-5ba3aea5c9ad'::uuid,'8c73e5ec2893330f51f8ffdfa791238c','548dd054bcf0435c10626643ddf52ec5','2026-12-24 11:13:37.955435+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'10d0e9ac761b74ba5e22a1041cabcf98','b15f9fbe79392794d0e43d68b8534eef','b57363d5999520eb7eb13375d06a7c3f'),
    ('ef865715-7305-4330-9966-415272f40414'::uuid,'008c1879d6cc65ef6c0df0b1064ded13','cb281523f2ef2127944e3cfab3553cf8','2026-12-21 06:53:14.3235+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'36b57d615aecfe0ef622907d23853477','2ca3ce5b49e1bf7fdca22784c561b303','ff6ab05f7d021228b596f4565f3ddd21'),
    ('f1f0b7f6-010b-4c5b-89cc-5c08bc55fb69'::uuid,'3565a490a2e013ababb48f9527e2bf7a','b6808cf40ae09649828229c0cee0dfe2','2026-12-29 11:01:19.969131+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'0e233ec6390d1c2f384820538c198f55','d25a0d00885f9f082c2cdc489e213fbf','e8105c30b635a642d6e3142b74a182ca'),
    ('f1fc8f65-aa89-4eae-b1cf-32d8a5784b2b'::uuid,'779ca4fa6084285364a65a651f4bf4da','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:00:23.134725+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'6f4cf46bfdb54e7b818626f48a354d92','cefeb89ae088e0f5328e1418a6b3039d','b75fc827c48ea37ce7f7327a29d10dcb'),
    ('f2c12bfa-49d9-4541-b0c7-9d9e1e80ebce'::uuid,'d39d173ae803f9fa3e6c8b6c2cb6973a','c9c5cad8bdb16eb8733c2b5087fc912a','2026-12-29 11:10:18.238462+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'bfd89252c405335cd0d6cdaaa781c8f9','5dbe0a9f9bcce21c6233fd20ce179622','8bee0052ac9661b7285afd84c7a10828'),
    ('f5f01885-bb04-4a0c-a8c3-11684de9f4d7'::uuid,'1b86eca3cb3c74707986a084aa0b9cdf','693d692bc01d427ddb3bb979b14e9ba9','2026-12-22 16:06:13.32897+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'0f4c34db36a8029b4edd63e6d352f4b1','11fec9f35b59d3585da70760427c7979','a8149b489811749e3768d70d167d09b1'),
    ('f7ce9b3b-f829-4ddf-8dbe-09a945e96326'::uuid,'fd3f9dc77e47163da22cf559e88d9be9','693d692bc01d427ddb3bb979b14e9ba9','2026-12-22 15:36:10.393597+00'::timestamptz,md5('{}'::jsonb::text),md5('{}'::jsonb::text),'94e53af8be8b10bfad03bbca8d58d198','8406d16ceb9052c49b0148395826a952','e722aaa480a70c2eb25935376dc745fd'),
    ('0a250df8-3ba7-4817-a7e7-53224ed9e954'::uuid,'60bda7ce692d636370564e2e44982c18','c11800e7c5ae625058bf7879c0416392','2026-12-21 06:05:43.018573+00'::timestamptz,'a73e90e74909db3331dc300ff958b580','e6b9177689f010791e122ca07773db74','62decdf3e5548ba74e46885d16672c56','bf5d5417d583cca5db27e57b5e47e19d','224fc9bde0ad2f87342bbfb9243ada99'),
    ('1178f5c8-ee1f-4be1-bad1-bbf2ab8807da'::uuid,'e5ab4e3d2e214c51a9df0802e49bd368','f7d1c9d96bab4e7b99d1ea7217a672da','2026-12-22 16:02:41.574614+00'::timestamptz,'2da2a351e38b4e63e0645c900bc415a9','a33b791e1ea77291ffb91783cab7c5a3','6b176e7a343f7851a367902952afbb02','e032ce1928e13cdb1a4af985e06101c7','4b7c4092aafebe45e06c1301e322fd2c'),
    ('1456d19f-3ae6-4052-a4d2-476e3cb180cf'::uuid,'dd3a3e94e829a462164ab37a8b377414','c125f4480813d4c781c628f3f286d165','2026-12-28 18:08:12.611599+00'::timestamptz,'93688c7d4e2f8d1d1eb62de7db20d864','93688c7d4e2f8d1d1eb62de7db20d864','c4c2ad206b9256e7dac794dc3b6a7c6c','c07457ce103810adf2736d3bccaf55b5','4aa6f6b289a93827107dc405e49998df'),
    ('14a619d9-1165-4285-acb8-b7ea1618b53c'::uuid,'94dc14e03f6af72314b027712a7b41a2','045deacf3f4a83654bb7fb66b54b4eca','2026-12-21 05:16:25.938695+00'::timestamptz,'533a839fe37394c7d5b7c4367aa74952','c740995dea942081218037e6d5f2014a','b06969fe51f448dfd51374f5320e87aa','e2c899d9198dd9042b109e288d4f8ecc','e5fbf86bb5d9d791f46a068841758a01');
  IF (SELECT count(*) FROM pg_temp.qsc_css85_guard) <> 85 THEN
    RAISE EXCEPTION 'QSC CSS: exact guard inventory changed';
  END IF;
  EXECUTE $guardfn$
CREATE OR REPLACE FUNCTION api_private.invalidate_changed_event_location_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 -- One-time exact QSC terminal CSS repair only; no permanent exception.
 if auth.uid() is null and exists (
    select 1 from pg_temp.qsc_css85_guard g
    where g.id=old.id and new.id=old.id
      and old.updated_at=g.version_at
      and md5(old.description)=g.before_md5 and md5(new.description)=g.after_md5
      and md5(old.description_i18n::text)=g.map_before_md5
      and md5(new.description_i18n::text)=g.map_after_md5
      and md5(to_jsonb(old)::text)=g.old_row_md5
      and strpos(old.description,'#block-')>1
      and new.description=btrim(left(old.description,strpos(old.description,'#block-')-1))
      and md5(regexp_replace(regexp_replace(substring(old.description from strpos(old.description,'#block-')),
         '#block-[[:alnum:]]+','#block-ID','g'),'[[:space:]]+',' ','g'))='ae44cb7d049a8152d84af1a3b7e10cbd'
      and ((to_jsonb(new) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - array['description','description_i18n','updated_at'])
           is not distinct from
          ((to_jsonb(old) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - array['description','description_i18n','updated_at'])
      and new.enrichment_status#>'{tagging_v1,processed_at}' is not distinct from to_jsonb(now())
      and g.source_md5=(select md5(jsonb_agg(to_jsonb(s) order by s.id)::text) from public.event_sources s where s.event_id=old.id)
      and g.accepted_md5=(select md5(jsonb_agg(to_jsonb(i) order by i.id)::text) from public.event_quality_issues i
         where i.event_id=old.id and i.status='accepted' and i.issue_code='NAMED_VENUE_UNLINKED')
      and exists (select 1 from public.event_quality_issues i where i.event_id=old.id and i.status='accepted'
        and i.issue_code='NAMED_VENUE_UNLINKED' and i.reviewed_by is null
        and i.resolution='Default deny: automated research could not verify this proposal (missing_action_candidate). Nothing was published or changed; a new source reopens it.')
 ) then
   return new;
 end if;
 if row(new.title,new.description,new.address,new.venue_name,new.venue_id,new.city_id,new.country_id,
        new.latitude,new.longitude,new.start_date,new.end_date,new.data_source,new.external_id,
        new.website,new.ticket_url,api_private.event_location_review_provenance(new.field_provenance))
  is distinct from
    row(old.title,old.description,old.address,old.venue_name,old.venue_id,old.city_id,old.country_id,
        old.latitude,old.longitude,old.start_date,old.end_date,old.data_source,old.external_id,
        old.website,old.ticket_url,api_private.event_location_review_provenance(old.field_provenance))
 then
  update public.event_quality_issues set status='resolved',resolved_at=now()
  where event_id=new.id and issue_code='NAMED_VENUE_UNLINKED' and status='accepted';
 end if;
 return new;
end;
$function$
$guardfn$;
  EXECUTE $plainwork$
DO $repair$
DECLARE
  candidate record;
  old_event public.events%ROWTYPE;
  new_event public.events%ROWTYPE;
  cleaned text;
  block_start integer;
  source_before jsonb;
  source_after jsonb;
  protected_before jsonb;
  protected_after jsonb;
  cms_before jsonb;
  cms_after jsonb;
  job_before jsonb;
  job_after jsonb;
  applied integer := 0;
  skipped integer := 0;
BEGIN
  FOR candidate IN SELECT * FROM (VALUES
    ('0ce9ce1d-21ef-4470-930b-20ab83d07464'::uuid, '60b68cdb8366bac0611fa3a837b54883', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:04:18.233271+00'::timestamptz),
    ('1d6c8697-b9aa-4d35-9c48-dfcdab0508cb'::uuid, '7118d0ba513fa493efdc645f31814149', 'c1443147931bd28586d5350cfd696181', '2026-12-28 07:58:31.271426+00'::timestamptz),
    ('1fe0b59d-7b33-481c-8e50-972dd8eb51f4'::uuid, '855010f7055dcc5532d41cda5639562c', 'db4e42677f8a9787da6f7181026d4602', '2026-12-25 00:33:24.65955+00'::timestamptz),
    ('2353ab65-83b6-4945-bc14-686680b02ffe'::uuid, 'd03507f89cb1bc640e2c2a9971936904', 'e58d8d7fd0f4e35c87cdfaa6fe443cc1', '2026-12-22 16:01:44.391142+00'::timestamptz),
    ('24498940-0c40-4fae-9650-559a74258373'::uuid, '85e267159acbabd754e6b11ddb910d43', '8a1d62277ac9deff8ccc4a99d1345da8', '2026-12-29 11:06:17.736291+00'::timestamptz),
    ('24e32121-95a2-4ea5-bb1a-aec3489e8ba5'::uuid, 'afb28683b23faea581b275b8d8e9823a', 'eb2d3c1de80da3b262882776d9a7a32d', '2026-12-24 11:33:33.589136+00'::timestamptz),
    ('2d2f77f3-719d-4753-8bc5-4714e7f56f67'::uuid, 'bcb6caf2755d3b11d2ee4ed843372859', 'e992175823a12301a4981b9e08fec36c', '2026-12-24 12:23:27.074983+00'::timestamptz),
    ('2df4c0c6-44ce-4ec6-9cfd-773ede2ec6e8'::uuid, 'ec95046cba7fc6329f6c511cd64b22c1', '3bc672203df0b77d2f99c217cff3798b', '2026-12-21 06:23:42.255301+00'::timestamptz),
    ('2ed9595f-53f2-4ce5-83b9-4fedf5e85755'::uuid, 'd43fc4133ee4d226e6df9b7ed5f40274', 'eb2d3c1de80da3b262882776d9a7a32d', '2026-12-24 21:38:18.676252+00'::timestamptz),
    ('3442c2d0-e76b-4d2a-b266-5466743cdecf'::uuid, '4958683515f131ac1addbf83c4132afb', '45ce14d32e6055cd542970edb00cdad9', '2026-12-24 05:13:34.364115+00'::timestamptz),
    ('36313898-b5c0-4223-8406-d511dc18db15'::uuid, '8a1eb6b8953f0a08162611bad47f6066', 'b6808cf40ae09649828229c0cee0dfe2', '2026-12-29 11:07:17.909538+00'::timestamptz),
    ('37302a69-2c6f-4346-aff7-3581b3013452'::uuid, 'dc58e8c6205c329b8a47c111514cd5a8', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 05:49:58.145182+00'::timestamptz),
    ('38c219d5-b714-4aa7-958f-33e18ce7869d'::uuid, '8b9b59b77b16d137d0c7b2ee71b8d872', 'a317bec68efb271b9ac65639d4b3ad7d', '2026-12-21 05:21:36.621695+00'::timestamptz),
    ('3af8f4c6-8a46-4203-95f9-1848f0f79cbe'::uuid, 'c3f06edfca0d5c736c8a64a1edb817a6', 'ad75ee8d5a3c58707f3ca1c8260117b5', '2026-12-27 21:30:34.853122+00'::timestamptz),
    ('3ca2ffb1-a72d-4991-bb1b-03030c3ae1eb'::uuid, 'c10e5b19e3ddf2117dc6ad35e27e6f83', 'e992175823a12301a4981b9e08fec36c', '2026-12-24 08:08:21.16012+00'::timestamptz),
    ('43a7cf0c-3b85-48b2-bca3-e4b5b6293bc3'::uuid, '4450a0fab9cbf9f46fd6afb58bc5791d', '8a1d62277ac9deff8ccc4a99d1345da8', '2026-12-29 11:01:19.969131+00'::timestamptz),
    ('472796e1-6c95-4d66-b69c-06c652407c30'::uuid, '396ac4742fd39e0a67d86cf2c5823754', '0803c066aa4e7fee97a73b20b9003486', '2026-12-21 05:12:20.832043+00'::timestamptz),
    ('4dcbda72-bf04-40e4-8abf-691d0c3d635e'::uuid, '8e3108f1fedf807b40db5b238eed9711', '3bc672203df0b77d2f99c217cff3798b', '2026-12-21 05:01:08.914657+00'::timestamptz),
    ('4f7b9358-339e-4e23-a685-48b7b31b0721'::uuid, '4fb4b9c7e741640907115445d6c3b116', '693d692bc01d427ddb3bb979b14e9ba9', '2026-12-24 13:13:20.320972+00'::timestamptz),
    ('5523cf20-9312-4763-9dda-7f722b7af88c'::uuid, '67bfb2c2e80bea676110dc4d9031e71c', '225f37ab50fa90dec1b9bd22069e5fa6', '2026-12-25 03:18:30.828027+00'::timestamptz),
    ('560d9e14-7e0c-446c-8bc0-441e6fbb54f6'::uuid, 'fefe2a102dfba089015ebb8858357dfa', '2cd212d58d75b30771fe3322debe0610', '2026-12-21 05:14:50.576959+00'::timestamptz),
    ('59859552-a6f4-4a25-a90d-0a6e127cee53'::uuid, '8ff347554b76e40f228e1bcd216d64f3', 'a1a286a152784dce576fa511d7ee915d', '2026-12-21 06:23:42.255301+00'::timestamptz),
    ('5b2d4f1f-9b83-4c12-891d-4ada64feb6c2'::uuid, 'bee3ab7c671614e866fbacfb1c02f576', '2dbf109913dc280f6b87f063e321c7fb', '2026-12-21 07:12:46.552286+00'::timestamptz),
    ('5d805681-582c-487a-b756-138873a81662'::uuid, 'bc441d3b810c7588ab31e9327b85c272', '6870643dd314be4a1f4be6346ec12e54', '2026-12-24 21:48:20.318596+00'::timestamptz),
    ('5f60a3bf-a848-4a43-b915-4a1192bdbc5b'::uuid, '5de8e5505c49bcdeda76b032b83e069c', 'aaecad549afb96370c239085812a3044', '2026-12-21 05:33:04.390917+00'::timestamptz),
    ('6135194a-09d5-4ee4-a6a2-f353b0846eda'::uuid, '232bc5dfb50ff5e4fbed31ffe86fadec', '27ea5bf709f0291e263cc34fd8f49efb', '2026-12-21 05:05:42.451127+00'::timestamptz),
    ('625ed2a1-6e10-4ebc-aa27-42089af9245b'::uuid, '1c611dc5a5d22c53ffff15f932c9b59a', '225f37ab50fa90dec1b9bd22069e5fa6', '2026-12-21 05:35:42.478191+00'::timestamptz),
    ('65169a3c-7ee3-43c2-93c4-4c291472de3f'::uuid, 'f0139a35af49cf35490c8e1835d0dd06', '21415c8dfecc66143e112fdb47c4b172', '2026-12-24 06:48:38.080561+00'::timestamptz),
    ('6904575c-5be5-44cf-b83f-c3ef80b903d4'::uuid, '0d094912c2ca8f22d0908059ea516bde', '6870643dd314be4a1f4be6346ec12e54', '2026-12-24 14:38:39.923694+00'::timestamptz),
    ('73004821-11d2-49ab-a6e1-e90ffe285d23'::uuid, 'eb6d37280e0f3d622dd9a7646b72c4d7', '3e2bc3d7c09fab3b58595ffa16804d9d', '2026-12-28 00:53:30.415602+00'::timestamptz),
    ('74cc49b4-b20c-4461-b5f5-c503fdd185c5'::uuid, 'e8b2e70fef03a8d81e1da2ba31cdf841', 'b380c2a85452b02667c1bfe184822d02', '2026-12-29 11:04:18.233271+00'::timestamptz),
    ('82f7d429-a733-4ef1-8215-d1534c859ae7'::uuid, 'fb5f48d3937a6ffc63155f4beb0a3148', '6870643dd314be4a1f4be6346ec12e54', '2026-12-24 18:48:12.984646+00'::timestamptz),
    ('8328341e-14fd-43f4-902b-1800c16e3674'::uuid, 'cd22f41cd3f760a34ac1f15c8a5e8b65', '5ed4bc1806350a766ee95ca6676d27ba', '2026-12-21 06:05:43.018573+00'::timestamptz),
    ('865ffefa-319a-4306-b744-a3de706ce619'::uuid, '285fb4fe72fa5b6f441a7eaa69f7ec19', '93aca38a014a5dc0f631e3be8b60fcbb', '2026-12-25 08:13:12.69636+00'::timestamptz),
    ('88c56e43-e05d-4174-96df-f7d3c5a239d7'::uuid, '4f4690c41f1787458f971fb01f9ed664', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 05:39:11.932277+00'::timestamptz),
    ('8bbfb2a9-6d01-434e-b743-8a4d98c3aeb5'::uuid, 'd3e32fdb4f025b24c5401fc3f5f09594', '6870643dd314be4a1f4be6346ec12e54', '2026-12-21 05:07:45.299155+00'::timestamptz),
    ('8d039684-7c05-487c-b9e3-f81e36d54125'::uuid, '476553026fed54468969a65bb9be3fa1', '93aca38a014a5dc0f631e3be8b60fcbb', '2026-12-24 10:43:41.115262+00'::timestamptz),
    ('8ea2c794-e7b6-4962-b030-7c37b031453b'::uuid, 'f70485fb74e3149bf259db07481263cf', '12342a6a931f4cf85e2063f86cf7ca9e', '2026-12-24 05:28:21.243572+00'::timestamptz),
    ('92847748-d4c9-4abf-81da-ead0667e5010'::uuid, '0143e20b55f8f7fde51f77314b23ea23', '693d692bc01d427ddb3bb979b14e9ba9', '2026-12-22 16:10:17.482214+00'::timestamptz),
    ('959c4b91-ef3d-4647-b340-e39cb6ddafda'::uuid, 'f3a40d0ba6b68fcbcc0aeec2cea7ea6a', '0e91a08aa7cfdf74faf21b92bbf85b4c', '2026-12-22 16:57:01.717725+00'::timestamptz),
    ('9ddf6e6a-034f-41eb-a81c-154ab74938d9'::uuid, 'e4fc9aa1efe384c956013816abd2dbad', '3fdad050f6a08a69b22ae7152e7a2b05', '2026-12-24 11:03:28.841216+00'::timestamptz),
    ('a526009f-33fd-4682-9e8b-348921d86d57'::uuid, '8fd712a38bb41472533e7577ad0a1798', '3bc672203df0b77d2f99c217cff3798b', '2026-12-21 06:41:44.879346+00'::timestamptz),
    ('a5bc11ed-29d3-4fc0-854d-d8ef5c5dee68'::uuid, '38e372caca67384af8f4bb7f6098662d', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:06:17.736291+00'::timestamptz),
    ('a7ad5518-4689-41ab-b6ec-53108d99130d'::uuid, '9dc4436d56e061c00c8e23de09e24a61', '34a4cf256a58f765ef4ef461b4d7fcac', '2026-12-21 07:34:10.713563+00'::timestamptz),
    ('a82b0722-4352-4664-b4ce-ffed191a2bee'::uuid, '4c219826dafb86f9433d40a5335a667e', '6870643dd314be4a1f4be6346ec12e54', '2026-12-21 05:42:17.171284+00'::timestamptz),
    ('a9ed322f-70f6-438b-82a2-d167e6075584'::uuid, '926f70dff1ac5b05d845b4d4728e7506', '36a4fc7d23831c769d0960fccbc895fc', '2026-12-27 21:36:32.788152+00'::timestamptz),
    ('ae2cad82-197c-4365-8e6a-f7bd5b0f86ca'::uuid, '44e5e39f523bdabe3cc0a1c0d83b09e1', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:07:17.909538+00'::timestamptz),
    ('aed61847-d126-49ad-87fb-4e4566530d2b'::uuid, '86a71722843b9fd4acf41d7759c95384', 'b1781a34b493dc2a3e98ff6d2218b941', '2026-12-24 15:43:18.462979+00'::timestamptz),
    ('afeb8dd9-3b9f-4e98-9d92-5853a0632cdc'::uuid, 'ec86ce43360b0f29004751c48870b2e4', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:41:44.879346+00'::timestamptz),
    ('affacdcc-3daf-4f14-bf7e-6075259a5e80'::uuid, '89543e39bf72ef07e9890fec4ae19546', 'aafad34390a186c8de2e8288f8539704', '2026-12-27 21:28:32.373277+00'::timestamptz),
    ('b1c09320-d82d-4808-b229-b86e0baa54f5'::uuid, 'a494d0f754709e924329e8d4e04cc5ee', '3bc672203df0b77d2f99c217cff3798b', '2026-12-21 05:46:52.760203+00'::timestamptz),
    ('b22c1345-d67c-49ce-bd97-e26789913522'::uuid, '0325823f9996c79ba0e06d67b18c6460', 'f3a3fa66c3dc73eaa8ddfeb1109e5d1d', '2026-12-21 04:59:36.733428+00'::timestamptz),
    ('b251c506-36ab-4e65-8a97-ae8221bc6a57'::uuid, '1fd03c13b57e5596dc78960bb39bf5ef', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:01:14.544703+00'::timestamptz),
    ('b2921cdc-3e45-47c7-8c1b-6c45f05288ca'::uuid, '86f324eccb0d1d484d949211370c70c9', 'a9cd7f1f3ce46e5f206d2bea788f12d9', '2026-12-22 16:03:41.888186+00'::timestamptz),
    ('bb23ce47-2b23-492e-9150-1869824090d1'::uuid, '80f91296e5232e0b70f6db497d3a6897', '2deb29b6016b2c103ead0550aef2fe57', '2026-12-24 08:08:21.366538+00'::timestamptz),
    ('bbba452c-918b-4470-a387-bcceae4fd051'::uuid, 'a6a27ef22ea4917e83147b9fafd9209a', '218a72aa2e9e756d35c0b00c47fed22d', '2026-12-29 11:05:14.113217+00'::timestamptz),
    ('bf618037-4c15-4416-97b9-b4a9c7c1208c'::uuid, '8a989e27b307b56b39e6b166a972ec9c', '8a1d62277ac9deff8ccc4a99d1345da8', '2026-12-29 11:08:17.565156+00'::timestamptz),
    ('bfbdd507-5fbe-4fd3-817a-1bbb2fb5b441'::uuid, '0c5469ce09b61b743daef3906bc11622', '9915a31bf4ffb2020a1057babf62e2f0', '2026-12-24 13:53:25.622315+00'::timestamptz),
    ('c0aa9b83-09eb-4919-a371-efe28bd78d58'::uuid, '0915a1ef70c3aa050ced18ab19524a8b', 'c11800e7c5ae625058bf7879c0416392', '2026-12-25 05:38:06.806799+00'::timestamptz),
    ('c3b2d4aa-0a75-4512-b049-7e2ca9c23887'::uuid, '72d54cb40d86027593902835bb56ca2b', '6e52f1b4d954b0130ab6e85b7b3a8b2f', '2026-12-21 05:40:47.002153+00'::timestamptz),
    ('c7e4a74e-c53e-4eed-857e-62502ad363a1'::uuid, '6296c2ea532a538a7152849497982562', '5473fb490096d9fec76a64bfe07d894a', '2026-12-27 21:32:02.884517+00'::timestamptz),
    ('c8d38f0c-99ef-4c49-a035-030c4d395e94'::uuid, '9f95035ba35addb785d8e5136ee2baee', '8a1d62277ac9deff8ccc4a99d1345da8', '2026-12-29 11:03:16.684266+00'::timestamptz),
    ('cd537f8f-6abb-41b0-a989-8f4948d4ca3d'::uuid, '8e101ab34147b614dd43690cd310f5bb', '8b77494212cd07354cbd34359c5063c7', '2026-12-22 16:15:59.593337+00'::timestamptz),
    ('d5d6725a-e5ee-455d-90c3-a772a1aad291'::uuid, '3d90e0f420bc0df007cad266430a2e63', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:05:17.130942+00'::timestamptz),
    ('dae0bf46-33b8-4ad7-b313-84653eb622cc'::uuid, '11ee8f2e9e133ee4e928525486951727', '21f03c34b781288b46f8ce2c6cb082da', '2026-12-27 21:28:32.373277+00'::timestamptz),
    ('db95ccab-ae83-4ee0-a6b0-31e61cc8c3a7'::uuid, 'a5ba8e75d53ea0b22713250735a4593f', '33e4cd6888aaf5b7b45dd8b01d235181', '2026-12-21 05:19:52.514064+00'::timestamptz),
    ('dbdc49b3-2735-4a17-9d62-1fdf01771051'::uuid, '31f9f2953e243cb1f9563cf3cc85b5a0', '09a38aac801859d347a495eccf641631', '2026-12-28 01:38:03.587901+00'::timestamptz),
    ('dd20b3d7-b6b5-43be-93e0-1270bea3566f'::uuid, '1a325bcc1865940e86912d6a8971fef7', '92458955a0ee170e953735ce4e4c2c8d', '2026-12-28 01:38:02.615109+00'::timestamptz),
    ('dd402c4d-8fb2-4cb9-bdf9-584a8e488fe3'::uuid, 'ab19c5c545bbf7aa0fcba32cc0149725', 'cc80086a37d49028fbf9f63a3a37f0f7', '2026-12-24 03:48:36.97475+00'::timestamptz),
    ('dead430d-c1ad-4c33-b3a1-0cd9a40bcede'::uuid, '43cc1e7e00bf790e2fda787734fa634c', '8a1d62277ac9deff8ccc4a99d1345da8', '2026-12-29 11:00:23.134725+00'::timestamptz),
    ('dfa24894-8192-4c24-b9bb-00472b33627d'::uuid, '6fb87947e3ab9081ecefb062dda43606', '11c5747114d95692254227d327f73c84', '2026-12-21 05:10:44.543328+00'::timestamptz),
    ('e8251570-bbc5-4299-9a1c-8691e26e1a5d'::uuid, 'c394d7afc05b5a284fe134f7205c0d47', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:43:12.966083+00'::timestamptz),
    ('e8cf4b9f-7e9c-4452-9d61-e255675fecb6'::uuid, 'c7f2f089cf06a84ca572a076b1e3794c', '77efc30a75a60073eb230124b2bf9c4b', '2026-12-24 11:48:23.704002+00'::timestamptz),
    ('ef07f67c-32ca-44f7-b5e1-407d93ae5a1d'::uuid, '47a436809a7aa16e7831aea8ffeb59fb', '88fefe23c7d9d94444b5a4c238379a7f', '2026-12-21 06:04:06.683864+00'::timestamptz),
    ('ef61e61e-21cb-476d-9d11-5ba3aea5c9ad'::uuid, '8c73e5ec2893330f51f8ffdfa791238c', '548dd054bcf0435c10626643ddf52ec5', '2026-12-24 11:13:37.955435+00'::timestamptz),
    ('ef865715-7305-4330-9966-415272f40414'::uuid, '008c1879d6cc65ef6c0df0b1064ded13', 'cb281523f2ef2127944e3cfab3553cf8', '2026-12-21 06:53:14.3235+00'::timestamptz),
    ('f1f0b7f6-010b-4c5b-89cc-5c08bc55fb69'::uuid, '3565a490a2e013ababb48f9527e2bf7a', 'b6808cf40ae09649828229c0cee0dfe2', '2026-12-29 11:01:19.969131+00'::timestamptz),
    ('f1fc8f65-aa89-4eae-b1cf-32d8a5784b2b'::uuid, '779ca4fa6084285364a65a651f4bf4da', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:00:23.134725+00'::timestamptz),
    ('f2c12bfa-49d9-4541-b0c7-9d9e1e80ebce'::uuid, 'd39d173ae803f9fa3e6c8b6c2cb6973a', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:10:18.238462+00'::timestamptz),
    ('f5f01885-bb04-4a0c-a8c3-11684de9f4d7'::uuid, '1b86eca3cb3c74707986a084aa0b9cdf', '693d692bc01d427ddb3bb979b14e9ba9', '2026-12-22 16:06:13.32897+00'::timestamptz),
    ('f7ce9b3b-f829-4ddf-8dbe-09a945e96326'::uuid, 'fd3f9dc77e47163da22cf559e88d9be9', '693d692bc01d427ddb3bb979b14e9ba9', '2026-12-22 15:36:10.393597+00'::timestamptz)
  ) AS snapshot(id, before_md5, after_md5, version_at)
  LOOP
    SELECT * INTO old_event FROM public.events e
      WHERE e.id = candidate.id
      FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    IF old_event.updated_at IS DISTINCT FROM candidate.version_at
      OR md5(old_event.description) IS DISTINCT FROM candidate.before_md5
      OR old_event.duplicate_of_id IS NOT NULL
      OR old_event.status IS DISTINCT FROM 'active'
      OR old_event.review_status IS DISTINCT FROM 'approved'
      OR old_event.is_public IS DISTINCT FROM true
      OR old_event.seo_indexable IS DISTINCT FROM true
      OR old_event.safety_gated IS DISTINCT FROM false
      OR old_event.gated_location_private IS DISTINCT FROM false
      OR old_event.needs_attention IS DISTINCT FROM false
      OR old_event.sensitivity_flags IS NOT NULL
      OR old_event.field_provenance -> 'description' IS NOT NULL
      OR old_event.description_i18n IS DISTINCT FROM '{}'::jsonb
      OR NOT coalesce(old_event.website ~* '^https?://(www[.])?queersocialclub[.]com(/|$)', false)
      OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
      OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    block_start := strpos(old_event.description, '#block-');
    IF block_start <= 1 OR md5(regexp_replace(
        regexp_replace(substring(old_event.description FROM block_start),
          '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
      IS DISTINCT FROM 'ae44cb7d049a8152d84af1a3b7e10cbd'
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    cleaned := btrim(left(old_event.description, block_start - 1));
    IF cleaned = '' OR md5(cleaned) IS DISTINCT FROM candidate.after_md5 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Lock the source receipts and accepted machine-default-deny decision in
    -- the same event transaction. The event FK prevents concurrent inserts;
    -- NOWAIT avoids lock-order waits with normal source/review writers.
    BEGIN
      PERFORM s.id FROM public.event_sources s WHERE s.event_id=old_event.id ORDER BY s.id FOR SHARE NOWAIT;
      PERFORM i.id FROM public.event_quality_issues i WHERE i.event_id=old_event.id
        AND i.status='accepted' AND i.issue_code='NAMED_VENUE_UNLINKED'
        ORDER BY i.id FOR UPDATE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
      skipped := skipped + 1;
      CONTINUE;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM pg_temp.qsc_css85_guard g WHERE g.id=old_event.id
      AND g.old_row_md5=md5(to_jsonb(old_event)::text)
      AND g.source_md5=(SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY s.id)::text)
        FROM public.event_sources s WHERE s.event_id=old_event.id)
      AND g.accepted_md5=(SELECT md5(jsonb_agg(to_jsonb(i) ORDER BY i.id)::text)
        FROM public.event_quality_issues i WHERE i.event_id=old_event.id
        AND i.status='accepted' AND i.issue_code='NAMED_VENUE_UNLINKED')
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Retain every original source receipt; only the event description may change.
    SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_before
      FROM public.event_sources s WHERE s.event_id = old_event.id;
    IF source_before IS NULL THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- All normal tag processing runs; only its refreshed timestamp may differ.
    -- Require the existing tag backup so no new tagging history can be invented.
    IF jsonb_typeof(old_event.enrichment_status->'tagging_v1') IS DISTINCT FROM 'object'
      OR old_event.enrichment_status#>'{tagging_v1,previous_tags}' IS NULL
      OR old_event.enrichment_status#>'{tagging_v1,manual_added}' IS DISTINCT FROM '[]'::jsonb
      OR EXISTS (SELECT 1 FROM public.guide_picks p WHERE p.entity_id = old_event.id AND p.entity_type = 'event')
      OR EXISTS (SELECT 1 FROM public.admin_review_repairs r WHERE r.entity_type='event'
           AND r.entity_id = old_event.id AND r.reason = 'Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)')
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- Serialize with a currently existing quality decision. Supported
    -- ensure/workflow paths take FOR SHARE on the event before creating a
    -- quality row, so the event FOR UPDATE protects the absent-row case.
    -- If a worker already owns either related row, leave the record alone.
    SELECT to_jsonb(q) INTO cms_before FROM public.cms_quality q
      WHERE q.source_table = 'events' AND q.source_id = old_event.id
      FOR UPDATE SKIP LOCKED;
    IF cms_before IS NULL AND EXISTS (SELECT 1 FROM public.cms_quality q
      WHERE q.source_table='events' AND q.source_id=old_event.id) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- Do not reset an existing human decision, requested publication, protected
    -- revision, checked result, or non-pending review. Only pending/absent is safe.
    IF cms_before IS NOT NULL AND (
      cms_before->>'state' IS DISTINCT FROM 'pending'
      OR cms_before->>'decision' IS NOT NULL OR cms_before->>'decided_by' IS NOT NULL
      OR cms_before->>'decided_at' IS NOT NULL OR cms_before->>'checked_at' IS NOT NULL
      OR cms_before->>'output' IS NOT NULL OR cms_before->>'protected_revision' IS NOT NULL
      OR cms_before->'requested' IS DISTINCT FROM 'false'::jsonb
      OR cms_before->'publication_requested' IS DISTINCT FROM 'false'::jsonb
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT to_jsonb(j) INTO job_before FROM api_private.event_description_jobs j
      WHERE j.event_id = old_event.id FOR UPDATE SKIP LOCKED;
    -- Snapshot the existing automated editorial outcome before the ordinary
    -- description-change trigger re-enqueues it. A running job or source repair
    -- evidence is a different case and must remain untouched.
    IF job_before IS NULL OR (job_before->>'state' IS DISTINCT FROM 'done' AND job_before->>'state' IS DISTINCT FROM 'editorial')
      OR job_before->>'stage' IS DISTINCT FROM 'editorial'
      OR job_before->>'source_repair_evidence' IS NOT NULL
      OR job_before->>'source_repair_attempted_at' IS NOT NULL
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT jsonb_build_object(
      'assignments', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]'::jsonb)
          FROM public.unified_tag_assignments a WHERE a.entity_id = old_event.id AND a.entity_type IN ('event','events')),
      'suggestions', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id), '[]'::jsonb)
          FROM public.tag_suggestions s WHERE s.entity_id = old_event.id AND s.entity_type IN ('event','events')),
      'event_quality_issues', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb)
          FROM public.event_quality_issues i WHERE i.event_id = old_event.id),
      'event_quality_current', (SELECT to_jsonb(q) FROM public.event_quality_current q WHERE q.event_id = old_event.id),
      'review_queue', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id), '[]'::jsonb)
          FROM public.review_queue q WHERE q.entity_id = old_event.id AND q.entity_type IN ('event','events')),
      'findings', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY to_jsonb(f)), '[]'::jsonb)
          FROM public.content_import_findings f WHERE f.entity_id = old_event.id AND f.entity_table = 'events')
    ) INTO protected_before;
    BEGIN
      UPDATE public.events SET description = cleaned, updated_at = clock_timestamp()
        WHERE id = old_event.id;
      SELECT * INTO STRICT new_event FROM public.events WHERE id = old_event.id;
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_after
        FROM public.event_sources s WHERE s.event_id = old_event.id;
      SELECT jsonb_build_object(
        'assignments', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]'::jsonb)
            FROM public.unified_tag_assignments a WHERE a.entity_id = old_event.id AND a.entity_type IN ('event','events')),
        'suggestions', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id), '[]'::jsonb)
            FROM public.tag_suggestions s WHERE s.entity_id = old_event.id AND s.entity_type IN ('event','events')),
        'event_quality_issues', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb)
            FROM public.event_quality_issues i WHERE i.event_id = old_event.id),
        'event_quality_current', (SELECT to_jsonb(q) FROM public.event_quality_current q WHERE q.event_id = old_event.id),
        'review_queue', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id), '[]'::jsonb)
            FROM public.review_queue q WHERE q.entity_id = old_event.id AND q.entity_type IN ('event','events')),
        'findings', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY to_jsonb(f)), '[]'::jsonb)
            FROM public.content_import_findings f WHERE f.entity_id = old_event.id AND f.entity_table = 'events')
      ) INTO protected_after;
      SELECT to_jsonb(q) INTO cms_after FROM public.cms_quality q
        WHERE q.source_table='events' AND q.source_id=old_event.id;
      SELECT to_jsonb(j) INTO job_after FROM api_private.event_description_jobs j
        WHERE j.event_id=old_event.id;
      IF new_event.description IS DISTINCT FROM cleaned
        OR ((to_jsonb(new_event) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - ARRAY['description','updated_at'])
           IS DISTINCT FROM ((to_jsonb(old_event) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - ARRAY['description','updated_at'])
        OR source_after IS DISTINCT FROM source_before
        OR new_event.updated_at IS NULL OR new_event.updated_at <= old_event.updated_at
        OR new_event.enrichment_status#>'{tagging_v1,processed_at}' IS DISTINCT FROM to_jsonb(now())
        OR protected_after IS DISTINCT FROM protected_before
        OR EXISTS (SELECT 1 FROM public.guide_picks p WHERE p.entity_id = old_event.id AND p.entity_type='event')
        -- The normal CMS quality trigger may only refresh the pending source
        -- snapshot; it must not create/clear a review or publication decision.
        OR cms_after IS NULL
        OR cms_after->'source' IS DISTINCT FROM api_private.quality_snapshot(to_jsonb(new_event))
        OR cms_after->>'state' IS DISTINCT FROM 'pending'
        OR cms_after->>'decision' IS NOT NULL OR cms_after->>'decided_by' IS NOT NULL
        OR cms_after->>'decided_at' IS NOT NULL OR cms_after->>'checked_at' IS NOT NULL
        OR cms_after->>'output' IS NOT NULL OR cms_after->>'protected_revision' IS NOT NULL
        OR cms_after->'requested' IS DISTINCT FROM 'false'::jsonb
        OR cms_after->'publication_requested' IS DISTINCT FROM 'false'::jsonb
        OR cms_after->'attempts' IS DISTINCT FROM '0'::jsonb
        OR cms_after->'due_at' IS DISTINCT FROM to_jsonb(now())
        OR (cms_before IS NOT NULL AND
          (cms_after - ARRAY['source','version','due_at','updated_at','attempts'])
           IS DISTINCT FROM (cms_before - ARRAY['source','version','due_at','updated_at','attempts']))
        -- The previous automated editorial job is recorded in the audit;
        -- it may only transition to the exact normal fresh pending shape.
        OR job_after IS NULL OR job_after->>'state' IS DISTINCT FROM 'pending'
        OR job_after->>'stage' IS DISTINCT FROM 'pending'
        OR job_after->'attempts' IS DISTINCT FROM '0'::jsonb
        OR job_after->'issues' IS DISTINCT FROM '[]'::jsonb
        OR job_after->'priority' IS DISTINCT FROM '10'::jsonb
        OR job_after->'available_at' IS DISTINCT FROM to_jsonb(now())
        OR job_after->'updated_at' IS DISTINCT FROM to_jsonb(now())
        OR job_after->>'source_repair_evidence' IS NOT NULL
        OR (job_after - ARRAY['state','stage','attempts','issues','priority','available_at','updated_at'])
           IS DISTINCT FROM (job_before - ARRAY['state','stage','attempts','issues','priority','available_at','updated_at'])
        OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
        OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
      THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'QSC safety postcondition failed';
      END IF;
      INSERT INTO public.admin_review_repairs (entity_type, entity_id, reason, previous_value, next_value)
        VALUES ('event', old_event.id, 'Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)',
          jsonb_build_object('description', old_event.description, 'md5', candidate.before_md5,
            'updated_at', old_event.updated_at, 'tag_processed_at', old_event.enrichment_status#>'{tagging_v1,processed_at}',
            'cms_quality', cms_before, 'event_description_job', job_before, 'protected_state_md5', md5(protected_before::text)),
          jsonb_build_object('description', new_event.description, 'md5', candidate.after_md5,
            'updated_at', new_event.updated_at, 'tag_processed_at', new_event.enrichment_status#>'{tagging_v1,processed_at}',
            'cms_quality', cms_after, 'event_description_job', job_after, 'protected_state_md5', md5(protected_after::text)));
      applied := applied + 1;
    EXCEPTION WHEN SQLSTATE 'PZ001' THEN
      -- Roll back this row, its trigger side effects and audit, not the other rows.
      skipped := skipped + 1;
      RAISE NOTICE 'QSC CSS recovery skipped %: unexpected protected/derived side effect', candidate.id;
    END;
  END LOOP;
  RAISE NOTICE 'QSC CSS recovery: % changed, % skipped (81 exact intact English manifest rows)', applied, skipped;
END
$repair$;
$plainwork$;
  EXECUTE $translatedwork$
DO $repair$
DECLARE
  candidate record;
  old_event public.events%ROWTYPE;
  new_event public.events%ROWTYPE;
  cleaned text;
  block_start integer;
  source_before jsonb;
  source_after jsonb;
  protected_before jsonb;
  protected_after jsonb;
  cms_before jsonb;
  cms_after jsonb;
  job_before jsonb;
  job_after jsonb;
  cleaned_map jsonb;
  applied integer := 0;
  skipped integer := 0;
BEGIN
  FOR candidate IN SELECT * FROM (VALUES
    ('0a250df8-3ba7-4817-a7e7-53224ed9e954'::uuid, '60bda7ce692d636370564e2e44982c18', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:05:43.018573+00'::timestamptz, 'a73e90e74909db3331dc300ff958b580', 'e6b9177689f010791e122ca07773db74', 10),
    ('1178f5c8-ee1f-4be1-bad1-bbf2ab8807da'::uuid, 'e5ab4e3d2e214c51a9df0802e49bd368', 'f7d1c9d96bab4e7b99d1ea7217a672da', '2026-12-22 16:02:41.574614+00'::timestamptz, '2da2a351e38b4e63e0645c900bc415a9', 'a33b791e1ea77291ffb91783cab7c5a3', 10),
    ('1456d19f-3ae6-4052-a4d2-476e3cb180cf'::uuid, 'dd3a3e94e829a462164ab37a8b377414', 'c125f4480813d4c781c628f3f286d165', '2026-12-28 18:08:12.611599+00'::timestamptz, '93688c7d4e2f8d1d1eb62de7db20d864', '93688c7d4e2f8d1d1eb62de7db20d864', 8),
    ('14a619d9-1165-4285-acb8-b7ea1618b53c'::uuid, '94dc14e03f6af72314b027712a7b41a2', '045deacf3f4a83654bb7fb66b54b4eca', '2026-12-21 05:16:25.938695+00'::timestamptz, '533a839fe37394c7d5b7c4367aa74952', 'c740995dea942081218037e6d5f2014a', 8)
  ) AS snapshot(id, before_md5, after_md5, version_at, map_before_md5, map_after_md5, locale_count)
  LOOP
    SELECT * INTO old_event FROM public.events e
      WHERE e.id = candidate.id
      FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    IF old_event.updated_at IS DISTINCT FROM candidate.version_at
      OR md5(old_event.description) IS DISTINCT FROM candidate.before_md5
      OR old_event.duplicate_of_id IS NOT NULL
      OR old_event.status IS DISTINCT FROM 'active'
      OR old_event.review_status IS DISTINCT FROM 'approved'
      OR old_event.is_public IS DISTINCT FROM true
      OR old_event.seo_indexable IS DISTINCT FROM true
      OR old_event.safety_gated IS DISTINCT FROM false
      OR old_event.gated_location_private IS DISTINCT FROM false
      OR old_event.needs_attention IS DISTINCT FROM false
      OR old_event.sensitivity_flags IS NOT NULL
      OR old_event.field_provenance -> 'description' IS NOT NULL
      OR jsonb_typeof(old_event.description_i18n) IS DISTINCT FROM 'object'
      OR md5(old_event.description_i18n::text) IS DISTINCT FROM candidate.map_before_md5
      OR NOT coalesce(old_event.website ~* '^https?://(www[.])?queersocialclub[.]com(/|$)', false)
      OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
      OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    block_start := strpos(old_event.description, '#block-');
    IF block_start <= 1 OR md5(regexp_replace(
        regexp_replace(substring(old_event.description FROM block_start),
          '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
      IS DISTINCT FROM 'ae44cb7d049a8152d84af1a3b7e10cbd'
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    cleaned := btrim(left(old_event.description, block_start - 1));
    IF cleaned = '' OR md5(cleaned) IS DISTINCT FROM candidate.after_md5 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Verify every locale before changing any: only the identical complete CSS
    -- suffix may be removed; unpolluted text is copied verbatim.
    IF EXISTS (
      SELECT 1 FROM jsonb_each(old_event.description_i18n) v
      WHERE jsonb_typeof(v.value) <> 'string'
    ) OR EXISTS (
      SELECT 1 FROM jsonb_each_text(old_event.description_i18n) v
      WHERE strpos(v.value, '#block-') > 0
        AND (btrim(left(v.value, strpos(v.value, '#block-') - 1)) = ''
          OR md5(regexp_replace(regexp_replace(substring(v.value FROM strpos(v.value, '#block-')),
                '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
             IS DISTINCT FROM 'ae44cb7d049a8152d84af1a3b7e10cbd')
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT jsonb_object_agg(v.key, CASE WHEN strpos(v.value, '#block-') > 0
       THEN btrim(left(v.value, strpos(v.value, '#block-') - 1)) ELSE v.value END)
      INTO cleaned_map FROM jsonb_each_text(old_event.description_i18n) v;
    IF md5(cleaned_map::text) IS DISTINCT FROM candidate.map_after_md5
      OR (SELECT count(*) FROM jsonb_each(cleaned_map)) <> candidate.locale_count
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Lock the source receipts and accepted machine-default-deny decision in
    -- the same event transaction. The event FK prevents concurrent inserts;
    -- NOWAIT avoids lock-order waits with normal source/review writers.
    BEGIN
      PERFORM s.id FROM public.event_sources s WHERE s.event_id=old_event.id ORDER BY s.id FOR SHARE NOWAIT;
      PERFORM i.id FROM public.event_quality_issues i WHERE i.event_id=old_event.id
        AND i.status='accepted' AND i.issue_code='NAMED_VENUE_UNLINKED'
        ORDER BY i.id FOR UPDATE NOWAIT;
    EXCEPTION WHEN lock_not_available THEN
      skipped := skipped + 1;
      CONTINUE;
    END;
    IF NOT EXISTS (
      SELECT 1 FROM pg_temp.qsc_css85_guard g WHERE g.id=old_event.id
      AND g.old_row_md5=md5(to_jsonb(old_event)::text)
      AND g.source_md5=(SELECT md5(jsonb_agg(to_jsonb(s) ORDER BY s.id)::text)
        FROM public.event_sources s WHERE s.event_id=old_event.id)
      AND g.accepted_md5=(SELECT md5(jsonb_agg(to_jsonb(i) ORDER BY i.id)::text)
        FROM public.event_quality_issues i WHERE i.event_id=old_event.id
        AND i.status='accepted' AND i.issue_code='NAMED_VENUE_UNLINKED')
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Retain every original source receipt; only the event description may change.
    SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_before
      FROM public.event_sources s WHERE s.event_id = old_event.id;
    IF source_before IS NULL THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- All normal tag processing runs; only its refreshed timestamp may differ.
    -- Require the existing tag backup so no new tagging history can be invented.
    IF jsonb_typeof(old_event.enrichment_status->'tagging_v1') IS DISTINCT FROM 'object'
      OR old_event.enrichment_status#>'{tagging_v1,previous_tags}' IS NULL
      OR old_event.enrichment_status#>'{tagging_v1,manual_added}' IS DISTINCT FROM '[]'::jsonb
      OR EXISTS (SELECT 1 FROM public.guide_picks p WHERE p.entity_id = old_event.id AND p.entity_type = 'event')
      OR EXISTS (SELECT 1 FROM public.admin_review_repairs r WHERE r.entity_type='event'
           AND r.entity_id = old_event.id AND r.reason = 'Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)')
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- Serialize with a currently existing quality decision. Supported
    -- ensure/workflow paths take FOR SHARE on the event before creating a
    -- quality row, so the event FOR UPDATE protects the absent-row case.
    -- If a worker already owns either related row, leave the record alone.
    SELECT to_jsonb(q) INTO cms_before FROM public.cms_quality q
      WHERE q.source_table = 'events' AND q.source_id = old_event.id
      FOR UPDATE SKIP LOCKED;
    IF cms_before IS NULL AND EXISTS (SELECT 1 FROM public.cms_quality q
      WHERE q.source_table='events' AND q.source_id=old_event.id) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    -- Do not reset an existing human decision, requested publication, protected
    -- revision, checked result, or non-pending review. Only pending/absent is safe.
    IF cms_before IS NOT NULL AND (
      cms_before->>'state' IS DISTINCT FROM 'pending'
      OR cms_before->>'decision' IS NOT NULL OR cms_before->>'decided_by' IS NOT NULL
      OR cms_before->>'decided_at' IS NOT NULL OR cms_before->>'checked_at' IS NOT NULL
      OR cms_before->>'output' IS NOT NULL OR cms_before->>'protected_revision' IS NOT NULL
      OR cms_before->'requested' IS DISTINCT FROM 'false'::jsonb
      OR cms_before->'publication_requested' IS DISTINCT FROM 'false'::jsonb
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT to_jsonb(j) INTO job_before FROM api_private.event_description_jobs j
      WHERE j.event_id = old_event.id FOR UPDATE SKIP LOCKED;
    -- Snapshot the existing automated editorial outcome before the ordinary
    -- description-change trigger re-enqueues it. A running job or source repair
    -- evidence is a different case and must remain untouched.
    IF job_before IS NULL OR (job_before->>'state' IS DISTINCT FROM 'done' AND job_before->>'state' IS DISTINCT FROM 'editorial')
      OR job_before->>'stage' IS DISTINCT FROM 'editorial'
      OR job_before->>'source_repair_evidence' IS NOT NULL
      OR job_before->>'source_repair_attempted_at' IS NOT NULL
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT jsonb_build_object(
      'assignments', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]'::jsonb)
          FROM public.unified_tag_assignments a WHERE a.entity_id = old_event.id AND a.entity_type IN ('event','events')),
      'suggestions', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id), '[]'::jsonb)
          FROM public.tag_suggestions s WHERE s.entity_id = old_event.id AND s.entity_type IN ('event','events')),
      'event_quality_issues', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb)
          FROM public.event_quality_issues i WHERE i.event_id = old_event.id),
      'event_quality_current', (SELECT to_jsonb(q) FROM public.event_quality_current q WHERE q.event_id = old_event.id),
      'review_queue', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id), '[]'::jsonb)
          FROM public.review_queue q WHERE q.entity_id = old_event.id AND q.entity_type IN ('event','events')),
      'findings', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY to_jsonb(f)), '[]'::jsonb)
          FROM public.content_import_findings f WHERE f.entity_id = old_event.id AND f.entity_table = 'events')
    ) INTO protected_before;
    BEGIN
      UPDATE public.events SET description = cleaned, description_i18n = cleaned_map, updated_at = clock_timestamp()
        WHERE id = old_event.id;
      SELECT * INTO STRICT new_event FROM public.events WHERE id = old_event.id;
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_after
        FROM public.event_sources s WHERE s.event_id = old_event.id;
      SELECT jsonb_build_object(
        'assignments', (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]'::jsonb)
            FROM public.unified_tag_assignments a WHERE a.entity_id = old_event.id AND a.entity_type IN ('event','events')),
        'suggestions', (SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id), '[]'::jsonb)
            FROM public.tag_suggestions s WHERE s.entity_id = old_event.id AND s.entity_type IN ('event','events')),
        'event_quality_issues', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]'::jsonb)
            FROM public.event_quality_issues i WHERE i.event_id = old_event.id),
        'event_quality_current', (SELECT to_jsonb(q) FROM public.event_quality_current q WHERE q.event_id = old_event.id),
        'review_queue', (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id), '[]'::jsonb)
            FROM public.review_queue q WHERE q.entity_id = old_event.id AND q.entity_type IN ('event','events')),
        'findings', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY to_jsonb(f)), '[]'::jsonb)
            FROM public.content_import_findings f WHERE f.entity_id = old_event.id AND f.entity_table = 'events')
      ) INTO protected_after;
      SELECT to_jsonb(q) INTO cms_after FROM public.cms_quality q
        WHERE q.source_table='events' AND q.source_id=old_event.id;
      SELECT to_jsonb(j) INTO job_after FROM api_private.event_description_jobs j
        WHERE j.event_id=old_event.id;
      IF new_event.description IS DISTINCT FROM cleaned
        OR new_event.description_i18n IS DISTINCT FROM cleaned_map
        OR ((to_jsonb(new_event) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - ARRAY['description','description_i18n','updated_at'])
           IS DISTINCT FROM ((to_jsonb(old_event) #- '{enrichment_status,tagging_v1,processed_at}'::text[]) - ARRAY['description','description_i18n','updated_at'])
        OR source_after IS DISTINCT FROM source_before
        OR new_event.updated_at IS NULL OR new_event.updated_at <= old_event.updated_at
        OR new_event.enrichment_status#>'{tagging_v1,processed_at}' IS DISTINCT FROM to_jsonb(now())
        OR protected_after IS DISTINCT FROM protected_before
        OR EXISTS (SELECT 1 FROM public.guide_picks p WHERE p.entity_id = old_event.id AND p.entity_type='event')
        -- The normal CMS quality trigger may only refresh the pending source
        -- snapshot; it must not create/clear a review or publication decision.
        OR cms_after IS NULL
        OR cms_after->'source' IS DISTINCT FROM api_private.quality_snapshot(to_jsonb(new_event))
        OR cms_after->>'state' IS DISTINCT FROM 'pending'
        OR cms_after->>'decision' IS NOT NULL OR cms_after->>'decided_by' IS NOT NULL
        OR cms_after->>'decided_at' IS NOT NULL OR cms_after->>'checked_at' IS NOT NULL
        OR cms_after->>'output' IS NOT NULL OR cms_after->>'protected_revision' IS NOT NULL
        OR cms_after->'requested' IS DISTINCT FROM 'false'::jsonb
        OR cms_after->'publication_requested' IS DISTINCT FROM 'false'::jsonb
        OR cms_after->'attempts' IS DISTINCT FROM '0'::jsonb
        OR cms_after->'due_at' IS DISTINCT FROM to_jsonb(now())
        OR (cms_before IS NOT NULL AND
          (cms_after - ARRAY['source','version','due_at','updated_at','attempts'])
           IS DISTINCT FROM (cms_before - ARRAY['source','version','due_at','updated_at','attempts']))
        -- The previous automated editorial job is recorded in the audit;
        -- it may only transition to the exact normal fresh pending shape.
        OR job_after IS NULL OR job_after->>'state' IS DISTINCT FROM 'pending'
        OR job_after->>'stage' IS DISTINCT FROM 'pending'
        OR job_after->'attempts' IS DISTINCT FROM '0'::jsonb
        OR job_after->'issues' IS DISTINCT FROM '[]'::jsonb
        OR job_after->'priority' IS DISTINCT FROM '10'::jsonb
        OR job_after->'available_at' IS DISTINCT FROM to_jsonb(now())
        OR job_after->'updated_at' IS DISTINCT FROM to_jsonb(now())
        OR job_after->>'source_repair_evidence' IS NOT NULL
        OR (job_after - ARRAY['state','stage','attempts','issues','priority','available_at','updated_at'])
           IS DISTINCT FROM (job_before - ARRAY['state','stage','attempts','issues','priority','available_at','updated_at'])
        OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
        OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
      THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'QSC safety postcondition failed';
      END IF;
      INSERT INTO public.admin_review_repairs (entity_type, entity_id, reason, previous_value, next_value)
        VALUES ('event', old_event.id, 'Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)',
          jsonb_build_object('description', old_event.description, 'description_i18n', old_event.description_i18n, 'md5', candidate.before_md5,
            'updated_at', old_event.updated_at, 'tag_processed_at', old_event.enrichment_status#>'{tagging_v1,processed_at}',
            'cms_quality', cms_before, 'event_description_job', job_before, 'protected_state_md5', md5(protected_before::text)),
          jsonb_build_object('description', new_event.description, 'description_i18n', new_event.description_i18n, 'md5', candidate.after_md5,
            'updated_at', new_event.updated_at, 'tag_processed_at', new_event.enrichment_status#>'{tagging_v1,processed_at}',
            'cms_quality', cms_after, 'event_description_job', job_after, 'protected_state_md5', md5(protected_after::text)));
      applied := applied + 1;
    EXCEPTION WHEN SQLSTATE 'PZ001' THEN
      -- Roll back this row, its trigger side effects and audit, not the other rows.
      skipped := skipped + 1;
      RAISE NOTICE 'QSC CSS recovery skipped %: unexpected protected/derived side effect', candidate.id;
    END;
  END LOOP;
  RAISE NOTICE 'QSC CSS recovery: % changed, % skipped (4 exact translated manifest rows)', applied, skipped;
END
$repair$;
$translatedwork$;
  -- Restore original native behaviour before the statement can commit.
  EXECUTE prior_def;
  SELECT to_jsonb(p) INTO STRICT after_meta
    FROM pg_proc p WHERE p.oid='api_private.invalidate_changed_event_location_review()'::regprocedure;
  IF md5(pg_get_functiondef('api_private.invalidate_changed_event_location_review()'::regprocedure)) <> 'c5a4c2c2ec02c567f07fc70e6952a428'
    OR after_meta IS DISTINCT FROM prior_meta THEN
    RAISE EXCEPTION 'QSC CSS: venue location trigger restore postcondition failed';
  END IF;
END
$qsc_once$;
