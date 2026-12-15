-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215195735 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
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
insert into public.tag_slug_redirects(old_slug,new_slug,tag_id)
select n.slug,n.target,t.id from _kink_alias n join public.unified_tags t on t.slug=n.target
where n.slug<>n.target and not exists(select 1 from public.unified_tags d where d.slug=n.slug and d.status='active')
on conflict(old_slug) do update set new_slug=excluded.new_slug,tag_id=excluded.tag_id;
;
