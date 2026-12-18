-- =============================================================================
-- Symposium BE-03-R1 / relationship membership locking against concurrent archival
-- -----------------------------------------------------------------------------
-- Forward-only migration 010 (001..009 untouched).
--
-- Problem (P2-2): `api.create_connection` and `api.update_connection` validated
-- member observations with a plain SELECT. A concurrent `api.archive_observation`
-- (which takes FOR UPDATE on the observation row) could commit in between, so a
-- relationship referencing an archived observation could be committed as active.
--
-- Fix: both functions lock every referenced observation row with FOR SHARE (in
-- deterministic id order) before validating, so they serialise against the
-- FOR UPDATE taken by archival: either the relationship commits first and the
-- archive re-reads incident relationships afterwards, or the archive commits
-- first and the relationship observes `status = 'archived'` and is rejected.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. api.create_connection — lock members before validating
-- -----------------------------------------------------------------------------

create or replace function api.create_connection(
  p_workspace_id uuid,
  p_input jsonb,
  p_request_hash text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
  v_db_kind text;
  v_title text;
  v_safe_summary text;
  v_rationale text;
  v_style jsonb;
  v_member_ids uuid[];
  v_found integer;
  v_archived integer;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result_id uuid;
  v_row public.connections;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(
    p_input,
    array['kind', 'title', 'safeSummary', 'memberIds', 'rationale', 'style']
  ) then
    raise exception 'unexpected connection input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_kind := p_input->>'kind';
  -- F1: explicit null check; a missing kind must never be coerced.
  if v_kind is null or v_kind not in ('connection', 'self-string') then
    raise exception 'unsupported relationship kind'
      using errcode = 'SY005', detail = 'invalid_kind';
  end if;

  v_title := nullif(btrim(coalesce(private.require_string(p_input, 'title', 160), '')), '');
  v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
  v_rationale := nullif(btrim(coalesce(private.require_string(p_input, 'rationale', 10000), '')), '');

  if jsonb_typeof(p_input->'memberIds') is distinct from 'array' then
    raise exception 'memberIds must be an array of UUID strings'
      using errcode = 'SY006', detail = 'invalid_member_ids';
  end if;

  if exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_input->'memberIds') as e(value)
     where jsonb_typeof(e.value) <> 'string'
        or (e.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'memberIds must be an array of UUID strings'
      using errcode = 'SY006', detail = 'invalid_member_ids';
  end if;

  select pg_catalog.array_agg((e.value #>> '{}')::uuid)
    into v_member_ids
    from pg_catalog.jsonb_array_elements(p_input->'memberIds') as e(value);

  if coalesce(pg_catalog.cardinality(v_member_ids), 0) < 2
     or coalesce(pg_catalog.cardinality(v_member_ids), 0) > 12 then
    raise exception 'a relationship needs between 2 and 12 members'
      using errcode = 'SY005', detail = 'connection_member_count';
  end if;

  if v_kind = 'self-string' and pg_catalog.cardinality(v_member_ids) <> 2 then
    raise exception 'a Self-String connects exactly two nodes'
      using errcode = 'SY005', detail = 'connection_member_count';
  end if;

  if (select count(distinct m.value) from unnest(v_member_ids) as m(value))
     <> pg_catalog.cardinality(v_member_ids) then
    raise exception 'relationship members must be distinct'
      using errcode = 'SY005', detail = 'duplicate_members';
  end if;

  -- BE-03-R1: lock the member observation rows (id order) and evaluate their
  -- current status from the locked rows. A concurrent archive holds FOR UPDATE
  -- on the same rows, so the two transactions serialise deterministically.
  select count(*), count(*) filter (where locked.status = 'archived')
    into v_found, v_archived
    from (
      select o.id, o.status
        from public.observations o
       where o.workspace_id = p_workspace_id
         and o.id = any (v_member_ids)
       order by o.id
       for share
    ) as locked;

  if v_found <> pg_catalog.cardinality(v_member_ids) then
    raise exception 'every member must exist in this workspace'
      using errcode = 'SY005', detail = 'unknown_member';
  end if;

  if v_archived > 0 then
    raise exception 'archived observations cannot join a new relationship'
      using errcode = 'SY005', detail = 'archived_member';
  end if;

  if (p_input ? 'style') and jsonb_typeof(p_input->'style') <> 'null' then
    if not private.link_style_is_valid(p_input->'style') then
      raise exception 'unsupported relationship style'
        using errcode = 'SY005', detail = 'invalid_style';
    end if;
    v_style := p_input->'style';
  end if;

  if v_kind = 'connection' then
    v_db_kind := 'structured';
    v_rationale := null;
    v_style := null;

    if v_title is null then
      raise exception 'a Connection requires a title'
        using errcode = 'SY005', detail = 'title_required';
    end if;
  else
    v_db_kind := 'self_string';

    if v_rationale is null then
      raise exception 'a Self-String requires a rationale'
        using errcode = 'SY005', detail = 'rationale_required';
    end if;

    if v_style is null then
      v_style := '{"tone": "normal", "weight": 1, "dash": "dashed"}'::jsonb;
    end if;
  end if;

  select r.outcome, r.result_id
    into v_outcome, v_result_id
    from private.begin_idempotent(
      p_workspace_id, v_uid, 'create:connection', p_idempotency_key,
      p_request_hash, 'connections', v_new_id
    ) as r;

  if v_outcome = 'replay' then
    select * into v_row
      from public.connections c
     where c.workspace_id = p_workspace_id
       and c.id = v_result_id;

    if v_row.id is null then
      raise exception 'the idempotent result no longer exists'
        using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.connections (
      id, workspace_id, created_by, kind, title, safe_summary, rationale, style
    )
    values (
      v_result_id, p_workspace_id, v_uid, v_db_kind, v_title,
      coalesce(v_safe_summary, ''), v_rationale, v_style
    )
    returning * into v_row;

    insert into public.connection_members (
      workspace_id, connection_id, observation_id, ordinal
    )
    select p_workspace_id, v_result_id, m.value, (m.ordinality - 1)::integer
      from unnest(v_member_ids) with ordinality as m(value, ordinality);
  end if;

  return private.connection_dto(v_row);
end;
$$;

comment on function api.create_connection(uuid, jsonb, text, text) is
  'Idempotent Connection / Self-String creation. Members are locked FOR SHARE in id order so a concurrent archival cannot leave an active relationship holding an archived member.';

revoke all on function api.create_connection(uuid, jsonb, text, text) from public;
revoke all on function api.create_connection(uuid, jsonb, text, text) from anon;
grant execute on function api.create_connection(uuid, jsonb, text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. api.update_connection — lock replacement members before validating
-- -----------------------------------------------------------------------------

create or replace function api.update_connection(
  p_workspace_id uuid,
  p_connection_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected integer;
  v_row public.connections;
  v_title text;
  v_title_present boolean := (p_input ? 'title');
  v_title_null boolean := (p_input ? 'title') and jsonb_typeof(p_input->'title') = 'null';
  v_safe_summary text;
  v_rationale text;
  v_style jsonb;
  v_member_ids uuid[];
  v_found integer;
  v_archived integer;
  v_membership_changed boolean := false;
  v_existing_members uuid[];
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_connection_id is null then
    raise exception 'connection id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if not private.jsonb_keys_are(
    p_input,
    array['expectedVersion', 'title', 'safeSummary', 'rationale', 'style', 'memberIds']
  ) then
    raise exception 'unexpected connection update field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_expected := private.require_version(p_input, 'expectedVersion');

  select * into v_row
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.id = p_connection_id
   for update;

  if v_row.id is null then
    raise exception 'relationship not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  if v_row.status = 'archived' then
    raise exception 'archived relationships cannot be edited'
      using errcode = 'SY005', detail = 'entity_archived';
  end if;

  if v_row.version <> v_expected then
    raise exception 'relationship changed since it was loaded'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  if v_title_present then
    if v_title_null then
      if v_row.kind <> 'self_string' then
        raise exception 'a Connection requires a title'
          using errcode = 'SY005', detail = 'title_required';
      end if;
      v_title := null;
    else
      v_title := private.require_string(p_input, 'title', 160);
      if v_title is null or btrim(v_title) = '' then
        raise exception 'title cannot be blank'
          using errcode = 'SY005', detail = 'invalid_title';
      end if;
      v_title := btrim(v_title);
    end if;
  end if;

  if (p_input ? 'safeSummary') then
    v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
    if v_safe_summary is null then
      raise exception 'safeSummary must be a string'
        using errcode = 'SY005', detail = 'invalid_safe_summary';
    end if;
  end if;

  if (p_input ? 'rationale') then
    if v_row.kind <> 'self_string' then
      raise exception 'a rationale is only valid on a Self-String'
        using errcode = 'SY005', detail = 'rationale_not_allowed';
    end if;
    v_rationale := nullif(btrim(coalesce(private.require_string(p_input, 'rationale', 10000), '')), '');
    if v_rationale is null then
      raise exception 'a Self-String requires a rationale'
        using errcode = 'SY005', detail = 'rationale_required';
    end if;
  end if;

  if (p_input ? 'style') then
    if v_row.kind <> 'self_string' then
      raise exception 'a style is only valid on a Self-String'
        using errcode = 'SY005', detail = 'style_not_allowed';
    end if;
    if not private.link_style_is_valid(p_input->'style') then
      raise exception 'unsupported relationship style'
        using errcode = 'SY005', detail = 'invalid_style';
    end if;
    v_style := p_input->'style';
  end if;

  if (p_input ? 'memberIds') then
    if jsonb_typeof(p_input->'memberIds') is distinct from 'array' then
      raise exception 'memberIds must be an array of UUID strings'
        using errcode = 'SY006', detail = 'invalid_member_ids';
    end if;

    if exists (
      select 1
        from pg_catalog.jsonb_array_elements(p_input->'memberIds') as e(value)
       where jsonb_typeof(e.value) <> 'string'
          or (e.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ) then
      raise exception 'memberIds must be an array of UUID strings'
        using errcode = 'SY006', detail = 'invalid_member_ids';
    end if;

    select pg_catalog.array_agg((e.value #>> '{}')::uuid)
      into v_member_ids
      from pg_catalog.jsonb_array_elements(p_input->'memberIds') as e(value);

    if coalesce(pg_catalog.cardinality(v_member_ids), 0) < 2
       or coalesce(pg_catalog.cardinality(v_member_ids), 0) > 12 then
      raise exception 'a relationship needs between 2 and 12 members'
        using errcode = 'SY005', detail = 'connection_member_count';
    end if;

    if v_row.kind = 'self_string' and pg_catalog.cardinality(v_member_ids) <> 2 then
      raise exception 'a Self-String connects exactly two nodes'
        using errcode = 'SY005', detail = 'connection_member_count';
    end if;

    if (select count(distinct m.value) from unnest(v_member_ids) as m(value))
       <> pg_catalog.cardinality(v_member_ids) then
      raise exception 'relationship members must be distinct'
        using errcode = 'SY005', detail = 'duplicate_members';
    end if;

    -- BE-03-R1: lock every replacement member in id order and evaluate status
    -- from the locked rows, serialising against api.archive_observation.
    select count(*), count(*) filter (where locked.status = 'archived')
      into v_found, v_archived
      from (
        select o.id, o.status
          from public.observations o
         where o.workspace_id = p_workspace_id
           and o.id = any (v_member_ids)
         order by o.id
         for share
      ) as locked;

    if v_found <> pg_catalog.cardinality(v_member_ids) then
      raise exception 'every member must exist in this workspace'
        using errcode = 'SY005', detail = 'unknown_member';
    end if;

    if v_archived > 0 then
      raise exception 'archived observations cannot join a relationship'
        using errcode = 'SY005', detail = 'archived_member';
    end if;
  end if;

  select coalesce(pg_catalog.array_agg(m.observation_id order by m.ordinal), '{}'::uuid[])
    into v_existing_members
    from public.connection_members m
   where m.workspace_id = p_workspace_id
     and m.connection_id = p_connection_id;

  if v_member_ids is not null and v_member_ids is distinct from v_existing_members then
    v_membership_changed := true;

    delete from public.connection_members m
     where m.workspace_id = p_workspace_id
       and m.connection_id = p_connection_id;

    insert into public.connection_members (workspace_id, connection_id, observation_id, ordinal)
    select p_workspace_id, p_connection_id, m.value, (m.ordinality - 1)::integer
      from unnest(v_member_ids) with ordinality as m(value, ordinality);
  end if;

  update public.connections c
     set title = case when v_title_present then v_title else c.title end,
         safe_summary = coalesce(v_safe_summary, c.safe_summary),
         rationale = coalesce(v_rationale, c.rationale),
         style = coalesce(v_style, c.style),
         active_revision_id = case
           when v_membership_changed then null
           else c.active_revision_id
         end,
         status = case
           when v_membership_changed and c.status = 'ready' then 'draft'
           else c.status
         end,
         version = c.version + 1,
         updated_at = pg_catalog.now()
   where c.workspace_id = p_workspace_id
     and c.id = p_connection_id
   returning * into v_row;

  return private.connection_dto(v_row);
end;
$$;

comment on function api.update_connection(uuid, uuid, jsonb) is
  'Versioned relationship update with atomic membership replacement. Replacement members are locked FOR SHARE in id order so a concurrent archival cannot leave an active relationship holding an archived member.';

revoke all on function api.update_connection(uuid, uuid, jsonb) from public;
revoke all on function api.update_connection(uuid, uuid, jsonb) from anon;
grant execute on function api.update_connection(uuid, uuid, jsonb)
  to authenticated, service_role;

commit;





