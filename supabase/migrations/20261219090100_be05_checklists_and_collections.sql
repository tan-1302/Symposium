-- =============================================================================
-- Symposium BE-05 / checklists, tasks and collections (PostgreSQL 17).
-- Forward-only migration 016 (001..015 untouched).
-- =============================================================================

begin;

-- Checklists and tasks --------------------------------------------------------

create table public.checklists (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null,
  title text not null,
  description text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (workspace_id, id),
  constraint checklists_title_check check (char_length(title) between 1 and 160),
  constraint checklists_description_check check (char_length(description) <= 10000)
);
create index checklists_workspace_updated_idx on public.checklists (workspace_id, updated_at desc, id);

create table public.checklist_items (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  checklist_id uuid not null,
  created_by uuid not null,
  title text not null,
  description text not null default '',
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  due_at timestamptz null,
  sort_order bigint not null default 0 check (sort_order >= 0),
  completed_at timestamptz null,
  archived_at timestamptz null,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (workspace_id, id),
  foreign key (workspace_id, checklist_id) references public.checklists (workspace_id, id) on delete cascade,
  constraint checklist_items_title_check check (char_length(title) between 1 and 160),
  constraint checklist_items_description_check check (char_length(description) <= 10000),
  constraint checklist_items_completion_check check ((status = 'done') = (completed_at is not null))
);
create index checklist_items_list_order_idx
  on public.checklist_items (workspace_id, checklist_id, archived_at, sort_order, id);

create table public.checklist_item_observations (
  workspace_id uuid not null,
  item_id uuid not null,
  observation_id uuid not null,
  primary key (item_id, observation_id),
  foreign key (workspace_id, item_id) references public.checklist_items (workspace_id, id) on delete cascade,
  foreign key (workspace_id, observation_id) references public.observations (workspace_id, id) on delete cascade
);
create table public.checklist_item_connections (
  workspace_id uuid not null,
  item_id uuid not null,
  connection_id uuid not null,
  primary key (item_id, connection_id),
  foreign key (workspace_id, item_id) references public.checklist_items (workspace_id, id) on delete cascade,
  foreign key (workspace_id, connection_id) references public.connections (workspace_id, id) on delete cascade
);

-- Collections -----------------------------------------------------------------

create table public.collections (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null,
  name text not null,
  description text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (workspace_id, id),
  constraint collections_name_check check (char_length(name) between 1 and 160),
  constraint collections_description_check check (char_length(description) <= 10000)
);
create index collections_workspace_updated_idx on public.collections (workspace_id, updated_at desc, id);

create table public.collection_observations (
  workspace_id uuid not null,
  collection_id uuid not null,
  observation_id uuid not null,
  ordinal integer not null check (ordinal >= 0),
  primary key (collection_id, observation_id),
  foreign key (workspace_id, collection_id) references public.collections (workspace_id, id) on delete cascade,
  foreign key (workspace_id, observation_id) references public.observations (workspace_id, id) on delete cascade
);
create index collection_observations_order_idx on public.collection_observations (collection_id, ordinal);

create table public.collection_connections (
  workspace_id uuid not null,
  collection_id uuid not null,
  connection_id uuid not null,
  ordinal integer not null check (ordinal >= 0),
  primary key (collection_id, connection_id),
  foreign key (workspace_id, collection_id) references public.collections (workspace_id, id) on delete cascade,
  foreign key (workspace_id, connection_id) references public.connections (workspace_id, id) on delete cascade
);
create index collection_connections_order_idx on public.collection_connections (collection_id, ordinal);

-- RLS and grants ---------------------------------------------------------------

alter table public.checklists enable row level security;
alter table public.checklist_items enable row level security;
alter table public.checklist_item_observations enable row level security;
alter table public.checklist_item_connections enable row level security;
alter table public.collections enable row level security;
alter table public.collection_observations enable row level security;
alter table public.collection_connections enable row level security;

create policy checklists_read_workspace on public.checklists for select to authenticated using (private.is_workspace_member(workspace_id));
create policy checklist_items_read_workspace on public.checklist_items for select to authenticated using (private.is_workspace_member(workspace_id));
create policy checklist_item_observations_read_workspace on public.checklist_item_observations for select to authenticated using (private.is_workspace_member(workspace_id));
create policy checklist_item_connections_read_workspace on public.checklist_item_connections for select to authenticated using (private.is_workspace_member(workspace_id));
create policy collections_read_workspace on public.collections for select to authenticated using (private.is_workspace_member(workspace_id));
create policy collection_observations_read_workspace on public.collection_observations for select to authenticated using (private.is_workspace_member(workspace_id));
create policy collection_connections_read_workspace on public.collection_connections for select to authenticated using (private.is_workspace_member(workspace_id));

revoke all on public.checklists, public.checklist_items, public.checklist_item_observations,
  public.checklist_item_connections, public.collections, public.collection_observations,
  public.collection_connections from anon;
grant select on public.checklists, public.checklist_items, public.checklist_item_observations,
  public.checklist_item_connections, public.collections, public.collection_observations,
  public.collection_connections to authenticated;
grant all on public.checklists, public.checklist_items, public.checklist_item_observations,
  public.checklist_item_connections, public.collections, public.collection_observations,
  public.collection_connections to service_role;

-- Checklist / collection helpers ----------------------------------------------

create or replace function private.checklist_item_entities(p_workspace_id uuid, p_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', t.type, 'id', t.id) order by t.type, t.id), '[]'::jsonb)
  from (
    select 'observation'::text as type, o.observation_id as id
      from public.checklist_item_observations o
     where o.workspace_id = p_workspace_id and o.item_id = p_item_id
    union all
    select 'connection'::text, c.connection_id
      from public.checklist_item_connections c
     where c.workspace_id = p_workspace_id and c.item_id = p_item_id
  ) t;
$$;

create or replace function private.checklist_item_dto(p_item public.checklist_items)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'checklistId', i.checklist_id, 'title', i.title, 'description', i.description,
    'status', i.status, 'priority', i.priority,
    'dueAt', private.iso_utc(i.due_at), 'sortOrder', i.sort_order,
    'completedAt', private.iso_utc(i.completed_at), 'archivedAt', private.iso_utc(i.archived_at),
    'version', i.version, 'entities', private.checklist_item_entities(i.workspace_id, i.id),
    'createdAt', private.iso_utc(i.created_at), 'updatedAt', private.iso_utc(i.updated_at)
  )
  from public.checklist_items i where i.id = p_item.id;
$$;

create or replace function private.replace_item_entities(p_workspace_id uuid, p_item_id uuid, p_refs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.checklist_item_observations where workspace_id = p_workspace_id and item_id = p_item_id;
  delete from public.checklist_item_connections where workspace_id = p_workspace_id and item_id = p_item_id;
  insert into public.checklist_item_observations (workspace_id, item_id, observation_id)
  select p_workspace_id, p_item_id, (e.value->>'id')::uuid
    from jsonb_array_elements(p_refs) e where (e.value->>'type') = 'observation';
  insert into public.checklist_item_connections (workspace_id, item_id, connection_id)
  select p_workspace_id, p_item_id, (e.value->>'id')::uuid
    from jsonb_array_elements(p_refs) e where (e.value->>'type') = 'connection';
end;
$$;

create or replace function private.checklist_member_count(p_workspace_id uuid, p_checklist_id uuid, p_only_done boolean)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.checklist_items i
   where i.workspace_id = p_workspace_id and i.checklist_id = p_checklist_id
     and i.archived_at is null
     and (not p_only_done or i.status = 'done');
$$;

create or replace function private.replace_collection_members(p_workspace_id uuid, p_collection_id uuid, p_refs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.collection_observations where workspace_id = p_workspace_id and collection_id = p_collection_id;
  delete from public.collection_connections where workspace_id = p_workspace_id and collection_id = p_collection_id;
  insert into public.collection_observations (workspace_id, collection_id, observation_id, ordinal)
  select p_workspace_id, p_collection_id, (e.value->>'id')::uuid, (e.ordinality - 1)::integer
    from jsonb_array_elements(p_refs) with ordinality as e(value, ordinality)
   where (e.value->>'type') = 'observation';
  insert into public.collection_connections (workspace_id, collection_id, connection_id, ordinal)
  select p_workspace_id, p_collection_id, (e.value->>'id')::uuid, (e.ordinality - 1)::integer
    from jsonb_array_elements(p_refs) with ordinality as e(value, ordinality)
   where (e.value->>'type') = 'connection';
end;
$$;

create or replace function private.collection_dto(p_collection public.collections)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'status', c.status,
    'version', c.version, 'createdAt', private.iso_utc(c.created_at),
    'updatedAt', private.iso_utc(c.updated_at),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
          'entityRef', jsonb_build_object('type', m.type, 'id', m.id),
          'ordinal', m.ordinal, 'kind', m.kind, 'title', m.title,
          'safeSummary', m.safe_summary, 'archived', m.status = 'archived'
        ) order by m.ordinal, m.type, m.id)
      from (
        select 'observation'::text as type, co.observation_id as id, co.ordinal,
               o.kind, o.title, o.safe_summary, o.status
          from public.collection_observations co
          join public.observations o on o.workspace_id = co.workspace_id and o.id = co.observation_id
         where co.workspace_id = c.workspace_id and co.collection_id = c.id
        union all
        select 'connection'::text, cc.connection_id, cc.ordinal,
               cn.kind, cn.title, cn.safe_summary, cn.status
          from public.collection_connections cc
          join public.connections cn on cn.workspace_id = cc.workspace_id and cn.id = cc.connection_id
         where cc.workspace_id = c.workspace_id and cc.collection_id = c.id
      ) m
    ), '[]'::jsonb)
  )
  from public.collections c where c.id = p_collection.id;
$$;

-- Checklist RPCs --------------------------------------------------------------

create or replace function workspace_api.create_checklist(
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
  v_desc text;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result uuid;
  v_row public.checklists;
begin
  perform private.require_workspace_member(p_workspace_id);
  if not private.jsonb_keys_are(p_input, array['title', 'description']) then
    raise exception 'unexpected checklist input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
  if v_title = '' then raise exception 'checklist title is required' using errcode = 'SY005', detail = 'title_required'; end if;
  v_desc := coalesce(private.require_string(p_input, 'description', 10000), '');
  select r.outcome, r.result_id into v_outcome, v_result
    from private.begin_idempotent(p_workspace_id, v_uid, 'create:checklist', p_idempotency_key, p_request_hash, 'checklists', v_new_id) r;
  if v_outcome = 'replay' then
    select * into v_row from public.checklists c where c.workspace_id = p_workspace_id and c.id = v_result;
    if v_row.id is null then raise exception 'the idempotent result no longer exists' using errcode = 'SY004', detail = 'idempotent_result_missing'; end if;
  else
    insert into public.checklists (id, workspace_id, created_by, title, description)
    values (v_result, p_workspace_id, v_uid, v_title, v_desc) returning * into v_row;
    perform private.activity_record(p_workspace_id, v_uid, 'checklist', v_result, 'checklist.created', '{}'::jsonb);
  end if;
  return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'description', v_row.description,
    'status', v_row.status, 'version', v_row.version, 'itemCount', 0, 'doneCount', 0,
    'createdAt', private.iso_utc(v_row.created_at), 'updatedAt', private.iso_utc(v_row.updated_at));
end;
$$;

create or replace function workspace_api.list_checklists(p_workspace_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query jsonb := coalesce(p_query, '{}'::jsonb);
  v_status text := 'active';
  v_limit integer := 50;
  v_offset integer := 0;
  v_total integer;
  v_items jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);
  if jsonb_typeof(v_query) <> 'object'
     or not private.jsonb_keys_are(v_query, array['status', 'limit', 'offset']) then
    raise exception 'unexpected checklist query field' using errcode = 'SY006', detail = 'unexpected_query_field';
  end if;
  if v_query ? 'status' and jsonb_typeof(v_query->'status') <> 'null' then v_status := private.require_string(v_query, 'status', 16); end if;
  if v_status is null or v_status not in ('active', 'archived', 'all') then
    raise exception 'invalid status filter' using errcode = 'SY006', detail = 'invalid_status';
  end if;
  if v_query ? 'limit' and jsonb_typeof(v_query->'limit') = 'number' then v_limit := (v_query->>'limit')::integer; end if;
  if v_query ? 'offset' and jsonb_typeof(v_query->'offset') = 'number' then v_offset := (v_query->>'offset')::integer; end if;
  if v_limit is null or v_limit < 1 or v_limit > 100 then raise exception 'limit must be between 1 and 100' using errcode = 'SY006', detail = 'invalid_limit'; end if;
  if v_offset is null or v_offset < 0 then raise exception 'offset must be zero or greater' using errcode = 'SY006', detail = 'invalid_offset'; end if;

  with filtered as (
    select c.* from public.checklists c
     where c.workspace_id = p_workspace_id and (v_status = 'all' or c.status = v_status)
  )
  select (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'title', x.title, 'description', x.description, 'status', x.status,
        'version', x.version,
        'itemCount', private.checklist_member_count(x.workspace_id, x.id, false),
        'doneCount', private.checklist_member_count(x.workspace_id, x.id, true),
        'createdAt', private.iso_utc(x.created_at), 'updatedAt', private.iso_utc(x.updated_at)
      ) order by x.updated_at desc, x.id)
      from (select * from filtered order by updated_at desc, id limit v_limit offset v_offset) x), '[]'::jsonb)
  into v_total, v_items;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

create or replace function workspace_api.get_checklist(p_checklist_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.checklists;
  v_items jsonb;
begin
  select * into v_row from public.checklists c where c.id = p_checklist_id;
  if v_row.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  select coalesce(jsonb_agg(private.checklist_item_dto(i) order by i.sort_order, i.id), '[]'::jsonb)
    into v_items
    from public.checklist_items i
   where i.workspace_id = v_row.workspace_id and i.checklist_id = v_row.id and i.archived_at is null;
  return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'description', v_row.description,
    'status', v_row.status, 'version', v_row.version, 'items', v_items,
    'createdAt', private.iso_utc(v_row.created_at), 'updatedAt', private.iso_utc(v_row.updated_at));
end;
$$;

create or replace function workspace_api.update_checklist(p_checklist_id uuid, p_expected_version integer, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.checklists;
  v_has_title boolean := p_input ? 'title';
  v_has_desc boolean := p_input ? 'description';
  v_has_status boolean := p_input ? 'status';
  v_title text;
  v_desc text;
  v_status text;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['expectedVersion', 'title', 'description', 'status']) then
    raise exception 'unexpected checklist input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  if p_expected_version is null or p_expected_version < 1 or not (p_input ? 'expectedVersion')
     or jsonb_typeof(p_input->'expectedVersion') <> 'number'
     or (p_input->>'expectedVersion')::integer <> p_expected_version then
    raise exception 'expectedVersion must match the request body' using errcode = 'SY006', detail = 'expected_version_mismatch';
  end if;
  select * into v_row from public.checklists c where c.id = p_checklist_id for update;
  if v_row.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'checklist was modified' using errcode = 'SY004', detail = 'stale_version'; end if;

  if v_has_title then
    v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
    if v_title = '' then raise exception 'checklist title is required' using errcode = 'SY005', detail = 'title_required'; end if;
  end if;
  if v_has_desc then v_desc := coalesce(private.require_string(p_input, 'description', 10000), ''); end if;
  if v_has_status then
    v_status := private.require_string(p_input, 'status', 16);
    if v_status is null or v_status not in ('active', 'archived') then raise exception 'unsupported checklist status' using errcode = 'SY006', detail = 'invalid_status'; end if;
  end if;

  update public.checklists c
     set title = case when v_has_title then v_title else c.title end,
         description = case when v_has_desc then v_desc else c.description end,
         status = case when v_has_status then v_status else c.status end,
         version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_row.workspace_id and c.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'checklist', v_row.id, 'checklist.updated', '{}'::jsonb);
  return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'description', v_row.description,
    'status', v_row.status, 'version', v_row.version,
    'itemCount', private.checklist_member_count(v_row.workspace_id, v_row.id, false),
    'doneCount', private.checklist_member_count(v_row.workspace_id, v_row.id, true),
    'createdAt', private.iso_utc(v_row.created_at), 'updatedAt', private.iso_utc(v_row.updated_at));
end;
$$;

create or replace function workspace_api.archive_checklist(p_checklist_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.checklists;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.checklists c where c.id = p_checklist_id for update;
  if v_row.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'checklist was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_row.status = 'archived' then
    return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'description', v_row.description,
      'status', v_row.status, 'version', v_row.version,
      'itemCount', private.checklist_member_count(v_row.workspace_id, v_row.id, false),
      'doneCount', private.checklist_member_count(v_row.workspace_id, v_row.id, true),
      'createdAt', private.iso_utc(v_row.created_at), 'updatedAt', private.iso_utc(v_row.updated_at));
  end if;
  update public.checklists c set status = 'archived', version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_row.workspace_id and c.id = v_row.id returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'checklist', v_row.id, 'checklist.archived', '{}'::jsonb);
  return jsonb_build_object('id', v_row.id, 'title', v_row.title, 'description', v_row.description,
    'status', v_row.status, 'version', v_row.version,
    'itemCount', private.checklist_member_count(v_row.workspace_id, v_row.id, false),
    'doneCount', private.checklist_member_count(v_row.workspace_id, v_row.id, true),
    'createdAt', private.iso_utc(v_row.created_at), 'updatedAt', private.iso_utc(v_row.updated_at));
end;
$$;

create or replace function workspace_api.create_checklist_item(
  p_checklist_id uuid, p_input jsonb, p_request_hash text, p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_list public.checklists;
  v_title text;
  v_desc text;
  v_status text := 'todo';
  v_priority text := 'normal';
  v_due timestamptz;
  v_entities jsonb := '[]'::jsonb;
  v_sort bigint;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result uuid;
  v_row public.checklist_items;
begin
  select * into v_list from public.checklists c where c.id = p_checklist_id for update;
  if v_list.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_list.workspace_id);
  if v_list.status = 'archived' then raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['title', 'description', 'status', 'priority', 'dueAt', 'entities']) then
    raise exception 'unexpected checklist item input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
  if v_title = '' then raise exception 'task title is required' using errcode = 'SY005', detail = 'title_required'; end if;
  v_desc := coalesce(private.require_string(p_input, 'description', 10000), '');
  if p_input ? 'status' and jsonb_typeof(p_input->'status') <> 'null' then
    v_status := private.require_string(p_input, 'status', 16);
    if v_status is null or v_status not in ('todo', 'in_progress', 'done') then raise exception 'unsupported task status' using errcode = 'SY006', detail = 'invalid_status'; end if;
  end if;
  if p_input ? 'priority' and jsonb_typeof(p_input->'priority') <> 'null' then
    v_priority := private.require_string(p_input, 'priority', 16);
    if v_priority is null or v_priority not in ('low', 'normal', 'high') then raise exception 'unsupported task priority' using errcode = 'SY006', detail = 'invalid_priority'; end if;
  end if;
  if p_input ? 'dueAt' and jsonb_typeof(p_input->'dueAt') <> 'null' then
    v_due := (private.require_string(p_input, 'dueAt', 40))::timestamptz;
  end if;
  if p_input ? 'entities' then
    v_entities := coalesce(p_input->'entities', '[]'::jsonb);
    if jsonb_typeof(v_entities) = 'null' then v_entities := '[]'::jsonb; end if;
    perform private.assert_entity_refs(v_list.workspace_id, v_entities, 24);
  end if;

  select r.outcome, r.result_id into v_outcome, v_result
    from private.begin_idempotent(v_list.workspace_id, v_uid, 'create:checklist-item', p_idempotency_key, p_request_hash, 'checklist_items', v_new_id) r;
  if v_outcome = 'replay' then
    select * into v_row from public.checklist_items i where i.workspace_id = v_list.workspace_id and i.id = v_result;
    if v_row.id is null then raise exception 'the idempotent result no longer exists' using errcode = 'SY004', detail = 'idempotent_result_missing'; end if;
  else
    select coalesce(max(i.sort_order) + 1, 1) into v_sort
      from public.checklist_items i where i.workspace_id = v_list.workspace_id and i.checklist_id = v_list.id;
    insert into public.checklist_items (id, workspace_id, checklist_id, created_by, title, description, status, priority, due_at, sort_order, completed_at)
    values (v_result, v_list.workspace_id, v_list.id, v_uid, v_title, v_desc, v_status, v_priority, v_due, v_sort,
            case when v_status = 'done' then pg_catalog.now() else null end)
    returning * into v_row;
    perform private.replace_item_entities(v_list.workspace_id, v_result, v_entities);
    perform private.activity_record(v_list.workspace_id, v_uid, 'checklist_item', v_result, 'task.created',
      jsonb_build_object('checklistId', v_list.id, 'status', v_status, 'priority', v_priority));
  end if;
  return private.checklist_item_dto(v_row);
end;
$$;

create or replace function workspace_api.update_checklist_item(p_item_id uuid, p_expected_version integer, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.checklist_items;
  v_title text;
  v_desc text;
  v_status text;
  v_priority text;
  v_due timestamptz;
  v_entities jsonb;
  v_has_title boolean := p_input ? 'title';
  v_has_desc boolean := p_input ? 'description';
  v_has_status boolean := p_input ? 'status';
  v_has_priority boolean := p_input ? 'priority';
  v_has_due boolean := p_input ? 'dueAt';
  v_has_entities boolean := p_input ? 'entities';
  v_changed boolean := false;
  v_event text := 'task.updated';
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['expectedVersion', 'title', 'description', 'status', 'priority', 'dueAt', 'entities']) then
    raise exception 'unexpected checklist item input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  if p_expected_version is null or p_expected_version < 1 or not (p_input ? 'expectedVersion')
     or jsonb_typeof(p_input->'expectedVersion') <> 'number'
     or (p_input->>'expectedVersion')::integer <> p_expected_version then
    raise exception 'expectedVersion must match the request body' using errcode = 'SY006', detail = 'expected_version_mismatch';
  end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id for update;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'task was modified' using errcode = 'SY004', detail = 'stale_version'; end if;

  if v_has_title then
    v_title := btrim(coalesce(private.require_string(p_input, 'title', 160), ''));
    if v_title = '' then raise exception 'task title is required' using errcode = 'SY005', detail = 'title_required'; end if;
  end if;
  if v_has_desc then v_desc := coalesce(private.require_string(p_input, 'description', 10000), ''); end if;
  if v_has_status then
    v_status := private.require_string(p_input, 'status', 16);
    if v_status is null or v_status not in ('todo', 'in_progress', 'done') then raise exception 'unsupported task status' using errcode = 'SY006', detail = 'invalid_status'; end if;
  end if;
  if v_has_priority then
    v_priority := private.require_string(p_input, 'priority', 16);
    if v_priority is null or v_priority not in ('low', 'normal', 'high') then raise exception 'unsupported task priority' using errcode = 'SY006', detail = 'invalid_priority'; end if;
  end if;
  if v_has_due then
    if jsonb_typeof(p_input->'dueAt') <> 'null' then v_due := (private.require_string(p_input, 'dueAt', 40))::timestamptz; end if;
  end if;
  if v_has_entities then
    v_entities := coalesce(p_input->'entities', '[]'::jsonb);
    if jsonb_typeof(v_entities) = 'null' then v_entities := '[]'::jsonb; end if;
    perform private.assert_entity_refs(v_row.workspace_id, v_entities, 24);
  end if;

  v_changed :=
    (v_has_title and v_title <> v_row.title)
    or (v_has_desc and v_desc <> v_row.description)
    or (v_has_status and v_status <> v_row.status)
    or (v_has_priority and v_priority <> v_row.priority)
    or (v_has_due and v_due is distinct from v_row.due_at)
    or v_has_entities;
  if not v_changed then
    -- Idempotent no-op (e.g. repeated completion with the current version).
    return private.checklist_item_dto(v_row);
  end if;

  if v_has_status and v_row.status <> 'done' and v_status = 'done' then
    v_event := 'task.completed';
  elsif v_has_status and v_row.status = 'done' and v_status <> 'done' then
    v_event := 'task.reopened';
  end if;

  update public.checklist_items i
     set title = case when v_has_title then v_title else i.title end,
         description = case when v_has_desc then v_desc else i.description end,
         status = case when v_has_status then v_status else i.status end,
         priority = case when v_has_priority then v_priority else i.priority end,
         due_at = case when v_has_due then v_due else i.due_at end,
         completed_at = case
           when (case when v_has_status then v_status else i.status end) = 'done'
             then coalesce(i.completed_at, pg_catalog.now())
           else null end,
         version = i.version + 1, updated_at = pg_catalog.now()
   where i.workspace_id = v_row.workspace_id and i.id = v_row.id
  returning * into v_row;

  if v_has_entities then
    perform private.replace_item_entities(v_row.workspace_id, v_row.id, v_entities);
  end if;
  perform private.activity_record(v_row.workspace_id, v_uid, 'checklist_item', v_row.id, v_event,
    jsonb_build_object('checklistId', v_row.checklist_id, 'status', v_row.status, 'priority', v_row.priority));
  return private.checklist_item_dto(v_row);
end;
$$;

create or replace function workspace_api.archive_checklist_item(p_item_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.checklist_items;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id for update;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'task was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_row.archived_at is not null then return private.checklist_item_dto(v_row); end if;
  update public.checklist_items i
     set archived_at = pg_catalog.now(), version = i.version + 1, updated_at = pg_catalog.now()
   where i.workspace_id = v_row.workspace_id and i.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'checklist_item', v_row.id, 'task.archived',
    jsonb_build_object('checklistId', v_row.checklist_id));
  return private.checklist_item_dto(v_row);
end;
$$;

create or replace function workspace_api.reorder_checklist_items(p_checklist_id uuid, p_expected_version integer, p_item_ids jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_list public.checklists;
  v_ids uuid[];
  v_active uuid[];
  v_items jsonb;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  if p_item_ids is null or jsonb_typeof(p_item_ids) <> 'array' or jsonb_array_length(p_item_ids) = 0 then
    raise exception 'itemIds must be a non-empty array' using errcode = 'SY006', detail = 'invalid_item_ids';
  end if;
  if exists (select 1 from jsonb_array_elements(p_item_ids) e where jsonb_typeof(e.value) <> 'string') then
    raise exception 'itemIds must be UUID strings' using errcode = 'SY006', detail = 'invalid_item_ids';
  end if;
  select array_agg((e.value #>> '{}')::uuid order by e.ordinality) into v_ids
    from jsonb_array_elements(p_item_ids) with ordinality as e(value, ordinality);
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    raise exception 'itemIds must not contain duplicates' using errcode = 'SY005', detail = 'duplicate_item_ids';
  end if;

  select * into v_list from public.checklists c where c.id = p_checklist_id for update;
  if v_list.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_list.workspace_id);
  if v_list.version <> p_expected_version then raise exception 'checklist was modified' using errcode = 'SY004', detail = 'stale_version'; end if;

  select coalesce(array_agg(i.id order by i.sort_order, i.id), array[]::uuid[]) into v_active
    from public.checklist_items i
   where i.workspace_id = v_list.workspace_id and i.checklist_id = v_list.id and i.archived_at is null;
  if (select count(*) from unnest(v_ids) x where x = any(v_active)) <> cardinality(v_ids)
     or cardinality(v_ids) <> cardinality(v_active) then
    raise exception 'itemIds must match the active checklist items'
      using errcode = 'SY005', detail = 'invalid_reorder_items';
  end if;

  update public.checklist_items i
     set sort_order = o.ordinality,
         version = i.version + 1,
         updated_at = pg_catalog.now()
    from jsonb_array_elements(p_item_ids) with ordinality as o(value, ordinality)
   where i.workspace_id = v_list.workspace_id and i.id = (o.value #>> '{}')::uuid;

  update public.checklists c
     set version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_list.workspace_id and c.id = v_list.id
  returning * into v_list;

  perform private.activity_record(v_list.workspace_id, v_uid, 'checklist', v_list.id, 'checklist.reordered',
    jsonb_build_object('itemCount', cardinality(v_ids)));

  select coalesce(jsonb_agg(private.checklist_item_dto(i) order by i.sort_order, i.id), '[]'::jsonb)
    into v_items
    from public.checklist_items i
   where i.workspace_id = v_list.workspace_id and i.checklist_id = v_list.id and i.archived_at is null;
  return jsonb_build_object('id', v_list.id, 'title', v_list.title, 'description', v_list.description,
    'status', v_list.status, 'version', v_list.version, 'items', v_items,
    'createdAt', private.iso_utc(v_list.created_at), 'updatedAt', private.iso_utc(v_list.updated_at));
end;
$$;

-- Collection RPCs -------------------------------------------------------------

create or replace function workspace_api.create_collection(
  p_workspace_id uuid, p_input jsonb, p_request_hash text, p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_desc text;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result uuid;
  v_row public.collections;
begin
  perform private.require_workspace_member(p_workspace_id);
  if not private.jsonb_keys_are(p_input, array['name', 'description']) then
    raise exception 'unexpected collection input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  v_name := btrim(coalesce(private.require_string(p_input, 'name', 160), ''));
  if v_name = '' then raise exception 'collection name is required' using errcode = 'SY005', detail = 'name_required'; end if;
  v_desc := coalesce(private.require_string(p_input, 'description', 10000), '');
  select r.outcome, r.result_id into v_outcome, v_result
    from private.begin_idempotent(p_workspace_id, v_uid, 'create:collection', p_idempotency_key, p_request_hash, 'collections', v_new_id) r;
  if v_outcome = 'replay' then
    select * into v_row from public.collections c where c.workspace_id = p_workspace_id and c.id = v_result;
    if v_row.id is null then raise exception 'the idempotent result no longer exists' using errcode = 'SY004', detail = 'idempotent_result_missing'; end if;
  else
    insert into public.collections (id, workspace_id, created_by, name, description)
    values (v_result, p_workspace_id, v_uid, v_name, v_desc) returning * into v_row;
    perform private.activity_record(p_workspace_id, v_uid, 'collection', v_result, 'collection.created', '{}'::jsonb);
  end if;
  return private.collection_dto(v_row);
end;
$$;

create or replace function workspace_api.get_collection(p_collection_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.collections;
begin
  select * into v_row from public.collections c where c.id = p_collection_id;
  if v_row.id is null then raise exception 'collection not found' using errcode = 'SY003', detail = 'collection_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  return private.collection_dto(v_row);
end;
$$;

create or replace function workspace_api.list_collections(p_workspace_id uuid, p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query jsonb := coalesce(p_query, '{}'::jsonb);
  v_status text := 'active';
  v_limit integer := 50;
  v_offset integer := 0;
  v_total integer;
  v_items jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);
  if jsonb_typeof(v_query) <> 'object' or not private.jsonb_keys_are(v_query, array['status', 'limit', 'offset']) then
    raise exception 'unexpected collection query field' using errcode = 'SY006', detail = 'unexpected_query_field';
  end if;
  if v_query ? 'status' and jsonb_typeof(v_query->'status') <> 'null' then v_status := private.require_string(v_query, 'status', 16); end if;
  if v_status is null or v_status not in ('active', 'archived', 'all') then
    raise exception 'invalid status filter' using errcode = 'SY006', detail = 'invalid_status';
  end if;
  if v_query ? 'limit' and jsonb_typeof(v_query->'limit') = 'number' then v_limit := (v_query->>'limit')::integer; end if;
  if v_query ? 'offset' and jsonb_typeof(v_query->'offset') = 'number' then v_offset := (v_query->>'offset')::integer; end if;
  if v_limit is null or v_limit < 1 or v_limit > 100 then raise exception 'limit must be between 1 and 100' using errcode = 'SY006', detail = 'invalid_limit'; end if;
  if v_offset is null or v_offset < 0 then raise exception 'offset must be zero or greater' using errcode = 'SY006', detail = 'invalid_offset'; end if;

  with filtered as (
    select c.* from public.collections c where c.workspace_id = p_workspace_id and (v_status = 'all' or c.status = v_status)
  )
  select (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'description', x.description, 'status', x.status, 'version', x.version,
        'memberCount', (select count(*)::integer from public.collection_observations co where co.collection_id = x.id)
                      + (select count(*)::integer from public.collection_connections cc where cc.collection_id = x.id),
        'createdAt', private.iso_utc(x.created_at), 'updatedAt', private.iso_utc(x.updated_at)
      ) order by x.updated_at desc, x.id)
      from (select * from filtered order by updated_at desc, id limit v_limit offset v_offset) x), '[]'::jsonb)
  into v_total, v_items;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;

create or replace function workspace_api.update_collection(p_collection_id uuid, p_expected_version integer, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.collections;
  v_has_name boolean := p_input ? 'name';
  v_has_desc boolean := p_input ? 'description';
  v_has_status boolean := p_input ? 'status';
  v_name text;
  v_desc text;
  v_status text;
begin
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['expectedVersion', 'name', 'description', 'status']) then
    raise exception 'unexpected collection input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  if p_expected_version is null or p_expected_version < 1 or not (p_input ? 'expectedVersion')
     or jsonb_typeof(p_input->'expectedVersion') <> 'number'
     or (p_input->>'expectedVersion')::integer <> p_expected_version then
    raise exception 'expectedVersion must match the request body' using errcode = 'SY006', detail = 'expected_version_mismatch';
  end if;
  select * into v_row from public.collections c where c.id = p_collection_id for update;
  if v_row.id is null then raise exception 'collection not found' using errcode = 'SY003', detail = 'collection_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'collection was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_has_name then
    v_name := btrim(coalesce(private.require_string(p_input, 'name', 160), ''));
    if v_name = '' then raise exception 'collection name is required' using errcode = 'SY005', detail = 'name_required'; end if;
  end if;
  if v_has_desc then v_desc := coalesce(private.require_string(p_input, 'description', 10000), ''); end if;
  if v_has_status then
    v_status := private.require_string(p_input, 'status', 16);
    if v_status is null or v_status not in ('active', 'archived') then raise exception 'unsupported collection status' using errcode = 'SY006', detail = 'invalid_status'; end if;
  end if;
  update public.collections c
     set name = case when v_has_name then v_name else c.name end,
         description = case when v_has_desc then v_desc else c.description end,
         status = case when v_has_status then v_status else c.status end,
         version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_row.workspace_id and c.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'collection', v_row.id, 'collection.updated', '{}'::jsonb);
  return private.collection_dto(v_row);
end;
$$;

create or replace function workspace_api.set_collection_members(p_collection_id uuid, p_expected_version integer, p_members jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.collections;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.collections c where c.id = p_collection_id for update;
  if v_row.id is null then raise exception 'collection not found' using errcode = 'SY003', detail = 'collection_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'collection was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if p_members is null or jsonb_typeof(p_members) <> 'array' then
    raise exception 'members must be an array' using errcode = 'SY006', detail = 'invalid_entity_refs';
  end if;
  perform private.assert_entity_refs(v_row.workspace_id, p_members, 200);
  perform private.replace_collection_members(v_row.workspace_id, v_row.id, p_members);
  update public.collections c set version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_row.workspace_id and c.id = v_row.id returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'collection', v_row.id, 'collection.members_changed',
    jsonb_build_object('memberCount', jsonb_array_length(p_members)));
  return private.collection_dto(v_row);
end;
$$;

create or replace function workspace_api.archive_collection(p_collection_id uuid, p_expected_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.collections;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.collections c where c.id = p_collection_id for update;
  if v_row.id is null then raise exception 'collection not found' using errcode = 'SY003', detail = 'collection_not_found'; end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.version <> p_expected_version then raise exception 'collection was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_row.status = 'archived' then return private.collection_dto(v_row); end if;
  update public.collections c set status = 'archived', version = c.version + 1, updated_at = pg_catalog.now()
   where c.workspace_id = v_row.workspace_id and c.id = v_row.id returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'collection', v_row.id, 'collection.archived', '{}'::jsonb);
  return private.collection_dto(v_row);
end;
$$;

-- Grants ---------------------------------------------------------------------

revoke all on function private.checklist_item_entities(uuid, uuid) from public, anon, authenticated;
revoke all on function private.checklist_item_dto(public.checklist_items) from public, anon, authenticated;
revoke all on function private.replace_item_entities(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.checklist_member_count(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function private.replace_collection_members(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function private.collection_dto(public.collections) from public, anon, authenticated;

revoke all on function workspace_api.create_checklist(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.list_checklists(uuid, jsonb) from public, anon;
revoke all on function workspace_api.get_checklist(uuid) from public, anon;
revoke all on function workspace_api.update_checklist(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_checklist(uuid, integer) from public, anon;
revoke all on function workspace_api.create_checklist_item(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.update_checklist_item(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_checklist_item(uuid, integer) from public, anon;
revoke all on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.create_collection(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.get_collection(uuid) from public, anon;
revoke all on function workspace_api.list_collections(uuid, jsonb) from public, anon;
revoke all on function workspace_api.update_collection(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.set_collection_members(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_collection(uuid, integer) from public, anon;

grant execute on function workspace_api.create_checklist(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.list_checklists(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.get_checklist(uuid) to authenticated, service_role;
grant execute on function workspace_api.update_checklist(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_checklist(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.create_checklist_item(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.update_checklist_item(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_checklist_item(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.create_collection(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.get_collection(uuid) to authenticated, service_role;
grant execute on function workspace_api.list_collections(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.update_collection(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.set_collection_members(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_collection(uuid, integer) to authenticated, service_role;

commit;










