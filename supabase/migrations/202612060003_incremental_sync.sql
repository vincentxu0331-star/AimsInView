begin;

create table public.personal_growth_delta_account (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  floor_revision integer not null,
  revision integer not null check (revision >= floor_revision),
  content_revision integer check (content_revision between floor_revision and revision)
);
create table public.personal_growth_delta_event (
  event_id bigint generated always as identity primary key,
  owner_id uuid not null references public.personal_growth_delta_account on delete cascade,
  revision integer not null,
  collection text not null check (collection in ('categories','tasks','records','days','deferrals','templates','quickNotes','countdowns','preferences')),
  row_id text not null,
  value jsonb,
  unique (owner_id, revision, collection, row_id)
);
create index personal_growth_delta_page on public.personal_growth_delta_event(owner_id, revision, event_id);

create table public.personal_growth_delta_batch (
  owner_id uuid not null references public.personal_growth_delta_account on delete cascade,
  request_key text not null,
  expected_revision integer not null,
  page_total integer not null,
  completed_revision integer,
  primary key (owner_id, request_key)
);
create table public.personal_growth_delta_batch_page (
  owner_id uuid not null,
  request_key text not null,
  page_index integer not null,
  fingerprint text not null,
  entries jsonb,
  primary key (owner_id, request_key, page_index),
  foreign key (owner_id, request_key) references public.personal_growth_delta_batch on delete cascade
);

alter table public.personal_growth_delta_account enable row level security;
alter table public.personal_growth_delta_event enable row level security;
alter table public.personal_growth_delta_batch enable row level security;
alter table public.personal_growth_delta_batch_page enable row level security;
revoke all on public.personal_growth_delta_account, public.personal_growth_delta_event,
  public.personal_growth_delta_batch, public.personal_growth_delta_batch_page from public, anon, authenticated;

create function public.personal_growth_lock(target uuid)
returns void language sql set search_path = ''
as $$ select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target::text, 5004731)) $$;
revoke all on function public.personal_growth_lock(uuid) from public, anon, authenticated;

create function public.personal_growth_legacy_visible()
returns boolean language sql stable security definer set search_path = ''
as $$ select not exists (select 1 from public.personal_growth_delta_account where owner_id = auth.uid()) $$;
revoke all on function public.personal_growth_legacy_visible() from public, anon, authenticated;
grant execute on function public.personal_growth_legacy_visible() to authenticated;
alter policy personal_growth_sync_read on public.personal_growth_sync
  using ((select auth.uid()) = owner_id and (select public.personal_growth_legacy_visible()));

-- Both older RPCs still use this function. The per-account lock serializes
-- cutover and rollback with every write, including a legacy request already in flight.
create or replace function public.write_personal_growth_snapshot(expected_owner uuid, expected_revision integer,
  next_snapshot jsonb, include_content boolean)
returns integer language plpgsql set search_path = ''
as $$
declare saved_revision integer;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then raise insufficient_privilege; end if;
  perform public.personal_growth_lock(expected_owner);
  if exists (select 1 from public.personal_growth_delta_account where owner_id = expected_owner) then
    raise exception using errcode = 'PGV03', message = 'Device sync upgraded. Refresh Personal Growth.';
  end if;
  if jsonb_typeof(next_snapshot) is distinct from 'object' or
    (include_content and (
      jsonb_typeof(next_snapshot->'contentV2') is distinct from 'object' or
      jsonb_typeof(next_snapshot->'contentV2'->'quickNotes') is distinct from 'array' or
      jsonb_typeof(next_snapshot->'contentV2'->'countdowns') is distinct from 'array' or
      jsonb_typeof(next_snapshot->'contentV2'->'preferences') is distinct from 'object'
    )) then raise invalid_parameter_value; end if;
  if not include_content then next_snapshot := next_snapshot - 'contentV2'; end if;
  if expected_revision = 0 then
    insert into public.personal_growth_sync (owner_id, revision, snapshot) values (expected_owner, 1, next_snapshot)
      on conflict (owner_id) do nothing returning revision into saved_revision;
  else
    update public.personal_growth_sync
      set revision = revision + 1,
          snapshot = case when not include_content and snapshot ? 'contentV2'
            then jsonb_set(next_snapshot, '{contentV2}', snapshot->'contentV2') else next_snapshot end
      where owner_id = expected_owner and revision = expected_revision returning revision into saved_revision;
  end if;
  return saved_revision;
end;
$$;

-- Fix the upper revision for every page. New writes append only, so cursors
-- remain repeatable and changes committed during a pull arrive on the next one.
create function public.pull_personal_growth_delta(expected_owner uuid, since_revision integer,
  through_revision integer, after_event bigint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  state public.personal_growth_delta_account%rowtype;
  cutoff integer;
  lower_revision integer;
  from_start boolean;
  result jsonb;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then raise insufficient_privilege; end if;
  select * into state from public.personal_growth_delta_account where owner_id = expected_owner;
  if not found then return '{"mode":"legacy"}'; end if;
  cutoff := coalesce(through_revision, state.revision);
  if since_revision is null or since_revision < 0 or since_revision > state.revision or cutoff > state.revision or
    cutoff < state.floor_revision or cutoff < since_revision or
    (through_revision is null) <> (after_event is null) then
    raise exception using errcode = 'PGV03', message = 'Sync revision changed. Retry.';
  end if;
  from_start := since_revision = 0 or since_revision < state.floor_revision;
  lower_revision := case when from_start then state.floor_revision - 1 else since_revision end;
  with page as materialized (
    select event_id, revision, collection, row_id, value from public.personal_growth_delta_event
    where owner_id = expected_owner and revision > lower_revision and revision <= cutoff
      and event_id > coalesce(after_event, 0)
    order by revision, event_id limit 251
  ), sent as (select * from page order by revision, event_id limit 250)
  select jsonb_build_object('mode', 'delta', 'revision', cutoff, 'reset', from_start,
    'hasContent', coalesce(state.content_revision <= cutoff, false),
    'next', case when (select count(*) from page) > 250 then (select max(event_id)::text from sent) end,
    'changes', coalesce((select jsonb_agg(jsonb_build_object('collection', collection, 'id', row_id, 'value', value)
      order by event_id) from sent), '[]'::jsonb))
  into result;
  return result;
end;
$$;

create function public.push_personal_growth_delta(expected_owner uuid, expected_revision integer,
  request_key text, page_index integer, page_total integer, entries jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  state public.personal_growth_delta_account%rowtype;
  batch public.personal_growth_delta_batch%rowtype;
  digest text;
  next_revision integer;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then raise insufficient_privilege; end if;
  if $2 is null or $2 < 0 or $3 is null or $3 !~ '^[a-f0-9]{64}$' or
    $4 is null or $5 is null or $5 not between 1 and 1024 or $4 not between 0 and $5 - 1 or
    jsonb_typeof($6) is distinct from 'array' or octet_length($6::text) > 524288 then raise invalid_parameter_value; end if;
  if exists (select from jsonb_array_elements($6) item where
    jsonb_typeof(item) is distinct from 'object'
    or coalesce(item->>'collection','') not in ('categories','tasks','records','days','deferrals','templates','quickNotes','countdowns','preferences')
    or jsonb_typeof(item->'id') is distinct from 'string' or length(item->>'id') not between 1 and 180
    or not (item ? 'value')
    or (item->>'collection' <> 'preferences' and item->'value' <> 'null'::jsonb
        and (jsonb_typeof(item->'value') <> 'object' or item->'value'->>'id' is distinct from item->>'id'))
    or (item->>'collection' = 'preferences' and (
      (item->>'id' in ('language','theme','accent','home','zone') and jsonb_typeof(item->'value') <> 'string') or
      (item->>'id' = 'weekStartsOn' and item->'value' not in ('0'::jsonb,'1'::jsonb)) or
      (item->>'id' in ('animation','sound','completedLast') and jsonb_typeof(item->'value') <> 'boolean') or
      item->>'id' not in ('language','theme','accent','home','zone','weekStartsOn','animation','sound','completedLast')
    ))) then raise invalid_parameter_value; end if;

  perform public.personal_growth_lock(expected_owner);
  select * into state from public.personal_growth_delta_account where owner_id = expected_owner;
  if not found then raise exception using errcode = 'PGV03', message = 'Sync protocol changed. Retry.'; end if;

  digest := md5($6::text);
  select * into batch from public.personal_growth_delta_batch where owner_id = expected_owner and request_key = $3;
  if found then
    if batch.expected_revision <> $2 or batch.page_total <> $5 or exists (
      select from public.personal_growth_delta_batch_page p where p.owner_id = expected_owner
        and p.request_key = $3 and p.page_index = $4 and p.fingerprint <> digest
    ) then raise invalid_parameter_value; end if;
    if batch.completed_revision is not null then return jsonb_build_object('revision', batch.completed_revision); end if;
  end if;
  if state.revision <> $2 then return '{"conflict":true}'; end if;
  insert into public.personal_growth_delta_batch values (expected_owner, $3, $2, $5, null) on conflict do nothing;
  insert into public.personal_growth_delta_batch_page values (expected_owner, $3, $4, digest, $6) on conflict do nothing;
  if (select count(*) from public.personal_growth_delta_batch_page where owner_id = expected_owner and request_key = $3) < $5 then
    return '{"staged":true}';
  end if;

  next_revision := state.revision + 1;
  insert into public.personal_growth_delta_event (owner_id, revision, collection, row_id, value)
    select expected_owner, next_revision, item->>'collection', item->>'id', nullif(item->'value', 'null'::jsonb)
    from public.personal_growth_delta_batch_page p cross join lateral jsonb_array_elements(p.entries) item
    where p.owner_id = expected_owner and p.request_key = $3;
  if state.content_revision is null and (select count(*) from public.personal_growth_delta_event
    where owner_id = expected_owner and revision = next_revision and collection = 'preferences') <> 9 then
    raise invalid_parameter_value;
  end if;
  update public.personal_growth_delta_account set revision = next_revision, content_revision = coalesce(content_revision,next_revision)
    where owner_id = expected_owner;
  update public.personal_growth_delta_batch set completed_revision = next_revision where owner_id = expected_owner and request_key = $3;
  update public.personal_growth_delta_batch_page set entries = null where owner_id = expected_owner and request_key = $3;
  -- Staged batches based on an older revision can never commit.
  delete from public.personal_growth_delta_batch where owner_id = expected_owner
    and completed_revision is null and expected_revision < next_revision;
  return jsonb_build_object('revision', next_revision);
end;
$$;

-- Admin-only reconstruction in the original snapshot format. Tombstones
-- are resolved before regrouping records, so rollback cannot resurrect them.
create function public.personal_growth_snapshot_from_delta(target uuid)
returns jsonb language sql stable set search_path = ''
as $$
  with latest as materialized (
    select distinct on (collection, row_id) collection, row_id, value
    from public.personal_growth_delta_event where owner_id = target
    order by collection, row_id, revision desc
  ), groups as (
    select collection, jsonb_agg(value order by row_id collate "C") as content
    from latest where value is not null and collection <> 'preferences' group by collection
  ), expected as (
    select jsonb_object_agg(name, coalesce(content, '[]'::jsonb)) as entries
    from unnest(array['categories','tasks','records','days','deferrals','templates','quickNotes','countdowns']) as keys(name)
      left join groups on groups.collection = name
  )
  select (entries - 'quickNotes' - 'countdowns') || case when exists (select from latest where collection = 'preferences') then jsonb_build_object('contentV2',
    jsonb_build_object('quickNotes', entries->'quickNotes', 'countdowns', entries->'countdowns',
      'preferences', (select jsonb_object_agg(row_id,value) from latest where collection = 'preferences'))) else '{}'::jsonb end
  from expected
$$;

create function public.activate_personal_growth_delta(target uuid, expected_revision integer)
returns integer language plpgsql set search_path = ''
as $$
declare
  old public.personal_growth_sync%rowtype;
  cutoff integer;
  canonical jsonb;
begin
  if target is null or expected_revision is null or expected_revision < 0 then raise invalid_parameter_value; end if;
  perform public.personal_growth_lock(target);
  if exists (select 1 from public.personal_growth_delta_account where owner_id = target) then
    raise exception 'Account already uses incremental sync';
  end if;
  select * into old from public.personal_growth_sync where owner_id = target;
  if coalesce(old.revision,0) <> expected_revision then raise serialization_failure; end if;
  if old.revision is null then
    insert into public.personal_growth_delta_account values (target,0,0,null);
    return 0;
  end if;
  if old.snapshot ? 'contentV2' and (jsonb_typeof(old.snapshot->'contentV2'->'preferences') is distinct from 'object'
    or not (old.snapshot->'contentV2' ?& array['quickNotes','countdowns','preferences'])) then
    raise exception 'Invalid full-content snapshot';
  end if;
  cutoff := old.revision + 1;
  insert into public.personal_growth_delta_account values (target,cutoff,cutoff,case when old.snapshot ? 'contentV2' then cutoff end);
  with source as (
    select key as collection, value from jsonb_each(old.snapshot) where key <> 'contentV2'
    union all
    select key, value from jsonb_each(old.snapshot->'contentV2') where key <> 'preferences'
  )
  insert into public.personal_growth_delta_event (owner_id, revision, collection, row_id, value)
    select target, cutoff, collection, item->>'id', item from source cross join lateral jsonb_array_elements(source.value) item
    union all
    select target, cutoff, 'preferences', key, value from jsonb_each(old.snapshot->'contentV2'->'preferences');
  canonical := public.personal_growth_snapshot_from_delta(target);
  if exists (
    select from jsonb_each((old.snapshot - 'contentV2') || coalesce((old.snapshot->'contentV2') - 'preferences','{}'::jsonb)) s
    where (select jsonb_agg(item order by (item->>'id') collate "C") from jsonb_array_elements(s.value) item)
      is distinct from
      (select jsonb_agg(item order by (item->>'id') collate "C")
       from jsonb_array_elements(coalesce(canonical->s.key, canonical->'contentV2'->s.key)) item)
  ) or canonical->'contentV2'->'preferences' is distinct from old.snapshot->'contentV2'->'preferences'
    or not (old.snapshot ?& array['categories','tasks','records','days','deferrals','templates']) then
    raise exception 'Incremental cutover verification failed';
  end if;
  return cutoff;
end;
$$;

create function public.rollback_personal_growth_delta(target uuid, expected_revision integer)
returns integer language plpgsql set search_path = ''
as $$
declare current_revision integer;
begin
  if target is null or expected_revision is null or expected_revision < 0 then raise invalid_parameter_value; end if;
  perform public.personal_growth_lock(target);
  select revision into current_revision from public.personal_growth_delta_account where owner_id = target;
  if current_revision is distinct from expected_revision then raise serialization_failure; end if;
  if current_revision > 0 then
    insert into public.personal_growth_sync (owner_id,revision,snapshot)
      values (target,current_revision + 1,public.personal_growth_snapshot_from_delta(target))
    on conflict (owner_id) do update set revision = excluded.revision, snapshot = excluded.snapshot;
  end if;
  delete from public.personal_growth_delta_account where owner_id = target;
  return case when current_revision > 0 then current_revision + 1 else 0 end;
end;
$$;

revoke all on function public.pull_personal_growth_delta(uuid, integer, integer, bigint),
  public.push_personal_growth_delta(uuid, integer, text, integer, integer, jsonb),
  public.personal_growth_snapshot_from_delta(uuid),
  public.activate_personal_growth_delta(uuid, integer),
  public.rollback_personal_growth_delta(uuid, integer) from public, anon, authenticated;
grant execute on function public.pull_personal_growth_delta(uuid, integer, integer, bigint),
  public.push_personal_growth_delta(uuid, integer, text, integer, integer, jsonb) to authenticated;
commit;
