-- =============================================================================
-- Symposium BE-04-R1 / reveal-aware source visibility, source-link guards and
-- query/index corrections after the independent BE-04 review
-- -----------------------------------------------------------------------------
-- Forward-only migration 012 (001..011 untouched). Adds:
--   1. private.visible_sources — the reveal-aware source visibility rule (same
--      authorization as the learning projections: a post_reveal link stays
--      hidden until this user revealed that exact revision, or the entity
--      active revision when the link is not pinned to a revision).
--   2. api.list_sources lists only visible sources and projects the DTO inline
--      (no per-row SECURITY DEFINER function call, index friendly).
--   3. api.list_research_entries projects the entry DTO inline.
--   4. entity-leading indexes on the two source link tables.
--   5. api.link_source rejects archived entities and classifies duplicate links
--      as SY005 already_linked.
--   6. private.publish_research_revision validates p_created_by membership and
--      classifies duplicate source links as SY005 duplicate_source_link.
-- No table is dropped and no existing row is rewritten.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Reveal-aware source visibility view
-- -----------------------------------------------------------------------------

create or replace view private.visible_sources as
select s.*
  from private.sources s
 where auth.uid() is not null
   and s.id not in (
     select os.source_id
       from private.observation_sources os
       left join public.observations o
         on o.workspace_id = os.workspace_id and o.id = os.observation_id
      where os.visibility = 'post_reveal'
        and not exists (
          select 1 from private.observation_reveals rv
           where rv.workspace_id = os.workspace_id
             and rv.user_id = auth.uid()
             and rv.revision_id = coalesce(os.revision_id, o.active_revision_id)
        )
   )
   and s.id not in (
     select cs.source_id
       from private.connection_sources cs
       left join public.connections c
         on c.workspace_id = cs.workspace_id and c.id = cs.connection_id
      where cs.visibility = 'post_reveal'
        and not exists (
          select 1 from private.connection_reveals rv
           where rv.workspace_id = cs.workspace_id
             and rv.user_id = auth.uid()
             and rv.revision_id = coalesce(cs.revision_id, c.active_revision_id)
        )
   );

comment on view private.visible_sources is
  'Workspace sources visible to the current user: a source is hidden while any post_reveal link of it is not yet revealed for auth.uid() (pinned links need that exact revision, revision-less links need the entity active revision).';

revoke all on private.visible_sources from public;
revoke all on private.visible_sources from anon;
revoke all on private.visible_sources from authenticated;
grant select on private.visible_sources to service_role;

-- -----------------------------------------------------------------------------
-- 2. api.list_sources — visible sources only, inline DTO projection
-- -----------------------------------------------------------------------------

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

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'id', s.id,
             'title', s.title,
             'url', s.normalized_url,
             'authors', pg_catalog.to_jsonb(s.authors),
             'publisher', s.publisher,
             'publishedAt', private.iso_utc(s.published_at),
             'retrievedAt', private.iso_utc(s.retrieved_at),
             'sourceType', s.source_type,
             'snippet', s.snippet
           ) order by s.created_at desc, s.id
         ), '[]'::jsonb)
    into v_result
    from private.visible_sources s
   where s.workspace_id = p_workspace_id;

  return v_result;
end;
$$;

comment on function api.list_sources(uuid) is
  'Workspace sources the caller may see. Post-reveal sources stay hidden until this user revealed the gating revision (per user, workspace, entity and exact revision); unlinked manual sources and pre-reveal sources remain visible.';

-- -----------------------------------------------------------------------------
-- 3. api.list_research_entries — inline DTO projection
-- -----------------------------------------------------------------------------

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

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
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
           order by r.updated_at desc, r.id
         ), '[]'::jsonb)
    into v_result
    from public.research_entries r
   where r.workspace_id = p_workspace_id
     and ((p_entity_type = 'observation' and r.observation_id = p_entity_id)
          or (p_entity_type = 'connection' and r.connection_id = p_entity_id));

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Entity-leading indexes on the source link tables
-- -----------------------------------------------------------------------------

create index if not exists observation_sources_entity_idx
  on private.observation_sources (workspace_id, observation_id);

create index if not exists connection_sources_entity_idx
  on private.connection_sources (workspace_id, connection_id);

-- -----------------------------------------------------------------------------
-- 5. api.link_source — archived guard and duplicate classification
-- -----------------------------------------------------------------------------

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
  v_entity_status text;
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
    select o.status into v_entity_status
      from public.observations o
     where o.workspace_id = p_workspace_id and o.id = p_entity_id;
    if v_entity_status is null then
      raise exception 'observation not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  elsif p_entity_type = 'connection' then
    select c.status into v_entity_status
      from public.connections c
     where c.workspace_id = p_workspace_id and c.id = p_entity_id;
    if v_entity_status is null then
      raise exception 'relationship not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if v_entity_status = 'archived' then
    raise exception 'archived entities cannot receive new source links'
      using errcode = 'SY005', detail = 'entity_archived';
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

  begin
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
  exception when unique_violation then
    raise exception 'this source is already linked to the entity'
      using errcode = 'SY005', detail = 'already_linked';
  end;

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

-- -----------------------------------------------------------------------------
-- 6. Transactional publication — author membership and duplicate classification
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

  if p_created_by is not null and not exists (
    select 1 from private.workspace_members m
     where m.workspace_id = p_workspace_id and m.user_id = p_created_by
  ) then
    raise exception 'the attributed author must be a workspace member'
      using errcode = 'SY005', detail = 'invalid_created_by';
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

    begin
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
    exception when unique_violation then
      raise exception 'duplicate source link for this revision'
        using errcode = 'SY005', detail = 'duplicate_source_link';
    end;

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

-- -----------------------------------------------------------------------------
-- 7. Grants (re-asserted after function replacement)
-- -----------------------------------------------------------------------------

revoke all on function api.list_sources(uuid) from public;
revoke all on function api.list_sources(uuid) from anon;
grant execute on function api.list_sources(uuid) to authenticated, service_role;

revoke all on function api.list_research_entries(uuid, text, uuid) from public;
revoke all on function api.list_research_entries(uuid, text, uuid) from anon;
grant execute on function api.list_research_entries(uuid, text, uuid) to authenticated, service_role;

revoke all on function api.link_source(uuid, text, uuid, jsonb) from public;
revoke all on function api.link_source(uuid, text, uuid, jsonb) from anon;
grant execute on function api.link_source(uuid, text, uuid, jsonb) to authenticated, service_role;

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

commit;
