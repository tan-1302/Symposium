-- =============================================================================
-- Symposium AI-03 — generation job RPC functions.
-- Migration 020b — additive RPCs on top of generation_jobs table.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- create_generation_job — idempotent job creation (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.create_generation_job(
  p_workspace_id uuid,
  p_requested_by uuid,
  p_operation text,
  p_request jsonb,
  p_request_hash text,
  p_idempotency_key text,
  p_target_entity_type text,
  p_target_entity_id uuid,
  p_max_attempts integer default 3
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' as $$
declare
  v_job_id uuid;
  v_existing_id uuid;
begin
  select gj.id into v_existing_id
  from private.generation_jobs gj
  where gj.workspace_id = p_workspace_id
    and gj.idempotency_key = p_idempotency_key;

  if v_existing_id is not null then
    declare
      v_existing_hash text;
    begin
      select gj.request_hash into v_existing_hash
      from private.generation_jobs gj
      where gj.id = v_existing_id;

      if v_existing_hash is distinct from p_request_hash then
        raise exception 'Idempotency key % was used with a different request hash', p_idempotency_key;
      end if;
    end;
  else
    insert into private.generation_jobs (
      workspace_id, requested_by, operation, request, request_hash,
      idempotency_key, target_entity_type, target_entity_id, state, attempt,
      max_attempts, run_after, created_at, updated_at
    ) values (
      p_workspace_id, p_requested_by, p_operation, p_request, p_request_hash,
      p_idempotency_key, p_target_entity_type, p_target_entity_id,
      'queued', 0, p_max_attempts, now(), now(), now()
    )
    returning id into v_job_id;
    v_existing_id := v_job_id;
  end if;

  return query
  select gj.id, gj.workspace_id, gj.requested_by, gj.operation, gj.request, gj.request_hash,
    gj.idempotency_key, gj.target_entity_type, gj.target_entity_id, gj.state, gj.attempt,
    gj.max_attempts, gj.run_after, gj.lease_token, gj.lease_until,
    gj.cancellation_requested, gj.safe_error_code, gj.result_entity_type,
    gj.result_entity_id, gj.created_at, gj.updated_at
  from private.generation_jobs gj
  where gj.id = v_existing_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- cancel_generation_job — cooperative cancellation (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.cancel_generation_job(
  p_job_id uuid,
  p_lease_token uuid
) returns boolean language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
  v_existing_token uuid;
begin
  select gj.state, gj.lease_token into v_existing_state, v_existing_token
  from private.generation_jobs gj where gj.id = p_job_id;

  if v_existing_state is null then
    return false;
  end if;

  if v_existing_state in ('succeeded', 'failed', 'cancelled') then
    return false;
  end if;

  if v_existing_token is not null and v_existing_token is distinct from p_lease_token then
    return false;
  end if;

  update private.generation_jobs gj
  set state = 'cancelled',
      lease_token = null,
      lease_until = null,
      updated_at = now()
  where gj.id = p_job_id
    and gj.state not in ('succeeded', 'failed', 'cancelled');

  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- retry_generation_job — requeue a failed job (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.retry_generation_job(
  p_job_id uuid,
  p_workspace_id uuid
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
  v_existing_attempt integer;
  v_existing_max_attempts integer;
begin
  select gj.state, gj.attempt, gj.max_attempts
  into v_existing_state, v_existing_attempt, v_existing_max_attempts
  from private.generation_jobs gj
  where gj.id = p_job_id and gj.workspace_id = p_workspace_id;

  if v_existing_state is null then
    raise exception 'Job not found';
  end if;

  if v_existing_state not in ('failed', 'cancelled') then
    raise exception 'Job is not in a retryable state';
  end if;

  if v_existing_attempt >= v_existing_max_attempts then
    raise exception 'Retry attempts exhausted';
  end if;

  update private.generation_jobs gj
  set state = 'queued',
      attempt = v_existing_attempt,
      lease_token = null,
      lease_until = null,
      cancellation_requested = false,
      safe_error_code = null,
      run_after = now(),
      updated_at = now()
  where gj.id = p_job_id
    and gj.workspace_id = p_workspace_id;

  return query
  select gj.id, gj.workspace_id, gj.requested_by, gj.operation, gj.request, gj.request_hash,
    gj.idempotency_key, gj.target_entity_type, gj.target_entity_id, gj.state, gj.attempt,
    gj.max_attempts, gj.run_after, gj.lease_token, gj.lease_until,
    gj.cancellation_requested, gj.safe_error_code, gj.result_entity_type,
    gj.result_entity_id, gj.created_at, gj.updated_at
  from private.generation_jobs gj
  where gj.id = p_job_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- claim_generation_job — claim a job for processing (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.claim_generation_job(
  p_workspace_id uuid,
  p_worker_id uuid,
  p_lease_minutes integer default 30
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' as $$
declare
  v_lease_token uuid := gen_random_uuid();
  v_lease_until timestamptz := now() + (p_lease_minutes * interval '1 minute');
begin
  update private.generation_jobs gj
  set state = 'generating',
      attempt = gj.attempt + 1,
      lease_token = v_lease_token,
      lease_until = v_lease_until,
      updated_at = now()
  where gj.id = (
    select gj2.id from private.generation_jobs gj2
    where gj2.workspace_id = p_workspace_id
      and gj2.state = 'queued'
      and gj2.run_after <= now()
      and (gj2.lease_until is null or gj2.lease_until <= now())
      and not gj2.cancellation_requested
    order by gj2.run_after asc, gj2.created_at asc
    limit 1
    for update skip locked
  )
  returning
    gj.id, gj.workspace_id, gj.requested_by, gj.operation, gj.request, gj.request_hash,
    gj.idempotency_key, gj.target_entity_type, gj.target_entity_id, gj.state, gj.attempt,
    gj.max_attempts, gj.run_after, gj.lease_token, gj.lease_until,
    gj.cancellation_requested, gj.safe_error_code, gj.result_entity_type,
    gj.result_entity_id, gj.created_at, gj.updated_at
  into
    job_id, workspace_id, requested_by, operation, request, request_hash,
    idempotency_key, target_entity_type, target_entity_id, state, attempt,
    max_attempts, run_after, lease_token, lease_until,
    cancellation_requested, safe_error_code, result_entity_type,
    result_entity_id, created_at, updated_at;

  return;
end;
$$;

-- -----------------------------------------------------------------------------
-- heartbeat_generation_job — renew lease (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.heartbeat_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_lease_minutes integer default 30
) returns void language plpgsql set search_path = '' as $$
begin
  update private.generation_jobs gj
  set lease_until = now() + (p_lease_minutes * interval '1 minute'),
      updated_at = now()
  where gj.id = p_job_id
    and gj.lease_token = p_lease_token
    and gj.state = 'generating';
end;
$$;

-- -----------------------------------------------------------------------------
-- release_generation_job — release job with new state (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.release_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_new_state text,
  p_safe_error_code text default null
) returns void language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
  v_existing_token uuid;
begin
  select gj.state, gj.lease_token into v_existing_state, v_existing_token
  from private.generation_jobs gj where gj.id = p_job_id;

  if v_existing_state is null then
    return;
  end if;

  if v_existing_token is distinct from p_lease_token then
    return;
  end if;

  update private.generation_jobs gj
  set state = p_new_state,
      safe_error_code = coalesce(p_safe_error_code, gj.safe_error_code),
      lease_token = null,
      lease_until = null,
      updated_at = now()
  where gj.id = p_job_id
    and gj.lease_token = p_lease_token
    and gj.state not in ('succeeded', 'failed', 'cancelled');
end;
$$;

-- -----------------------------------------------------------------------------
-- reserve_quota — atomic reservation with limit enforcement (private impl)
-- -----------------------------------------------------------------------------

create or replace function private.reserve_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_reserved_units numeric default 0,
  p_expires_in_minutes integer default 60
) returns table (
  id uuid,
  user_id uuid,
  job_id uuid,
  reserved_units numeric,
  settled_units numeric,
  state text,
  expires_at timestamptz
) language plpgsql set search_path = '' as $$
declare
  v_reserved_units numeric := coalesce(p_reserved_units, 0);
  v_expires_at timestamptz := now() + (p_expires_in_minutes * interval '1 minute');
  v_concurrent_count integer;
  v_daily_units numeric;
  v_monthly_units numeric;
begin
  select count(*) into v_concurrent_count
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state = 'reserved'
    and qr.expires_at > now();

  if v_concurrent_count >= 3 then
    raise exception 'Concurrent generation quota exceeded for user %', p_user_id;
  end if;

  select coalesce(sum(qr.reserved_units), 0) into v_daily_units
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state in ('reserved', 'settled')
    and qr.created_at >= now() - interval '1 day';

  if v_daily_units + v_reserved_units > 100 then
    raise exception 'Daily generation quota exceeded for user %', p_user_id;
  end if;

  select coalesce(sum(qr.reserved_units), 0) into v_monthly_units
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state in ('reserved', 'settled')
    and qr.created_at >= now() - interval '1 month';

  if v_monthly_units + v_reserved_units > 1000 then
    raise exception 'Monthly generation quota exceeded for user %', p_user_id;
  end if;

  insert into private.quota_reservations (
    user_id, job_id, reserved_units, settled_units, state, expires_at,
    created_at, updated_at
  ) values (
    p_user_id, p_job_id, v_reserved_units, 0, 'reserved', v_expires_at,
    now(), now()
  )
  returning qr.id, qr.user_id, qr.job_id, qr.reserved_units, qr.settled_units, qr.state, qr.expires_at;

  return;
end;
$$;

-- -----------------------------------------------------------------------------
-- settle_quota — charge reserved units (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.settle_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_settled_units numeric default 0
) returns void language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
  v_existing_reserved numeric;
begin
  select qr.state, qr.reserved_units into v_existing_state, v_existing_reserved
  from private.quota_reservations qr
  where qr.user_id = p_user_id and qr.job_id = p_job_id;

  if v_existing_state is null then
    return;
  end if;

  if v_existing_state <> 'reserved' then
    return;
  end if;

  update private.quota_reservations qr
  set state = 'settled',
      settled_units = coalesce(p_settled_units, 0),
      updated_at = now()
  where qr.user_id = p_user_id
    and qr.job_id = p_job_id
    and qr.state = 'reserved';
end;
$$;

-- -----------------------------------------------------------------------------
-- release_quota — release unused reservation (private implementation)
-- -----------------------------------------------------------------------------

create or replace function private.release_quota(
  p_user_id uuid,
  p_job_id uuid
) returns void language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
begin
  select qr.state into v_existing_state
  from private.quota_reservations qr
  where qr.user_id = p_user_id and qr.job_id = p_job_id;

  if v_existing_state is null then
    return;
  end if;

  if v_existing_state <> 'reserved' then
    return;
  end if;

  update private.quota_reservations qr
  set state = 'released',
      updated_at = now()
  where qr.user_id = p_user_id
    and qr.job_id = p_job_id
    and qr.state = 'reserved';
end;
$$;

-- -----------------------------------------------------------------------------
-- account_api wrapper functions (exposed via PostgREST, SECURITY DEFINER)
-- -----------------------------------------------------------------------------

create or replace function account_api.create_generation_job(
  p_workspace_id uuid,
  p_requested_by uuid,
  p_operation text,
  p_request jsonb,
  p_request_hash text,
  p_idempotency_key text,
  p_target_entity_type text,
  p_target_entity_id uuid,
  p_max_attempts integer default 3
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' security definer as $$
begin
  return query
  select * from private.create_generation_job(
    p_workspace_id, p_requested_by, p_operation, p_request, p_request_hash,
    p_idempotency_key, p_target_entity_type, p_target_entity_id, p_max_attempts
  );
end;
$$;

create or replace function account_api.cancel_generation_job(
  p_job_id uuid,
  p_lease_token uuid
) returns boolean language plpgsql set search_path = '' security definer as $$
begin
  return private.cancel_generation_job(p_job_id, p_lease_token);
end;
$$;

create or replace function account_api.retry_generation_job(
  p_job_id uuid,
  p_workspace_id uuid
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' security definer as $$
begin
  return query
  select * from private.retry_generation_job(p_job_id, p_workspace_id);
end;
$$;

create or replace function account_api.claim_generation_job(
  p_workspace_id uuid,
  p_worker_id uuid,
  p_lease_minutes integer default 30
) returns table (
  job_id uuid,
  workspace_id uuid,
  requested_by uuid,
  operation text,
  request jsonb,
  request_hash text,
  idempotency_key text,
  target_entity_type text,
  target_entity_id uuid,
  state text,
  attempt integer,
  max_attempts integer,
  run_after timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean,
  safe_error_code text,
  result_entity_type text,
  result_entity_id uuid,
  created_at timestamptz,
  updated_at timestamptz
) language plpgsql set search_path = '' security definer as $$
begin
  return query
  select * from private.claim_generation_job(p_workspace_id, p_worker_id, p_lease_minutes);
end;
$$;

create or replace function account_api.heartbeat_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_lease_minutes integer default 30
) returns void language plpgsql set search_path = '' security definer as $$
begin
  perform private.heartbeat_generation_job(p_job_id, p_lease_token, p_lease_minutes);
end;
$$;

create or replace function account_api.release_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_new_state text,
  p_safe_error_code text default null
) returns void language plpgsql set search_path = '' security definer as $$
begin
  perform private.release_generation_job(p_job_id, p_lease_token, p_new_state, p_safe_error_code);
end;
$$;

create or replace function account_api.reserve_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_reserved_units numeric default 0,
  p_expires_in_minutes integer default 60
) returns table (
  id uuid,
  user_id uuid,
  job_id uuid,
  reserved_units numeric,
  settled_units numeric,
  state text,
  expires_at timestamptz
) language plpgsql set search_path = '' security definer as $$
begin
  return query
  select * from private.reserve_quota(p_user_id, p_job_id, p_reserved_units, p_expires_in_minutes);
end;
$$;

create or replace function account_api.settle_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_settled_units numeric default 0
) returns void language plpgsql set search_path = '' security definer as $$
begin
  perform private.settle_quota(p_user_id, p_job_id, p_settled_units);
end;
$$;

create or replace function account_api.release_quota(
  p_user_id uuid,
  p_job_id uuid
) returns void language plpgsql set search_path = '' security definer as $$
begin
  perform private.release_quota(p_user_id, p_job_id);
end;
$$;

-- Grant execute on account_api functions to service_role
grant execute on all functions in schema account_api to service_role;

commit;
