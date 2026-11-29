-- ============================================================================
-- Held translations are reviewable in the Enrichment suggestions queue
-- ----------------------------------------------------------------------------
-- translate-i18n-batch stores a city or country description translation for a
-- criminalizing or death-penalty destination as a PENDING ai_suggestion
-- (review_notes 'high-risk destination: human review before publishing').
-- admin_review_src_ai_suggestions already lists those rows and Approve already
-- applies them (search-intelligence -> applySuggestion), but a reviewer saw:
--   title    'translation'  (the title only resolved unified_tags names)
--   subtitle 'translation'  (no target language, no field)
--   no English-vs-translation comparison (ReviewEvidencePanel needs meta.field)
--   no high-risk marker and no confirmation step
--
-- For translation rows this view now gives the entity's own name, a subtitle
-- 'Translation · <locale> · <field>', meta.field / meta.locale, the proposed
-- text as a plain string, and risk_flags.requires_confirm for held rows.
-- Every other row is unchanged. Column list, types, security_invoker and
-- grants are kept (CREATE OR REPLACE VIEW resets reloptions, so it is restated).
-- ============================================================================

create or replace view public.admin_review_src_ai_suggestions with (security_invoker = true) as
select s.id,
  'ai-suggestions'::text as queue_type,
  s.entity_type as content_type,
  coalesce(
    t.name,
    case when s.suggestion_type = 'translation' then
      case s.entity_type
        when 'cities' then (select c.name from public.cities c where c.id = s.entity_id)
        when 'countries' then (select c.name from public.countries c where c.id = s.entity_id)
        when 'venues' then (select v.name from public.venues v where v.id = s.entity_id)
        when 'events' then (select e.title from public.events e where e.id = s.entity_id)
        when 'hotels' then (select h.name from public.hotels h where h.id = s.entity_id)
        when 'personalities' then (select p.name from public.personalities p where p.id = s.entity_id)
        when 'queer_villages' then (select q.name from public.queer_villages q where q.id = s.entity_id)
        when 'marketplace_listings' then (select m.title from public.marketplace_listings m where m.id = s.entity_id)
      end
    end,
    s.proposed_value ->> 'name',
    s.suggestion_type
  ) as title,
  case when s.suggestion_type = 'translation'
    then 'Translation · ' || coalesce(s.locale, '?') || ' · ' || coalesce(s.proposed_value ->> 'field', '?')
    else s.suggestion_type
  end as subtitle,
  'pending'::text as status,
  s.confidence::numeric as confidence_score,
  s.created_at,
  'ai-suggestions'::text as source,
  s.entity_id,
  s.entity_type as entity_table,
  false as has_diff,
  null::uuid as reporter_id,
  case when s.suggestion_type = 'translation' then
    jsonb_build_object(
      'suggestion_type', s.suggestion_type,
      'field', s.proposed_value ->> 'field',
      'locale', s.locale,
      'current_value', s.current_value ->> 'value',
      'proposed_value', s.proposed_value ->> 'value',
      'review_notes', s.review_notes,
      'source_model', s.source_model,
      'workflow', 'ai-suggestions')
  else
    jsonb_build_object(
      'suggestion_type', s.suggestion_type,
      'current_value', s.current_value,
      'proposed_value', s.proposed_value,
      'review_notes', s.review_notes,
      'source_model', s.source_model) || jsonb_build_object('workflow', 'ai-suggestions')
  end as meta,
  null::text as flag_type,
  case when s.suggestion_type = 'translation' and s.review_notes like 'high-risk destination%'
    then jsonb_build_object('requires_confirm', true, 'high_risk_destination', true)
    else '{}'::jsonb
  end as risk_flags
from public.ai_suggestions s
left join public.unified_tags t on s.entity_type = 'unified_tags' and t.id = s.entity_id
where not coalesce(s.entity_type = 'unified_tags' or (s.suggestion_type = 'tag' and s.entity_id is null), false)
  and s.status = any (array['pending', 'approved'])
  and s.applied_at is null
  and (s.status = 'approved' or s.expires_at is null or s.expires_at > now());

revoke all on public.admin_review_src_ai_suggestions from public, anon, authenticated;

do $verify$
declare v_opts text[];
begin
  select reloptions into v_opts from pg_class where oid = 'public.admin_review_src_ai_suggestions'::regclass;
  if not coalesce('security_invoker=true' = any (v_opts), false) then
    raise exception 'P1 failed: admin_review_src_ai_suggestions lost security_invoker';
  end if;
  if has_table_privilege('anon', 'public.admin_review_src_ai_suggestions', 'select')
     or has_table_privilege('authenticated', 'public.admin_review_src_ai_suggestions', 'select') then
    raise exception 'P2 failed: admin_review_src_ai_suggestions is readable by an API role';
  end if;
  -- Every held translation is marked for confirmation.
  if exists (
    select 1 from public.admin_review_src_ai_suggestions v
    join public.ai_suggestions s on s.id = v.id
    where s.suggestion_type = 'translation' and s.review_notes like 'high-risk destination%'
      and not coalesce((v.risk_flags ->> 'requires_confirm')::boolean, false)
  ) then
    raise exception 'P3 failed: a held translation is not marked requires_confirm';
  end if;
end
$verify$;
