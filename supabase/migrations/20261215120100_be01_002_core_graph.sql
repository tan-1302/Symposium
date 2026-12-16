-- =============================================================================
-- Symposium BE-01 / migration group 002 — core graph
-- -----------------------------------------------------------------------------
-- Implements SYMPOSIUM_DATABASE_GUIDE.md D03:
--   public.observations, public.connections, public.connection_members
-- plus the shared value validators used by every later group.
--
-- The graph is relational, never a serialized React Flow document (D03):
--   * `observations.kind`     standard | self_observation
--     (`kind` is the DB vocabulary; `self-observation` is the DTO vocabulary)
--   * `connections.kind`      structured | self_string
--   * membership is an ordered child table, so a relationship keeps one stable
--     UUID no matter how many members it has or how the renderer draws it.
--
-- Tenant isolation is structural: every entity carries workspace_id, every
-- entity has UNIQUE(workspace_id, id), and every child table uses a composite
-- tenant foreign key. A cross-workspace reference is impossible to store, even
-- from a privileged connection.
--
-- Relationship cardinality (structured >= 2 distinct members, self-string
-- exactly 2) cannot be a row CHECK, so it is enforced by a deferrable constraint
-- trigger plus a serializing parent lock. Direct member mutation is not granted
-- to any browser role; BE-03 adds the update/archive RPCs.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Shared validators
-- -----------------------------------------------------------------------------
-- All of these are IMMUTABLE with a fixed empty search_path, so they can be
-- used from CHECK constraints and triggers without leaking session state, and
-- they cannot be redirected through a mutable search_path.
-- -----------------------------------------------------------------------------

-- ISO-8601 UTC text for browser DTOs (C03: timestamptz in the DB, ISO over the
-- API). Matches the shared ISO_UTC_PATTERN validator exactly.
create or replace function private.iso_utc(value timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when value is null then null
    else pg_catalog.to_char(
      value at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
    )
  end;
$$;

comment on function private.iso_utc(timestamptz) is
  'Formats a timestamptz as ISO-8601 UTC with milliseconds, matching the shared ISODate contract.';

-- C03: tags are normalized non-empty strings with bounded length and count.
create or replace function private.normalize_tags(raw text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(tag order by ord), '{}'::text[])
  from (
    select distinct on (lower(btrim(value))) btrim(value) as tag, ord
    from unnest(coalesce(raw, '{}'::text[])) with ordinality as u(value, ord)
    where btrim(value) <> ''
    order by lower(btrim(value)), ord
  ) deduped;
$$;

comment on function private.normalize_tags(text[]) is
  'Trims, drops blanks and de-duplicates tags case-insensitively, keeping the first spelling.';

create or replace function private.tags_within_limits(tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_length(tags, 1), 0) <= 24
    and not exists (
      select 1
      from unnest(coalesce(tags, '{}'::text[])) as t(value)
      where t.value is null
         or btrim(t.value) = ''
         or char_length(t.value) > 48
    )
    and (
      select count(distinct lower(t.value))
      from unnest(coalesce(tags, '{}'::text[])) as t(value)
    ) = coalesce(pg_catalog.cardinality(tags), 0);
$$;

comment on function private.tags_within_limits(text[]) is
  'Enforces C03 tag bounds: at most 24 non-blank tags of at most 48 characters, no case-insensitive duplicates.';

-- Generic bounded text[] validator (CHECK constraints cannot contain subqueries).
create or replace function private.text_array_within_limits(
  raw_values text[],
  max_items integer,
  max_length integer
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(pg_catalog.array_length(raw_values, 1), 0) <= max_items
    and not exists (
      select 1
      from unnest(coalesce(raw_values, '{}'::text[])) as v(value)
      where v.value is null
         or btrim(v.value) = ''
         or char_length(v.value) > max_length
    );
$$;

comment on function private.text_array_within_limits(text[], integer, integer) is
  'Bounded text[] check (count and per-element length) usable from CHECK constraints.';

-- C03: relationship style is an allowlisted grayscale token set, never raw CSS.
create or replace function private.link_style_is_valid(style jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select style is null
    or (
      jsonb_typeof(style) = 'object'
      and (select count(*) from jsonb_object_keys(style)) = 3
      and style ? 'tone' and style ? 'weight' and style ? 'dash'
      and style->>'tone' in ('muted', 'normal', 'strong')
      and jsonb_typeof(style->'weight') = 'number'
      and (style->>'weight') ~ '^[1-4]$'
      and style->>'dash' in ('solid', 'dashed')
    );
$$;

comment on function private.link_style_is_valid(jsonb) is
  'Validates {tone, weight 1-4, dash} and nothing else, so no raw CSS can be stored.';

-- C08/D13: LaTeX is stored as original source. Screen the commands that could
-- escape KaTeX (file access, macro definition, HTML injection) and bound length.
create or replace function private.latex_violation(latex text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when latex is null then 'latex_required'
    when btrim(latex) = '' then 'latex_blank'
    when char_length(latex) > 4000 then 'latex_too_long'
    when latex ~* '\\(input|include|write18|openout|read|usepackage|documentclass|href|url|html|class|style|includegraphics|special|directlua|csname|catcode)\M'
      then 'latex_unsafe_command'
    else null
  end;
$$;

comment on function private.latex_violation(text) is
  'Length and command screen for stored LaTeX source. Mirrors src/domain/content.ts latexSchema.';

-- -----------------------------------------------------------------------------
-- 1b. Personal document (C08 v1 TipTap profile) validation
-- -----------------------------------------------------------------------------
-- D13 requires server-side enforcement of the C08 profile before JSONB
-- persistence. The shared Zod schema in src/domain/content.ts is the primary
-- validator; this database guard is the second boundary, so a privileged or
-- future code path cannot store a document the application would refuse to
-- render. Both implement the same allowlists and limits.
-- -----------------------------------------------------------------------------

create or replace function private.doc_url_is_safe(href text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select href is not null
    and btrim(href) <> ''
    and char_length(href) <= 2000
    and btrim(href) !~* '^\s*(javascript|data|vbscript|file):'
    and (btrim(href) ~* '^(https?://|mailto:)' or btrim(href) ~ '^(/|#)');
$$;

create or replace function private.tiptap_node_allowed(node_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select node_type = any (array[
    'doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList',
    'listItem', 'blockquote', 'codeBlock', 'horizontalRule', 'hardBreak',
    'table', 'tableRow', 'tableHeader', 'tableCell', 'image',
    'inlineMath', 'blockMath', 'entityReference'
  ]);
$$;

create or replace function private.tiptap_child_allowed(parent_type text, child_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case parent_type
    when 'doc' then child_type in (
      'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote',
      'codeBlock', 'horizontalRule', 'table', 'image', 'blockMath')
    when 'paragraph' then child_type in ('text', 'inlineMath', 'entityReference', 'hardBreak')
    when 'heading' then child_type in ('text', 'inlineMath', 'entityReference', 'hardBreak')
    when 'bulletList' then child_type = 'listItem'
    when 'orderedList' then child_type = 'listItem'
    when 'listItem' then child_type in (
      'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote',
      'codeBlock', 'horizontalRule', 'table', 'image', 'blockMath')
    when 'blockquote' then child_type in (
      'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote',
      'codeBlock', 'horizontalRule', 'table', 'image', 'blockMath')
    when 'table' then child_type = 'tableRow'
    when 'tableRow' then child_type in ('tableHeader', 'tableCell')
    when 'tableHeader' then child_type in (
      'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote',
      'codeBlock', 'horizontalRule', 'table', 'image', 'blockMath')
    when 'tableCell' then child_type in (
      'paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote',
      'codeBlock', 'horizontalRule', 'table', 'image', 'blockMath')
    when 'codeBlock' then child_type = 'text'
    else false
  end;
$$;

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
      if (v_attrs ? 'label')
         and (jsonb_typeof(v_attrs->'label') is distinct from 'string'
              or char_length(v_attrs->>'label') > 160) then
        return 'invalid_entity_ref_label';
      end if;

    else
      if pg_catalog.cardinality(v_keys) > 0 then return 'unexpected_attrs'; end if;
  end case;

  return null;
end;
$$;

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

    if (v_mark->>'type') not in ('bold', 'italic', 'underline', 'strike', 'code', 'link') then
      return 'unsupported_mark';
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
      if (v_mark->'attrs' ? 'target')
         and (v_mark->'attrs'->>'target') not in ('_blank', '_self') then
        return 'invalid_link_target';
      end if;
    elsif pg_catalog.cardinality(v_keys) > 0 then
      return 'unexpected_mark_attrs';
    end if;
  end loop;

  return null;
end;
$$;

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
    if char_length(node->>'text') > 8000 then
      return 'text_too_long';
    end if;
  elsif (node ? 'text') and jsonb_typeof(node->'text') is distinct from 'null' then
    return 'text_on_non_text_node';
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

create or replace function private.rich_doc_violation(document jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_root_violation text;
  v_nodes integer;
  v_text_length integer;
  v_max_depth integer;
  v_first text;
begin
  if document is null then
    return 'document_required';
  end if;

  if jsonb_typeof(document) <> 'object' then
    return 'document_not_object';
  end if;

  if char_length(document::text) > 512000 then
    return 'document_too_large';
  end if;

  if (document->>'schemaVersion') is distinct from '1' then
    return 'unsupported_schema_version';
  end if;

  if (select count(*) from pg_catalog.jsonb_object_keys(document) as key
       where key not in ('schemaVersion', 'doc')) > 0 then
    return 'unexpected_document_keys';
  end if;

  if jsonb_typeof(document->'doc') is distinct from 'object' then
    return 'document_root_required';
  end if;

  if (document->'doc'->>'type') is distinct from 'doc' then
    return 'document_root_type';
  end if;

  v_root_violation := coalesce(
    private.tiptap_node_violation(document->'doc'),
    private.tiptap_attrs_violation(document->'doc'),
    private.tiptap_marks_violation(document->'doc')
  );
  if v_root_violation is not null then
    return v_root_violation;
  end if;

  with recursive walk as (
    select
      1 as depth,
      document->'doc' as node,
      null::text as parent_type,
      array[0]::integer[] as path,
      null::text as violation
    union all
    select
      w.depth + 1,
      child.value,
      w.node->>'type',
      w.path || child.ordinality::integer,
      coalesce(
        private.tiptap_node_violation(child.value),
        private.tiptap_attrs_violation(child.value),
        private.tiptap_marks_violation(child.value),
        case
          when private.tiptap_child_allowed(w.node->>'type', child.value->>'type') then null
          else 'invalid_nesting'
        end
      )
    from walk w
    cross join lateral pg_catalog.jsonb_array_elements(
      case
        when jsonb_typeof(w.node->'content') = 'array' then w.node->'content'
        else '[]'::jsonb
      end
    ) with ordinality as child(value, ordinality)
    where w.depth < 65
  )
  select count(*),
         coalesce(sum(char_length(coalesce(node->>'text', ''))), 0),
         coalesce(max(depth), 0),
         (pg_catalog.array_agg(violation order by path)
            filter (where violation is not null))[1]
    into v_nodes, v_text_length, v_max_depth, v_first
    from walk;

  if v_max_depth > 64 then
    return 'document_too_deep';
  end if;

  if v_nodes > 2000 then
    return 'document_too_many_nodes';
  end if;

  if v_text_length > 512000 then
    return 'document_too_much_text';
  end if;

  return v_first;
end;
$$;

comment on function private.rich_doc_violation(jsonb) is
  'Returns null for a C08-compliant personal document, otherwise a machine-readable violation code.';

create or replace function private.assert_rich_doc(document jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_violation text;
begin
  v_violation := private.rich_doc_violation(document);
  if v_violation is not null then
    raise exception 'invalid personal document'
      using errcode = 'SY005', detail = 'rich_doc:' || v_violation;
  end if;
end;
$$;

comment on function private.assert_rich_doc(jsonb) is
  'Raises SY005 (detail rich_doc:<code>) when a personal document violates the C08 v1 profile.';

-- Plain-text extraction used to derive a title for a Self-Observation (C03).
create or replace function private.rich_doc_plain_text(document jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  with recursive walk as (
    select document->'doc' as node, array[0]::integer[] as path
    union all
    select
      child.value,
      w.path || child.ordinality::integer
    from walk w
    cross join lateral pg_catalog.jsonb_array_elements(
      case
        when jsonb_typeof(w.node->'content') = 'array' then w.node->'content'
        else '[]'::jsonb
      end
    ) with ordinality as child(value, ordinality)
    where pg_catalog.cardinality(w.path) < 65
  )
  select nullif(btrim(regexp_replace(pg_catalog.string_agg(part, ' ' order by path), '\s+', ' ', 'g')), '')
  from (
    select path, coalesce(node->>'text', node->'attrs'->>'latex') as part
    from walk
    where coalesce(node->>'text', node->'attrs'->>'latex') is not null
  ) parts;
$$;

comment on function private.rich_doc_plain_text(jsonb) is
  'Concatenated text and LaTeX of a personal document, used for derived titles and safe search text.';

-- -----------------------------------------------------------------------------
-- 2. public.observations
-- -----------------------------------------------------------------------------

create table public.observations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  created_by uuid not null,
  kind text not null,
  origin text not null,
  title text not null,
  safe_summary text not null default '',
  raw_context jsonb,
  dimension text,
  tags text[] not null default '{}',
  status text not null default 'draft',
  active_revision_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint observations_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint observations_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint observations_id_tenant_key unique (workspace_id, id),
  constraint observations_kind_check
    check (kind in ('standard', 'self_observation')),
  constraint observations_origin_check
    check (origin in ('manual', 'ai_generated', 'self_observation')),
  constraint observations_title_check
    check (char_length(btrim(title)) between 1 and 160),
  constraint observations_safe_summary_check
    check (char_length(safe_summary) <= 2000),
  constraint observations_dimension_check
    check (dimension is null
           or char_length(btrim(dimension)) between 1 and 64),
  constraint observations_tags_check check (private.tags_within_limits(tags)),
  constraint observations_status_check
    check (status in ('draft', 'ready', 'archived')),
  constraint observations_version_check check (version > 0),
  constraint observations_timestamps_check check (updated_at >= created_at),
  -- Self-Observation and personal origin are the same fact (D03).
  constraint observations_kind_origin_check
    check ((kind = 'self_observation') = (origin = 'self_observation')),
  -- raw_context is personal content and may never appear on a formal node.
  constraint observations_raw_context_kind_check
    check (kind = 'self_observation' or raw_context is null),
  constraint observations_raw_context_object_check
    check (raw_context is null or jsonb_typeof(raw_context) = 'object')
);

comment on table public.observations is
  'Graph nodes. kind/origin use the database vocabulary from C03; the browser sees observation|self-observation. raw_context is personal, never generated text.';
comment on column public.observations.safe_summary is
  'Safe preview text for the graph. Never the personal raw context or Stage 2 content.';
comment on column public.observations.active_revision_id is
  'Pointer to the current private revision. Its composite FK is added in migration 003 once the revision tables exist.';

create index observations_workspace_updated_idx
  on public.observations (workspace_id, updated_at desc, id desc);
create index observations_workspace_kind_status_idx
  on public.observations (workspace_id, kind, status);

create or replace function private.enforce_observation_raw_context()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.raw_context is not null then
    perform private.assert_rich_doc(new.raw_context);
  end if;
  return new;
end;
$$;

create trigger observations_raw_context_guard
  before insert or update of raw_context on public.observations
  for each row execute function private.enforce_observation_raw_context();

-- -----------------------------------------------------------------------------
-- 3. public.connections
-- -----------------------------------------------------------------------------

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  created_by uuid not null,
  kind text not null,
  title text,
  safe_summary text not null default '',
  rationale text,
  style jsonb,
  status text not null default 'draft',
  active_revision_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint connections_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint connections_created_by_fk
    foreign key (created_by) references auth.users (id),
  constraint connections_id_tenant_key unique (workspace_id, id),
  constraint connections_kind_check
    check (kind in ('structured', 'self_string')),
  -- A structured Connection needs a title; a Self-String title is optional.
  constraint connections_title_check
    check (title is null or char_length(btrim(title)) between 1 and 160),
  constraint connections_title_kind_check
    check (kind = 'self_string' or title is not null),
  constraint connections_safe_summary_check
    check (char_length(safe_summary) <= 2000),
  -- rationale and style are personal relationship content only, and the browser
  -- contract requires both on a Self-String.
  constraint connections_rationale_check
    check (rationale is null
           or char_length(btrim(rationale)) between 1 and 10000),
  constraint connections_rationale_required_check
    check (kind <> 'self_string' or rationale is not null),
  constraint connections_rationale_kind_check
    check (kind = 'self_string' or rationale is null),
  constraint connections_style_kind_check
    check (kind = 'self_string' or style is null),
  constraint connections_style_required_check
    check (kind <> 'self_string' or style is not null),
  constraint connections_style_shape_check
    check (private.link_style_is_valid(style)),
  constraint connections_status_check
    check (status in ('draft', 'ready', 'archived')),
  constraint connections_version_check check (version > 0),
  constraint connections_timestamps_check check (updated_at >= created_at)
);

comment on table public.connections is
  'Graph relationships. structured = Connection (>= 2 members), self_string = Self-String (exactly 2). Members live in connection_members, never as source/target pairs.';

create index connections_workspace_updated_idx
  on public.connections (workspace_id, updated_at desc, id desc);
create index connections_workspace_kind_status_idx
  on public.connections (workspace_id, kind, status);

-- -----------------------------------------------------------------------------
-- 4. public.connection_members
-- -----------------------------------------------------------------------------
-- Ordered membership. The primary key makes duplicate members structurally
-- impossible; the ordinal key plus the contiguity guard keeps the order
-- deterministic for `memberIds` (C03).
-- -----------------------------------------------------------------------------

create table public.connection_members (
  workspace_id uuid not null,
  connection_id uuid not null,
  observation_id uuid not null,
  ordinal integer not null,
  role text,
  created_at timestamptz not null default now(),
  constraint connection_members_pkey
    primary key (workspace_id, connection_id, observation_id),
  constraint connection_members_ordinal_key
    unique (workspace_id, connection_id, ordinal),
  constraint connection_members_ordinal_check
    check (ordinal >= 0 and ordinal < 64),
  constraint connection_members_role_check
    check (role is null or char_length(btrim(role)) between 1 and 32),
  constraint connection_members_connection_fk
    foreign key (workspace_id, connection_id)
    references public.connections (workspace_id, id) on delete cascade,
  -- Permanent entity deletion must be explicit: archive first (D03).
  constraint connection_members_observation_fk
    foreign key (workspace_id, observation_id)
    references public.observations (workspace_id, id) on delete restrict
);

comment on table public.connection_members is
  'Ordered relationship membership with composite tenant FKs, so a cross-workspace member can never be stored.';

create index connection_members_reverse_idx
  on public.connection_members (workspace_id, observation_id, connection_id);

-- Cardinality and ordinal contiguity are checked by a deferrable constraint
-- trigger so a multi-row transaction is validated once at commit.
create or replace function private.connection_membership_violation(
  p_workspace_id uuid,
  p_connection_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_count integer;
  v_min integer;
  v_max integer;
  v_distinct integer;
begin
  select c.kind into v_kind
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.id = p_connection_id;

  -- Parent already removed (cascade or purge): nothing to validate.
  if v_kind is null then
    return null;
  end if;

  select count(*),
         coalesce(min(ordinal), 0),
         coalesce(max(ordinal), -1),
         count(distinct ordinal)
    into v_count, v_min, v_max, v_distinct
    from public.connection_members m
   where m.workspace_id = p_workspace_id
     and m.connection_id = p_connection_id;

  if v_kind = 'self_string' then
    if v_count <> 2 then
      return 'member_count';
    end if;
  elsif v_count < 2 or v_count > 12 then
    return 'member_count';
  end if;

  if v_min <> 0 or v_max <> v_count - 1 or v_distinct <> v_count then
    return 'member_ordinals';
  end if;

  return null;
end;
$$;

comment on function private.connection_membership_violation(uuid, uuid) is
  'Returns null when membership satisfies D03 (self-string exactly 2, structured 2..12, ordinals 0..n-1 unique), otherwise a violation code.';

create or replace function private.raise_membership_violation(violation text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if violation = 'member_count' then
    raise exception 'relationship member count is invalid'
      using errcode = 'SY005', detail = 'connection_member_count';
  elsif violation = 'member_ordinals' then
    raise exception 'relationship member ordinals must be contiguous from zero'
      using errcode = 'SY005', detail = 'connection_member_ordinals';
  end if;
end;
$$;

create or replace function private.connection_members_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_connection_id uuid;
begin
  if tg_op = 'DELETE' then
    v_workspace_id := old.workspace_id;
    v_connection_id := old.connection_id;
  else
    v_workspace_id := new.workspace_id;
    v_connection_id := new.connection_id;
  end if;

  -- Serialize concurrent membership writers on the parent row. Under READ
  -- COMMITTED the following count runs on a fresh snapshot after any wait, so a
  -- second concurrent writer cannot slip an extra member past the check.
  perform 1
    from public.connections c
   where c.workspace_id = v_workspace_id
     and c.id = v_connection_id
     for share;

  perform private.raise_membership_violation(
    private.connection_membership_violation(v_workspace_id, v_connection_id)
  );

  return null;
end;
$$;

create constraint trigger connection_members_guard
  after insert or update or delete on public.connection_members
  deferrable initially deferred
  for each row execute function private.connection_members_guard();

create or replace function private.connection_kind_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
    from public.connections c
   where c.workspace_id = new.workspace_id
     and c.id = new.id
     for update;

  perform private.raise_membership_violation(
    private.connection_membership_violation(new.workspace_id, new.id)
  );

  return null;
end;
$$;

create constraint trigger connections_kind_guard
  after update of kind on public.connections
  deferrable initially deferred
  for each row execute function private.connection_kind_guard();

revoke all on function private.connection_membership_violation(uuid, uuid) from public;
revoke all on function private.connection_membership_violation(uuid, uuid)
  from anon, authenticated;
revoke all on function private.raise_membership_violation(text) from public;
revoke all on function private.raise_membership_violation(text)
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Row level security and grants
-- -----------------------------------------------------------------------------
-- Browser roles read their own workspace and nothing else. There is no INSERT,
-- UPDATE or DELETE grant on the graph tables: every write goes through a narrow
-- RPC (migration 004) that verifies membership, idempotency and versions. That is
-- what stops a direct Data API call from bypassing the membership guard.
-- -----------------------------------------------------------------------------

alter table public.observations enable row level security;
alter table public.connections enable row level security;
alter table public.connection_members enable row level security;

revoke all on table public.observations from anon, authenticated;
revoke all on table public.connections from anon, authenticated;
revoke all on table public.connection_members from anon, authenticated;

grant select on table public.observations to authenticated;
grant select on table public.connections to authenticated;
grant select on table public.connection_members to authenticated;

grant select, insert, update, delete on table public.observations to service_role;
grant select, insert, update, delete on table public.connections to service_role;
grant select, insert, update, delete on table public.connection_members to service_role;

create policy observations_read_workspace
  on public.observations
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

create policy connections_read_workspace
  on public.connections
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

create policy connection_members_read_workspace
  on public.connection_members
  for select
  to authenticated
  using (private.is_workspace_member(workspace_id));

commit;
