-- Allow the internal worker to claim its bounded batch during database load.
alter function public.claim_jev_review_jobs(integer) set statement_timeout = '20s';

notify pgrst, 'reload schema';
