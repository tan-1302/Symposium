-- =============================================================================
-- Symposium BE-01-R1 / migration group 006 — independent review corrections
-- -----------------------------------------------------------------------------
-- Forward-only corrections for the BE-01 review findings F1–F4. Groups 001–005
-- are preserved unchanged (no table is dropped or re-created); this migration
-- replaces three functions and tightens one table's security configuration.
--
--   F1  create_observation / create_connection rejected a *missing or null*
--       `kind` through the plpgsql `NULL NOT IN (...)` trap. Both RPCs now
--       require an explicit member of the discriminated union.
--   F2  the SQL personal-document guard capped a text node at 8 000 characters
--       while the shared contract allows LIMITS.blockText = 20 000. Aligned.
--   F3  the guard accepted `"text": null` on non-text nodes and an empty
--       entityReference label, both of which the shared Zod schema rejects.
--   F4  private.idempotency_records had no RLS (the only private table without
--       it) and no service_role grant. RLS is enabled with no policy (deny all
--       non-bypass roles); browser restrictions are unchanged and service_role
--       now matches every other private table.
--
-- No contract, table, column, index or policy on another table is modified.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- F4. Deny-by-default for the idempotency ledger
-- -----------------------------------------------------------------------------
-- RLS with no policy denies every role that does not bypass RLS, even if a
-- future migration grants SELECT by mistake. The ledger is reachable only from
-- the security-definer RPCs and from the privileged purge function.
-- -----------------------------------------------------------------------------

alter table private.idempotency_records enable row level security;

revoke all on table private.idempotency_records from anon, authenticated;

grant select, insert, update, delete
  on table private.idempotency_records to service_role;

comment on table private.idempotency_records is
  'Retry ledger for create/delete mutations. Stores a canonical request hash and a result reference only: never a request body, a Stage 2 payload or a secret. RLS is enabled with no policy: only security-definer callers and BYPASSRLS server roles can touch it.';

-- -----------------------------------------------------------------------------
-- F2/F3. Personal-document node validation
-- -----------------------------------------------------------------------------

create or replace function private.tiptap_node_violation(node jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_type text := node->>'type';
  v_content jsonb := node->'content';
  v_extra integer;
  v_latex text;
begin
  if jsonb_typeof(node) <> 'object' then
    return 'node_not_object';
  end if;

  if v_type is null then
    return 'node_type_required';
  end if;

  if not private.tiptap_node_allowed(v_type) then
    return 'unsupported_node';
  end if;

  select count(*) into v_extra
    from pg_catalog.jsonb_object_keys(node) as key
   where key not in ('type', 'attrs', 'content', 'text', 'marks');
  if v_extra > 0 then
    return 'unexpected_node_keys';
  end if;

  if v_content is not null and jsonb_typeof(v_content) <> 'array' then
    return 'content_not_array';
  end if;

  if v_type = 'text' then
    if jsonb_typeof(node->'text') is distinct from 'string' then
      return 'text_required';
    end if;
    -- F2: aligned with LIMITS.blockText (20 000) in src/domain/contracts.ts.
    if char_length(node->>'text') > 20000 then
      return 'text_too_long';
    end if;
  elsif node ? 'text' then
    -- F3: the shared schema accepts only an absent `text` key or an empty
    -- string on a non-text node. JSON null and non-empty strings are invalid.
    if jsonb_typeof(node->'text') is distinct from 'string'
       or char_length(node->>'text') > 0 then
      return 'text_on_non_text_node';
    end if;
  end if;

  if v_type in ('inlineMath', 'blockMath') then
    v_latex := private.latex_violation(node->'attrs'->>'latex');
    if v_latex is not null then
      return v_latex;
    end if;
  end if;

  return null;
end;
$$;

comment on function private.tiptap_node_violation(jsonb) is
  'Per-node C08 check: type/keys/content shape, text rules (LIMITS.blockText = 20000) and LaTeX. Mirrors src/domain/content.ts.';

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
      if (select count(*) from pg_catalog.jsonb_object_keys(v_ref)) <> 2 then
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
  'Per-node attribute allowlist/range check, including a non-empty entityReference label (shared label.min(1)).';

-- -----------------------------------------------------------------------------
-- F1. Explicit `kind` requirement in the create RPCs
-- -----------------------------------------------------------------------------
-- `NULL NOT IN (...)` is NULL, not true, so a missing or null `kind` used to fall
-- through to the else branch and create a Self-Observation / Self-String. Both
-- RPCs now reject anything that is not an explicit member of the union.
-- -----------------------------------------------------------------------------

create or replace function api.create_observation(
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
  v_kind text;
  v_db_kind text;
  v_origin text;
  v_title text;
  v_safe_summary text;
  v_dimension text;
  v_tags text[];
  v_raw_context jsonb;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result_id uuid;
  v_row public.observations;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(
    p_input,
    array['kind', 'title', 'safeSummary', 'dimension', 'tags', 'rawContext']
  ) then
    raise exception 'unexpected observation input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_kind := p_input->>'kind';
  -- F1: explicit null check; a missing kind must never be coerced.
  if v_kind is null or v_kind not in ('observation', 'self-observation') then
    raise exception 'unsupported observation kind'
      using errcode = 'SY005', detail = 'invalid_kind';
  end if;

  v_title := private.require_string(p_input, 'title', 160);
  v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
  v_dimension := nullif(btrim(coalesce(private.require_string(p_input, 'dimension', 64), '')), '');
  v_tags := private.normalize_tags(
    private.require_string_array(p_input, 'tags', 24, 48)
  );

  if v_title is not null then
    v_title := btrim(v_title);
    if v_title = '' then
      raise exception 'title cannot be blank'
        using errcode = 'SY005', detail = 'invalid_title';
    end if;
  end if;

  if v_kind = 'observation' then
    v_db_kind := 'standard';
    v_origin := 'manual';

    if v_title is null then
      raise exception 'a formal observation requires a title'
        using errcode = 'SY005', detail = 'title_required';
    end if;

    if (p_input ? 'rawContext') and jsonb_typeof(p_input->'rawContext') <> 'null' then
      raise exception 'raw context is only valid on a self-observation'
        using errcode = 'SY005', detail = 'raw_context_not_allowed';
    end if;
  else
    v_db_kind := 'self_observation';
    v_origin := 'self_observation';

    if (p_input ? 'rawContext') and jsonb_typeof(p_input->'rawContext') <> 'null' then
      v_raw_context := p_input->'rawContext';
      perform private.assert_rich_doc(v_raw_context);
    end if;

    if v_title is null then
      v_title := btrim(left(
        coalesce(private.rich_doc_plain_text(v_raw_context), 'Self-observation'),
        160
      ));
    end if;

    if v_title = '' then
      v_title := 'Self-observation';
    end if;
  end if;

  select r.outcome, r.result_id
    into v_outcome, v_result_id
    from private.begin_idempotent(
      p_workspace_id, v_uid, 'create:observation', p_idempotency_key,
      p_request_hash, 'observations', v_new_id
    ) as r;

  if v_outcome = 'replay' then
    select * into v_row
      from public.observations o
     where o.workspace_id = p_workspace_id
       and o.id = v_result_id;

    if v_row.id is null then
      raise exception 'the idempotent result no longer exists'
        using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.observations (
      id, workspace_id, created_by, kind, origin, title, safe_summary,
      raw_context, dimension, tags
    )
    values (
      v_result_id, p_workspace_id, v_uid, v_db_kind, v_origin,
      v_title, coalesce(v_safe_summary, ''), v_raw_context, v_dimension,
      coalesce(v_tags, '{}'::text[])
    )
    returning * into v_row;
  end if;

  return private.observation_dto(v_row);
end;
$$;

comment on function api.create_observation(uuid, jsonb, text, text) is
  'Idempotent Observation / Self-Observation creation. kind is mandatory and explicit; origin, status, version, creator and workspace are server derived; the idempotency record and the entity commit together.';

revoke all on function api.create_observation(uuid, jsonb, text, text) from public;
revoke all on function api.create_observation(uuid, jsonb, text, text) from anon;
grant execute on function api.create_observation(uuid, jsonb, text, text)
  to authenticated, service_role;

create or replace function api.create_connection(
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
  v_kind text;
  v_db_kind text;
  v_title text;
  v_safe_summary text;
  v_rationale text;
  v_style jsonb;
  v_member_ids uuid[];
  v_found integer;
  v_new_id uuid := pg_catalog.gen_random_uuid();
  v_outcome text;
  v_result_id uuid;
  v_row public.connections;
begin
  perform private.require_workspace_member(p_workspace_id);

  if not private.jsonb_keys_are(
    p_input,
    array['kind', 'title', 'safeSummary', 'memberIds', 'rationale', 'style']
  ) then
    raise exception 'unexpected connection input field'
      using errcode = 'SY006', detail = 'unexpected_input_field';
  end if;

  v_kind := p_input->>'kind';
  -- F1: explicit null check; a missing kind must never be coerced.
  if v_kind is null or v_kind not in ('connection', 'self-string') then
    raise exception 'unsupported relationship kind'
      using errcode = 'SY005', detail = 'invalid_kind';
  end if;

  v_title := nullif(btrim(coalesce(private.require_string(p_input, 'title', 160), '')), '');
  v_safe_summary := private.require_string(p_input, 'safeSummary', 2000);
  v_rationale := nullif(btrim(coalesce(private.require_string(p_input, 'rationale', 10000), '')), '');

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

  if v_kind = 'self-string' and pg_catalog.cardinality(v_member_ids) <> 2 then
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
    raise exception 'archived observations cannot join a new relationship'
      using errcode = 'SY005', detail = 'archived_member';
  end if;

  if (p_input ? 'style') and jsonb_typeof(p_input->'style') <> 'null' then
    if not private.link_style_is_valid(p_input->'style') then
      raise exception 'unsupported relationship style'
        using errcode = 'SY005', detail = 'invalid_style';
    end if;
    v_style := p_input->'style';
  end if;

  if v_kind = 'connection' then
    v_db_kind := 'structured';
    v_rationale := null;
    v_style := null;

    if v_title is null then
      raise exception 'a Connection requires a title'
        using errcode = 'SY005', detail = 'title_required';
    end if;
  else
    v_db_kind := 'self_string';

    if v_rationale is null then
      raise exception 'a Self-String requires a rationale'
        using errcode = 'SY005', detail = 'rationale_required';
    end if;

    if v_style is null then
      v_style := '{"tone": "normal", "weight": 1, "dash": "dashed"}'::jsonb;
    end if;
  end if;

  select r.outcome, r.result_id
    into v_outcome, v_result_id
    from private.begin_idempotent(
      p_workspace_id, v_uid, 'create:connection', p_idempotency_key,
      p_request_hash, 'connections', v_new_id
    ) as r;

  if v_outcome = 'replay' then
    select * into v_row
      from public.connections c
     where c.workspace_id = p_workspace_id
       and c.id = v_result_id;

    if v_row.id is null then
      raise exception 'the idempotent result no longer exists'
        using errcode = 'SY004', detail = 'idempotent_result_missing';
    end if;
  else
    insert into public.connections (
      id, workspace_id, created_by, kind, title, safe_summary, rationale, style
    )
    values (
      v_result_id, p_workspace_id, v_uid, v_db_kind, v_title,
      coalesce(v_safe_summary, ''), v_rationale, v_style
    )
    returning * into v_row;

    insert into public.connection_members (
      workspace_id, connection_id, observation_id, ordinal
    )
    select p_workspace_id, v_result_id, m.value, (m.ordinality - 1)::integer
      from unnest(v_member_ids) with ordinality as m(value, ordinality);
  end if;

  return private.connection_dto(v_row);
end;
$$;

comment on function api.create_connection(uuid, jsonb, text, text) is
  'Idempotent Connection / Self-String creation. kind is mandatory and explicit; parent and all ordered members commit in one transaction, so partial membership is impossible.';

revoke all on function api.create_connection(uuid, jsonb, text, text) from public;
revoke all on function api.create_connection(uuid, jsonb, text, text) from anon;
grant execute on function api.create_connection(uuid, jsonb, text, text)
  to authenticated, service_role;

commit;
