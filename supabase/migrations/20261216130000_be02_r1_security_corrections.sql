-- =============================================================================
-- Symposium BE-02-R1 / forward-only security corrections after review of BE-02
-- -----------------------------------------------------------------------------
-- Migration 007 is preserved unchanged. This migration:
--   1. introduces the narrow exposed `auth_api` schema with only
--      `get_session_context` and `bootstrap_account` wrappers (the broad `api`
--      schema stays unexposed);
--   2. restores explicit service_role EXECUTE on the private validation/trigger
--      helper chain required by privileged table operations;
--   3. fixes future-function default privileges with a role-level REVOKE (the
--      schema-scoped statements in 007 did not remove PostgreSQL's built-in
--      PUBLIC EXECUTE default);
--   4. fixes BE-01 NULL-sensitive validation in link-style, TipTap
--      entityReference/marks and research entity-reference inputs.
-- No table or column is dropped; no existing migration is edited.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Narrow exposed authentication API surface
-- -----------------------------------------------------------------------------
-- PostgREST exposes configured schemas in full. Exposing `api` would expose all
-- twelve BE-01/BE-02 RPCs (including graph/research/layout writes). `auth_api`
-- contains only the two wrappers the server needs for session bootstrap.

create schema if not exists auth_api;

comment on schema auth_api is
  'Narrow PostgREST-exposed authentication RPC surface (session context and idempotent bootstrap only).';

revoke all on schema auth_api from public;
revoke all on schema auth_api from anon;
grant usage on schema auth_api to authenticated, service_role;

create or replace function auth_api.get_session_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select api.get_session_context();
$$;

comment on function auth_api.get_session_context() is
  'Narrow exposed wrapper around api.get_session_context(); actor is still derived from auth.uid() inside the underlying security-definer RPC.';

revoke all on function auth_api.get_session_context() from public;
revoke all on function auth_api.get_session_context() from anon;
grant execute on function auth_api.get_session_context()
  to authenticated, service_role;

create or replace function auth_api.bootstrap_account(
  p_username text,
  p_workspace_name text
)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select api.bootstrap_account(p_username, p_workspace_name);
$$;

comment on function auth_api.bootstrap_account(text, text) is
  'Narrow exposed wrapper around api.bootstrap_account(); actor is still derived from auth.uid() inside the underlying security-definer RPC.';

revoke all on function auth_api.bootstrap_account(text, text) from public;
revoke all on function auth_api.bootstrap_account(text, text) from anon;
grant execute on function auth_api.bootstrap_account(text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Restore service_role execution for privileged validation/trigger helpers
-- -----------------------------------------------------------------------------
-- Migration 007 revoked PUBLIC execute from every private helper, which also
-- removed service_role's inherited execution. These helpers are evaluated as the
-- invoking role by table CHECK constraints and trigger functions, so privileged
-- direct table operations fail without explicit grants. Keep anon/authenticated
-- denied; grant only the helper dependency chain used by constraints/triggers.

grant execute on function private.tags_within_limits(text[]) to service_role;
grant execute on function private.text_array_within_limits(text[], integer, integer) to service_role;
grant execute on function private.link_style_is_valid(jsonb) to service_role;
grant execute on function private.viewport_is_valid(jsonb) to service_role;
grant execute on function private.latex_violation(text) to service_role;
grant execute on function private.doc_url_is_safe(text) to service_role;
grant execute on function private.tiptap_node_allowed(text) to service_role;
grant execute on function private.tiptap_child_allowed(text, text) to service_role;
grant execute on function private.tiptap_node_violation(jsonb) to service_role;
grant execute on function private.tiptap_attrs_violation(jsonb) to service_role;
grant execute on function private.tiptap_marks_violation(jsonb) to service_role;
grant execute on function private.rich_doc_violation(jsonb) to service_role;
grant execute on function private.assert_rich_doc(jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Effective default privileges for future functions
-- -----------------------------------------------------------------------------
-- PostgreSQL's built-in PUBLIC EXECUTE on functions is removed for future
-- functions by a role-level default privilege change. The schema-qualified
-- REVOKE statements in migration 007 did not alter new functions in this stack;
-- this global revoke is verified by regression tests that create temporary
-- functions in private, auth_api and api and inspect actual ACL behavior.
-- Future migrations must grant execution explicitly.

alter default privileges for role postgres revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- 4a. Explicit-boolean style validation (NULL-safe)
-- -----------------------------------------------------------------------------
-- Shared linkStyleSchema requires non-null tone/dash enums and an integer
-- weight 1..4. A JSON null or missing key must return false, never SQL NULL
-- (CHECK constraints and `IF NOT` treat NULL as passing).

create or replace function private.link_style_is_valid(style jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when style is null then true
    when jsonb_typeof(style) is distinct from 'object' then false
    when (select count(*) from pg_catalog.jsonb_object_keys(style)) <> 3 then false
    when not (style ? 'tone' and style ? 'weight' and style ? 'dash') then false
    when jsonb_typeof(style->'tone') is distinct from 'string' then false
    when (style->>'tone') not in ('muted', 'normal', 'strong') then false
    when jsonb_typeof(style->'weight') is distinct from 'number' then false
    when (style->>'weight') !~ '^[1-4]$' then false
    when jsonb_typeof(style->'dash') is distinct from 'string' then false
    when (style->>'dash') not in ('solid', 'dashed') then false
    else true
  end;
$$;

comment on function private.link_style_is_valid(jsonb) is
  'Explicit boolean validation of the allowlisted {tone, weight 1-4, dash} style object. Null style is allowed for structured Connections; JSON null/missing fields return false, never SQL NULL.';

-- -----------------------------------------------------------------------------
-- 4b. Explicit entityReference validation (NULL-safe; preserves 006 text/label fixes)
-- -----------------------------------------------------------------------------

create or replace function private.tiptap_attrs_violation(node jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_type text := node->>'type';
  v_attrs jsonb := coalesce(node->'attrs', '{}'::jsonb);
  v_keys text[];
  v_limit integer;
  v_latex text;
  v_ref jsonb;
begin
  if jsonb_typeof(v_attrs) <> 'object' then
    return 'attrs_not_object';
  end if;

  select coalesce(pg_catalog.array_agg(key order by key), array[]::text[])
    into v_keys
    from pg_catalog.jsonb_object_keys(v_attrs) as key;

  v_limit := case when v_type in ('inlineMath', 'blockMath') then 24128 else 4000 end;
  if char_length(v_attrs::text) > v_limit then
    return 'attrs_too_large';
  end if;

  case v_type
    when 'heading' then
      if not (v_keys <@ array['level']) then return 'unexpected_attrs'; end if;
      if jsonb_typeof(v_attrs->'level') is distinct from 'number'
         or (v_attrs->>'level') !~ '^[1-4]$' then
        return 'invalid_heading_level';
      end if;

    when 'orderedList' then
      if not (v_keys <@ array['start']) then return 'unexpected_attrs'; end if;
      if jsonb_typeof(v_attrs->'start') is distinct from 'number'
         or (v_attrs->>'start') !~ '^[0-9]{1,6}$'
         or (v_attrs->>'start')::numeric not between 1 and 100000 then
        return 'invalid_list_start';
      end if;

    when 'codeBlock' then
      if not (v_keys <@ array['language']) then return 'unexpected_attrs'; end if;
      if v_attrs ? 'language'
         and jsonb_typeof(v_attrs->'language') not in ('string', 'null') then
        return 'invalid_code_language';
      end if;
      if jsonb_typeof(v_attrs->'language') = 'string'
         and char_length(v_attrs->>'language') > 40 then
        return 'invalid_code_language';
      end if;

    when 'tableCell', 'tableHeader' then
      if not (v_keys <@ array['colspan', 'rowspan']) then return 'unexpected_attrs'; end if;
      if (v_attrs ? 'colspan')
         and (jsonb_typeof(v_attrs->'colspan') is distinct from 'number'
              or (v_attrs->>'colspan') !~ '^[0-9]{1,2}$'
              or (v_attrs->>'colspan')::numeric not between 1 and 20) then
        return 'invalid_cell_span';
      end if;
      if (v_attrs ? 'rowspan')
         and (jsonb_typeof(v_attrs->'rowspan') is distinct from 'number'
              or (v_attrs->>'rowspan') !~ '^[0-9]{1,2}$'
              or (v_attrs->>'rowspan')::numeric not between 1 and 20) then
        return 'invalid_cell_span';
      end if;

    when 'inlineMath', 'blockMath' then
      if not (v_keys <@ array['latex']) then return 'unexpected_attrs'; end if;
      if jsonb_typeof(v_attrs->'latex') is distinct from 'string' then return 'latex_required'; end if;
      v_latex := private.latex_violation(v_attrs->>'latex');
      if v_latex is not null then return v_latex; end if;

    when 'image' then
      if not (v_keys <@ array['attachmentId', 'alt', 'width', 'height']) then
        return 'unexpected_attrs';
      end if;
      if jsonb_typeof(v_attrs->'attachmentId') is distinct from 'string'
         or (v_attrs->>'attachmentId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return 'invalid_attachment_id';
      end if;
      if jsonb_typeof(v_attrs->'alt') is distinct from 'string'
         or char_length(v_attrs->>'alt') > 500 then
        return 'invalid_image_alt';
      end if;
      if (v_attrs ? 'width')
         and (jsonb_typeof(v_attrs->'width') is distinct from 'number'
              or (v_attrs->>'width') !~ '^[0-9]{1,4}$'
              or (v_attrs->>'width')::numeric not between 1 and 5000) then
        return 'invalid_image_size';
      end if;
      if (v_attrs ? 'height')
         and (jsonb_typeof(v_attrs->'height') is distinct from 'number'
              or (v_attrs->>'height') !~ '^[0-9]{1,4}$'
              or (v_attrs->>'height')::numeric not between 1 and 5000) then
        return 'invalid_image_size';
      end if;

    when 'entityReference' then
      if not (v_keys <@ array['entityRef', 'label']) then return 'unexpected_attrs'; end if;
      v_ref := v_attrs->'entityRef';
      if jsonb_typeof(v_ref) is distinct from 'object' then return 'invalid_entity_ref'; end if;
      if (select count(*) from pg_catalog.jsonb_object_keys(v_ref)) <> 2
         or not (v_ref ? 'type' and v_ref ? 'id') then
        return 'invalid_entity_ref';
      end if;
      if jsonb_typeof(v_ref->'type') is distinct from 'string'
         or jsonb_typeof(v_ref->'id') is distinct from 'string' then
        return 'invalid_entity_ref';
      end if;
      if (v_ref->>'type') not in ('observation', 'connection') then return 'invalid_entity_ref'; end if;
      if (v_ref->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return 'invalid_entity_ref';
      end if;
      -- F3: the shared schema requires label.min(1) when a label is present.
      if (v_attrs ? 'label')
         and (jsonb_typeof(v_attrs->'label') is distinct from 'string'
              or char_length(v_attrs->>'label') not between 1 and 160) then
        return 'invalid_entity_ref_label';
      end if;

    else
      if pg_catalog.cardinality(v_keys) > 0 then return 'unexpected_attrs'; end if;
  end case;

  return null;
end;
$$;

comment on function private.tiptap_attrs_violation(jsonb) is
  'Per-node attribute allowlist/range check. Rejects missing/null entityRef type/id and requires the exact {type,id} shape; enforces non-empty 1-160 entityReference label.';

-- -----------------------------------------------------------------------------
-- 4c. Explicit marks validation (NULL-safe)
-- -----------------------------------------------------------------------------

create or replace function private.tiptap_marks_violation(node jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_marks jsonb := node->'marks';
  v_mark jsonb;
  v_keys text[];
  v_mark_keys text[];
begin
  if v_marks is null then
    return null;
  end if;

  if jsonb_typeof(v_marks) <> 'array' then
    return 'marks_not_array';
  end if;

  if jsonb_array_length(v_marks) > 10 then
    return 'too_many_marks';
  end if;

  if (node->>'type') <> 'text' and jsonb_array_length(v_marks) > 0 then
    return 'marks_on_non_text';
  end if;

  for v_mark in select value from pg_catalog.jsonb_array_elements(v_marks) as m(value) loop
    if jsonb_typeof(v_mark) <> 'object' then
      return 'mark_not_object';
    end if;

    select coalesce(pg_catalog.array_agg(key order by key), array[]::text[])
      into v_mark_keys
      from pg_catalog.jsonb_object_keys(v_mark) as key;

    if not (v_mark_keys <@ array['type', 'attrs']) then
      return 'unexpected_mark_keys';
    end if;

    if jsonb_typeof(v_mark->'type') is distinct from 'string' then
      return 'unsupported_mark';
    end if;
    if (v_mark->>'type') not in ('bold', 'italic', 'underline', 'strike', 'code', 'link') then
      return 'unsupported_mark';
    end if;

    if (v_mark ? 'attrs')
       and jsonb_typeof(v_mark->'attrs') is distinct from 'object' then
      return 'mark_attrs_not_object';
    end if;

    select coalesce(pg_catalog.array_agg(key order by key), array[]::text[])
      into v_keys
      from pg_catalog.jsonb_object_keys(coalesce(v_mark->'attrs', '{}'::jsonb)) as key;

    if char_length(coalesce(v_mark->'attrs', '{}'::jsonb)::text) > 1000 then
      return 'mark_attrs_too_large';
    end if;

    if (v_mark->>'type') = 'link' then
      if not (v_keys <@ array['href', 'target']) then
        return 'unexpected_mark_attrs';
      end if;
      if not private.doc_url_is_safe(v_mark->'attrs'->>'href') then
        return 'unsafe_link';
      end if;
      if (v_mark->'attrs' ? 'target') then
        if jsonb_typeof(v_mark->'attrs'->'target') is distinct from 'string'
           or (v_mark->'attrs'->>'target') not in ('_blank', '_self') then
          return 'invalid_link_target';
        end if;
      end if;
    elsif pg_catalog.cardinality(v_keys) > 0 then
      return 'unexpected_mark_attrs';
    end if;
  end loop;

  return null;
end;
$$;

comment on function private.tiptap_marks_violation(jsonb) is
  'Per-node marks validation. Requires an explicit allowed mark type, object-or-absent attrs, safe link href, and explicit _blank/_self target values (no NULL bypass).';

-- -----------------------------------------------------------------------------
-- 4d. Explicit research entity-reference/type validation (NULL-safe)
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
     or not private.jsonb_keys_are(p_input->'entityRef', array['type', 'id'])
     or not (p_input->'entityRef' ? 'type' and p_input->'entityRef' ? 'id') then
    raise exception 'entityRef must be {type, id}'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;

  v_entity_type := p_input->'entityRef'->>'type';
  if jsonb_typeof(p_input->'entityRef'->'type') is distinct from 'string'
     or v_entity_type is null
     or v_entity_type not in ('observation', 'connection') then
    raise exception 'unsupported entity reference type'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;

  if jsonb_typeof(p_input->'entityRef'->'id') is distinct from 'string'
     or (p_input->'entityRef'->>'id') is null
     or (p_input->'entityRef'->>'id')
        !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'entityRef id must be a UUID'
      using errcode = 'SY006', detail = 'invalid_entity_ref';
  end if;
  v_entity_id := (p_input->'entityRef'->>'id')::uuid;

  v_type := p_input->>'type';
  if v_type is null or v_type not in ('hypothesis', 'raw_thought', 'investigation') then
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
  'Idempotent personal research creation. Content is validated against the C08 profile before JSONB persistence; entityRef type/id and research type require explicit non-null valid values.';

revoke all on function api.create_research_entry(uuid, jsonb, text, text) from public;
revoke all on function api.create_research_entry(uuid, jsonb, text, text) from anon;
grant execute on function api.create_research_entry(uuid, jsonb, text, text)
  to authenticated, service_role;

-- Re-assert the explicit service_role validation-chain grants after function
-- replacement; anon/authenticated remain denied on all private helpers.
grant execute on function private.link_style_is_valid(jsonb) to service_role;
grant execute on function private.tiptap_attrs_violation(jsonb) to service_role;
grant execute on function private.tiptap_marks_violation(jsonb) to service_role;

commit;





