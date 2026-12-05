create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table finance.personal_assistant_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_id text not null check (chat_id ~ '^-[0-9]+$'),
  telegram_user_id text not null check (telegram_user_id ~ '^[1-9][0-9]*$'),
  message_id bigint not null check (message_id > 0),
  message text not null check (length(btrim(message)) between 1 and 400),
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'uncertain')),
  claimed_at timestamptz,
  finished_at timestamptz,
  provider_message_id text,
  unique (user_id, chat_id, message_id),
  check ((status = 'sent') = (provider_message_id is not null))
);
create index pa_reminders_pending on finance.personal_assistant_reminders (due_at) where status = 'pending';
create index pa_reminders_sending on finance.personal_assistant_reminders (claimed_at) where status = 'sending';
alter table finance.personal_assistant_reminders enable row level security;
revoke all on finance.personal_assistant_reminders from public, anon, authenticated;
grant select, update on finance.personal_assistant_reminders to service_role;

create function finance.enqueue_pa_reminder(
  p_user_id uuid, p_chat_id text, p_telegram_user_id text, p_message_id bigint,
  p_message text, p_due_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  if exists (select 1 from finance.personal_assistant_reminders
    where user_id = p_user_id and chat_id = p_chat_id and message_id = p_message_id) then
    return 'duplicate';
  end if;
  if p_due_at <= pg_catalog.now() then return 'past'; end if;
  if not exists (select 1 from cron.job where jobname = 'atlas-pa-reminders' and active)
     or (select count(distinct name) from vault.decrypted_secrets
       where name in ('atlas_pa_reminder_url','atlas_pa_reminder_cron_secret')
         and length(decrypted_secret) > 0) <> 2 then
    return 'unavailable';
  end if;
  if (select count(*) from finance.personal_assistant_reminders where user_id = p_user_id and status = 'pending') >= 30 then
    return 'limit';
  end if;
  insert into finance.personal_assistant_reminders (user_id, chat_id, telegram_user_id, message_id, message, due_at)
    values (p_user_id, p_chat_id, p_telegram_user_id, p_message_id, p_message, p_due_at);
  return 'scheduled';
end;
$$;
revoke all on function finance.enqueue_pa_reminder(uuid,text,text,bigint,text,timestamptz) from public, anon, authenticated;
grant execute on function finance.enqueue_pa_reminder(uuid,text,text,bigint,text,timestamptz) to service_role;

create function finance.claim_pa_reminder(p_user_id uuid, p_chat_id text, p_telegram_user_id text)
returns table (id uuid, message text) language plpgsql security invoker set search_path = '' as $$
begin
  -- A terminated worker may already have sent the Telegram message.
  update finance.personal_assistant_reminders r set status = 'uncertain', finished_at = pg_catalog.now()
    where r.user_id = p_user_id and r.chat_id = p_chat_id and r.telegram_user_id = p_telegram_user_id
      and r.status = 'sending' and r.claimed_at < pg_catalog.now() - interval '2 minutes';
  return query
    with candidate as (
      select r.id from finance.personal_assistant_reminders r
        where r.user_id = p_user_id and r.chat_id = p_chat_id and r.telegram_user_id = p_telegram_user_id
          and r.status = 'pending' and r.due_at <= pg_catalog.now()
        order by r.due_at, r.id limit 1 for update skip locked
    )
    update finance.personal_assistant_reminders r set status = 'sending', claimed_at = pg_catalog.now()
      from candidate where r.id = candidate.id returning r.id, r.message;
end;
$$;
revoke all on function finance.claim_pa_reminder(uuid,text,text) from public, anon, authenticated;
grant execute on function finance.claim_pa_reminder(uuid,text,text) to service_role;

-- This job is inert until an administrator configures the two Vault entries.
create function finance.kick_pa_reminders() returns void
language plpgsql security invoker set search_path = '' as $$
declare
  endpoint text;
  bearer text;
begin
  -- Keep this minute job's history within the free database quota.
  if pg_catalog.to_char(pg_catalog.now() at time zone 'UTC', 'HH24:MI') = '00:05' then
    delete from cron.job_run_details
      where jobid = (select jobid from cron.job where jobname = 'atlas-pa-reminders')
        and end_time < pg_catalog.now() - interval '7 days';
  end if;
  -- Stop polling stale requests after a day, including those from a chat
  -- that has since been disconnected from the assistant.
  update finance.personal_assistant_reminders set status = 'failed', finished_at = pg_catalog.now()
    where status = 'pending' and due_at < pg_catalog.now() - interval '1 day';
  if not exists (select 1 from finance.personal_assistant_reminders
    where (status = 'pending' and due_at <= pg_catalog.now())
       or (status = 'sending' and claimed_at < pg_catalog.now() - interval '2 minutes')) then
    return;
  end if;
  select decrypted_secret into endpoint from vault.decrypted_secrets where name = 'atlas_pa_reminder_url';
  select decrypted_secret into bearer from vault.decrypted_secrets where name = 'atlas_pa_reminder_cron_secret';
  if endpoint is null or bearer is null then return; end if;
  perform net.http_post(url := endpoint, headers := pg_catalog.jsonb_build_object(
    'Content-Type', 'application/json', 'Authorization', 'Bearer ' || bearer), timeout_milliseconds := 30000);
end;
$$;
revoke all on function finance.kick_pa_reminders() from public, anon, authenticated, service_role;
select cron.schedule('atlas-pa-reminders', '* * * * *', 'select finance.kick_pa_reminders()');
