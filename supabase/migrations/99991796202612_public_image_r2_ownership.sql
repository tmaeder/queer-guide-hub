create table public.public_image_uploads_r2 (
  url text primary key check (url like 'https://img.queer.guide/%'),
  owner_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index public_image_uploads_r2_owner_idx on public.public_image_uploads_r2(owner_id);
alter table public.public_image_uploads_r2 enable row level security;
revoke all on public.public_image_uploads_r2 from anon, authenticated;
grant all on public.public_image_uploads_r2 to service_role;
comment on table public.public_image_uploads_r2 is 'Service-only ownership for public R2 uploads; purge bytes before removing ownership or accounts.';
