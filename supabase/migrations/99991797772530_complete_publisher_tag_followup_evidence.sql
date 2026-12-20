-- Additional completed publisher decisions, including one source-less legacy import.
do $patch$
declare
  decisions_sql text:=pg_get_functiondef('api_private.completed_publisher_tag_followup_decisions()'::regprocedure);
  proof_sql text:=pg_get_functiondef('api_private.completed_publisher_tag_proof(uuid,boolean)'::regprocedure);
  decisions_anchor text:='  ) v(proposal_id,source_id,slug,copy_hash,verdict,basis,evidence_kind,excerpt,publisher_url)';
  no_capture_anchor text:='  if not found then return null; end if;';
begin
  if strpos(decisions_sql,decisions_anchor)=0 then raise exception 'Publisher decision ledger changed'; end if;
  execute replace(decisions_sql,decisions_anchor,','||E'\n'||$values$
    ('bca95adc-f81c-4c70-9341-18531d2ca909', '2748015c-3732-4376-8c30-89e5610769c2', 'bondage', 'e8a3c6b77a84e2c39bcb63426178158f', 'approve', 'program', 'publisher-corroboration', 'The dated programme lists Bondage Erotique as a guest act. Festival artist copy identifies the duo’s performances as Japanese rope bondage.', 'https://2017.whatthefestival.com/lineup/artists/true-blue/'),
    ('3e1f77e6-a400-4f71-80b5-e93e876d69c6', '76f0782c-ba1e-4da6-9df4-8db429ea4bb0', 'piss-play', 'c81c404d6b564afaee0b140628b485f6', 'supersede', 'unrelated-use', 'publisher-capture', 'The listing describes a pool party and mentions water sports among pool-party activities. It gives no specific evidence for the kink meaning.', null),
    ('8b61b805-0eae-4f56-9b1f-996efc659b09', '5e35355d-eeb0-47ae-8893-ec2525f4e0d0', 'piss-play', 'b98928a3d10e2cfe0c0eafb427465f17', 'supersede', 'unrelated-use', 'publisher-capture', 'The host lists jacuzzi art and water sports together at Le Bain. The listing gives no specific evidence for the kink meaning.', null),
    ('31005cd5-ae3a-45fa-99d1-f3884b7635d5', '6da472c3-6ee3-40d3-810a-e5baf1128e6b', 'leather', 'b9acf423c98d99284f0b3376d85843d9', 'supersede', 'advertising-or-other-event', 'publisher-capture', 'Saved copy describes the Anvil as a leather and Levi bar. No Leather-specific programme, theme or dress guidance is listed.', null),
    ('9232acf8-ea2c-4b8f-9f70-b58f607b232d', null, 'leather', 'f3a2833ded934f11f92ae78901a1f277', 'approve', 'program', 'publisher-corroboration', 'Saved copy explicitly invites leather attire and gear shopping. Two dated local listings corroborate the July 22 Powerhouse event; the Dore guide identifies Mr. S Leather as the producer.', 'https://andymatic.substack.com/p/up-your-alleydore-weekend-party-guide-9ae'),
    ('60f2fd9f-4a74-4a6b-916d-b07221279713', '56d84a84-f96a-452c-bed7-b836e489cb70', 'piss-play', '00741daa32fe74c3939ebf365311f09a', 'approve', 'program', 'publisher-corroboration', 'The venue’s scheduled Watersport afternoon names the event’s focus. The Boots is a fetish club with dedicated watersport facilities.', 'https://qlist.app/venues/antwerp/the-boots/TFpiMlpDL0xQekVTQmpsaDRCNXJaUQ')
$values$||decisions_anchor);
  -- One old listing has no event_sources row. Bind its independently corroborated
  -- July occurrence to the same saved copy plus its identity, city and date.
  if strpos(proof_sql,no_capture_anchor)=0 then raise exception 'Publisher source check changed'; end if;
  proof_sql:=overlay(proof_sql placing no_capture_anchor||$add$
  if reviewed.source_id is null then
    select jsonb_build_object('verdict',reviewed.verdict,'basis',reviewed.basis,
      'source_url',d.publisher_url,'corroborating_url','https://buttondown.com/sf.dog/archive/the-weekly-woof-july-21-2026/',
      'copy_hash',reviewed.copy_hash,'evidence_kind',reviewed.evidence_kind,'excerpt',reviewed.excerpt)
    into proof
    from public.tag_suggestions s
    join public.unified_tags t on t.id=s.tag_id and t.slug=reviewed.slug
    join public.events e on e.id=s.entity_id and s.entity_type='event'
    join api_private.completed_publisher_tag_followup_decisions() d on d.proposal_id=s.id
    where p_proposal='9232acf8-ea2c-4b8f-9f70-b58f607b232d' and s.id=p_proposal
      and s.status='pending' and s.source='entity-tag-rules-v1'
      and e.id='b4886488-8e3d-460e-9d06-2164ec89adbd' and e.start_date='2026-07-22 00:00:00+00'
      and e.city='San Francisco' and e.data_source='gaytravel4u' and e.status='completed'
      and e.is_public and not e.safety_gated and e.duplicate_of_id is null
      and not exists (select 1 from public.event_sources a where a.event_id=e.id)
      and md5(jsonb_build_array(e.title,e.description,null,null,null)::text)=reviewed.copy_hash;
    return proof;
  end if;
$add$ from strpos(proof_sql,no_capture_anchor) for length(no_capture_anchor));
  execute proof_sql;
end $patch$;

do $verify$
begin
  if exists(select 1 from api_private.completed_publisher_tag_decisions() d group by d.proposal_id having count(*)<>1)
    or (select count(*) from api_private.completed_publisher_tag_followup_decisions())<>38 then
    raise exception 'Invalid completed publisher decision ledger';
  end if;
end $verify$;
