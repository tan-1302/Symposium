-- =============================================================================
-- Symposium BE-01 / migration group 003 — research foundation
-- -----------------------------------------------------------------------------
-- Implements SYMPOSIUM_DATABASE_GUIDE.md D04/D05:
--   private.observation_revisions, private.connection_revisions,
--   private.observation_reveals,   private.connection_reveals,
--   private.sources, private.observation_sources, private.connection_sources,
--   public.research_entries,
--   the active-revision pointer constraints and the safe `Learning` projection.
--
-- Everything that can contain a solution, a citation or a source title lives in
-- the non-exposed `private` schema. No browser role has any privilege there, so
-- stage 2 cannot leak through the Data API, a REST projection, an export or a
-- prefetch; it can only leave through api.get_learning / api.reveal_learning,
-- which build an allowlisted DTO and enforce the per-user, per-revision reveal.
--
-- Full research services, publication workflows and source management belong to
-- BE-04. This group provides the storage invariants and the projection that the
-- frontend contracts require.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Revision tables
-- -----------------------------------------------------------------------------
-- Immutable, append-only research. `revision_no` is per entity; the composite
-- tenant key lets the base row point at its own revision without a circular
-- insert dependency.
-- -----------------------------------------------------------------------------

create table private.observation_revisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  observation_id uuid not null,
  revision_no integer not null,
  stage1 jsonb,
  stage2 jsonb,
  provenance jsonb not null default '{}'::jsonb,
  provider text,
  model text,
  prompt_version text,
  schema_version integer not null default 1,
  generation_job_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint observation_revisions_entity_fk
    foreign key (workspace_id, observation_id)
    references public.observations (workspace_id, id) on delete restrict,
  constraint observation_revisions_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint observation_revisions_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint observation_revisions_id_tenant_key
    unique (workspace_id, observation_id, id),
  constraint observation_revisions_no_key
    unique (workspace_id, observation_id, revision_no),
  constraint observation_revisions_no_check check (revision_no > 0),
  constraint observation_revisions_schema_version_check check (schema_version > 0),
  -- No Stage 2 without Stage 1 (C04/D04).
  constraint observation_revisions_stage_order_check
    check (stage2 is null or stage1 is not null),
  constraint observation_revisions_stage1_type_check
    check (stage1 is null or jsonb_typeof(stage1) = 'object'),
  constraint observation_revisions_stage2_type_check
    check (stage2 is null or jsonb_typeof(stage2) = 'object'),
  constraint observation_revisions_provenance_type_check
    check (jsonb_typeof(provenance) = 'object')
);

comment on table private.observation_revisions is
  'Immutable Stage 1/Stage 2 research for an Observation. Private: no browser grants; project only through api.get_learning.';
comment on column private.observation_revisions.stage1 is
  'Stage 1 (problem/context) RichBlocks JSONB. Safe to show once the revision is active.';
comment on column private.observation_revisions.stage2 is
  'Stage 2 (solution/mechanism/evidence) JSONB. Only reachable after a per-user, per-revision reveal.';
comment on column private.observation_revisions.provenance is
  'Model/provider/prompt/retrieval metadata and evidence quality. Never chain-of-thought or raw provider payloads.';

create index observation_revisions_entity_idx
  on private.observation_revisions (workspace_id, observation_id, revision_no desc);

create table private.connection_revisions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  connection_id uuid not null,
  revision_no integer not null,
  stage1 jsonb,
  stage2 jsonb,
  member_snapshot jsonb not null default '{"memberIds": []}'::jsonb,
  provenance jsonb not null default '{}'::jsonb,
  provider text,
  model text,
  prompt_version text,
  schema_version integer not null default 1,
  generation_job_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint connection_revisions_entity_fk
    foreign key (workspace_id, connection_id)
    references public.connections (workspace_id, id) on delete restrict,
  constraint connection_revisions_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint connection_revisions_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint connection_revisions_id_tenant_key
    unique (workspace_id, connection_id, id),
  constraint connection_revisions_no_key
    unique (workspace_id, connection_id, revision_no),
  constraint connection_revisions_no_check check (revision_no > 0),
  constraint connection_revisions_schema_version_check check (schema_version > 0),
  constraint connection_revisions_stage_order_check
    check (stage2 is null or stage1 is not null),
  constraint connection_revisions_stage1_type_check
    check (stage1 is null or jsonb_typeof(stage1) = 'object'),
  constraint connection_revisions_stage2_type_check
    check (stage2 is null or jsonb_typeof(stage2) = 'object'),
  constraint connection_revisions_snapshot_type_check
    check (jsonb_typeof(member_snapshot) = 'object'),
  constraint connection_revisions_provenance_type_check
    check (jsonb_typeof(provenance) = 'object')
);

comment on table private.connection_revisions is
  'Immutable Stage 1/Stage 2 research for a Connection, with the ordered member snapshot it was generated for.';
comment on column private.connection_revisions.member_snapshot is
  '{"memberIds": [uuid...], "inputVersions": [{"observationId": uuid, "version": n}]} captured at publication.';

create index connection_revisions_entity_idx
  on private.connection_revisions (workspace_id, connection_id, revision_no desc);

-- Published research is immutable. Updates are always refused; deletion is
-- refused unless a privileged purge workflow raises the documented session flag
-- (D04: "immutable revisions ordinarily retained"; D11 owns the purge order).
create or replace function private.revisions_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'published research revisions are immutable'
      using errcode = 'SY005', detail = 'revision_immutable';
  end if;

  if coalesce(current_setting('symposium.allow_revision_purge', true), 'off') <> 'on' then
    raise exception 'research revisions may only be removed by an authorised purge'
      using errcode = 'SY002', detail = 'revision_purge_denied';
  end if;

  return old;
end;
$$;

comment on function private.revisions_immutable() is
  'Blocks UPDATE on revisions and requires symposium.allow_revision_purge=on before any DELETE. The flag is only reachable from a privileged server/worker path, never from a browser grant.';

create trigger observation_revisions_immutable
  before update or delete on private.observation_revisions
  for each row execute function private.revisions_immutable();

create trigger connection_revisions_immutable
  before update or delete on private.connection_revisions
  for each row execute function private.revisions_immutable();

-- -----------------------------------------------------------------------------
-- 2. Reveal state
-- -----------------------------------------------------------------------------
-- A reveal is per user AND per revision AND per entity. Revealing an Observation
-- does not reveal a Connection, and a new revision starts locked again (D04).
-- -----------------------------------------------------------------------------

create table private.observation_reveals (
  workspace_id uuid not null,
  user_id uuid not null,
  observation_id uuid not null,
  revision_id uuid not null,
  revealed_at timestamptz not null default now(),
  constraint observation_reveals_pkey
    primary key (workspace_id, user_id, revision_id),
  constraint observation_reveals_revision_fk
    foreign key (workspace_id, observation_id, revision_id)
    references private.observation_revisions (workspace_id, observation_id, id)
    on delete cascade,
  constraint observation_reveals_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint observation_reveals_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade
);

comment on table private.observation_reveals is
  'Per-user, per-revision Stage 2 reveal for an Observation. Written only by api.reveal_learning.';

create index observation_reveals_lookup_idx
  on private.observation_reveals (workspace_id, user_id, observation_id);

create table private.connection_reveals (
  workspace_id uuid not null,
  user_id uuid not null,
  connection_id uuid not null,
  revision_id uuid not null,
  revealed_at timestamptz not null default now(),
  constraint connection_reveals_pkey
    primary key (workspace_id, user_id, revision_id),
  constraint connection_reveals_revision_fk
    foreign key (workspace_id, connection_id, revision_id)
    references private.connection_revisions (workspace_id, connection_id, id)
    on delete cascade,
  constraint connection_reveals_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint connection_reveals_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade
);

comment on table private.connection_reveals is
  'Per-user, per-revision Stage 2 reveal for a Connection. Independent from Observation reveals.';

create index connection_reveals_lookup_idx
  on private.connection_reveals (workspace_id, user_id, connection_id);

-- -----------------------------------------------------------------------------
-- 3. Sources
-- -----------------------------------------------------------------------------
-- Source records are private: a title or URL can itself spoil Stage 2. Visibility
-- is per link, so the safe projection can include pre-reveal sources and exclude
-- post-reveal ones until the exact revision is revealed (D05).
-- -----------------------------------------------------------------------------

create table private.sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  created_by uuid not null,
  title text not null,
  normalized_url text,
  authors text[] not null default '{}',
  publisher text,
  published_at timestamptz,
  retrieved_at timestamptz,
  source_type text not null default 'web',
  metadata jsonb not null default '{}'::jsonb,
  snippet text,
  storage_path text,
  created_at timestamptz not null default now(),
  constraint sources_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint sources_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint sources_id_tenant_key unique (workspace_id, id),
  constraint sources_title_check
    check (char_length(btrim(title)) between 1 and 300),
  constraint sources_url_check
    check (normalized_url is null
           or (char_length(normalized_url) between 8 and 2048
               and normalized_url ~* '^https?://[^[:space:]]+$')),
  constraint sources_authors_check
    check (private.text_array_within_limits(authors, 20, 160)),
  constraint sources_publisher_check
    check (publisher is null or char_length(publisher) <= 160),
  constraint sources_source_type_check
    check (source_type in ('web', 'manual', 'photo')),
  constraint sources_metadata_check check (jsonb_typeof(metadata) = 'object'),
  constraint sources_snippet_check
    check (snippet is null or char_length(snippet) <= 2000),
  constraint sources_storage_path_check
    check (storage_path is null
           or char_length(storage_path) between 1 and 1024)
);

comment on table private.sources is
  'Private source records (title, normalised URL, permitted excerpt, file reference). Never granted to browser roles.';

create index sources_workspace_idx
  on private.sources (workspace_id, created_at desc, id);

-- -----------------------------------------------------------------------------
-- 4. Typed entity/source links
-- -----------------------------------------------------------------------------
-- One link per source per revision; manual links (revision_id null) are allowed
-- without a revision. Visibility is a per-link classification and the only thing
-- that decides whether a source may appear in a locked projection.
-- -----------------------------------------------------------------------------

create table private.observation_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  observation_id uuid not null,
  revision_id uuid,
  source_id uuid not null,
  citation_key text not null,
  visibility text not null default 'pre_reveal',
  role text,
  created_at timestamptz not null default now(),
  constraint observation_sources_entity_fk
    foreign key (workspace_id, observation_id)
    references public.observations (workspace_id, id) on delete cascade,
  constraint observation_sources_revision_fk
    foreign key (workspace_id, observation_id, revision_id)
    references private.observation_revisions (workspace_id, observation_id, id)
    on delete cascade,
  constraint observation_sources_source_fk
    foreign key (workspace_id, source_id)
    references private.sources (workspace_id, id) on delete cascade,
  constraint observation_sources_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint observation_sources_citation_key_check
    check (char_length(btrim(citation_key)) between 1 and 80),
  constraint observation_sources_visibility_check
    check (visibility in ('pre_reveal', 'post_reveal')),
  constraint observation_sources_role_check
    check (role is null or char_length(btrim(role)) between 1 and 32)
);

create unique index observation_sources_revision_key
  on private.observation_sources (workspace_id, observation_id, revision_id, source_id)
  where revision_id is not null;

create unique index observation_sources_manual_key
  on private.observation_sources (workspace_id, observation_id, source_id)
  where revision_id is null;

create index observation_sources_source_idx
  on private.observation_sources (workspace_id, source_id);

create table private.connection_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  connection_id uuid not null,
  revision_id uuid,
  source_id uuid not null,
  citation_key text not null,
  visibility text not null default 'pre_reveal',
  role text,
  created_at timestamptz not null default now(),
  constraint connection_sources_entity_fk
    foreign key (workspace_id, connection_id)
    references public.connections (workspace_id, id) on delete cascade,
  constraint connection_sources_revision_fk
    foreign key (workspace_id, connection_id, revision_id)
    references private.connection_revisions (workspace_id, connection_id, id)
    on delete cascade,
  constraint connection_sources_source_fk
    foreign key (workspace_id, source_id)
    references private.sources (workspace_id, id) on delete cascade,
  constraint connection_sources_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint connection_sources_citation_key_check
    check (char_length(btrim(citation_key)) between 1 and 80),
  constraint connection_sources_visibility_check
    check (visibility in ('pre_reveal', 'post_reveal')),
  constraint connection_sources_role_check
    check (role is null or char_length(btrim(role)) between 1 and 32)
);

create unique index connection_sources_revision_key
  on private.connection_sources (workspace_id, connection_id, revision_id, source_id)
  where revision_id is not null;

create unique index connection_sources_manual_key
  on private.connection_sources (workspace_id, connection_id, source_id)
  where revision_id is null;

create index connection_sources_source_idx
  on private.connection_sources (workspace_id, source_id);

-- -----------------------------------------------------------------------------
-- 5. Active revision pointers (added after both tables exist — D04)
-- -----------------------------------------------------------------------------
-- The pointer is nullable; when set it must reference a revision of the SAME
-- entity and workspace, which the composite tenant foreign key guarantees.
-- -----------------------------------------------------------------------------

alter table public.observations
  add constraint observations_active_revision_fk
  foreign key (workspace_id, id, active_revision_id)
  references private.observation_revisions (workspace_id, observation_id, id)
  on delete restrict;

alter table public.connections
  add constraint connections_active_revision_fk
  foreign key (workspace_id, id, active_revision_id)
  references private.connection_revisions (workspace_id, connection_id, id)
  on delete restrict;

-- -----------------------------------------------------------------------------
-- 6. public.research_entries — personal investigation content
-- -----------------------------------------------------------------------------
-- Personal writing is separate from generated research: it uses the C04 RichDoc
-- wrapper, never Stage 1/2, and it is versioned for optimistic concurrency
-- (D13 versioned deletion).
-- -----------------------------------------------------------------------------

create table public.research_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  created_by uuid not null,
  observation_id uuid,
  connection_id uuid,
  type text not null,
  title text,
  safe_summary text not null default '',
  content jsonb not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint research_entries_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint research_entries_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint research_entries_observation_fk
    foreign key (workspace_id, observation_id)
    references public.observations (workspace_id, id) on delete restrict,
  constraint research_entries_connection_fk
    foreign key (workspace_id, connection_id)
    references public.connections (workspace_id, id) on delete restrict,
  constraint research_entries_id_tenant_key unique (workspace_id, id),
  -- Exactly one parent (D05).
  constraint research_entries_parent_check
    check ((observation_id is null) <> (connection_id is null)),
  constraint research_entries_type_check
    check (type in ('hypothesis', 'raw_thought', 'investigation')),
  constraint research_entries_title_check
    check (title is null or char_length(btrim(title)) between 1 and 160),
  constraint research_entries_safe_summary_check
    check (char_length(safe_summary) <= 2000),
  constraint research_entries_content_object_check
    check (jsonb_typeof(content) = 'object'),
  constraint research_entries_version_check check (version > 0),
  constraint research_entries_timestamps_check check (updated_at >= created_at)
);

comment on table public.research_entries is
  'User personal investigation content (hypothesis / raw thought / investigation) as a C04 RichDoc. Independent from generated revisions.';

create index research_entries_observation_idx
  on public.research_entries (workspace_id, observation_id, updated_at desc, id desc);
create index research_entries_connection_idx
  on public.research_entries (workspace_id, connection_id, updated_at desc, id desc);

create or replace function private.enforce_research_entry_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.assert_rich_doc(new.content);
  return new;
end;
$$;

create trigger research_entries_content_guard
  before insert or update of content on public.research_entries
  for each row execute function private.enforce_research_entry_content();

-- -----------------------------------------------------------------------------
-- 7. Safe Learning projection
-- -----------------------------------------------------------------------------
-- The only path from private research to a browser DTO. It returns exactly the
-- C03 `Learning` shape: revision id, Stage 1, a Stage 2 union that carries no
-- content while locked, and sources filtered by link visibility and reveal state.
-- -----------------------------------------------------------------------------

create or replace function private.learning_dto(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_revision_id uuid;
  v_stage1 jsonb;
  v_stage2 jsonb;
  v_revealed boolean := false;
  v_stage2_projection jsonb;
  v_sources jsonb := '[]'::jsonb;
begin
  if p_entity_type = 'observation' then
    select o.active_revision_id
      into v_revision_id
      from public.observations o
     where o.workspace_id = p_workspace_id
       and o.id = p_entity_id;
  elsif p_entity_type = 'connection' then
    select c.active_revision_id
      into v_revision_id
      from public.connections c
     where c.workspace_id = p_workspace_id
       and c.id = p_entity_id;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  if v_revision_id is not null then
    if p_entity_type = 'observation' then
      select r.stage1, r.stage2
        into v_stage1, v_stage2
        from private.observation_revisions r
       where r.workspace_id = p_workspace_id
         and r.observation_id = p_entity_id
         and r.id = v_revision_id;

      select exists (
        select 1
          from private.observation_reveals rv
         where rv.workspace_id = p_workspace_id
           and rv.user_id = p_user_id
           and rv.revision_id = v_revision_id
      ) into v_revealed;
    else
      select r.stage1, r.stage2
        into v_stage1, v_stage2
        from private.connection_revisions r
       where r.workspace_id = p_workspace_id
         and r.connection_id = p_entity_id
         and r.id = v_revision_id;

      select exists (
        select 1
          from private.connection_reveals rv
         where rv.workspace_id = p_workspace_id
           and rv.user_id = p_user_id
           and rv.revision_id = v_revision_id
      ) into v_revealed;
    end if;
  end if;

  if v_stage2 is null then
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'not_generated',
      'revisionId', null::uuid
    );
  elsif v_revealed then
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'revealed',
      'revisionId', v_revision_id,
      'content', v_stage2
    );
  else
    v_stage2_projection := pg_catalog.jsonb_build_object(
      'state', 'locked',
      'revisionId', v_revision_id
    );
  end if;

  if p_entity_type = 'observation' then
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
               'snippet', s.snippet,
               'visibility', os.visibility,
               'citationKey', os.citation_key
             ) order by os.created_at, os.id
           ), '[]'::jsonb)
      into v_sources
      from private.observation_sources os
      join private.sources s
        on s.workspace_id = os.workspace_id
       and s.id = os.source_id
     where os.workspace_id = p_workspace_id
       and os.observation_id = p_entity_id
       and (os.revision_id is null or os.revision_id = v_revision_id)
       and (os.visibility = 'pre_reveal' or v_revealed);
  else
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
               'snippet', s.snippet,
               'visibility', os.visibility,
               'citationKey', os.citation_key
             ) order by os.created_at, os.id
           ), '[]'::jsonb)
      into v_sources
      from private.connection_sources os
      join private.sources s
        on s.workspace_id = os.workspace_id
       and s.id = os.source_id
     where os.workspace_id = p_workspace_id
       and os.connection_id = p_entity_id
       and (os.revision_id is null or os.revision_id = v_revision_id)
       and (os.visibility = 'pre_reveal' or v_revealed);
  end if;

  return pg_catalog.jsonb_build_object(
    'revisionId', v_revision_id,
    'stage1', v_stage1,
    'stage2', v_stage2_projection,
    'sources', v_sources
  );
end;
$$;

comment on function private.learning_dto(uuid, text, uuid, uuid) is
  'Builds the allowlisted C03 Learning DTO. A locked Stage 2 contains only {state,revisionId}; post-reveal sources are excluded until the exact revision is revealed for that user.';

create or replace function api.get_learning(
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
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'entity not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'entity not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  return private.learning_dto(p_workspace_id, p_entity_type, p_entity_id, v_uid);
end;
$$;

comment on function api.get_learning(uuid, text, uuid) is
  'Authorized Learning read. Returns the locked union for any revision the caller has not explicitly revealed. Never returns a raw revision row.';

create or replace function api.reveal_learning(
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
  v_revision_id uuid;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_revision_id is null then
    raise exception 'revision id is required'
      using errcode = 'SY006', detail = 'revision_required';
  end if;

  if p_entity_type = 'observation' then
    if not exists (
      select 1 from public.observations o
       where o.workspace_id = p_workspace_id and o.id = p_entity_id
    ) then
      raise exception 'entity not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select r.id into v_revision_id
      from private.observation_revisions r
     where r.workspace_id = p_workspace_id
       and r.observation_id = p_entity_id
       and r.id = p_revision_id
       and r.stage2 is not null;

    if v_revision_id is null then
      raise exception 'revision is not revealable'
        using errcode = 'SY003', detail = 'revision_not_revealable';
    end if;

    insert into private.observation_reveals
      (workspace_id, user_id, observation_id, revision_id)
    values
      (p_workspace_id, v_uid, p_entity_id, v_revision_id)
    on conflict (workspace_id, user_id, revision_id) do nothing;
  elsif p_entity_type = 'connection' then
    if not exists (
      select 1 from public.connections c
       where c.workspace_id = p_workspace_id and c.id = p_entity_id
    ) then
      raise exception 'entity not found'
        using errcode = 'SY003', detail = 'entity_not_found';
    end if;

    select r.id into v_revision_id
      from private.connection_revisions r
     where r.workspace_id = p_workspace_id
       and r.connection_id = p_entity_id
       and r.id = p_revision_id
       and r.stage2 is not null;

    if v_revision_id is null then
      raise exception 'revision is not revealable'
        using errcode = 'SY003', detail = 'revision_not_revealable';
    end if;

    insert into private.connection_reveals
      (workspace_id, user_id, connection_id, revision_id)
    values
      (p_workspace_id, v_uid, p_entity_id, v_revision_id)
    on conflict (workspace_id, user_id, revision_id) do nothing;
  else
    raise exception 'unsupported entity type'
      using errcode = 'SY006', detail = 'invalid_entity_type';
  end if;

  return private.learning_dto(p_workspace_id, p_entity_type, p_entity_id, v_uid);
end;
$$;

comment on function api.reveal_learning(uuid, text, uuid, uuid) is
  'Explicit per-user, per-revision Stage 2 reveal (idempotent by unique key). Verifies the revision belongs to the entity and workspace and actually has Stage 2.';

revoke all on function api.get_learning(uuid, text, uuid) from public;
revoke all on function api.get_learning(uuid, text, uuid) from anon;
grant execute on function api.get_learning(uuid, text, uuid)
  to authenticated, service_role;

revoke all on function api.reveal_learning(uuid, text, uuid, uuid) from public;
revoke all on function api.reveal_learning(uuid, text, uuid, uuid) from anon;
grant execute on function api.reveal_learning(uuid, text, uuid, uuid)
  to authenticated, service_role;

revoke all on function private.learning_dto(uuid, text, uuid, uuid) from public;
revoke all on function private.learning_dto(uuid, text, uuid, uuid)
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 8. Row level security and grants
-- -----------------------------------------------------------------------------
-- The `private` schema holds revisions, reveals and sources: RLS is enabled for
-- defence in depth, no policy grants anything to a browser role and no table
-- privilege is granted either, so a direct Data API request is refused before a
-- row is even considered.
-- -----------------------------------------------------------------------------

alter table public.research_entries enable row level security;
alter table private.observation_revisions enable row level security;
alter table private.connection_revisions enable row level security;
alter table private.observation_reveals enable row level security;
alter table private.connection_reveals enable row level security;
alter table private.sources enable row level security;
alter table private.observation_sources enable row level security;
alter table private.connection_sources enable row level security;

revoke all on table public.research_entries from anon, authenticated;
revoke all on table private.observation_revisions from anon, authenticated;
revoke all on table private.connection_revisions from anon, authenticated;
revoke all on table private.observation_reveals from anon, authenticated;
revoke all on table private.connection_reveals from anon, authenticated;
revoke all on table private.sources from anon, authenticated;
revoke all on table private.observation_sources from anon, authenticated;
revoke all on table private.connection_sources from anon, authenticated;

grant select on table public.research_entries to authenticated;

grant select, insert, update, delete on table public.research_entries to service_role;
grant select, insert, update, delete on table private.observation_revisions to service_role;
grant select, insert, update, delete on table private.connection_revisions to service_role;
grant select, insert, update, delete on table private.observation_reveals to service_role;
grant select, insert, update, delete on table private.connection_reveals to service_role;
grant select, insert, update, delete on table private.sources to service_role;
grant select, insert, update, delete on table private.observation_sources to service_role;
grant select, insert, update, delete on table private.connection_sources to service_role;

create policy research_entries_read_workspace
  on public.research_entries
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

commit;
