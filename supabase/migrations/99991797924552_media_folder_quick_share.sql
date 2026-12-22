create table public.media_folder_quick_shares (
  token_hash bytea primary key,
  tag_id uuid not null references public.unified_tags(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);

alter table public.media_folder_quick_shares enable row level security;
revoke all on public.media_folder_quick_shares from public, anon, authenticated;
create index media_folder_quick_shares_by_creator on public.media_folder_quick_shares(created_by, expires_at);
create index media_folder_quick_shares_by_tag on public.media_folder_quick_shares(tag_id);

-- Read only public picture previews. Resolve current eligibility on every
-- request, so removing the tag or restricting an image takes effect immediately.
create function api_private.quick_share_pictures(p_tag_id uuid, p_after uuid)
returns table(id uuid, url text, storage_path text, alt text, attribution text, license text)
language sql stable set search_path='' as $$
  select distinct on (pictures.id) pictures.*
  from (
    select a.id,preview.url,null::text as storage_path,a.alt_text as alt,a.attribution,a.license
    from public.unified_tag_assignments t
    join public.image_assets a on a.id=t.entity_id and t.entity_type='image_asset'
    cross join lateral (
      select url from unnest(array[a.thumbnail_url,a.optimized_url,a.url]) with ordinality u(url,position)
      where url ~ '^https://img\.queer\.guide/[^?#]+$'
        and url !~ '^https://img\.queer\.guide/(private|private-upload|r)(/|$)'
      order by position limit 1
    ) preview
    where t.tag_id=p_tag_id and (p_after is null or a.id>p_after)
      and a.access_level='public' and a.status='active' and a.is_flagged is not true
      and not exists (
        select 1 from public.image_asset_links l
        left join public.venues v on l.entity_type in ('venue','venues') and v.id=l.entity_id
        left join public.events e on l.entity_type in ('event','events') and e.id=l.entity_id
        left join public.organizations o on l.entity_type in ('organization','organizations') and o.id=l.entity_id
        where l.asset_id=a.id and (v.safety_gated or e.safety_gated or o.safety_gated
          or l.entity_type in ('user','user_photo','profile','dating_profile'))
      )
    union all
    select m.id,null::text,m.storage_path,m.alt_text->>'en',m.attribution,m.license
    from public.unified_tag_assignments t
    join public.cms_media m on m.id=t.entity_id and t.entity_type='cms_media'
    where t.tag_id=p_tag_id and (p_after is null or m.id>p_after)
      and m.access_level='public' and coalesce(m.storage_bucket,'cms-media')='cms-media'
      and m.mime_type in ('image/jpeg','image/png','image/webp','image/avif','image/gif')
      and not exists (
        select 1 from public.cms_media_attachments l
        left join public.venues v on l.source_table='venues' and v.id=l.source_id
        left join public.events e on l.source_table='events' and e.id=l.source_id
        left join public.organizations o on l.source_table='organizations' and o.id=l.source_id
        where l.media_id=m.id and (v.safety_gated or e.safety_gated or o.safety_gated
          or l.source_table in ('user_photos','profiles','dating_profiles'))
      )
  ) pictures order by pictures.id limit 31;
$$;

revoke all on function api_private.quick_share_pictures(uuid,uuid) from public,anon,authenticated;

create function public.create_media_folder_quick_share(p_tag_slug text,p_hours integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
  tag uuid;
  token text;
  deadline timestamptz;
begin
  if viewer is null or public.has_role_jwt('admin'::public.app_role) is distinct from true then
    raise exception 'Only admins can share media folders' using errcode='42501';
  end if;
  if p_hours is null or p_hours not in (3,24) then
    raise exception 'Choose 3 or 24 hours' using errcode='22023';
  end if;
  select id into tag from public.unified_tags
  where slug=p_tag_slug and status='active' and merged_into_id is null
    and is_sensitive is not true and is_adult is not true;
  if tag is null or not exists (select 1 from api_private.quick_share_pictures(tag,null)) then
    raise exception 'This tag has no publicly shareable pictures' using errcode='22023';
  end if;

  token := replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
  deadline := now()+make_interval(hours=>p_hours);
  delete from public.media_folder_quick_shares where created_by=viewer and expires_at<=now();
  insert into public.media_folder_quick_shares(token_hash,tag_id,created_by,expires_at)
  values (sha256(convert_to(token,'UTF8')),tag,viewer,deadline);
  return jsonb_build_object('token',token,'expires_at',deadline);
end;
$$;

create function public.read_media_folder_quick_share(p_token text,p_after uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'name',t.name,
    'expires_at',s.expires_at
  ) || result.page
  from public.media_folder_quick_shares s
  join public.unified_tags t on t.id=s.tag_id and t.status='active' and t.merged_into_id is null
    and t.is_sensitive is not true and t.is_adult is not true
  cross join lateral (
    with pictures as materialized (select * from api_private.quick_share_pictures(s.tag_id,p_after))
    select jsonb_build_object(
      'pictures',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from (select * from pictures order by id limit 30) p),'[]'::jsonb),
      'has_more',(select count(*)>30 from pictures)
    ) as page
  ) result
  where p_token ~ '^[0-9a-f]{64}$' and s.token_hash=sha256(convert_to(p_token,'UTF8')) and s.expires_at>now();
$$;

revoke all on function public.create_media_folder_quick_share(text,integer) from public,anon,authenticated;
grant execute on function public.create_media_folder_quick_share(text,integer) to authenticated;
revoke all on function public.read_media_folder_quick_share(text,uuid) from public,anon,authenticated;
grant execute on function public.read_media_folder_quick_share(text,uuid) to anon,authenticated;
