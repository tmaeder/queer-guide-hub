-- 54 venues, 5 organizations and 354 news links pointed at cities that had been merged into another row,
-- so they were missing from the page of the real city (Bruges, Pilsen, Ho Chi Minh City, New York, ...).
--
-- 51 of the venues came in with the directory import of 2026-11-18, weeks after those merges; four
-- of the organizations took the city from such venues later. The writers in use today skip merged cities, and the last news link
-- of this kind is from 2026-11-06. The statement that wrote them on 2026-11-18 is no longer recorded.
-- So the rule moves into the database: whoever writes a merged city gets the surviving one.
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
do $trg$
declare t text;
begin
 foreach t in array array['venues','events','organizations','hotels'] loop
  execute format('drop trigger if exists a0_follow_merged_city on public.%I',t);
  execute format('create trigger a0_follow_merged_city before insert or update of city_id on public.%I
   for each row when (new.city_id is not null) execute function api_private.follow_merged_city()',t);
 end loop;
end $trg$;

do $fix$
declare v_merged uuid[];
begin
 perform set_config('app.actor','migration:99991798315678_content_follows_merged_city',true);
 select array_agg(id) into v_merged from public.cities where duplicate_of_id is not null;
 update public.venues v set city_id=c.duplicate_of_id from public.cities c where c.id=v.city_id and c.duplicate_of_id is not null;
 update public.organizations o set city_id=c.duplicate_of_id from public.cities c where c.id=o.city_id and c.duplicate_of_id is not null;

 -- News: an article links each city once, so drop links the survivor already has.
 delete from public.news_article_cities n using public.cities c where c.id=n.city_id and c.duplicate_of_id is not null
  and exists(select 1 from public.news_article_cities m where m.article_id=n.article_id and m.city_id=c.duplicate_of_id);
 delete from public.news_article_cities n using public.cities c,public.news_article_cities m,public.cities d
  where c.id=n.city_id and d.id=m.city_id and m.article_id=n.article_id and c.duplicate_of_id=d.duplicate_of_id and m.id<n.id;
 update public.news_article_cities n set city_id=c.duplicate_of_id from public.cities c where c.id=n.city_id and c.duplicate_of_id is not null;
 -- The commit step adds this array back into the links, so it has to follow as well.
 update public.news_articles a set city_ids=(select array_agg(distinct coalesce(c.duplicate_of_id,u.id))
   from unnest(a.city_ids) u(id) left join public.cities c on c.id=u.id) where a.city_ids && v_merged;

 if exists(select 1 from public.venues where city_id=any(v_merged)) or exists(select 1 from public.organizations where city_id=any(v_merged))
  or exists(select 1 from public.news_article_cities where city_id=any(v_merged)) then raise exception 'content is still filed under a merged city';end if;
end $fix$;
