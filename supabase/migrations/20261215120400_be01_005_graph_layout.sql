-- =============================================================================
-- Symposium BE-01 / migration group 005 — graph layout
-- -----------------------------------------------------------------------------
-- Implements the layout portion of SYMPOSIUM_DATABASE_GUIDE.md D06:
--   public.graph_layouts, public.graph_layout_positions,
--   api.get_layout, api.patch_layout, api.get_graph_snapshot.
--
-- A layout is per workspace, per user and per view. Updates are versioned
-- patches of the changed positions only, so a drag never replaces the whole
-- graph and two tabs cannot silently overwrite unseen nodes. Coordinates are
-- finite and bounded; the renderer's React Flow geometry is never stored.
--
-- Full graph services (membership edits, archive, clusters, search) belong to
-- BE-03. The snapshot below is the safe read projection the repository contract
-- needs: it contains no research, no sources and no Stage 2 content.
-- =============================================================================

begin;

create or replace function private.viewport_is_valid(viewport jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select viewport is null
    or (
      jsonb_typeof(viewport) = 'object'
      and (select count(*) from pg_catalog.jsonb_object_keys(viewport)) = 3
      and viewport ? 'x' and viewport ? 'y' and viewport ? 'zoom'
      and jsonb_typeof(viewport->'x') = 'number'
      and jsonb_typeof(viewport->'y') = 'number'
      and jsonb_typeof(viewport->'zoom') = 'number'
      and abs((viewport->>'x')::numeric) <= 1000000
      and abs((viewport->>'y')::numeric) <= 1000000
      and (viewport->>'zoom')::numeric > 0
      and (viewport->>'zoom')::numeric <= 8
    );
$$;

comment on function private.viewport_is_valid(jsonb) is
  'Finite, bounded {x, y, zoom<=8} viewport metadata for a graph layout.';

create table public.graph_layouts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  view_key text not null,
  viewport jsonb not null default '{"x": 0, "y": 0, "zoom": 1}'::jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint graph_layouts_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint graph_layouts_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint graph_layouts_scope_key unique (workspace_id, user_id, view_key),
  constraint graph_layouts_id_tenant_key unique (workspace_id, id),
  constraint graph_layouts_view_key_check
    check (view_key in ('canvas', 'focus', 'cluster', 'sphere')),
  constraint graph_layouts_viewport_check
    check (private.viewport_is_valid(viewport)),
  constraint graph_layouts_version_check check (version > 0),
  constraint graph_layouts_timestamps_check check (updated_at >= created_at)
);

comment on table public.graph_layouts is
  'One layout per workspace, user and view. Versions drive optimistic concurrency; viewport holds finite camera metadata.';

create table public.graph_layout_positions (
  workspace_id uuid not null,
  layout_id uuid not null,
  observation_id uuid not null,
  x double precision not null,
  y double precision not null,
  pinned boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint graph_layout_positions_pkey
    primary key (workspace_id, layout_id, observation_id),
  constraint graph_layout_positions_layout_fk
    foreign key (workspace_id, layout_id)
    references public.graph_layouts (workspace_id, id) on delete cascade,
  constraint graph_layout_positions_observation_fk
    foreign key (workspace_id, observation_id)
    references public.observations (workspace_id, id) on delete cascade,
  -- x = x rejects NaN; the bound rejects +/-Infinity as well as runaway values.
  constraint graph_layout_positions_coordinate_check
    check (x = x and abs(x) <= 1000000 and y = y and abs(y) <= 1000000)
);

comment on table public.graph_layout_positions is
  'Per-node placement inside one layout. Composite tenant FKs keep a position inside its own workspace.';

create index graph_layouts_user_idx
  on public.graph_layouts (workspace_id, user_id);

-- -----------------------------------------------------------------------------
-- 2. Layout RPCs
-- -----------------------------------------------------------------------------

create or replace function private.layout_dto(row_in public.graph_layouts)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'id', l.id,
    'viewKey', l.view_key,
    'positions', coalesce((
      select pg_catalog.jsonb_object_agg(
               p.observation_id,
               pg_catalog.jsonb_build_object(
                 'x', p.x,
                 'y', p.y,
                 'pinned', p.pinned
               )
             )
        from public.graph_layout_positions p
       where p.workspace_id = l.workspace_id
         and p.layout_id = l.id
    ), '{}'::jsonb),
    'viewport', l.viewport,
    'version', l.version,
    'updatedAt', private.iso_utc(l.updated_at)
  )
  from public.graph_layouts l
  where l.workspace_id = row_in.workspace_id
    and l.id = row_in.id;
$$;

revoke all on function private.layout_dto(public.graph_layouts) from public;
revoke all on function private.layout_dto(public.graph_layouts) from anon, authenticated;

create or replace function api.get_layout(
  p_workspace_id uuid,
  p_view_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.graph_layouts;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_view_key is null or p_view_key not in ('canvas', 'focus', 'cluster', 'sphere') then
    raise exception 'unsupported graph view'
      using errcode = 'SY006', detail = 'invalid_view_key';
  end if;

  insert into public.graph_layouts (workspace_id, user_id, view_key)
  values (p_workspace_id, v_uid, p_view_key)
  on conflict (workspace_id, user_id, view_key) do nothing;

  select * into v_row
    from public.graph_layouts l
   where l.workspace_id = p_workspace_id
     and l.user_id = v_uid
     and l.view_key = p_view_key;

  return private.layout_dto(v_row);
end;
$$;

comment on function api.get_layout(uuid, text) is
  'Returns the caller layout for a view, creating version 1 on first use. Layouts are never shared between users.';

revoke all on function api.get_layout(uuid, text) from public;
revoke all on function api.get_layout(uuid, text) from anon;
grant execute on function api.get_layout(uuid, text) to authenticated, service_role;

create or replace function api.patch_layout(
  p_workspace_id uuid,
  p_view_key text,
  p_expected_version integer,
  p_positions jsonb,
  p_viewport jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.graph_layouts;
  v_viewport jsonb;
  v_count integer;
  v_distinct integer;
  v_found integer;
begin
  perform private.require_workspace_member(p_workspace_id);

  if p_view_key is null or p_view_key not in ('canvas', 'focus', 'cluster', 'sphere') then
    raise exception 'unsupported graph view'
      using errcode = 'SY006', detail = 'invalid_view_key';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required'
      using errcode = 'SY006', detail = 'expected_version_required';
  end if;

  if jsonb_typeof(p_positions) is distinct from 'array' then
    raise exception 'positions must be an array'
      using errcode = 'SY006', detail = 'invalid_positions';
  end if;

  if exists (
    select 1
      from pg_catalog.jsonb_array_elements(p_positions) as e(value)
     where jsonb_typeof(e.value) <> 'object'
        or not private.jsonb_keys_are(
             e.value, array['observationId', 'x', 'y', 'pinned'])
        or (e.value->>'observationId')
           !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(e.value->'x') is distinct from 'number'
        or jsonb_typeof(e.value->'y') is distinct from 'number'
        or abs((e.value->>'x')::numeric) > 1000000
        or abs((e.value->>'y')::numeric) > 1000000
        or ((e.value ? 'pinned') and jsonb_typeof(e.value->'pinned') <> 'boolean')
  ) then
    raise exception 'positions must be finite coordinates inside the graph bounds'
      using errcode = 'SY005', detail = 'invalid_position_coordinates';
  end if;

  select count(*), count(distinct (e.value->>'observationId')::uuid)
    into v_count, v_distinct
    from pg_catalog.jsonb_array_elements(p_positions) as e(value);

  if v_count <> v_distinct then
    raise exception 'each node may appear once per layout patch'
      using errcode = 'SY005', detail = 'duplicate_positions';
  end if;

  select count(*) into v_found
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.id in (
       select (e.value->>'observationId')::uuid
         from pg_catalog.jsonb_array_elements(p_positions) as e(value)
     );

  if v_found <> v_count then
    raise exception 'every positioned node must exist in this workspace'
      using errcode = 'SY005', detail = 'unknown_layout_node';
  end if;

  if p_viewport is not null and jsonb_typeof(p_viewport) <> 'null' then
    if not private.viewport_is_valid(p_viewport) then
      raise exception 'invalid viewport metadata'
        using errcode = 'SY005', detail = 'invalid_viewport';
    end if;
    v_viewport := p_viewport;
  end if;

  select * into v_row
    from public.graph_layouts l
   where l.workspace_id = p_workspace_id
     and l.user_id = v_uid
     and l.view_key = p_view_key
     for update;

  if v_row.id is null then
    raise exception 'layout not found'
      using errcode = 'SY003', detail = 'layout_not_found';
  end if;

  if v_row.version <> p_expected_version then
    raise exception 'layout was modified by another session'
      using errcode = 'SY004', detail = 'stale_version';
  end if;

  insert into public.graph_layout_positions (
    workspace_id, layout_id, observation_id, x, y, pinned
  )
  select p_workspace_id,
         v_row.id,
         (e.value->>'observationId')::uuid,
         (e.value->>'x')::double precision,
         (e.value->>'y')::double precision,
         coalesce((e.value->'pinned')::boolean, false)
    from pg_catalog.jsonb_array_elements(p_positions) as e(value)
  on conflict (workspace_id, layout_id, observation_id) do update
     set x = excluded.x,
         y = excluded.y,
         pinned = excluded.pinned,
         updated_at = now();

  update public.graph_layouts l
     set viewport = coalesce(v_viewport, l.viewport),
         version = l.version + 1,
         updated_at = now()
   where l.workspace_id = p_workspace_id
     and l.id = v_row.id
  returning * into v_row;

  return private.layout_dto(v_row);
end;
$$;

comment on function api.patch_layout(uuid, text, integer, jsonb, jsonb) is
  'Versioned batch layout patch. Only the changed positions are written; a stale expectedVersion raises SY004 and an invalid member rolls the whole patch back.';

revoke all on function api.patch_layout(uuid, text, integer, jsonb, jsonb) from public;
revoke all on function api.patch_layout(uuid, text, integer, jsonb, jsonb) from anon;
grant execute on function api.patch_layout(uuid, text, integer, jsonb, jsonb)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Safe graph snapshot
-- -----------------------------------------------------------------------------
-- The graph read projection: safe node/link metadata, live positions and totals.
-- It never touches revisions or sources, so it cannot leak Stage 2. Archived
-- records and relationships with an archived or missing member are excluded, so
-- the renderer never receives a dangling endpoint (C03).
-- -----------------------------------------------------------------------------

create or replace function api.get_graph_snapshot(
  p_workspace_id uuid,
  p_view_key text default 'canvas'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nodes jsonb;
  v_relationships jsonb;
  v_layout jsonb;
  v_node_count integer;
  v_relationship_count integer;
begin
  perform private.require_workspace_member(p_workspace_id);

  v_layout := api.get_layout(p_workspace_id, coalesce(p_view_key, 'canvas'));

  select count(*) into v_node_count
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.status <> 'archived';

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'id', o.id,
             'kind', case o.kind when 'standard' then 'observation' else 'self-observation' end,
             'origin', o.origin,
             'title', o.title,
             'safeSummary', o.safe_summary,
             'dimension', o.dimension,
             'tags', pg_catalog.to_jsonb(o.tags),
             'linkCount', (
               select count(*)
                 from public.connection_members m
                 join public.connections c
                   on c.workspace_id = m.workspace_id
                  and c.id = m.connection_id
                where m.workspace_id = p_workspace_id
                  and m.observation_id = o.id
                  and c.status <> 'archived'
             ),
             'status', o.status
           ) order by o.updated_at desc, o.id
         ), '[]'::jsonb)
    into v_nodes
    from public.observations o
   where o.workspace_id = p_workspace_id
     and o.status <> 'archived';

  select count(*) into v_relationship_count
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived'
     and (select count(*) from public.connection_members m
           where m.workspace_id = c.workspace_id and m.connection_id = c.id) >= 2
     and not exists (
       select 1
         from public.connection_members m
         join public.observations o
           on o.workspace_id = m.workspace_id
          and o.id = m.observation_id
        where m.workspace_id = c.workspace_id
          and m.connection_id = c.id
          and o.status = 'archived'
     );

  select coalesce(pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'id', c.id,
             'kind', case c.kind when 'structured' then 'connection' else 'self-string' end,
             'title', c.title,
             'safeSummary', c.safe_summary,
             'memberIds', (
               select pg_catalog.jsonb_agg(m.observation_id order by m.ordinal)
                 from public.connection_members m
                where m.workspace_id = c.workspace_id
                  and m.connection_id = c.id
             ),
             'style', c.style,
             'status', c.status
           ) order by c.updated_at desc, c.id
         ), '[]'::jsonb)
    into v_relationships
    from public.connections c
   where c.workspace_id = p_workspace_id
     and c.status <> 'archived'
     and (select count(*) from public.connection_members m
           where m.workspace_id = c.workspace_id and m.connection_id = c.id) >= 2
     and not exists (
       select 1
         from public.connection_members m
         join public.observations o
           on o.workspace_id = m.workspace_id
          and o.id = m.observation_id
        where m.workspace_id = c.workspace_id
          and m.connection_id = c.id
          and o.status = 'archived'
     );

  return pg_catalog.jsonb_build_object(
    'nodes', v_nodes,
    'relationships', v_relationships,
    'layout', v_layout,
    'counts', pg_catalog.jsonb_build_object(
      'nodes', v_node_count,
      'relationships', v_relationship_count
    ),
    'nextCursor', null::text
  );
end;
$$;

comment on function api.get_graph_snapshot(uuid, text) is
  'Safe graph read: node/link metadata, live positions and totals. No revisions, no sources, no Stage 2.';

revoke all on function api.get_graph_snapshot(uuid, text) from public;
revoke all on function api.get_graph_snapshot(uuid, text) from anon;
grant execute on function api.get_graph_snapshot(uuid, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Row level security and grants
-- -----------------------------------------------------------------------------
-- A layout is private to its owning user, so the read policy is the owner check
-- rather than the workspace membership helper. Writes go through the RPCs only.
-- -----------------------------------------------------------------------------

alter table public.graph_layouts enable row level security;
alter table public.graph_layout_positions enable row level security;

revoke all on table public.graph_layouts from anon, authenticated;
revoke all on table public.graph_layout_positions from anon, authenticated;

grant select on table public.graph_layouts to authenticated;
grant select on table public.graph_layout_positions to authenticated;

grant select, insert, update, delete on table public.graph_layouts to service_role;
grant select, insert, update, delete on table public.graph_layout_positions to service_role;

create policy graph_layouts_select_own
  on public.graph_layouts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy graph_layout_positions_select_own
  on public.graph_layout_positions
  for select
  to authenticated
  using (exists (
    select 1
      from public.graph_layouts l
     where l.workspace_id = graph_layout_positions.workspace_id
       and l.id = graph_layout_positions.layout_id
       and l.user_id = (select auth.uid())
  ));

commit;
