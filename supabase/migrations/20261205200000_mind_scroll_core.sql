create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.extension_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  device_name text not null check (char_length(device_name) between 1 and 80),
  extension_version text not null default '' check (char_length(extension_version) <= 64),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (id, user_id)
);

create table if not exists public.device_pairing_challenges (
  challenge_hash text primary key check (challenge_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  check (expires_at > created_at)
);

create index if not exists device_pairing_challenges_user_expiry_idx
  on public.device_pairing_challenges (user_id, expires_at);

create table if not exists public.extension_device_credentials (
  device_id uuid primary key references public.extension_devices (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  previous_token_hash text check (previous_token_hash is null or previous_token_hash ~ '^[0-9a-f]{64}$'),
  previous_valid_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_sessions (
  user_id uuid not null references public.profiles (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  device_id uuid not null,
  schema_version smallint not null default 1 check (schema_version = 1),
  platform text not null default 'youtube' check (platform = 'youtube'),
  started_at timestamptz not null,
  ended_at timestamptz,
  last_active_at timestamptz not null,
  active_ms bigint not null check (active_ms between 0 and 7776000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  primary key (user_id, id),
  foreign key (device_id, user_id) references public.extension_devices (id, user_id) on delete cascade,
  check (last_active_at >= started_at),
  check (ended_at is null or ended_at >= started_at)
);

create index if not exists activity_sessions_user_started_idx
  on public.activity_sessions (user_id, started_at desc);
create index if not exists activity_sessions_device_updated_idx
  on public.activity_sessions (device_id, updated_at);

create table if not exists public.activity_records (
  user_id uuid not null references public.profiles (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  device_id uuid not null,
  session_id text not null,
  schema_version smallint not null default 1 check (schema_version = 1),
  platform text not null default 'youtube' check (platform = 'youtube'),
  surface text not null check (surface in ('shorts', 'watch')),
  content_id text not null check (content_id ~ '^[A-Za-z0-9_-]{1,32}$'),
  playback_ms bigint not null check (playback_ms between 0 and 7776000000),
  started_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null,
  primary key (user_id, id),
  foreign key (user_id, session_id) references public.activity_sessions (user_id, id) on delete cascade,
  foreign key (device_id, user_id) references public.extension_devices (id, user_id) on delete cascade,
  check (ended_at is null or ended_at >= started_at)
);

create index if not exists activity_records_user_started_idx
  on public.activity_records (user_id, started_at desc);
create index if not exists activity_records_user_surface_started_idx
  on public.activity_records (user_id, surface, started_at desc);
create index if not exists activity_records_device_updated_idx
  on public.activity_records (device_id, updated_at);

create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  shorts_blocking_enabled boolean not null default false,
  privacy_preferences jsonb not null default '{}'::jsonb,
  notification_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sync_state (
  device_id uuid primary key references public.extension_devices (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_successful_sync_at timestamptz,
  sync_cursor timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (device_id, user_id) references public.extension_devices (id, user_id) on delete cascade
);

create index if not exists sync_state_user_idx on public.sync_state (user_id);

create or replace function public.keep_latest_activity_version()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.updated_at <= old.updated_at then
    return old;
  end if;
  return new;
end;
$$;

create trigger activity_sessions_keep_latest
  before update on public.activity_sessions
  for each row execute function public.keep_latest_activity_version();
create trigger activity_records_keep_latest
  before update on public.activity_records
  for each row execute function public.keep_latest_activity_version();

alter table public.profiles enable row level security;
alter table public.extension_devices enable row level security;
alter table public.device_pairing_challenges enable row level security;
alter table public.extension_device_credentials enable row level security;
alter table public.activity_sessions enable row level security;
alter table public.activity_records enable row level security;
alter table public.user_preferences enable row level security;
alter table public.sync_state enable row level security;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "devices_select_own" on public.extension_devices
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "devices_update_own" on public.extension_devices
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "sessions_select_own" on public.activity_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "sessions_insert_own" on public.activity_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "sessions_update_own" on public.activity_sessions
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "sessions_delete_own" on public.activity_sessions
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "activity_select_own" on public.activity_records
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "activity_insert_own" on public.activity_records
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "activity_update_own" on public.activity_records
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "activity_delete_own" on public.activity_records
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "preferences_select_own" on public.user_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "preferences_insert_own" on public.user_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "preferences_update_own" on public.user_preferences
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "preferences_delete_own" on public.user_preferences
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "sync_state_select_own" on public.sync_state
  for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.device_pairing_challenges from anon, authenticated;
revoke all on public.extension_device_credentials from anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.extension_devices to authenticated;
grant select, insert, update, delete on public.activity_sessions to authenticated;
grant select, insert, update, delete on public.activity_records to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select on public.sync_state to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80))
  on conflict (id) do update
    set display_name = excluded.display_name, updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.redeem_device_pairing(
  p_challenge_hash text,
  p_device_name text,
  p_extension_version text,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
  v_device_id uuid;
begin
  update public.device_pairing_challenges
  set consumed_at = now()
  where challenge_hash = p_challenge_hash
    and consumed_at is null
    and expires_at > now()
  returning user_id into v_user_id;

  if v_user_id is null then
    raise exception 'pairing code is invalid, expired, or already used';
  end if;

  insert into public.extension_devices (user_id, device_name, extension_version)
  values (
    v_user_id,
    left(coalesce(nullif(trim(p_device_name), ''), 'Chrome extension'), 80),
    left(coalesce(p_extension_version, ''), 64)
  )
  returning id into v_device_id;

  insert into public.extension_device_credentials (device_id, token_hash)
  values (v_device_id, p_token_hash);

  insert into public.sync_state (device_id, user_id)
  values (v_device_id, v_user_id);

  return jsonb_build_object('device_id', v_device_id, 'user_id', v_user_id);
end;
$$;

create or replace function public.rotate_device_credential(
  p_device_id uuid,
  p_presented_hash text,
  p_new_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_credential public.extension_device_credentials%rowtype;
begin
  perform 1 from public.extension_devices
  where id = p_device_id and revoked_at is null
  for update;
  if not found then return false; end if;

  select * into v_credential from public.extension_device_credentials
  where device_id = p_device_id for update;
  if not found then return false; end if;

  if p_presented_hash = v_credential.token_hash then
    update public.extension_device_credentials
    set previous_token_hash = v_credential.token_hash,
        previous_valid_until = now() + interval '5 minutes',
        token_hash = p_new_hash,
        updated_at = now()
    where device_id = p_device_id;
    return true;
  end if;

  if p_presented_hash = v_credential.previous_token_hash
    and v_credential.previous_valid_until > now() then
    update public.extension_device_credentials
    set token_hash = p_new_hash, updated_at = now()
    where device_id = p_device_id;
    return true;
  end if;
  return false;
end;
$$;

revoke all on function public.redeem_device_pairing(text, text, text, text) from public, anon, authenticated;
revoke all on function public.rotate_device_credential(uuid, text, text) from public, anon, authenticated;
grant execute on function public.redeem_device_pairing(text, text, text, text) to service_role;
grant execute on function public.rotate_device_credential(uuid, text, text) to service_role;
