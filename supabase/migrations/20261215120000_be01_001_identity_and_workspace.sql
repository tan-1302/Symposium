-- =============================================================================
-- Symposium BE-01 / migration group 001 — identity and workspace
-- -----------------------------------------------------------------------------
-- Implements the documented foundation of SYMPOSIUM_DATABASE_GUIDE.md D02:
--   auth.users (Supabase-managed), public.profiles, public.workspaces,
--   private.workspace_members, the membership helper and the signup bootstrap
--   transaction.
--
-- Security model (D01/D09):
--   * `public`  — ordinary scoped resources. Deny-by-default: every migration
--                 revokes first and then grants exactly what a role may read.
--   * `private` — membership, revisions, sources, reveals and idempotency.
--                 Never exposed to the Data API; USAGE only (so policy helpers
--                 can be executed), never table privileges.
--   * `api`     — narrow security-definer RPCs. Writes that need invariants are
--                 only reachable here; browser roles keep read-only grants.
--
-- One private workspace per account is enforced by public.workspaces.owner_id
-- being unique. A member row carries the role; exactly one `owner` may exist per
-- workspace (partial unique index).
--
-- Complete authentication flows, SSR session handling and the signup UI belong
-- to BE-02. This migration only provides the transactional foundation they use.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Schemas and the error-code catalogue
-- -----------------------------------------------------------------------------
-- Every RPC in this repository raises a typed SQLSTATE so the server adapter can
-- map a database failure onto the shared `SymposiumError` codes without parsing
-- message text (see src/server/database/errors.ts):
--
--   SY001 -> unauthenticated  (401)  no verified actor in the session
--   SY002 -> forbidden        (403)  actor is authenticated but not permitted
--   SY003 -> not_found        (404)  absent, or belongs to another workspace
--   SY004 -> conflict         (409)  stale version or idempotency mismatch
--   SY005 -> validation       (422)  domain/schema validation failure
--   SY006 -> invalid_request  (400)  structurally invalid request payload
-- -----------------------------------------------------------------------------

create schema if not exists private;
create schema if not exists api;

comment on schema private is
  'Symposium internal schema (membership, revisions, sources, reveals, idempotency). Never exposed through the Data API; not authorization by itself.';
comment on schema api is
  'Symposium narrow RPC entry points. Security definer, membership-verifying, explicitly granted.';

revoke all on schema private from public;
revoke all on schema private from anon;
revoke all on schema private from authenticated;
grant usage on schema private to authenticated, service_role;

revoke all on schema api from public;
revoke all on schema api from anon;
grant usage on schema api to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Shared trigger: updated_at
-- -----------------------------------------------------------------------------
-- Server timestamps are authoritative (D01): clients never send them.
-- -----------------------------------------------------------------------------

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function private.touch_updated_at() is
  'Sets updated_at from the server clock on UPDATE.';

-- -----------------------------------------------------------------------------
-- 3. public.profiles
-- -----------------------------------------------------------------------------

create table public.profiles (
  user_id uuid primary key,
  username text not null,
  bio text not null default '',
  avatar_path text,
  preferences jsonb not null default '{"schemaVersion": 1}'::jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint profiles_username_format
    check (username = lower(username)
           and username ~ '^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$'),
  constraint profiles_bio_length check (char_length(bio) <= 2000),
  constraint profiles_avatar_path_length
    check (avatar_path is null or char_length(avatar_path) between 1 and 512),
  constraint profiles_preferences_object
    check (jsonb_typeof(preferences) = 'object'),
  constraint profiles_version_check check (version > 0),
  constraint profiles_timestamps_check check (updated_at >= created_at)
);

comment on table public.profiles is
  'Public profile metadata for an account. Self read/write allowlist only; no auth secrets.';
comment on column public.profiles.preferences is
  'Versioned user preferences JSON (appearance, locale, provider mode, notifications). The schema version lives inside the object.';

create unique index profiles_username_key on public.profiles (lower(username));

-- Version and timestamps are server owned; the primary key is immutable.
create or replace function private.profiles_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id <> old.user_id then
    raise exception 'profile identity is immutable'
      using errcode = 'SY002', detail = 'immutable_user_id';
  end if;

  new.version := old.version + 1;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_before_update
  before update on public.profiles
  for each row execute function private.profiles_before_update();

-- -----------------------------------------------------------------------------
-- 4. public.workspaces
-- -----------------------------------------------------------------------------

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_owner_fk
    foreign key (owner_id) references auth.users (id) on delete cascade,
  constraint workspaces_name_check
    check (char_length(btrim(name)) between 1 and 120),
  constraint workspaces_version_check check (version > 0),
  constraint workspaces_timestamps_check check (updated_at >= created_at),
  -- One private workspace per account (D02). Sharing arrives with a future ADR.
  constraint workspaces_owner_key unique (owner_id)
);

comment on table public.workspaces is
  'Private workspace owned by exactly one account. Observations and connections are workspace scoped.';

create trigger workspaces_touch_updated_at
  before update on public.workspaces
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 5. private.workspace_members
-- -----------------------------------------------------------------------------
-- Membership is the authorization primitive. No browser grants: rows are
-- written by the server bootstrap/session transaction only and read through the
-- security-definer helper below.
-- -----------------------------------------------------------------------------

create table private.workspace_members (
  workspace_id uuid not null,
  user_id uuid not null,
  role text not null,
  created_at timestamptz not null default now(),
  constraint workspace_members_pkey primary key (workspace_id, user_id),
  constraint workspace_members_workspace_fk
    foreign key (workspace_id) references public.workspaces (id) on delete cascade,
  constraint workspace_members_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint workspace_members_role_check
    check (role in ('owner', 'member', 'admin'))
);

comment on table private.workspace_members is
  'Workspace membership and role. Private: never granted to anon or authenticated.';

-- Exactly one owner per workspace; "owner" is never derived from user metadata.
create unique index workspace_members_single_owner_key
  on private.workspace_members (workspace_id)
  where role = 'owner';

create index workspace_members_user_idx
  on private.workspace_members (user_id, workspace_id);

-- -----------------------------------------------------------------------------
-- 6. Authorization helpers
-- -----------------------------------------------------------------------------

create or replace function private.is_workspace_member(target_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.workspace_members m
    where m.workspace_id = target_workspace_id
      and m.user_id = auth.uid()
  );
$$;

comment on function private.is_workspace_member(uuid) is
  'True when the verified session actor is a member of the workspace. Security definer with a fixed empty search_path so the lookup cannot be redirected.';

create or replace function private.require_workspace_member(target_workspace_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'unauthenticated'
      using errcode = 'SY001', detail = 'no_verified_session';
  end if;

  select m.role
    into v_role
    from private.workspace_members m
   where m.workspace_id = target_workspace_id
     and m.user_id = v_uid;

  if v_role is null then
    raise exception 'workspace not found'
      using errcode = 'SY003', detail = 'workspace_not_found';
  end if;

  return v_role;
end;
$$;

comment on function private.require_workspace_member(uuid) is
  'Returns the actor role for a workspace or raises SY001/SY003. Called by every write RPC before it touches data.';

revoke all on function private.is_workspace_member(uuid) from public;
revoke all on function private.is_workspace_member(uuid) from anon;
grant execute on function private.is_workspace_member(uuid)
  to authenticated, service_role;

revoke all on function private.require_workspace_member(uuid) from public;
revoke all on function private.require_workspace_member(uuid) from anon, authenticated;
grant execute on function private.require_workspace_member(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 7. Signup bootstrap transaction
-- -----------------------------------------------------------------------------
-- Profile + workspace + owner membership commit together or not at all. The
-- advisory lock serializes concurrent bootstrap attempts for the same account,
-- so a retried signup can never create a second workspace or a partial account.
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

  insert into public.profiles (user_id, username)
  values (p_user_id, p_username)
  on conflict (user_id) do nothing;

  select w.id into v_workspace_id
    from public.workspaces w
   where w.owner_id = p_user_id;

  if v_workspace_id is null then
    v_workspace_id := coalesce(p_workspace_id, pg_catalog.gen_random_uuid());
    insert into public.workspaces (id, owner_id, name)
    values (v_workspace_id, p_user_id, btrim(p_workspace_name));
    insert into private.workspace_members (workspace_id, user_id, role)
    values (v_workspace_id, p_user_id, 'owner');
  end if;

  return v_workspace_id;
end;
$$;

comment on function private.provision_account(uuid, text, uuid, text) is
  'Idempotent transaction provisioning profile + private workspace + owner membership. Used by api.bootstrap_account and the deterministic local seed.';

revoke all on function private.provision_account(uuid, text, uuid, text) from public;
revoke all on function private.provision_account(uuid, text, uuid, text)
  from anon, authenticated;
grant execute on function private.provision_account(uuid, text, uuid, text)
  to service_role;

create or replace function api.bootstrap_account(
  p_username text,
  p_workspace_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'unauthenticated'
      using errcode = 'SY001', detail = 'no_verified_session';
  end if;

  return private.provision_account(
    v_uid,
    p_username,
    pg_catalog.gen_random_uuid(),
    p_workspace_name
  );
end;
$$;

comment on function api.bootstrap_account(text, text) is
  'Authenticated signup bootstrap. Returns the caller workspace id; a second call returns the same workspace. BE-02 wires it into the signup flow.';

revoke all on function api.bootstrap_account(text, text) from public;
revoke all on function api.bootstrap_account(text, text) from anon;
grant execute on function api.bootstrap_account(text, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. Row level security and grants
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table private.workspace_members enable row level security;

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.workspaces from anon, authenticated;
revoke all on table private.workspace_members from anon, authenticated;

-- Read own profile; write only the self-editable columns. user_id, version,
-- created_at and updated_at are server owned (trigger) and not grantable.
grant select on table public.profiles to authenticated;
grant update (username, bio, avatar_path, preferences)
  on table public.profiles to authenticated;

grant select on table public.workspaces to authenticated;

grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.workspaces to service_role;
grant select, insert, update, delete on table private.workspace_members to service_role;

create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy profiles_update_self
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy workspaces_select_member
  on public.workspaces
  for select
  to authenticated
  using (private.is_workspace_member(id));

-- private.workspace_members keeps RLS enabled with no policy and no grant, which
-- denies everything. Session role resolution and membership changes are
-- server-only operations (BE-02).
