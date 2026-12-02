-- Researched recommendations for human review cases.
--
-- Research agents (service_role) write one row per worklist item, keyed by the SAME
-- (queue_type, id) pair get_admin_review_worklist returns to the client. The worklist
-- attaches it as item.research_recommendation at read time, so the admin can apply it
-- with one click through the normal per-item decision path. A row is a suggestion,
-- never a decision: nothing here writes to any reviewed entity.
--
-- Stale rows need no cleanup: the worklist only reads active cases, so a recommendation
-- for a decided case is simply never joined.

create table if not exists public.admin_review_recommendations (
  queue_type text not null,
  item_id text not null,
  recommendation text not null check (recommendation in ('approve', 'reject')),
  reason text not null check (btrim(reason) <> ''),
  evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence) = 'array'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_by text not null default 'claude-research',
  created_at timestamptz not null default now(),
  primary key (queue_type, item_id)
);

alter table public.admin_review_recommendations enable row level security;

revoke all on public.admin_review_recommendations from public, anon, authenticated;
grant select on public.admin_review_recommendations to authenticated;
grant all on public.admin_review_recommendations to service_role;

drop policy if exists admin_review_recommendations_staff_read on public.admin_review_recommendations;
create policy admin_review_recommendations_staff_read on public.admin_review_recommendations
  for select to authenticated
  using (public.has_any_role_jwt(array['admin', 'moderator']::public.app_role[]));

-- Attach the recommendation to each worklist item. Anchor-patched so the large body is
-- not restated (the live body is the source of truth, not any repo file).
do $patch$
declare
  v_sig regprocedure := 'api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure;
  v_src text := pg_get_functiondef(v_sig);
  v_anchor text := $a$'human_reason',api_private.admin_review_human_reason($a$;
  v_insert text := $i$'research_recommendation',(SELECT jsonb_build_object('recommendation',r.recommendation,'reason',r.reason,'evidence',r.evidence,'payload',r.payload) FROM public.admin_review_recommendations r WHERE r.queue_type=(CASE WHEN family='record' THEN item->>'queue_type' ELSE 'review-case' END) AND r.item_id=(CASE WHEN family='record' THEN item->>'id' ELSE id::text END)),
   $i$;
  v_count int := (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor);
begin
  if position('research_recommendation' in v_src) > 0 then
    raise notice 'get_admin_review_worklist already attaches research_recommendation';
    return;
  end if;
  if v_count <> 1 then
    raise exception 'get_admin_review_worklist anchor found % times, expected 1', v_count;
  end if;
  execute replace(v_src, v_anchor, v_insert || v_anchor);
end
$patch$;

do $verify$
begin
  if position('admin_review_recommendations' in pg_get_functiondef(
    'api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure)) = 0 then
    raise exception 'worklist does not read admin_review_recommendations';
  end if;
  if has_table_privilege('anon', 'public.admin_review_recommendations', 'select') then
    raise exception 'anon can read admin_review_recommendations';
  end if;
  if has_table_privilege('authenticated', 'public.admin_review_recommendations', 'insert') then
    raise exception 'authenticated can write admin_review_recommendations';
  end if;
end
$verify$;
