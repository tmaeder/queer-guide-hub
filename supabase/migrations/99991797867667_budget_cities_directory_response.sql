-- Keep the larger cached directory response within its own API time budget.
alter function public.cities_directory() set statement_timeout = '10s';
notify pgrst, 'reload schema';
