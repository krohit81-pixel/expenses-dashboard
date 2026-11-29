create table finance.atlas_home_priorities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  generated_at timestamptz not null,
  day_from date not null,
  day_through date not null check (day_through = day_from + 4),
  report text not null check (char_length(report) between 1 and 20000)
);
alter table finance.atlas_home_priorities enable row level security;
revoke all on finance.atlas_home_priorities from public, anon, authenticated;
grant select, insert, update on finance.atlas_home_priorities to service_role;

-- Share Telegram PA's existing lease, preferences, cooldown and request budget.
-- Keep the Telegram message cursor and conversation history untouched.
create function finance.claim_atlas_home_priorities(p_chat_id text, p_telegram_user_id text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz := clock_timestamp();
  local_time timestamp := t at time zone 'Asia/Kolkata';
  state finance.personal_assistant_state%rowtype;
begin
  if local_time::time >= time '03:30' and local_time::time < time '04:30' then
    return jsonb_build_object('status','school_window');
  end if;
  insert into finance.personal_assistant_state as s
    (chat_id, telegram_user_id, last_message_id, lease_until, budget_day, requests)
  values (p_chat_id, p_telegram_user_id, 0, t + interval '90 seconds', local_time::date, 1)
  on conflict (chat_id, telegram_user_id) do update
  set lease_until = excluded.lease_until,
      budget_day = excluded.budget_day,
      requests = case when s.budget_day = excluded.budget_day then s.requests + 1 else 1 end
  where s.lease_until <= t and (s.quota_until is null or s.quota_until <= t)
    and (s.budget_day <> local_time::date or s.requests < 12)
  returning * into state;
  if found then
    return jsonb_build_object('status','claimed','preferences',state.preferences,'lease',state.lease_until);
  end if;
  select * into strict state from finance.personal_assistant_state
    where chat_id = p_chat_id and telegram_user_id = p_telegram_user_id;
  return jsonb_build_object('status',case
    when state.lease_until > t then 'busy'
    when state.quota_until > t then 'quota_cooldown'
    else 'limit' end);
end;
$$;
revoke all on function finance.claim_atlas_home_priorities(text,text) from public, anon, authenticated;
grant execute on function finance.claim_atlas_home_priorities(text,text) to service_role;
