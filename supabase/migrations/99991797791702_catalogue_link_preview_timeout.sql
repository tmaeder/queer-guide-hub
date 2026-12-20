-- A popular tag can have thousands of links. Its preview rechecks current
-- publication and copy before returning the bounded result.
alter function public.get_catalogue_knowledge_links(uuid,integer)
  set statement_timeout to '8s';

notify pgrst, 'reload schema';
