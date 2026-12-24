-- =============================================================================
-- Symposium BE-07 / authoritative dataset revisions and checklist backlinks.
-- Forward-only migration 021 (001..020 untouched).
-- =============================================================================

begin;

-- Authoritative dataset revisions scoped by workspace + dataset --------------

create table public.workspace_dataset_revisions (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  dataset text not null check (dataset in ('notes', 'checklists', 'collections')),
  revision bigint not null default 0 check (revision >= 0),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (workspace_id, dataset)
);

alter table public.workspace_dataset_revisions enable row level security;

-- No direct client policies or privileges: revisions are readable/writable only
-- through narrow workspace_api security-definer RPCs.
revoke all on public.workspace_dataset_revisions from anon;
revoke all on public.workspace_dataset_revisions from authenticated;
revoke all on public.workspace_dataset_revisions from public;
grant all on public.workspace_dataset_revisions to service_role;

-- Initialise existing populated workspaces without mutating any data rows.
insert into public.workspace_dataset_revisions (workspace_id, dataset, revision, updated_at)
select w.id, d.dataset, 0, pg_catalog.now()
from public.workspaces w
cross join (values ('notes'), ('checklists'), ('collections')) as d(dataset)
on conflict (workspace_id, dataset) do nothing;

create or replace function private.bump_dataset_revision(
  p_workspace_id uuid,
  p_dataset text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision bigint;
begin
  if p_dataset not in ('notes', 'checklists', 'collections') then
    raise exception 'unsupported dataset revision' using errcode = 'SY006', detail = 'invalid_dataset';
  end if;

  insert into public.workspace_dataset_revisions (workspace_id, dataset, revision, updated_at)
  values (p_workspace_id, p_dataset, 1, pg_catalog.now())
  on conflict (workspace_id, dataset) do update
  set revision = public.workspace_dataset_revisions.revision + 1,
      updated_at = pg_catalog.now()
  returning revision into v_revision;

  return v_revision;
end;
$$;

revoke all on function private.bump_dataset_revision(uuid, text) from public, anon, authenticated;
grant execute on function private.bump_dataset_revision(uuid, text) to service_role;

-- Authorised revision read for the calling workspace only ---------------------

create or replace function private.dataset_revision(
  p_workspace_id uuid,
  p_dataset text
)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_revision bigint := 0;
begin
  perform private.require_workspace_member(p_workspace_id);
  select revision into v_revision
    from public.workspace_dataset_revisions r
   where r.workspace_id = p_workspace_id and r.dataset = p_dataset;
  if not found then
    v_revision := 0;
  end if;
  return v_revision;
end;
$$;

revoke all on function private.dataset_revision(uuid, text) from public, anon, authenticated;
grant execute on function private.dataset_revision(uuid, text) to service_role;

-- Narrow workspace_api read wrapper (the only client-reachable revision read).

create or replace function workspace_api.get_dataset_revision(
  p_workspace_id uuid,
  p_dataset text
)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select private.dataset_revision(p_workspace_id, p_dataset);
$$;

revoke all on function workspace_api.get_dataset_revision(uuid, text) from public, anon;
grant execute on function workspace_api.get_dataset_revision(uuid, text) to authenticated, service_role;

-- Notes list: revision read in the same statement snapshot as items/total -----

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
  v_revision bigint;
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
  ),
  items as (
    select f.id, f.title, f.tags, f.status, f.version, f.created_at, f.updated_at, f.plain_text,
           coalesce((
             select coalesce(jsonb_agg(jsonb_build_object('type', t.type, 'id', t.id) order by t.type, t.id), '[]'::jsonb)
               from (
                 select 'observation' as type, o.observation_id as id
                   from public.note_observations o
                  where o.workspace_id = f.workspace_id and o.note_id = f.id
                 union all
                 select 'connection' as type, c.connection_id
                   from public.note_connections c
                  where c.workspace_id = f.workspace_id and c.note_id = f.id
               ) t
           ), '[]'::jsonb) as entities
      from filtered f
     order by f.updated_at desc, f.id
     limit v_limit offset v_offset
  )
  select
    (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
            'id', i.id, 'title', i.title, 'tags', to_jsonb(i.tags), 'status', i.status,
            'version', i.version, 'entities', i.entities,
            'createdAt', private.iso_utc(i.created_at), 'updatedAt', private.iso_utc(i.updated_at),
            'plainTextPreview', left(i.plain_text, 200)
          ) order by i.updated_at desc, i.id)
          from items i), '[]'::jsonb),
    coalesce((select revision from public.workspace_dataset_revisions r
              where r.workspace_id = p_workspace_id and r.dataset = 'notes'), 0::bigint)
  into v_total, v_items, v_revision;
  return jsonb_build_object('items', v_items, 'total', v_total, 'revision', v_revision);
end;
$$;

-- Note mutations: bump notes revision atomically with data writes -------------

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
    perform private.bump_dataset_revision(p_workspace_id, 'notes');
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'notes');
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'notes');
  return private.note_dto(v_row);
end;
$$;

-- Checklist mutations: bump checklists revision atomically with data writes ---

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
    perform private.bump_dataset_revision(p_workspace_id, 'checklists');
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
  v_revision bigint;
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
  ),
  items as (
    select c.id, c.title, c.description, c.status, c.version, c.created_at, c.updated_at,
           (select count(*)::integer from public.checklist_items i
             where i.workspace_id = c.workspace_id and i.checklist_id = c.id and i.archived_at is null) as itemCount,
           (select count(*)::integer from public.checklist_items i
             where i.workspace_id = c.workspace_id and i.checklist_id = c.id and i.archived_at is null and i.status = 'done') as doneCount
      from filtered c
     order by c.updated_at desc, c.id
     limit v_limit offset v_offset
  )
  select
    (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'title', x.title, 'description', x.description, 'status', x.status,
        'version', x.version,
        'itemCount', x.itemCount,
        'doneCount', x.doneCount,
        'createdAt', private.iso_utc(x.created_at), 'updatedAt', private.iso_utc(x.updated_at)
      ) order by x.updated_at desc, x.id)
      from items x), '[]'::jsonb),
    coalesce((select revision from public.workspace_dataset_revisions r
              where r.workspace_id = p_workspace_id and r.dataset = 'checklists'), 0::bigint)
  into v_total, v_items, v_revision;
  return jsonb_build_object('items', v_items, 'total', v_total, 'revision', v_revision);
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'checklists');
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'checklists');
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
    perform private.bump_dataset_revision(v_list.workspace_id, 'checklists');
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
  v_list public.checklists;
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
  select * into v_row from public.checklist_items i where i.id = p_item_id;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  select * into v_list from public.checklists c where c.id = v_row.checklist_id for update;
  if v_list.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_list.workspace_id);
  if v_list.status = 'archived' then raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived'; end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id for update;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'checklists');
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
  v_list public.checklists;
begin
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  select * into v_list from public.checklists c where c.id = v_row.checklist_id for update;
  if v_list.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_list.workspace_id);
  if v_list.status = 'archived' then raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived'; end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id for update;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  if v_row.version <> p_expected_version then raise exception 'task was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_row.archived_at is not null then return private.checklist_item_dto(v_row); end if;
  update public.checklist_items i
     set archived_at = pg_catalog.now(), version = i.version + 1, updated_at = pg_catalog.now()
    where i.workspace_id = v_row.workspace_id and i.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'checklist_item', v_row.id, 'task.archived',
    jsonb_build_object('checklistId', v_row.checklist_id));
  perform private.bump_dataset_revision(v_row.workspace_id, 'checklists');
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
  if v_list.status = 'archived' then raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived'; end if;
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
  perform private.bump_dataset_revision(v_list.workspace_id, 'checklists');

  select coalesce(jsonb_agg(private.checklist_item_dto(i) order by i.sort_order, i.id), '[]'::jsonb)
    into v_items
    from public.checklist_items i
   where i.workspace_id = v_list.workspace_id and i.checklist_id = v_list.id and i.archived_at is null;
  return jsonb_build_object('id', v_list.id, 'title', v_list.title, 'description', v_list.description,
    'status', v_list.status, 'version', v_list.version, 'items', v_items,
    'createdAt', private.iso_utc(v_list.created_at), 'updatedAt', private.iso_utc(v_list.updated_at));
end;
$$;

-- Collection mutations: bump collections revision atomically with data writes --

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
    perform private.bump_dataset_revision(p_workspace_id, 'collections');
  end if;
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
  v_revision bigint;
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
  ),
  items as (
    select c.id, c.name, c.description, c.status, c.version, c.created_at, c.updated_at,
           (select count(*)::integer from public.collection_observations co where co.collection_id = c.id)
           + (select count(*)::integer from public.collection_connections cc where cc.collection_id = c.id) as memberCount
      from filtered c
     order by c.updated_at desc, c.id
     limit v_limit offset v_offset
  )
  select
    (select count(*)::integer from filtered),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'name', x.name, 'description', x.description, 'status', x.status, 'version', x.version,
        'memberCount', x.memberCount,
        'createdAt', private.iso_utc(x.created_at), 'updatedAt', private.iso_utc(x.updated_at)
      ) order by x.updated_at desc, x.id)
      from items x), '[]'::jsonb),
    coalesce((select revision from public.workspace_dataset_revisions r
              where r.workspace_id = p_workspace_id and r.dataset = 'collections'), 0::bigint)
  into v_total, v_items, v_revision;
  return jsonb_build_object('items', v_items, 'total', v_total, 'revision', v_revision);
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'collections');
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'collections');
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
  perform private.bump_dataset_revision(v_row.workspace_id, 'collections');
  return private.collection_dto(v_row);
end;
$$;

-- Entity-scoped checklist item backlinks ---------------------------------------

create or replace function workspace_api.list_checklist_item_backlinks(
  p_workspace_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := coalesce(p_limit, 50);
  v_offset integer := coalesce(p_offset, 0);
  v_total integer;
  v_items jsonb;
  v_revision bigint;
begin
  perform private.require_workspace_member(p_workspace_id);
  if p_entity_type is null or p_entity_type not in ('observation', 'connection') then
    raise exception 'invalid entity type filter' using errcode = 'SY006', detail = 'invalid_entity_filter';
  end if;
  if p_entity_id is null then
    raise exception 'entity id is required' using errcode = 'SY006', detail = 'invalid_entity_id';
  end if;
  if v_limit is null or v_limit < 1 or v_limit > 100 then
    raise exception 'limit must be between 1 and 100' using errcode = 'SY006', detail = 'invalid_limit';
  end if;
  if v_offset is null or v_offset < 0 then
    raise exception 'offset must be zero or greater' using errcode = 'SY006', detail = 'invalid_offset';
  end if;

    with items as (
      select i.id, i.checklist_id, i.title, i.description, i.status, i.priority, i.due_at, i.sort_order,
             i.completed_at, i.archived_at, i.version, i.created_at, i.updated_at, i.workspace_id
        from public.checklist_items i
       where i.workspace_id = p_workspace_id
         and i.archived_at is null
         and (
           (p_entity_type = 'observation' and exists (
             select 1 from public.checklist_item_observations co
              where co.workspace_id = i.workspace_id and co.item_id = i.id and co.observation_id = p_entity_id))
           or (p_entity_type = 'connection' and exists (
             select 1 from public.checklist_item_connections cc
              where cc.workspace_id = i.workspace_id and cc.item_id = i.id and cc.connection_id = p_entity_id))
         )
    ),
    backlinks as (
      select i.id, i.title, i.description, i.status, i.priority, i.due_at, i.sort_order,
             i.completed_at, i.archived_at, i.version, i.created_at, i.updated_at,
             c.id as checklist_id, c.title as checklist_title, c.description as checklist_description,
           c.status as checklist_status, c.version as checklist_version, c.created_at as checklist_created_at,
           c.updated_at as checklist_updated_at,
             private.checklist_item_entities(i.workspace_id, i.id) as item_entities
        from items i
        join public.checklists c
          on c.workspace_id = i.workspace_id and c.id = i.checklist_id and c.status = 'active'
    )
  select
    (select count(*)::integer from backlinks),
    coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'checklistId', x.checklist_id,
        'checklistTitle', x.checklist_title,
        'checklistDescription', x.checklist_description,
        'checklistStatus', x.checklist_status,
        'checklistVersion', x.checklist_version,
        'itemId', x.id,
        'itemTitle', x.title,
        'itemDescription', x.description,
        'itemStatus', x.status,
        'itemPriority', x.priority,
        'dueAt', private.iso_utc(x.due_at),
        'sortOrder', x.sort_order,
        'completedAt', private.iso_utc(x.completed_at),
        'archivedAt', private.iso_utc(x.archived_at),
        'itemVersion', x.version,
        'entities', x.item_entities,
        'createdAt', private.iso_utc(x.created_at),
        'updatedAt', private.iso_utc(x.updated_at)
      ) order by x.sort_order, x.id)
      from (select * from backlinks order by sort_order, id limit v_limit offset v_offset) x), '[]'::jsonb),
    coalesce((select revision from public.workspace_dataset_revisions r
              where r.workspace_id = p_workspace_id and r.dataset = 'checklists'), 0::bigint)
  into v_total, v_items, v_revision;
  return jsonb_build_object('items', v_items, 'total', v_total, 'revision', v_revision);
end;
$$;

revoke all on function workspace_api.list_checklist_item_backlinks(uuid, text, uuid, integer, integer) from public, anon;
grant execute on function workspace_api.list_checklist_item_backlinks(uuid, text, uuid, integer, integer) to authenticated, service_role;

-- Re-assert grants preserved by CREATE OR REPLACE ----------------------------

revoke all on function workspace_api.create_note(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.get_note(uuid) from public, anon;
revoke all on function workspace_api.list_notes(uuid, jsonb) from public, anon;
revoke all on function workspace_api.update_note(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_note(uuid, integer) from public, anon;
grant execute on function workspace_api.create_note(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.get_note(uuid) to authenticated, service_role;
grant execute on function workspace_api.list_notes(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.update_note(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_note(uuid, integer) to authenticated, service_role;

revoke all on function workspace_api.create_checklist(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.list_checklists(uuid, jsonb) from public, anon;
revoke all on function workspace_api.get_checklist(uuid) from public, anon;
revoke all on function workspace_api.update_checklist(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_checklist(uuid, integer) from public, anon;
revoke all on function workspace_api.create_checklist_item(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.update_checklist_item(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_checklist_item(uuid, integer) from public, anon;
revoke all on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) from public, anon;
grant execute on function workspace_api.create_checklist(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.list_checklists(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.get_checklist(uuid) to authenticated, service_role;
grant execute on function workspace_api.update_checklist(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_checklist(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.create_checklist_item(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.update_checklist_item(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_checklist_item(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) to authenticated, service_role;

revoke all on function workspace_api.create_collection(uuid, jsonb, text, text) from public, anon;
revoke all on function workspace_api.get_collection(uuid) from public, anon;
revoke all on function workspace_api.list_collections(uuid, jsonb) from public, anon;
revoke all on function workspace_api.update_collection(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.set_collection_members(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_collection(uuid, integer) from public, anon;
grant execute on function workspace_api.create_collection(uuid, jsonb, text, text) to authenticated, service_role;
grant execute on function workspace_api.get_collection(uuid) to authenticated, service_role;
grant execute on function workspace_api.list_collections(uuid, jsonb) to authenticated, service_role;
grant execute on function workspace_api.update_collection(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.set_collection_members(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_collection(uuid, integer) to authenticated, service_role;

commit;
