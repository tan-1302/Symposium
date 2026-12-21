-- =============================================================================
-- Symposium BE-05 / notes and activity events (PostgreSQL 17 local Supabase).
-- Forward-only migration 015 (001..014 untouched).
-- =============================================================================

begin;

-- Notes -----------------------------------------------------------------------

create table public.notes (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null,
  title text not null,
  content jsonb not null,
  plain_text text not null default '',
  tags text[] not null default '{}'::text[],
  status text not null default 'active' check (status in ('active', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (workspace_id, id),
  constraint notes_title_check check (char_length(title) between 1 and 160),
  constraint notes_tags_check check (private.tags_within_limits(tags))
);

create index notes_workspace_updated_idx on public.notes (workspace_id, updated_at desc, id);
create index notes_tags_gin on public.notes using gin (tags);

create table public.note_observations (
  workspace_id uuid not null,
  note_id uuid not null,
  observation_id uuid not null,
  primary key (note_id, observation_id),
  foreign key (workspace_id, note_id) references public.notes (workspace_id, id) on delete cascade,
  foreign key (workspace_id, observation_id) references public.observations (workspace_id, id) on delete cascade
);
create index note_observations_observation_idx on public.note_observations (workspace_id, observation_id, note_id);

create table public.note_connections (
  workspace_id uuid not null,
  note_id uuid not null,
  connection_id uuid not null,
  primary key (note_id, connection_id),
  foreign key (workspace_id, note_id) references public.notes (workspace_id, id) on delete cascade,
  foreign key (workspace_id, connection_id) references public.connections (workspace_id, id) on delete cascade
);
create index note_connections_connection_idx on public.note_connections (workspace_id, connection_id, note_id);

-- Activity events (server-derived, workspace-safe metadata only) --------------

create table public.activity_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid not null,
  entity_type text not null check (entity_type in (
    'note', 'checklist', 'checklist_item', 'collection', 'attachment', 'observation', 'connection'
  )),
  entity_id uuid not null,
  event text not null check (char_length(event) between 1 and 64),
  safe_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(safe_metadata) = 'object'),
  created_at timestamptz not null default pg_catalog.now()
);
create index activity_events_workspace_idx on public.activity_events (workspace_id, created_at desc, id);
create index activity_events_entity_idx on public.activity_events (workspace_id, entity_type, entity_id, created_at desc);

-- Derived plain text / content integrity (metadata-only edits never rewrite) --

create or replace function private.notes_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.content is not distinct from old.content and new.plain_text is not distinct from old.plain_text then
    return new;
  end if;
  perform private.assert_rich_doc(new.content);
  new.plain_text := coalesce(private.rich_doc_plain_text(new.content), '');
  return new;
end;
$$;

create trigger notes_before_write_trg
  before insert or update on public.notes
  for each row execute function private.notes_before_write();

-- Row level security and grants ----------------------------------------------

alter table public.notes enable row level security;
alter table public.note_observations enable row level security;
alter table public.note_connections enable row level security;
alter table public.activity_events enable row level security;

create policy notes_read_workspace on public.notes
  for select to authenticated using (private.is_workspace_member(workspace_id));
create policy note_observations_read_workspace on public.note_observations
  for select to authenticated using (private.is_workspace_member(workspace_id));
create policy note_connections_read_workspace on public.note_connections
  for select to authenticated using (private.is_workspace_member(workspace_id));
create policy activity_events_read_workspace on public.activity_events
  for select to authenticated using (private.is_workspace_member(workspace_id));

revoke all on public.notes, public.note_observations, public.note_connections, public.activity_events from anon;
grant select on public.notes, public.note_observations, public.note_connections, public.activity_events to authenticated;
grant all on public.notes, public.note_observations, public.note_connections, public.activity_events to service_role;

create schema if not exists workspace_api;
revoke all on schema workspace_api from public;
revoke all on schema workspace_api from anon;
grant usage on schema workspace_api to authenticated, service_role;

-- Idempotency operations (notes/checklists/collections) ----------------------

alter table private.idempotency_records drop constraint idempotency_records_operation_check;
alter table private.idempotency_records add constraint idempotency_records_operation_check
  check (operation in (
    'create:observation', 'create:connection', 'create:research', 'delete:research',
    'create:note', 'create:checklist', 'create:checklist-item', 'create:collection'
  ));
alter table private.idempotency_records drop constraint idempotency_records_result_table_check;
alter table private.idempotency_records add constraint idempotency_records_result_table_check
  check (result_table in ('observations', 'connections', 'research_entries', 'notes', 'checklists', 'checklist_items', 'collections'));

create or replace function private.begin_idempotent(
  p_workspace_id uuid, p_user_id uuid, p_operation text, p_idempotency_key text,
  p_request_hash text, p_result_table text, p_result_id uuid
)
returns table(outcome text, result_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted uuid;
  v_existing private.idempotency_records%rowtype;
begin
  if p_user_id is null then
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  if p_operation is null or p_operation not in (
    'create:observation', 'create:connection', 'create:research', 'delete:research',
    'create:note', 'create:checklist', 'create:checklist-item', 'create:collection'
  ) then
    raise exception 'unsupported idempotency operation'
      using errcode = 'SY006', detail = 'invalid_idempotency_operation';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then
    raise exception 'invalid idempotency key'
      using errcode = 'SY006', detail = 'invalid_idempotency_key';
  end if;
  if p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid request hash'
      using errcode = 'SY006', detail = 'invalid_request_hash';
  end if;

  insert into private.idempotency_records as rec (
    workspace_id, user_id, operation, idempotency_key, request_hash, result_table, result_id
  ) values (
    p_workspace_id, p_user_id, p_operation, p_idempotency_key,
    p_request_hash, p_result_table, p_result_id
  )
  on conflict (workspace_id, user_id, operation, idempotency_key) do nothing
  returning rec.result_id into v_inserted;

  if v_inserted is not null then
    return query select 'created'::text, v_inserted;
    return;
  end if;

  select * into v_existing
    from private.idempotency_records r
   where r.workspace_id = p_workspace_id and r.user_id = p_user_id
     and r.operation = p_operation and r.idempotency_key = p_idempotency_key
   for update;

  if v_existing.request_hash <> p_request_hash then
    raise exception 'idempotency key reused with a different request'
      using errcode = 'SY004', detail = 'idempotency_conflict';
  end if;

  return query select 'replay'::text, v_existing.result_id;
end;
$$;

-- Helpers ---------------------------------------------------------------------

create or replace function private.activity_record(
  p_workspace_id uuid, p_actor_id uuid, p_entity_type text, p_entity_id uuid,
  p_event text, p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity_events (workspace_id, actor_id, entity_type, entity_id, event, safe_metadata)
  values (p_workspace_id, p_actor_id, p_entity_type, p_entity_id, p_event, coalesce(p_metadata, '{}'::jsonb));
$$;

create or replace function private.note_entities(p_workspace_id uuid, p_note_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', t.type, 'id', t.id) order by t.type, t.id), '[]'::jsonb)
  from (
    select 'observation'::text as type, o.observation_id as id
      from public.note_observations o
     where o.workspace_id = p_workspace_id and o.note_id = p_note_id
    union all
    select 'connection'::text, c.connection_id
      from public.note_connections c
     where c.workspace_id = p_workspace_id and c.note_id = p_note_id
  ) t;
$$;

create or replace function private.note_dto(p_note public.notes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id, 'title', n.title, 'content', n.content,
    'tags', to_jsonb(n.tags), 'status', n.status, 'version', n.version,
    'entities', private.note_entities(n.workspace_id, n.id),
    'createdAt', private.iso_utc(n.created_at), 'updatedAt', private.iso_utc(n.updated_at)
  )
  from public.notes n where n.id = p_note.id;
$$;

create or replace function private.assert_entity_refs(p_workspace_id uuid, p_refs jsonb, p_max integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_count integer;
  v_distinct integer;
begin
  if p_refs is null or jsonb_typeof(p_refs) <> 'array' then
    raise exception 'entityRefs must be an array' using errcode = 'SY006', detail = 'invalid_entity_refs';
  end if;
  v_count := jsonb_array_length(p_refs);
  if v_count > p_max then
    raise exception 'too many entity references' using errcode = 'SY005', detail = 'too_many_entity_refs';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_refs) e
     where jsonb_typeof(e.value) <> 'object'
        or not private.jsonb_keys_are(e.value, array['type', 'id'])
        or not (e.value ? 'type' and e.value ? 'id')
        or jsonb_typeof(e.value->'type') is distinct from 'string'
        or (e.value->>'type') not in ('observation', 'connection')
        or jsonb_typeof(e.value->'id') is distinct from 'string'
        or (e.value->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'invalid entity reference' using errcode = 'SY006', detail = 'invalid_entity_refs';
  end if;
  select count(distinct (e.value->>'type') || ':' || (e.value->>'id'))
    into v_distinct from jsonb_array_elements(p_refs) e;
  if v_distinct <> v_count then
    raise exception 'duplicate entity reference' using errcode = 'SY005', detail = 'duplicate_entity_refs';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_refs) e
     where ((e.value->>'type') = 'observation'
             and not exists (select 1 from public.observations o where o.workspace_id = p_workspace_id and o.id = (e.value->>'id')::uuid))
        or ((e.value->>'type') = 'connection'
             and not exists (select 1 from public.connections c where c.workspace_id = p_workspace_id and c.id = (e.value->>'id')::uuid))
  ) then
    raise exception 'entity not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;
end;
$$;

create or replace function private.replace_note_entities(p_workspace_id uuid, p_note_id uuid, p_refs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.note_observations where workspace_id = p_workspace_id and note_id = p_note_id;
  delete from public.note_connections where workspace_id = p_workspace_id and note_id = p_note_id;
  insert into public.note_observations (workspace_id, note_id, observation_id)
  select p_workspace_id, p_note_id, (e.value->>'id')::uuid
    from jsonb_array_elements(p_refs) e where (e.value->>'type') = 'observation';
  insert into public.note_connections (workspace_id, note_id, connection_id)
  select p_workspace_id, p_note_id, (e.value->>'id')::uuid
    from jsonb_array_elements(p_refs) e where (e.value->>'type') = 'connection';
end;
$$;

-- Notes RPCs (narrow exposed schema: workspace_api) ---------------------------

create or replace function workspace_api.create_note(
  p_workspace_id uuid, p_input jsonb, p_request_hash text, p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_title text;
  v_content jsonb;
  v_tags text[];
  v_entities jsonb;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result uuid;
  v_row public.notes;
begin
  perform private.require_workspace_member(p_workspace_id);
  if not private.jsonb_keys_are(p_input, array['title', 'content', 'tags', 'entities']) then
    raise exception 'unexpected note input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
  if v_title = '' then
    raise exception 'note title is required' using errcode = 'SY005', detail = 'title_required';
  end if;
  v_content := p_input->'content';
  if v_content is null or jsonb_typeof(v_content) = 'null' then
    raise exception 'note content is required' using errcode = 'SY005', detail = 'content_required';
  end if;
  perform private.assert_rich_doc(v_content);
  v_tags := private.normalize_tags(coalesce(private.require_string_array(p_input, 'tags', 24, 48), '{}'::text[]));
  v_entities := coalesce(p_input->'entities', '[]'::jsonb);
  if jsonb_typeof(v_entities) = 'null' then v_entities := '[]'::jsonb; end if;
  perform private.assert_entity_refs(p_workspace_id, v_entities, 24);

  select r.outcome, r.result_id into v_outcome, v_result
    from private.begin_idempotent(p_workspace_id, v_uid, 'create:note', p_idempotency_key, p_request_hash, 'notes', v_new_id) r;
  if v_outcome = 'replay' then
    select * into v_row from public.notes n where n.workspace_id = p_workspace_id and n.id = v_result;
    if v_row.id is null then
      raise exception 'the idempotent result no longer exists' using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.notes (id, workspace_id, created_by, title, content, plain_text, tags)
    values (v_result, p_workspace_id, v_uid, v_title, v_content,
            coalesce(private.rich_doc_plain_text(v_content), ''), v_tags)
    returning * into v_row;
    perform private.replace_note_entities(p_workspace_id, v_result, v_entities);
    perform private.activity_record(p_workspace_id, v_uid, 'note', v_result, 'note.created',
      jsonb_build_object('entityCount', jsonb_array_length(v_entities)));
  end if;
  return private.note_dto(v_row);
end;
$$;

create or replace function workspace_api.get_note(p_note_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.notes;
begin
  select * into v_row from public.notes n where n.id = p_note_id;
  if v_row.id is null then
    raise exception 'note not found' using errcode = 'SY003', detail = 'note_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  return private.note_dto(v_row);
end;
$$;

create or replace function workspace_api.list_notes(p_workspace_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query jsonb := coalesce(p_query, '{}'::jsonb);
  v_q text;
  v_like text;
  v_tag text;
  v_status text := 'active';
  v_entity_type text;
  v_entity_id uuid;
  v_limit integer := 50;
  v_offset integer := 0;
  v_total integer;
  v_items jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);
  if jsonb_typeof(v_query) <> 'object'
     or not private.jsonb_keys_are(v_query, array['q', 'tag', 'status', 'entityType', 'entityId', 'limit', 'offset']) then
    raise exception 'unexpected note query field' using errcode = 'SY006', detail = 'unexpected_query_field';
  end if;
  v_q := nullif(btrim(coalesce(private.require_string(v_query, 'q', 160), '')), '');
  v_tag := nullif(btrim(coalesce(private.require_string(v_query, 'tag', 48), '')), '');
  if v_query ? 'status' and jsonb_typeof(v_query->'status') <> 'null' then
    v_status := private.require_string(v_query, 'status', 16);
  end if;
  if v_status is null or v_status not in ('active', 'archived', 'all') then
    raise exception 'invalid status filter' using errcode = 'SY006', detail = 'invalid_status';
  end if;
  if (v_query ? 'entityType') <> (v_query ? 'entityId') then
    raise exception 'entityType and entityId must be provided together' using errcode = 'SY006', detail = 'invalid_entity_filter';
  end if;
  if v_query ? 'entityType' then
    v_entity_type := private.require_string(v_query, 'entityType', 16);
    if v_entity_type is null or v_entity_type not in ('observation', 'connection') then
      raise exception 'invalid entity type filter' using errcode = 'SY006', detail = 'invalid_entity_filter';
    end if;
    v_entity_id := (private.require_string(v_query, 'entityId', 36))::uuid;
  end if;
  if v_query ? 'limit' and jsonb_typeof(v_query->'limit') = 'number' then v_limit := (v_query->>'limit')::integer; end if;
  if v_query ? 'offset' and jsonb_typeof(v_query->'offset') = 'number' then v_offset := (v_query->>'offset')::integer; end if;
  if v_limit is null or v_limit < 1 or v_limit > 100 then
    raise exception 'limit must be between 1 and 100' using errcode = 'SY006', detail = 'invalid_limit';
  end if;
  if v_offset is null or v_offset < 0 then
    raise exception 'offset must be zero or greater' using errcode = 'SY006', detail = 'invalid_offset';
  end if;
  v_like := case when v_q is null then null
    else '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  with filtered as (
    select n.* from public.notes n
     where n.workspace_id = p_workspace_id
       and (v_status = 'all' or n.status = v_status)
       and (v_like is null or n.title ilike v_like or n.plain_text ilike v_like or array_to_string(n.tags, ' ') ilike v_like)
       and (v_tag is null or exists (select 1 from unnest(n.tags) t where lower(t) = lower(v_tag)))
       and (v_entity_type is null
             or (v_entity_type = 'observation' and exists (select 1 from public.note_observations no where no.workspace_id = n.workspace_id and no.note_id = n.id and no.observation_id = v_entity_id))
             or (v_entity_type = 'connection' and exists (select 1 from public.note_connections nc where nc.workspace_id = n.workspace_id and nc.note_id = n.id and nc.connection_id = v_entity_id)))
  )
  select
    (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(x.j order by x.updated_at desc, x.id)
      from (select f.updated_at, f.id, jsonb_build_object(
              'id', f.id, 'title', f.title, 'tags', to_jsonb(f.tags), 'status', f.status,
              'version', f.version, 'entities', private.note_entities(f.workspace_id, f.id),
              'createdAt', private.iso_utc(f.created_at), 'updatedAt', private.iso_utc(f.updated_at),
              'plainTextPreview', left(f.plain_text, 200)
            ) as j
            from filtered f order by f.updated_at desc, f.id limit v_limit offset v_offset) x), '[]'::jsonb)
  into v_total, v_items;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

create or replace function workspace_api.update_note(p_note_id uuid, p_expected_version integer, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.notes;
  v_has_title boolean := p_input ? 'title';
  v_has_content boolean := p_input ? 'content';
  v_has_tags boolean := p_input ? 'tags';
  v_has_status boolean := p_input ? 'status';
  v_has_entities boolean := p_input ? 'entities';
  v_title text;
  v_content jsonb;
  v_tags text[];
  v_status text;
  v_entities jsonb;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['expectedVersion', 'title', 'content', 'tags', 'status', 'entities']) then
    raise exception 'unexpected note input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  if not (p_input ? 'expectedVersion') then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  if jsonb_typeof(p_input->'expectedVersion') <> 'number' or (p_input->>'expectedVersion')::integer <> p_expected_version then
    raise exception 'expectedVersion must match the request body' using errcode = 'SY006', detail = 'expected_version_mismatch';
  end if;

  select * into v_row from public.notes n where n.id = p_note_id for update;
  if v_row.id is null then
    raise exception 'note not found' using errcode = 'SY003', detail = 'note_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then
    raise exception 'note was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;

  if v_has_title then
    v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
    if v_title = '' then raise exception 'note title is required' using errcode = 'SY005', detail = 'title_required'; end if;
  end if;
  if v_has_content then
    v_content := p_input->'content';
    if v_content is null or jsonb_typeof(v_content) = 'null' then
      raise exception 'note content is required' using errcode = 'SY005', detail = 'content_required';
    end if;
    perform private.assert_rich_doc(v_content);
  end if;
  if v_has_tags then
    v_tags := private.normalize_tags(coalesce(private.require_string_array(p_input, 'tags', 24, 48), '{}'::text[]));
  end if;
  if v_has_status then
    v_status := private.require_string(p_input, 'status', 16);
    if v_status is null or v_status not in ('active', 'archived') then
      raise exception 'unsupported note status' using errcode = 'SY006', detail = 'invalid_status';
    end if;
  end if;
  if v_has_entities then
    v_entities := coalesce(p_input->'entities', '[]'::jsonb);
    if jsonb_typeof(v_entities) = 'null' then v_entities := '[]'::jsonb; end if;
    perform private.assert_entity_refs(v_row.workspace_id, v_entities, 24);
  end if;

  update public.notes n
     set title = case when v_has_title then v_title else n.title end,
         content = case when v_has_content then v_content else n.content end,
         tags = case when v_has_tags then v_tags else n.tags end,
         status = case when v_has_status then v_status else n.status end,
         version = n.version + 1,
         updated_at = pg_catalog.now()
   where n.workspace_id = v_row.workspace_id and n.id = v_row.id
  returning * into v_row;

  if v_has_entities then
    perform private.replace_note_entities(v_row.workspace_id, v_row.id, v_entities);
  end if;

  perform private.activity_record(v_row.workspace_id, v_uid, 'note', v_row.id, 'note.updated',
    jsonb_build_object('contentChanged', v_has_content, 'statusChanged', v_has_status, 'entitiesChanged', v_has_entities));
  return private.note_dto(v_row);
end;
$$;

create or replace function workspace_api.archive_note(p_note_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.notes;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.notes n where n.id = p_note_id for update;
  if v_row.id is null then
    raise exception 'note not found' using errcode = 'SY003', detail = 'note_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then
    raise exception 'note was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;
  if v_row.status = 'archived' then
    return private.note_dto(v_row);
  end if;
  update public.notes n set status = 'archived', version = n.version + 1, updated_at = pg_catalog.now()
   where n.workspace_id = v_row.workspace_id and n.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'note', v_row.id, 'note.archived', '{}'::jsonb);
  return private.note_dto(v_row);
end;
$$;

create or replace function workspace_api.list_activity(p_workspace_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query jsonb := coalesce(p_query, '{}'::jsonb);
  v_entity_type text;
  v_entity_id uuid;
  v_limit integer := 100;
  v_offset integer := 0;
  v_total integer;
  v_items jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);
  if jsonb_typeof(v_query) <> 'object'
     or not private.jsonb_keys_are(v_query, array['entityType', 'entityId', 'limit', 'offset']) then
    raise exception 'unexpected activity query field' using errcode = 'SY006', detail = 'unexpected_query_field';
  end if;
  if (v_query ? 'entityType') <> (v_query ? 'entityId') then
    raise exception 'entityType and entityId must be provided together' using errcode = 'SY006', detail = 'invalid_entity_filter';
  end if;
  if v_query ? 'entityType' then
    v_entity_type := private.require_string(v_query, 'entityType', 32);
    if v_entity_type is null or v_entity_type not in ('note', 'checklist', 'checklist_item', 'collection', 'attachment', 'observation', 'connection') then
      raise exception 'invalid entity type filter' using errcode = 'SY006', detail = 'invalid_entity_filter';
    end if;
    v_entity_id := (private.require_string(v_query, 'entityId', 36))::uuid;
  end if;
  if v_query ? 'limit' and jsonb_typeof(v_query->'limit') = 'number' then v_limit := (v_query->>'limit')::integer; end if;
  if v_query ? 'offset' and jsonb_typeof(v_query->'offset') = 'number' then v_offset := (v_query->>'offset')::integer; end if;
  if v_limit is null or v_limit < 1 or v_limit > 200 then
    raise exception 'limit must be between 1 and 200' using errcode = 'SY006', detail = 'invalid_limit';
  end if;
  if v_offset is null or v_offset < 0 then
    raise exception 'offset must be zero or greater' using errcode = 'SY006', detail = 'invalid_offset';
  end if;

  with filtered as (
    select a.* from public.activity_events a
     where a.workspace_id = p_workspace_id
       and (v_entity_type is null or (a.entity_type = v_entity_type and a.entity_id = v_entity_id))
  )
  select
    (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'actorId', x.actor_id, 'entityType', x.entity_type,
        'entityId', x.entity_id, 'event', x.event, 'metadata', x.safe_metadata,
        'createdAt', private.iso_utc(x.created_at)
      ) order by x.created_at desc, x.id)
      from (select * from filtered order by created_at desc, id limit v_limit offset v_offset) x), '[]'::jsonb)
  into v_total, v_items;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

-- Grants and private helper hardening ----------------------------------------

revoke all on function private.begin_idempotent(uuid, uuid, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function private.begin_idempotent(uuid, uuid, text, text, text, text, uuid) to service_role;

revoke all on function private.activity_record(uuid, uuid, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function private.note_entities(uuid, uuid) from public, anon, authenticated;
revoke all on function private.note_dto(public.notes) from public, anon, authenticated;
revoke all on function private.assert_entity_refs(uuid, jsonb, integer) from public, anon, authenticated;
revoke all on function private.replace_note_entities(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.notes_before_write() from public, anon, authenticated;

revoke all on function workspace_api.create_note(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.get_note(uuid) from public, anon;
revoke all on function workspace_api.list_notes(uuid, jsonb) from public, anon;
revoke all on function workspace_api.update_note(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_note(uuid, integer) from public, anon;
revoke all on function workspace_api.list_activity(uuid, jsonb) from public, anon;
grant execute on function workspace_api.create_note(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.get_note(uuid) to authenticated, service_role;
grant execute on function workspace_api.list_notes(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.update_note(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_note(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.list_activity(uuid, jsonb) to authenticated, service_role;

commit;






