-- =============================================================================
-- Symposium BE-02 / migration group 007 — authentication, authorization and
-- PostgreSQL security hardening
-- -----------------------------------------------------------------------------
-- Implements the database side of BE-02 (SYMPOSIUM_DATABASE_GUIDE.md D02):
--   * recoverable idempotent account provisioning (profile + private workspace
--     + owner membership, repairing partial provisioning states);
--   * `api.get_session_context()` — the authenticated, allowlisted session/profile
--     context used by the server auth layer;
--   * stricter graph-layout RLS (personal layout must also belong to a workspace
--     the actor is a member of);
--   * workspace identity immutability (id/owner_id/created_at never reassignable);
--   * explicit function privileges: no default PUBLIC execute on private
--     helpers/trigger functions, while preserving the narrow RLS helper grant.
--
-- Existing BE-01 tables, constraints, foreign keys, migrations 001–006 and the
-- `private`/`api` schema boundaries are preserved. No table is dropped.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Recoverable account provisioning
-- -----------------------------------------------------------------------------
-- The BE-01 function already serialized concurrent attempts with an advisory
-- lock. BE-02 strengthens recovery: an existing profile is never re-inserted
-- (so a retry with different metadata cannot fail on username uniqueness), and
-- an existing owned workspace gets its missing owner membership repaired. The
-- profile + workspace + owner membership still commit in one transaction.
-- -----------------------------------------------------------------------------

create or replace function private.provision_account(
  p_user_id uuid,
  p_username text,
  p_workspace_id uuid,
  p_workspace_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
  v_profile_exists boolean;
begin
  if p_user_id is null then
    raise exception 'unauthenticated'
      using errcode = 'SY001', detail = 'no_verified_session';
  end if;

  if p_username is null
     or p_username <> lower(p_username)
     or p_username !~ '^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$' then
    raise exception 'invalid username'
      using errcode = 'SY005', detail = 'invalid_username';
  end if;

  if p_workspace_name is null
     or char_length(btrim(p_workspace_name)) not between 1 and 120 then
    raise exception 'invalid workspace name'
      using errcode = 'SY005', detail = 'invalid_workspace_name';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.bootstrap:' || p_user_id::text, 0)
  );

  select exists (
    select 1 from public.profiles p where p.user_id = p_user_id
  ) into v_profile_exists;

  if not v_profile_exists then
    insert into public.profiles (user_id, username)
    values (p_user_id, p_username);
  end if;

  select w.id into v_workspace_id
    from public.workspaces w
   where w.owner_id = p_user_id;

  if v_workspace_id is null then
    v_workspace_id := coalesce(p_workspace_id, pg_catalog.gen_random_uuid());
    insert into public.workspaces (id, owner_id, name)
    values (v_workspace_id, p_user_id, btrim(p_workspace_name));
  end if;

  -- Recovery: an interrupted earlier bootstrap may have left a workspace
  -- without its owner membership. Repair it idempotently.
  insert into private.workspace_members as wm (workspace_id, user_id, role)
  values (v_workspace_id, p_user_id, 'owner')
  on conflict (workspace_id, user_id)
  do update set role = 'owner'
  where wm.role <> 'owner';

  return v_workspace_id;
end;
$$;

comment on function private.provision_account(uuid, text, uuid, text) is
  'Idempotent, transactional account provisioning: profile + private workspace + owner membership. Repairs a missing owner membership on retry. Used by api.bootstrap_account and the deterministic local seed.';

-- -----------------------------------------------------------------------------
-- 2. Workspace identity immutability
-- -----------------------------------------------------------------------------
-- Browser roles have no UPDATE grant or policy on workspaces, but a future
-- migration must not be able to silently reassign ownership. The trigger is a
-- defense-in-depth guard for every role.
-- -----------------------------------------------------------------------------

create or replace function private.enforce_workspace_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id
     or new.owner_id <> old.owner_id
     or new.created_at <> old.created_at then
    raise exception 'workspace identity is immutable'
      using errcode = 'SY002', detail = 'immutable_workspace_identity';
  end if;
  return new;
end;
$$;

comment on function private.enforce_workspace_identity() is
  'Prevents workspace id, owner_id and created_at reassignment on UPDATE.';

create trigger workspaces_identity_guard
  before update on public.workspaces
  for each row execute function private.enforce_workspace_identity();

-- -----------------------------------------------------------------------------
-- 3. Authenticated session context RPC
-- -----------------------------------------------------------------------------
-- Returns only the actor's own safe profile/workspace/role metadata. The actor
-- is always derived from auth.uid(); no caller-supplied user or workspace id is
-- accepted. Returns NULL when the authenticated account has not been provisioned
-- yet, so the server can run the idempotent bootstrap and recover.
-- -----------------------------------------------------------------------------

create or replace function api.get_session_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'unauthenticated'
      using errcode = 'SY001', detail = 'no_verified_session';
  end if;

  select pg_catalog.jsonb_build_object(
    'userId', p.user_id,
    'username', p.username,
    'bio', p.bio,
    'avatarPath', p.avatar_path,
    'profileVersion', p.version,
    'profileCreatedAt', private.iso_utc(p.created_at),
    'profileUpdatedAt', private.iso_utc(p.updated_at),
    'workspaceId', w.id,
    'workspaceName', w.name,
    'role', m.role
  )
    into v_result
    from public.profiles p
    join private.workspace_members m on m.user_id = p.user_id
    join public.workspaces w on w.id = m.workspace_id
   where p.user_id = v_uid
   order by case m.role when 'owner' then 0 else 1 end,
            w.created_at
   limit 1;

  return v_result;
end;
$$;

comment on function api.get_session_context() is
  'Safe session context for the authenticated actor: own profile, one private workspace and role. Derived from auth.uid(); returns NULL until provisioned.';

revoke all on function api.get_session_context() from public;
revoke all on function api.get_session_context() from anon;
grant execute on function api.get_session_context()
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Stricter personal-layout RLS
-- -----------------------------------------------------------------------------
-- A layout is personal (user_id = auth.uid()) *and* must belong to a workspace
-- the actor is actually a member of. This blocks a future write bug from
-- exposing a layout row that points at another workspace.
-- -----------------------------------------------------------------------------

drop policy if exists graph_layouts_select_own on public.graph_layouts;
create policy graph_layouts_select_own
  on public.graph_layouts
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and private.is_workspace_member(workspace_id)
  );

drop policy if exists graph_layout_positions_select_own on public.graph_layout_positions;
create policy graph_layout_positions_select_own
  on public.graph_layout_positions
  for select
  to authenticated
  using (
    private.is_workspace_member(workspace_id)
    and exists (
      select 1
        from public.graph_layouts l
       where l.workspace_id = graph_layout_positions.workspace_id
         and l.id = graph_layout_positions.layout_id
         and l.user_id = (select auth.uid())
    )
  );

-- -----------------------------------------------------------------------------
-- 5. Explicit function privileges (deny by default)
-- -----------------------------------------------------------------------------
-- BE-01 revoked helper functions individually, but functions created without an
-- explicit REVOKE inherit PostgreSQL's PUBLIC EXECUTE default. Since the
-- authenticated role has USAGE on `private` (needed by the RLS membership
-- helper), remove default execution from every private function and re-grant
-- only the exact helpers that must stay callable. Public/api function defaults
-- are also locked down for future migrations; existing api RPC grants remain.
-- -----------------------------------------------------------------------------

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated',
      v_function
    );
  end loop;
end;
$$;

revoke all on function private.provision_account(uuid, text, uuid, text) from public;
revoke all on function private.provision_account(uuid, text, uuid, text) from anon, authenticated;
grant execute on function private.provision_account(uuid, text, uuid, text)
  to service_role;

revoke all on function private.is_workspace_member(uuid) from public;
revoke all on function private.is_workspace_member(uuid) from anon;
grant execute on function private.is_workspace_member(uuid)
  to authenticated, service_role;

revoke all on function private.require_workspace_member(uuid) from public;
revoke all on function private.require_workspace_member(uuid) from anon, authenticated;
grant execute on function private.require_workspace_member(uuid) to service_role;

revoke all on function private.purge_expired_idempotency(timestamptz) from public;
revoke all on function private.purge_expired_idempotency(timestamptz) from anon, authenticated;
grant execute on function private.purge_expired_idempotency(timestamptz) to service_role;

alter default privileges in schema private revoke execute on functions from public;
alter default privileges in schema api revoke execute on functions from public;

commit;


