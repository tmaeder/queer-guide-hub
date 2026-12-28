-- Organization cover review: an origin statement is not a reuse licence.
-- Preserve all existing proposals/assets. Do not publish or reject them here.
-- The pre-mirror worker no longer creates website-derived proposals without
-- actual rights verification; this guards the legacy approval entry point.
do $patch$
declare
  v_src text := pg_get_functiondef('public._apply_review_value(public.review_field_registry, uuid, jsonb)'::regprocedure);
  v_anchor text := $anchor$    update public.organizations set cover_image_url = v_val->>'url' where id = p_entity_id;$anchor$;
  v_guard text := $guard$
    -- The website tier carries no verified rights receipt. Editing a free-text
    -- licence label in a website-origin proposal does not verify permission.
    -- A licensed replacement must be registered and reviewed using its actual
    -- rights-granting source, not the website-origin placeholder.
    if v_val->>'source' = 'venue_website'
       or lower(btrim(coalesce(v_val->>'license', ''))) in
         ('photo from the organisation''s website', 'photo from the organization''s website', 'photo from the venue''s website')
       or exists (
         select 1 from public.image_assets a
         where a.id::text = v_val->>'asset_id'
           and (
             a.source = 'venue_website'
             or lower(btrim(coalesce(a.license, ''))) in
               ('photo from the organisation''s website', 'photo from the organization''s website', 'photo from the venue''s website')
           )
       ) then
      raise exception 'Organization cover reuse permission is unverified; record the licence and source evidence before approval'
        using errcode = '22023';
    end if;

$guard$;
begin
  if position('Organization cover reuse permission is unverified' in v_src) > 0 then
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception '_apply_review_value: org_cover anchor not found exactly once';
  end if;
  execute replace(v_src, v_anchor, v_guard || v_anchor);
end
$patch$;
