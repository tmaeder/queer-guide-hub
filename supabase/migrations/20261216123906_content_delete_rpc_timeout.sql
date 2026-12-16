-- Measured production usage checks: unused Country ~36s; unused Tag ~16s.
-- Keep dependency checks intact and scope the longer REST deadline to staff lifecycle RPCs.
alter function public.delete_entity(text,uuid,text) set statement_timeout='60s';
alter function public.admin_delete_tag(uuid,text) set statement_timeout='60s';
alter function public.restore_deleted_entity(bigint) set statement_timeout='60s';
notify pgrst, 'reload schema';
notify pgrst, 'reload config';
