create table finance.work_daily_digest_deliveries (
  user_id uuid not null references auth.users(id) on delete cascade,
  day_ist date not null,
  status text not null default 'sending' check (status in ('sending','sent','failed','uncertain')),
  claimed_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  provider_message_id text,
  primary key (user_id, day_ist),
  check ((status = 'sent') = (provider_message_id is not null)),
  check ((status = 'sending') = (finished_at is null))
);
alter table finance.work_daily_digest_deliveries enable row level security;
revoke all on finance.work_daily_digest_deliveries from public,anon,authenticated;
grant select,insert,update on finance.work_daily_digest_deliveries to service_role;
