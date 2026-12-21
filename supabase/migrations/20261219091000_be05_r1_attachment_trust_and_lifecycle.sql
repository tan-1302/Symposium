-- =============================================================================
-- Symposium BE-05-R1 / attachment validation trust boundary, cleanup trust
-- boundary, creator-scoped attachment reads, research-entry parent cleanup and
-- checklist archival locking. Forward-only migration 018 (001..017 untouched).
-- -----------------------------------------------------------------------------
-- 1. `workspace_api.finalize_attachment` becomes service_role-only and takes an
--    explicit verified actor id bound to the intent owner inside the
--    authoritative transaction. The user-facing Next server performs preflight
--    authorization with the user JWT, downloads and validates the object with
--    the server Storage credential, then calls this RPC with the service-role
--    client. Authenticated callers can no longer supply fabricated validation
--    flags or mark attachments ready.
-- 2. `workspace_api.complete_attachment_cleanup` becomes service_role-only with
--    an explicit verified actor; retry/idempotency semantics are preserved.
-- 3. Attachment reads/listings are creator-scoped (matching the shared
--    AttachmentRepository contract).
-- 4. Deleting a research entry enqueues durable cleanup for its attachments
--    (`reason = 'parent_deleted'`).
-- 5. Checklist item mutations/archival/reorder lock the parent checklist and
--    reject mutations on archived checklists.
-- =============================================================================

begin;

-- Cleanup reason vocabulary ----------------------------------------------------

alter table private.attachment_cleanup drop constraint attachment_cleanup_reason_check;
alter table private.attachment_cleanup add constraint attachment_cleanup_reason_check
  check (reason in ('removed', 'expired_intent', 'failed_upload', 'parent_deleted'));

-- Finalization trust boundary (service_role only, verified actor binding) -----

drop function if exists workspace_api.finalize_attachment(uuid, bigint, boolean, text);

create or replace function workspace_api.finalize_attachment(
  p_attachment_id uuid,
  p_actor_id uuid,
  p_actual_bytes bigint,
  p_mime_ok boolean,
  p_checksum text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row private.attachments;
  v_checksum text;
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;

  select * into v_row from private.attachments a where a.id = p_attachment_id for update;
  if v_row.id is null then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  -- The verified actor passed by the trusted server must be the intent owner and
  -- still a member of the workspace that owns the intent.
  if v_row.owner_id <> p_actor_id
     or not exists (
       select 1 from private.workspace_members m
        where m.workspace_id = v_row.workspace_id and m.user_id = p_actor_id
     ) then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  if not private.attachment_parent_ok(v_row.workspace_id, v_row.parent_type, v_row.parent_id) then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  if v_row.upload_state = 'ready' then
    return private.attachment_dto(v_row);
  end if;
  if v_row.upload_state = 'deleting' then
    raise exception 'attachment upload was removed before finalization completed'
      using errcode = 'SY003', detail = 'attachment_removed';
  end if;
  if v_row.upload_state = 'failed' then
    raise exception 'this attachment upload already failed' using errcode = 'SY005', detail = 'upload_failed';
  end if;
  if v_row.upload_state <> 'pending' then
    raise exception 'attachment is not in a finalizable state' using errcode = 'SY004', detail = 'invalid_state';
  end if;
  if v_row.expires_at < pg_catalog.now() then
    raise exception 'the attachment upload intent has expired' using errcode = 'SY004', detail = 'attachment_intent_expired';
  end if;
  if p_actual_bytes is null or p_actual_bytes <> v_row.bytes then
    raise exception 'the uploaded file size did not match the declared size' using errcode = 'SY005', detail = 'size_mismatch';
  end if;
  if p_mime_ok is not true then
    raise exception 'the uploaded bytes do not match the declared safe file type' using errcode = 'SY005', detail = 'signature_mismatch';
  end if;
  v_checksum := nullif(btrim(coalesce(p_checksum, '')), '');
  if v_checksum is not null and (char_length(v_checksum) > 128 or v_checksum !~ '^[A-Za-z0-9:._-]+$') then
    raise exception 'invalid attachment checksum' using errcode = 'SY006', detail = 'invalid_checksum';
  end if;

  update private.attachments a
     set upload_state = 'ready', verified_bytes = p_actual_bytes, verified_mime = a.mime,
         checksum = v_checksum, updated_at = pg_catalog.now()
   where a.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_row.workspace_id, p_actor_id, 'attachment', v_row.id, 'attachment.finalized',
    jsonb_build_object('mime', v_row.mime, 'bytes', v_row.bytes));
  return private.attachment_dto(v_row);
end;
$$;

revoke all on function workspace_api.finalize_attachment(uuid, uuid, bigint, boolean, text)
  from public, anon, authenticated;
grant execute on function workspace_api.finalize_attachment(uuid, uuid, bigint, boolean, text)
  to service_role;

-- Cleanup completion trust boundary (service_role only, verified actor) --------

drop function if exists workspace_api.complete_attachment_cleanup(uuid, boolean, text);

create or replace function workspace_api.complete_attachment_cleanup(
  p_cleanup_id uuid,
  p_actor_id uuid,
  p_succeeded boolean,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row private.attachment_cleanup;
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  select * into v_row from private.attachment_cleanup c where c.id = p_cleanup_id for update;
  if v_row.id is null then
    raise exception 'cleanup entry not found' using errcode = 'SY003', detail = 'cleanup_not_found';
  end if;
  if not exists (
    select 1 from private.workspace_members m
     where m.workspace_id = v_row.workspace_id and m.user_id = p_actor_id
  ) then
    raise exception 'cleanup entry not found' using errcode = 'SY003', detail = 'cleanup_not_found';
  end if;
  if v_row.state = 'complete' then
    return jsonb_build_object('id', v_row.id, 'state', 'complete', 'attempts', v_row.attempts);
  end if;
  if p_succeeded is true then
    delete from private.attachments a where a.workspace_id = v_row.workspace_id and a.id = v_row.attachment_id;
    update private.attachment_cleanup c
       set state = 'complete', attempts = c.attempts + 1, last_error = null, updated_at = pg_catalog.now()
     where c.id = v_row.id returning * into v_row;
    perform private.activity_record(v_row.workspace_id, p_actor_id, 'attachment', v_row.attachment_id, 'attachment.purged',
      jsonb_build_object('reason', v_row.reason));
  else
    update private.attachment_cleanup c
       set attempts = c.attempts + 1, last_error = left(coalesce(p_error, ''), 200), updated_at = pg_catalog.now()
     where c.id = v_row.id returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'state', v_row.state, 'attempts', v_row.attempts);
end;
$$;

revoke all on function workspace_api.complete_attachment_cleanup(uuid, uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function workspace_api.complete_attachment_cleanup(uuid, uuid, boolean, text)
  to service_role;

-- Creator-scoped attachment reads/listings (shared AttachmentRepository rule) --

create or replace function workspace_api.list_attachments(p_parent jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parent record;
  v_items jsonb;
begin
  select * into v_parent from private.resolve_attachment_parent(p_parent);
  perform private.require_workspace_member(v_parent.workspace_id);
  select coalesce(jsonb_agg(private.attachment_dto(a) order by a.updated_at desc, a.id), '[]'::jsonb)
    into v_items
    from private.attachments a
   where a.workspace_id = v_parent.workspace_id
     and a.parent_type = v_parent.parent_type
     and a.parent_id = v_parent.parent_id
     and a.owner_id = auth.uid()
     and a.upload_state <> 'deleting';
  return v_items;
end;
$$;

create or replace function workspace_api.get_attachment_content(p_attachment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row private.attachments;
begin
  select * into v_row from private.attachments a where a.id = p_attachment_id;
  if v_row.id is null or v_row.upload_state <> 'ready' or v_row.owner_id <> auth.uid() then
    raise exception 'attachment content is not available for reading' using errcode = 'SY003', detail = 'attachment_content_unavailable';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if not private.attachment_parent_ok(v_row.workspace_id, v_row.parent_type, v_row.parent_id) then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;
  return jsonb_build_object(
    'attachment', private.attachment_dto(v_row),
    'bucket', 'attachments',
    'storagePath', v_row.storage_path,
    'mime', v_row.mime,
    'bytes', v_row.bytes
  );
end;
$$;

-- Orphan cleanup when a research entry (attachment parent) is deleted ----------

create or replace function private.attachment_parent_cleanup_on_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.attachments a
     set upload_state = 'deleting', updated_at = pg_catalog.now()
   where a.workspace_id = old.workspace_id
     and a.parent_type = 'research_entry'
     and a.parent_id = old.id
     and a.upload_state <> 'deleting';
  insert into private.attachment_cleanup (workspace_id, attachment_id, storage_path, reason)
  select a.workspace_id, a.id, a.storage_path, 'parent_deleted'
    from private.attachments a
   where a.workspace_id = old.workspace_id
     and a.parent_type = 'research_entry'
     and a.parent_id = old.id
     and a.upload_state = 'deleting'
  on conflict (attachment_id) do nothing;
  return old;
end;
$$;

revoke all on function private.attachment_parent_cleanup_on_delete() from public, anon, authenticated;

drop trigger if exists research_entries_attachment_cleanup on public.research_entries;
create trigger research_entries_attachment_cleanup
  before delete on public.research_entries
  for each row execute function private.attachment_parent_cleanup_on_delete();

-- Checklist item mutations: lock parent checklist, reject archived checklists ---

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
  -- Lock the parent checklist first (same order as reorder) so item mutations
  -- serialise against reorder/archival and cannot target archived checklists.
  select * into v_list from public.checklists c where c.id = v_row.checklist_id for update;
  if v_list.id is null then raise exception 'checklist not found' using errcode = 'SY003', detail = 'checklist_not_found'; end if;
  perform private.require_workspace_member(v_list.workspace_id);
  if v_list.status = 'archived' then
    raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived';
  end if;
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
  perform private.activity_record(v_list.workspace_id, v_uid, 'checklist_item', v_row.id, v_event,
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
  if v_list.status = 'archived' then
    raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived';
  end if;
  select * into v_row from public.checklist_items i where i.id = p_item_id for update;
  if v_row.id is null then raise exception 'task not found' using errcode = 'SY003', detail = 'task_not_found'; end if;
  if v_row.version <> p_expected_version then raise exception 'task was modified' using errcode = 'SY004', detail = 'stale_version'; end if;
  if v_row.archived_at is not null then return private.checklist_item_dto(v_row); end if;
  update public.checklist_items i
     set archived_at = pg_catalog.now(), version = i.version + 1, updated_at = pg_catalog.now()
   where i.workspace_id = v_row.workspace_id and i.id = v_row.id
  returning * into v_row;
  perform private.activity_record(v_list.workspace_id, v_uid, 'checklist_item', v_row.id, 'task.archived',
    jsonb_build_object('checklistId', v_row.checklist_id));
  return private.checklist_item_dto(v_row);
end;
$$;

-- Reorder: also reject archived checklists (lock order unchanged: checklist first).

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
  if v_list.status = 'archived' then
    raise exception 'checklist is archived' using errcode = 'SY005', detail = 'checklist_archived';
  end if;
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

-- Re-assert grants preserved by CREATE OR REPLACE -----------------------------

revoke all on function workspace_api.list_attachments(jsonb) from public, anon;
revoke all on function workspace_api.get_attachment_content(uuid) from public, anon;
revoke all on function workspace_api.update_checklist_item(uuid, integer, jsonb) from public, anon;
revoke all on function workspace_api.archive_checklist_item(uuid, integer) from public, anon;
revoke all on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) from public, anon;

grant execute on function workspace_api.list_attachments(jsonb) to authenticated, service_role;
grant execute on function workspace_api.get_attachment_content(uuid) to authenticated, service_role;
grant execute on function workspace_api.update_checklist_item(uuid, integer, jsonb) to authenticated, service_role;
grant execute on function workspace_api.archive_checklist_item(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.reorder_checklist_items(uuid, integer, jsonb) to authenticated, service_role;

commit;




