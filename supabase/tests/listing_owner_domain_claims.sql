-- Checks for the listing_owner_domain_claims migration. Run by supabase/tests/isolated/run_listing_owner_management.py.

do $$
declare r record;
begin
  for r in select * from (values
    ('info@barxy.ch',         'https://www.barxy.ch/',          true,  'same domain, www stripped'),
    ('INFO@BarXY.ch',         'barxy.ch',                       true,  'case and missing scheme'),
    ('info@barxy.ch',         'https://shop.barxy.ch/de?a=1',   true,  'website on a subdomain'),
    ('team@mail.barxy.ch',    'https://barxy.ch',               true,  'email on a subdomain'),
    ('info@barxy.ch',         'https://barxy.com',              false, 'different TLD'),
    ('info@notbarxy.ch',      'https://barxy.ch',               false, 'suffix without a dot'),
    ('someone@gmail.com',     'https://gmail.com',              false, 'freemail never matches'),
    ('info@barxy.ch',         null,                             false, 'no website'),
    ('info@barxy.ch',         '',                               false, 'blank website'),
    ('not-an-email',          'https://barxy.ch',               false, 'no @'),
    ('info@barxy.ch',         'https://user@barxy.ch:8080/x',   true,  'userinfo and port stripped')
  ) as t(email, website, expected, label) loop
    if public.listing_claim_domain_matches(r.email, r.website) is distinct from r.expected then
      raise exception 'listing_claim_domain_matches(%, %) should be % (%)', r.email, r.website, r.expected, r.label;
    end if;
  end loop;
  if public.listing_claim_website_host('https://WWW.Example.org/path') <> 'example.org' then
    raise exception 'listing_claim_website_host did not normalise';
  end if;
end;
$$;
