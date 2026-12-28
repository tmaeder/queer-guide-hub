import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(resolve(process.cwd(), 'supabase/migrations', file), 'utf8');
const listingGuard = read('99991797690238_listing_source_url_guard.sql');
const merchantGuard = read('99991798455329_marketplace_merchant_category_floor.sql');
const permission = read('99991798467700_marketplace_merchant_floor_trigger_permission.sql');

it('allows authenticated staff price changes without exposing merchant registry or weakening category floors', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;create role authenticated;create role service_role;
      create schema auth;create schema api_private;
      create type public.app_role as enum ('admin','moderator','editor');
      create function auth.uid() returns uuid language sql stable as
       $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
      create function public.is_admin(uuid) returns boolean language sql stable as
       $$select $1='00000000-0000-0000-0000-000000000001'::uuid$$;
      create function public.has_role(uuid,public.app_role) returns boolean language sql stable as $$select false$$;
      create function api_private.has_role_jwt(public.app_role) returns boolean language sql stable as
       $$select $1='admin' and public.is_admin(auth.uid())$$;
      grant usage on schema auth,api_private to authenticated,anon;
      create table public.marketplace_listings(
       id uuid primary key,created_by uuid,external_url text,price numeric,
       content_rating_floor text default 'sfw',content_rating text generated always as(content_rating_floor) stored,
       duplicate_of_id uuid);
      alter table public.marketplace_listings enable row level security;
      grant select,insert,update on public.marketplace_listings to authenticated;
      create policy "Marketplace fixture select" on public.marketplace_listings for select using (true);
      -- The production UPDATE and INSERT predicates; identity/JWT helpers are
      -- isolated fixtures above, not privileged grants for the registry.
      create policy "Marketplace listings insert" on public.marketplace_listings for insert to authenticated
       with check (((select (select auth.uid() as uid) as uid)=created_by) or api_private.has_role_jwt('admin'::app_role));
      create policy "Marketplace listings update" on public.marketplace_listings for update
       using (((select (select auth.uid() as uid) as uid)=created_by) or api_private.has_role_jwt('admin'::app_role));
      create policy "listing_owner_rpc_updates_only" on public.marketplace_listings for update to authenticated
       using ((select is_admin(auth.uid())) or (select has_role(auth.uid(),'moderator'::app_role)) or (select has_role(auth.uid(),'editor'::app_role)) or false)
       with check ((select is_admin(auth.uid())) or (select has_role(auth.uid(),'moderator'::app_role)) or (select has_role(auth.uid(),'editor'::app_role)) or false);
      insert into marketplace_listings(id,created_by,external_url,price) values
       ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000002',
        'https://tomboyx.com/products/example',91.80),
       ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000002',
        'https://salzgeber.shop/gay-hardcore/10-x.html',12),
       ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000002',
        'https://salzgeber.shop/film/123-ein-film.html',10);
    `);
    await db.exec(
      listingGuard.match(/create or replace function public\.url_host[\s\S]*?\$\$;/)![0],
    );
    await db.exec(
      listingGuard.match(/create or replace function public\.url_path[\s\S]*?\$\$;/)![0],
    );
    await db.exec(merchantGuard);
    await db.exec(`
      grant select on public.marketplace_merchant_rating_categories to service_role;
      grant execute on function public.marketplace_merchant_category_rating(text),
       public.marketplace_merchant_category_floor_trg() to service_role;
      set role authenticated;
      select set_config('fixture.uid','00000000-0000-0000-0000-000000000001',false);
      do $$begin
       begin
        update marketplace_listings set price=109 where id='00000000-0000-0000-0000-000000000010';
        raise exception 'Expected pre-fix permission error';
       exception when insufficient_privilege then
        assert sqlerrm like '%marketplace_merchant_rating_categories%',sqlerrm;
       end;
       assert (select price=91.80 from marketplace_listings where id='00000000-0000-0000-0000-000000000010');
      end$$;
      reset role;
    `);
    await db.exec(permission);
    await db.exec(permission); // retry-safe
    await db.exec(`
      set role authenticated;
      do $checks$
      declare n int;
      begin
       update marketplace_listings set price=109 where id='00000000-0000-0000-0000-000000000010';
       get diagnostics n=row_count;
       assert n=1,'Authenticated admin cannot edit another creator listing price';
       assert (select price=109 and content_rating_floor='sfw' from marketplace_listings where id='00000000-0000-0000-0000-000000000010');
       update marketplace_listings set price=13 where id='00000000-0000-0000-0000-000000000011';
       assert (select price=13 and content_rating='explicit' from marketplace_listings where id='00000000-0000-0000-0000-000000000011');
       update marketplace_listings set external_url='https://salzgeber.shop/gay-hardcore/another',content_rating_floor='sfw'
        where id='00000000-0000-0000-0000-000000000012';
       assert (select content_rating='explicit' from marketplace_listings where id='00000000-0000-0000-0000-000000000012');
       insert into marketplace_listings(id,created_by,external_url,price) values
        ('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000001','https://salzgeber.shop.evil/gay-hardcore/10-x.html',10),
        ('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000001','https://salzgeber.shop/gay-hardcore/10-x.html',10);
       assert (select content_rating='sfw' from marketplace_listings where id='00000000-0000-0000-0000-000000000013');
       assert (select content_rating='explicit' from marketplace_listings where id='00000000-0000-0000-0000-000000000014');

       begin perform * from public.marketplace_merchant_rating_categories;
        raise exception 'Direct registry read allowed';exception when insufficient_privilege then null;end;
       begin perform public.marketplace_merchant_category_rating('https://salzgeber.shop/gay-hardcore/10-x.html');
        raise exception 'Direct helper exposed';exception when insufficient_privilege then null;end;
       create temp table malicious(external_url text,content_rating_floor text);
       begin
        create trigger malicious_trigger before insert on malicious for each row
         execute function public.marketplace_merchant_category_floor_trg();
        raise exception 'Untrusted caller can attach privileged trigger';
       exception when insufficient_privilege then null;end;
       -- An unrelated authenticated user must not acquire editor privileges.
       perform set_config('fixture.uid','00000000-0000-0000-0000-000000000003',false);
       update marketplace_listings set price=1 where id='00000000-0000-0000-0000-000000000010';
       get diagnostics n=row_count;
       assert n=0,'RLS was bypassed';
       assert (select price=109 from marketplace_listings where id='00000000-0000-0000-0000-000000000010');
      end $checks$;
      reset role;
      set role anon;
      do $$begin
       begin perform * from public.marketplace_merchant_rating_categories;
        raise exception 'Anonymous registry read allowed';exception when insufficient_privilege then null;end;
       begin perform public.marketplace_merchant_category_rating('https://salzgeber.shop/gay-hardcore/10-x.html');
        raise exception 'Anonymous lookup allowed';exception when insufficient_privilege then null;end;
      end$$;
      reset role;
    `);
    const result = (
      await db.query<{ owner_only: boolean; lookup_invoker: boolean; service_role_read: boolean }>(`
      select prosecdef and proconfig @> array['search_path=""'] owner_only,
       not (select prosecdef from pg_proc where oid='public.marketplace_merchant_category_rating(text)'::regprocedure) lookup_invoker,
       has_table_privilege('service_role','public.marketplace_merchant_rating_categories','select') service_role_read
      from pg_proc where oid='public.marketplace_merchant_category_floor_trg()'::regprocedure
    `)
    ).rows[0];
    expect(result).toEqual({ owner_only: true, lookup_invoker: true, service_role_read: true });
  } finally {
    await db.close();
  }
});
