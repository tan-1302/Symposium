-- =============================================================================
-- Symposium BE-04 / research storage, immutable revisions and learning services
-- -----------------------------------------------------------------------------
-- Forward-only migration 011 (001..010 untouched). Adds:
--   1. structural validation helpers for Stage 1 / Stage 2 research documents
--   2. private.publish_research_revision — the single internal, transactional
--      publication path (service_role only, never exposed over PostgREST)
--   3. revision history + revision-specific learning projections
--   4. personal research listing and manual source management RPCs
--   5. the narrow PostgREST-exposed `research_api` schema with thin wrappers
-- No table is dropped and no existing row is rewritten.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Research document validation helpers
-- -----------------------------------------------------------------------------

-- Rich "blocks" values are arrays of block objects with a string `type`.
create or replace function private.assert_rich_blocks(p_value jsonb, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' then
    raise exception '% must be an array of rich blocks', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if jsonb_array_length(p_value) > 200 then
    raise exception '% has too many blocks', p_label
      using errcode = 'SY005', detail = 'document_too_large';
  end if;

  if exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_value) as e(value)
     where jsonb_typeof(e.value) <> 'object'
        or jsonb_typeof(e.value->'type') is distinct from 'string'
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
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' then
    raise exception '% must be an array of rich block lists', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if jsonb_array_length(p_value) > 100 then
    raise exception '% has too many entries', p_label
      using errcode = 'SY005', detail = 'document_too_large';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_value) as e(value)
     where jsonb_typeof(e.value) <> 'array'
  ) then
    raise exception '% must contain arrays of rich blocks', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;
end;
$$;

-- Arrays of UUID strings used for sourceIds fields.
create or replace function private.assert_uuid_string_array(p_value jsonb, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) <> 'array' then
    raise exception '% must be an array of source identifiers', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if jsonb_array_length(p_value) > 100 then
    raise exception '% has too many entries', p_label
      using errcode = 'SY005', detail = 'document_too_large';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_value) as e(value)
     where jsonb_typeof(e.value) <> 'string'
        or (e.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception '% must be an array of UUID strings', p_label
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;
end;
$$;

-- Stage 1 / Stage 2 document validation (mirrors the shared Zod contracts at a
-- structural level: schema version, strict key allowlist, required sections and
-- rich-block shapes). The server still validates content with the shared Zod
-- schemas before calling publication.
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
begin
  if p_stage is null or jsonb_typeof(p_stage) <> 'object' then
    raise exception 'research stage % must be an object', p_stage_no
      using errcode = 'SY005', detail = 'invalid_research_document';
  end if;

  if jsonb_typeof(p_stage->'schemaVersion') is distinct from 'number'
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

    if jsonb_typeof(p_stage->'originators') <> 'array' then
      raise exception 'stage 1 originators must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    for v_originator in
      select e.value from pg_catalog.jsonb_array_elements(p_stage->'originators') as e(value)
    loop
      if jsonb_typeof(v_originator) <> 'object'
         or jsonb_typeof(v_originator->'name') is distinct from 'string'
         or coalesce(btrim(v_originator->>'name'), '') = '' then
        raise exception 'stage 1 originator is invalid'
          using errcode = 'SY005', detail = 'invalid_research_document';
      end if;
      perform private.assert_rich_blocks(v_originator->'context', 'stage1.originator.context');
      perform private.assert_uuid_string_array(v_originator->'sourceIds', 'stage1.originator.sourceIds');
    end loop;

    if jsonb_typeof(p_stage->'historicalPeriod') not in ('string', 'null') then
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
    if jsonb_typeof(p_stage->'originalBreakthrough') not in ('array', 'null') then
      raise exception 'stage 2 originalBreakthrough must be blocks or null'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    if p_stage->'originalBreakthrough' is not null and jsonb_typeof(p_stage->'originalBreakthrough') <> 'null' then
      perform private.assert_rich_blocks(p_stage->'originalBreakthrough', 'stage2.originalBreakthrough');
    end if;
    perform private.assert_rich_block_list(p_stage->'intermediateWorkarounds', 'stage2.intermediateWorkarounds');
    perform private.assert_rich_block_list(p_stage->'modernDevelopments', 'stage2.modernDevelopments');
    perform private.assert_rich_block_list(p_stage->'limitations', 'stage2.limitations');
    perform private.assert_rich_block_list(p_stage->'crossDimensionalFraming', 'stage2.crossDimensionalFraming');
    if jsonb_typeof(p_stage->'timeline') <> 'array' then
      raise exception 'stage 2 timeline must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    if jsonb_typeof(p_stage->'claims') <> 'array' then
      raise exception 'stage 2 claims must be an array'
        using errcode = 'SY005', detail = 'invalid_research_document';
    end if;
    perform private.assert_uuid_string_array(p_stage->'sourceIds', 'stage2.sourceIds');
    return;
  end if;

  raise exception 'unsupported research stage'
    using errcode = 'SY006', detail = 'invalid_research_stage';
end;
$$;

-- Collect every source id referenced by a research stage (top-level and nested).
create or replace function private.research_stage_source_ids(p_stage jsonb)
returns uuid[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ids uuid[] := '{}'::uuid[];
  v_nested uuid[];
begin
  if p_stage is null or jsonb_typeof(p_stage) <> 'object' then
    return v_ids;
  end if;

  select coalesce(pg_catalog.array_agg((e.value #>> '{}')::uuid), '{}'::uuid[])
    into v_ids
    from pg_catalog.jsonb_array_elements(coalesce(p_stage->'sourceIds', '[]'::jsonb)) as e(value);

  if jsonb_typeof(p_stage->'originators') = 'array' then
    select coalesce(pg_catalog.array_agg((s.value #>> '{}')::uuid), '{}'::uuid[])
      into v_nested
      from pg_catalog.jsonb_array_elements(p_stage->'originators') as o(value),
           pg_catalog.jsonb_array_elements(coalesce(o.value->'sourceIds', '[]'::jsonb)) as s(value);
    v_ids := v_ids || coalesce(v_nested, '{}'::uuid[]);
  end if;

  if jsonb_typeof(p_stage->'timeline') = 'array' then
    select coalesce(pg_catalog.array_agg((s.value #>> '{}')::uuid), '{}'::uuid[])
      into v_nested
      from pg_catalog.jsonb_array_elements(p_stage->'timeline') as t(value),
           pg_catalog.jsonb_array_elements(coalesce(t.value->'sourceIds', '[]'::jsonb)) as s(value);
    v_ids := v_ids || coalesce(v_nested, '{}'::uuid[]);
  end if;

  if jsonb_typeof(p_stage->'claims') = 'array' then
    select coalesce(pg_catalog.array_agg((s.value #>> '{}')::uuid), '{}'::uuid[])
      into v_nested
      from pg_catalog.jsonb_array_elements(p_stage->'claims') as c(value),
           pg_catalog.jsonb_array_elements(coalesce(c.value->'sourceIds', '[]'::jsonb)) as s(value);
    v_ids := v_ids || coalesce(v_nested, '{}'::uuid[]);
  end if;

  return v_ids;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Internal research publication (service_role only, never exposed via HTTP)
-- -----------------------------------------------------------------------------

create or replace function private.publish_research_revision(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_stage1 jsonb,
  p_stage2 jsonb default null,
  p_provenance jsonb default '{}'::jsonb,
  p_provider text default null,
  p_model text default null,
  p_prompt_version text default null,
  p_schema_version integer default 1,
  p_created_by uuid default null,
  p_source_links jsonb default '[]'::jsonb,
  p_activate boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_observation public.observations;
  v_connection public.connections;
  v_owner uuid;
  v_revision_id uuid := pg_catalog.gen_random_uuid();
  v_member_snapshot jsonb := '{}'::jsonb;
  v_revision_no integer;
  v_link jsonb;
  v_source_id uuid;
  v_visibility text;
  v_citation_key text;
  v_role text;
  v_links integer := 0;
begin
  if p_workspace_id is null or p_entity_id is null then
    raise exception 'workspace and entity identifiers are required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_schema_version is null or p_schema_version < 1 then
    raise exception 'a positive schema version is required'
      using errcode = 'SY006', detail = 'invalid_schema_version';
  end if;

  if p_provenance is null or jsonb_typeof(p_provenance) <> 'object' then
    raise exception 'provenance must be an object'
      using errcode = 'SY005', detail = 'invalid_provenance';
  end if;

  if p_source_links is null or jsonb_typeof(p_source_links) <> 'array' then
    raise exception 'source links must be an array'
      using errcode = 'SY006', detail = 'invalid_source_links';
  end if;

  perform private.assert_research_stage(p_stage1, 1);
  if p_stage2 is not null then
    perform private.assert_research_stage(p_stage2, 2);
  end if;

  -- Lock the parent entity so concurrent publications serialise on one row.
  if p_entity_type = 'observation' then
    select * into v_observation
      from public.observations o
     where o.workspace_id = p_workspace_id
       and o.id = p_entity_id
     for update;

    if v_observation.id is null then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
    if v_observation.status = 'archived' then
      raise exception 'archived observations cannot receive new research'
        using errcode = 'SY005', detail = 'entity_archived';
    end if;
    v_owner := v_observation.created_by;
  elsif p_entity_type = 'connection' then
    select * into v_connection
      from public.connections c
     where c.workspace_id = p_workspace_id
       and c.id = p_entity_id
     for update;

    if v_connection.id is null then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
    if v_connection.status = 'archived' then
      raise exception 'archived relationships cannot receive new research'
        using errcode = 'SY005', detail = 'entity_archived';
    end if;
    v_owner := v_connection.created_by;

    select pg_catalog.jsonb_build_object(
             'memberIds',
             coalesce(pg_catalog.jsonb_agg(m.observation_id order by m.ordinal), '[]'::jsonb)
           )
      into v_member_snapshot
      from public.connection_members m
     where m.workspace_id = p_workspace_id
       and m.connection_id = p_entity_id;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  -- Every referenced source must belong to this workspace.
  if exists (
    select 1
      from unnest(
        private.research_stage_source_ids(p_stage1)
        || private.research_stage_source_ids(p_stage2)
      ) as referenced(id)
     where not exists (
       select 1 from private.sources s
        where s.workspace_id = p_workspace_id and s.id = referenced.id
     )
  ) then
    raise exception 'every cited source must belong to this workspace'
      using errcode = 'SY005', detail = 'unknown_source';
  end if;

  if p_entity_type = 'observation' then
    select coalesce(max(r.revision_no), 0) + 1
      into v_revision_no
      from private.observation_revisions r
     where r.workspace_id = p_workspace_id
       and r.observation_id = p_entity_id;

    insert into private.observation_revisions (
      id, workspace_id, observation_id, revision_no, stage1, stage2,
      provenance, provider, model, prompt_version, schema_version, created_by
    )
    values (
      v_revision_id, p_workspace_id, p_entity_id, v_revision_no, p_stage1, p_stage2,
      p_provenance, p_provider, p_model, p_prompt_version, p_schema_version,
      coalesce(p_created_by, v_owner)
    );
  else
    select coalesce(max(r.revision_no), 0) + 1
      into v_revision_no
      from private.connection_revisions r
     where r.workspace_id = p_workspace_id
       and r.connection_id = p_entity_id;

    insert into private.connection_revisions (
      id, workspace_id, connection_id, revision_no, stage1, stage2,
      member_snapshot, provenance, provider, model, prompt_version,
      schema_version, created_by
    )
    values (
      v_revision_id, p_workspace_id, p_entity_id, v_revision_no, p_stage1, p_stage2,
      v_member_snapshot, p_provenance, p_provider, p_model, p_prompt_version,
      p_schema_version, coalesce(p_created_by, v_owner)
    );
  end if;

  for v_link in
    select e.value from pg_catalog.jsonb_array_elements(p_source_links) as e(value)
  loop
    if not private.jsonb_keys_are(v_link, array['sourceId', 'visibility', 'citationKey', 'role']) then
      raise exception 'unexpected source link field'
        using errcode = 'SY006', detail = 'unexpected_input_field';
    end if;

    if jsonb_typeof(v_link->'sourceId') is distinct from 'string'
       or (v_link->>'sourceId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'a source link requires a source identifier'
        using errcode = 'SY006', detail = 'invalid_source_link';
    end if;
    v_source_id := (v_link->>'sourceId')::uuid;

    if not exists (
      select 1 from private.sources s
       where s.workspace_id = p_workspace_id and s.id = v_source_id
    ) then
      raise exception 'source not found in this workspace'
        using errcode = 'SY005', detail = 'unknown_source';
    end if;

    v_visibility := coalesce(v_link->>'visibility', 'pre_reveal');
    if v_visibility not in ('pre_reveal', 'post_reveal') then
      raise exception 'unsupported source visibility'
        using errcode = 'SY005', detail = 'invalid_source_visibility';
    end if;

    v_citation_key := nullif(btrim(coalesce(v_link->>'citationKey', '')), '');
    if v_citation_key is null or char_length(v_citation_key) > 80 then
      raise exception 'a source link requires a citation key'
        using errcode = 'SY005', detail = 'invalid_citation_key';
    end if;

    v_role := nullif(btrim(coalesce(v_link->>'role', '')), '');
    if v_role is not null and char_length(v_role) > 32 then
      raise exception 'the source role is too long'
        using errcode = 'SY005', detail = 'invalid_source_role';
    end if;

    if p_entity_type = 'observation' then
      insert into private.observation_sources (
        id, workspace_id, observation_id, revision_id, source_id,
        citation_key, visibility, role
      )
      values (
        pg_catalog.gen_random_uuid(), p_workspace_id, p_entity_id, v_revision_id,
        v_source_id, v_citation_key, v_visibility, v_role
      );
    else
      insert into private.connection_sources (
        id, workspace_id, connection_id, revision_id, source_id,
        citation_key, visibility, role
      )
      values (
        pg_catalog.gen_random_uuid(), p_workspace_id, p_entity_id, v_revision_id,
        v_source_id, v_citation_key, v_visibility, v_role
      );
    end if;

    v_links := v_links + 1;
  end loop;

  if coalesce(p_activate, true) then
    if p_entity_type = 'observation' then
      update public.observations o
         set active_revision_id = v_revision_id,
             status = 'ready',
             version = o.version + 1,
             updated_at = pg_catalog.now()
       where o.workspace_id = p_workspace_id
         and o.id = p_entity_id;
    else
      update public.connections c
         set active_revision_id = v_revision_id,
             status = 'ready',
             version = c.version + 1,
             updated_at = pg_catalog.now()
       where c.workspace_id = p_workspace_id
         and c.id = p_entity_id;
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'revisionId', v_revision_id,
    'revisionNo', v_revision_no,
    'schemaVersion', p_schema_version,
    'entityType', p_entity_type,
    'entityId', p_entity_id,
    'stage2Published', p_stage2 is not null,
    'activated', coalesce(p_activate, true),
    'sourceLinks', v_links
  );
end;
$$;

-- Publication is internal: service_role only, never exposed over PostgREST.
revoke all on function private.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) from public;
revoke all on function private.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) from anon;
revoke all on function private.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) from authenticated;
grant execute on function private.publish_research_revision(
  uuid, text, uuid, jsonb, jsonb, jsonb, text, text, text, integer, uuid, jsonb, boolean
) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Revision history and revision-specific learning projections
-- -----------------------------------------------------------------------------

create or replace function api.list_research_revisions(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_id is null then
    raise exception 'entity id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select coalesce(pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', r.id,
               'revisionNo', r.revision_no,
               'schemaVersion', r.schema_version,
               'createdAt', private.iso_utc(r.created_at),
               'stage1Available', r.stage1 is not null,
               'stage2State', case
                 when r.stage2 is null then 'none'
                 when exists (
                   select 1 from private.observation_reveals rv
                    where rv.workspace_id = p_workspace_id
                      and rv.user_id = v_uid
                      and rv.revision_id = r.id
                 ) then 'revealed'
                 else 'locked'
               end
             ) order by r.revision_no desc
           ), '[]'::jsonb)
      into v_result
      from private.observation_revisions r
     where r.workspace_id = p_workspace_id
       and r.observation_id = p_entity_id;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select coalesce(pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', r.id,
               'revisionNo', r.revision_no,
               'schemaVersion', r.schema_version,
               'createdAt', private.iso_utc(r.created_at),
               'stage1Available', r.stage1 is not null,
               'stage2State', case
                 when r.stage2 is null then 'none'
                 when exists (
                   select 1 from private.connection_reveals rv
                    where rv.workspace_id = p_workspace_id
                      and rv.user_id = v_uid
                      and rv.revision_id = r.id
                 ) then 'revealed'
                 else 'locked'
               end
             ) order by r.revision_no desc
           ), '[]'::jsonb)
      into v_result
      from private.connection_revisions r
     where r.workspace_id = p_workspace_id
       and r.connection_id = p_entity_id;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  return v_result;
end;
$$;

-- Revision-specific safe projection: same shape as private.learning_dto but
-- pinned to one historical revision, with reveal rules applied per revision.
create or replace function private.revision_learning_dto(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_revision_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_stage1 jsonb;
  v_stage2 jsonb;
  v_revealed boolean := false;
  v_stage2_projection jsonb;
  v_sources jsonb := '[]'::jsonb;
begin
  if p_entity_type = 'observation' then
    select r.stage1, r.stage2
      into v_stage1, v_stage2
      from private.observation_revisions r
     where r.workspace_id = p_workspace_id
       and r.observation_id = p_entity_id
       and r.id = p_revision_id;

    if not found then
      raise exception 'revision not found'
        using errcode = 'SY003', detail = 'revision_not_found';
    end if;

    select exists (
      select 1 from private.observation_reveals rv
       where rv.workspace_id = p_workspace_id
         and rv.user_id = p_user_id
         and rv.revision_id = p_revision_id
    ) into v_revealed;
  elsif p_entity_type = 'connection' then
    select r.stage1, r.stage2
      into v_stage1, v_stage2
      from private.connection_revisions r
     where r.workspace_id = p_workspace_id
       and r.connection_id = p_entity_id
       and r.id = p_revision_id;

    if not found then
      raise exception 'revision not found'
        using errcode = 'SY003', detail = 'revision_not_found';
    end if;

    select exists (
      select 1 from private.connection_reveals rv
       where rv.workspace_id = p_workspace_id
         and rv.user_id = p_user_id
         and rv.revision_id = p_revision_id
    ) into v_revealed;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if v_stage2 is null then
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'not_generated', 'revisionId', null::uuid
    );
  elsif v_revealed then
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'revealed', 'revisionId', p_revision_id, 'content', v_stage2
    );
  else
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'locked', 'revisionId', p_revision_id
    );
  end if;

  if p_entity_type = 'observation' then
    select coalesce(pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', s.id, 'title', s.title, 'url', s.normalized_url,
               'authors', pg_catalog.to_jsonb(s.authors), 'publisher', s.publisher,
               'publishedAt', private.iso_utc(s.published_at),
               'retrievedAt', private.iso_utc(s.retrieved_at),
               'sourceType', s.source_type, 'snippet', s.snippet,
               'visibility', os.visibility, 'citationKey', os.citation_key
             ) order by os.created_at, os.id
           ), '[]'::jsonb)
      into v_sources
      from private.observation_sources os
      join private.sources s
        on s.workspace_id = os.workspace_id and s.id = os.source_id
     where os.workspace_id = p_workspace_id
       and os.observation_id = p_entity_id
       and (os.revision_id is null or os.revision_id = p_revision_id)
       and (os.visibility = 'pre_reveal' or v_revealed);
  else
    select coalesce(pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', s.id, 'title', s.title, 'url', s.normalized_url,
               'authors', pg_catalog.to_jsonb(s.authors), 'publisher', s.publisher,
               'publishedAt', private.iso_utc(s.published_at),
               'retrievedAt', private.iso_utc(s.retrieved_at),
               'sourceType', s.source_type, 'snippet', s.snippet,
               'visibility', os.visibility, 'citationKey', os.citation_key
             ) order by os.created_at, os.id
           ), '[]'::jsonb)
      into v_sources
      from private.connection_sources os
      join private.sources s
        on s.workspace_id = os.workspace_id and s.id = os.source_id
     where os.workspace_id = p_workspace_id
       and os.connection_id = p_entity_id
       and (os.revision_id is null or os.revision_id = p_revision_id)
       and (os.visibility = 'pre_reveal' or v_revealed);
  end if;

  return pg_catalog.jsonb_build_object(
    'revisionId', p_revision_id,
    'stage1', v_stage1,
    'stage2', v_stage2_projection,
    'sources', v_sources
  );
end;
$$;

create or replace function api.get_learning_revision(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_revision_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_id is null then
    raise exception 'entity id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_revision_id is null then
    raise exception 'revision id is required'
      using errcode = 'SY006', detail = 'revision_required';
  end if;

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  return private.revision_learning_dto(
    p_workspace_id, p_entity_type, p_entity_id, p_revision_id, v_uid
  );
end;
$$;

create or replace function api.list_research_entries(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_id is null then
    raise exception 'entity id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select coalesce(pg_catalog.jsonb_agg(private.research_entry_dto(r) order by r.updated_at desc, r.id), '[]'::jsonb)
      into v_result
      from public.research_entries r
     where r.workspace_id = p_workspace_id
       and r.observation_id = p_entity_id;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select coalesce(pg_catalog.jsonb_agg(private.research_entry_dto(r) order by r.updated_at desc, r.id), '[]'::jsonb)
      into v_result
      from public.research_entries r
     where r.workspace_id = p_workspace_id
       and r.connection_id = p_entity_id;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Manual source management
-- -----------------------------------------------------------------------------

create or replace function private.source_dto(row_in private.sources)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'url', s.normalized_url,
    'authors', pg_catalog.to_jsonb(s.authors),
    'publisher', s.publisher,
    'publishedAt', private.iso_utc(s.published_at),
    'retrievedAt', private.iso_utc(s.retrieved_at),
    'sourceType', s.source_type,
    'snippet', s.snippet
  )
  from private.sources s
  where s.workspace_id = row_in.workspace_id
    and s.id = row_in.id;
$$;

create or replace function private.require_iso_timestamp(p_value text, p_label text)
returns timestamp with time zone
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null then
    return null;
  end if;
  if p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)?)?$' then
    raise exception '% must be an ISO-8601 timestamp', p_label
      using errcode = 'SY005', detail = 'invalid_timestamp';
  end if;
  return p_value::timestamp with time zone;
end;
$$;

create or replace function api.create_source(
  p_workspace_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_title text;
  v_url text;
  v_authors text[];
  v_publisher text;
  v_source_type text;
  v_snippet text;
  v_published_at timestamp with time zone;
  v_retrieved_at timestamp with time zone;
  v_row private.sources;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(
    p_input,
    array['title', 'url', 'authors', 'publisher', 'publishedAt', 'retrievedAt', 'sourceType', 'snippet']
  ) then
    raise exception 'unexpected source input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_title := nullif(btrim(coalesce(private.require_string(p_input, 'title', 300), '')), '');
  if v_title is null then
    raise exception 'a source requires a title'
      using errcode = 'SY005', detail = 'title_required';
  end if;

  v_url := nullif(btrim(coalesce(private.require_string(p_input, 'url', 2048), '')), '');
  if v_url is not null then
    if char_length(v_url) < 8 or v_url !~* '^https?://[^[:space:]]+$' then
      raise exception 'a source url must be an http(s) URL'
        using errcode = 'SY005', detail = 'invalid_source_url';
    end if;
  end if;

  v_authors := private.require_string_array(p_input, 'authors', 20, 160);

  v_publisher := nullif(btrim(coalesce(private.require_string(p_input, 'publisher', 160), '')), '');

  v_source_type := coalesce(nullif(btrim(coalesce(p_input->>'sourceType', '')), ''), 'manual');
  if v_source_type not in ('web', 'manual', 'photo') then
    raise exception 'unsupported source type'
      using errcode = 'SY005', detail = 'invalid_source_type';
  end if;

  v_snippet := private.require_string(p_input, 'snippet', 2000);

  v_published_at := private.require_iso_timestamp(
    nullif(btrim(coalesce(p_input->>'publishedAt', '')), ''), 'publishedAt'
  );
  v_retrieved_at := private.require_iso_timestamp(
    nullif(btrim(coalesce(p_input->>'retrievedAt', '')), ''), 'retrievedAt'
  );

  insert into private.sources (
    id, workspace_id, created_by, title, normalized_url, authors, publisher,
    published_at, retrieved_at, source_type, metadata, snippet
  )
  values (
    pg_catalog.gen_random_uuid(), p_workspace_id, v_uid, v_title, v_url,
    coalesce(v_authors, '{}'::text[]), v_publisher, v_published_at, v_retrieved_at,
    v_source_type, '{}'::jsonb, v_snippet
  )
  returning * into v_row;

  return private.source_dto(v_row);
end;
$$;

create or replace function api.list_sources(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  select coalesce(pg_catalog.jsonb_agg(private.source_dto(s) order by s.created_at desc, s.id), '[]'::jsonb)
    into v_result
    from private.sources s
   where s.workspace_id = p_workspace_id;

  return v_result;
end;
$$;

create or replace function api.link_source(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source_id uuid;
  v_revision_id uuid;
  v_visibility text;
  v_citation_key text;
  v_role text;
  v_link_id uuid := pg_catalog.gen_random_uuid();
  v_source private.sources;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_id is null then
    raise exception 'entity id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if not private.jsonb_keys_are(
    p_input,
    array['sourceId', 'revisionId', 'visibility', 'citationKey', 'role']
  ) then
    raise exception 'unexpected source link field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  if jsonb_typeof(p_input->'sourceId') is distinct from 'string'
     or (p_input->>'sourceId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'a source link requires a source identifier'
      using errcode = 'SY006', detail = 'invalid_source_link';
  end if;
  v_source_id := (p_input->>'sourceId')::uuid;

  select * into v_source
    from private.sources s
   where s.workspace_id = p_workspace_id
     and s.id = v_source_id;

  if v_source.id is null then
    raise exception 'source not found in this workspace'
      using errcode = 'SY005', detail = 'unknown_source';
  end if;

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if (p_input ? 'revisionId') and jsonb_typeof(p_input->'revisionId') <> 'null' then
    if jsonb_typeof(p_input->'revisionId') is distinct from 'string'
       or (p_input->>'revisionId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'revisionId must be a UUID string'
        using errcode = 'SY006', detail = 'invalid_revision_id';
    end if;
    v_revision_id := (p_input->>'revisionId')::uuid;

    if p_entity_type = 'observation' then
      if not exists (
        select 1 from private.observation_revisions r
         where r.workspace_id = p_workspace_id
           and r.observation_id = p_entity_id
           and r.id = v_revision_id
      ) then
        raise exception 'revision not found for this entity'
          using errcode = 'SY003', detail = 'revision_not_found';
      end if;
    else
      if not exists (
        select 1 from private.connection_revisions r
         where r.workspace_id = p_workspace_id
           and r.connection_id = p_entity_id
           and r.id = v_revision_id
      ) then
        raise exception 'revision not found for this entity'
          using errcode = 'SY003', detail = 'revision_not_found';
      end if;
    end if;
  end if;

  v_visibility := coalesce(nullif(btrim(coalesce(p_input->>'visibility', '')), ''), 'pre_reveal');
  if v_visibility not in ('pre_reveal', 'post_reveal') then
    raise exception 'unsupported source visibility'
      using errcode = 'SY005', detail = 'invalid_source_visibility';
  end if;

  v_citation_key := nullif(btrim(coalesce(private.require_string(p_input, 'citationKey', 80), '')), '');
  if v_citation_key is null then
    raise exception 'a source link requires a citation key'
      using errcode = 'SY005', detail = 'invalid_citation_key';
  end if;

  v_role := nullif(btrim(coalesce(private.require_string(p_input, 'role', 32), '')), '');

  if p_entity_type = 'observation' then
    insert into private.observation_sources (
      id, workspace_id, observation_id, revision_id, source_id, citation_key, visibility, role
    )
    values (
      v_link_id, p_workspace_id, p_entity_id, v_revision_id, v_source_id,
      v_citation_key, v_visibility, v_role
    );
  else
    insert into private.connection_sources (
      id, workspace_id, connection_id, revision_id, source_id, citation_key, visibility, role
    )
    values (
      v_link_id, p_workspace_id, p_entity_id, v_revision_id, v_source_id,
      v_citation_key, v_visibility, v_role
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_link_id,
    'entityRef', pg_catalog.jsonb_build_object('type', p_entity_type, 'id', p_entity_id),
    'revisionId', v_revision_id,
    'visibility', v_visibility,
    'citationKey', v_citation_key,
    'role', v_role,
    'source', private.source_dto(v_source)
  );
end;
$$;

create or replace function api.unlink_source(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_link_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision_id uuid;
  v_found boolean := false;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_id is null or p_link_id is null then
    raise exception 'entity and link identifiers are required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_entity_type = 'observation' then
    select os.revision_id into v_revision_id
      from private.observation_sources os
     where os.workspace_id = p_workspace_id
       and os.observation_id = p_entity_id
       and os.id = p_link_id
     for update;
    v_found := found;
  elsif p_entity_type = 'connection' then
    select cs.revision_id into v_revision_id
      from private.connection_sources cs
     where cs.workspace_id = p_workspace_id
       and cs.connection_id = p_entity_id
       and cs.id = p_link_id
     for update;
    v_found := found;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if not v_found then
    raise exception 'source link not found'
      using errcode = 'SY003', detail = 'source_link_not_found';
  end if;

  -- Links attached to a published revision are immutable research provenance.
  if v_revision_id is not null then
    raise exception 'a source linked to a published revision cannot be removed'
      using errcode = 'SY005', detail = 'immutable_revision_provenance';
  end if;

  if p_entity_type = 'observation' then
    delete from private.observation_sources os
     where os.workspace_id = p_workspace_id
       and os.observation_id = p_entity_id
       and os.id = p_link_id;
  else
    delete from private.connection_sources cs
     where cs.workspace_id = p_workspace_id
       and cs.connection_id = p_entity_id
       and cs.id = p_link_id;
  end if;

  return pg_catalog.jsonb_build_object('id', p_link_id, 'deleted', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Narrow exposed research/learning RPC surface
-- -----------------------------------------------------------------------------

create schema if not exists research_api;

comment on schema research_api is
  'Narrow PostgREST-exposed research/learning RPC surface (thin wrappers over api.*). Publication stays private.';

revoke all on schema research_api from public;
revoke all on schema research_api from anon;
grant usage on schema research_api to authenticated, service_role;

create or replace function research_api.get_learning(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.get_learning(p_workspace_id, p_entity_type, p_entity_id);
$$;

create or replace function research_api.reveal_learning(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid, p_revision_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.reveal_learning(p_workspace_id, p_entity_type, p_entity_id, p_revision_id);
$$;

create or replace function research_api.get_learning_revision(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid, p_revision_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.get_learning_revision(p_workspace_id, p_entity_type, p_entity_id, p_revision_id);
$$;

create or replace function research_api.list_research_revisions(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.list_research_revisions(p_workspace_id, p_entity_type, p_entity_id);
$$;

create or replace function research_api.list_research_entries(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.list_research_entries(p_workspace_id, p_entity_type, p_entity_id);
$$;

create or replace function research_api.create_research_entry(
  p_workspace_id uuid, p_input jsonb, p_request_hash text, p_idempotency_key text
) returns jsonb language sql security definer set search_path = '' as $$
  select api.create_research_entry(p_workspace_id, p_input, p_request_hash, p_idempotency_key);
$$;

create or replace function research_api.update_research_entry(
  p_entry_id uuid, p_expected_version integer, p_input jsonb
) returns jsonb language sql security definer set search_path = '' as $$
  select api.update_research_entry(p_entry_id, p_expected_version, p_input);
$$;

create or replace function research_api.delete_research_entry(
  p_entry_id uuid, p_expected_version integer, p_idempotency_key text, p_request_hash text
) returns jsonb language sql security definer set search_path = '' as $$
  select api.delete_research_entry(p_entry_id, p_expected_version, p_idempotency_key, p_request_hash);
$$;

create or replace function research_api.create_source(
  p_workspace_id uuid, p_input jsonb
) returns jsonb language sql security definer set search_path = '' as $$
  select api.create_source(p_workspace_id, p_input);
$$;

create or replace function research_api.list_sources(
  p_workspace_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.list_sources(p_workspace_id);
$$;

create or replace function research_api.link_source(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid, p_input jsonb
) returns jsonb language sql security definer set search_path = '' as $$
  select api.link_source(p_workspace_id, p_entity_type, p_entity_id, p_input);
$$;

create or replace function research_api.unlink_source(
  p_workspace_id uuid, p_entity_type text, p_entity_id uuid, p_link_id uuid
) returns jsonb language sql security definer set search_path = '' as $$
  select api.unlink_source(p_workspace_id, p_entity_type, p_entity_id, p_link_id);
$$;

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


-- Explicit grants for the new api.* implementations (future functions are
-- deny-by-default since migration 008) and for every research_api wrapper.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'api'
        and p.proname in (
          'list_research_revisions', 'get_learning_revision', 'list_research_entries',
          'create_source', 'list_sources', 'link_source', 'unlink_source'
        )
  loop
    execute format('revoke all on function %s from public, anon', r.signature);
    execute format('grant execute on function %s to authenticated, service_role', r.signature);
  end loop;

  for r in
    select p.oid::regprocedure as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'research_api'
  loop
    execute format('revoke all on function %s from public, anon', r.signature);
    execute format('grant execute on function %s to authenticated, service_role', r.signature);
  end loop;
end
$$;

commit;













