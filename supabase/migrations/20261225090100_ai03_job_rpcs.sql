-- =============================================================================
-- Symposium AI-03 — generation job RPC functions.
-- Migration 020b — additive RPCs on top of generation_jobs table.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- create_generation_job — idempotent job creation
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
)
returns table (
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
)
language plpgsql
set search_path = ''
as $$
declare
  v_job_id uuid;
  v_existing_id uuid;
begin
  -- Idempotency: same key returns existing job; different payload = conflict.
  select id into v_existing_id
  from private.generation_jobs
  where workspace_id = p_workspace_id
    and idempotency_key = p_idempotency_key;

  if v_existing_id is not null then
    -- Verify same hash; different request = conflict
    declare
      v_existing_hash text;
    begin
      select request_hash into v_existing_hash
      from private.generation_jobs where id = v_existing_id;

      if v_existing_hash is distinct from p_request_hash then
        raise exception 'Idempotency key "%" was used with a different request hash', p_idempotency_key;
      end if;
    end;

    -- Return existing job
    return query
    select id, workspace_id, requested_by, operation, request, request_hash,
      idempotency_key, target_entity_type, target_entity_id, state, attempt,
      max_attempts, run_after, lease_token, lease_until,
      cancellation_requested, safe_error_code, result_entity_type,
      result_entity_id, created_at, updated_at
    from private.generation_jobs where id = v_existing_id;
    return;
  end;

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

  return query
  select id, workspace_id, requested_by, operation, request, request_hash,
    idempotency_key, target_entity_type, target_entity_id, state, attempt,
    max_attempts, run_after, lease_token, lease_until,
    cancellation_requested, safe_error_code, result_entity_type,
    result_entity_id, created_at, updated_at
  from private.generation_jobs where id = v_job_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- cancel_generation_job — cooperative cancellation
-- -----------------------------------------------------------------------------

create or replace function private.cancel_generation_job(
  p_job_id uuid,
  p_lease_token uuid
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_existing_state text;
  v_existing_token uuid;
begin
  select state, lease_token into v_existing_state, v_existing_token
  from private.generation_jobs where id = p_job_id;

  if v_existing_state is null then
    return false;
  end if;

  if v_existing_state in ('succeeded', 'failed', 'cancelled') then
    return false;
  end if;

  -- Only the lease holder or an unleased job can be cancelled.
  if v_existing_token is not null and v_existing_token is distinct from p_lease_token then
    return false;
  end if;

  update private.generation_jobs
  set state = 'cancelled',
      lease_token = null,
      lease_until = null,
      updated_at = now()
  where id = p_job_id
    and state not in ('succeeded', 'failed', 'cancelled');

  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- retry_generation_job — requeue a failed job
-- -----------------------------------------------------------------------------

create or replace function private.retry_generation_job(
  p_job_id uuid,
  p_workspace_id uuid
)
returns table (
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
)
language plpgsql
set search_path = ''
as $$
declare
  v_existing_state text;
  v_existing_attempt integer;
  v_existing_max_attempts integer;
begin
  select state, attempt, max_attempts
  into v_existing_state, v_existing_attempt, v_existing_max_attempts
  from private.generation_jobs
  where id = p_job_id and workspace_id = p_workspace_id;

  if v_existing_state is null then
    raise exception 'Job not found';
  end if;

  if v_existing_state not in ('failed', 'cancelled') then
    raise exception 'Job is not in a retryable state';
  end if;

  if v_existing_attempt >= v_existing_max_attempts then
    raise exception 'Retry attempts exhausted';
  end if;

  update private.generation_jobs
  set state = 'queued',
      attempt = v_existing_attempt,
      lease_token = null,
      lease_until = null,
      cancellation_requested = false,
      safe_error_code = null,
      run_after = now(),
      updated_at = now()
  where id = p_job_id
    and workspace_id = p_workspace_id;

  return query
  select id, workspace_id, requested_by, operation, request, request_hash,
    idempotency_key, target_entity_type, target_entity_id, state, attempt,
    max_attempts, run_after, lease_token, lease_until,
    cancellation_requested, safe_error_code, result_entity_type,
    result_entity_id, created_at, updated_at
  from private.generation_jobs where id = p_job_id;
end;
$$;

commit;
