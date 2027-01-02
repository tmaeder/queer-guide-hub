-- A temporary throttle must never trigger the quota fallback or change operator holds.
create table api_private.cms_quality_cooldown (
 singleton boolean primary key default true check(singleton),
 resume_at timestamptz not null
);
revoke all on api_private.cms_quality_cooldown from public,anon,authenticated;

create function public.cool_down_cms_quality()
returns void language sql security definer set search_path='' as $$
 insert into api_private.cms_quality_cooldown(resume_at) values(now()+interval '90 seconds')
 on conflict(singleton) do update set resume_at=greatest(cms_quality_cooldown.resume_at,excluded.resume_at);
$$;
revoke all on function public.cool_down_cms_quality() from public,anon,authenticated;
grant execute on function public.cool_down_cms_quality() to service_role;

create or replace function api_private.run_cms_quality()
returns void language plpgsql security definer set search_path='' as $$
declare job record; base text; secret text;
begin
 if exists(select from api_private.cms_quality_cooldown where resume_at>now())
    or exists(select from public.api_circuit_breakers where api_name='llm.nvidia' and state='open' and open_until>now())
 then return; end if;

 -- Preview only. The router atomically charges the slot. Leave four for other jobs.
 if not exists(
  select from public.llm_provider_rate where provider_key='nvidia'
   and least(burst,tokens+extract(epoch from (now()-last_refill))*rpm_cap/60.0)>=5
 ) then return; end if;

 select source_table,source_id,version,attempts into job from public.cms_quality
 where due_at<=now() order by due_at limit 1 for update skip locked;
 if not found then return; end if;
 update public.cms_quality set attempts=attempts+1,due_at=case when attempts<3 then now()+interval '5 minutes' end
 where source_table=job.source_table and source_id=job.source_id;
 if job.attempts>=3 then return; end if;

 select decrypted_secret into base from vault.decrypted_secrets where name='supabase_url';
 select decrypted_secret into secret from vault.decrypted_secrets where name='internal_invoke_secret';
 if base is null or secret is null then raise exception 'Missing internal credentials'; end if;
 perform net.http_post(url:=rtrim(base,'/')||'/functions/v1/cms-ai',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',secret),
  body:=jsonb_build_object('op','quality_review','content_type',job.source_table,'record_id',job.source_id,'version',job.version),
  timeout_milliseconds:=145000);
end $$;

select cron.alter_job(jobid,schedule:='2 seconds') from cron.job where jobname='cms_saved_quality';
