-- Draft recovery for exact original 88 QSC approved snapshots, after
-- 99991798549900/901 skipped all rows (deployment job 162611115194).
-- Do not replay these migrations or modify their history. The already-installed
-- translation equivalence rule for the four exact maps remains untouched.
-- Ordinary tagging, translation, quality, search and audit triggers all run.
-- The only allowed additional event-column delta is the tagging_v1 processed_at
-- timestamp; tag evidence, assigned tags, suggestions and review states must be
-- byte-for-byte equal. Pending CMS check and automated description-job refresh
-- are the normal source-version consequences, audited in full before/after.
-- No protected/human decision, receipt, locale or publication state can change.
-- Explicit approval of these normal derived refreshes is required before merge.

-- One-time editorial repair: exact 84 of the authorized 88 QSC descriptions.
-- Four translated records intentionally excluded; do not invalidate their locale maps.
-- No source receipts, permissions, import parameters, publication or review decisions change.
-- Ordinary content revision and quality triggers remain active.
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
    ('01647069-a876-402c-b315-eb0ac8e2a953'::uuid, '241383f1fc1a7f098cbd5d43cf5e9c90', '11aeb6174989720983a33bb3bcb0e49c', '2026-12-29 11:09:17.170692+00'::timestamptz),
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
    ('4788d46a-daba-4ea6-ab73-49fd517cfdc1'::uuid, 'bc9d7778015076ad82b487827644d402', '171108dcf3e99fa19da3027dbc12b13f', '2026-12-21 05:23:33.313045+00'::timestamptz),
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
    ('e6a82247-9de6-4d26-8d1e-bd4c2758f90c'::uuid, 'f52fa7468e27421688a866ad20caa9b6', 'c9c5cad8bdb16eb8733c2b5087fc912a', '2026-12-29 11:10:18.238462+00'::timestamptz),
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
  RAISE NOTICE 'QSC CSS recovery: % changed, % skipped (84 exact manifest rows)', applied, skipped;
END
$repair$;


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
