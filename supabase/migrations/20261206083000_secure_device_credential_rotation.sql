alter table public.extension_device_credentials
  add column if not exists rotation_id uuid,
  add column if not exists pending_token_hash text,
  add column if not exists pending_payload_hash text,
  add column if not exists pending_valid_until timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'extension_device_credentials_pending_hashes_check'
      and conrelid = 'public.extension_device_credentials'::regclass
  ) then
    alter table public.extension_device_credentials
      add constraint extension_device_credentials_pending_hashes_check
      check (
        (pending_token_hash is null or pending_token_hash ~ '^[0-9a-f]{64}$')
        and (pending_payload_hash is null or pending_payload_hash ~ '^[0-9a-f]{64}$')
      );
  end if;
end;
$$;

create or replace function public.sync_device_activity(
  p_device_id uuid,
  p_presented_hash text,
  p_rotation_id uuid,
  p_new_hash text,
  p_payload_hash text,
  p_extension_version text,
  p_sessions jsonb,
  p_activities jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_credential public.extension_device_credentials%rowtype;
  v_device public.extension_devices%rowtype;
  v_status text;
  v_synced_at timestamptz := now();
  v_session record;
  v_activity record;
  v_session_ids jsonb := '[]'::jsonb;
  v_activity_ids jsonb := '[]'::jsonb;
begin
  if p_device_id is null
    or p_presented_hash is null
    or p_presented_hash !~ '^[0-9a-f]{64}$'
    or p_rotation_id is null
    or p_new_hash is null
    or p_new_hash !~ '^[0-9a-f]{64}$'
    or p_payload_hash is null
    or p_payload_hash !~ '^[0-9a-f]{64}$'
    or p_sessions is null
    or jsonb_typeof(p_sessions) <> 'array'
    or p_activities is null
    or jsonb_typeof(p_activities) <> 'array' then
    return jsonb_build_object('status', 'rejected');
  end if;

  select *
  into v_device
  from public.extension_devices
  where id = p_device_id
  for update;
  if not found or v_device.revoked_at is not null then
    return jsonb_build_object('status', 'revoked');
  end if;

  select *
  into v_credential
  from public.extension_device_credentials
  where device_id = p_device_id
  for update;
  if not found then
    return jsonb_build_object('status', 'rejected');
  end if;

  for v_session in
    select *
    from jsonb_to_recordset(p_sessions) as r(
      id text,
      started_at bigint,
      ended_at bigint,
      last_active_at bigint,
      active_ms bigint,
      updated_at bigint
    )
  loop
    if v_session.id is null
      or char_length(v_session.id) not between 1 and 80
      or v_session.started_at is null
      or v_session.last_active_at is null
      or v_session.updated_at is null
      or v_session.active_ms is null
      or v_session.active_ms < 0
      or v_session.active_ms > 7776000000
      or v_session.last_active_at < v_session.started_at
      or (v_session.ended_at is not null and v_session.ended_at < v_session.started_at) then
      return jsonb_build_object('status', 'rejected');
    end if;
  end loop;

  for v_activity in
    select *
    from jsonb_to_recordset(p_activities) as r(
      id text,
      session_id text,
      surface text,
      content_id text,
      playback_ms bigint,
      started_at bigint,
      ended_at bigint,
      updated_at bigint
    )
  loop
    if v_activity.id is null
      or char_length(v_activity.id) not between 1 and 80
      or v_activity.session_id is null
      or char_length(v_activity.session_id) not between 1 and 80
      or v_activity.surface not in ('shorts', 'watch')
      or v_activity.content_id is null
      or v_activity.content_id !~ '^[A-Za-z0-9_-]{1,32}$'
      or v_activity.playback_ms is null
      or v_activity.playback_ms < 0
      or v_activity.playback_ms > 7776000000
      or v_activity.started_at is null
      or v_activity.updated_at is null
      or (v_activity.ended_at is not null and v_activity.ended_at < v_activity.started_at) then
      return jsonb_build_object('status', 'rejected');
    end if;
  end loop;

  if p_presented_hash = v_credential.token_hash then
    if v_credential.rotation_id = p_rotation_id
      and v_credential.pending_token_hash = p_new_hash
      and v_credential.pending_payload_hash = p_payload_hash
      and v_credential.pending_valid_until > v_synced_at then
      v_status := 'replayed';
    elsif v_credential.rotation_id = p_rotation_id then
      return jsonb_build_object('status', 'rejected');
    elsif p_new_hash = v_credential.token_hash then
      return jsonb_build_object('status', 'rejected');
    else
      v_status := 'rotated';
    end if;
  elsif p_presented_hash = v_credential.previous_token_hash
    and v_credential.pending_valid_until > v_synced_at
    and v_credential.rotation_id = p_rotation_id
    and v_credential.pending_token_hash = p_new_hash
    and v_credential.pending_payload_hash = p_payload_hash then
    v_status := 'replayed';
  else
    return jsonb_build_object('status', 'rejected');
  end if;

  for v_session in
    select *
    from jsonb_to_recordset(p_sessions) as r(
      id text,
      started_at bigint,
      ended_at bigint,
      last_active_at bigint,
      active_ms bigint,
      updated_at bigint
    )
  loop
    if v_session.id is null
      or char_length(v_session.id) not between 1 and 80
      or v_session.started_at is null
      or v_session.last_active_at is null
      or v_session.updated_at is null
      or v_session.active_ms is null
      or v_session.active_ms < 0
      or v_session.active_ms > 7776000000
      or v_session.last_active_at < v_session.started_at
      or (v_session.ended_at is not null and v_session.ended_at < v_session.started_at) then
      return jsonb_build_object('status', 'rejected');
    end if;

    insert into public.activity_sessions (
      user_id, id, device_id, schema_version, platform,
      started_at, ended_at, last_active_at, active_ms, updated_at
    )
    values (
      v_device.user_id,
      v_session.id,
      p_device_id,
      1,
      'youtube',
      to_timestamp(v_session.started_at::double precision / 1000.0),
      case when v_session.ended_at is null then null else to_timestamp(v_session.ended_at::double precision / 1000.0) end,
      to_timestamp(v_session.last_active_at::double precision / 1000.0),
      v_session.active_ms,
      to_timestamp(v_session.updated_at::double precision / 1000.0)
    )
    on conflict (user_id, id) do update
    set
      device_id = excluded.device_id,
      schema_version = excluded.schema_version,
      platform = excluded.platform,
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      last_active_at = excluded.last_active_at,
      active_ms = excluded.active_ms,
      updated_at = excluded.updated_at
    where public.activity_sessions.updated_at <= excluded.updated_at;

    v_session_ids := v_session_ids || jsonb_build_array(v_session.id);
  end loop;

  for v_activity in
    select *
    from jsonb_to_recordset(p_activities) as r(
      id text,
      session_id text,
      surface text,
      content_id text,
      playback_ms bigint,
      started_at bigint,
      ended_at bigint,
      updated_at bigint
    )
  loop
    if v_activity.id is null
      or char_length(v_activity.id) not between 1 and 80
      or v_activity.session_id is null
      or char_length(v_activity.session_id) not between 1 and 80
      or v_activity.surface not in ('shorts', 'watch')
      or v_activity.content_id is null
      or v_activity.content_id !~ '^[A-Za-z0-9_-]{1,32}$'
      or v_activity.playback_ms is null
      or v_activity.playback_ms < 0
      or v_activity.playback_ms > 7776000000
      or v_activity.started_at is null
      or v_activity.updated_at is null
      or (v_activity.ended_at is not null and v_activity.ended_at < v_activity.started_at) then
      return jsonb_build_object('status', 'rejected');
    end if;

    insert into public.activity_records (
      user_id, id, device_id, session_id, schema_version,
      platform, surface, content_id, playback_ms,
      started_at, ended_at, updated_at
    )
    values (
      v_device.user_id,
      v_activity.id,
      p_device_id,
      v_activity.session_id,
      1,
      'youtube',
      v_activity.surface,
      v_activity.content_id,
      v_activity.playback_ms,
      to_timestamp(v_activity.started_at::double precision / 1000.0),
      case when v_activity.ended_at is null then null else to_timestamp(v_activity.ended_at::double precision / 1000.0) end,
      to_timestamp(v_activity.updated_at::double precision / 1000.0)
    )
    on conflict (user_id, id) do update
    set
      device_id = excluded.device_id,
      session_id = excluded.session_id,
      schema_version = excluded.schema_version,
      platform = excluded.platform,
      surface = excluded.surface,
      content_id = excluded.content_id,
      playback_ms = excluded.playback_ms,
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      updated_at = excluded.updated_at
    where public.activity_records.updated_at <= excluded.updated_at;

    v_activity_ids := v_activity_ids || jsonb_build_array(v_activity.id);
  end loop;

  if v_status = 'rotated' then
    update public.extension_device_credentials
    set previous_token_hash = v_credential.token_hash,
        previous_valid_until = v_synced_at + interval '5 minutes',
        token_hash = p_new_hash,
        rotation_id = p_rotation_id,
        pending_token_hash = p_new_hash,
        pending_payload_hash = p_payload_hash,
        pending_valid_until = v_synced_at + interval '24 hours',
        updated_at = v_synced_at
    where device_id = p_device_id;
  end if;

  update public.extension_devices
  set
    extension_version = left(coalesce(nullif(p_extension_version, ''), extension_version), 64),
    last_seen_at = v_synced_at
  where id = p_device_id;

  insert into public.sync_state (
    device_id,
    user_id,
    last_successful_sync_at,
    sync_cursor,
    updated_at
  )
  values (
    p_device_id,
    v_device.user_id,
    v_synced_at,
    v_synced_at,
    v_synced_at
  )
  on conflict (device_id) do update
  set
    last_successful_sync_at = excluded.last_successful_sync_at,
    sync_cursor = excluded.sync_cursor,
    updated_at = excluded.updated_at;

  return jsonb_build_object(
    'status', v_status,
    'synced_at', v_synced_at,
    'session_ids', v_session_ids,
    'activity_ids', v_activity_ids
  );
end;
$$;

revoke all on function public.sync_device_activity(
  uuid, text, uuid, text, text, text, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.sync_device_activity(
  uuid, text, uuid, text, text, text, jsonb, jsonb
) to service_role;

revoke all on function public.rotate_device_credential(uuid, text, text)
  from public, anon, authenticated, service_role;
