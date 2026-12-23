-- =============================================================================
-- Symposium BE-06 / migration 019 — profile settings, encrypted credential
-- storage, sponsorship, usage policy, administration foundation and audit.
-- -----------------------------------------------------------------------------
-- Forward-only migration (001..018 untouched).
--
-- Security model (D01/D09):
--   * all credential/admin/usage/audit state lives in `private` (never exposed
--     through PostgREST); RLS is enabled and browser roles receive no grants;
--   * `account_api` exposes narrow, explicit, actor-derived RPCs for the
--     authenticated account owner (settings, statistics, credential metadata,
--     sponsorship and usage);
--   * encrypted ciphertext is written only by service-role-only RPCs after the
--     server encrypts it with the server-only vault key ring; no API returns
--     ciphertext or plaintext secrets;
--   * every administrative write records an append-only audit event in the same
--     transaction.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Profile preference validation and direct-write restriction
-- -----------------------------------------------------------------------------
-- Preferences are a versioned, tightly bounded JSON document:
--   { schemaVersion: 1,
--     appearance?: { theme: obsidian|pearl|sand },
--     locale?: BCP47-like lowercase tag (<=35 chars),
--     generation?: { defaultProviderMode?: byok|sponsored, language?: string|null },
--     notifications?: { productUpdates?: bool, researchComplete?: bool, weeklyDigest?: bool } }
-- No secrets, roles, grants, quotas or arbitrary configuration are permitted.
-- Existing stored values (including the default {"schemaVersion":1}) remain valid.
-- -----------------------------------------------------------------------------

create or replace function private.profile_preferences_valid(p_preferences jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_obj jsonb;
begin
  if p_preferences is null or jsonb_typeof(p_preferences) <> 'object' then
    return false;
  end if;
  if not (p_preferences ? 'schemaVersion')
     or jsonb_typeof(p_preferences->'schemaVersion') <> 'number'
     or (p_preferences->>'schemaVersion') <> '1' then
    return false;
  end if;
  for v_key in select jsonb_object_keys(p_preferences) loop
    if v_key not in ('schemaVersion', 'appearance', 'locale', 'generation', 'notifications') then
      return false;
    end if;
  end loop;

  if p_preferences ? 'appearance' then
    v_obj := p_preferences->'appearance';
    if jsonb_typeof(v_obj) <> 'object' then return false; end if;
    for v_key in select jsonb_object_keys(v_obj) loop
      if v_key <> 'theme' then return false; end if;
    end loop;
    if v_obj->>'theme' is null
       or (v_obj->>'theme') not in ('obsidian', 'pearl', 'sand') then
      return false;
    end if;
  end if;

  if p_preferences ? 'locale' then
    if jsonb_typeof(p_preferences->'locale') <> 'string' then return false; end if;
    if char_length(p_preferences->>'locale') > 35
       or (p_preferences->>'locale') !~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$' then
      return false;
    end if;
  end if;

  if p_preferences ? 'generation' then
    v_obj := p_preferences->'generation';
    if jsonb_typeof(v_obj) <> 'object' then return false; end if;
    for v_key in select jsonb_object_keys(v_obj) loop
      if v_key not in ('defaultProviderMode', 'language') then return false; end if;
    end loop;
    if v_obj ? 'defaultProviderMode' then
      if jsonb_typeof(v_obj->'defaultProviderMode') <> 'string'
         or (v_obj->>'defaultProviderMode') not in ('byok', 'sponsored') then
        return false;
      end if;
    end if;
    if v_obj ? 'language' then
      if jsonb_typeof(v_obj->'language') = 'null' then
        null;
      elsif jsonb_typeof(v_obj->'language') <> 'string'
         or char_length(v_obj->>'language') not between 2 and 35 then
        return false;
      end if;
    end if;
  end if;

  if p_preferences ? 'notifications' then
    v_obj := p_preferences->'notifications';
    if jsonb_typeof(v_obj) <> 'object' then return false; end if;
    for v_key in select jsonb_object_keys(v_obj) loop
      if v_key not in ('productUpdates', 'researchComplete', 'weeklyDigest') then
        return false;
      end if;
    end loop;
    for v_key in select jsonb_object_keys(v_obj) loop
      if jsonb_typeof(v_obj -> v_key) <> 'boolean' then return false; end if;
    end loop;
  end if;

  return true;
end;
$$;

comment on function private.profile_preferences_valid(jsonb) is
  'Validates the bounded, versioned profile preferences document. Rejects unknown keys, protected attributes and invalid theme/locale/provider-mode values.';

create or replace function private.profiles_validate_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.profile_preferences_valid(new.preferences) then
    raise exception 'invalid profile preferences'
      using errcode = 'SY005', detail = 'invalid_preferences';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_validate_preferences_trg on public.profiles;
create trigger profiles_validate_preferences_trg
  before insert or update on public.profiles
  for each row execute function private.profiles_validate_preferences();

-- Settings writes must pass through the validated version-aware RPC. Direct
-- authenticated writes to preferences via PostgREST are no longer granted.
revoke update (preferences) on table public.profiles from authenticated;
grant update (username, bio, avatar_path) on table public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Private tables
-- -----------------------------------------------------------------------------

-- 2.1 Personal provider credentials (BYOK) --------------------------------
-- Ciphertext, nonce (12 bytes) and GCM auth tag (16 bytes) are produced by the
-- server-only AES-256-GCM vault. Key version is stored per record so old
-- ciphertext remains decryptable while a new active key version is introduced.
create table private.user_credentials (
  user_id uuid not null,
  provider text not null,
  ciphertext bytea not null,
  nonce bytea not null,
  auth_tag bytea not null,
  key_version integer not null,
  algorithm text not null default 'aes-256-gcm',
  masked_suffix text not null default '',
  version integer not null default 1,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint user_credentials_pkey primary key (user_id, provider),
  constraint user_credentials_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint user_credentials_provider_check check (provider in ('exa', 'groq')),
  constraint user_credentials_ciphertext_check check (octet_length(ciphertext) > 0),
  constraint user_credentials_nonce_check check (octet_length(nonce) = 12),
  constraint user_credentials_tag_check check (octet_length(auth_tag) = 16),
  constraint user_credentials_key_version_check check (key_version > 0),
  constraint user_credentials_algorithm_check check (algorithm = 'aes-256-gcm'),
  constraint user_credentials_masked_suffix_check check (char_length(masked_suffix) <= 8),
  constraint user_credentials_version_check check (version > 0),
  constraint user_credentials_timestamps_check check (updated_at >= created_at)
);
comment on table private.user_credentials is
  'Encrypted personal provider credentials (BYOK). Private, never exposed to browser roles; ciphertext is never returned by any API.';

-- 2.2 Administrator-managed (sponsored) provider credentials ----------------
create table private.provider_credentials (
  provider text not null,
  ciphertext bytea not null,
  nonce bytea not null,
  auth_tag bytea not null,
  key_version integer not null,
  algorithm text not null default 'aes-256-gcm',
  masked_suffix text not null default '',
  version integer not null default 1,
  updated_by uuid null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint provider_credentials_pkey primary key (provider),
  constraint provider_credentials_provider_check check (provider in ('exa', 'groq')),
  constraint provider_credentials_ciphertext_check check (octet_length(ciphertext) > 0),
  constraint provider_credentials_nonce_check check (octet_length(nonce) = 12),
  constraint provider_credentials_tag_check check (octet_length(auth_tag) = 16),
  constraint provider_credentials_key_version_check check (key_version > 0),
  constraint provider_credentials_algorithm_check check (algorithm = 'aes-256-gcm'),
  constraint provider_credentials_masked_suffix_check check (char_length(masked_suffix) <= 8),
  constraint provider_credentials_version_check check (version > 0),
  constraint provider_credentials_timestamps_check check (updated_at >= created_at),
  constraint provider_credentials_actor_fk
    foreign key (updated_by) references auth.users (id) on delete set null
);
comment on table private.provider_credentials is
  'Encrypted administrator-managed provider credentials for sponsored usage. Private; only metadata is exposed to admins.';

-- 2.3 Server-managed administrative roles ------------------------------------
-- Explicit global admin role, fully separate from workspace_members.role and
-- never derived from user-editable profile/auth metadata.
create table private.admin_roles (
  user_id uuid not null,
  role text not null default 'admin',
  granted_by uuid null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint admin_roles_pkey primary key (user_id),
  constraint admin_roles_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint admin_roles_granted_by_fk
    foreign key (granted_by) references auth.users (id) on delete set null,
  constraint admin_roles_role_check check (role = 'admin')
);
comment on table private.admin_roles is
  'Server-managed global administrator roles. Private: no browser grants; explicit admin verification required.';

-- 2.4 Sponsored-user grants --------------------------------------------------
create table private.sponsor_grants (
  user_id uuid not null,
  provider text not null,
  active boolean not null default false,
  daily_units integer null,
  monthly_units integer null,
  concurrency_limit integer null,
  version integer not null default 1,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  updated_by uuid null,
  constraint sponsor_grants_pkey primary key (user_id, provider),
  constraint sponsor_grants_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint sponsor_grants_updated_by_fk
    foreign key (updated_by) references auth.users (id) on delete set null,
  constraint sponsor_grants_provider_check check (provider in ('exa', 'groq')),
  constraint sponsor_grants_daily_check check (daily_units is null or daily_units >= 0),
  constraint sponsor_grants_monthly_check check (monthly_units is null or monthly_units >= 0),
  constraint sponsor_grants_concurrency_check check (concurrency_limit is null or concurrency_limit >= 0),
  constraint sponsor_grants_version_check check (version > 0),
  constraint sponsor_grants_timestamps_check check (updated_at >= created_at)
);
create index sponsor_grants_provider_active_idx
  on private.sponsor_grants (provider, active, user_id);
comment on table private.sponsor_grants is
  'Administrator-granted sponsored provider entitlements and limits. One effective row per (user, provider); never inferred from account existence.';

-- 2.5 Typed administrative settings -----------------------------------------
create table private.admin_settings (
  key text not null,
  config jsonb not null,
  version integer not null default 1,
  updated_by uuid null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint admin_settings_pkey primary key (key),
  constraint admin_settings_key_check check (key in ('providers')),
  constraint admin_settings_config_object check (jsonb_typeof(config) = 'object'),
  constraint admin_settings_version_check check (version > 0),
  constraint admin_settings_timestamps_check check (updated_at >= created_at),
  constraint admin_settings_updated_by_fk
    foreign key (updated_by) references auth.users (id) on delete set null
);
comment on table private.admin_settings is
  'Typed server-managed administrative configuration (provider availability policy). Never stores plaintext provider secrets.';

create or replace function private.provider_policy_valid(p_config jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_provider text;
  v_obj jsonb;
  v_key text;
begin
  if p_config is null or jsonb_typeof(p_config) <> 'object' then return false; end if;
  for v_key in select jsonb_object_keys(p_config) loop
    if v_key not in ('schemaVersion', 'exa', 'groq') then return false; end if;
  end loop;
  if not (p_config ? 'schemaVersion')
     or jsonb_typeof(p_config->'schemaVersion') <> 'number'
     or (p_config->>'schemaVersion') <> '1' then
    return false;
  end if;
  foreach v_provider in array array['exa', 'groq'] loop
    if not (p_config ? v_provider) then return false; end if;
    v_obj := p_config -> v_provider;
    if jsonb_typeof(v_obj) <> 'object' then return false; end if;
    for v_key in select jsonb_object_keys(v_obj) loop
      if v_key not in ('enabled', 'sponsoredEnabled') then return false; end if;
    end loop;
    if not (v_obj ? 'enabled') or not (v_obj ? 'sponsoredEnabled')
       or jsonb_typeof(v_obj->'enabled') <> 'boolean'
       or jsonb_typeof(v_obj->'sponsoredEnabled') <> 'boolean' then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

insert into private.admin_settings (key, config, version)
values (
  'providers',
  '{"schemaVersion":1,"exa":{"enabled":true,"sponsoredEnabled":false},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb,
  1
)
on conflict (key) do nothing;

-- 2.6 Usage-policy configuration --------------------------------------------
-- Policy configuration only: live provider usage accounting/reservations belong
-- to AI-01. Scope specificity order: (user, provider) > (user, all) >
-- (global, provider) > (global, all). All limits are non-negative integers.
create table private.usage_policies (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid null,
  provider text null,
  daily_units integer not null,
  monthly_units integer not null,
  concurrency_limit integer not null,
  enabled boolean not null default true,
  version integer not null default 1,
  updated_by uuid null,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint usage_policies_user_fk
    foreign key (user_id) references auth.users (id) on delete cascade,
  constraint usage_policies_updated_by_fk
    foreign key (updated_by) references auth.users (id) on delete set null,
  constraint usage_policies_provider_check check (provider is null or provider in ('exa', 'groq')),
  constraint usage_policies_daily_check check (daily_units >= 0),
  constraint usage_policies_monthly_check check (monthly_units >= 0),
  constraint usage_policies_concurrency_check check (concurrency_limit >= 0),
  constraint usage_policies_version_check check (version > 0),
  constraint usage_policies_timestamps_check check (updated_at >= created_at),
  constraint usage_policies_scope_key unique nulls not distinct (user_id, provider)
);
comment on table private.usage_policies is
  'Configured usage limits (global/per-provider/per-user). Configuration only; live provider usage accounting is not part of BE-06.';

insert into private.usage_policies
  (user_id, provider, daily_units, monthly_units, concurrency_limit, enabled)
select null, null, 100, 2000, 2, true
where not exists (
  select 1 from private.usage_policies where user_id is null and provider is null
);

-- 2.7 Append-only audit log --------------------------------------------------
create table private.audit_logs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  actor_id uuid not null,
  action text not null,
  target_type text not null,
  target_id uuid null,
  redacted_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now(),
  constraint audit_logs_action_check check (char_length(action) between 1 and 80),
  constraint audit_logs_target_type_check check (char_length(target_type) between 1 and 64),
  constraint audit_logs_metadata_object check (jsonb_typeof(redacted_metadata) = 'object'),
  constraint audit_logs_metadata_size_check check (pg_catalog.octet_length(redacted_metadata::text) <= 4000)
);
create index audit_logs_created_idx on private.audit_logs (created_at desc, id desc);
create index audit_logs_actor_idx on private.audit_logs (actor_id, created_at desc, id desc);
create index audit_logs_target_idx on private.audit_logs (target_type, target_id, created_at desc);
comment on table private.audit_logs is
  'Append-only security audit events. Redacted metadata only; never secrets, ciphertext, tokens or private research content.';

create or replace function private.audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit logs are append-only'
    using errcode = 'SY002', detail = 'audit_log_immutable';
end;
$$;

create trigger audit_logs_append_only_trg
  before update or delete on private.audit_logs
  for each row execute function private.audit_logs_append_only();

-- -----------------------------------------------------------------------------
-- 3. Row level security and grants for private tables
-- -----------------------------------------------------------------------------

alter table private.user_credentials enable row level security;
alter table private.provider_credentials enable row level security;
alter table private.admin_roles enable row level security;
alter table private.sponsor_grants enable row level security;
alter table private.admin_settings enable row level security;
alter table private.usage_policies enable row level security;
alter table private.audit_logs enable row level security;

revoke all on table private.user_credentials from public, anon, authenticated;
revoke all on table private.provider_credentials from public, anon, authenticated;
revoke all on table private.admin_roles from public, anon, authenticated;
revoke all on table private.sponsor_grants from public, anon, authenticated;
revoke all on table private.admin_settings from public, anon, authenticated;
revoke all on table private.usage_policies from public, anon, authenticated;
revoke all on table private.audit_logs from public, anon, authenticated;

grant select, insert, update, delete on table private.user_credentials to service_role;
grant select, insert, update, delete on table private.provider_credentials to service_role;
grant select, insert, update, delete on table private.admin_roles to service_role;
grant select, insert, update, delete on table private.sponsor_grants to service_role;
grant select, insert, update, delete on table private.admin_settings to service_role;
grant select, insert, update, delete on table private.usage_policies to service_role;
-- Audit logs: append-only for service_role as well (no UPDATE/DELETE grant).
grant select, insert on table private.audit_logs to service_role;

-- -----------------------------------------------------------------------------
-- 4. Private helpers
-- -----------------------------------------------------------------------------

create or replace function private.is_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id is not null
     and exists (
       select 1 from private.admin_roles a where a.user_id = p_user_id
     );
$$;

create or replace function private.require_admin_actor()
returns uuid
language plpgsql
stable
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
  if not private.is_admin(v_uid) then
    raise exception 'administrative authorization is required'
      using errcode = 'SY002', detail = 'admin_required';
  end if;
  return v_uid;
end;
$$;

create or replace function private.require_admin_id(p_actor_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required'
      using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  if not private.is_admin(p_actor_id) then
    raise exception 'administrative authorization is required'
      using errcode = 'SY002', detail = 'admin_required';
  end if;
  return p_actor_id;
end;
$$;

create or replace function private.actor_workspace_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select w.id
    from public.workspaces w
    join private.workspace_members m on m.workspace_id = w.id
   where m.user_id = auth.uid()
   order by case m.role when 'owner' then 0 else 1 end, w.created_at
   limit 1;
$$;

create or replace function private.record_audit(
  p_actor_id uuid,
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_actor_id is null then
    raise exception 'audit actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  insert into private.audit_logs (actor_id, action, target_type, target_id, redacted_metadata)
  values (
    p_actor_id,
    p_action,
    p_target_type,
    p_target_id,
    case when p_metadata is null or jsonb_typeof(p_metadata) <> 'object'
         then '{}'::jsonb else p_metadata end
  )
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function private.parse_usage_limit(p_value jsonb, p_label text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception 'usage limit must be a non-negative integer'
      using errcode = 'SY005', detail = 'invalid_' || p_label;
  end if;
  v_text := p_value #>> '{}';
  if v_text !~ '^[0-9]{1,7}$' then
    raise exception 'usage limit must be a non-negative integer'
      using errcode = 'SY005', detail = 'invalid_' || p_label;
  end if;
  return v_text::integer;
end;
$$;

create or replace function private.effective_usage_policy(
  p_user_id uuid,
  p_provider text
)
returns table (
  enabled boolean,
  daily_units integer,
  monthly_units integer,
  concurrency_limit integer,
  source text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row private.usage_policies%rowtype;
begin
  select * into v_row
    from private.usage_policies u
   where (u.user_id is null or u.user_id = p_user_id)
     and (u.provider is null or u.provider = p_provider)
   order by
     (u.user_id is not distinct from p_user_id) desc,
     (u.provider is not distinct from p_provider) desc,
     u.created_at asc
   limit 1;

  if v_row.id is null then
    return query select true, 100, 2000, 2, 'default'::text;
    return;
  end if;

  return query
    select v_row.enabled, v_row.daily_units, v_row.monthly_units,
           v_row.concurrency_limit,
           case
             when v_row.user_id is not null then 'per_user'
             when v_row.provider is not null then 'provider'
             else 'default'
           end::text;
end;
$$;

create or replace function private.credential_resolution_state(
  p_user_id uuid,
  p_provider text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_provider_enabled boolean := false;
  v_sponsored_enabled boolean := false;
  v_personal boolean := false;
  v_sponsored_cred boolean := false;
  v_grant_active boolean := false;
  v_policy_enabled boolean := true;
  v_policy_enabled_raw boolean;
begin
  select
    coalesce((s.config->p_provider->>'enabled')::boolean, false),
    coalesce((s.config->p_provider->>'sponsoredEnabled')::boolean, false)
    into v_provider_enabled, v_sponsored_enabled
    from private.admin_settings s
   where s.key = 'providers';
  if v_provider_enabled is null then v_provider_enabled := false; end if;
  if v_sponsored_enabled is null then v_sponsored_enabled := false; end if;

  select exists (
    select 1 from private.user_credentials c
     where c.user_id = p_user_id and c.provider = p_provider
  ) into v_personal;

  select exists (
    select 1 from private.provider_credentials c
     where c.provider = p_provider
  ) into v_sponsored_cred;

  select exists (
    select 1 from private.sponsor_grants g
     where g.user_id = p_user_id and g.provider = p_provider and g.active
  ) into v_grant_active;

  select p.enabled into v_policy_enabled_raw
    from private.effective_usage_policy(p_user_id, p_provider) p
   limit 1;
  if v_policy_enabled_raw is not null then
    v_policy_enabled := v_policy_enabled_raw;
  end if;

  return jsonb_build_object(
    'providerEnabled', v_provider_enabled,
    'sponsoredEnabled', v_sponsored_enabled,
    'personalConfigured', v_personal,
    'sponsoredCredentialConfigured', v_sponsored_cred,
    'sponsorGrantActive', v_grant_active,
    'usagePolicyEnabled', v_policy_enabled
  );
end;
$$;

-- Credential-selection precedence. A personal credential is preferred and is
-- never silently replaced by sponsored fallback; no personal credential means
-- sponsored use only when every entitlement/availability gate is satisfied.
create or replace function private.resolve_credential_source(p_state jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'provider_disabled');
  end if;
  if not coalesce((p_state->>'providerEnabled')::boolean, false) then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'provider_disabled');
  end if;
  if not coalesce((p_state->>'usagePolicyEnabled')::boolean, false) then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'usage_policy_disabled');
  end if;
  if coalesce((p_state->>'personalConfigured')::boolean, false) then
    return jsonb_build_object('available', true, 'source', 'personal', 'reason', null);
  end if;
  if not coalesce((p_state->>'sponsoredEnabled')::boolean, false) then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'sponsored_disabled');
  end if;
  if not coalesce((p_state->>'sponsorGrantActive')::boolean, false) then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'sponsorship_not_active');
  end if;
  if not coalesce((p_state->>'sponsoredCredentialConfigured')::boolean, false) then
    return jsonb_build_object('available', false, 'source', null, 'reason', 'sponsored_credential_unavailable');
  end if;
  return jsonb_build_object('available', true, 'source', 'sponsored', 'reason', null);
end;
$$;

create or replace function private.resolve_sponsorship_source(p_state jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    return jsonb_build_object('eligible', false, 'reason', 'provider_disabled');
  end if;
  if not coalesce((p_state->>'providerEnabled')::boolean, false) then
    return jsonb_build_object('eligible', false, 'reason', 'provider_disabled');
  end if;
  if not coalesce((p_state->>'usagePolicyEnabled')::boolean, false) then
    return jsonb_build_object('eligible', false, 'reason', 'usage_policy_disabled');
  end if;
  if not coalesce((p_state->>'sponsoredEnabled')::boolean, false) then
    return jsonb_build_object('eligible', false, 'reason', 'sponsored_disabled');
  end if;
  if not coalesce((p_state->>'sponsorGrantActive')::boolean, false) then
    return jsonb_build_object('eligible', false, 'reason', 'sponsorship_not_active');
  end if;
  if not coalesce((p_state->>'sponsoredCredentialConfigured')::boolean, false) then
    return jsonb_build_object('eligible', false, 'reason', 'sponsored_credential_unavailable');
  end if;
  return jsonb_build_object('eligible', true, 'reason', null);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. account_api — narrow authenticated account-owner RPCs
-- -----------------------------------------------------------------------------

create schema if not exists account_api;
revoke all on schema account_api from public, anon;
grant usage on schema account_api to authenticated, service_role;

-- 5.1 Settings ---------------------------------------------------------------

create or replace function account_api.get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  select * into v_row from public.profiles p where p.user_id = v_uid;
  if v_row.user_id is null then
    raise exception 'profile not found' using errcode = 'SY003', detail = 'profile_not_found';
  end if;
  return jsonb_build_object(
    'version', v_row.version,
    'preferences', v_row.preferences,
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

create or replace function account_api.update_settings(
  p_expected_version integer,
  p_preferences jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'expectedVersion is required' using errcode = 'SY006', detail = 'expected_version_required';
  end if;
  if not private.profile_preferences_valid(p_preferences) then
    raise exception 'invalid settings' using errcode = 'SY005', detail = 'invalid_preferences';
  end if;

  update public.profiles p
     set preferences = p_preferences
   where p.user_id = v_uid
     and p.version = p_expected_version
  returning * into v_row;

  if v_row.user_id is null then
    if not exists (select 1 from public.profiles p where p.user_id = v_uid) then
      raise exception 'profile not found' using errcode = 'SY003', detail = 'profile_not_found';
    end if;
    raise exception 'profile was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;

  return jsonb_build_object(
    'version', v_row.version,
    'preferences', v_row.preferences,
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

-- 5.2 Derived research statistics -------------------------------------------

create or replace function account_api.get_profile_statistics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_workspace uuid;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  v_workspace := private.actor_workspace_id();
  if v_workspace is null then
    raise exception 'workspace not found' using errcode = 'SY003', detail = 'workspace_not_found';
  end if;

  select jsonb_build_object(
    'observations', jsonb_build_object(
      'total', (select count(*) from public.observations o where o.workspace_id = v_workspace),
      'active', (select count(*) from public.observations o where o.workspace_id = v_workspace and o.status <> 'archived'),
      'archived', (select count(*) from public.observations o where o.workspace_id = v_workspace and o.status = 'archived'),
      'formal', (select count(*) from public.observations o where o.workspace_id = v_workspace and o.kind = 'standard' and o.status <> 'archived'),
      'self', (select count(*) from public.observations o where o.workspace_id = v_workspace and o.kind = 'self_observation' and o.status <> 'archived')
    ),
    'connections', jsonb_build_object(
      'total', (select count(*) from public.connections c where c.workspace_id = v_workspace),
      'active', (select count(*) from public.connections c where c.workspace_id = v_workspace and c.status <> 'archived'),
      'archived', (select count(*) from public.connections c where c.workspace_id = v_workspace and c.status = 'archived'),
      'structured', (select count(*) from public.connections c where c.workspace_id = v_workspace and c.kind = 'structured' and c.status <> 'archived'),
      'selfStrings', (select count(*) from public.connections c where c.workspace_id = v_workspace and c.kind = 'self_string' and c.status <> 'archived')
    ),
    'researchEntries', jsonb_build_object(
      'total', (select count(*) from public.research_entries r where r.workspace_id = v_workspace)
    ),
    'notes', jsonb_build_object(
      'total', (select count(*) from public.notes n where n.workspace_id = v_workspace),
      'active', (select count(*) from public.notes n where n.workspace_id = v_workspace and n.status = 'active'),
      'archived', (select count(*) from public.notes n where n.workspace_id = v_workspace and n.status = 'archived')
    ),
    'checklists', jsonb_build_object(
      'total', (select count(*) from public.checklists c where c.workspace_id = v_workspace),
      'active', (select count(*) from public.checklists c where c.workspace_id = v_workspace and c.status = 'active'),
      'archived', (select count(*) from public.checklists c where c.workspace_id = v_workspace and c.status = 'archived'),
      'itemsTotal', (select count(*) from public.checklist_items i where i.workspace_id = v_workspace and i.archived_at is null),
      'itemsOpen', (select count(*) from public.checklist_items i where i.workspace_id = v_workspace and i.archived_at is null and i.status <> 'done'),
      'itemsCompleted', (select count(*) from public.checklist_items i where i.workspace_id = v_workspace and i.archived_at is null and i.status = 'done')
    ),
    'collections', jsonb_build_object(
      'total', (select count(*) from public.collections c where c.workspace_id = v_workspace),
      'active', (select count(*) from public.collections c where c.workspace_id = v_workspace and c.status = 'active'),
      'archived', (select count(*) from public.collections c where c.workspace_id = v_workspace and c.status = 'archived')
    ),
    'sources', jsonb_build_object(
      'total', (select count(*) from private.sources s where s.workspace_id = v_workspace)
    ),
    'attachments', jsonb_build_object(
      'ready', (select count(*) from private.attachments a
                 where a.workspace_id = v_workspace and a.owner_id = v_uid and a.upload_state = 'ready')
    ),
    'activity', jsonb_build_object(
      'total', (select count(*) from public.activity_events e where e.workspace_id = v_workspace),
      'lastActivityAt', (select private.iso_utc(max(e.created_at)) from public.activity_events e where e.workspace_id = v_workspace)
    ),
    'generatedAt', private.iso_utc(now())
  ) into v_result;

  return v_result;
end;
$$;

-- 5.3 Personal credential metadata and availability --------------------------

create or replace function account_api.list_credentials()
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
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'provider', c.provider,
      'configured', true,
      'maskedSuffix', c.masked_suffix,
      'updatedAt', private.iso_utc(c.updated_at)
    ) order by c.provider), '[]'::jsonb)
    into v_result
    from private.user_credentials c
   where c.user_id = v_uid;
  return v_result;
end;
$$;

create or replace function account_api.get_credential_availability()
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
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'provider', p.provider,
      'available', (r.resolution->>'available')::boolean,
      'source', r.resolution->'source',
      'reason', r.resolution->'reason'
    ) order by p.provider), '[]'::jsonb)
    into v_result
    from (values ('exa'), ('groq')) as p(provider)
    cross join lateral (
      select private.resolve_credential_source(
        private.credential_resolution_state(v_uid, p.provider)
      ) as resolution
    ) r;
  return v_result;
end;
$$;

-- 5.4 Sponsorship eligibility and usage summary ------------------------------

create or replace function account_api.get_sponsorship()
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
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  select jsonb_build_object(
    'eligible', exists (
      select 1 from private.sponsor_grants g
       where g.user_id = v_uid and g.active
    ),
    'grants', coalesce((
      select jsonb_agg(jsonb_build_object(
          'provider', g.provider,
          'active', g.active,
          'dailyUnits', g.daily_units,
          'monthlyUnits', g.monthly_units,
          'concurrencyLimit', g.concurrency_limit,
          'updatedAt', private.iso_utc(g.updated_at)
        ) order by g.provider)
        from private.sponsor_grants g
       where g.user_id = v_uid
    ), '[]'::jsonb),
    'providers', coalesce((
      select jsonb_agg(jsonb_build_object(
          'provider', p.provider,
          'sponsoredEligible', (r.resolution->>'eligible')::boolean,
          'reason', r.resolution->'reason'
        ) order by p.provider)
        from (values ('exa'), ('groq')) as p(provider)
        cross join lateral (
          select private.resolve_sponsorship_source(
            private.credential_resolution_state(v_uid, p.provider)
          ) as resolution
        ) r
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function account_api.get_usage()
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
    raise exception 'unauthenticated' using errcode = 'SY001', detail = 'no_verified_session';
  end if;
  with providers as (
    select provider from (values ('exa'), ('groq')) as p(provider)
  )
  select jsonb_build_object(
    'liveUsageAvailable', false,
    'period', 'utc_day',
    'limits', coalesce((
      select jsonb_agg(jsonb_build_object(
          'provider', p.provider,
          'dailyUnits', e.daily_units,
          'monthlyUnits', e.monthly_units,
          'concurrencyLimit', e.concurrency_limit,
          'enabled', e.enabled
        ) order by p.provider)
        from providers p
        cross join lateral private.effective_usage_policy(v_uid, p.provider) e
    ), '[]'::jsonb),
    'personalCredentials', coalesce((
      select jsonb_agg(jsonb_build_object(
          'provider', p.provider,
          'configured', exists (
            select 1 from private.user_credentials c
             where c.user_id = v_uid and c.provider = p.provider
          ),
          'updatedAt', (
            select private.iso_utc(c.updated_at)
              from private.user_credentials c
             where c.user_id = v_uid and c.provider = p.provider
          )
        ) order by p.provider)
        from providers p
    ), '[]'::jsonb),
    'sponsoredGrants', coalesce((
      select jsonb_agg(jsonb_build_object(
          'provider', g.provider,
          'active', g.active,
          'dailyUnits', g.daily_units,
          'monthlyUnits', g.monthly_units,
          'concurrencyLimit', g.concurrency_limit
        ) order by g.provider)
        from private.sponsor_grants g
       where g.user_id = v_uid
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- 5.5 Service-role-only credential writes and resolution ---------------------
-- The server verifies the authenticated actor, encrypts with the server-only
-- key ring, and calls these functions with the service-role client. The actor
-- id is validated and bound to the stored row; the response never includes
-- ciphertext, nonce, tag or plaintext.

create or replace function account_api.save_credential(
  p_actor_id uuid,
  p_provider text,
  p_ciphertext bytea,
  p_nonce bytea,
  p_auth_tag bytea,
  p_key_version integer,
  p_algorithm text,
  p_masked_suffix text,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing private.user_credentials%rowtype;
  v_row private.user_credentials%rowtype;
  v_action text;
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  if p_ciphertext is null or octet_length(p_ciphertext) = 0
     or p_nonce is null or octet_length(p_nonce) <> 12
     or p_auth_tag is null or octet_length(p_auth_tag) <> 16 then
    raise exception 'invalid encrypted credential payload' using errcode = 'SY006', detail = 'invalid_credential_payload';
  end if;
  if p_key_version is null or p_key_version < 1
     or p_algorithm is null or p_algorithm <> 'aes-256-gcm' then
    raise exception 'invalid encrypted credential envelope' using errcode = 'SY006', detail = 'invalid_credential_envelope';
  end if;
  if p_masked_suffix is null or char_length(p_masked_suffix) > 8
     or p_masked_suffix !~ '^[A-Za-z0-9_-]*$' then
    raise exception 'invalid credential metadata' using errcode = 'SY006', detail = 'invalid_masked_suffix';
  end if;
  if p_expected_version is not null and p_expected_version < 1 then
    raise exception 'expectedVersion is invalid' using errcode = 'SY006', detail = 'invalid_expected_version';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.user_credential:' || p_actor_id::text || ':' || p_provider, 0)
  );

  select * into v_existing
    from private.user_credentials c
   where c.user_id = p_actor_id and c.provider = p_provider
   for update;

  if v_existing.user_id is not null then
    if p_expected_version is not null and v_existing.version <> p_expected_version then
      raise exception 'credential was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    update private.user_credentials c
       set ciphertext = p_ciphertext,
           nonce = p_nonce,
           auth_tag = p_auth_tag,
           key_version = p_key_version,
           algorithm = p_algorithm,
           masked_suffix = p_masked_suffix,
           version = c.version + 1,
           updated_at = pg_catalog.now()
     where c.user_id = p_actor_id and c.provider = p_provider
    returning * into v_row;
    v_action := 'credential.personal.replaced';
  else
    if p_expected_version is not null then
      raise exception 'credential was modified' using errcode = 'SY004', detail = 'stale_version';
    end if;
    insert into private.user_credentials
      (user_id, provider, ciphertext, nonce, auth_tag, key_version, algorithm, masked_suffix)
    values
      (p_actor_id, p_provider, p_ciphertext, p_nonce, p_auth_tag, p_key_version, p_algorithm, p_masked_suffix)
    returning * into v_row;
    v_action := 'credential.personal.configured';
  end if;

  perform private.record_audit(
    p_actor_id, v_action, 'user_credential', p_actor_id,
    jsonb_build_object('provider', p_provider, 'maskedSuffix', p_masked_suffix)
  );

  return jsonb_build_object(
    'provider', v_row.provider,
    'configured', true,
    'maskedSuffix', v_row.masked_suffix,
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

create or replace function account_api.delete_credential(
  p_actor_id uuid,
  p_provider text,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing private.user_credentials%rowtype;
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  if p_expected_version is not null and p_expected_version < 1 then
    raise exception 'expectedVersion is invalid' using errcode = 'SY006', detail = 'invalid_expected_version';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('symposium.user_credential:' || p_actor_id::text || ':' || p_provider, 0)
  );

  select * into v_existing
    from private.user_credentials c
   where c.user_id = p_actor_id and c.provider = p_provider
   for update;

  if v_existing.user_id is null then
    return jsonb_build_object(
      'provider', p_provider, 'configured', false, 'maskedSuffix', null, 'updatedAt', null
    );
  end if;
  if p_expected_version is not null and v_existing.version <> p_expected_version then
    raise exception 'credential was modified' using errcode = 'SY004', detail = 'stale_version';
  end if;

  delete from private.user_credentials c
   where c.user_id = p_actor_id and c.provider = p_provider;

  perform private.record_audit(
    p_actor_id, 'credential.personal.removed', 'user_credential', p_actor_id,
    jsonb_build_object('provider', p_provider)
  );

  return jsonb_build_object(
    'provider', p_provider, 'configured', false, 'maskedSuffix', null, 'updatedAt', null
  );
end;
$$;

create or replace function account_api.resolve_credential_source(
  p_actor_id uuid,
  p_provider text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  return private.resolve_credential_source(
    private.credential_resolution_state(p_actor_id, p_provider)
  );
end;
$$;

-- Internal ciphertext access for the trusted server (verification/decryption
-- test and operational rotation). Service-role only; never exposed to browsers.
create or replace function account_api.load_credential_ciphertext(
  p_actor_id uuid,
  p_provider text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row private.user_credentials%rowtype;
begin
  if p_actor_id is null then
    raise exception 'a verified actor is required' using errcode = 'SY006', detail = 'invalid_actor';
  end if;
  if p_provider is null or p_provider not in ('exa', 'groq') then
    raise exception 'invalid provider' using errcode = 'SY005', detail = 'invalid_provider';
  end if;
  select * into v_row
    from private.user_credentials c
   where c.user_id = p_actor_id and c.provider = p_provider;
  if v_row.user_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'userId', v_row.user_id,
    'provider', v_row.provider,
    'ciphertext', v_row.ciphertext,
    'nonce', v_row.nonce,
    'authTag', v_row.auth_tag,
    'keyVersion', v_row.key_version,
    'algorithm', v_row.algorithm,
    'maskedSuffix', v_row.masked_suffix,
    'version', v_row.version,
    'updatedAt', private.iso_utc(v_row.updated_at)
  );
end;
$$;

create or replace function account_api.list_credential_ciphertexts(
  p_limit integer default 50,
  p_after_user_id uuid default null,
  p_after_provider text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  v_count integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limit must be between 1 and 100'
      using errcode = 'SY006', detail = 'invalid_limit';
  end if;
  select count(*) into v_count
    from (
      select 1 from private.user_credentials c
       where p_after_user_id is null
          or c.user_id > p_after_user_id
          or (c.user_id = p_after_user_id and c.provider > coalesce(p_after_provider, ''))
       order by c.user_id asc, c.provider asc
       limit p_limit + 1
    ) x;
  select coalesce(jsonb_agg(s.item order by s.user_id asc, s.provider asc), '[]'::jsonb)
    into v_items
    from (
      select c.user_id, c.provider,
        jsonb_build_object(
          'userId', c.user_id,
          'provider', c.provider,
          'ciphertext', c.ciphertext,
          'nonce', c.nonce,
          'authTag', c.auth_tag,
          'keyVersion', c.key_version,
          'algorithm', c.algorithm,
          'maskedSuffix', c.masked_suffix,
          'version', c.version,
          'updatedAt', private.iso_utc(c.updated_at)
        ) as item
      from private.user_credentials c
      where p_after_user_id is null
         or c.user_id > p_after_user_id
         or (c.user_id = p_after_user_id and c.provider > coalesce(p_after_provider, ''))
      order by c.user_id asc, c.provider asc
      limit p_limit
    ) s;
  return jsonb_build_object('items', v_items, 'hasMore', v_count > p_limit);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Privileges (explicit deny-by-default)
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
       and p.proname in (
         'profile_preferences_valid', 'profiles_validate_preferences',
         'provider_policy_valid', 'audit_logs_append_only',
         'is_admin', 'require_admin_actor', 'require_admin_id',
         'actor_workspace_id', 'record_audit', 'parse_usage_limit',
         'effective_usage_policy', 'credential_resolution_state',
         'resolve_credential_source', 'resolve_sponsorship_source'
       )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
  end loop;
end;
$$;

revoke all on function private.record_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function private.record_audit(uuid, text, text, uuid, jsonb) to service_role;
revoke all on function private.is_admin(uuid) from public, anon, authenticated;
grant execute on function private.is_admin(uuid) to service_role;
revoke all on function private.effective_usage_policy(uuid, text) from public, anon, authenticated;
grant execute on function private.effective_usage_policy(uuid, text) to service_role;
grant execute on function private.require_admin_actor() to service_role;
grant execute on function private.require_admin_id(uuid) to service_role;
grant execute on function private.actor_workspace_id() to service_role;
grant execute on function private.parse_usage_limit(jsonb, text) to service_role;
grant execute on function private.profile_preferences_valid(jsonb) to service_role;
grant execute on function private.provider_policy_valid(jsonb) to service_role;
grant execute on function private.credential_resolution_state(uuid, text) to service_role;
grant execute on function private.resolve_credential_source(jsonb) to service_role;
grant execute on function private.resolve_sponsorship_source(jsonb) to service_role;

alter default privileges in schema account_api revoke execute on functions from public;

revoke all on function account_api.get_settings() from public, anon;
revoke all on function account_api.update_settings(integer, jsonb) from public, anon;
revoke all on function account_api.get_profile_statistics() from public, anon;
revoke all on function account_api.list_credentials() from public, anon;
revoke all on function account_api.get_credential_availability() from public, anon;
revoke all on function account_api.get_sponsorship() from public, anon;
revoke all on function account_api.get_usage() from public, anon;

grant execute on function account_api.get_settings() to authenticated, service_role;
grant execute on function account_api.update_settings(integer, jsonb) to authenticated, service_role;
grant execute on function account_api.get_profile_statistics() to authenticated, service_role;
grant execute on function account_api.list_credentials() to authenticated, service_role;
grant execute on function account_api.get_credential_availability() to authenticated, service_role;
grant execute on function account_api.get_sponsorship() to authenticated, service_role;
grant execute on function account_api.get_usage() to authenticated, service_role;

-- Credential writes/resolution are service_role only: they accept an explicit
-- verified actor id supplied by the trusted server after session verification.
revoke all on function account_api.save_credential(uuid, text, bytea, bytea, bytea, integer, text, text, integer)
  from public, anon, authenticated;
revoke all on function account_api.delete_credential(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function account_api.resolve_credential_source(uuid, text)
  from public, anon, authenticated;
revoke all on function account_api.load_credential_ciphertext(uuid, text)
  from public, anon, authenticated;
revoke all on function account_api.list_credential_ciphertexts(integer, uuid, text)
  from public, anon, authenticated;
grant execute on function account_api.save_credential(uuid, text, bytea, bytea, bytea, integer, text, text, integer)
  to service_role;
grant execute on function account_api.delete_credential(uuid, text, integer)
  to service_role;
grant execute on function account_api.resolve_credential_source(uuid, text)
  to service_role;
grant execute on function account_api.load_credential_ciphertext(uuid, text)
  to service_role;
grant execute on function account_api.list_credential_ciphertexts(integer, uuid, text)
  to service_role;

commit;
