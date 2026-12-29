-- The nightly marketplace duplicate check merged every pair of offers from one
-- shop whose titles match, also when the shop sells them on two product pages at
-- two prices: a hardback and a paperback, or two different body suits under one
-- name. 30 of the 58 marketplace merges in December joined offers at different prices.
--
-- Two offers now stay apart when the currency is the same, the price differs and
-- the product pages differ. All three are needed: one product page at two prices
-- is one product whose price changed, and still merges. A missing price or link,
-- or two currencies, says nothing and changes nothing.
--
-- No listing is written and no automation is switched on.

set local lock_timeout = '10s';

create or replace function api_private.marketplace_offers_differ(
  p_price_a numeric, p_currency_a text, p_url_a text,
  p_price_b numeric, p_currency_b text, p_url_b text
)
returns boolean
language sql
immutable
parallel safe
set search_path to ''
as $function$
  select coalesce(
    upper(btrim(p_currency_a)) = upper(btrim(p_currency_b))
    and p_price_a <> p_price_b
    and api_private.marketplace_url_key(p_url_a) <> api_private.marketplace_url_key(p_url_b),
    false)
$function$;

revoke all on function api_private.marketplace_offers_differ(numeric, text, text, numeric, text, text)
  from public, anon, authenticated;

do $patch$
declare
  r record;
  v_src text;
begin
  for r in
    select * from (values
      -- nightly check: carry price and page, and drop the pair
      (1, 'api_private.run_dedup_truth_sweep(text,text,integer)', 1,
       $a$select id, title, merchant_domain,
             api_private.marketplace_title_key(title) dsp,$a$,
       $a$select id, title, merchant_domain, price, currency, external_url,
             api_private.marketplace_title_key(title) dsp,$a$),
      (2, 'api_private.run_dedup_truth_sweep(text,text,integer)', 1,
       $a$from live a join live b on a.merchant_domain = b.merchant_domain
        and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4$a$,
       $a$from live a join live b on a.merchant_domain = b.merchant_domain
        and a.id < b.id and a.dsp = b.dsp
      where length(a.dsp) >= 4
        and not api_private.marketplace_offers_differ(
          a.price, a.currency, a.external_url, b.price, b.currency, b.external_url)$a$),
      -- the finder behind the admin's duplicate suggestions
      (3, 'api_private.find_marketplace_fuzzy_duplicate_clusters(integer)', 1,
       $a$select id, title, slug, merchant_domain,$a$,
       $a$select id, title, slug, merchant_domain, price, currency, external_url,$a$),
      (4, 'api_private.find_marketplace_fuzzy_duplicate_clusters(integer)', 1,
       $a$where length(a.dsp) >= 4$a$,
       $a$where length(a.dsp) >= 4
    and not api_private.marketplace_offers_differ(
      a.price, a.currency, a.external_url, b.price, b.currency, b.external_url)$a$),
      -- the older check; it is switched off, and must not undo this if it returns
      (5, 'public.run_marketplace_dedup_sweep()', 2,
       $a$select id, keep_id from ranked where rn > 1 limit 2000$a$,
       $a$select x.id, x.keep_id from ranked x
      join public.marketplace_listings d on d.id = x.id
      join public.marketplace_listings k on k.id = x.keep_id
     where x.rn > 1
       and not api_private.marketplace_offers_differ(
         d.price, d.currency, d.external_url, k.price, k.currency, k.external_url)
     limit 2000$a$)
    ) t(n, fn, hits, v_from, v_to) order by n
  loop
    v_src := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_src) - length(replace(v_src, r.v_from, ''))) / length(r.v_from) <> r.hits then
      raise exception '%: anchor % does not occur % time(s)', r.fn, r.n, r.hits;
    end if;
    execute replace(v_src, r.v_from, r.v_to);
  end loop;
end
$patch$;

do $verify$
declare
  r record;
  v_code text;
begin
  if not api_private.marketplace_offers_differ(9.99, 'GBP', 'https://www.shop.example/products/a', 16.99, 'gbp', 'https://shop.example/products/a-1') then
    raise exception 'P1: two pages at two prices are not kept apart';
  end if;
  if api_private.marketplace_offers_differ(9.99, 'GBP', 'https://shop.example/products/a', 16.99, 'GBP', 'https://www.shop.example/en-gb/products/a?variant=1')
     or api_private.marketplace_offers_differ(9.99, 'GBP', 'https://shop.example/products/a', 9.99, 'GBP', 'https://shop.example/products/b')
     or api_private.marketplace_offers_differ(9.99, 'GBP', 'https://shop.example/products/a', 16.99, 'EUR', 'https://shop.example/products/b')
     or api_private.marketplace_offers_differ(null, 'GBP', 'https://shop.example/products/a', 16.99, 'GBP', 'https://shop.example/products/b')
     or api_private.marketplace_offers_differ(9.99, 'GBP', null, 16.99, 'GBP', 'https://shop.example/products/b') then
    raise exception 'P2: a pair without a real price difference is kept apart';
  end if;

  for r in
    select * from (values
      ('api_private.run_dedup_truth_sweep(text,text,integer)', 1),
      ('api_private.find_marketplace_fuzzy_duplicate_clusters(integer)', 1),
      ('public.run_marketplace_dedup_sweep()', 2)) t(fn, hits)
  loop
    v_code := regexp_replace(pg_get_functiondef(r.fn::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
    if (length(v_code) - length(replace(v_code, 'and not api_private.marketplace_offers_differ(', '')))
         / length('and not api_private.marketplace_offers_differ(') <> r.hits then
      raise exception 'P3: % does not compare prices', r.fn;
    end if;
  end loop;

  if has_function_privilege('anon', 'api_private.marketplace_offers_differ(numeric,text,text,numeric,text,text)', 'execute')
     or has_function_privilege('authenticated', 'api_private.marketplace_offers_differ(numeric,text,text,numeric,text,text)', 'execute') then
    raise exception 'P4: marketplace_offers_differ is open to clients';
  end if;

  -- the patched queries run
  perform api_private.find_marketplace_fuzzy_duplicate_clusters(1);
end
$verify$;
