-- 99991796210693_festival_programme_review_hold
--
-- TODO: why this migration exists.

-- Programme prose needs editorial verification; warning-only autonomy must not approve it.
do $patch$
declare
  definition text := pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure);
  previous_filter text := $old$and coalesce(s.source_type,'') not in ('foursquare','user_submission')$old$;
  programme_filter text := $new$and coalesce(s.source_type,'') not in ('foursquare','user_submission')
   and (s.source_name is distinct from 'festival-programme'
     or coalesce(s.raw_data->>'method',s.normalized_data->'metadata'->>'extraction_method','') <> 'text')$new$;
begin
  if position(programme_filter in definition)=0 then
    if (length(definition)-length(replace(definition,previous_filter,'')))/length(previous_filter)<>1 then
      raise exception 'Expected one staging autonomy source filter';
    end if;
    execute replace(definition,previous_filter,programme_filter);
  end if;
end $patch$;

-- Restore only this source's unpublished machine-approved candidates to review.
update public.ingestion_staging
set ai_validation_status='needs_review',review_status='pending_review',
    reviewed_at=null,review_notes=null,
    ai_validation_result=(coalesce(ai_validation_result,'{}'::jsonb)-'human_override') ||
      jsonb_build_object('warnings',coalesce(ai_validation_result->'warnings','[]'::jsonb) ||
        '["W_FESTIVAL_PROGRAMME_TEXT_REVIEW"]'::jsonb),updated_at=now()
where source_name='festival-programme'
  and coalesce(raw_data->>'method',normalized_data->'metadata'->>'extraction_method','')='text'
  and disposition='pending' and target_record_id is null and reviewed_by is null
  and review_notes like 'auto-autonomy:%';

update public.admin_automations set enabled=true,updated_at=now()
where slug='festival_programme_scan';
select public.sync_automations_to_cron(true);
