begin;

-- Keep a single compare-and-swap revision across both client versions.
create function public.write_personal_growth_snapshot(expected_owner uuid, expected_revision integer,
  next_snapshot jsonb, include_content boolean)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  saved_revision integer;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_owner then
    raise insufficient_privilege;
  end if;

  if jsonb_typeof(next_snapshot) is distinct from 'object' or
    (include_content and (
      jsonb_typeof(next_snapshot->'contentV2') is distinct from 'object' or
      jsonb_typeof(next_snapshot->'contentV2'->'quickNotes') is distinct from 'array' or
      jsonb_typeof(next_snapshot->'contentV2'->'countdowns') is distinct from 'array' or
      jsonb_typeof(next_snapshot->'contentV2'->'preferences') is distinct from 'object'
    )) then
    raise invalid_parameter_value;
  end if;

  if not include_content then
    next_snapshot := next_snapshot - 'contentV2';
  end if;
  if expected_revision = 0 then
    insert into public.personal_growth_sync (owner_id, revision, snapshot)
      values (expected_owner, 1, next_snapshot)
      on conflict (owner_id) do nothing
      returning revision into saved_revision;
  else
    update public.personal_growth_sync
      set revision = revision + 1,
          snapshot = case when not include_content and snapshot ? 'contentV2'
            then jsonb_set(next_snapshot, '{contentV2}', snapshot->'contentV2') else next_snapshot end
      where owner_id = expected_owner and revision = expected_revision
      returning revision into saved_revision;
  end if;
  return saved_revision;
end;
$$;

revoke all on function public.write_personal_growth_snapshot(uuid, integer, jsonb, boolean) from public, anon, authenticated;

create or replace function public.save_personal_growth_sync(expected_owner uuid, expected_revision integer, next_snapshot jsonb)
returns integer
language sql
security definer
set search_path = ''
as $$ select public.write_personal_growth_snapshot(expected_owner, expected_revision, next_snapshot, false) $$;

create function public.save_personal_growth_sync_v2(expected_owner uuid, expected_revision integer, next_snapshot jsonb)
returns integer
language sql
security definer
set search_path = ''
as $$ select public.write_personal_growth_snapshot(expected_owner, expected_revision, next_snapshot, true) $$;

revoke all on function public.save_personal_growth_sync_v2(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_personal_growth_sync_v2(uuid, integer, jsonb) to authenticated;

commit;
