-- Each Lavender Atlas commit call processes one row. Its event-source triggers
-- can outlast the service role's default statement timeout under load.
alter function public.commit_lavenderatlas_batch(uuid, text, integer)
  set statement_timeout = '20s';

notify pgrst, 'reload schema';
