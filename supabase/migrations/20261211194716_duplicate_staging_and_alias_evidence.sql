-- Recovered verbatim from the live migration ledger; already applied to production.
-- Staged candidate hints cannot bypass current identity proof. Provider aliases remain authoritative.
do $patch$ declare definition text; old_block text:=$old$  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'venues') = 'venues'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;$old$; begin
 select pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure) into definition;
 if strpos(definition,old_block)=0 then raise exception 'Unexpected staging function definition';end if;
 execute replace(definition,old_block,'');
end $patch$;
do $patch$ declare definition text; old_block text:=$old$  IF v_existing_id IS NULL AND v_stage.dedup_match_id IS NOT NULL
     AND coalesce(v_stage.dedup_match_table,'events') = 'events'
     AND v_stage.dedup_status IN ('duplicate','merge_candidate') THEN
    v_existing_id := v_stage.dedup_match_id;
  END IF;$old$; begin
 select pg_get_functiondef('public.commit_event_staging_item(uuid,text)'::regprocedure) into definition;
 if strpos(definition,old_block)=0 then raise exception 'Unexpected staging function definition';end if;
 execute replace(definition,old_block,'');
end $patch$;
create or replace function api_private.learn_event_title_alias() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.events; b public.events; ak text; bk text; vk text;
begin
 if NEW.entity_type<>'event' or NEW.undone_at is not null then return NEW; end if;
 if NEW.actor is null and NEW.details->>'review_evidence' is null then return NEW; end if;
 select * into a from public.events where id=NEW.keep_id;
 select * into b from public.events where id=NEW.drop_id;
 if a.city_id is null or a.city_id is distinct from b.city_id or a.start_date is distinct from b.start_date
  or a.parent_event_id=b.id or b.parent_event_id=a.id then return NEW; end if;
 if not coalesce((a.venue_id is not null and a.venue_id=b.venue_id)
   or (nullif(public.dedup_despace(a.venue_name),'') is not null and public.dedup_despace(a.venue_name)=public.dedup_despace(b.venue_name)),false) then return NEW; end if;
 vk:=coalesce(a.venue_id::text,b.venue_id::text,nullif(public.dedup_despace(coalesce(a.venue_name,b.venue_name)),''));
 if vk is null then return NEW; end if;
 ak:=public.dedup_despace(a.title);bk:=public.dedup_despace(b.title);
 if ak=bk or least(length(ak),length(bk))<5 or greatest(length(ak),length(bk))>500 then return NEW; end if;
 insert into api_private.event_verified_title_aliases values(a.city_id,vk,least(ak,bk),greatest(ak,bk),NEW.id) on conflict do nothing;
 return NEW;
end $$;

delete from api_private.event_verified_title_aliases v using public.entity_merge_audit m,public.events a,public.events b
 where v.source_audit_id=m.id and a.id=m.keep_id and b.id=m.drop_id
 and not coalesce((a.venue_id is not null and a.venue_id=b.venue_id)
 or (nullif(public.dedup_despace(a.venue_name),'') is not null and public.dedup_despace(a.venue_name)=public.dedup_despace(b.venue_name)),false);


