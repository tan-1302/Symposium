-- =============================================================================
-- Symposium BE-01 / migration group 004 — idempotency and mutation primitives
-- -----------------------------------------------------------------------------
-- Implements dependency guide D08/D13 and integration contract C08:
--   private.idempotency_records, private.begin_idempotent(),
--   api.create_observation, api.create_connection, api.create_research_entry,
--   api.update_research_entry, api.delete_research_entry,
--   private.purge_expired_idempotency()
--
-- Scope is (workspace_id, user_id, operation, idempotency_key) and it is unique.
-- Entity creation and idempotency registration share one transaction, so a
-- failure leaves neither. A repeat of the same key with the same canonical
-- request hash returns the original identifier; a different hash is a typed
-- conflict. Concurrent duplicates serialize on the unique index, so exactly one
-- entity can exist.
--
-- The canonical request hash is computed by the server from the shared
-- `canonicalJson` helper (src/domain/contracts.ts) and passed in; the database
-- stores the hash and the result reference, never the request payload and never
-- any Stage 2 content.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Idempotency records
-- -----------------------------------------------------------------------------

create table private.idempotency_records (
  workspace_id uuid not null,
  user_id uuid not null,
  operation text not null,
  idempotency_key text not null,
  request_hash text not null,
  result_table text not null,
  result_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  constraint idempotency_records_pkey
    primary key (workspace_id, user_id, operation, idempotency_key),
  constraint idempotency_records_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint idempotency_records_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint idempotency_records_operation_check
    check (operation in ('create:observation', 'create:connection',
                         'create:research', 'delete:research')),
  constraint idempotency_records_key_check
    check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  constraint idempotency_records_hash_check
    check (request_hash ~ '^[0-9a-f]{64}$'),
  constraint idempotency_records_result_table_check
    check (result_table in ('observations', 'connections', 'research_entries')),
  -- D13 retention: at least 30 days from creation.
  constraint idempotency_records_retention_check
    check (expires_at >= created_at + interval '30 days')
);

comment on table private.idempotency_records is
  'Retry ledger for create/delete mutations. Stores a canonical request hash and a result reference only: never a request body, a Stage 2 payload or a secret.';
comment on column private.idempotency_records.expires_at is
  'Retention boundary (>= 30 days after creation). Purging a record never removes the entity it points at.';

create index idempotency_records_expiry_idx
  on private.idempotency_records (expires_at);

create or replace function private.purge_expired_idempotency(
  p_before timestamptz default now()
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from private.idempotency_records r
   where r.expires_at < p_before;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function private.purge_expired_idempotency(timestamptz) is
  'Deletes expired idempotency records only. Entities are never touched, so retention cleanup cannot lose data.';

revoke all on function private.purge_expired_idempotency(timestamptz) from public;
revoke all on function private.purge_expired_idempotency(timestamptz)
  from anon, authenticated;
grant execute on function private.purge_expired_idempotency(timestamptz)
  to service_role;

-- -----------------------------------------------------------------------------
-- 2. Atomic idempotency registration
-- -----------------------------------------------------------------------------

create or replace function private.begin_idempotent(
  p_workspace_id uuid,
  p_user_id uuid,
  p_operation text,
  p_idempotency_key text,
  p_request_hash text,
  p_result_table text,
  p_result_id uuid
)
returns table (outcome text, result_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted uuid;
  v_existing private.idempotency_records%rowtype;
begin
  if p_user_id is null then
    raise exception 'unauthenticated'
      using errcode = 'SY001', detail = 'no_verified_session';
  end if;

  if p_operation is null
     or p_operation not in ('create:observation', 'create:connection',
                            'create:research', 'delete:research') then
    raise exception 'unsupported idempotency operation'
      using errcode = 'SY006', detail = 'invalid_idempotency_operation';
  end if;

  if p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'invalid idempotency key'
      using errcode = 'SY006', detail = 'invalid_idempotency_key';
  end if;

  if p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid request hash'
      using errcode = 'SY006', detail = 'invalid_request_hash';
  end if;

  insert into private.idempotency_records as rec (
    workspace_id, user_id, operation, idempotency_key,
    request_hash, result_table, result_id
  )
  values (
    p_workspace_id, p_user_id, p_operation, p_idempotency_key,
    p_request_hash, p_result_table, p_result_id
  )
  on conflict (workspace_id, user_id, operation, idempotency_key) do nothing
  returning rec.result_id into v_inserted;

  if v_inserted is not null then
    return query select 'created'::text, v_inserted;
    return;
  end if;

  -- A concurrent or earlier request owns this scope. Under READ COMMITTED the
  -- SELECT runs on a fresh snapshot once the conflicting insert has resolved.
  select * into v_existing
    from private.idempotency_records r
   where r.workspace_id = p_workspace_id
     and r.user_id = p_user_id
     and r.operation = p_operation
     and r.idempotency_key = p_idempotency_key
     for update;

  if v_existing.request_hash <> p_request_hash then
    raise exception 'idempotency key reused with a different request'
      using errcode = 'SY004', detail = 'idempotency_conflict';
  end if;

  return query select 'replay'::text, v_existing.result_id;
end;
$$;

comment on function private.begin_idempotent(uuid, uuid, text, text, text, text, uuid) is
  'Registers (scope, hash, result reference) and reports created|replay. Same hash replays the original id; a different hash raises SY004. Concurrent duplicates serialize on the primary key.';

revoke all on function private.begin_idempotent(uuid, uuid, text, text, text, text, uuid)
  from public;
revoke all on function private.begin_idempotent(uuid, uuid, text, text, text, text, uuid)
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Browser DTO builders
-- -----------------------------------------------------------------------------
-- Explicit column-to-DTO mapping (C03). These return exactly the strict shapes in
-- src/domain/graph.ts and src/domain/research.ts, never a raw row: no workspace
-- id, no creator id, no revision payload.
-- -----------------------------------------------------------------------------

create or replace function private.observation_dto(row_in public.observations)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', o.id,
    'kind', case o.kind when 'standard' then 'observation' else 'self-observation' end,
    'origin', o.origin,
    'title', o.title,
    'safeSummary', o.safe_summary,
    'dimension', o.dimension,
    'tags', pg_catalog.to_jsonb(o.tags),
    'status', o.status,
    'activeRevisionId', o.active_revision_id,
    'version', o.version,
    'createdAt', private.iso_utc(o.created_at),
    'updatedAt', private.iso_utc(o.updated_at)
  ) || case
    when o.kind = 'self_observation'
      then pg_catalog.jsonb_build_object('rawContext', o.raw_context)
    else '{}'::jsonb
  end
  from public.observations o
  where o.workspace_id = row_in.workspace_id
    and o.id = row_in.id;
$$;

create or replace function private.connection_dto(row_in public.connections)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', c.id,
    'kind', case c.kind when 'structured' then 'connection' else 'self-string' end,
    'title', c.title,
    'safeSummary', c.safe_summary,
    'memberIds', coalesce((
      select pg_catalog.jsonb_agg(m.observation_id order by m.ordinal)
        from public.connection_members m
       where m.workspace_id = c.workspace_id
         and m.connection_id = c.id
    ), '[]'::jsonb),
    'status', c.status,
    'activeRevisionId', c.active_revision_id,
    'version', c.version,
    'createdAt', private.iso_utc(c.created_at),
    'updatedAt', private.iso_utc(c.updated_at)
  ) || case
    when c.kind = 'self_string'
      then pg_catalog.jsonb_build_object('rationale', c.rationale, 'style', c.style)
    else '{}'::jsonb
  end
  from public.connections c
  where c.workspace_id = row_in.workspace_id
    and c.id = row_in.id;
$$;

create or replace function private.research_entry_dto(row_in public.research_entries)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', r.id,
    'entityRef', pg_catalog.jsonb_build_object(
      'type', case when r.observation_id is not null then 'observation' else 'connection' end,
      'id', coalesce(r.observation_id, r.connection_id)
    ),
    'type', r.type,
    'content', r.content,
    'version', r.version,
    'createdAt', private.iso_utc(r.created_at),
    'updatedAt', private.iso_utc(r.updated_at)
  ) || case when r.title is not null
             then pg_catalog.jsonb_build_object('title', r.title)
             else '{}'::jsonb end
    || case when r.safe_summary <> ''
             then pg_catalog.jsonb_build_object('safeSummary', r.safe_summary)
             else '{}'::jsonb end
  from public.research_entries r
  where r.workspace_id = row_in.workspace_id
    and r.id = row_in.id;
$$;

revoke all on function private.observation_dto(public.observations) from public;
revoke all on function private.observation_dto(public.observations)
  from anon, authenticated;
revoke all on function private.connection_dto(public.connections) from public;
revoke all on function private.connection_dto(public.connections)
  from anon, authenticated;
revoke all on function private.research_entry_dto(public.research_entries) from public;
revoke all on function private.research_entry_dto(public.research_entries)
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Shared input validation
-- -----------------------------------------------------------------------------

-- Strict key allowlist: an unexpected request field is rejected rather than
-- silently ignored, so a client cannot smuggle a server-owned column.
create or replace function private.jsonb_keys_are(input jsonb, allowed text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(input) = 'object'
     and not exists (
       select 1
         from pg_catalog.jsonb_object_keys(input) as k(key)
        where k.key <> all(allowed)
     );
$$;

create or replace function private.require_string(
  input jsonb,
  key text,
  max_length integer
)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value jsonb := input->key;
begin
  if v_value is null or jsonb_typeof(v_value) = 'null' then
    return null;
  end if;

  if jsonb_typeof(v_value) <> 'string' then
    raise exception 'field must be a string'
      using errcode = 'SY006', detail = 'invalid_field_type';
  end if;

  if char_length(v_value #>> '{}') > max_length then
    raise exception 'field is too long'
      using errcode = 'SY005', detail = 'field_too_long';
  end if;

  return v_value #>> '{}';
end;
$$;

create or replace function private.require_string_array(
  input jsonb,
  key text,
  max_items integer,
  max_length integer
)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value jsonb := input->key;
  v_out text[];
begin
  if v_value is null or jsonb_typeof(v_value) = 'null' then
    return null;
  end if;

  if jsonb_typeof(v_value) <> 'array' then
    raise exception 'field must be an array of strings'
      using errcode = 'SY006', detail = 'invalid_field_type';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(v_value) as e(value)
     where jsonb_typeof(e.value) <> 'string'
  ) then
    raise exception 'field must be an array of strings'
      using errcode = 'SY006', detail = 'invalid_field_type';
  end if;

  select pg_catalog.array_agg(e.value #>> '{}')
    into v_out
    from pg_catalog.jsonb_array_elements(v_value) as e(value);

  if coalesce(pg_catalog.cardinality(v_out), 0) > max_items then
    raise exception 'too many array items'
      using errcode = 'SY005', detail = 'too_many_items';
  end if;

  if exists (
    select 1 from unnest(v_out) as t(value)
     where t.value is null or btrim(t.value) = '' or char_length(t.value) > max_length
  ) then
    raise exception 'invalid array item'
      using errcode = 'SY005', detail = 'invalid_array_item';
  end if;

  return v_out;
end;
$$;

revoke all on function private.jsonb_keys_are(jsonb, text[]) from public;
revoke all on function private.require_string(jsonb, text, integer) from public;
revoke all on function private.require_string(jsonb, text, integer)
  from anon, authenticated;
revoke all on function private.require_string_array(jsonb, text, integer, integer)
  from public;
revoke all on function private.require_string_array(jsonb, text, integer, integer)
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. api.create_observation
-- -----------------------------------------------------------------------------
-- Accepts the browser create input (C03 vocabulary) and maps it onto the DB
-- columns. The client can never set origin, status, version, creator or the
-- workspace; those are derived here.
-- -----------------------------------------------------------------------------

create or replace function api.create_observation(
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
  v_origin text;
  v_title text;
  v_safe_summary text;
  v_dimension text;
  v_tags text[];
  v_raw_context jsonb;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result_id uuid;
  v_row public.observations;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(
    p_input,
    array['kind', 'title', 'safeSummary', 'dimension', 'tags', 'rawContext']
  ) then
    raise exception 'unexpected observation input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_kind := p_input->>'kind';
  if v_kind not in ('observation', 'self-observation') then
    raise exception 'unsupported observation kind'
      using errcode = 'SY005', detail = 'invalid_kind';
  end if;

  v_title := private.require_string(p_input, 'title', 160);
  v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
  v_dimension := nullif(btrim(coalesce(private.require_string(p_input, 'dimension', 64), '')), '');
  v_tags := private.normalize_tags(
    private.require_string_array(p_input, 'tags', 24, 48)
  );

  if v_title is not null then
    v_title := btrim(v_title);
    if v_title = '' then
      raise exception 'title cannot be blank'
        using errcode = 'SY005', detail = 'invalid_title';
    end if;
  end if;

  if v_kind = 'observation' then
    v_db_kind := 'standard';
    v_origin := 'manual';

    if v_title is null then
      raise exception 'a formal observation requires a title'
        using errcode = 'SY005', detail = 'title_required';
    end if;

    if (p_input ? 'rawContext') and jsonb_typeof(p_input->'rawContext') <> 'null' then
      raise exception 'raw context is only valid on a self-observation'
        using errcode = 'SY005', detail = 'raw_context_not_allowed';
    end if;
  else
    v_db_kind := 'self_observation';
    v_origin := 'self_observation';

    if (p_input ? 'rawContext') and jsonb_typeof(p_input->'rawContext') <> 'null' then
      v_raw_context := p_input->'rawContext';
      perform private.assert_rich_doc(v_raw_context);
    end if;

    if v_title is null then
      v_title := btrim(left(
        coalesce(private.rich_doc_plain_text(v_raw_context), 'Self-observation'),
        160
      ));
    end if;

    if v_title = '' then
      v_title := 'Self-observation';
    end if;
  end if;

  select r.outcome, r.result_id
    into v_outcome, v_result_id
    from private.begin_idempotent(
      p_workspace_id, v_uid, 'create:observation', p_idempotency_key,
      p_request_hash, 'observations', v_new_id
    ) as r;

  if v_outcome = 'replay' then
    select * into v_row
      from public.observations o
     where o.workspace_id = p_workspace_id
       and o.id = v_result_id;

    if v_row.id is null then
      raise exception 'the idempotent result no longer exists'
        using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.observations (
      id, workspace_id, created_by, kind, origin, title, safe_summary,
      raw_context, dimension, tags
    )
    values (
      v_result_id, p_workspace_id, v_uid, v_db_kind, v_origin,
      v_title, coalesce(v_safe_summary, ''), v_raw_context, v_dimension,
      coalesce(v_tags, '{}'::text[])
    )
    returning * into v_row;
  end if;

  return private.observation_dto(v_row);
end;
$$;

comment on function api.create_observation(uuid, jsonb, text, text) is
  'Idempotent Observation / Self-Observation creation. Origin, status, version, creator and workspace are server derived; the idempotency record and the entity commit together.';

revoke all on function api.create_observation(uuid, jsonb, text, text) from public;
revoke all on function api.create_observation(uuid, jsonb, text, text) from anon;
grant execute on function api.create_observation(uuid, jsonb, text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. api.create_connection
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
  if v_kind not in ('connection', 'self-string') then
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

  select count(*) into v_found
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id = any (v_member_ids);

  if v_found <> pg_catalog.cardinality(v_member_ids) then
    raise exception 'every member must exist in this workspace'
      using errcode = 'SY005', detail = 'unknown_member';
  end if;

  if exists (
    select 1 from public.observations o
     where o.workspace_id = p_workspace_id
       and o.id = any (v_member_ids)
       and o.status = 'archived'
  ) then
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
  'Idempotent Connection / Self-String creation. Parent and all ordered members commit in one transaction, so partial membership is impossible.';

revoke all on function api.create_connection(uuid, jsonb, text, text) from public;
revoke all on function api.create_connection(uuid, jsonb, text, text) from anon;
grant execute on function api.create_connection(uuid, jsonb, text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. api.create_research_entry / update / delete
-- -----------------------------------------------------------------------------
-- Personal research uses the same idempotency ledger for creation and a
-- version-guarded delete (D13). Updates and deletes lock the row, verify
-- membership and compare the caller's version, so a newer edit can never be
-- silently discarded.
-- -----------------------------------------------------------------------------

create or replace function api.create_research_entry(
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
  v_entity_type text;
  v_entity_id uuid;
  v_type text;
  v_title text;
  v_content jsonb;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result_id uuid;
  v_row public.research_entries;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(p_input, array['entityRef', 'type', 'content', 'title']) then
    raise exception 'unexpected research input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  if jsonb_typeof(p_input->'entityRef') is distinct from 'object'
     or (select count(*) from pg_catalog.jsonb_object_keys(p_input->'entityRef')) <> 2
     or not private.jsonb_keys_are(p_input->'entityRef', array['type', 'id']) then
    raise exception 'entityRef must be {type, id}'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;

  v_entity_type := p_input->'entityRef'->>'type';
  if v_entity_type not in ('observation', 'connection') then
    raise exception 'unsupported entity reference type'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;

  if (p_input->'entityRef'->>'id')
     !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'entityRef id must be a UUID'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;
  v_entity_id := (p_input->'entityRef'->>'id')::uuid;

  v_type := p_input->>'type';
  if v_type not in ('hypothesis', 'raw_thought', 'investigation') then
    raise exception 'unsupported research entry type'
      using errcode = 'SY005', detail = 'invalid_research_type';
  end if;

  v_title := nullif(btrim(coalesce(private.require_string(p_input, 'title', 160), '')), '');

  v_content := p_input->'content';
  if v_content is null or jsonb_typeof(v_content) = 'null' then
    raise exception 'research content is required'
      using errcode = 'SY005', detail = 'content_required';
  end if;
  perform private.assert_rich_doc(v_content);

  if v_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = v_entity_id
    ) then
      raise exception 'entity not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  elsif not exists (
    select 1 from public.connections c
     where c.workspace_id = p_workspace_id and c.id = v_entity_id
  ) then
    raise exception 'entity not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  select r.outcome, r.result_id
    into v_outcome, v_result_id
    from private.begin_idempotent(
      p_workspace_id, v_uid, 'create:research', p_idempotency_key,
      p_request_hash, 'research_entries', v_new_id
    ) as r;

  if v_outcome = 'replay' then
    select * into v_row
      from public.research_entries e
     where e.workspace_id = p_workspace_id
       and e.id = v_result_id;

    if v_row.id is null then
      raise exception 'the idempotent result no longer exists'
        using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.research_entries (
      id, workspace_id, created_by, observation_id, connection_id,
      type, title, content
    )
    values (
      v_result_id, p_workspace_id, v_uid,
      case when v_entity_type = 'observation' then v_entity_id end,
      case when v_entity_type = 'connection' then v_entity_id end,
      v_type, v_title, v_content
    )
    returning * into v_row;
  end if;

  return private.research_entry_dto(v_row);
end;
$$;

comment on function api.create_research_entry(uuid, jsonb, text, text) is
  'Idempotent personal research creation. Content is validated against the C08 profile before JSONB persistence.';

revoke all on function api.create_research_entry(uuid, jsonb, text, text) from public;
revoke all on function api.create_research_entry(uuid, jsonb, text, text) from anon;
grant execute on function api.create_research_entry(uuid, jsonb, text, text)
  to authenticated, service_role;

create or replace function api.update_research_entry(
  p_entry_id uuid,
  p_expected_version integer,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.research_entries;
  v_content jsonb;
  v_title text;
  v_has_title boolean;
begin
  if not private.jsonb_keys_are(p_input, array['expectedVersion', 'content', 'title']) then
    raise exception 'unexpected research input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

  if jsonb_typeof(p_input->'expectedVersion') is distinct from 'number'
     or (p_input->>'expectedVersion')::integer <> p_expected_version then
    raise exception 'expectedVersion must match the request body'
      using errcode = 'SY006', detail = 'expected_version_mismatch';
  end if;

  v_content := p_input->'content';
  if v_content is null or jsonb_typeof(v_content) = 'null' then
    raise exception 'research content is required'
      using errcode = 'SY005', detail = 'content_required';
  end if;
  perform private.assert_rich_doc(v_content);

  v_has_title := p_input ? 'title';
  if v_has_title then
    v_title := nullif(btrim(coalesce(private.require_string(p_input, 'title', 160), '')), '');
  end if;

  select * into v_row
    from public.research_entries e
   where e.id = p_entry_id
   for update;

  if v_row.id is null then
    raise exception 'research entry not found'
      using errcode = 'SY003', detail = 'research_entry_not_found';
  end if;

  -- Membership is verified against the row's own workspace, so another
  -- workspace's entry is indistinguishable from an absent one.
  perform private.require_workspace_member(v_row.workspace_id);

  if v_row.version <> p_expected_version then
    raise exception 'research entry was modified'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  update public.research_entries
     set content = v_content,
         title = case when v_has_title then v_title else title end,
         version = version + 1,
         updated_at = now()
   where workspace_id = v_row.workspace_id
     and id = v_row.id
  returning * into v_row;

  return private.research_entry_dto(v_row);
end;
$$;

comment on function api.update_research_entry(uuid, integer, jsonb) is
  'Optimistic, version-guarded personal research update. Row lock + version compare serialize concurrent edits; stale versions raise SY004.';

revoke all on function api.update_research_entry(uuid, integer, jsonb) from public;
revoke all on function api.update_research_entry(uuid, integer, jsonb) from anon;
grant execute on function api.update_research_entry(uuid, integer, jsonb)
  to authenticated, service_role;

-- Local replay probe for versioned deletion. Deletion is naturally at-most-once,
-- so the ledger is consulted by (user, operation, key): a repeated key with the
-- same hash and target returns the original success, a different one conflicts.
create or replace function private.research_delete_replay(
  p_entry_id uuid,
  p_idempotency_key text,
  p_request_hash text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_matching integer;
  v_total integer;
begin
  if p_idempotency_key is null or p_request_hash is null then
    return false;
  end if;

  select count(*) filter (
           where r.request_hash = p_request_hash and r.result_id = p_entry_id
         ),
         count(*)
    into v_matching, v_total
    from private.idempotency_records r
   where r.user_id = auth.uid()
     and r.operation = 'delete:research'
     and r.idempotency_key = p_idempotency_key;

  if v_total = 0 then
    return false;
  end if;

  if v_matching > 0 then
    return true;
  end if;

  raise exception 'idempotency key reused with a different request'
    using errcode = 'SY004', detail = 'idempotency_conflict';
end;
$$;

revoke all on function private.research_delete_replay(uuid, text, text) from public;
revoke all on function private.research_delete_replay(uuid, text, text)
  from anon, authenticated;

create or replace function api.delete_research_entry(
  p_entry_id uuid,
  p_expected_version integer,
  p_idempotency_key text default null,
  p_request_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.research_entries;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

  if private.research_delete_replay(p_entry_id, p_idempotency_key, p_request_hash) then
    return pg_catalog.jsonb_build_object('id', p_entry_id, 'deleted', true);
  end if;

  select * into v_row
    from public.research_entries e
   where e.id = p_entry_id
   for update;

  if v_row.id is null then
    -- A concurrent request may have deleted it; its ledger row is committed.
    if private.research_delete_replay(p_entry_id, p_idempotency_key, p_request_hash) then
      return pg_catalog.jsonb_build_object('id', p_entry_id, 'deleted', true);
    end if;

    raise exception 'research entry not found'
      using errcode = 'SY003', detail = 'research_entry_not_found';
  end if;

  perform private.require_workspace_member(v_row.workspace_id);

  if v_row.version <> p_expected_version then
    raise exception 'research entry was modified'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  delete from public.research_entries
   where workspace_id = v_row.workspace_id
     and id = v_row.id
     and version = p_expected_version;

  if p_idempotency_key is not null and p_request_hash is not null then
    insert into private.idempotency_records (
      workspace_id, user_id, operation, idempotency_key,
      request_hash, result_table, result_id
    )
    values (
      v_row.workspace_id, auth.uid(), 'delete:research', p_idempotency_key,
      p_request_hash, 'research_entries', v_row.id
    )
    on conflict (workspace_id, user_id, operation, idempotency_key) do nothing;
  end if;

  return pg_catalog.jsonb_build_object('id', v_row.id, 'deleted', true);
end;
$$;

comment on function api.delete_research_entry(uuid, integer, text, text) is
  'Version-guarded personal research deletion. Stale version raises SY004, other workspace raises SY003, a replayed idempotency key returns the original success.';

revoke all on function api.delete_research_entry(uuid, integer, text, text) from public;
revoke all on function api.delete_research_entry(uuid, integer, text, text) from anon;
grant execute on function api.delete_research_entry(uuid, integer, text, text)
  to authenticated, service_role;

commit;
