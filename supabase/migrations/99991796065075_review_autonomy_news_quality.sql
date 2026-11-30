-- Review autonomy, arm 6: news articles parked in quality_status='review'.
--
-- Measured 2026-11-30: 517 articles, every one blocked by 'text_hygiene'
-- (guard_news_text_hygiene found feed residue: WordPress attributes, broken
-- <figure>/<img> lines, "Subscribe to our Newsletter today" promos). The guard only
-- ever ADDS the reason, so ~200 rows whose residue is already gone stayed parked.
--
-- The machine remedy:
--   1. strip the residue (pattern list below). Skip a row if residue survives or
--      the clean-up would remove more than 15% of the body: those stay with a human.
--   2. drop 'text_hygiene' from the blocked reasons.
--   3. reasons the quality gate itself raised decide the outcome:
--      low_relevance / satire / advertorial / low_quality / empty_extraction -> rejected,
--      anything else -> passed. news_enforce_seo_indexable then restores indexing
--      only when no reason remains and the gate said shouldPublish.
-- Prior content, excerpt, status and reasons are logged in admin_review_repairs.
set local lock_timeout='5s';

create or replace function api_private.news_text_hygiene_clean(t text) returns text
language sql immutable set search_path='' as $fn$
 select regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(t,''),
   '[^.!?\n]*Subscribe to our Newsletter today[.!]?', '', 'g'),
   '(^|\n)[ \t]*(figure|img)\M[^\n]*', '\1', 'g'),
   '<[^>]*>', '', 'g'),
   '[ \t]*\m(class|srcset|fetchpriority|decoding)=\\?"[^"\\]*\\?"', '', 'g')
$fn$;

create or replace function api_private.run_review_autonomy_news(p_batch integer default 500, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(2000, coalesce(p_batch,0)));
 v_pass integer := 0; v_reject integer := 0; v_skip integer := 0;
 v_content text; v_excerpt text; v_reasons text[]; v_status text; v_after jsonb; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy_news')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select a.* from public.news_articles a
  where a.quality_status='review'
   and not exists(select 1 from public.news_feedback_events f where f.article_id=a.id and f.actor_id is not null)
  order by a.id limit v_limit for update skip locked
 loop
  v_content := case when r.content is null then null else api_private.news_text_hygiene_clean(r.content) end;
  v_excerpt := case when r.excerpt is null then null else api_private.news_text_hygiene_clean(r.excerpt) end;
  if (coalesce(v_content,'')||E'\n'||coalesce(v_excerpt,'')) ~*
     '(<[/]?(p|div|script|style|iframe|figure|span)([[:space:]>])|\m(class|srcset|fetchpriority|decoding)=["'']|Subscribe to our Newsletter today)'
   or length(coalesce(v_content,'')) < 0.85*length(coalesce(r.content,'')) then
   v_skip := v_skip+1; continue;
  end if;
  v_reasons := array_remove(coalesce(r.auto_publish_blocked_reasons,'{}'::text[]), 'text_hygiene');
  v_status := case when v_reasons && array['low_relevance','satire','advertorial','low_quality','empty_extraction']
   then 'rejected' else 'passed' end;
  if v_status='passed' then v_pass := v_pass+1; else v_reject := v_reject+1; end if;
  if not p_dry_run then
   update public.news_articles set content=v_content, excerpt=v_excerpt,
    auto_publish_blocked_reasons=v_reasons, quality_status=v_status
   where id=r.id returning jsonb_build_object('quality_status',quality_status,'seo_indexable',seo_indexable,
    'auto_publish_blocked_reasons',auto_publish_blocked_reasons,'content',content,'excerpt',excerpt) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('news_article',r.id,'autonomy_news_quality_'||v_status,
    jsonb_build_object('quality_status',r.quality_status,'seo_indexable',r.seo_indexable,
     'auto_publish_blocked_reasons',r.auto_publish_blocked_reasons,'content',r.content,'excerpt',r.excerpt),v_after);
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'news_quality_passed',v_pass,'news_quality_rejected',v_reject,'news_quality_left_for_human',v_skip);
end $fn$;

revoke all on function api_private.run_review_autonomy_news(integer,boolean) from public, anon, authenticated;
revoke all on function api_private.news_text_hygiene_clean(text) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_news(integer,boolean) to service_role;

update public.admin_automations
set action='{"type":"rpc","fn":"api_private.run_review_autonomy","args":{"p_batch":1000,"p_dry_run":false},"also":"api_private.run_review_autonomy_news(500,false)"}'::jsonb
where slug='review_autonomy';
select cron.schedule('review_autonomy', '*/2 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy(1000,false), api_private.run_review_autonomy_news(500,false);');

do $verify$ begin
 if api_private.news_text_hygiene_clean('a <p>b</p> c Stay ahead. Subscribe to our Newsletter today. d')
    ~ '(<p>|Subscribe)' then raise exception 'hygiene clean-up does not remove residue'; end if;
 if api_private.news_text_hygiene_clean('Plain prose, nothing to remove.') <> 'Plain prose, nothing to remove.' then
  raise exception 'hygiene clean-up altered clean prose'; end if;
 if has_function_privilege('authenticated','api_private.run_review_autonomy_news(integer,boolean)','EXECUTE') then
  raise exception 'news autonomy is client-callable'; end if;
 if (api_private.run_review_autonomy_news(5, true)->>'dry_run')::boolean is not true then
  raise exception 'news autonomy dry run failed'; end if;
end $verify$;
