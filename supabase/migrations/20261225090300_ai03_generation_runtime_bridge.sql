-- =============================================================================
-- Symposium AI-03 runtime bridge fixes
-- -----------------------------------------------------------------------------
-- Forward-only migration 023. Repairs integration defects discovered during
-- FE-12B while keeping the private schema unexposed and service-role-only
-- generation RPCs inaccessible to browser roles.
--
-- 1. Research stage validation accepts the authoritative RichBlocks contract
--    ({schemaVersion: 1, blocks: [...]}) while retaining legacy raw-array
--    compatibility. Stage 2 remains stored in full on the immutable revision and
--    disclosed only through the per-user, per-revision reveal projection.
-- 2. Generation job lifecycle RPCs: correct reserved-quota RETURNING, serialize
--    per-user reservations, reclaim expired leases/retry_wait jobs, allow
--    cooperative cancellation while generating, and support job listing/detail
--    for the server API.
-- 3. Service-role-only account_api wrappers for job detail/listing, target
--    context, cancellation-safe publication/finalization, cache, quota detail
--    and usage logging. All existing generation wrappers are revoked from
--    public/anon/authenticated and granted only to service_role.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Authoritative RichBlocks validation (stage 1 / stage 2)
-- -----------------------------------------------------------------------------

create or replace function private.assert_rich_blocks(p_value jsonb, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_blocks jsonb;
begin
  if p_value is null then
    raise exception '% is required', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if pg_catalog.jsonb_typeof(p_value) = 'object' then
    if not (p_value ? 'schemaVersion') or not (p_value ? 'blocks') then
      raise exception '% must be a versioned rich block document', p_label
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    if pg_catalog.jsonb_typeof(p_value->'schemaVersion') <> 'number'
       or (p_value->>'schemaVersion') !~ '^1$' then
      raise exception '% has an unsupported schema version', p_label
        using errcode = 'SY005', detail = 'unsupported_schema_version';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_object_keys(p_value) as k(key)
       where k.key not in ('schemaVersion', 'blocks')
    ) then
      raise exception '% has unexpected fields', p_label
        using errcode = 'SY006', detail = 'unexpected_input_field';
    end if;
    if pg_catalog.jsonb_typeof(p_value->'blocks') <> 'array' then
      raise exception '% blocks must be an array', p_label
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    v_blocks := p_value->'blocks';
  elsif pg_catalog.jsonb_typeof(p_value) = 'array' then
    -- Legacy raw block array retained for compatibility with earlier fixtures.
    v_blocks := p_value;
  else
    raise exception '% must be an array of rich blocks', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if pg_catalog.jsonb_array_length(v_blocks) > 200 then
    raise exception '% has too many blocks', p_label
      using errcode = 'SY005', detail = 'document_too_large';
  end if;

  if exists (
    select 1
      from pg_catalog.jsonb_array_elements(v_blocks) as e(value)
     where pg_catalog.jsonb_typeof(e.value) <> 'object'
        or pg_catalog.jsonb_typeof(e.value->'type') is distinct from 'string'
  ) then
    raise exception '% contains an invalid block', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;
end;
$$;

create or replace function private.assert_rich_block_list(p_value jsonb, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_entry jsonb;
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'array' then
    raise exception '% must be an array of rich block documents', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if pg_catalog.jsonb_array_length(p_value) > 100 then
    raise exception '% has too many entries', p_label
      using errcode = 'SY005', detail = 'document_too_large';
  end if;

  for v_entry in
    select e.value from pg_catalog.jsonb_array_elements(p_value) as e(value)
  loop
    -- Accepts the authoritative RichBlocks document and legacy raw block arrays.
    perform private.assert_rich_blocks(v_entry, p_label);
  end loop;
end;
$$;

create or replace function private.assert_research_stage(p_stage jsonb, p_stage_no integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_stage1_required text[] := array[
    'schemaVersion', 'originators', 'historicalPeriod', 'originalContext',
    'significance', 'bottleneck', 'problemStatement', 'investigationQuestions',
    'sourceIds'
  ];
  v_stage2_required text[] := array[
    'schemaVersion', 'coreSolution', 'mechanism', 'timeline', 'originalBreakthrough',
    'intermediateWorkarounds', 'modernDevelopments', 'limitations',
    'crossDimensionalFraming', 'claims', 'sourceIds'
  ];
  v_originator jsonb;
  v_timeline jsonb;
  v_claim jsonb;
  v_relationship jsonb;
begin
  if p_stage is null or pg_catalog.jsonb_typeof(p_stage) <> 'object' then
    raise exception 'research stage % must be an object', p_stage_no
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if pg_catalog.jsonb_typeof(p_stage->'schemaVersion') is distinct from 'number'
     or (p_stage->>'schemaVersion') !~ '^1$' then
    raise exception 'unsupported research schema version'
      using errcode = 'SY005', detail = 'unsupported_schema_version';
  end if;

  if p_stage_no = 1 then
    if not (p_stage ?& v_stage1_required) then
      raise exception 'stage 1 is missing a required section'
        using errcode = 'SY005', detail = 'missing_research_section';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_object_keys(p_stage) as k(key)
       where k.key <> all (v_stage1_required)
    ) then
      raise exception 'unexpected stage 1 field'
        using errcode = 'SY006', detail = 'unexpected_input_field';
    end if;

    if pg_catalog.jsonb_typeof(p_stage->'originators') <> 'array' then
      raise exception 'stage 1 originators must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    for v_originator in
      select e.value from pg_catalog.jsonb_array_elements(p_stage->'originators') as e(value)
    loop
      if pg_catalog.jsonb_typeof(v_originator) <> 'object'
         or pg_catalog.jsonb_typeof(v_originator->'name') is distinct from 'string'
         or coalesce(btrim(v_originator->>'name'), '') = '' then
        raise exception 'stage 1 originator is invalid'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      perform private.assert_rich_blocks(v_originator->'context', 'stage1.originator.context');
      perform private.assert_uuid_string_array(v_originator->'sourceIds', 'stage1.originator.sourceIds');
    end loop;

    if pg_catalog.jsonb_typeof(p_stage->'historicalPeriod') not in ('string', 'null') then
      raise exception 'stage 1 historicalPeriod must be a string or null'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;

    perform private.assert_rich_blocks(p_stage->'originalContext', 'stage1.originalContext');
    perform private.assert_rich_blocks(p_stage->'significance', 'stage1.significance');
    perform private.assert_rich_blocks(p_stage->'bottleneck', 'stage1.bottleneck');
    perform private.assert_rich_blocks(p_stage->'problemStatement', 'stage1.problemStatement');
    perform private.assert_rich_block_list(p_stage->'investigationQuestions', 'stage1.investigationQuestions');
    perform private.assert_uuid_string_array(p_stage->'sourceIds', 'stage1.sourceIds');
    return;
  end if;

  if p_stage_no = 2 then
    if not (p_stage ?& v_stage2_required) then
      raise exception 'stage 2 is missing a required section'
        using errcode = 'SY005', detail = 'missing_research_section';
    end if;
    if exists (
      select 1 from pg_catalog.jsonb_object_keys(p_stage) as k(key)
       where k.key <> all (v_stage2_required || array['relationshipDetails'])
    ) then
      raise exception 'unexpected stage 2 field'
        using errcode = 'SY006', detail = 'unexpected_input_field';
    end if;

    perform private.assert_rich_blocks(p_stage->'coreSolution', 'stage2.coreSolution');
    perform private.assert_rich_blocks(p_stage->'mechanism', 'stage2.mechanism');
    if p_stage->'originalBreakthrough' is not null
       and pg_catalog.jsonb_typeof(p_stage->'originalBreakthrough') <> 'null' then
      perform private.assert_rich_blocks(p_stage->'originalBreakthrough', 'stage2.originalBreakthrough');
    end if;
    perform private.assert_rich_block_list(p_stage->'intermediateWorkarounds', 'stage2.intermediateWorkarounds');
    perform private.assert_rich_block_list(p_stage->'modernDevelopments', 'stage2.modernDevelopments');
    perform private.assert_rich_block_list(p_stage->'limitations', 'stage2.limitations');
    perform private.assert_rich_block_list(p_stage->'crossDimensionalFraming', 'stage2.crossDimensionalFraming');

    if pg_catalog.jsonb_typeof(p_stage->'timeline') <> 'array' then
      raise exception 'stage 2 timeline must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    for v_timeline in
      select e.value from pg_catalog.jsonb_array_elements(p_stage->'timeline') as e(value)
    loop
      if pg_catalog.jsonb_typeof(v_timeline) <> 'object'
         or pg_catalog.jsonb_typeof(v_timeline->'period') is distinct from 'string'
         or coalesce(btrim(v_timeline->>'period'), '') = '' then
        raise exception 'stage 2 timeline entry is invalid'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      perform private.assert_rich_blocks(v_timeline->'event', 'stage2.timeline.event');
      perform private.assert_uuid_string_array(v_timeline->'sourceIds', 'stage2.timeline.sourceIds');
    end loop;

    if pg_catalog.jsonb_typeof(p_stage->'claims') <> 'array' then
      raise exception 'stage 2 claims must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    for v_claim in
      select e.value from pg_catalog.jsonb_array_elements(p_stage->'claims') as e(value)
    loop
      if pg_catalog.jsonb_typeof(v_claim) <> 'object'
         or (v_claim->>'evidenceType') not in ('fact', 'interpretation', 'hypothesis', 'analogy')
         or (v_claim->>'verification') not in ('supported', 'partial', 'uncertain') then
        raise exception 'stage 2 claim is invalid'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      perform private.assert_rich_blocks(v_claim->'text', 'stage2.claim.text');
      perform private.assert_uuid_string_array(v_claim->'sourceIds', 'stage2.claim.sourceIds');
    end loop;

    perform private.assert_uuid_string_array(p_stage->'sourceIds', 'stage2.sourceIds');

    if p_stage ? 'relationshipDetails'
       and pg_catalog.jsonb_typeof(p_stage->'relationshipDetails') <> 'null' then
      v_relationship := p_stage->'relationshipDetails';
      if pg_catalog.jsonb_typeof(v_relationship) <> 'object' then
        raise exception 'stage 2 relationshipDetails must be an object or null'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      if exists (
        select 1 from pg_catalog.jsonb_object_keys(v_relationship) as k(key)
         where k.key not in ('sharedPrinciples', 'similarities', 'differences', 'analogyLimits', 'evidence')
      ) then
        raise exception 'unexpected relationshipDetails field'
          using errcode = 'SY006', detail = 'unexpected_input_field';
      end if;
      perform private.assert_rich_block_list(v_relationship->'sharedPrinciples', 'stage2.relationshipDetails.sharedPrinciples');
      perform private.assert_rich_block_list(v_relationship->'similarities', 'stage2.relationshipDetails.similarities');
      perform private.assert_rich_block_list(v_relationship->'differences', 'stage2.relationshipDetails.differences');
      perform private.assert_rich_block_list(v_relationship->'analogyLimits', 'stage2.relationshipDetails.analogyLimits');
      if pg_catalog.jsonb_typeof(v_relationship->'evidence') <> 'array' then
        raise exception 'relationshipDetails evidence must be an array'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      for v_claim in
        select e.value from pg_catalog.jsonb_array_elements(v_relationship->'evidence') as e(value)
      loop
        if pg_catalog.jsonb_typeof(v_claim) <> 'object' then
          raise exception 'relationshipDetails evidence entry is invalid'
            using errcode = 'SY005', detail = 'invalid_research_document';
        end if;
        perform private.assert_rich_blocks(v_claim->'claim', 'stage2.relationshipDetails.evidence.claim');
        perform private.assert_uuid_string_array(v_claim->'sourceIds', 'stage2.relationshipDetails.evidence.sourceIds');
        if v_claim ? 'caveat' and pg_catalog.jsonb_typeof(v_claim->'caveat') <> 'null' then
          perform private.assert_rich_blocks(v_claim->'caveat', 'stage2.relationshipDetails.evidence.caveat');
        end if;
      end loop;
    end if;
    return;
  end if;

  raise exception 'unsupported research stage'
    using errcode = 'SY006', detail = 'invalid_research_stage';
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Generation job lifecycle fixes
-- -----------------------------------------------------------------------------

-- Reclaim expired leases and retry_wait jobs in addition to fresh queued jobs.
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
  v_lease_token uuid := pg_catalog.gen_random_uuid();
  v_lease_until timestamptz := pg_catalog.now() + (p_lease_minutes * interval '1 minute');
begin
  update private.generation_jobs gj
  set state = 'generating',
      attempt = gj.attempt + 1,
      lease_token = v_lease_token,
      lease_until = v_lease_until,
      updated_at = pg_catalog.now()
  where gj.id = (
    select candidate.id
      from private.generation_jobs candidate
     where (p_workspace_id is null or candidate.workspace_id = p_workspace_id)
       and not candidate.cancellation_requested
       and (
         (candidate.state in ('queued', 'retry_wait') and candidate.run_after <= pg_catalog.now())
         or (candidate.state = 'generating' and candidate.lease_until is not null and candidate.lease_until <= pg_catalog.now())
       )
     order by candidate.run_after asc, candidate.created_at asc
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

-- Cooperative cancellation: a user (null lease token) may cancel any nonterminal
-- job, including a currently generating job. Worker publication/finalization is
-- lease-fenced so the cancelled state always wins.
create or replace function private.cancel_generation_job(
  p_job_id uuid,
  p_lease_token uuid
) returns boolean language plpgsql set search_path = '' as $$
declare
  v_existing_state text;
  v_existing_token uuid;
  v_user_id uuid;
begin
  select gj.state, gj.lease_token, gj.requested_by
    into v_existing_state, v_existing_token, v_user_id
  from private.generation_jobs gj where gj.id = p_job_id
  for update;

  if v_existing_state is null or v_existing_state in ('succeeded', 'failed', 'cancelled') then
    return false;
  end if;

  if p_lease_token is not null and v_existing_token is distinct from p_lease_token then
    return false;
  end if;

  update private.generation_jobs gj
  set state = 'cancelled',
      cancellation_requested = true,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where gj.id = p_job_id
    and gj.state not in ('succeeded', 'failed', 'cancelled');

  if found then
    perform private.release_quota(v_user_id, p_job_id);
  end if;

  return true;
end;
$$;

-- Atomic, lease-fenced finalization for worker failure / retry_wait transitions.
create or replace function private.finalize_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_new_state text,
  p_safe_error_code text default null,
  p_run_after timestamptz default null
) returns void language plpgsql set search_path = '' as $$
declare
  v_user_id uuid;
  v_state text;
begin
  if p_new_state not in ('failed', 'retry_wait', 'cancelled', 'succeeded') then
    raise exception 'invalid generation terminal state';
  end if;

  update private.generation_jobs gj
  set state = p_new_state,
      safe_error_code = p_safe_error_code,
      run_after = coalesce(p_run_after, gj.run_after),
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where gj.id = p_job_id
    and gj.lease_token = p_lease_token
    and gj.state = 'generating'
  returning gj.requested_by, gj.state into v_user_id, v_state;

  -- Terminal failure/cancellation releases the reservation in the same
  -- transaction; retry_wait keeps it for the automatic retry claim.
  if v_user_id is not null and v_state in ('failed', 'cancelled') then
    perform private.release_quota(v_user_id, p_job_id);
  end if;
end;
$$;

-- Per-user advisory lock serialises quota reservations; retries reuse the
-- existing job reservation row because quota_reservations.job_id is unique.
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
  v_expires_at timestamptz := pg_catalog.now() + (p_expires_in_minutes * interval '1 minute');
  v_concurrent_count integer;
  v_daily_units numeric;
  v_monthly_units numeric;
  v_existing_id uuid;
  v_existing_state text;
  v_row private.quota_reservations;
begin
  -- Serialise reservations per actor to prevent concurrent-limit races.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 1903)
  );

  if p_job_id is not null then
    select qr.id, qr.state into v_existing_id, v_existing_state
    from private.quota_reservations qr
    where qr.job_id = p_job_id
    for update;
    if v_existing_state = 'reserved' and qr_expires_in_future(p_job_id) then
      raise exception 'Generation quota reservation already exists for this job';
    end if;
  end if;

  select count(*) into v_concurrent_count
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state = 'reserved'
    and qr.expires_at > pg_catalog.now()
    and (p_job_id is null or qr.job_id is distinct from p_job_id);

  if v_concurrent_count >= 3 then
    raise exception 'Concurrent generation limit reached';
  end if;

  select coalesce(sum(qr.reserved_units), 0) into v_daily_units
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state in ('reserved', 'settled')
    and qr.created_at >= pg_catalog.now() - interval '1 day'
    and (p_job_id is null or qr.job_id is distinct from p_job_id);

  if v_daily_units + v_reserved_units > 100 then
    raise exception 'Daily generation limit reached';
  end if;

  select coalesce(sum(qr.reserved_units), 0) into v_monthly_units
  from private.quota_reservations qr
  where qr.user_id = p_user_id
    and qr.state in ('reserved', 'settled')
    and qr.created_at >= pg_catalog.now() - interval '1 month'
    and (p_job_id is null or qr.job_id is distinct from p_job_id);

  if v_monthly_units + v_reserved_units > 1000 then
    raise exception 'Monthly generation limit reached';
  end if;

  if v_existing_id is not null then
    update private.quota_reservations qr
    set reserved_units = v_reserved_units,
        settled_units = 0,
        state = 'reserved',
        expires_at = v_expires_at,
        created_at = pg_catalog.now(),
        updated_at = pg_catalog.now()
    where qr.id = v_existing_id
    returning qr.* into v_row;
  else
    insert into private.quota_reservations (
      user_id, job_id, reserved_units, settled_units, state, expires_at,
      created_at, updated_at
    ) values (
      p_user_id, p_job_id, v_reserved_units, 0, 'reserved', v_expires_at,
      pg_catalog.now(), pg_catalog.now()
    )
    returning * into v_row;
  end if;

  id := v_row.id;
  user_id := v_row.user_id;
  job_id := v_row.job_id;
  reserved_units := v_row.reserved_units;
  settled_units := v_row.settled_units;
  state := v_row.state;
  expires_at := v_row.expires_at;
  return next;
end;
$$;

-- Helper used above to detect a still-live reservation for a job.
create or replace function private.qr_expires_in_future(p_job_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from private.quota_reservations qr
     where qr.job_id = p_job_id
       and qr.state = 'reserved'
       and qr.expires_at > pg_catalog.now()
  );
$$;

-- -----------------------------------------------------------------------------
-- 3. Service-role-only account_api wrappers
-- -----------------------------------------------------------------------------

create or replace function account_api.get_generation_job(
  p_workspace_id uuid,
  p_job_id uuid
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
) language sql stable security definer set search_path = '' as $$
  select gj.id, gj.workspace_id, gj.requested_by, gj.operation, gj.request, gj.request_hash,
    gj.idempotency_key, gj.target_entity_type, gj.target_entity_id, gj.state, gj.attempt,
    gj.max_attempts, gj.run_after, gj.lease_token, gj.lease_until,
    gj.cancellation_requested, gj.safe_error_code, gj.result_entity_type,
    gj.result_entity_id, gj.created_at, gj.updated_at
  from private.generation_jobs gj
  where gj.workspace_id = p_workspace_id
    and gj.id = p_job_id;
$$;

create or replace function account_api.list_generation_jobs(
  p_workspace_id uuid,
  p_limit integer default 20,
  p_target_entity_type text default null,
  p_target_entity_id uuid default null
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
) language sql stable security definer set search_path = '' as $$
  select gj.id, gj.workspace_id, gj.requested_by, gj.operation, gj.request, gj.request_hash,
    gj.idempotency_key, gj.target_entity_type, gj.target_entity_id, gj.state, gj.attempt,
    gj.max_attempts, gj.run_after, gj.lease_token, gj.lease_until,
    gj.cancellation_requested, gj.safe_error_code, gj.result_entity_type,
    gj.result_entity_id, gj.created_at, gj.updated_at
  from private.generation_jobs gj
  where gj.workspace_id = p_workspace_id
    and (p_target_entity_type is null or gj.target_entity_type = p_target_entity_type)
    and (p_target_entity_id is null or gj.target_entity_id = p_target_entity_id)
  order by gj.created_at desc, gj.id desc
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function account_api.get_generation_target(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  if p_workspace_id is null or p_entity_id is null then
    return null;
  end if;

  if p_entity_type = 'observation' then
    select pg_catalog.jsonb_build_object(
      'entityType', 'observation',
      'entityId', o.id,
      'kind', o.kind,
      'status', o.status,
      'version', o.version,
      'title', o.title,
      'safeSummary', o.safe_summary,
      'memberIds', '[]'::jsonb,
      'members', '[]'::jsonb
    ) into v_result
    from public.observations o
    where o.workspace_id = p_workspace_id and o.id = p_entity_id;
  elsif p_entity_type = 'connection' then
    select pg_catalog.jsonb_build_object(
      'entityType', 'connection',
      'entityId', c.id,
      'kind', c.kind,
      'status', c.status,
      'version', c.version,
      'title', coalesce(c.title, ''),
      'safeSummary', c.safe_summary,
      'memberIds', coalesce((
        select pg_catalog.jsonb_agg(m.observation_id order by m.ordinal)
          from public.connection_members m
         where m.workspace_id = p_workspace_id and m.connection_id = p_entity_id
      ), '[]'::jsonb),
      'members', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'id', mo.id,
          'title', mo.title,
          'safeSummary', mo.safe_summary,
          'status', mo.status
        ) order by m.ordinal)
          from public.connection_members m
          join public.observations mo
            on mo.workspace_id = m.workspace_id and mo.id = m.observation_id
         where m.workspace_id = p_workspace_id and m.connection_id = p_entity_id
      ), '[]'::jsonb)
    ) into v_result
    from public.connections c
    where c.workspace_id = p_workspace_id and c.id = p_entity_id;
  else
    return null;
  end if;

  return v_result;
end;
$$;

create or replace function account_api.is_generation_job_active(
  p_job_id uuid,
  p_lease_token uuid
) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.generation_jobs gj
     where gj.id = p_job_id
       and gj.workspace_id is not null
       and gj.state = 'generating'
       and gj.lease_token = p_lease_token
       and not gj.cancellation_requested
  );
$$;

create or replace function account_api.finalize_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_new_state text,
  p_safe_error_code text default null,
  p_run_after timestamptz default null
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.finalize_generation_job(
    p_job_id, p_lease_token, p_new_state, p_safe_error_code, p_run_after
  );
end;
$$;

-- Atomic publication + success finalization. Locks the job row first so a
-- concurrent user cancellation either wins before publication (and publication
-- aborts) or observes the terminal succeeded state afterwards.
create or replace function account_api.publish_generated_research(
  p_job_id uuid,
  p_lease_token uuid,
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_stage1 jsonb,
  p_stage2 jsonb,
  p_provenance jsonb,
  p_provider text,
  p_model text,
  p_prompt_version text,
  p_schema_version integer,
  p_created_by uuid,
  p_settled_units numeric default 10,
  p_usage jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job private.generation_jobs;
  v_publication jsonb;
  v_input_tokens integer := 0;
  v_output_tokens integer := 0;
  v_total_tokens integer := 0;
  v_cost numeric := null;
begin
  select gj.* into v_job
  from private.generation_jobs gj
  where gj.id = p_job_id
    and gj.workspace_id = p_workspace_id
  for update;

  if v_job.id is null then
    raise exception 'generation job not found'
      using errcode = 'SY003', detail = 'job_not_found';
  end if;

  if v_job.state <> 'generating'
     or v_job.lease_token is distinct from p_lease_token
     or v_job.cancellation_requested then
    raise exception 'generation job is no longer active'
      using errcode = 'SY004', detail = 'job_inactive';
  end if;

  v_publication := private.publish_research_revision(
    p_workspace_id,
    p_entity_type,
    p_entity_id,
    p_stage1,
    p_stage2,
    coalesce(p_provenance, '{}'::jsonb),
    p_provider,
    p_model,
    p_prompt_version,
    coalesce(p_schema_version, 1),
    coalesce(p_created_by, v_job.requested_by),
    '[]'::jsonb,
    true
  );

  update private.generation_jobs gj
  set state = 'succeeded',
      result_entity_type = p_entity_type,
      result_entity_id = p_entity_id,
      safe_error_code = null,
      lease_token = null,
      lease_until = null,
      updated_at = pg_catalog.now()
  where gj.id = p_job_id;

  -- Publication, job completion, quota settlement and actual usage recording
  -- commit together so a published revision can never strand its quota state.
  perform private.settle_quota(
    v_job.requested_by,
    p_job_id,
    greatest(0, coalesce(p_settled_units, 10))
  );

  if p_usage is not null then
    v_input_tokens := greatest(0, coalesce((p_usage->>'inputTokens')::integer, 0));
    v_output_tokens := greatest(0, coalesce((p_usage->>'outputTokens')::integer, 0));
    v_total_tokens := greatest(0, coalesce((p_usage->>'totalTokens')::integer, 0));
    if p_usage->'estimatedCost' is not null
       and pg_catalog.jsonb_typeof(p_usage->'estimatedCost') = 'number' then
      v_cost := (p_usage->>'estimatedCost')::numeric;
    end if;
    insert into private.usage_logs (
      workspace_id, user_id, job_id, attempt_id, provider, model,
      input_tokens, output_tokens, total_tokens, estimated_cost, charge_status
    ) values (
      p_workspace_id, v_job.requested_by, p_job_id, greatest(1, v_job.attempt),
      p_provider, p_model, v_input_tokens, v_output_tokens, v_total_tokens,
      v_cost, 'settled'
    );
  end if;

  return v_publication;
end;
$$;

create or replace function account_api.get_quota_reservation(
  p_user_id uuid,
  p_job_id uuid
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'id', qr.id,
    'user_id', qr.user_id,
    'job_id', qr.job_id,
    'reserved_units', qr.reserved_units,
    'settled_units', qr.settled_units,
    'state', qr.state,
    'expires_at', qr.expires_at
  )
  from private.quota_reservations qr
  where qr.user_id = p_user_id and qr.job_id = p_job_id
  limit 1;
$$;

create or replace function account_api.lookup_generation_cache(
  p_workspace_id uuid,
  p_cache_key text
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'workspace_id', gc.workspace_id,
    'cache_key', gc.cache_key,
    'operation', gc.operation,
    'artifact_entity_type', gc.artifact_entity_type,
    'artifact_entity_id', gc.artifact_entity_id,
    'created_at', gc.created_at
  )
  from private.generation_cache gc
  where gc.workspace_id = p_workspace_id and gc.cache_key = p_cache_key
  limit 1;
$$;

create or replace function account_api.store_generation_cache(
  p_workspace_id uuid,
  p_cache_key text,
  p_operation text,
  p_artifact_entity_type text default null,
  p_artifact_entity_id uuid default null
) returns void
language sql security definer set search_path = '' as $$
  insert into private.generation_cache (
    workspace_id, cache_key, operation, artifact_entity_type, artifact_entity_id, created_at
  ) values (
    p_workspace_id, p_cache_key, p_operation, p_artifact_entity_type, p_artifact_entity_id, pg_catalog.now()
  )
  on conflict (workspace_id, cache_key) do update
  set operation = excluded.operation,
      artifact_entity_type = excluded.artifact_entity_type,
      artifact_entity_id = excluded.artifact_entity_id,
      created_at = excluded.created_at;
$$;

create or replace function account_api.delete_generation_cache(
  p_workspace_id uuid,
  p_cache_key text
) returns void
language sql security definer set search_path = '' as $$
  delete from private.generation_cache gc
  where gc.workspace_id = p_workspace_id and gc.cache_key = p_cache_key;
$$;

create or replace function account_api.log_generation_usage(
  p_workspace_id uuid,
  p_user_id uuid,
  p_job_id uuid default null,
  p_attempt_id integer default 0,
  p_provider text default 'groq',
  p_model text default 'openai/gpt-oss-120b',
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_total_tokens integer default 0,
  p_estimated_cost numeric default null,
  p_charge_status text default 'pending'
) returns jsonb
language sql security definer set search_path = '' as $$
  with inserted as (
    insert into private.usage_logs (
      workspace_id, user_id, job_id, attempt_id, provider, model,
      input_tokens, output_tokens, total_tokens, estimated_cost, charge_status
    ) values (
      p_workspace_id, p_user_id, p_job_id, coalesce(p_attempt_id, 0), p_provider,
      p_model, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
      coalesce(p_total_tokens, 0), p_estimated_cost, coalesce(p_charge_status, 'pending')
    )
    returning *
  )
  select pg_catalog.jsonb_build_object(
    'id', u.id,
    'workspace_id', u.workspace_id,
    'user_id', u.user_id,
    'job_id', u.job_id,
    'attempt_id', u.attempt_id,
    'provider', u.provider,
    'model', u.model,
    'input_tokens', u.input_tokens,
    'output_tokens', u.output_tokens,
    'total_tokens', u.total_tokens,
    'estimated_cost', u.estimated_cost,
    'charge_status', u.charge_status,
    'created_at', u.created_at
  )
  from inserted u;
$$;

create or replace function account_api.list_generation_usage(
  p_workspace_id uuid,
  p_user_id uuid default null,
  p_limit integer default 50
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', u.id,
    'workspace_id', u.workspace_id,
    'user_id', u.user_id,
    'job_id', u.job_id,
    'attempt_id', u.attempt_id,
    'provider', u.provider,
    'model', u.model,
    'input_tokens', u.input_tokens,
    'output_tokens', u.output_tokens,
    'total_tokens', u.total_tokens,
    'estimated_cost', u.estimated_cost,
    'charge_status', u.charge_status,
    'created_at', u.created_at
  ) order by u.created_at desc), '[]'::jsonb)
  from (
    select *
      from private.usage_logs ul
     where ul.workspace_id = p_workspace_id
       and (p_user_id is null or ul.user_id = p_user_id)
     order by ul.created_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) u;
$$;

-- -----------------------------------------------------------------------------
-- 4. Publication wrapper compatibility (forward-only for already-applied DBs)
-- -----------------------------------------------------------------------------

create or replace function research_api.publish_research_revision(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_stage1 jsonb,
  p_stage2 jsonb,
  p_provenance jsonb,
  p_provider text,
  p_model text,
  p_prompt_version text,
  p_schema_version integer,
  p_created_by uuid,
  p_source_links jsonb,
  p_activate boolean
) returns jsonb language sql security definer set search_path = '' as $$
  select private.publish_research_revision(
    p_workspace_id, p_entity_type, p_entity_id, p_stage1, p_stage2,
    p_provenance, p_provider, p_model, p_prompt_version, p_schema_version,
    p_created_by, p_source_links, p_activate
  );
$$;

revoke all on function research_api.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) from public, anon, authenticated;
grant execute on function research_api.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) to service_role;

-- -----------------------------------------------------------------------------
-- 5. Grants: generation/worker RPCs are service_role only
-- -----------------------------------------------------------------------------

revoke all on function account_api.create_generation_job(uuid, uuid, text, jsonb, text, text, text, uuid, integer) from public, anon, authenticated;
revoke all on function account_api.cancel_generation_job(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.retry_generation_job(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.claim_generation_job(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function account_api.heartbeat_generation_job(uuid, uuid, integer) from public, anon, authenticated;
revoke all on function account_api.release_generation_job(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function account_api.reserve_quota(uuid, uuid, numeric, integer) from public, anon, authenticated;
revoke all on function account_api.settle_quota(uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function account_api.release_quota(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.get_generation_job(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.list_generation_jobs(uuid, integer, text, uuid) from public, anon, authenticated;
revoke all on function account_api.get_generation_target(uuid, text, uuid) from public, anon, authenticated;
revoke all on function account_api.is_generation_job_active(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.finalize_generation_job(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function account_api.publish_generated_research(uuid, uuid, uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, numeric, jsonb) from public, anon, authenticated;
revoke all on function account_api.get_quota_reservation(uuid, uuid) from public, anon, authenticated;
revoke all on function account_api.lookup_generation_cache(uuid, text) from public, anon, authenticated;
revoke all on function account_api.store_generation_cache(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function account_api.delete_generation_cache(uuid, text) from public, anon, authenticated;
revoke all on function account_api.log_generation_usage(uuid, uuid, uuid, integer, text, text, integer, integer, integer, numeric, text) from public, anon, authenticated;
revoke all on function account_api.list_generation_usage(uuid, uuid, integer) from public, anon, authenticated;

grant execute on function account_api.create_generation_job(uuid, uuid, text, jsonb, text, text, text, uuid, integer) to service_role;
grant execute on function account_api.cancel_generation_job(uuid, uuid) to service_role;
grant execute on function account_api.retry_generation_job(uuid, uuid) to service_role;
grant execute on function account_api.claim_generation_job(uuid, uuid, integer) to service_role;
grant execute on function account_api.heartbeat_generation_job(uuid, uuid, integer) to service_role;
grant execute on function account_api.release_generation_job(uuid, uuid, text, text) to service_role;
grant execute on function account_api.reserve_quota(uuid, uuid, numeric, integer) to service_role;
grant execute on function account_api.settle_quota(uuid, uuid, numeric) to service_role;
grant execute on function account_api.release_quota(uuid, uuid) to service_role;
grant execute on function account_api.get_generation_job(uuid, uuid) to service_role;
grant execute on function account_api.list_generation_jobs(uuid, integer, text, uuid) to service_role;
grant execute on function account_api.get_generation_target(uuid, text, uuid) to service_role;
grant execute on function account_api.is_generation_job_active(uuid, uuid) to service_role;
grant execute on function account_api.finalize_generation_job(uuid, uuid, text, text, timestamptz) to service_role;
grant execute on function account_api.publish_generated_research(uuid, uuid, uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, numeric, jsonb) to service_role;
grant execute on function account_api.get_quota_reservation(uuid, uuid) to service_role;
grant execute on function account_api.lookup_generation_cache(uuid, text) to service_role;
grant execute on function account_api.store_generation_cache(uuid, text, text, text, uuid) to service_role;
grant execute on function account_api.delete_generation_cache(uuid, text) to service_role;
grant execute on function account_api.log_generation_usage(uuid, uuid, uuid, integer, text, text, integer, integer, integer, numeric, text) to service_role;
grant execute on function account_api.list_generation_usage(uuid, uuid, integer) to service_role;

-- Private helpers are never callable by browser roles.
revoke all on function private.qr_expires_in_future(uuid) from public, anon, authenticated;
revoke all on function private.finalize_generation_job(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function private.qr_expires_in_future(uuid) to service_role;
grant execute on function private.finalize_generation_job(uuid, uuid, text, text, timestamptz) to service_role;

commit;
