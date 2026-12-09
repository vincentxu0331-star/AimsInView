begin;

create table public.personal_growth_sync (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object')
);

alter table public.personal_growth_sync enable row level security;
revoke all on public.personal_growth_sync from public, anon, authenticated;
grant select on public.personal_growth_sync to authenticated;

create policy personal_growth_sync_read on public.personal_growth_sync
  for select to authenticated using ((select auth.uid()) = owner_id);
create function public.save_personal_growth_sync(expected_owner uuid, expected_revision integer, next_snapshot jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_revision integer;
begin
  if auth.uid() is null or auth.uid() <> expected_owner then
    raise insufficient_privilege;
  end if;

  if expected_revision = 0 then
    insert into public.personal_growth_sync (owner_id, revision, snapshot)
      values (expected_owner, 1, next_snapshot)
      on conflict (owner_id) do nothing
      returning revision into saved_revision;
  else
    update public.personal_growth_sync
      set revision = revision + 1, snapshot = next_snapshot
      where owner_id = expected_owner and revision = expected_revision
      returning revision into saved_revision;
  end if;
  return saved_revision;
end;
$$;

revoke all on function public.save_personal_growth_sync(uuid, integer, jsonb) from public, anon;
grant execute on function public.save_personal_growth_sync(uuid, integer, jsonb) to authenticated;

commit;
