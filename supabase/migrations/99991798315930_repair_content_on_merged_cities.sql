-- Moves the content described in 99991798315678 to the surviving city. A separate file, so that the
-- trigger locks are released before these updates start.
do $fix$
declare v_merged uuid[];
begin
 perform set_config('app.actor','migration:99991798315930_repair_content_on_merged_cities',true);
 select array_agg(id) into v_merged from public.cities where duplicate_of_id is not null;
 for i in 1..10 loop
  begin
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
   exit;
  exception when lock_not_available or deadlock_detected then
   if i=10 then raise; end if;
   perform pg_sleep(1);
  end;
 end loop;

 if exists(select 1 from public.venues where city_id=any(v_merged)) or exists(select 1 from public.organizations where city_id=any(v_merged))
  or exists(select 1 from public.news_article_cities where city_id=any(v_merged)) then raise exception 'content is still filed under a merged city';end if;
end $fix$;
