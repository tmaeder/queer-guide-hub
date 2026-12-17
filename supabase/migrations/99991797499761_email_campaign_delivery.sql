alter table public.email_campaigns drop constraint email_campaigns_status_check,
  add constraint email_campaigns_status_check check (status in ('draft','blocked','queued','cancelled'));
alter table public.email_outbox drop constraint email_outbox_category_check,
  add constraint email_outbox_category_check check (category in ('transactional','marketing')),
  add column campaign_id uuid references public.email_campaigns(id) on delete set null,
  add column campaign_subscriber_id uuid references public.email_subscribers(id) on delete set null,
  add column campaign_confirmed_at timestamptz;
create index email_outbox_campaign_idx on public.email_outbox(campaign_id) where campaign_id is not null;
create index email_outbox_campaign_subscriber_idx on public.email_outbox(campaign_subscriber_id)
  where campaign_subscriber_id is not null;

alter table public.email_operator_events drop constraint email_operator_events_action_check,
  add constraint email_operator_events_action_check check (action in (
    'save','submit','approve','request_changes','cancel','snapshot','reconcile','import','purge','export','send'
  ));

create table public.email_campaign_launches (
  campaign_id uuid primary key,
  version integer not null,
  queued_count integer not null check (queued_count > 0),
  send_at timestamptz not null,
  created_at timestamptz not null default now(),
  foreign key(campaign_id,version) references public.email_campaign_versions(campaign_id,version) on delete cascade
);
alter table public.email_campaign_launches enable row level security;
revoke all on public.email_campaign_launches from public,anon,authenticated;
grant select,insert on public.email_campaign_launches to service_role;

create function public.email_campaign_lock_launch() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
  if old.status = 'queued' and (
    new.version is distinct from old.version or new.review_state is distinct from old.review_state
    or new.status not in ('queued','cancelled')
  ) then raise exception 'campaign_already_queued' using errcode='40001'; end if;
  if old.status='queued' and new.status='cancelled' then
    update public.email_outbox set status='suppressed',last_error='campaign_cancelled',updated_at=now()
      where campaign_id=old.id and status='queued';
  end if;
  return new;
end $$;
create trigger email_campaign_lock_launch before update on public.email_campaigns
  for each row execute function public.email_campaign_lock_launch();
revoke all on function public.email_campaign_lock_launch() from public,anon,authenticated;

-- A fresh marketing lease may already hold a Resend request. Preserve it
-- until its sender finishes, even if a webhook suppresses the mailbox.
create or replace function public.email_claim_before_privacy(p_limit integer default 10,p_id uuid default null)
returns setof public.email_outbox language plpgsql set search_path=public,pg_temp as $$
begin
  update public.email_outbox set status='uncertain',last_error='activity_expired_after_claim',
    lease_id=null,leased_until=null,updated_at=now()
    where template_key in ('dm_digest','group_mention','trip_invitation') and status='processing'
      and expires_at<=now() and leased_until<now();
  update public.email_outbox set status='uncertain',last_error='campaign_retry_window_expired',
    lease_id=null,leased_until=null,updated_at=now()
    where category='marketing' and expires_at<=now() and attempts>0
      and (status='queued' or (status='processing' and leased_until<now()));
  update public.email_outbox set status='failed',last_error='message_expired',updated_at=now()
    where status='queued' and expires_at<=now();
  update public.email_outbox set status='uncertain',last_error='attempt_limit_after_expired_lease',updated_at=now()
    where status='processing' and attempts>=8 and leased_until<now();
  update public.email_outbox o set status='suppressed',last_error='recipient_suppressed',updated_at=now()
    where status in ('queued','processing')
      and (category<>'marketing' or status='queued' or leased_until<now())
      and exists(select 1 from public.email_suppressions s where s.email=o.recipient_email);
  return query with candidates as (
    select id from public.email_outbox where
      (p_id is null or id=p_id) and attempts<8 and available_at<=now()
      and public.email_journey_message_allowed(id)
      and public.email_activity_message_reason(id) is null
      and (status='queued' or (status='processing' and leased_until<now()))
    order by available_at,id for update skip locked limit greatest(1,least(p_limit,25))
  )
  update public.email_outbox o set status='processing',attempts=o.attempts+1,
    lease_id=gen_random_uuid(),leased_until=now()+interval '2 minutes',updated_at=now()
  from candidates c where o.id=c.id returning o.*;
end $$;

create function public.email_campaign_launch(p_id uuid,p_version integer,p_actor uuid,
  p_subject text,p_html text,p_text text,p_from text,p_unsubscribe_base text)
returns jsonb language plpgsql set search_path=pg_catalog,public as $$
declare
  c public.email_campaigns; a public.email_campaign_audiences; l public.email_campaign_launches;
  send_at timestamptz; queued integer;
  closing_tags constant text := '(</body>[[:space:]]*(</html>[[:space:]]*)?)$';
begin
  if p_actor is null or not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then
    raise exception 'campaign_admin_required' using errcode='42501';
  end if;
  perform public.email_operator_barrier(p_actor);
  select * into c from public.email_campaigns where id=p_id for update;
  if not found then raise exception 'campaign_not_found' using errcode='P0002'; end if;
  if c.version is distinct from p_version or c.status='cancelled' or c.review_state<>'approved' then
    raise exception 'campaign_approval_required' using errcode='40001';
  end if;
  if c.status='queued' then
    select * into strict l from public.email_campaign_launches where campaign_id=p_id;
    return to_jsonb(l);
  end if;
  select * into a from public.email_campaign_audiences
    where campaign_id=p_id and version=p_version and status='ready';
  if not found then raise exception 'campaign_audience_required' using errcode='22023'; end if;
  if coalesce(length(btrim(p_subject)),0) not between 1 and 998 or p_subject ~ '[\r\n]'
    or coalesce(length(p_from),0) not between 3 and 254 or p_from ~ '[\r\n]'
    or nullif(btrim(p_html),'') is null or p_text is null
    or coalesce(p_unsubscribe_base,'') !~ '^https://[a-zA-Z0-9.-]+/functions/v1/email-subscriptions$' then
    raise exception 'invalid_campaign_message' using errcode='22023';
  end if;
  send_at := greatest(c.scheduled_at,now());
  with eligible as materialized (
    select s.id,s.user_id,s.email,s.confirmed_at,
      replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','') as token
    from public.email_campaign_audience_members m join public.email_subscribers s on s.id=m.subscriber_id
    where m.audience_id=a.id and m.reason='eligible' and s.confirmed_at is not null
      and public.email_subscriber_eligibility(s,a.topic)='eligible'
      and public.email_segment_matches(s,a.rule,statement_timestamp())
  ), tokens as (
    insert into public.email_subscription_tokens(token_hash,subscriber_id,purpose,expires_at)
    select encode(sha256(convert_to(token,'UTF8')),'hex'),id,'unsubscribe',send_at+interval '1 year' from eligible
    returning token_hash
  ), messages as (
    select e.*, p_unsubscribe_base||'?action=unsubscribe&token='||token as unsubscribe
    from eligible e join tokens t on t.token_hash=encode(sha256(convert_to(e.token,'UTF8')),'hex')
  ), deliveries as (
    select messages.*, '<p><a href="'||replace(unsubscribe,'&','&amp;')||
      '">Unsubscribe from Queer Guide email updates</a></p>' as footer
    from messages
  )
  insert into public.email_outbox(idempotency_key,category,recipient_email,recipient_user_id,payload,
    template_key,available_at,expires_at,campaign_id,campaign_subscriber_id,campaign_confirmed_at)
  select 'campaign:'||p_id||':'||p_version||':'||id,'marketing',email,user_id,
    jsonb_build_object('from',p_from,'to',email,'subject',p_subject,
      'html',case when p_html ~* closing_tags
        then regexp_replace(p_html,closing_tags,footer||E'\\1','i') else p_html||footer end,
      'text',p_text||E'\n\nUnsubscribe: '||unsubscribe,
      'headers',jsonb_build_object('List-Unsubscribe','<'||unsubscribe||'>',
        'List-Unsubscribe-Post','List-Unsubscribe=One-Click')),
    c.template_key,send_at,send_at+interval '12 hours',p_id,id,confirmed_at
  from deliveries;
  get diagnostics queued=row_count;
  if queued=0 then raise exception 'campaign_no_eligible_subscribers' using errcode='22023'; end if;
  insert into public.email_campaign_launches(campaign_id,version,queued_count,send_at)
    values(p_id,p_version,queued,send_at) returning * into l;
  insert into public.email_operator_events(object_type,object_id,version,action,actor_id)
    values('campaign',p_id,p_version,'send',p_actor);
  update public.email_campaigns set status='queued',blocked_reason=null,updated_at=now() where id=p_id;
  return to_jsonb(l);
end $$;

create function public.email_campaign_dispatch_authorize(p_id uuid,p_lease uuid)
returns boolean language plpgsql set search_path=pg_catalog,public as $$
declare o public.email_outbox; member_id uuid; allowed boolean;
begin
  select recipient_user_id into member_id from public.email_outbox where id=p_id;
  if member_id is not null then perform pg_advisory_xact_lock(hashtextextended(member_id::text,914)); end if;
  select * into o from public.email_outbox
    where id=p_id and category='marketing' and lease_id=p_lease and status='processing' and leased_until>now()
    for update;
  if not found then return false; end if;
  if o.expires_at<=now() then
    perform public.email_finish(p_id,p_lease,'uncertain',null,'campaign_retry_window_expired');
    return false;
  end if;
  select exists(
    select 1 from public.email_campaigns c
    join public.email_campaign_launches l on l.campaign_id=c.id and l.version=c.version
    join public.email_campaign_audiences a on a.campaign_id=c.id and a.version=c.version
    join public.email_subscribers s on s.id=o.campaign_subscriber_id
    where c.id=o.campaign_id and c.status='queued' and o.erased_at is null
      and s.email=o.recipient_email and s.user_id is not distinct from o.recipient_user_id
      and s.confirmed_at=o.campaign_confirmed_at
      and public.email_subscriber_eligibility(s,c.topic)='eligible'
      and public.email_segment_matches(s,a.rule,statement_timestamp())
  ) into allowed;
  if not allowed then
    perform public.email_finish(p_id,p_lease,'suppressed',null,'campaign_recipient_no_longer_eligible');
  end if;
  return allowed;
end $$;

create function public.email_campaign_delivery_report(p_id uuid)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select to_jsonb(l)||jsonb_build_object('outcomes',coalesce((
    select jsonb_object_agg(status,total) from (
      select o.status,count(*) total from public.email_outbox o where o.campaign_id=l.campaign_id group by o.status
    ) counts
  ),'{}'::jsonb)) from public.email_campaign_launches l where l.campaign_id=p_id;
$$;

create function public.email_campaign_provider_event(p_outbox uuid,p_event text,p_provider text,
  p_recipient text,p_kind text,p_at timestamptz,p_hard_bounce boolean,p_suppression boolean)
returns boolean language plpgsql set search_path=pg_catalog,public as $$
declare message_id uuid;
begin
  select o.id into message_id from public.email_outbox o where o.category='marketing' and o.erased_at is null
    and o.recipient_email=lower(btrim(p_recipient)) and (
      o.provider_id='resend:'||p_provider or (o.id=p_outbox and o.provider_id is null and o.attempts>0)
    );
  if not found then return false; end if;
  perform public.email_record_event('resend:'||p_event,'resend:'||p_provider,
    p_recipient,p_kind,p_at,p_hard_bounce,p_suppression);
  -- A tagged provider event can arrive before the HTTP receipt, including when
  -- the sender timed out. Correlation closes that claim without another send.
  update public.email_outbox set provider_id='resend:'||p_provider,status='accepted',
    accepted_at=coalesce(accepted_at,now()),lease_id=null,leased_until=null,last_error=null,updated_at=now()
    where id=message_id and provider_id is null and erased_at is null;
  if found then perform public.email_apply_events(message_id); end if;
  return true;
end $$;

revoke all on function public.email_campaign_launch(uuid,integer,uuid,text,text,text,text,text),
  public.email_campaign_dispatch_authorize(uuid,uuid),public.email_campaign_delivery_report(uuid),
  public.email_campaign_provider_event(uuid,text,text,text,text,timestamptz,boolean,boolean)
  from public,anon,authenticated;
grant execute on function public.email_campaign_launch(uuid,integer,uuid,text,text,text,text,text),
  public.email_campaign_dispatch_authorize(uuid,uuid),public.email_campaign_delivery_report(uuid),
  public.email_campaign_provider_event(uuid,text,text,text,text,timestamptz,boolean,boolean)
  to service_role;

insert into public.email_templates(template_key,name,subject,html_content,text_content)
values (
  'newsletter_starter','Newsletter starter','Queer Guide updates',
  '<h1>News from Queer Guide</h1><p>Discover LGBTQ+ venues, events and community stories from around the world.</p><p><a href="https://queer.guide/">Explore Queer Guide</a></p>',
  E'News from Queer Guide\n\nDiscover LGBTQ+ venues, events and community stories from around the world.\n\nExplore Queer Guide: https://queer.guide/'
) on conflict (template_key) do nothing;
