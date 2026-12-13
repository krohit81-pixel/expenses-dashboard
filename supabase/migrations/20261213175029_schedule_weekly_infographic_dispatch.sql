create or replace function finance.kick_weekly_infographic()
returns void language plpgsql set search_path = '' as $$
declare
 endpoint text;
 bearer text;
 local_now timestamp := pg_catalog.now() at time zone 'Asia/Kolkata';
 target_week date;
begin
 if extract(isodow from local_now) = 7 and extract(hour from local_now) >= 17 then
   target_week := local_now::date + 1;
 elsif extract(isodow from local_now) = 1 and extract(hour from local_now) < 3 then
   target_week := local_now::date;
 else return;
 end if;
 if not exists(select 1 from finance.weekly_infographic_deliveries where week_start = target_week and status='pending') then return; end if;
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='atlas_pa_reminder_url';
 select decrypted_secret into bearer from vault.decrypted_secrets where name='atlas_pa_reminder_cron_secret';
 if endpoint is null or bearer is null then return; end if;
 perform net.http_post(url:=endpoint, headers:=pg_catalog.jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),timeout_milliseconds:=30000);
end;
$$;
revoke all on function finance.kick_weekly_infographic() from public,anon,authenticated;
select cron.schedule('atlas-weekly-infographic','*/2 11-21 * * 0','select finance.kick_weekly_infographic()');