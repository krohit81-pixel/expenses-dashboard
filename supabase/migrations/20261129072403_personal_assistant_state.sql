create table finance.personal_assistant_state (
  chat_id text not null,
  telegram_user_id text not null,
  last_message_id bigint not null,
  lease_until timestamptz not null,
  quota_until timestamptz,
  budget_day date not null,
  requests integer not null check (requests between 1 and 12),
  preferences jsonb not null default '[]'::jsonb,
  context jsonb not null default '[]'::jsonb,
  context_expires timestamptz,
  primary key (chat_id, telegram_user_id),
  check (jsonb_typeof(preferences) = 'array' and octet_length(preferences::text) <= 2400),
  check (jsonb_typeof(context) = 'array' and octet_length(context::text) <= 9000)
);
alter table finance.personal_assistant_state enable row level security;
revoke all on finance.personal_assistant_state from public, anon, authenticated;
grant select, insert, update, delete on finance.personal_assistant_state to service_role;

create function finance.claim_personal_assistant_request(
  p_chat_id text, p_telegram_user_id text, p_message_id bigint
) returns jsonb language plpgsql security invoker set search_path = '' as $$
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
  values (p_chat_id, p_telegram_user_id, p_message_id, t + interval '90 seconds', local_time::date, 1)
  on conflict (chat_id, telegram_user_id) do update
  set last_message_id = excluded.last_message_id,
      lease_until = excluded.lease_until,
      budget_day = excluded.budget_day,
      requests = case when s.budget_day = excluded.budget_day then s.requests + 1 else 1 end,
      context = case when s.context_expires > t then s.context else '[]'::jsonb end
  where s.last_message_id < p_message_id and s.lease_until <= t
    and (s.quota_until is null or s.quota_until <= t)
    and (s.budget_day <> local_time::date or s.requests < 12)
  returning * into state;
  if found then
    return jsonb_build_object('status','claimed','preferences',state.preferences,
      'context',case when state.context_expires > t then state.context else '[]'::jsonb end);
  end if;
  select * into strict state from finance.personal_assistant_state
    where chat_id = p_chat_id and telegram_user_id = p_telegram_user_id;
  return jsonb_build_object('status',case
    when state.last_message_id >= p_message_id then 'duplicate'
    when state.lease_until > t then 'busy'
    when state.quota_until > t then 'quota_cooldown'
    else 'limit' end);
end;
$$;
revoke all on function finance.claim_personal_assistant_request(text,text,bigint) from public, anon, authenticated;
grant execute on function finance.claim_personal_assistant_request(text,text,bigint) to service_role;
