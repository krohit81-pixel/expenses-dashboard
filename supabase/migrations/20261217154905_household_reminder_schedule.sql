-- Use the existing Supabase reminder scheduler and derive a credential
-- scoped to Calendar dispatch from the secret already configured for Atlas.
create or replace function finance.kick_calendar_reminders(cadence text)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  bearer text;
begin
  if cadence is null or cadence not in ('hourly', 'daily') then
    raise exception 'Invalid Calendar reminder cadence';
  end if;

  if cadence = 'daily' then
    delete from cron.job_run_details
      where jobid in (select jobid from cron.job where jobname in
        ('atlas-calendar-reminders-hourly', 'atlas-calendar-reminders-daily'))
        and end_time < pg_catalog.now() - interval '7 days';
  end if;

  select decrypted_secret into bearer from vault.decrypted_secrets
    where name = 'atlas_pa_reminder_cron_secret';
  if bearer is null or bearer = '' then
    raise exception 'Atlas Calendar dispatcher credential missing';
  end if;

  return net.http_post(
    url := 'https://www.atlas-rk.in/api/cron/calendar-reminders?cadence=' || cadence,
    headers := pg_catalog.jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || pg_catalog.encode(extensions.hmac(
        pg_catalog.convert_to('atlas-calendar-reminders', 'UTF8'),
        pg_catalog.convert_to(bearer, 'UTF8'),
        'sha256'
      ), 'hex')
    ),
    timeout_milliseconds := 65000
  );
end;
$$;

revoke all on function finance.kick_calendar_reminders(text)
  from public, anon, authenticated, service_role;

select cron.schedule('atlas-calendar-reminders-hourly', '*/5 * * * *',
  $$select finance.kick_calendar_reminders('hourly')$$);
select cron.schedule('atlas-calendar-reminders-daily', '2 */4 * * *',
  $$select finance.kick_calendar_reminders('daily')$$);
