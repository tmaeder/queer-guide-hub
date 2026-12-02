-- R2 assets use source_url; only Supabase-backed assets have a storage_path.
alter table public.cms_media alter column storage_path drop not null;
alter table public.cms_media add constraint cms_media_storage_location_check
  check (storage_path is not null or
    (storage_bucket = 'r2' and source_url is not null and source_url like 'https://img.queer.guide/%'));
