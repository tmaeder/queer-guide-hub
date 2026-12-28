-- A merchant's own explicit category is a protection signal.
--
-- Measured 2026-12-28: the 28 active salzgeber.shop titles in the shop's
-- "Gay Hardcore" category (product URLs under /gay-hardcore/) were all sfw,
-- six with a description. Their department is Film/Books, so neither the text
-- classifier nor the department rule ever raised them. The shop's category
-- path is the signal: a product the merchant itself files as hardcore gets
-- content_rating_floor >= the registered rating.
--
-- Raise only, never lower: an existing stricter floor stays, and
-- content_rating_override (staff) still wins in the rating trigger. The new
-- trigger is named zzzx_ so it runs before zzzz_marketplace_content_rating,
-- which turns the floor into content_rating. Ordinary queer books and films
-- from the same shop are untouched: only the registered path matches.
create table if not exists public.marketplace_merchant_rating_categories (
  merchant_domain text not null,
  path_prefix     text not null,
  min_rating      text not null check (min_rating in ('suggestive','adult','explicit')),
  reason          text not null,
  primary key (merchant_domain, path_prefix)
);
alter table public.marketplace_merchant_rating_categories enable row level security;
revoke all on public.marketplace_merchant_rating_categories from anon, authenticated;

insert into public.marketplace_merchant_rating_categories (merchant_domain, path_prefix, min_rating, reason) values
  ('salzgeber.shop', '/gay-hardcore/', 'explicit', 'merchant category "Gay Hardcore" (salzgeber.shop/65-gay-hardcore)')
on conflict (merchant_domain, path_prefix) do update set min_rating = excluded.min_rating, reason = excluded.reason;

create or replace function public.marketplace_merchant_category_rating(p_url text)
returns text
language sql stable
set search_path = ''
as $$
  select c.min_rating
  from public.marketplace_merchant_rating_categories c
  where public.url_host(p_url) = c.merchant_domain
    and public.url_path(p_url) like c.path_prefix || '%'
  order by array_position(array['sfw','suggestive','adult','explicit'], c.min_rating) desc
  limit 1
$$;

create or replace function public.marketplace_merchant_category_floor_trg()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_min text := public.marketplace_merchant_category_rating(new.external_url);
  v_ladder text[] := array['sfw','suggestive','adult','explicit'];
begin
  if v_min is not null
     and coalesce(array_position(v_ladder, new.content_rating_floor), 0) < array_position(v_ladder, v_min) then
    new.content_rating_floor := v_min;
  end if;
  return new;
end
$$;

drop trigger if exists zzzx_marketplace_merchant_category_floor on public.marketplace_listings;
create trigger zzzx_marketplace_merchant_category_floor
  before insert or update on public.marketplace_listings
  for each row execute function public.marketplace_merchant_category_floor_trg();

-- The listings already stored. Writing the floor names content_rating_floor,
-- so the search document (gated on the rating) is rebuilt too.
update public.marketplace_listings l
   set content_rating_floor = public.marketplace_merchant_category_rating(l.external_url)
 where l.duplicate_of_id is null
   and public.marketplace_merchant_category_rating(l.external_url) is not null
   and coalesce(array_position(array['sfw','suggestive','adult','explicit'], l.content_rating_floor), 0)
     < array_position(array['sfw','suggestive','adult','explicit'],
                      public.marketplace_merchant_category_rating(l.external_url));

do $verify$
declare v_n int; v_ok int;
begin
  -- P1: nothing the merchant files as hardcore is below its registered rating.
  select count(*) into v_n from public.marketplace_listings l
   where l.duplicate_of_id is null
     and public.marketplace_merchant_category_rating(l.external_url) is not null
     and array_position(array['sfw','suggestive','adult','explicit'], l.content_rating)
       < array_position(array['sfw','suggestive','adult','explicit'],
                        public.marketplace_merchant_category_rating(l.external_url));
  if v_n <> 0 then raise exception 'P1 failed: % listings rated below their merchant category', v_n; end if;
  -- P2: an ordinary product of the same shop is not matched.
  if public.marketplace_merchant_category_rating('https://salzgeber.shop/film/123-ein-film.html') is not null then
    raise exception 'P2 failed: an ordinary salzgeber film is matched';
  end if;
  -- P3: the rule is not vacuous.
  if public.marketplace_merchant_category_rating('https://salzgeber.shop/gay-hardcore/10-x.html') is distinct from 'explicit' then
    raise exception 'P3 failed: a hardcore product is not matched';
  end if;
end
$verify$;
