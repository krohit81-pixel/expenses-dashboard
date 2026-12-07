create table finance.travel_flights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  identity text not null check (identity ~ '^[a-f0-9]{64}$'),
  details jsonb not null check (jsonb_typeof(details) = 'object' and not (details ? 'bookingReference')),
  booking_reference text check (booking_reference is null or booking_reference ~ '^[A-Z0-9]{5,8}$'),
  departure_at timestamptz not null,
  arrival_at timestamptz not null check (arrival_at > departure_at),
  calendar_event_id uuid references finance.calendar_events(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, identity)
);

create index travel_flights_user_departure on finance.travel_flights (user_id, departure_at);
alter table finance.travel_flights enable row level security;
revoke all on finance.travel_flights from public, anon, authenticated;
grant select, insert, update on finance.travel_flights to service_role;

create function finance.import_travel_flights(p_user_id uuid, p_flights jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  flight jsonb;
  event jsonb;
  flight_id uuid;
  event_id uuid;
  inserted integer := 0;
begin
  if p_user_id is null or jsonb_typeof(p_flights) is distinct from 'array'
    or jsonb_array_length(p_flights) not between 1 and 6 then
    raise exception 'Invalid itinerary';
  end if;

  -- Sort identities so overlapping imports acquire uniqueness locks in the same order.
  for flight in select value from jsonb_array_elements(p_flights) order by value->>'identity' loop
    insert into finance.travel_flights (user_id, identity, details, booking_reference, departure_at, arrival_at)
      values (p_user_id, flight->>'identity', flight->'details', flight->>'booking_reference',
        (flight->>'departure_at')::timestamptz, (flight->>'arrival_at')::timestamptz)
      on conflict (user_id, identity) do nothing returning id into flight_id;
    if not found then continue; end if;

    event := flight->'calendar';
    insert into finance.calendar_events (user_id, title, tag, people, start_date, end_date, start_time, end_time, notes)
      values (p_user_id, event->>'title', 'event', array(select jsonb_array_elements_text(event->'people')),
        (event->>'startDate')::date, (event->>'endDate')::date,
        (event->>'startTime')::time, (event->>'endTime')::time, event->>'notes')
      returning id into event_id;
    update finance.travel_flights set calendar_event_id = event_id where id = flight_id and user_id = p_user_id;
    inserted := inserted + 1;
  end loop;
  return inserted;
end;
$$;
revoke all on function finance.import_travel_flights(uuid,jsonb) from public, anon, authenticated;
grant execute on function finance.import_travel_flights(uuid,jsonb) to service_role;
