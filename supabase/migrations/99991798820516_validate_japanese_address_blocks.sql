-- Validate outside the DDL transaction so normal writes can continue.
alter table public.venues validate constraint venues_address_parts_check;
alter table public.organizations validate constraint organizations_address_parts_check;
