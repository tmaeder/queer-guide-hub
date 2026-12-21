-- Apply reviewed publisher evidence and recognize explicit programme wording.
do $literal$
declare
  definition text:=pg_get_functiondef('api_private.literal_tag_excerpt(text,text,text,text)'::regprocedure);
  entry text[];
begin
  foreach entry slice 1 in array array[
    array[$old$|leather sir)\M$old$,
      $new$|leather sir|noches? leather)\M$new$],
    array[$old$|wear your latex|experience liquid latex$old$,
      $new$|wear your latex|experience liquid latex|s[’'']habille (aussi )?en latex$new$],
    array[$old$|sneakers?[[:space:]]*(&|and)[[:space:]]*sportswear lovers$old$,
      $new$|sneakers?[[:space:]]*(&|and)[[:space:]]*(sportswear lovers|foot (sex|fetish) part(y|ies))$new$],
    array[$old$when 'film-festival' then 'film festivals?' when 'counseling' then$old$,
      $new$when 'sneakers' then 'sneakers?' when 'film-festival' then 'film festivals?' when 'counseling' then$new$],
    array[$old$|wet[[:space:]]*&[[:space:]]*piss)$old$,
      $new$|wet[[:space:]]*&[[:space:]]*piss|piss[’'']in rubber)$new$],
    array[$old$|workshop rubber|ultimate rubber|$old$,
      $new$|workshop rubber|ultimate rubber|piss[’'']in rubber|skin,[[:blank:]]*rubber,[[:blank:]]*army|$new$]
  ] loop
    if strpos(definition,entry[1])=0 then raise exception 'Literal programme matching rule changed'; end if;
    definition:=replace(definition,entry[1],entry[2]);
  end loop;
  execute definition;

  if api_private.literal_tag_excerpt('event','leather','Noche leather',null) is null
    or api_private.literal_tag_excerpt('event','latex','Rubber Week','Le club s''habille aussi en latex.') is null
    or api_private.literal_tag_excerpt('event','sneakers','Sneaxxx','A sneaker & foot fetish party.') is null
    or api_private.literal_tag_excerpt('event','rubber','Skin, rubber, army & uniform',null) is null
    or api_private.literal_tag_excerpt('event','piss-play','Piss''In Rubber',null) is null
    or api_private.literal_tag_excerpt('event','latex','Art show','Les photos montrent des gants en latex.') is not null
    or api_private.literal_tag_excerpt('event','leather','Raffle','The prize is a leather wallet.') is not null
    or api_private.literal_tag_excerpt('event','sneakers','Saturnal kinky','Dresscode: BDSM total look, underwear or naked. Sneakers or boots always') is not null
    or api_private.literal_tag_excerpt('event','sneakers','Fetish party','No sneaker & foot fetish party tonight.') is not null
  then raise exception 'Literal programme evidence regression'; end if;
end $literal$;

do $evidence$
declare
  definition text:=pg_get_functiondef('api_private.completed_publisher_tag_followup_decisions()'::regprocedure);
  anchor constant text:='  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt,publisher_url)';
  proposal_ids constant uuid[]:=array[
    'e6f07c95-ce12-456f-a56a-a232223f9671'::uuid,
    '1edc5a0f-a1a6-41d1-a2e9-79515ba6617e'::uuid,
    '6a0c2c45-37ce-4e9b-bcc2-c3b8b13c102e'::uuid,
    'c32441cf-bb14-4627-a004-f3db078a2392'::uuid,
    'ce0ea4e9-69ab-4150-bb3e-1e93ec5bc619'::uuid,
    'eb754840-7bc6-4979-a55c-49ce87307383'::uuid,
    '30fa648b-689c-4b25-ab32-df38fd3f81d5'::uuid,
    '6d97ca54-e569-483d-bee4-31c469b892e8'::uuid,
    '0258878e-1fd2-4667-8a7b-c5920999e1d5'::uuid,
    '0817c0f1-c09d-4a99-aa10-03969385dc66'::uuid,
    'a916caa6-64c3-4bb0-9d79-8cc0d8dbf283'::uuid,
    'a302b0ef-7c79-4aa0-a88c-54bd278fb2dd'::uuid
  ];
  result jsonb;
begin
  if strpos(definition,anchor)=0 then raise exception 'Publisher decision ledger changed'; end if;
  if exists(select 1 from api_private.completed_publisher_tag_decisions() where proposal_id=any(proposal_ids)) then
    raise exception 'Publisher decision already registered';
  end if;

  execute replace(definition,anchor,','||E'\n'||$facts$
    ('e6f07c95-ce12-456f-a56a-a232223f9671', '706919d3-1755-40f6-a2c2-a595ef58558f', 'leather', '601feaeae1973323dcc66418bec00ecf', 'approve', 'program', 'publisher-capture', 'The listing names the Hard Leather festival session and specifies strict dress guidance.', 'https://www.evidence-fetiche.fr/programme-nsf-9/hard-leather'),
    ('1edc5a0f-a1a6-41d1-a2e9-79515ba6617e', '4d127bf7-446c-4282-9f15-6bf96f8b6bb1', 'leather', 'c098e29a706f3d086a78f5e23b1028ef', 'approve', 'program', 'publisher-capture', 'The listing names this session Noche Leather, a leather night.', null),
    ('6a0c2c45-37ce-4e9b-bcc2-c3b8b13c102e', 'e673a200-c01e-4393-929b-3f320349328e', 'leather', 'bfd6dc6aecf34ba99a438ee2d546bc79', 'supersede', 'advertising-or-other-event', 'publisher-capture', 'The publisher mentions a leather wallet or tobacco pouch as a raffle prize supplied by a designer.', null),
    ('c32441cf-bb14-4627-a004-f3db078a2392', 'e769f278-6b94-4acb-9877-b73cc402b7a4', 'piss-play', 'ded3ea070e24258c586664d111dc81a3', 'approve', 'program', 'publisher-capture', 'The programme names this Piss''In Rubber and describes the Sector X afternoon session.', null),
    ('ce0ea4e9-69ab-4150-bb3e-1e93ec5bc619', 'e769f278-6b94-4acb-9877-b73cc402b7a4', 'rubber', 'ded3ea070e24258c586664d111dc81a3', 'approve', 'program', 'publisher-capture', 'The programme names this Piss''In Rubber.', null),
    ('eb754840-7bc6-4979-a55c-49ce87307383', 'e769f278-6b94-4acb-9877-b73cc402b7a4', 'latex', 'ded3ea070e24258c586664d111dc81a3', 'approve', 'attire', 'publisher-capture', 'The programme describes dressing in latex for this afternoon session.', null),
    ('30fa648b-689c-4b25-ab32-df38fd3f81d5', '7147abf4-58ba-4a0e-b15c-03f3935511bb', 'rubber', '10adb001cd2fe91522260be53afe71e8', 'approve', 'program', 'publisher-capture', 'The programme names this Skin, Rubber, Army & Uniform.', null),
    ('6d97ca54-e569-483d-bee4-31c469b892e8', '7147abf4-58ba-4a0e-b15c-03f3935511bb', 'latex', '10adb001cd2fe91522260be53afe71e8', 'approve', 'attire', 'publisher-capture', 'The event description lists latex alongside skin and uniforms as the attire themes.', null),
    ('0258878e-1fd2-4667-8a7b-c5920999e1d5', '5d6c6894-b815-4409-9ce6-8fd8967c022e', 'sneakers', '8a4611dd082aca221d38b8d89b38b627', 'approve', 'program', 'publisher-capture', 'The programme explicitly describes a sneaker and foot fetish party.', null),
    ('0817c0f1-c09d-4a99-aa10-03969385dc66', '695214b7-9941-4928-8091-c8059a24e0c2', 'sneakers', '3336b5b955cbb428baba76e1cd2cca8d', 'supersede', 'unrelated-use', 'publisher-capture', 'The dress policy permits sneakers or boots as footwear for a BDSM night.', null),
    ('a916caa6-64c3-4bb0-9d79-8cc0d8dbf283', '0c73abb2-7400-4563-8029-07525e8227be', 'latex', 'caa43bfe6327ffc44793833406d263fc', 'supersede', 'unrelated-use', 'publisher-capture', 'The description mentions latex gloves as part of a scene, with no latex clothing theme or programme.', null),
    ('a302b0ef-7c79-4aa0-a88c-54bd278fb2dd', 'e49413b8-1b2b-48df-bd22-a0dbf711953d', 'latex', '74794aa1a92f09e77d2a98e5ed81ad2b', 'supersede', 'advertising-or-other-event', 'publisher-capture', 'The organiser''s background mentions its separate recurring Latex evenings. This listing is a condom packing happy hour.', null)
$facts$||anchor);

  result:=api_private.resolve_completed_publisher_tag_reviews(cardinality(proposal_ids),false,
    array(select d.proposal_id from api_private.completed_publisher_tag_decisions() d where d.proposal_id<>all(proposal_ids)));
  if jsonb_array_length(coalesce(result->'failures','[]'))<>0 then
    raise exception 'Publisher programme review failed: %',result;
  end if;
end $evidence$;
