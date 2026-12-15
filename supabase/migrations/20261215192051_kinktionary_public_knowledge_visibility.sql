-- Recovered from production schema_migrations; already applied at this version.
-- Kinktionary vocabulary reconciliation; source licence is non-commercial.
-- NOT ONE WORD OF THEIR PROSE IS COPIED OR ADAPTED.
select set_config('app.actor','editorial:kinktionary-knowledge-publication-20261215',true);
alter table public.unified_tags add column if not exists knowledge_published_at timestamptz;
comment on column public.unified_tags.knowledge_published_at is 'Explicit release into the public Knowledge Base, independent of article/SEO readiness. Does not imply human or specialist review.';
;

