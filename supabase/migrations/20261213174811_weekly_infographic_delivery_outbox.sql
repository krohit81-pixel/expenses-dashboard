create table if not exists finance.weekly_infographic_deliveries (
 user_id uuid not null references auth.users(id) on delete cascade,
 week_start date not null check (extract(isodow from week_start)=1),
 image_base64 text not null check (length(image_base64) between 100 and 1500000),
 caption text not null check (length(caption) between 1 and 900),
 status text not null default 'pending' check(status in ('pending','sending','sent','failed','uncertain')),
 created_at timestamptz not null default now(),
 claimed_at timestamptz,
 finished_at timestamptz,
 provider_message_id text,
 primary key(user_id,week_start)
);
alter table finance.weekly_infographic_deliveries enable row level security;
revoke all on finance.weekly_infographic_deliveries from anon,authenticated;
grant select,insert,update on finance.weekly_infographic_deliveries to service_role;
comment on table finance.weekly_infographic_deliveries is 'Private weekly infographic photo outbox; one delivery per owner and Monday week. Service-only. Never persist Telegram credentials.';
