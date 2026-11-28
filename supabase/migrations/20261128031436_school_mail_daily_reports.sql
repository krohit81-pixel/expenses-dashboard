-- Private scheduled-job state: no browser Data API access. Reports contain
-- summaries, not raw email bodies. Atlas uses its existing server service role.
create table finance.school_mail_reports (
  user_id uuid not null references auth.users(id) on delete cascade,
  window_end timestamptz not null,
  window_start timestamptz not null,
  status text not null check (status in ('preparing','ready','sending','sent','failed','uncertain')),
  report text,
  target text,
  chunks text[] not null default '{}',
  sent_parts integer not null default 0 check (sent_parts >= 0 and sent_parts <= cardinality(chunks)),
  delivery_ids text[] not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, window_end),
  check (window_start < window_end)
);
create unique index school_mail_one_pending on finance.school_mail_reports (user_id) where status <> 'sent';
alter table finance.school_mail_reports enable row level security;
revoke all on finance.school_mail_reports from public, anon, authenticated;
grant select, insert, update on finance.school_mail_reports to service_role;
comment on table finance.school_mail_reports is 'Service-role-only daily School mails reports and durable delivery claims; no client policies by design.';
