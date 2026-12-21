create table api_private.catalogue_news_publisher_transcripts (
  news_id uuid primary key references public.news_articles(id) on delete cascade,
  source_url text not null check (source_url ~ '^https://[^[:space:]]+$'),
  transcript text not null check (char_length(btrim(transcript)) between 200 and 500000),
  verified_at timestamptz not null default now()
);
alter table api_private.catalogue_news_publisher_transcripts enable row level security;
revoke all on api_private.catalogue_news_publisher_transcripts from public, anon, authenticated;

create or replace view api_private.catalogue_news_tag_documents as
select 'news'::text as content_type,n.id as entity_id,n.title,n.slug,
  concat_ws(E'\n\n',n.excerpt,n.content,
    api_private.catalogue_tag_translations(n.title_i18n),
    api_private.catalogue_tag_translations(n.description_i18n),
    t.transcript) as body,
  to_jsonb(coalesce(n.tags,'{}'::text[]))||jsonb_build_array(n.category_canonical) as labels
from public.news_articles n
left join api_private.catalogue_news_publisher_transcripts t
  on t.news_id=n.id and n.media_type='podcast'
where n.published_at<=now() and n.archived_at is null and n.duplicate_of_id is null;
