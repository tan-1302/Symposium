-- =============================================================================
-- Symposium BE-03 / graph persistence and knowledge-management services
-- -----------------------------------------------------------------------------
-- Forward-only migration 009 (001..008 untouched). Adds:
--   1. cluster persistence foundations (public.clusters / cluster_members + RLS)
--   2. entity retrieval, versioned updates, archive preview/archival RPCs
--   3. safe lexical knowledge search
--   4. the narrow PostgREST-exposed `graph_api` schema with thin wrappers over
--      the api.* implementations (actor still derived from auth.uid()).
-- No table is dropped and no existing row is rewritten.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Cluster persistence foundations
-- -----------------------------------------------------------------------------

create table if not exists public.clusters (
  id uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id),
  label text not null,
  safe_summary text not null default '',
  status text not null default 'draft',
  version integer not null default 1,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  constraint clusters_id_tenant_key unique (workspace_id, id),
  constraint clusters_label_check
    check (char_length(btrim(label)) between 1 and 160),
  constraint clusters_safe_summary_check check (char_length(safe_summary) <= 2000),
  constraint clusters_status_check
    check (status in ('draft', 'ready', 'archived')),
  constraint clusters_version_check check (version > 0),
  constraint clusters_timestamps_check check (updated_at >= created_at)
);

create table if not exists public.cluster_members (
  workspace_id uuid not null,
  cluster_id uuid not null,
  observation_id uuid not null,
  ordinal integer not null,
  created_at timestamp with time zone not null default now(),
  primary key (workspace_id, cluster_id, observation_id),
  constraint cluster_members_cluster_fk
    foreign key (workspace_id, cluster_id)
    references public.clusters(workspace_id, id) on delete cascade,
  constraint cluster_members_observation_fk
    foreign key (workspace_id, observation_id)
    references public.observations(workspace_id, id) on delete restrict,
  constraint cluster_members_ordinal_key unique (workspace_id, cluster_id, ordinal),
  constraint cluster_members_ordinal_check check (ordinal >= 0 and ordinal < 512)
);

create index if not exists clusters_workspace_idx
  on public.clusters (workspace_id, updated_at desc);

create or replace trigger clusters_touch_updated_at
  before update on public.clusters
  for each row execute function private.touch_updated_at();

alter table public.clusters enable row level security;
alter table public.cluster_members enable row level security;

drop policy if exists clusters_read_workspace on public.clusters;
create policy clusters_read_workspace on public.clusters
  for select using (private.is_workspace_member(workspace_id));

drop policy if exists cluster_members_read_workspace on public.cluster_members;
create policy cluster_members_read_workspace on public.cluster_members
  for select using (private.is_workspace_member(workspace_id));

revoke all on public.clusters from public, anon, authenticated;
revoke all on public.cluster_members from public, anon, authenticated;
grant select on public.clusters to authenticated, service_role;
grant select on public.cluster_members to authenticated, service_role;
grant insert, update, delete on public.clusters to service_role;
grant insert, update, delete on public.cluster_members to service_role;

-- -----------------------------------------------------------------------------
-- 2. Shared helpers
-- -----------------------------------------------------------------------------

-- Case-insensitive containment without LIKE wildcard escaping pitfalls.
create or replace function private.text_contains(needle text, value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select needle is not null
     and value is not null
     and pg_catalog.strpos(pg_catalog.lower(value), needle) > 0;
$$;

create or replace function private.cluster_dto(row_in public.clusters)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', c.id,
    'label', c.label,
    'safeSummary', c.safe_summary,
    'memberIds', coalesce((
      select pg_catalog.jsonb_agg(m.observation_id order by m.ordinal)
        from public.cluster_members m
       where m.workspace_id = c.workspace_id
         and m.cluster_id = c.id
    ), '[]'::jsonb),
    'status', c.status,
    'version', c.version,
    'createdAt', private.iso_utc(c.created_at),
    'updatedAt', private.iso_utc(c.updated_at)
  )
  from public.clusters c
  where c.workspace_id = row_in.workspace_id
    and c.id = row_in.id;
$$;

create or replace function private.require_version(input jsonb, key text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_value jsonb := input->key;
begin
  if v_value is null or jsonb_typeof(v_value) <> 'number' then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

  if (v_value #>> '{}') !~ '^[1-9][0-9]{0,8}$' then
    raise exception 'expectedVersion must be a positive integer'
      using errcode = 'SY006', detail = 'invalid_expected_version';
  end if;

  return (v_value #>> '{}')::integer;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Entity retrieval
-- -----------------------------------------------------------------------------

create or replace function api.get_observation(
  p_workspace_id uuid,
  p_observation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.observations;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_observation_id is null then
    raise exception 'observation id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  select * into v_row
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id = p_observation_id;

  if v_row.id is null then
    raise exception 'observation not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  return private.observation_dto(v_row);
end;
$$;

create or replace function api.get_connection(
  p_workspace_id uuid,
  p_connection_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.connections;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_connection_id is null then
    raise exception 'connection id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  select * into v_row
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.id = p_connection_id;

  if v_row.id is null then
    raise exception 'relationship not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  return private.connection_dto(v_row);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Versioned observation updates (optimistic concurrency)
-- -----------------------------------------------------------------------------

create or replace function api.update_observation(
  p_workspace_id uuid,
  p_observation_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected integer;
  v_row public.observations;
  v_title text;
  v_safe_summary text;
  v_dimension text;
  v_tags text[];
  v_raw_context jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_observation_id is null then
    raise exception 'observation id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if not private.jsonb_keys_are(
    p_input,
    array['expectedVersion', 'title', 'safeSummary', 'dimension', 'tags', 'rawContext']
  ) then
    raise exception 'unexpected observation update field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_expected := private.require_version(p_input, 'expectedVersion');

  select * into v_row
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id = p_observation_id
   for update;

  if v_row.id is null then
    raise exception 'observation not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  if v_row.status = 'archived' then
    raise exception 'archived observations cannot be edited'
      using errcode = 'SY005', detail = 'entity_archived';
  end if;

  if v_row.version <> v_expected then
    raise exception 'observation changed since it was loaded'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  if (p_input ? 'title') then
    v_title := private.require_string(p_input, 'title', 160);
    if v_title is null or btrim(v_title) = '' then
      raise exception 'title is required'
        using errcode = 'SY005', detail = 'invalid_title';
    end if;
    v_title := btrim(v_title);
  end if;

  if (p_input ? 'safeSummary') then
    v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
    if v_safe_summary is null then
      raise exception 'safeSummary must be a string'
        using errcode = 'SY005', detail = 'invalid_safe_summary';
    end if;
  end if;

  if (p_input ? 'dimension') then
    if jsonb_typeof(p_input->'dimension') = 'null' then
      v_dimension := null;
    else
      v_dimension := nullif(btrim(coalesce(private.require_string(p_input, 'dimension', 64), '')), '');
      if v_dimension is null then
        raise exception 'dimension cannot be blank when provided'
          using errcode = 'SY005', detail = 'invalid_dimension';
      end if;
    end if;
  end if;

  if (p_input ? 'tags') then
    v_tags := private.normalize_tags(private.require_string_array(p_input, 'tags', 24, 48));
  end if;

  if (p_input ? 'rawContext') then
    if v_row.kind <> 'self_observation' then
      raise exception 'raw context is only valid on a self-observation'
        using errcode = 'SY005', detail = 'raw_context_not_allowed';
    end if;
    if jsonb_typeof(p_input->'rawContext') = 'null' then
      v_raw_context := null;
    else
      v_raw_context := p_input->'rawContext';
      perform private.assert_rich_doc(v_raw_context);
    end if;
  end if;

  update public.observations o
     set title = coalesce(v_title, o.title),
         safe_summary = coalesce(v_safe_summary, o.safe_summary),
         dimension = case when (p_input ? 'dimension') then v_dimension else o.dimension end,
         tags = coalesce(v_tags, o.tags),
         raw_context = case when (p_input ? 'rawContext') then v_raw_context else o.raw_context end,
         version = o.version + 1,
         updated_at = pg_catalog.now()
   where o.workspace_id = p_workspace_id
     and o.id = p_observation_id
   returning * into v_row;

  return private.observation_dto(v_row);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Versioned relationship updates with atomic membership replacement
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

-- -----------------------------------------------------------------------------
-- 6. Archive preview and archival (atomic, history preserving)
-- -----------------------------------------------------------------------------

create or replace function private.active_incident_connection_ids(
  p_workspace_id uuid,
  p_observation_id uuid
)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(c.id order by c.id), '{}'::uuid[])
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived'
     and exists (
       select 1 from public.connection_members m
        where m.workspace_id = c.workspace_id
          and m.connection_id = c.id
          and m.observation_id = p_observation_id
     );
$$;

create or replace function api.preview_archive(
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
  v_observation public.observations;
  v_connection public.connections;
  v_ids uuid[];
  v_relationships jsonb;
  v_counts jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_type is null or p_entity_type not in ('observation', 'connection') then
    raise exception 'unsupported archive entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if p_entity_id is null then
    raise exception 'entity id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_entity_type = 'observation' then
    select * into v_observation
      from public.observations o
     where o.workspace_id = p_workspace_id and o.id = p_entity_id;

    if v_observation.id is null then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
    if v_observation.status = 'archived' then
      raise exception 'this observation is already archived'
        using errcode = 'SY005', detail = 'entity_archived';
    end if;

    v_ids := private.active_incident_connection_ids(p_workspace_id, p_entity_id);

    select coalesce(pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'id', c.id,
               'kind', case c.kind when 'structured' then 'connection' else 'self-string' end,
               'title', c.title,
               'memberIds', (
                 select coalesce(pg_catalog.jsonb_agg(m.observation_id order by m.ordinal), '[]'::jsonb)
                   from public.connection_members m
                  where m.workspace_id = c.workspace_id
                    and m.connection_id = c.id
               )
             ) order by c.id
           ), '[]'::jsonb)
      into v_relationships
      from public.connections c
     where c.workspace_id = p_workspace_id
       and c.id = any (v_ids);

    select pg_catalog.jsonb_build_object(
      'affectedRelationships', pg_catalog.cardinality(v_ids),
      'preservedResearchEntries', (
        select count(*) from public.research_entries r
         where r.workspace_id = p_workspace_id and r.observation_id = p_entity_id
      ),
      'preservedRevisions', (
        select count(*) from private.observation_revisions r
         where r.workspace_id = p_workspace_id and r.observation_id = p_entity_id
      ),
      'preservedSourceLinks', (
        select count(*) from private.observation_sources s
         where s.workspace_id = p_workspace_id and s.observation_id = p_entity_id
      ),
      'preservedLayoutPositions', (
        select count(*) from public.graph_layout_positions p
         where p.workspace_id = p_workspace_id and p.observation_id = p_entity_id
      )
    ) into v_counts;

    return pg_catalog.jsonb_build_object(
      'entityType', 'observation',
      'entityId', v_observation.id,
      'version', v_observation.version,
      'affectedRelationships', v_relationships,
      'counts', v_counts
    );
  end if;

  select * into v_connection
    from public.connections c
   where c.workspace_id = p_workspace_id and c.id = p_entity_id;

  if v_connection.id is null then
    raise exception 'relationship not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;
  if v_connection.status = 'archived' then
    raise exception 'this relationship is already archived'
      using errcode = 'SY005', detail = 'entity_archived';
  end if;

  select pg_catalog.jsonb_build_object(
    'affectedRelationships', 0,
    'preservedResearchEntries', (
      select count(*) from public.research_entries r
       where r.workspace_id = p_workspace_id and r.connection_id = p_entity_id
    ),
    'preservedRevisions', (
      select count(*) from private.connection_revisions r
       where r.workspace_id = p_workspace_id and r.connection_id = p_entity_id
    ),
    'preservedSourceLinks', (
      select count(*) from private.connection_sources s
       where s.workspace_id = p_workspace_id and s.connection_id = p_entity_id
    ),
    'preservedLayoutPositions', 0
  ) into v_counts;

  return pg_catalog.jsonb_build_object(
    'entityType', 'connection',
    'entityId', v_connection.id,
    'version', v_connection.version,
    'affectedRelationships', '[]'::jsonb,
    'counts', v_counts
  );
end;
$$;

create or replace function api.archive_observation(
  p_workspace_id uuid,
  p_observation_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.observations;
  v_ids uuid[];
  v_id uuid;
  v_archived uuid[] := '{}'::uuid[];
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_observation_id is null then
    raise exception 'observation id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

  select * into v_row
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id = p_observation_id
   for update;

  if v_row.id is null then
    raise exception 'observation not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  if v_row.status = 'archived' then
    raise exception 'this observation was already archived'
      using errcode = 'SY004', detail = 'already_archived';
  end if;

  if v_row.version <> p_expected_version then
    raise exception 'observation changed since the preview was loaded'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  v_ids := private.active_incident_connection_ids(p_workspace_id, p_observation_id);

  foreach v_id in array v_ids loop
    update public.connections c
       set status = 'archived',
           version = c.version + 1,
           updated_at = pg_catalog.now()
     where c.workspace_id = p_workspace_id
       and c.id = v_id
       and c.status <> 'archived';
    if found then
      v_archived := pg_catalog.array_append(v_archived, v_id);
    end if;
  end loop;

  update public.observations o
     set status = 'archived',
         version = o.version + 1,
         updated_at = pg_catalog.now()
   where o.workspace_id = p_workspace_id
     and o.id = p_observation_id
   returning * into v_row;

  return pg_catalog.jsonb_build_object(
    'entityType', 'observation',
    'entityId', v_row.id,
    'version', v_row.version,
    'archivedRelationshipIds', pg_catalog.to_jsonb(v_archived)
  );
end;
$$;

create or replace function api.archive_connection(
  p_workspace_id uuid,
  p_connection_id uuid,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.connections;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_connection_id is null then
    raise exception 'connection id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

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
    raise exception 'this relationship was already archived'
      using errcode = 'SY004', detail = 'already_archived';
  end if;

  if v_row.version <> p_expected_version then
    raise exception 'relationship changed since the preview was loaded'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  update public.connections c
     set status = 'archived',
         version = c.version + 1,
         updated_at = pg_catalog.now()
   where c.workspace_id = p_workspace_id
     and c.id = p_connection_id
   returning * into v_row;

  return pg_catalog.jsonb_build_object(
    'entityType', 'connection',
    'entityId', v_row.id,
    'version', v_row.version,
    'archivedRelationshipIds', '[]'::jsonb
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Safe lexical knowledge search (metadata only)
-- -----------------------------------------------------------------------------

create or replace function api.search_knowledge(
  p_workspace_id uuid,
  p_text text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_needle text;
  v_results jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  v_needle := pg_catalog.lower(btrim(coalesce(p_text, '')));
  if char_length(v_needle) < 2 then
    raise exception 'enter at least two characters'
      using errcode = 'SY005', detail = 'search_text_too_short';
  end if;
  if char_length(v_needle) > 120 then
    raise exception 'search text is too long'
      using errcode = 'SY005', detail = 'search_text_too_long';
  end if;

  with candidates as (
    select
      'node'::text as result_type,
      o.id,
      case o.kind when 'standard' then 'observation' else 'self-observation' end as kind,
      o.title,
      o.safe_summary,
      o.dimension,
      o.tags,
      pg_catalog.array_remove(array[
        case when private.text_contains(v_needle, o.title) then 'title'::text end,
        case when private.text_contains(v_needle, o.safe_summary) then 'safeSummary'::text end,
        case when private.text_contains(v_needle, o.dimension) then 'dimension'::text end,
        case when exists (
          select 1 from unnest(o.tags) as t(value)
           where private.text_contains(v_needle, t.value)
        ) then 'tag'::text end,
        case when private.text_contains(
                    v_needle,
                    case o.kind when 'standard' then 'observation' else 'self-observation' end
                  )
               or (o.kind = 'self_observation'
                   and private.text_contains(v_needle, 'self observation'))
          then 'kind'::text end
      ], null) as matched
    from public.observations o
    where o.workspace_id = p_workspace_id
      and o.status <> 'archived'
    union all
    select
      'relationship'::text as result_type,
      c.id,
      case c.kind when 'structured' then 'connection' else 'self-string' end as kind,
      coalesce(
        c.title,
        case c.kind when 'structured' then 'Untitled connection' else 'Untitled self-string' end
      ) as title,
      c.safe_summary,
      null::text as dimension,
      '{}'::text[] as tags,
      pg_catalog.array_remove(array[
        case when private.text_contains(
                    v_needle,
                    coalesce(
                      c.title,
                      case c.kind when 'structured' then 'Untitled connection' else 'Untitled self-string' end
                    )
                  ) then 'title'::text end,
        case when private.text_contains(v_needle, c.safe_summary) then 'safeSummary'::text end,
        case when private.text_contains(
                    v_needle,
                    case c.kind when 'structured' then 'connection' else 'self-string' end
                  )
               or (c.kind = 'self_string'
                   and private.text_contains(v_needle, 'self string'))
          then 'kind'::text end
      ], null) as matched
    from public.connections c
    where c.workspace_id = p_workspace_id
      and c.status <> 'archived'
  ),
  ranked as (
    select scored.*
    from (
      select
        candidates.*,
        case
          when pg_catalog.strpos(pg_catalog.lower(candidates.title), v_needle) = 1 then 0
          when private.text_contains(v_needle, candidates.title) then 1
          else 2
        end as score
      from candidates
      where pg_catalog.cardinality(candidates.matched) > 0
    ) as scored
    order by scored.score, pg_catalog.lower(scored.title), scored.id
    limit 20
  )
  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'type', r.result_type,
             'id', r.id,
             'kind', r.kind,
             'title', r.title,
             'safeSummary', r.safe_summary,
             'dimension', r.dimension,
             'tags', pg_catalog.to_jsonb(r.tags),
             'matchedFields', pg_catalog.to_jsonb(r.matched)
           ) order by r.score, pg_catalog.lower(r.title), r.id
         ), '[]'::jsonb)
    into v_results
    from ranked r;

  return v_results;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Cluster persistence (workspace scoped, versioned)
-- -----------------------------------------------------------------------------

create or replace function api.get_clusters(p_workspace_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clusters jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);

  select coalesce(pg_catalog.jsonb_agg(private.cluster_dto(c) order by c.updated_at desc, c.id), '[]'::jsonb)
    into v_clusters
    from public.clusters c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived';

  return v_clusters;
end;
$$;

create or replace function private.cluster_member_ids(p_workspace_id uuid, p_input jsonb)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_found integer;
begin
  if jsonb_typeof(p_input) is distinct from 'array' then
    raise exception 'memberIds must be an array of UUID strings'
      using errcode = 'SY006', detail = 'invalid_member_ids';
  end if;

  if exists (
    select 1 from pg_catalog.jsonb_array_elements(p_input) as e(value)
     where jsonb_typeof(e.value) <> 'string'
        or (e.value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'memberIds must be an array of UUID strings'
      using errcode = 'SY006', detail = 'invalid_member_ids';
  end if;

  select coalesce(pg_catalog.array_agg((e.value #>> '{}')::uuid order by e.ordinality), '{}'::uuid[])
    into v_ids
    from pg_catalog.jsonb_array_elements(p_input) with ordinality as e(value, ordinality);

  if pg_catalog.cardinality(v_ids) > 512 then
    raise exception 'a cluster holds at most 512 members'
      using errcode = 'SY005', detail = 'too_many_items';
  end if;

  if (select count(distinct m.value) from unnest(v_ids) as m(value))
     <> pg_catalog.cardinality(v_ids) then
    raise exception 'cluster members must be distinct'
      using errcode = 'SY005', detail = 'duplicate_members';
  end if;

  select count(*) into v_found
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id = any (v_ids)
     and o.status <> 'archived';

  if v_found <> pg_catalog.cardinality(v_ids) then
    raise exception 'every member must be an active observation in this workspace'
      using errcode = 'SY005', detail = 'unknown_member';
  end if;

  return v_ids;
end;
$$;

create or replace function api.create_cluster(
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
  v_label text;
  v_safe_summary text;
  v_ids uuid[];
  v_id uuid := pg_catalog.gen_random_uuid();
  v_row public.clusters;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(p_input, array['label', 'safeSummary', 'memberIds']) then
    raise exception 'unexpected cluster input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_label := nullif(btrim(coalesce(private.require_string(p_input, 'label', 160), '')), '');
  if v_label is null then
    raise exception 'a cluster requires a label'
      using errcode = 'SY005', detail = 'label_required';
  end if;

  v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
  v_safe_summary := coalesce(v_safe_summary, '');

  if (p_input ? 'memberIds') then
    v_ids := private.cluster_member_ids(p_workspace_id, p_input->'memberIds');
  end if;

  insert into public.clusters (id, workspace_id, created_by, label, safe_summary)
  values (v_id, p_workspace_id, v_uid, v_label, v_safe_summary)
  returning * into v_row;

  if v_ids is not null then
    insert into public.cluster_members (workspace_id, cluster_id, observation_id, ordinal)
    select p_workspace_id, v_id, m.value, (m.ordinality - 1)::integer
      from unnest(v_ids) with ordinality as m(value, ordinality);
  end if;

  return private.cluster_dto(v_row);
end;
$$;

create or replace function api.update_cluster(
  p_workspace_id uuid,
  p_cluster_id uuid,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expected integer;
  v_row public.clusters;
  v_label text;
  v_safe_summary text;
  v_ids uuid[];
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_cluster_id is null then
    raise exception 'cluster id is required'
      using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;

  if not private.jsonb_keys_are(
    p_input,
    array['expectedVersion', 'label', 'safeSummary', 'memberIds']
  ) then
    raise exception 'unexpected cluster update field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_expected := private.require_version(p_input, 'expectedVersion');

  select * into v_row
    from public.clusters c
   where c.workspace_id = p_workspace_id
     and c.id = p_cluster_id
   for update;

  if v_row.id is null then
    raise exception 'cluster not found'
      using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  if v_row.status = 'archived' then
    raise exception 'archived clusters cannot be edited'
      using errcode = 'SY005', detail = 'entity_archived';
  end if;

  if v_row.version <> v_expected then
    raise exception 'cluster changed since it was loaded'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  if (p_input ? 'label') then
    v_label := nullif(btrim(coalesce(private.require_string(p_input, 'label', 160), '')), '');
    if v_label is null then
      raise exception 'a cluster requires a label'
        using errcode = 'SY005', detail = 'label_required';
    end if;
  end if;

  if (p_input ? 'safeSummary') then
    v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
    if v_safe_summary is null then
      raise exception 'safeSummary must be a string'
        using errcode = 'SY005', detail = 'invalid_safe_summary';
    end if;
  end if;

  if (p_input ? 'memberIds') then
    v_ids := private.cluster_member_ids(p_workspace_id, p_input->'memberIds');

    delete from public.cluster_members m
     where m.workspace_id = p_workspace_id
       and m.cluster_id = p_cluster_id;

    insert into public.cluster_members (workspace_id, cluster_id, observation_id, ordinal)
    select p_workspace_id, p_cluster_id, m.value, (m.ordinality - 1)::integer
      from unnest(v_ids) with ordinality as m(value, ordinality);
  end if;

  update public.clusters c
     set label = coalesce(v_label, c.label),
         safe_summary = coalesce(v_safe_summary, c.safe_summary),
         version = c.version + 1,
         updated_at = pg_catalog.now()
   where c.workspace_id = p_workspace_id
     and c.id = p_cluster_id
   returning * into v_row;

  return private.cluster_dto(v_row);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Narrow exposed graph RPC surface
-- -----------------------------------------------------------------------------
-- PostgREST exposes configured schemas in full, so `api` stays unexposed. The
-- dedicated `graph_api` schema contains only thin security-definer wrappers over
-- the api.* implementations above: the actor is still derived from auth.uid()
-- inside the underlying function, and the wrappers add no business logic.

create schema if not exists graph_api;

comment on schema graph_api is
  'Narrow PostgREST-exposed graph/knowledge-management RPC surface (thin wrappers over api.*).';

revoke all on schema graph_api from public;
revoke all on schema graph_api from anon;
grant usage on schema graph_api to authenticated, service_role;

create or replace function graph_api.get_graph_snapshot(
  p_workspace_id uuid,
  p_view_key text default 'canvas'
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.get_graph_snapshot(p_workspace_id, p_view_key);
$$;

create or replace function graph_api.get_observation(
  p_workspace_id uuid,
  p_observation_id uuid
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.get_observation(p_workspace_id, p_observation_id);
$$;

create or replace function graph_api.get_connection(
  p_workspace_id uuid,
  p_connection_id uuid
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.get_connection(p_workspace_id, p_connection_id);
$$;

create or replace function graph_api.create_observation(
  p_workspace_id uuid,
  p_input jsonb,
  p_request_hash text,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.create_observation(p_workspace_id, p_input, p_request_hash, p_idempotency_key);
$$;

create or replace function graph_api.create_connection(
  p_workspace_id uuid,
  p_input jsonb,
  p_request_hash text,
  p_idempotency_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.create_connection(p_workspace_id, p_input, p_request_hash, p_idempotency_key);
$$;

create or replace function graph_api.update_observation(
  p_workspace_id uuid,
  p_observation_id uuid,
  p_input jsonb
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.update_observation(p_workspace_id, p_observation_id, p_input);
$$;

create or replace function graph_api.update_connection(
  p_workspace_id uuid,
  p_connection_id uuid,
  p_input jsonb
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.update_connection(p_workspace_id, p_connection_id, p_input);
$$;

create or replace function graph_api.preview_archive(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.preview_archive(p_workspace_id, p_entity_type, p_entity_id);
$$;

create or replace function graph_api.archive_observation(
  p_workspace_id uuid,
  p_observation_id uuid,
  p_expected_version integer
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.archive_observation(p_workspace_id, p_observation_id, p_expected_version);
$$;

create or replace function graph_api.archive_connection(
  p_workspace_id uuid,
  p_connection_id uuid,
  p_expected_version integer
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.archive_connection(p_workspace_id, p_connection_id, p_expected_version);
$$;

create or replace function graph_api.search_knowledge(
  p_workspace_id uuid,
  p_text text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.search_knowledge(p_workspace_id, p_text);
$$;

create or replace function graph_api.get_layout(
  p_workspace_id uuid,
  p_view_key text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.get_layout(p_workspace_id, p_view_key);
$$;

create or replace function graph_api.patch_layout(
  p_workspace_id uuid,
  p_view_key text,
  p_expected_version integer,
  p_positions jsonb,
  p_viewport jsonb default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.patch_layout(p_workspace_id, p_view_key, p_expected_version, p_positions, p_viewport);
$$;

create or replace function graph_api.get_clusters(p_workspace_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.get_clusters(p_workspace_id);
$$;

create or replace function graph_api.create_cluster(
  p_workspace_id uuid,
  p_input jsonb
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.create_cluster(p_workspace_id, p_input);
$$;

create or replace function graph_api.update_cluster(
  p_workspace_id uuid,
  p_cluster_id uuid,
  p_input jsonb
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select api.update_cluster(p_workspace_id, p_cluster_id, p_input);
$$;

-- Explicit grants: future functions are deny-by-default (migration 008).
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'graph_api'
  loop
    execute format('revoke all on function %s from public, anon', r.signature);
    execute format('grant execute on function %s to authenticated, service_role', r.signature);
  end loop;
end
$$;

-- -----------------------------------------------------------------------------
-- 10. Snapshot projection keeps the renderer contract (style omitted when unset)
-- -----------------------------------------------------------------------------
-- The BE-01 projection emitted `"style": null` for structured Connections, which
-- the shared `graphLinkDtoSchema` rejects (style is optional, not nullable). This
-- replacement emits `style` only for Self-Strings, matching the IndexedDB DTO.

create or replace function api.get_graph_snapshot(
  p_workspace_id uuid,
  p_view_key text default 'canvas'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nodes jsonb;
  v_relationships jsonb;
  v_layout jsonb;
  v_node_count integer;
  v_relationship_count integer;
begin
  perform private.require_workspace_member(p_workspace_id);

  v_layout := api.get_layout(p_workspace_id, coalesce(p_view_key, 'canvas'));

  select count(*) into v_node_count
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.status <> 'archived';

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'id', o.id,
             'kind', case o.kind when 'standard' then 'observation' else 'self-observation' end,
             'origin', o.origin,
             'title', o.title,
             'safeSummary', o.safe_summary,
             'dimension', o.dimension,
             'tags', pg_catalog.to_jsonb(o.tags),
             'linkCount', (
               select count(*)
                 from public.connection_members m
                 join public.connections c
                   on c.workspace_id = m.workspace_id
                  and c.id = m.connection_id
                where m.workspace_id = p_workspace_id
                  and m.observation_id = o.id
                  and c.status <> 'archived'
             ),
             'status', o.status
           ) order by o.updated_at desc, o.id
         ), '[]'::jsonb)
    into v_nodes
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.status <> 'archived';

  select count(*) into v_relationship_count
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived'
     and (select count(*) from public.connection_members m
           where m.workspace_id = c.workspace_id and m.connection_id = c.id) >= 2
     and not exists (
       select 1
         from public.connection_members m
         join public.observations o
           on o.workspace_id = m.workspace_id
          and o.id = m.observation_id
        where m.workspace_id = c.workspace_id
          and m.connection_id = c.id
          and o.status = 'archived'
     );

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'id', c.id,
             'kind', case c.kind when 'structured' then 'connection' else 'self-string' end,
             'title', c.title,
             'safeSummary', c.safe_summary,
             'memberIds', (
               select pg_catalog.jsonb_agg(m.observation_id order by m.ordinal)
                 from public.connection_members m
                where m.workspace_id = c.workspace_id
                  and m.connection_id = c.id
             ),
             'status', c.status
           ) || case
             when c.style is null then '{}'::jsonb
             else pg_catalog.jsonb_build_object('style', c.style)
           end
           order by c.updated_at desc, c.id
         ), '[]'::jsonb)
    into v_relationships
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived'
     and (select count(*) from public.connection_members m
           where m.workspace_id = c.workspace_id and m.connection_id = c.id) >= 2
     and not exists (
       select 1
         from public.connection_members m
         join public.observations o
           on o.workspace_id = m.workspace_id
          and o.id = m.observation_id
        where m.workspace_id = c.workspace_id
          and m.connection_id = c.id
          and o.status = 'archived'
     );

  return pg_catalog.jsonb_build_object(
    'nodes', v_nodes,
    'relationships', v_relationships,
    'layout', v_layout,
    'counts', pg_catalog.jsonb_build_object(
      'nodes', v_node_count,
      'relationships', v_relationship_count
    ),
    'nextCursor', null::text
  );
end;
$$;

-- The underlying api.* implementations keep their authenticated/service_role
-- grants; new functions are deny-by-default after migration 008, so state them
-- explicitly for every BE-03 RPC.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'api'
       and p.proname in (
         'get_observation', 'get_connection', 'update_observation', 'update_connection',
         'preview_archive', 'archive_observation', 'archive_connection',
         'search_knowledge', 'get_clusters', 'create_cluster', 'update_cluster'
       )
  loop
    execute format('revoke all on function %s from public, anon', r.signature);
    execute format('grant execute on function %s to authenticated, service_role', r.signature);
  end loop;
end
$$;

commit;











