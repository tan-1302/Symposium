-- =============================================================================
-- Symposium AI-03/AI-04 — durable generation jobs, cache, quotas, usage.
-- Migration 020 — forward-only, all prior migrations untouched.
-- =============================================================================
-- Security model:
--   * generation_jobs, generation_cache, quota_reservations, usage_logs live
--     in `private` (never exposed through PostgREST); RLS enabled;
--     browser roles receive no grants;
--   * narrow RPCs expose safe job status and creation to authenticated actors;
--   * workers use service-role client with explicit per-job workspace verification.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- generation_jobs (private)
-- -----------------------------------------------------------------------------

create table private.generation_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  requested_by uuid not null references auth.users(id),
  operation text not null check (operation in (
    'observation', 'connection', 'enrich_self', 'analyze_string',
    'suggest_links', 'refresh'
  )),
  request jsonb not null,
  request_hash text not null,
  idempotency_key text not null,
  target_entity_type text check (target_entity_type in ('observation', 'connection')),
  target_entity_id uuid,
  state text not null default 'queued'
    check (state in (
      'queued', 'retrieving', 'generating', 'validating', 'publishing',
      'retry_wait', 'succeeded', 'failed', 'cancelled'
    )),
  attempt integer not null default 0 check (attempt >= 0),
  max_attempts integer not null default 3 check (max_attempts > 0),
  run_after timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  cancellation_requested boolean not null default false,
  safe_error_code text,
  result_entity_type text check (result_entity_type in ('observation', 'connection')),
  result_entity_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (idempotency_key, workspace_id)
);

create index idx_generation_jobs_workspace_state
  on private.generation_jobs (workspace_id, state);
create index idx_generation_jobs_workspace_run_after
  on private.generation_jobs (workspace_id, run_after);
create index idx_generation_jobs_lease_until
  on private.generation_jobs (lease_until) where state = 'generating';
create index idx_generation_jobs_idempotency
  on private.generation_jobs (idempotency_key, workspace_id);

-- -----------------------------------------------------------------------------
-- generation_cache (private)
-- -----------------------------------------------------------------------------

create table private.generation_cache (
  workspace_id uuid not null references public.workspaces(id),
  cache_key text not null,
  operation text not null check (operation in (
    'observation', 'connection', 'enrich_self', 'analyze_string',
    'suggest_links', 'refresh'
  )),
  artifact_entity_type text check (artifact_entity_type in ('observation', 'connection')),
  artifact_entity_id uuid,
  created_at timestamptz not null default now(),
  primary key (workspace_id, cache_key),
  composite key (workspace_id, cache_key) references public.workspaces(id)
);

create index idx_generation_cache_workspace
  on private.generation_cache (workspace_id);

-- -----------------------------------------------------------------------------
-- quota_reservations (private)
-- -----------------------------------------------------------------------------

create table private.quota_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  job_id uuid references private.generation_jobs(id),
  reserved_units numeric not null default 0 check (reserved_units >= 0),
  settled_units numeric not null default 0 check (settled_units >= 0),
  state text not null default 'reserved'
    check (state in ('reserved', 'settled', 'released', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id)
);

create index idx_quota_reservations_user_state
  on private.quota_reservations (user_id, state);
create index idx_quota_reservations_expires_at
  on private.quota_reservations (expires_at);

-- -----------------------------------------------------------------------------
-- usage_logs (private)
-- -----------------------------------------------------------------------------

create table private.usage_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  user_id uuid not null references auth.users(id),
  job_id uuid references private.generation_jobs(id),
  attempt_id integer not null default 0 check (attempt_id >= 0),
  provider text not null default 'groq' check (provider = 'groq'),
  model text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  total_tokens integer not null default 0 check (total_tokens >= 0),
  estimated_cost numeric,
  charge_status text not null default 'pending'
    check (charge_status in ('pending', 'settled', 'refunded', 'waived')),
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  composite key (workspace_id, id) references public.workspaces(id)
);

create index idx_usage_logs_workspace_created
  on private.usage_logs (workspace_id, created_at);
create index idx_usage_logs_user_created
  on private.usage_logs (user_id, created_at);
create index idx_usage_logs_job_attempt
  on private.usage_logs (job_id, attempt_id);

-- -----------------------------------------------------------------------------
-- RLS: private schema tables — no browser grants
-- -----------------------------------------------------------------------------

alter table private.generation_jobs enable row level security;
alter table private.generation_cache enable row level security;
alter table private.quota_reservations enable row level security;
alter table private.usage_logs enable row level security;

-- Workers and server services use service-role client with explicit workspace
-- verification; authenticated roles receive no direct grants.

-- -----------------------------------------------------------------------------
-- Helper functions for lease management
-- -----------------------------------------------------------------------------

create or replace function private.claim_generation_job(
  p_workspace_id uuid,
  p_worker_id uuid,
  p_lease_minutes integer default 30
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
  v_lease_token uuid := gen_random_uuid();
  v_lease_until timestamptz := now() + (p_lease_minutes * interval '1 minute');
begin
  update private.generation_jobs
  set
    state = 'generating',
    attempt = attempt + 1,
    lease_token = v_lease_token,
    lease_until = v_lease_until,
    updated_at = now()
  where id = (
    select id from private.generation_jobs
    where workspace_id = p_workspace_id
      and state = 'queued'
      and run_after <= now()
      and (lease_until is null or lease_until <= now())
      and not cancellation_requested
    order by run_after asc, created_at asc
    limit 1
    for update skip locked
  )
  returning
    id, workspace_id, requested_by, operation, request, request_hash,
    idempotency_key, target_entity_type, target_entity_id, state, attempt,
    max_attempts, run_after, lease_token, lease_until,
    cancellation_requested, safe_error_code, result_entity_type,
    result_entity_id, created_at, updated_at
  into
    job_id, workspace_id, requested_by, operation, request, request_hash,
    idempotency_key, target_entity_type, target_entity_id, state, attempt,
    max_attempts, run_after, lease_token, lease_until,
    cancellation_requested, safe_error_code, result_entity_type,
    result_entity_id, created_at, updated_at;

  return;
end;
$$;

create or replace function private.release_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_new_state text,
  p_safe_error_code text default null
)
returns void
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
    return;
  end if;

  if v_existing_token is distinct from p_lease_token then
    -- Stale lease: do not touch the job.
    return;
  end if;

  update private.generation_jobs
  set state = p_new_state,
      safe_error_code = coalesce(p_safe_error_code, safe_error_code),
      lease_token = null,
      lease_until = null,
      updated_at = now()
  where id = p_job_id
    and lease_token = p_lease_token
    and state not in ('succeeded', 'failed', 'cancelled');
end;
$$;

-- -----------------------------------------------------------------------------
-- Helper: heartbeat lease
-- -----------------------------------------------------------------------------

create or replace function private.heartbeat_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_lease_minutes integer default 30
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update private.generation_jobs
  set lease_until = now() + (p_lease_minutes * interval '1 minute'),
      updated_at = now()
  where id = p_job_id
    and lease_token = p_lease_token
    and state = 'generating';
end;
$$;

commit;
