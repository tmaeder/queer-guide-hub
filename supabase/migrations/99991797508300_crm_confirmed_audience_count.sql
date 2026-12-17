create or replace function public.email_subscriber_eligibility(
  p_sub public.email_subscribers, p_topic text default null
)
returns text language sql stable security invoker set search_path=public,pg_temp as $$
  select case
    when p_sub.status='pending' then 'pending_confirmation'
    when p_sub.status<>'subscribed' then 'unsubscribed'
    when p_sub.confirmed_at is null then 'pending_confirmation'
    when p_topic is not null and not p_topic=any(p_sub.topics) then 'topic_not_subscribed'
    when exists(select 1 from public.email_disabled_accounts where user_id=p_sub.user_id) then 'account_disabled'
    when exists(select 1 from public.email_suppressions where email=p_sub.email)
      or exists(select 1 from public.email_erased_mailboxes where suppression_reason is not null
        and mailbox_hash=encode(sha256(convert_to(p_sub.email,'UTF8')),'hex')) then 'recipient_suppressed'
    else 'eligible'
  end;
$$;

-- Correct saved counts for addresses that still have no confirmation.
update public.email_campaign_audience_members m
set reason='pending_confirmation'
from public.email_subscribers s
where s.id=m.subscriber_id and s.confirmed_at is null and m.reason='eligible';
