-- Complete Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- User explicitly requested immediate publication, no drafts, and substantial
-- explanations on every entry. Semantic checks are automated, not human review.
-- Existing RLS, age gates and source requirements remain in force.
set local statement_timeout = '600s';
select set_config('app.actor','editorial:kinktionary-full-publication-20261215',true);

create temp table _kink_alias on commit drop as
select * from jsonb_to_recordset('[{"name":"Crop","slug":"crop","target":"riding-crop"},{"name":"Butt Plug","slug":"butt-plug","target":"anal-plug"},{"name":"MaleDom","slug":"maledom","target":"male-dominance"},{"name":"Abstinent","slug":"abstinent","target":"abstinence"},{"name":"Trans Boy","slug":"trans-boy","target":"trans-man"},{"name":"Trans Girl","slug":"trans-girl","target":"trans-woman"},{"name":"Klinefelter Spectrum","slug":"klinefelter-spectrum","target":"klinefelter-syndrome"},{"name":"Acrotomophillia","slug":"acrotomophillia","target":"acrotomophilia"},{"name":"High Heel Fetish","slug":"high-heel-fetish","target":"high-heels-fetish"},{"name":"Ass to Mouth (ATM)","slug":"ass-to-mouth-atm","target":"ass-to-mouth"},{"name":"Mindfuck","slug":"mindfuck","target":"mind-fucks"},{"name":"Puppet Master","slug":"puppet-master","target":"puppeteer"},{"name":"Chub","slug":"chub","target":"chubs"},{"name":"Genderfluid","slug":"genderfluid","target":"gender-fluid"},{"name":"Gloryhole","slug":"gloryhole","target":"glory-hole"},{"name":"Obsessive Compulsive Disorder","slug":"obsessive-compulsive-disorder","target":"obsessive-compulsive-disorder-ocd"},{"name":"Human Papilloma Virus (HPV)","slug":"human-papilloma-virus-hpv","target":"human-papillomavirus-hpv"},{"name":"Yeast Infections","slug":"yeast-infections","target":"yeast-infection"},{"name":"Spit Roasting","slug":"spit-roasting","target":"spit-roast"},{"name":"FMF Threesome","slug":"fmf-threesome","target":"fmf-threesomes"},{"name":"MMF Threesome","slug":"mmf-threesome","target":"mmf-threesomes"}]'::jsonb) as x(name text,slug text,target text);
do $guard$ begin
 if exists(select 1 from _kink_alias n left join public.unified_tags t on t.slug=n.target and t.status='active' where t.id is null)
 then raise exception 'Alias target unavailable';end if;
end $guard$;
insert into public.tag_aliases(canonical_tag_id,alias_name,alias_slug,alias_type,review_status)
select t.id,n.name,n.slug,'synonym','approved' from _kink_alias n join public.unified_tags t on t.slug=n.target
on conflict(alias_slug) do update set canonical_tag_id=excluded.canonical_tag_id,alias_name=excluded.alias_name,review_status='approved';
update public.tag_aliases a set review_status='approved' from _kink_alias n,public.unified_tags t
where a.alias_slug=n.slug and t.slug=n.target and a.canonical_tag_id=t.id;
-- Cached snapshots can contain explicit IDs while their sequence still starts at 1.
do $sequence$
declare sequence_name regclass; last_id bigint; highest_id bigint; sequence_called boolean;
begin
 select pg_get_serial_sequence('public.tag_slug_redirects','id')::regclass into sequence_name;
 if sequence_name is not null then
  lock table public.tag_slug_redirects in share row exclusive mode;
  execute format('select last_value,is_called from %s',sequence_name) into last_id,sequence_called;
  select max(id) into highest_id from public.tag_slug_redirects;
  if highest_id is not null and (highest_id>last_id or (highest_id=last_id and not sequence_called)) then
   perform setval(sequence_name,highest_id,true);
  end if;
 end if;
end $sequence$;

insert into public.tag_slug_redirects(old_slug,new_slug,tag_id)
select n.slug,n.target,t.id from _kink_alias n join public.unified_tags t on t.slug=n.target
where n.slug<>n.target and not exists(select 1 from public.unified_tags d where d.slug=n.slug and d.status='active')
on conflict(old_slug) do update set new_slug=excluded.new_slug,tag_id=excluded.tag_id;
