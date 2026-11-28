-- Keep only ten India calendar days of report content. Delivery claims and
-- confirmed IDs remain as a minimal ledger so cleanup cannot cause re-sends or
-- reset the successful email cutoff. Never replay an expired unfinished run.
create function finance.expire_school_mail_reports(p_user_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cutoff timestamptz := (((now() at time zone 'Asia/Kolkata')::date - 9)::timestamp at time zone 'Asia/Kolkata');
  affected integer;
begin
  update finance.school_mail_reports
  set report = null,
      chunks = array_fill(''::text, array[cardinality(chunks)]),
      target = null,
      status = case when status = 'sent' then 'sent' else 'uncertain' end,
      error = case when status = 'sent' then null
        else 'Report content expired. Review the earlier delivery before continuing.' end,
      updated_at = now()
  where user_id = p_user_id and window_end < cutoff
    and (report is not null or target is not null
      or exists(select 1 from unnest(chunks) as c where c <> '')
      or status not in ('sent','uncertain'));
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function finance.expire_school_mail_reports(uuid) from public, anon, authenticated;
grant execute on function finance.expire_school_mail_reports(uuid) to service_role;
comment on function finance.expire_school_mail_reports(uuid) is
  'Service-only ten-day School mails content retention; preserves idempotency and last-success metadata.';
