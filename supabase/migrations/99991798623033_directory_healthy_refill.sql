-- Allow fast refill only after successful, single-attempt batches with no deferred work.
do $$
declare f regprocedure; src text;
begin
 foreach f in array array['public.job_body_directory_social_initial()'::regprocedure,
   'public.job_body_directory_social_rotation()'::regprocedure] loop
  src:=pg_get_functiondef(f);
  if position('35 seconds' in src)=0 then raise exception 'Unexpected worker gate %',f;end if;
  execute replace(src,'35 seconds','45 seconds');
 end loop;
end $$;
