-- Draft mapping only, following 99991798460400_glossary_recovery_position_safety.
-- The 2025 RCUK Adult BLS guideline supports the two exact existing entry
-- sentences on the CPR/AED branch and emergency dispatcher instructions.
-- Do not map other source receipts: the First Aid positioning and AHA opioid
-- references need their own clinical claim review. Nothing here approves
-- an entry, source, finding, or publication. No tag text/state is updated.
-- Prior source excerpts, URLs and all source fields are retained in the
-- immutable source audit before_data. The actor is a migration, not a person.
begin;
set local timezone to 'UTC';
select set_config('app.actor', 'migration:99991798462950_draft_bls_claim_mappings', true);

create temporary table _bls_mapping (
  tag_id uuid primary key, slug text not null, tag_hash text not null,
  source_id uuid unique not null, source_hash text not null
) on commit drop;
insert into _bls_mapping values
  ('75470d64-f266-46c1-9f99-443503ecffdb'::uuid, '2m2b', '94f28e68c9e41fc6d2d89c1c25071698', 'f7f79bac-a3e3-4c12-9ebf-5b525fcd7b4e'::uuid, 'd8128e9367bec428ccadf454ad03b228'),
  ('45c532dd-bfe4-4e13-a19c-0a8c21a7ecbf'::uuid, '3-ho-pce', 'a1a7113ae0fe1c592ff8eed81fab1a6a', '29bd90af-ea63-40ce-8560-77489a3c8729'::uuid, '09110a6af856182dc5e4b20541a1b1bd'),
  ('9907f9b4-73cd-42c9-a235-1284d7fe205a'::uuid, '3-ho-pcp', '748818346926f87c70686c3c4d466812', 'f7fbdf2a-18c6-47c7-a85f-540bb687a860'::uuid, '5dc0640bbab5450e4e70d4b9efaa5429'),
  ('e8a678c3-71dd-440f-8211-22a176bef7f0'::uuid, '3-meo-pce', '32505159fa67d1e8052fde10232b77bf', 'a7d447d0-e4a7-409a-b343-be4f4072aa38'::uuid, 'db66409ce79279fc50bae58caa93e392'),
  ('57271b8b-f903-4f8a-b94d-eef549b413e8'::uuid, '3-meo-pcmo', '0b4841e698522ada2ac4378f879c1918', '56525848-cfcb-4c8c-8c53-bd551291709d'::uuid, '7df61098dbe7bcb1485fdb748cf58e21'),
  ('c12d936b-a3b5-406e-9e4f-170de8d76464'::uuid, '4-meo-pcp', 'afe5fb95fc6ad7efdfad1ead4fcdfad1', '377f899c-e2e2-4436-a797-56a9142c39fa'::uuid, '347ead0faafdf726f3bad003cebc2f1c'),
  ('0fc73b76-8f71-47b1-a6a3-6375f63ae74a'::uuid, 'am-694', 'e7818fdd3598f79397a56036db553b77', 'cca3279b-4dd7-4fb7-907e-b35b712eca50'::uuid, 'd28b4d543a4f6e72ffc190c30ae2168c'),
  ('7f98eada-bb9a-4d77-9782-d0ec90c92548'::uuid, 'apica', '4184878298226ba69868af5542c26d8c', 'feb7bccf-446b-4dbb-8c99-27a6f7149945'::uuid, '5435b339c107b67f59f842c74023af7a'),
  ('6214eb0b-a1c7-43af-8dc0-f4ef7cf892a0'::uuid, 'carisoprodol', '1202b8a5ed3ce6817f4c03e448a9c890', '764ed8a7-3e78-40c7-a4dd-2e03c3c7ea73'::uuid, '85c9e642a104299bd4e3ba5d1b41703b'),
  ('b2d0c9c7-5edd-4946-b504-931dcf1a9feb'::uuid, 'clonazepam', 'daaa6e2e39fae470304476d1a6a21218', 'ed7cec3f-0ea0-4552-92f2-aa62480742fb'::uuid, '65b917a500a8f8606aeeb503e4c6c808'),
  ('6a20116d-0097-4d23-8e83-c4ce1c78be67'::uuid, 'cp-47-497', '4524a98a6aeb1a44b97df4b436e77868', 'a442ae6c-b3d5-4b72-aafb-426d86fe82bf'::uuid, '8b066877868f804ffe8e8646d08f57b2'),
  ('f950efc0-2746-49c5-99ed-781d604a4c0f'::uuid, 'cumyl-ch-megaclone', '48ee033509a7caff041331c167af5e42', '26d1de2d-b6a7-431b-950f-ee8ed6d8f311'::uuid, 'dee253a29978066141797e9e7124ef54'),
  ('6826c4c4-ec62-422d-8057-48281ac78e4e'::uuid, 'cumyl-pinaca', 'ddde773a57dc99eb41efd35ea4ea6e54', 'a004f6e9-d209-4ddb-b22b-8f9a54dab871'::uuid, '9ef0a29a4af21764f995f2af95d16683'),
  ('4f32e5e5-7c14-4adb-a893-64f4909a6bba'::uuid, 'deschloroetizolam', '1dca067ee7115ba14e2b07a7fc270370', '741544c4-bf97-414a-aa04-34dc6ed13596'::uuid, '6f45f8d6c9fe99eaea705f984f5d9de8'),
  ('1a89cf53-bd83-45be-806f-75be46101a8c'::uuid, 'deschloroketamine', '97c6a396efa439f977954ee99252fe07', '193382fd-6f75-446e-a5af-2017ec7a24fb'::uuid, '3ed128e0a81121b711c646893a3f8b3a'),
  ('6a144847-274d-4660-a2c1-da776ab1ffec'::uuid, 'edmb-4en-pinaca', 'a4fa267357240697875b93312b661390', 'cf6612c9-27d8-49a9-bd68-c368b2529131'::uuid, '70bfae8f9ee20a60133256c50b2879ed'),
  ('953ff0e7-ff68-4e3b-a4e1-335e05d145ea'::uuid, 'edmb-pinaca', '45a58f6e7ba22f5bd619289286d3ade9', '3df3b8c7-f85a-4f4b-a637-d519ea6278f8'::uuid, 'a10eff3c45ce4cb035cad10aea00287b'),
  ('8dcb9f5b-99b5-4977-8f4e-e392d185d270'::uuid, 'ethylmorphine', 'e6cddab55eab1d437abfa9c29c13a146', 'a7430ddb-23e3-4416-8ce9-199429b98c00'::uuid, '71ea92c025383b029e77de5d54268a69'),
  ('e234dfd5-295c-4d7e-bd56-c8f9a5fc4190'::uuid, 'flubromazepam', 'af1252c443a8d7368f3d824e9353fc46', '0d8ae256-1aed-42e8-bc6d-f087d6b4b947'::uuid, '2c1297d862bed7aa3ba9e5a38d7b1918'),
  ('7e6a2b18-e8b6-448f-9965-96815855dfd0'::uuid, 'furanylfentanyl', '2abb78f33f08b6ca04e587f6710f245e', 'f440491f-bf97-4c7f-9d39-227dc30391e4'::uuid, '5e687e5f6f1fcf6a4e70e1b92ac10c00'),
  ('bd88e00a-f81b-4419-8c64-c3d6add690a3'::uuid, 'hydromorphone', '1e6c46e4f9f36b68392345dfd722d9f6', '87ea6b5b-4a6b-470a-aa93-7e47f2439dd3'::uuid, 'e83bc5d14a624fa9e421f00be3c88e35'),
  ('bd85def5-b4b2-4695-978f-149d350057ee'::uuid, 'methaqualone', '475c00a5f457a2008f582c85a48485d2', 'e28cdba4-831d-42a3-aed1-ef07a52f00a9'::uuid, 'f698072ca83c44be9c972f65ea39b272'),
  ('acd07dc0-5819-4653-bbff-7b6deeaa9c6a'::uuid, 'metizolam', '802d84f28153250d35f09bbd7770b620', '34442478-193c-4819-ba45-1fcdf60ec923'::uuid, 'f74f4742ac15f500a1dec6e38cd54ec9'),
  ('cd8b16b9-a857-4d65-8e7b-96a101d31d22'::uuid, 'nifoxipam', '2079203d368efffd75fa43c7a208396d', '1dc270a8-c251-4844-ac13-f1a711389ad2'::uuid, 'f26804bdb63a56e087f704f5538eda04'),
  ('3ec5c845-6470-473f-ab85-48d42f9db500'::uuid, 'o-pce', '32eb3aecf8e9d071ee4347f84dc472da', '66f5b99d-4087-40e7-a940-1b5431b76534'::uuid, 'ce7c2eb55437b236fb16509166fc78f7'),
  ('cb5c4946-aa53-4b83-85a3-a965d37c4bd2'::uuid, 'pce', '84780b5dd0ea6171678d53e85d4520be', '6a043835-88fc-457b-911a-5cabe62be3cc'::uuid, '19e8ae18cfe92a00f2b82ee9d62ddf8a'),
  ('e998ba15-2ac4-4b2b-93ff-956fd4dee74f'::uuid, 'pentobarbital', '71c450b01e92bf09360fc2d19ee3c3ff', '8c469bc0-2367-47c2-90cd-da9802bf3822'::uuid, '24df8d3b454868ff2aecd4e1118ea250'),
  ('c4abd3a1-8518-4604-9db8-6d6b4005aa03'::uuid, 'phenobarbital', '695f84baf8d261f94750ae0fac97947a', '707593f3-d154-4847-ad03-5d21b6baf234'::uuid, 'e70ff79708bd3eddc4b510bd424e9adf'),
  ('99ca56f0-648c-4702-bc92-9ceb7053f543'::uuid, 'secobarbital', '6139a5a2c1d84218dc1bc27512f46a6a', '8470777c-4db4-43bc-b7b9-2ed5ab7b5ebe'::uuid, '12ccab4f4706b39697880415eca21bb9'),
  ('cb1a9f46-d55a-4b05-99b3-2443dad0c1d6'::uuid, 'tianeptine', 'fbe318419bb8133d4e23a811f7f5439b', 'd5d89267-7fe9-425d-85d2-df8e1884dfa1'::uuid, '4a3b1c3face1f51a4c5b61850b647329'),
  ('b46e9d7f-1fa6-4db8-b3df-3635ee33a08d'::uuid, 'valerylfentanyl', '8438f6dcdc912dd67843362b1a7ae9a3', 'fe8b9084-ca43-4dfa-aa86-d7c817840c5a'::uuid, 'd736f09eaadfa8008bbbdf940818c2c9');

create temporary table _bls_before (
  source_id uuid primary key, tag_id uuid not null, before_data jsonb not null
) on commit drop;
insert into _bls_before
select s.id, t.id, to_jsonb(s)
from _bls_mapping m
join public.unified_tags t on t.id = m.tag_id and t.slug = m.slug
join public.tag_sources s on s.id = m.source_id and s.tag_id = t.id
where t.status = 'active'
  and t.source_reviewed_at is null
  and md5(coalesce(t.short_description,'') || '|' || coalesce(t.description,'') || '|' || coalesce(t.long_description,'')) = m.tag_hash
  and md5(to_jsonb(s)::text) = m.source_hash
  and s.source_type = 'editorial:medical'
  and s.source_url = 'https://www.resus.org.uk/professional-library/2025-resuscitation-guidelines/adult-basic-life-support-guidelines'
  and s.is_public = false and s.verified_at is null and s.rejected_at is null and s.review_note is null
  and not exists (select 1 from public.tag_source_log l where l.source_id = s.id)
  and not exists (select 1 from public.tag_sources v where v.tag_id = t.id and v.verified_at is not null)
  and strpos(t.long_description, 'If they are unresponsive and not breathing normally (including gasping), start CPR and use an AED if available.') > 0
  and strpos(t.long_description, 'Follow the emergency dispatcher’s instructions.') > 0
  and api_private.missing_tag_passage(t.id, array[
    'If they are unresponsive and not breathing normally (including gasping), start CPR and use an AED if available.',
    'Follow the emergency dispatcher’s instructions.'
  ]) is null
order by t.id
for update of t, s;

create temporary table _bls_updated (source_id uuid primary key) on commit drop;
with changed as (
  update public.tag_sources s
     set claim_passages = array[
       'If they are unresponsive and not breathing normally (including gasping), start CPR and use an AED if available.',
       'Follow the emergency dispatcher’s instructions.'
     ]
  from _bls_before b
  where s.id = b.source_id and s.tag_id = b.tag_id and to_jsonb(s) = b.before_data
  returning s.id
)
insert into _bls_updated select id from changed;

insert into public.tag_source_log (source_id, tag_id, action, before_data, after_data, actor, note)
select b.source_id, b.tag_id, 'update', b.before_data, to_jsonb(s), null,
       'migration:99991798462950_draft_bls_claim_mappings; draft source-to-entry sentence mapping only, human source review still pending'
from _bls_before b join _bls_updated u on u.source_id = b.source_id
join public.tag_sources s on s.id = b.source_id;

do $verify$
begin
  if exists (
    select 1 from _bls_before b join _bls_updated u on u.source_id = b.source_id
    join public.tag_sources s on s.id = b.source_id
    where to_jsonb(s) - 'claim_passages' is distinct from b.before_data - 'claim_passages'
       or not exists (
         select 1 from public.tag_source_log l
         where l.source_id = b.source_id and l.action = 'update'
           and l.before_data = b.before_data and l.after_data = to_jsonb(s)
           and l.actor is null
       )
  ) then
    raise exception 'Draft BLS mapping changed unrelated receipt fields or failed to preserve the original evidence audit';
  end if;
end
$verify$;
commit;
