-- Finance is already exposed to PostgREST. Keep work_knowledge private.
create table work_knowledge.change_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id),
  record_kind text not null check (record_kind in ('actions','meetings')),
  record_key text not null,
  source text not null check (source in ('atlas','telegram','connector')),
  previous_value jsonb,
  new_value jsonb not null,
  changed_at timestamptz not null default clock_timestamp()
);
create index work_change_history_record on work_knowledge.change_history (user_id, record_kind, record_key, changed_at desc);
alter table work_knowledge.change_history enable row level security;
revoke all on work_knowledge.change_history from public, anon, authenticated, service_role;

create function work_knowledge.guard_and_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  origin text := coalesce(nullif(current_setting('atlas.work_action_source', true), ''), 'connector');
  conflict jsonb := '{}'::jsonb;
begin
  if tg_op = 'UPDATE' and (old.user_id, old.record_key) is distinct from (new.user_id, new.record_key) then
    raise exception 'Work record identities are immutable';
  end if;
  if tg_table_name = 'actions' and origin = 'connector' then
    if tg_op = 'UPDATE' then
      -- Connector upserts may enrich summaries without undoing manual action management.
      new.details := (old.details || new.details) - 'atlas_managed' - 'completed_at' - 'action_notes' - 'import_conflict';
      new.details := new.details || (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
        from jsonb_each(old.details) where key in ('atlas_managed','completed_at','action_notes','import_conflict'));
      if old.details->>'atlas_managed' = 'true' or old.status = 'completed' then
        if new.status is distinct from old.status then
          conflict := conflict || jsonb_build_object('status', new.status);
        end if;
        new.status := old.status;
      end if;
      if old.details->>'atlas_managed' = 'true' then
        if new.due_date is distinct from old.due_date then
          conflict := conflict || jsonb_build_object('due_date', new.due_date);
        end if;
        if new.priority is distinct from old.priority then
          conflict := conflict || jsonb_build_object('priority', new.priority);
        end if;
        new.due_date := old.due_date;
        new.priority := old.priority;
      end if;
      if conflict <> '{}'::jsonb then
        new.details := new.details || jsonb_build_object('import_conflict',
          conflict || jsonb_build_object('as_of',new.as_of));
      end if;
    else
      new.details := new.details - 'atlas_managed' - 'completed_at' - 'action_notes' - 'import_conflict';
    end if;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') is not distinct from (to_jsonb(old) - 'updated_at') then
    new.updated_at := old.updated_at;
    return new;
  end if;
  new.updated_at := clock_timestamp();
  insert into work_knowledge.change_history (user_id,record_kind,record_key,source,previous_value,new_value)
  values (new.user_id,tg_table_name,new.record_key,origin,case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new));
  return new;
end;
$$;
revoke all on function work_knowledge.guard_and_audit() from public, anon, authenticated, service_role;

create trigger atlas_work_action_guard before insert or update on work_knowledge.actions
for each row execute function work_knowledge.guard_and_audit();
create trigger atlas_work_meeting_history before insert or update on work_knowledge.meetings
for each row execute function work_knowledge.guard_and_audit();

-- Bounded typed retrieval. The identifier is restricted to six known tables
-- and the user ID and search/filter values are passed as parameters.
create function finance.atlas_work_read(
  p_user_id uuid, p_kind text, p_terms text[] default '{}',
  p_limit integer default 20, p_offset integer default 0,
  p_status text default null, p_priority integer default null
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare answer jsonb; begin
  if p_kind not in ('stakeholders','initiatives','meetings','actions','decisions','briefings')
    or p_kind is null or p_user_id is null
    or cardinality(p_terms) > 8 or coalesce(p_limit,0) not between 1 and 60
    or coalesce(p_offset,-1) not between 0 and 10000
    or exists(select 1 from unnest(p_terms) term where length(term) not between 2 and 80)
  then raise exception 'Invalid work query'; end if;

  execute format($q$
    with owned as (
      select record_key,title,summary,status,source_ref,as_of,due_date,priority,updated_at,
        jsonb_strip_nulls(jsonb_build_object(
          'initiative_key',details->'initiative_key','stakeholders',details->'stakeholders',
          'meeting_date',details->'meeting_date','completed_at',details->'completed_at',
          'action_notes',details->'action_notes','import_conflict',details->'import_conflict'
        )) as details,
        regexp_replace(lower(concat_ws(' ',record_key,title,summary,details->>'initiative_key',details->>'stakeholders')),'[^[:alnum:]]+',' ','g') searchable
      from work_knowledge.%I where user_id=$1
    ), matched as (
      select * from owned where ($5 is null or status=$5) and ($6 is null or priority=$6)
        and not exists (select 1 from unnest($2) term where strpos(' '||searchable||' ',' '||term||' ')=0)
    ), page as (
      select record_key,title,summary,status,source_ref,as_of,due_date,priority,details,updated_at
      from matched order by as_of desc, updated_at desc, record_key limit $3 offset $4
    )
    select jsonb_build_object('records',coalesce((select jsonb_agg(to_jsonb(page) order by as_of desc, updated_at desc,record_key) from page),'[]'::jsonb),
      'total',(select count(*) from matched),'last_updated',(select max(updated_at) from owned))
  $q$,p_kind) into answer using p_user_id,p_terms,p_limit,p_offset,p_status,p_priority;
  return answer;
end; $$;
revoke all on function finance.atlas_work_read(uuid,text,text[],integer,integer,text,integer) from public,anon,authenticated;
grant execute on function finance.atlas_work_read(uuid,text,text[],integer,integer,text,integer) to service_role;

create function finance.atlas_work_edit_action(
  p_user_id uuid, p_record_key text, p_expected timestamptz, p_patch jsonb, p_source text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare row work_knowledge.actions%rowtype;
  stamp date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
  patch_status text := p_patch->>'status';
  note text := nullif(trim(p_patch->>'note'),'');
  prior_origin text := coalesce(current_setting('atlas.work_action_source',true),'');
begin
  if p_user_id is null or p_record_key is null or length(p_record_key) not between 1 and 200
    or p_source is null or p_source not in ('atlas','telegram')
    or p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb
    or exists (select 1 from jsonb_object_keys(p_patch) key
      where key not in ('title','status','priority','due_date','initiative_key','note','resolve_conflict'))
    or (p_patch ? 'status' and (patch_status is null or patch_status not in ('outstanding','completed','deferred','needs_review')))
    or (p_patch ? 'priority' and jsonb_typeof(p_patch->'priority') <> 'null'
      and (jsonb_typeof(p_patch->'priority') <> 'number' or p_patch->>'priority' !~ '^[1-5]$'))
    or (p_patch ? 'due_date' and jsonb_typeof(p_patch->'due_date') <> 'null'
      and p_patch->>'due_date' !~ '^\d{4}-\d{2}-\d{2}$')
    or length(coalesce(note,'')) > 1500
  then raise exception 'Invalid work action'; end if;

  if p_patch ? 'initiative_key' and p_patch->>'initiative_key' is not null and not exists(
    select 1 from work_knowledge.initiatives i where i.user_id=p_user_id and i.record_key=p_patch->>'initiative_key'
  ) then raise exception 'Initiative not found'; end if;

  if p_expected is null then
    if nullif(trim(p_patch->>'title'),'') is null or length(trim(p_patch->>'title')) > 180
      or patch_status = 'completed' or patch_status = 'deferred'
    then raise exception 'Invalid new action'; end if;
    perform set_config('atlas.work_action_source',p_source,true);
    insert into work_knowledge.actions(user_id,record_key,title,summary,status,source_ref,as_of,due_date,priority,details)
    values(p_user_id,p_record_key,trim(p_patch->>'title'),coalesce(note,''),coalesce(patch_status,'outstanding'),
      'Atlas ' || p_source,stamp,(p_patch->>'due_date')::date,(p_patch->>'priority')::integer,
      jsonb_strip_nulls(jsonb_build_object('atlas_managed',true,'initiative_key',p_patch->>'initiative_key')))
    on conflict(user_id,record_key) do nothing returning * into row;
    if not found then
      perform set_config('atlas.work_action_source',prior_origin,true);
      return jsonb_build_object('status','conflict');
    end if;
  else
    if p_patch ? 'title' then raise exception 'Cannot replace action title'; end if;
    select * into row from work_knowledge.actions where user_id=p_user_id and record_key=p_record_key for update;
    if not found or row.updated_at <> p_expected then return jsonb_build_object('status','conflict'); end if;
    if patch_status = 'deferred' and ((p_patch->>'due_date') is null or (p_patch->>'due_date')::date < stamp)
    then raise exception 'Deferral needs a future date'; end if;
    perform set_config('atlas.work_action_source',p_source,true);
    update work_knowledge.actions set
      status=coalesce(patch_status,row.status),
      priority=case when p_patch ? 'priority' then (p_patch->>'priority')::integer else row.priority end,
      due_date=case when p_patch ? 'due_date' then (p_patch->>'due_date')::date else row.due_date end,
      details=(case when p_patch->>'resolve_conflict'='true' then row.details-'import_conflict' else row.details end)
        || jsonb_build_object('atlas_managed',true)
        || case when p_patch ? 'initiative_key' then jsonb_build_object('initiative_key',p_patch->>'initiative_key') else '{}'::jsonb end
        || case when patch_status='completed' then jsonb_build_object('completed_at',
          coalesce(nullif(row.details->'completed_at','null'::jsonb),to_jsonb(clock_timestamp())))
          when patch_status is not null then jsonb_build_object('completed_at',null) else '{}'::jsonb end
        || case when note is not null then jsonb_build_object('action_notes',
            (select jsonb_agg(value order by idx) from (
              select value, idx from jsonb_array_elements(
                coalesce(row.details->'action_notes','[]'::jsonb) ||
                jsonb_build_array(jsonb_build_object('text',note,'at',clock_timestamp(),'source',p_source))
              ) with ordinality n(value,idx) order by idx desc limit 10
            ) recent)) else '{}'::jsonb end
    where user_id=p_user_id and record_key=p_record_key returning * into row;
  end if;
  perform set_config('atlas.work_action_source',prior_origin,true);
  return jsonb_build_object('status','saved','record_key',row.record_key,'title',row.title);
end; $$;
revoke all on function finance.atlas_work_edit_action(uuid,text,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function finance.atlas_work_edit_action(uuid,text,timestamptz,jsonb,text) to service_role;
