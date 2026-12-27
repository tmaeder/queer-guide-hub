-- The organisation editor saves its locations through cms_organisation_patch(),
-- which writes an allowlist of columns and silently drops everything else. The
-- venue registry gained fields after that list was written, so an editor saw
-- "Saved" while street, house number, opening and closing dates, audience,
-- languages and social links stayed as they were. Organisations lost
-- eligibility and cost the same way.
--
-- organisationUnification.test.ts compares both lists with the registry, so a
-- new editable field without its column here fails there.
set local lock_timeout = '5s';

do $patch$
declare r record; v_def text;
begin
  for r in select * from (values
    ('public.cms_organisation_patch(text,uuid,jsonb)',
     $a$'logo_url','cover_image_url','images','status','founded_at','dissolved_at','is_defunct'];$a$,
     $b$'logo_url','cover_image_url','images','status','founded_at','dissolved_at','is_defunct',
      'eligibility','cost'];$b$),
    ('public.cms_organisation_patch(text,uuid,jsonb)',
     $a$'verified','star_rating','closed_at','review_status'];$a$,
     $b$'verified','star_rating','closed_at','review_status',
      'street','house_number','address_extra','social_links','audience','languages',
      'closure_status','opened_on','opened_on_precision','closed_on','closed_on_precision','closure_source'];$b$),
    -- A cleared date, precision or address part arrives as '' and means "none".
    ('api_private.cms_organisation_save(uuid,jsonb,jsonb,timestamptz)',
     $a$where key in ('closed_at', 'city_id', 'country_id', 'queer_village_id', 'accommodation_type') and value$a$,
     $b$where key in ('closed_at', 'city_id', 'country_id', 'queer_village_id', 'accommodation_type',
        'street', 'house_number', 'address_extra', 'closure_status', 'opened_on', 'opened_on_precision',
        'closed_on', 'closed_on_precision', 'closure_source') and value$b$)
  ) x(fn, a, b) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if position(r.b in v_def) > 0 then continue; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
    if (length(v_def) - length(replace(v_def, r.a, ''))) / length(r.a) <> 1 then
      raise exception 'anchor not found exactly once in %', r.fn;
    end if;
    execute replace(v_def, r.a, r.b);
  end loop;
end $patch$;
