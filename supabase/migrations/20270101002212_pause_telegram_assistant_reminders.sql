-- The household Calendar and weekly infographic use separate cron jobs.
select cron.alter_job(job_id := jobid, active := false)
from cron.job
where jobname = 'atlas-pa-reminders' and active;
