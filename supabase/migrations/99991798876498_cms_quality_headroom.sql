select cron.alter_job(jobid,schedule:='3 seconds') from cron.job where jobname='cms_saved_quality';
