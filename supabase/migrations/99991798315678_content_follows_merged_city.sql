-- 54 venues, 5 organizations and 354 news links pointed at cities that had been merged into another row,
-- so they were missing from the page of the real city (Bruges, Pilsen, Ho Chi Minh City, New York, ...).
--
-- 51 of the venues came in with the directory import of 2026-11-18, weeks after those merges; four
-- of the organizations took the city from such venues later. The writers in use today skip merged cities, and the last news link
-- of this kind is from 2026-11-06. The statement that wrote them on 2026-11-18 is no longer recorded.
-- The rows are repaired in 99991798315930. The rule moves into the database: whoever writes a merged city gets the surviving one.
--
-- The one exception is moving a row from the survivor back to the merged city: only unmerge_cities does that.
create or replace function api_private.follow_merged_city() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v_keep uuid;
begin
 select duplicate_of_id into v_keep from public.cities where id=new.city_id;
 if v_keep is not null and not (tg_op='UPDATE' and old.city_id is not distinct from v_keep) then new.city_id:=v_keep; end if;
 return new;
end $$;
revoke all on function api_private.follow_merged_city() from public,anon,authenticated;

-- "a0_" runs before the location guards, which then check the real city.
--
-- The first deploy hit a deadlock here (40P01): DROP TRIGGER locks out every reader, on four busy tables
-- in one transaction. CREATE OR REPLACE TRIGGER only holds back writers, all four locks are taken before
-- anything changes, and a failed attempt releases them and tries again.
do $trg$
declare t text;
begin
 for i in 1..20 loop
  begin
   perform set_config('lock_timeout','2s',true);
   foreach t in array array['venues','events','organizations','hotels'] loop
    execute format('lock table public.%I in share row exclusive mode',t);
   end loop;
   foreach t in array array['venues','events','organizations','hotels'] loop
    execute format('create or replace trigger a0_follow_merged_city before insert or update of city_id on public.%I
     for each row when (new.city_id is not null) execute function api_private.follow_merged_city()',t);
   end loop;
   exit;
  exception when lock_not_available or deadlock_detected then
   if i=20 then raise; end if;
   perform pg_sleep(1);
  end;
 end loop;
end $trg$;
