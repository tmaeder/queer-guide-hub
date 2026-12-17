create or replace function public.contact_center_intake(p_table text,r jsonb) returns void language plpgsql security invoker
set search_path=pg_catalog,public as $$
declare category text; address text; title text; q text;
 source text; received timestamptz; rule public.contact_center_rules; ticket uuid;
 automatic_spam boolean := false; message text;
begin
 if p_table='email_ingestions' then
  if r->'ai_extraction'->>'source' is distinct from 'public_admin_email' then return; end if;
  source:='email';category:=coalesce(r->'ai_extraction'->>'category','');
  address:=split_part(lower(r->>'to_address'),'@',1);title:=coalesce(r->>'subject','');received:=(r->>'received_at')::timestamptz;
  message := coalesce(r->>'body_text', '');
  -- Require the shared-document lure and both bogus compliance markers.
  automatic_spam := btrim(title) ~* '^shared documents?[[:space:]]*:'
    and message ~* '\.xlsx\y'
    and message ~* '\mreview[[:space:]]+online\M'
    and message ~* '\mcorporate[[:space:]]+privacy[[:space:]]+act\M'
    and message ~* '\mcompliance[[:space:]]+portal\M';
 elsif p_table='contact_submissions' then
  source:='contact';category:=r->>'category';title:='';received:=(r->>'created_at')::timestamptz;
 else
  if r->>'content_type' not in ('feedback','correction') then return; end if;
  source:='report';category:=coalesce(r->'data'->>'category','');title:=coalesce(r->'data'->>'title','');received:=(r->>'submitted_at')::timestamptz;
 end if;
 category:=lower(coalesce(category,'')||' '||coalesce(address,'')||' '||title);
 q:=case when category ~ '(safety|security|abuse|harassment|bedrohung|belästigung)' then 'safety'
  when category ~ '(legal|dmca|privacy|datenschutz|copyright)' then 'legal'
  when category ~ '(bug|technical|error|fehler)' then 'technical'
  when category ~ '(partner|business|press|presse)' then 'partnerships' else 'general' end;
 select * into rule from public.contact_center_rules where queue=q and enabled;
 if not found then select * into rule from public.contact_center_rules where queue='general'; end if;
 insert into public.contact_center_tickets(source_type,source_id,queue,priority,received_at,response_due_at,status,resolved_at)
 values(source,(r->>'id')::uuid,rule.queue,rule.priority,received,received+make_interval(hours=>rule.response_hours),
  case when automatic_spam then 'spam' when r->>'feedback_status'='done' then 'resolved' else 'open' end,
  case when automatic_spam or r->>'feedback_status'='done' then now() end)
 on conflict(source_type,source_id) do nothing returning id into ticket;
 if ticket is not null then
  insert into public.contact_center_events(ticket_id,kind,body)
  values(ticket,'intake',case when automatic_spam then
    'Automatically marked as spam: shared spreadsheet phishing template'
    else 'Automatically routed to '||rule.label||' · '||rule.priority||' priority · '||rule.response_hours||'h first-response target' end);
 end if;
 return;
end $$;
