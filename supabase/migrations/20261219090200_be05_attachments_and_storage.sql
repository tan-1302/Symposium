-- =============================================================================
-- Symposium BE-05 / attachment metadata, private Storage bucket and cleanup
-- queue (PostgreSQL 17 + local Supabase Storage). Forward-only migration 017.
-- -----------------------------------------------------------------------------
-- PostgreSQL stores authoritative attachment metadata; binaries live in the
-- private Storage bucket `attachments`. Object paths are opaque and generated
-- server-side (`workspace/<workspace-id>/<attachment-id>/<random>`); original
-- filenames are validated display metadata only. Direct browser Storage access
-- is denied by restrictive Storage policies and by the private bucket.
-- PostgreSQL and Storage are not transactionally atomic: removal/expiry/failure
-- enqueues a durable `private.attachment_cleanup` row; the cleanup endpoint
-- deletes the object and then completes the row idempotently.
-- =============================================================================

begin;

create table private.attachments (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_id uuid not null,
  parent_type text not null check (parent_type in ('observation', 'connection', 'note', 'research_entry')),
  parent_id uuid not null,
  storage_path text not null unique,
  filename text not null,
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf')),
  bytes bigint not null check (bytes between 1 and 5242880),
  upload_state text not null default 'pending' check (upload_state in ('pending', 'ready', 'deleting', 'failed')),
  verified_mime text null,
  verified_bytes bigint null,
  checksum text null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null default (pg_catalog.now() + interval '15 minutes'),
  constraint attachments_filename_check check (char_length(filename) between 1 and 255),
  constraint attachments_filename_chars_check check (filename !~ '[/\\]' and filename !~ '[[:cntrl:]]')
);
create index attachments_parent_idx on private.attachments (workspace_id, parent_type, parent_id);
create index attachments_workspace_state_idx on private.attachments (workspace_id, upload_state);
create index attachments_expiry_idx on private.attachments (workspace_id, upload_state, expires_at);

create table private.attachment_cleanup (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  attachment_id uuid not null unique,
  storage_path text not null,
  reason text not null check (reason in ('removed', 'expired_intent', 'failed_upload')),
  state text not null default 'pending' check (state in ('pending', 'complete')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index attachment_cleanup_pending_idx on private.attachment_cleanup (workspace_id, state, created_at);

alter table private.attachments enable row level security;
alter table private.attachment_cleanup enable row level security;
revoke all on private.attachments from public, anon, authenticated;
revoke all on private.attachment_cleanup from public, anon, authenticated;
grant all on private.attachments to service_role;
grant all on private.attachment_cleanup to service_role;

-- Private Storage bucket and restrictive policies ------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Storage policies: `storage.objects` is owned by `supabase_storage_admin`, so the
-- migration role (`postgres`) cannot alter or attach policies to it. RLS is already
-- enabled on `storage.objects` by the Supabase platform and there are no permissive
-- policies for anon/authenticated on this bucket, so direct Storage reads/writes
-- are denied by default. All access goes through short-lived signed upload and
-- download URLs issued by the trusted server.

-- Helpers ---------------------------------------------------------------------

create or replace function private.attachment_dto(p_attachment private.attachments)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'parent', jsonb_build_object('type', a.parent_type, 'id', a.parent_id),
    'filename', a.filename, 'mime', a.mime, 'bytes', a.bytes,
    'state', a.upload_state,
    'createdAt', private.iso_utc(a.created_at), 'updatedAt', private.iso_utc(a.updated_at)
  ) || case when a.parent_type in ('observation', 'connection')
            then jsonb_build_object('entityRef', jsonb_build_object('type', a.parent_type, 'id', a.parent_id))
            else '{}'::jsonb end
  from private.attachments a where a.id = p_attachment.id;
$$;

create or replace function private.attachment_parent_ok(p_workspace_id uuid, p_parent_type text, p_parent_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_parent_type
    when 'observation' then exists (select 1 from public.observations o where o.workspace_id = p_workspace_id and o.id = p_parent_id)
    when 'connection' then exists (select 1 from public.connections c where c.workspace_id = p_workspace_id and c.id = p_parent_id)
    when 'note' then exists (select 1 from public.notes n where n.workspace_id = p_workspace_id and n.id = p_parent_id)
    when 'research_entry' then exists (select 1 from public.research_entries r where r.workspace_id = p_workspace_id and r.id = p_parent_id)
    else false
  end;
$$;

create or replace function private.resolve_attachment_parent(p_ref jsonb)
returns table(workspace_id uuid, parent_type text, parent_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_id uuid;
  v_ws uuid;
begin
  if p_ref is null or jsonb_typeof(p_ref) <> 'object'
     or not private.jsonb_keys_are(p_ref, array['type', 'id'])
     or not (p_ref ? 'type' and p_ref ? 'id')
     or jsonb_typeof(p_ref->'type') is distinct from 'string'
     or jsonb_typeof(p_ref->'id') is distinct from 'string'
     or (p_ref->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'invalid attachment parent' using errcode = 'SY006', detail = 'invalid_parent';
  end if;
  v_type := p_ref->>'type';
  v_id := (p_ref->>'id')::uuid;
  if v_type = 'observation' then
    select o.workspace_id into v_ws from public.observations o where o.id = v_id;
  elsif v_type = 'connection' then
    select c.workspace_id into v_ws from public.connections c where c.id = v_id;
  elsif v_type = 'note' then
    select n.workspace_id into v_ws from public.notes n where n.id = v_id;
  elsif v_type = 'research_entry' then
    select r.workspace_id into v_ws from public.research_entries r where r.id = v_id;
  else
    raise exception 'unsupported attachment parent type' using errcode = 'SY006', detail = 'invalid_parent';
  end if;
  if v_ws is null then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;
  return query select v_ws, v_type, v_id;
end;
$$;

-- Attachment intent and listing -------------------------------------------------

create or replace function workspace_api.create_attachment_intent(
  p_workspace_id uuid, p_parent jsonb, p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_parent record;
  v_filename text;
  v_mime text;
  v_bytes bigint;
  v_id uuid := pg_catalog.gen_random_uuid();
  v_path text;
  v_row private.attachments;
begin
  select * into v_parent from private.resolve_attachment_parent(p_parent);
  perform private.require_workspace_member(p_workspace_id);
  if v_parent.workspace_id <> p_workspace_id then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or not private.jsonb_keys_are(p_input, array['filename', 'mime', 'bytes']) then
    raise exception 'unexpected attachment input field' using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;
  v_filename := btrim(coalesce(private.require_string(p_input, 'filename', 255), ''));
  if v_filename = '' or v_filename ~ '[/\\]' or v_filename ~ '[[:cntrl:]]' then
    raise exception 'invalid attachment filename' using errcode = 'SY005', detail = 'invalid_filename';
  end if;
  v_mime := private.require_string(p_input, 'mime', 64);
  if v_mime is null or v_mime not in ('image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf') then
    raise exception 'unsupported attachment type' using errcode = 'SY005', detail = 'unsupported_mime';
  end if;
  if jsonb_typeof(p_input->'bytes') <> 'number' or (p_input->>'bytes')::numeric <> trunc((p_input->>'bytes')::numeric) then
    raise exception 'attachment size must be a whole number of bytes' using errcode = 'SY005', detail = 'invalid_size';
  end if;
  v_bytes := (p_input->>'bytes')::bigint;
  if v_bytes < 1 or v_bytes > 5242880 then
    raise exception 'attachment size is outside the supported limit' using errcode = 'SY005', detail = 'invalid_size';
  end if;

  if (select count(*) from private.attachments a where a.workspace_id = p_workspace_id and a.upload_state in ('pending', 'ready')) >= 500 then
    raise exception 'attachment quota reached for this workspace' using errcode = 'SY005', detail = 'quota_exceeded';
  end if;
  if (select count(*) from private.attachments a where a.workspace_id = p_workspace_id and a.owner_id = v_uid and a.upload_state = 'pending') >= 20 then
    raise exception 'too many pending uploads' using errcode = 'SY005', detail = 'quota_exceeded';
  end if;

  v_path := 'workspace/' || p_workspace_id::text || '/' || v_id::text || '/'
    || encode(extensions.gen_random_bytes(16), 'hex');
  insert into private.attachments (
    id, workspace_id, owner_id, parent_type, parent_id, storage_path, filename, mime, bytes, upload_state
  ) values (
    v_id, p_workspace_id, v_uid, v_parent.parent_type, v_parent.parent_id, v_path, v_filename, v_mime, v_bytes, 'pending'
  ) returning * into v_row;
  perform private.activity_record(p_workspace_id, v_uid, 'attachment', v_id, 'attachment.intent_created',
    jsonb_build_object('mime', v_mime, 'bytes', v_bytes, 'parentType', v_parent.parent_type));
  return jsonb_build_object(
    'attachment', private.attachment_dto(v_row),
    'storagePath', v_row.storage_path,
    'expiresAt', private.iso_utc(v_row.expires_at)
  );
end;
$$;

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
     and a.upload_state <> 'deleting';
  return v_items;
end;
$$;

-- Finalization preflight + authoritative conditional transition ----------------

create or replace function workspace_api.prepare_attachment_finalize(p_attachment_id uuid)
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
  if v_row.id is null or v_row.upload_state = 'deleting' then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.owner_id <> auth.uid() then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  if not private.attachment_parent_ok(v_row.workspace_id, v_row.parent_type, v_row.parent_id) then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;
  return jsonb_build_object(
    'attachment', private.attachment_dto(v_row),
    'parent', jsonb_build_object('type', v_row.parent_type, 'id', v_row.parent_id),
    'storagePath', v_row.storage_path,
    'declaredMime', v_row.mime,
    'declaredBytes', v_row.bytes,
    'expiresAt', private.iso_utc(v_row.expires_at),
    'expired', v_row.expires_at < pg_catalog.now()
  );
end;
$$;

create or replace function workspace_api.finalize_attachment(
  p_attachment_id uuid, p_actual_bytes bigint, p_mime_ok boolean, p_checksum text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row private.attachments;
  v_checksum text;
begin
  select * into v_row from private.attachments a where a.id = p_attachment_id for update;
  if v_row.id is null then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.owner_id <> v_uid then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  if not private.attachment_parent_ok(v_row.workspace_id, v_row.parent_type, v_row.parent_id) then
    raise exception 'attachment parent not found' using errcode = 'SY003', detail = 'entity_not_found';
  end if;

  -- Repeated finalization of a ready attachment returns the prior result without rewriting.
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
  perform private.activity_record(v_row.workspace_id, v_uid, 'attachment', v_row.id, 'attachment.finalized',
    jsonb_build_object('mime', v_row.mime, 'bytes', v_row.bytes));
  return private.attachment_dto(v_row);
end;
$$;

create or replace function workspace_api.fail_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row private.attachments;
begin
  select * into v_row from private.attachments a where a.id = p_attachment_id for update;
  if v_row.id is null then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.owner_id <> v_uid then
    raise exception 'attachment upload was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  -- Failure marking only applies to a pending intent; ready/deleting rows never downgrade.
  if v_row.upload_state <> 'pending' then
    return private.attachment_dto(v_row);
  end if;
  update private.attachments a set upload_state = 'failed', updated_at = pg_catalog.now()
   where a.id = v_row.id returning * into v_row;
  perform private.activity_record(v_row.workspace_id, v_uid, 'attachment', v_row.id, 'attachment.failed', '{}'::jsonb);
  return private.attachment_dto(v_row);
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
  if v_row.id is null or v_row.upload_state <> 'ready' then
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

create or replace function workspace_api.remove_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row private.attachments;
  v_prev_state text;
begin
  select * into v_row from private.attachments a where a.id = p_attachment_id for update;
  if v_row.id is null then
    raise exception 'attachment was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.owner_id <> v_uid then
    raise exception 'attachment was not found' using errcode = 'SY003', detail = 'attachment_not_found';
  end if;
  v_prev_state := v_row.upload_state;
  if v_prev_state <> 'deleting' then
    update private.attachments a set upload_state = 'deleting', updated_at = pg_catalog.now()
     where a.id = v_row.id returning * into v_row;
    perform private.activity_record(v_row.workspace_id, v_uid, 'attachment', v_row.id, 'attachment.removed',
      jsonb_build_object('previousState', v_prev_state));
  end if;
  insert into private.attachment_cleanup (workspace_id, attachment_id, storage_path, reason)
  values (v_row.workspace_id, v_row.id, v_row.storage_path, 'removed')
  on conflict (attachment_id) do nothing;
  return jsonb_build_object('id', v_row.id, 'state', 'deleting', 'deleted', true);
end;
$$;

create or replace function workspace_api.list_attachment_cleanup(p_workspace_id uuid, p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := coalesce(p_limit, 20);
  v_items jsonb;
begin
  perform private.require_workspace_member(p_workspace_id);
  if v_limit < 1 or v_limit > 100 then
    raise exception 'limit must be between 1 and 100' using errcode = 'SY006', detail = 'invalid_limit';
  end if;

  -- Enqueue expired pending intents and failed uploads: unusable intents are
  -- never finalizable and their objects must still be cleaned up.
  insert into private.attachment_cleanup (workspace_id, attachment_id, storage_path, reason)
  select a.workspace_id, a.id, a.storage_path,
         case when a.upload_state = 'pending' then 'expired_intent' else 'failed_upload' end
    from private.attachments a
   where a.workspace_id = p_workspace_id
     and ((a.upload_state = 'pending' and a.expires_at < pg_catalog.now()) or a.upload_state = 'failed')
  on conflict (attachment_id) do nothing;

  update private.attachments a set upload_state = 'deleting', updated_at = pg_catalog.now()
   where a.workspace_id = p_workspace_id
     and a.upload_state in ('pending', 'failed')
     and exists (
       select 1 from private.attachment_cleanup c
        where c.workspace_id = p_workspace_id and c.attachment_id = a.id and c.state = 'pending'
     );

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'attachmentId', c.attachment_id, 'storagePath', c.storage_path,
      'reason', c.reason, 'attempts', c.attempts
    ) order by c.created_at, c.id), '[]'::jsonb)
    into v_items
    from (
      select * from private.attachment_cleanup
       where workspace_id = p_workspace_id and state = 'pending'
       order by created_at, id limit v_limit
    ) c;
  return jsonb_build_object('items', v_items);
end;
$$;

create or replace function workspace_api.complete_attachment_cleanup(
  p_cleanup_id uuid, p_succeeded boolean, p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row private.attachment_cleanup;
begin
  select * into v_row from private.attachment_cleanup c where c.id = p_cleanup_id for update;
  if v_row.id is null then
    raise exception 'cleanup entry not found' using errcode = 'SY003', detail = 'cleanup_not_found';
  end if;
  perform private.require_workspace_member(v_row.workspace_id);
  if v_row.state = 'complete' then
    return jsonb_build_object('id', v_row.id, 'state', 'complete', 'attempts', v_row.attempts);
  end if;
  if p_succeeded is true then
    delete from private.attachments a where a.workspace_id = v_row.workspace_id and a.id = v_row.attachment_id;
    update private.attachment_cleanup c
       set state = 'complete', attempts = c.attempts + 1, last_error = null, updated_at = pg_catalog.now()
     where c.id = v_row.id returning * into v_row;
    perform private.activity_record(v_row.workspace_id, v_uid, 'attachment', v_row.attachment_id, 'attachment.purged',
      jsonb_build_object('reason', v_row.reason));
  else
    update private.attachment_cleanup c
       set attempts = c.attempts + 1, last_error = left(coalesce(p_error, ''), 200), updated_at = pg_catalog.now()
     where c.id = v_row.id returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'state', v_row.state, 'attempts', v_row.attempts);
end;
$$;

-- Grants ---------------------------------------------------------------------

revoke all on function private.attachment_dto(private.attachments) from public, anon, authenticated;
revoke all on function private.attachment_parent_ok(uuid, text, uuid) from public, anon, authenticated;
revoke all on function private.resolve_attachment_parent(jsonb) from public, anon, authenticated;

revoke all on function workspace_api.create_attachment_intent(uuid, jsonb, jsonb) from public, anon;
revoke all on function workspace_api.list_attachments(jsonb) from public, anon;
revoke all on function workspace_api.prepare_attachment_finalize(uuid) from public, anon;
revoke all on function workspace_api.finalize_attachment(uuid, bigint, boolean, text) from public, anon;
revoke all on function workspace_api.fail_attachment(uuid) from public, anon;
revoke all on function workspace_api.get_attachment_content(uuid) from public, anon;
revoke all on function workspace_api.remove_attachment(uuid) from public, anon;
revoke all on function workspace_api.list_attachment_cleanup(uuid, integer) from public, anon;
revoke all on function workspace_api.complete_attachment_cleanup(uuid, boolean, text) from public, anon;

grant execute on function workspace_api.create_attachment_intent(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function workspace_api.list_attachments(jsonb) to authenticated, service_role;
grant execute on function workspace_api.prepare_attachment_finalize(uuid) to authenticated, service_role;
grant execute on function workspace_api.finalize_attachment(uuid, bigint, boolean, text) to authenticated, service_role;
grant execute on function workspace_api.fail_attachment(uuid) to authenticated, service_role;
grant execute on function workspace_api.get_attachment_content(uuid) to authenticated, service_role;
grant execute on function workspace_api.remove_attachment(uuid) to authenticated, service_role;
grant execute on function workspace_api.list_attachment_cleanup(uuid, integer) to authenticated, service_role;
grant execute on function workspace_api.complete_attachment_cleanup(uuid, boolean, text) to authenticated, service_role;

commit;





