-- Settle machine proposals from explicit evidence on the public record itself.
create function api_private.literal_tag_excerpt(p_type text, p_slug text, p_title text, p_description text)
returns text language sql immutable set search_path = '' as $fn$
  with rule(pattern, mention) as (
    select case p_slug
      when 'drag' then 'drag (shows?|performances?|bingo|brunch(es)?|cabaret|revues?|dinners?|pageants?)'
      when 'karaoke' then 'karaoke'
      when 'film' then '(film|cinema) screenings?|film festivals?'
      when 'film-festival' then 'film festivals?'
      when 'live-music-venue' then 'live music'
      when 'darkroom' then 'dark[ -]?rooms?'
      when 'leather' then '(mr[.]?|mister|miss|ms[.]?) leather|leather (bar|club|community|scene|pride|social|weekend|night|contest|party|fetish|dress[ -]?code|gear)|dress[ -]?code:?[[:space:]]+leather'
      when 'rubber' then 'rubber (club|community|scene|pride|social|weekend|night|contest|party|fetish|dress[ -]?code|gear|wear)|dress[ -]?code:?[[:space:]]+rubber'
      when 'latex' then 'latex (club|community|scene|party|night|fetish|dress[ -]?code|gear|wear)|dress[ -]?code:?[[:space:]]+latex'
      when 'sneakers' then 'sneaker(s)? (party|night|social|fetish)|dress[ -]?code:[[:space:]]+sneakers?'
      when 'bdsm' then 'bdsm (workshops?|classes|class|dungeons?|play|party|night|events?|demonstrations?)'
      when 'bondage' then 'bondage (workshops?|classes|class|demonstrations?|play|party|night)'
      when 'piss-play' then 'piss[- ]?play|golden showers?|piss(ing)? (party|night|area|show|rooms?)'
      when 'sex-swing' then 'sex swings?'
      when 'retreat' then 'retreat'
      when 'sapphic' then 'sapphic (night|saturdays?|social|party|meetup|group|event|dance|community)'
      when 'trans' then 'trans (night|social|party|meetup|group|event|day of (visibility|remembrance))'
      when 'counseling' then '(offer(s|ing)?|provide(s|d)?|free|confidential|professional) (counselling|counseling)'
      when 'legal-aid' then '(offer(s|ing)?|provide(s|d)?|free|confidential) legal (aid|advice|assistance)'
      when 'rapid-test' then 'rapid hiv testing'
      when 'self-test' then 'hiv self[- ]test(s|ing)?'
      end,
      case p_slug when 'film' then 'film|cinema' when 'drag' then 'drag'
        when 'sex-swing' then 'sex swings?' when 'darkroom' then 'dark[ -]?rooms?'
        when 'film-festival' then 'film festivals?' when 'counseling' then 'counsel(l?ing)'
        when 'piss-play' then 'piss[- ]?play|golden showers?' when 'live-music-venue' then 'live music'
        when 'rapid-test' then 'rapid hiv testing' when 'self-test' then 'hiv self[- ]test(s|ing)?'
        when 'legal-aid' then 'legal (aid|advice|assistance)' else p_slug || 's?' end
  ), fields as (
    select 0 as field_order, coalesce(p_title,'') as content
    union all
    select 1, regexp_replace(regexp_replace(coalesce(p_description,''), '<[^>]+>', ' ', 'g'),
      '(https?://|www[.])[^[:space:]<>]+|[^[:space:]<>]+@[^[:space:]<>]+', ' ', 'gi')
  ), sentences as (
    select field_order, btrim(sentence) as sentence
    from fields cross join lateral regexp_split_to_table(content, '[!?\n]+|[.][[:space:]]+') sentence
  )
  select left(sentence, 1000)
  from sentences cross join rule
  where left(sentence, 1000) ~* ('\m(' || pattern || ')\M')
    and (field_order = 0 or (p_type = 'event' and p_slug <> 'retreat')
      or sentence ~* '\m(we (offer|provide|host|have|run)|regular\w*|weekly|every|facilities|equipped|dedicated)\M')
    and sentence !~* '\m(held at|takes place at|next to|next door|nearby|opposite|formerly|used to|once hosted|follow(s|ing)?|after[ -]?party|sponsored by|raffle|benefit|fundrais\w*)\M'
    and not exists (
      select 1 from sentences contradicted
      where contradicted.sentence ~* ('\m(no|not|without|never|kein\w*|nicht|sans|sin|pas de|aucun\w*)\M[^,;:]{0,45}\m(' || mention || ')\M')
        or contradicted.sentence ~* ('\m(' || mention || ')\M[^,;:]{0,25}\m(prohibited|banned|forbidden|not allowed|unavailable|verboten|cancelled|canceled)\M')
    )
  order by field_order, length(sentence), sentence
  limit 1
$fn$;
revoke all on function api_private.literal_tag_excerpt(text,text,text,text) from public, anon, authenticated, service_role;

-- Keep the existing model signatures and gates. The local overload adds
-- completed public events and requires fresh phrase evidence under the same locks.
do $patch$
declare
  context_sql text := pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure);
  writer_sql text := pg_get_functiondef('api_private.apply_source_reviewed_tag(uuid,uuid,text)'::regprocedure);
  original text;
  replacements text[][];
  entry text[];
begin
  replacements := array[
    array['p_lock boolean DEFAULT false)', 'p_lock boolean, p_literal boolean)'],
    array['eligible boolean:=false;', 'eligible boolean:=false; excerpt text;'],
    array['or not public.entity_tag_entity_visible(s.entity_type,s.entity_id)',
      $a$or (not public.entity_tag_entity_visible(s.entity_type,s.entity_id)
        and not (p_literal and tbl='events' and e->>'status'='completed' and e->>'safety_gated'='false'))$a$],
    array[$a$and e->>'status'='active',false))$a$,
      $a$and (e->>'status'='active' or (p_literal and e->>'status'='completed')) and (not p_literal or e->>'safety_gated'='false'),false))$a$],
    array[$a$ eligible:=coalesce($a$, $a$ if p_literal and s.metadata->>'origin' in ('imported-tag','catalogue-source-copy')
     and api_private.tag_proposal_group(s) is null
     and coalesce(t.enrichment_status#>>'{directory_review,require_assignment_review}','false') <> 'true'
     and e->>'safety_gated' = 'false'
   then excerpt:=api_private.literal_tag_excerpt(s.entity_type,t.slug,coalesce(e->>'title',e->>'name'),e->>'description');end if;
   eligible:=coalesce($a$],
    array[$a$and (exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)$a$,
      $a$and ((p_literal and excerpt is not null) or (not p_literal and (exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)$a$],
    array[$a$and api_private.tag_proposal_group(s) is null))$a$, $a$and api_private.tag_proposal_group(s) is null))))$a$],
    array[$a$'eligible',eligible,$a$, $a$'eligible',eligible,'literal_excerpt',excerpt,$a$]
  ];
  foreach entry slice 1 in array replacements loop
    original := context_sql;
    context_sql := replace(context_sql, entry[1], entry[2]);
    if context_sql = original then raise exception 'Tag context anchor missing: %', entry[1]; end if;
  end loop;
  execute context_sql;

  replacements := array[
    array['p_note text)', 'p_note text, p_literal boolean)'],
    array['other_assignments jsonb;', 'other_proposals jsonb; other_assignments jsonb;'],
    array['ctx:=api_private.tag_review_automation_context(p_id,true);',
          'ctx:=api_private.tag_review_automation_context(p_id,true,p_literal);'],
    array[$a$slug='review_jev' and enabled$a$,
          $a$slug=case when p_literal then 'review_literal_tags' else 'review_jev' end and enabled$a$],
    array[$a$ perform set_config('app.entity_tag_mode','legacy',true);$a$,
          $a$ if p_literal then
   select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]') into other_proposals
   from public.tag_suggestions q
   where q.entity_id=s.entity_id and q.entity_type in (s.entity_type,ctx->>'table') and q.id<>s.id;
 end if;
 perform set_config('app.entity_tag_mode','legacy',true);$a$],
    array[$a$ after_record:=api_private.jev_record$a$,
          $a$ if p_literal and other_proposals is distinct from (
   select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]') from public.tag_suggestions q
   where q.entity_id=s.entity_id and q.entity_type in (s.entity_type,ctx->>'table') and q.id<>s.id
 ) then raise exception 'Native tag writer changed another proposal';end if;
 after_record:=api_private.jev_record$a$],
    array[$a$'proposal_id',s.id,'human_reviewed',false,'at',now())$a$,
          $a$'proposal_id',s.id,'human_reviewed',false,'at',now()) ||
     case when p_literal then jsonb_build_object('excerpt',ctx->>'literal_excerpt') else jsonb_build_object() end$a$],
    array[$a$'source_reviewed_tag:v1'$a$,
          $a$case when p_literal then 'literal_tag_review:v1' else 'source_reviewed_tag:v1' end$a$],
    array[$a$'note',p_note))$a$,
          $a$'note',p_note) || case when p_literal then jsonb_build_object('excerpt',ctx->>'literal_excerpt') else jsonb_build_object() end)$a$]
  ];
  foreach entry slice 1 in array replacements loop
    original := writer_sql;
    writer_sql := replace(writer_sql, entry[1], entry[2]);
    if writer_sql = original then raise exception 'Tag writer anchor missing: %', entry[1]; end if;
  end loop;
  execute writer_sql;
end $patch$;

revoke all on function api_private.tag_review_automation_context(uuid,boolean,boolean),
  api_private.apply_source_reviewed_tag(uuid,uuid,text,boolean) from public, anon, authenticated, service_role;

create function api_private.resolve_literal_tag_reviews(p_batch integer default 50, p_dry_run boolean default true)
returns jsonb language plpgsql set search_path = '' as $fn$
declare
  proposal record;
  ctx jsonb;
  approved integer := 0;
  failures jsonb := '[]';
  matched integer := 0;
  flags constant text[] := array['manual_hold','manual_review_required','requires_confirm','force_review',
    'human_reviewed','governance_resolution','hard_blocker'];
begin
  perform api_private.assert_jev_internal();
  if auth.uid() is not null then raise exception 'Internal actor required'; end if;
  if p_batch is null or p_batch not between 1 and 100 or p_dry_run is null then
    raise exception 'Invalid literal tag review batch';
  end if;
  if not exists (select 1 from public.admin_automations where slug='review_literal_tags' and enabled)
    or exists (select 1 from public.admin_automations where slug='review_automatic_resolution' and not enabled) then
    return jsonb_build_object('skipped','paused');
  end if;
  if not pg_try_advisory_xact_lock(hashtext('review_literal_tags')) then
    return jsonb_build_object('skipped','already_running');
  end if;

  for proposal in
    select s.id, s.tag_id, t.slug
    from public.tag_suggestions s
    join public.unified_tags t on t.id=s.tag_id
    left join public.events e on s.entity_type='event' and e.id=s.entity_id
    left join public.venues v on s.entity_type='venue' and v.id=s.entity_id
    left join public.organizations o on s.entity_type='organization' and o.id=s.entity_id
    where s.status='pending' and s.source='entity-tag-rules-v1'
      and s.metadata->>'origin' in ('imported-tag','catalogue-source-copy')
      and api_private.literal_tag_excerpt(s.entity_type,t.slug,coalesce(e.title,v.name,o.name),
        coalesce(e.description,v.description,o.description)) is not null
    order by s.created_at, s.id
    for update of s skip locked
  loop
    exit when (p_dry_run and matched >= p_batch) or approved >= p_batch or matched >= p_batch * 2;
    if exists (
      select 1 from public.admin_review_cases c
      left join public.admin_review_automation_jobs j on j.case_id=c.id
      where c.active and c.case_key='tags:' || proposal.id and (
        (j.status='running' and j.lease_expires_at > now())
        or coalesce(c.item->'meta','{}') ?| flags or coalesce(c.item->'risk_flags','{}') ?| flags or c.item ?| flags)
    ) then continue; end if;
    ctx := api_private.tag_review_automation_context(proposal.id, false, true);
    if ctx->>'eligible' is distinct from 'true' then continue; end if;

    matched := matched + 1;
    if p_dry_run then continue; end if;
    begin
      if not pg_try_advisory_xact_lock(hashtextextended('tags:' || proposal.id, 0)) then
        continue;
      end if;
      perform api_private.apply_source_reviewed_tag(proposal.id, proposal.tag_id,
        'Explicit catalogue title or description',true);
      -- Mixed and malformed cases stay with the normal worklist reconciler.
      update public.admin_review_cases c set active=false, updated_at=now()
      where c.id in (
        select pending.id from public.admin_review_cases pending
        where pending.active and pending.case_key='tags:' || proposal.id and pending.family='record'
          and pending.item->>'id'=proposal.id::text and pending.item->>'queue_type'='tags'
          and case when jsonb_typeof(pending.members)='array' then jsonb_array_length(pending.members)=1 else false end
          and pending.members#>>'{0,id}'=proposal.id::text and pending.members#>>'{0,queue_type}'='tags'
        for update skip locked
      );
      approved := approved + 1;
    exception when raise_exception or lock_not_available or deadlock_detected then
      failures := failures || jsonb_build_array(jsonb_build_object('id',proposal.id,'tag',proposal.slug,'reason',sqlerrm));
    end;
  end loop;
  return jsonb_build_object('matched',matched,'approved',approved,'failures',failures,'dry_run',p_dry_run);
end $fn$;
revoke all on function api_private.resolve_literal_tag_reviews(integer,boolean) from public, anon, authenticated, service_role;

insert into public.admin_automations (slug,name,description,managed_by,enabled,trigger,conditions,action,schedule)
values ('review_literal_tags','Approve explicit catalogue tags',
  'Apply machine-proposed tags backed by explicit evidence in public catalogue titles or descriptions.',
  'system',true,'{"type":"schedule"}','[]',
  '{"fn":"api_private.resolve_literal_tag_reviews","type":"cron","command":"set statement_timeout=''45s''; select api_private.resolve_literal_tag_reviews(15,false);","jobname":"review_literal_tags"}',
  '4-59/5 * * * *');

select cron.schedule('review_literal_tags','4-59/5 * * * *',
  $cron$set statement_timeout='45s'; select api_private.resolve_literal_tag_reviews(15,false);$cron$);
