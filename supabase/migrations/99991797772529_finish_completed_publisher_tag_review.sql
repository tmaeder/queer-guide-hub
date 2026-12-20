-- Decisions bound to saved occurrences. Corroborating publisher URLs are kept in the audit.
create function api_private.completed_publisher_tag_followup_decisions()
returns table(proposal_id uuid,source_id uuid,slug text,copy_hash text,verdict text,
  basis text,evidence_kind text,excerpt text,publisher_url text)
language sql immutable set search_path='' as $fn$
  select v.proposal_id::uuid,v.source_id::uuid,v.slug,v.copy_hash,v.verdict,v.basis,
    v.evidence_kind,v.excerpt,v.publisher_url
  from (values
    ('40201864-5e8d-4d9a-b10d-d94bdd9c405d', 'b806f709-0d0e-4928-b6ae-cde04bf7740e', 'leather', '87b19090c937db3e9c062581dff36701', 'supersede', 'unrelated-use', 'publisher-capture', 'Leather appears in the history of the archive; the listing does not identify a Leather-specific exhibit or session.', null),
    ('0f3e6a0f-f154-480f-8a5f-12c87beaee1d', 'a3855b85-dee7-4825-be75-133ca5a5338d', 'leather', '0d318453a726328e1260835bcd8f0a5d', 'approve', 'attire', 'publisher-capture', 'The organizer explicitly offers leather as one of the event’s dress options.', null),
    ('d3b6e91a-73f5-4540-b7ac-fb82e8648886', '40547b3c-6f10-49f7-8ada-81ae2dbea7a8', 'leather', 'da20662db2c2397b944d6e498e23143c', 'supersede', 'unrelated-use', 'publisher-capture', 'One-off sports event during a sports week; leather appears in a list of sports and apparel.', null),
    ('1fc5b91e-fe31-4610-8ee9-ebe0aad81cdb', 'aefbbcf7-6828-4098-be21-dc3de6a40009', 'leather', 'ac67bf2709b3d9a19b0048cd619cfc39', 'supersede', 'advertising-or-other-event', 'publisher-capture', 'Leather appears in the on-site vendor inventory; the advertised dress information and activities do not specify Leather.', null),
    ('69fdf6f5-b07b-4f38-897a-8ff6d4170c6e', '716c4fea-340e-40f0-bc8e-56e0b3c4c8aa', 'leather', '88e39ab77712bc7feb3293fc474d8dbc', 'approve', 'program', 'publisher-corroboration', 'The LeatherWerks shopping hour promotes leather gear and an in-store offer.', 'https://qcal.app/event/friday-shopping-happy-hour-fort-lauderdale-fl'),
    ('bd27b6d6-40da-4d6b-b886-140bc3b6a564', '234faf4f-e226-41a7-a54a-928a71af3beb', 'leather', 'ce6eb5ca73facac3e67d811e5a8bf6bd', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Organizer poster identifies a football watch party and encourages sports gear. Leather is an optional example of other gear.', 'https://www.avatarla.org/event-details/gear-on-game-on'),
    ('2f6d98e5-2ce7-4e09-a877-c32bd35a1c6e', '33afc06f-f92d-4162-a6d7-91a08829be9d', 'leather', 'ce897c9809407422185fc3a9dd2c0c8d', 'supersede', 'unrelated-use', 'publisher-capture', 'Oktoberfest programme uses Lederhosen, the traditional Bavarian garment, in the name of one room.', null),
    ('fabd1d8c-4152-4ac8-8db3-6b5b9487ab83', 'd40bee65-8a64-45c0-bfd4-941d1badb1ce', 'leather', '04d7ba2783f03c6e503f1d5e0f85a4dc', 'approve', 'program', 'publisher-capture', 'Leather Cares fundraiser promotes Leather Ribbons at the organizer’s Code Thursday.', null),
    ('02cb9b0c-070f-48c3-8e7d-34da718cfc68', '78a4ec75-8555-443e-b371-19db76e2c5df', 'leather', '5a5f1832237a8a9f99ff3ac5ebd8fcd8', 'approve', 'attire', 'publisher-corroboration', 'The performer’s dated listing explicitly encourages leather and jockstraps.', 'https://www.dandarlington.com/event/los-angeles-halloween/'),
    ('9501face-9b63-4dfd-8c21-d580a6696eea', '0c51f840-4a36-41ba-aceb-d773ffadbe3e', 'leather', 'a00307d641e1c2c1488a6c6e6966ad25', 'supersede', 'unrelated-use', 'publisher-capture', 'Leather boys are one group among many welcomed in a room’s description; the scheduled programme identifies the room as a disco.', null),
    ('d20525ad-1afe-45f0-92d2-cabc6937d53b', 'c57a51e3-c425-4746-9b08-3ee5e0a8105b', 'leather', '47244fb7b5b842f7de2c38dd4dc2e467', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Leather-soled shoes and sneakers are practical footwear options for a line dance lesson.', 'https://www.scuff.us/teachers/kenya-jacob'),
    ('16f34764-79c9-4c7f-b115-b1e93bcc8a6f', 'cc72467e-ec48-4c81-9170-588fe17879f1', 'leather', '6f51d21231a1e494ed964989d8b0a611', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Goth Nite activity is dancing; organizer instructions use leather only for shoe soles.', 'https://www.scuff.us/performances/ldkramcn'),
    ('177ee52d-b7b8-4e40-b4c1-92f221bdba00', '4fc472f7-670b-4676-8082-3cb9e2b1b4a4', 'leather', '5c02b744415bcd7c433d48d7ee4a43f4', 'approve', 'program', 'publisher-corroboration', 'The archived ticket URL names Oklahoma Mr Leather 2018, and the contemporary programme dates the contest to October 20–22, 2017.', 'https://www.theleatherjournal.com/news/author/802-daverhodes?start=230'),
    ('4a55d82b-9ef3-4d00-9a93-21311a2beb28', 'f653b7eb-b6c9-499b-a620-6b5efd140a27', 'leather', 'ef1d62a748564abd2a63e1ae527b26ea', 'approve', 'attire', 'publisher-capture', 'The organizer encourages butch-casual, pro-fur attire and explicitly recommends wearing a little leather.', null),
    ('42422106-2104-45d0-890c-3f0d6e343826', '7c810a8f-cf95-436c-9123-74d3a6b0d87a', 'leather', '6df4180e9045c79872bbee7f223252bd', 'supersede', 'organizer-or-credit', 'publisher-capture', 'Leather is part of a guest’s titleholder credit; the listed event programme is a flogging demonstration.', null),
    ('e4feb671-6474-4fa9-ba52-956d1ae5bf1e', '8931b602-6dfb-46c9-a9b0-a3d96af05d4a', 'leather', 'e72b7620c97521a81c332f2d659e2692', 'approve', 'attire', 'publisher-corroboration', 'The promoter’s dated dress guidance explicitly calls for leather and jockstraps.', 'https://brutparty.com/event/san-diego-halloween-2026/'),
    ('7f6a931e-ee8a-4fec-9504-93aa07db57e9', '8629b4b6-dba5-4556-8a55-0f801faf37b9', 'leather', 'ae62034b93bd26a0217df381a60996de', 'supersede', 'organizer-or-credit', 'publisher-capture', 'Leather names a guest titleholder. The invitation asks people to wear their favorite gear without specifying Leather.', null),
    ('d1b8dbf1-9944-40cd-9b2d-e4b12960a34a', 'e8817449-e72e-4c56-b147-9e8cf514e281', 'leather', '50cadcfc3f9e37bf8fb9ebe4f1f40e60', 'supersede', 'organizer-or-credit', 'publisher-capture', 'The Leather title identifies the host. The listing advertises a general gear night.', null),
    ('766760da-736b-460a-ac14-c104956aaa9a', '2396591d-3d90-4e55-b682-7551fb8a4ee2', 'leather', '6e493d97237239f202cfafa002f19fdf', 'supersede', 'advertising-or-other-event', 'publisher-corroboration', 'The listing advertises a general arts and merchandise market and recommends visiting one Leather shop.', 'https://qcal.app/event/the-market-on-the-strip-eagle-edition-dallas-tx-us'),
    ('aac180b6-ddf2-4c9a-8405-90bedcb8b9b6', 'b74780d5-eaae-47b3-8146-445a41b7c68c', 'leather', 'b7459d404826d9618cb3ba11f3c99e9d', 'supersede', 'advertising-or-other-event', 'publisher-capture', 'Leather describes the venue and some of the clientele; the dated event advertises a DJ set.', null),
    ('fc99271b-6531-4d4f-b9f5-2a461956fcdf', 'cadb0807-da46-4ddd-a29b-c9c9b8c33ae7', 'leather', 'b56ef25d283920deb82cfc89bf80a140', 'approve', 'program', 'publisher-corroboration', 'The archived dated organizer announcement names this edition Leather Weather.', 'https://www.evepla.com/US/San-Diego/252745324580683/Truck-Stop-Events'),
    ('4d59d839-2e69-46d0-a9ff-0fe081f45f4d', '96616fc9-961b-4537-a4cb-e6532922437f', 'leather', '4cb0a935f45e98ee2cf086753c0ab43f', 'supersede', 'organizer-or-credit', 'publisher-capture', 'Leather appears in the co-host organization’s name. The programme lists pool games and a general gear contest.', null),
    ('785d78d6-7e85-423c-a922-494e73fd1ccd', '2c12e737-d6f8-400a-ab4a-5b0608a5cbf0', 'leather', 'a16a78990647facd5e7acfcb24ae57c6', 'supersede', 'organizer-or-credit', 'publisher-corroboration', 'The instructor biography says he is a covered leather man. The workshop teaches whip technique and equipment care.', 'https://qcal.app/event/whips-with-skybri-techniques-care-san-diego-ca-us-3'),
    ('a75c1c9f-e2cc-47c5-b141-9dd12650510e', '5a93bec0-972c-4efb-bb58-6246c7d53d64', 'leather', '962e2c735e85d18af60ff6f7cb7e566a', 'supersede', 'unrelated-use', 'publisher-capture', 'Leather Daddies are one example in a long list of people addressed by the Father’s Day event.', null),
    ('683a94b2-94cf-4054-9eda-e7277dd8b450', 'eadfe2b2-88a9-4270-a87e-2a312b51625b', 'bdsm', '6d0ba68d923e69aaa65356a2122a4438', 'approve', 'program', 'publisher-corroboration', 'The organizer identifies this October gathering as its recurring inclusive BDSM and kink social.', 'https://www.94thbdsmsocial.com/events/a743twj2tdyxlek'),
    ('c5c006f9-c160-4333-9aa4-05f5d18b98b2', '987e8d16-71f3-42e3-9eb4-d93b989d961d', 'counseling', '9d3a0c07f30d5794f6d024ccb34cba45', 'supersede', 'unrelated-use', 'publisher-corroboration', 'The host calls this a sobriety peer support gathering. Counseling appears in contact information.', 'https://thecentersd.org/events/sober-curious/'),
    ('4ae7d23c-1164-42a1-9b09-5f72fa543cb9', 'dfd95146-1e6d-4628-9fd5-c5b80a7c443b', 'counseling', '2407d9f55578efac52a0caf0774e2691', 'supersede', 'advertising-or-other-event', 'publisher-corroboration', 'The host’s October calendar lists drop-in counseling separately from the Non-Binary and Trans-Masc groups.', 'https://www.sfcommunityhealth.org/program/trans-masc-support-group'),
    ('ae3dd5d9-d3e6-47e2-8fe6-9982e5de5878', 'e42b2076-017e-43a7-b080-af732e7642b9', 'drag', '6b7d9f2ceca50ef6f452bd2ba0d6b872', 'supersede', 'unrelated-use', 'publisher-capture', 'The host promotes a variety show, specifically distinguishes it from a drag show, and lists no confirmed drag act.', null),
    ('7c1fa316-f2c9-451a-b773-cd1adf5d3467', '80bb8d9b-0579-4cdc-b4f3-4b80dca17034', 'piss-play', 'aa277bf5dc60c12ff3644b11ccb4f7ea', 'supersede', 'unrelated-use', 'publisher-capture', 'The bilingual camp parody says sports nautiques, aquatic sports, in its French copy.', null),
    ('68a8b8a6-678a-46a7-b49f-6661a5aa9806', '234faf4f-e226-41a7-a54a-928a71af3beb', 'rubber', 'ce6eb5ca73facac3e67d811e5a8bf6bd', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Organizer poster identifies a football watch party and encourages sports gear. Rubber is an optional example of other gear.', 'https://www.avatarla.org/event-details/gear-on-game-on'),
    ('bd620ca1-d379-46be-9028-bf7bf80c6a31', 'c57a51e3-c425-4746-9b08-3ee5e0a8105b', 'sneakers', '47244fb7b5b842f7de2c38dd4dc2e467', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Sneakers and leather-soled shoes are practical footwear options for a line dance lesson.', 'https://www.scuff.us/teachers/kenya-jacob'),
    ('05c88666-36e0-478e-bf8d-cf789eb045a5', 'cc72467e-ec48-4c81-9170-588fe17879f1', 'sneakers', '6f51d21231a1e494ed964989d8b0a611', 'supersede', 'unrelated-use', 'publisher-corroboration', 'Goth Nite instructions suggest sneakers as dance footwear.', 'https://www.scuff.us/performances/ldkramcn')
  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt,publisher_url)
$fn$;
revoke all on function api_private.completed_publisher_tag_followup_decisions()
  from public,anon,authenticated,service_role;

do $patch$
declare
  decisions_sql text:=pg_get_functiondef('api_private.completed_publisher_tag_decisions()'::regprocedure);
  proof_sql text:=pg_get_functiondef('api_private.completed_publisher_tag_proof(uuid,boolean)'::regprocedure);
  decisions_anchor text:='  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt)';
  proof_anchor text:=$a$'evidence_kind',reviewed.evidence_kind,'excerpt',reviewed.excerpt)$a$;
begin
  if strpos(decisions_sql,decisions_anchor)=0 or strpos(proof_sql,proof_anchor)=0 then
    raise exception 'Publisher review functions changed';
  end if;
  execute replace(decisions_sql,decisions_anchor,decisions_anchor||$add$
  union all
  select proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt
  from api_private.completed_publisher_tag_followup_decisions()
$add$);
  execute replace(proof_sql,proof_anchor,$add$'evidence_kind',reviewed.evidence_kind,'excerpt',reviewed.excerpt,
    'supplemental_publisher_url',(select d.publisher_url from api_private.completed_publisher_tag_followup_decisions() d
      where d.proposal_id=p_proposal))$add$);
end $patch$;

create function api_private.remove_incidental_completed_leather_tag()
returns jsonb language plpgsql set search_path='' as $fn$
declare
  case_proposal constant uuid:='0a5b6a73-f901-4d74-9e51-79a963ca6275';
  legacy_assignment constant uuid:='79df8f2a-2e98-440c-9e16-2db5954fb234';
  proposal public.tag_suggestions;
  prior_event public.events;
  saved_event public.events;
  prior_assignment public.unified_tag_assignments;
  context jsonb;
  result jsonb;
  prior_sync text:=coalesce(current_setting('app.entity_tag_sync',true),'');
begin
  perform api_private.assert_jev_internal();
  if auth.uid() is not null then raise exception 'Internal actor required'; end if;
  if not pg_try_advisory_xact_lock(hashtext('review_literal_tags'))
    or not pg_try_advisory_xact_lock(hashtextextended('tags:'||case_proposal,0)) then
    raise exception 'Publisher review is busy';
  end if;

  select * into strict proposal from public.tag_suggestions where id=case_proposal for update;
  if proposal.status='superseded'
    and exists(select 1 from public.admin_review_repairs
      where entity_type='event' and entity_id=proposal.entity_id and reason='completed_publisher_tag_legacy_incidental:v1')
  then return jsonb_build_object('already_applied',true); end if;

  context:=api_private.tag_review_automation_context(case_proposal,true,true);
  if context->>'blocker' is not null or context#>>'{publisher_review,verdict}' is distinct from 'supersede' then
    raise exception 'Legacy Leather publisher proof unavailable';
  end if;

  select * into strict prior_event from public.events where id=proposal.entity_id for update;
  select * into strict prior_assignment from public.unified_tag_assignments
  where id=legacy_assignment and entity_type='event' and entity_id=prior_event.id and tag_id=proposal.tag_id
    and assignment_source='legacy' and reviewed_at is null and evidence is null for update;
  if prior_event.tags is distinct from array['leather']
    or exists(select 1 from public.unified_tag_assignments a where a.entity_id=prior_event.id
      and a.entity_type in ('event','events') and a.id<>legacy_assignment)
  then raise exception 'Legacy Leather assignment changed'; end if;

  -- This transaction updates both tag mirrors and checks the resulting entity.
  perform set_config('app.entity_tag_sync','on',true);
  update public.events set tags=array_remove(tags,'leather') where id=prior_event.id returning * into strict saved_event;
  delete from public.unified_tag_assignments where id=legacy_assignment;
  perform set_config('app.entity_tag_sync',prior_sync,true);
  if saved_event.tags is distinct from array[]::text[]
    or to_jsonb(saved_event)-array['tags','updated_at'] is distinct from to_jsonb(prior_event)-array['tags','updated_at']
    or exists(select 1 from public.unified_tag_assignments a where a.entity_id=prior_event.id and a.entity_type in ('event','events'))
  then raise exception 'Event changed outside the Leather removal'; end if;

  result:=api_private.resolve_completed_publisher_tag_reviews(1,false,
    array(select d.proposal_id from api_private.completed_publisher_tag_decisions() d where d.proposal_id<>case_proposal));
  if result->>'superseded' is distinct from '1' then
    raise exception 'Incidental proposal could not be safely closed: %',result;
  end if;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('event',prior_event.id,'completed_publisher_tag_legacy_incidental:v1',
    jsonb_build_object('tags',prior_event.tags,'assignment',to_jsonb(prior_assignment)),
    jsonb_build_object('tags',saved_event.tags,'removed_tag_id',proposal.tag_id,'proposal_id',case_proposal,
      'publisher_review',context->'publisher_review'));
  return result;
end $fn$;
revoke all on function api_private.remove_incidental_completed_leather_tag()
  from public,anon,authenticated,service_role;

do $verify$
begin
  if exists(select 1 from api_private.completed_publisher_tag_decisions() d group by d.proposal_id having count(*)<>1)
    or exists(select 1 from api_private.completed_publisher_tag_followup_decisions() d
      where d.verdict not in ('approve','supersede') or d.copy_hash !~ '^[0-9a-f]{32}$' or d.excerpt=''
        or (d.publisher_url is not null and d.publisher_url not like 'https://%'))
    or has_function_privilege('authenticated','api_private.remove_incidental_completed_leather_tag()','execute') then
    raise exception 'Invalid or exposed completed-event follow-up';
  end if;
end $verify$;
