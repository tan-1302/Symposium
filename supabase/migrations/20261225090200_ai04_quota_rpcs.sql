-- =============================================================================
-- Symposium AI-04 — quota reservation, settlement and release RPCs.
-- Migration 020c — additive RPCs on top of quota_reservations table.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- reserve_quota — atomic reservation with limit enforcement
-- -----------------------------------------------------------------------------

create or replace function private.reserve_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_reserved_units numeric default 0,
  p_expires_in_minutes integer default 60
)
returns table (
  id uuid,
  user_id uuid,
  job_id uuid,
  reserved_units numeric,
  settled_units numeric,
  state text,
  expires_at timestamptz
)
language plpgsql
set search_path = ''
as $$
declare
  v_reserved_units numeric := coalesce(p_reserved_units, 0);
  v_expires_at timestamptz := now() + (p_expires_in_minutes * interval '1 minute');
  v_concurrent_count integer;
  v_daily_units numeric;
  v_monthly_units numeric;
begin
  -- Enforce concurrent-generation limit per user (max 3 concurrent reservations)
  select count(*) into v_concurrent_count
  from private.quota_reservations
  where user_id = p_user_id
    and state = 'reserved'
    and expires_at > now();

  if v_concurrent_count >= 3 then
    raise exception 'Concurrent generation quota exceeded for user %', p_user_id;
  end if;

  -- Enforce daily limit (100 units per user per day)
  select coalesce(sum(reserved_units), 0) into v_daily_units
  from private.quota_reservations
  where user_id = p_user_id
    and state in ('reserved', 'settled')
    and created_at >= now() - interval '1 day';

  if v_daily_units + v_reserved_units > 100 then
    raise exception 'Daily generation quota exceeded for user %', p_user_id;
  end if;

  -- Enforce monthly limit (1000 units per user per month)
  select coalesce(sum(reserved_units), 0) into v_monthly_units
  from private.quota_reservations
  where user_id = p_user_id
    and state in ('reserved', 'settled')
    and created_at >= now() - interval '1 month';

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
  returning id, user_id, job_id, reserved_units, settled_units, state, expires_at;

  return;
end;
$$;

-- -----------------------------------------------------------------------------
-- settle_quota — charge reserved units after provider execution
-- -----------------------------------------------------------------------------

create or replace function private.settle_quota(
  p_user_id uuid,
  p_job_id uuid,
  p_settled_units numeric default 0
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_existing_state text;
  v_existing_reserved numeric;
begin
  select state, reserved_units into v_existing_state, v_existing_reserved
  from private.quota_reservations
  where user_id = p_user_id and job_id = p_job_id;

  if v_existing_state is null then
    return;
  end if;

  if v_existing_state <> 'reserved' then
    -- Already settled, released or expired; idempotent no-op.
    return;
  end if;

  update private.quota_reservations
  set state = 'settled',
      settled_units = coalesce(p_settled_units, 0),
      updated_at = now()
  where user_id = p_user_id
    and job_id = p_job_id
    and state = 'reserved';
end;
$$;

-- -----------------------------------------------------------------------------
-- release_quota — release unused reservation
-- -----------------------------------------------------------------------------

create or replace function private.release_quota(
  p_user_id uuid,
  p_job_id uuid
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_existing_state text;
begin
  select state into v_existing_state
  from private.quota_reservations
  where user_id = p_user_id and job_id = p_job_id;

  if v_existing_state is null then
    return;
  end if;

  if v_existing_state <> 'reserved' then
    return;
  end if;

  update private.quota_reservations
  set state = 'released',
      updated_at = now()
  where user_id = p_user_id
    and job_id = p_job_id
    and state = 'reserved';
end;
$$;

commit;
