-- Two reviewed TomTom false positives. Keep source IDs, foreign keys and prior flags.
set local lock_timeout='3s';
select set_config('app.actor','migration:99991798623864',true);

update public.venues v set
 review_status='archived',seo_indexable=false,
 enrichment_status=coalesce(v.enrichment_status,'{}'::jsonb)||jsonb_build_object(
 'directory_evidence',jsonb_build_object('reason','generic_club_without_evidence',
 'checked_at',now(),'before',jsonb_build_object('review_status',v.review_status,'seo_indexable',v.seo_indexable))),
 updated_at=now()
where (v.id,v.slug) in (
 ('a3573e18-b425-44ce-91af-f822b1949bfa'::uuid,'grasshopper-club-zuerich'),
 ('b81fad50-84f8-44d9-be52-226e8de773c4'::uuid,'go-club-zuerich'))
 and v.data_source='tomtom' and v.review_status='approved' and v.duplicate_of_id is null
 and v.verification_source is null and v.verified_by is null
 and not exists(select from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
 and not exists(select from public.organizations o where o.primary_venue_id=v.id and o.status='active')
 and not coalesce(v.enrichment_status ? 'directory_evidence',false);

-- Archive alone does not cover direct PostgREST reads.
drop policy if exists directory_evidence_hold on public.venues;
create policy directory_evidence_hold on public.venues as restrictive for select to anon,authenticated
 using (id not in ('a3573e18-b425-44ce-91af-f822b1949bfa','b81fad50-84f8-44d9-be52-226e8de773c4')
 or not coalesce(enrichment_status ? 'directory_evidence',false)
 or (select api_private.is_admin(auth.uid())));

-- Exclude restricted sources even when an imported place was miscategorised.
create or replace function api_private.directory_source_allowed(source_name text, site text)
returns boolean language sql immutable set search_path='' as $$
 select source_name is distinct from 'gays-cruising'
 and coalesce(site,'') !~* 'gays-cruising[.]com'
$$;
revoke all on function api_private.directory_source_allowed(text,text) from public,anon,authenticated;
