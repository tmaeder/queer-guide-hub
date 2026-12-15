-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215182429 with no repo file — the signature of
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
-- Kinktionary vocabulary only; non-commercial source licence.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
-- Publication explicitly requested by the user on 2026-12-15.
select set_config('app.actor', 'editorial:kinktionary-user-approved-publication', true);

insert into public.unified_tags(name,slug,description,short_description,long_description,
 category_id,category,entity_kind,status,is_adult,is_sensitive,verification_status,
 human_reviewed,publication_role,prose_reviewed_at,seo_indexable,
 source_review_status,source_review_note,ontology_review_status,localisation_review_status)
select x.name,x.slug,x.descr,x.descr,x.body,c.id,c.name,'concept','active',x.adult,x.adult,
 'reviewed',false,'utility',now(),false,x.source_state,
 'Original editorial text; vocabulary checked. Public release explicitly authorised by user; no human prose review asserted.',
 'none_applicable','deferred'
from (values
 ('Aftercare Buddy','aftercare-buddy','A person who agrees to provide companionship or care after a scene, whether or not they took part in it.',
  'An aftercare buddy provides the support arranged for after a kink scene. They may be a friend or another trusted adult rather than a sexual partner; the role does not imply participation in the scene itself.',
  'bdsm-power-exchange',true,'general_reference'),
 ('Trauma-Informed Consensual Kink (TICK)','trauma-informed-consensual-kink-tick',
  'An approach to kink consent that considers how past trauma can affect needs, reactions and boundaries.',
  'TICK brings a trauma-informed perspective to negotiation and care. It does not assume that every kink interest comes from trauma or that a partner can provide clinical treatment.',
  'consent-negotiation',false,'complete'),
 ('Moirail','moirail','A partner in a close, emotionally balancing bond named after the pale relationship quadrant in Homestuck.',
  'The fictional term has also been adopted as a personal relationship label. It emphasises mutual emotional support and should not automatically be translated as a sexual partnership or as ordinary friendship.',
  'relationship-structures',false,'complete')
) x(name,slug,descr,body,cat,adult,source_state)
join public.tag_categories c on c.slug=x.cat
on conflict(slug) do nothing;

update public.unified_tags set
 description='A body or identity descriptor for actual, desired or fictional sex characteristics outside typical male and female arrangements.',
 short_description='A body or identity descriptor for actual, desired or fictional sex characteristics outside typical male and female arrangements.',
 long_description='Altersex is used especially for fictional body designs and by some people describing their desired or acquired sex characteristics. It is not a synonym for being born intersex, and the term does not by itself specify a gender identity.',
 description_i18n='{}'::jsonb,status='active',deprecated_at=null,deprecation_reason=null,
 verification_status='reviewed',human_reviewed=false,prose_reviewed_at=now(),
 publication_role='utility',seo_indexable=false,source_review_status='complete',
 source_review_note='Meaning corrected against Queer Lexikon; public release requested by user. No human prose review asserted.',
 ontology_review_status='none_applicable',localisation_review_status='deferred',
 restoration_review_required=false,updated_at=now()
where slug='altersex';

insert into public.tag_category_assignments(tag_id,category_id,is_primary)
select t.id,t.category_id,true from public.unified_tags t
where t.slug in ('aftercare-buddy','trauma-informed-consensual-kink-tick','moirail','altersex')
 and not exists(select 1 from public.tag_category_assignments a where a.tag_id=t.id and a.is_primary)
on conflict(tag_id,category_id) do update set is_primary=true;

insert into public.tag_sources(tag_id,source_type,source_url,claim_summary,verified_at,is_public)
select t.id,'editorial:reference-check',x.url,
 'Original definition checked against this independent reference; publication authorised by user, without asserting human review.',now(),false
from (values
 ('trauma-informed-consensual-kink-tick','https://adultblisserotica.com.au/blog/consent-models-in-kink-part-1'),
 ('moirail','https://www.homestuck.com/story/2401'),
 ('altersex','https://queer-lexikon.net/2024/07/25/kummerkastenantwort-4-935-was-bedeutet-altersex/')
) x(slug,url) join public.unified_tags t on t.slug=x.slug
where not exists(select 1 from public.tag_sources s where s.tag_id=t.id and s.source_url=x.url);

do $check$ begin
 if (select count(*) from public.unified_tags where slug in
  ('aftercare-buddy','trauma-informed-consensual-kink-tick','moirail','altersex')
  and status='active' and verification_status='reviewed' and description is not null) <> 4
 then raise exception 'Kinktionary example publication incomplete';end if;
end $check$;
;

