-- =============================================================================
-- BE-04-R2 / pgTAP 13 — workspace-scoped source visibility and edge semantics
-- -----------------------------------------------------------------------------
-- Covers the BE-04-R2 hardening of `private.visible_sources`:
--   * workspace membership is enforced inside the view (defense in depth);
--   * `post_reveal` blocking predicates are workspace-scoped;
--   * multi-link, revision-less and unresolved-gating-revision semantics stay
--     fail closed and match the documented rules.
-- The view's SELECT grant for `authenticated` is opened and revoked inside this
-- rolled-back transaction so the membership predicate itself can be asserted;
-- committed privileges are unchanged (asserted first and last).
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(23);

-- Committed ACLs are unchanged: only service_role may read the view directly.
select is(
  has_table_privilege('authenticated', 'private.visible_sources', 'SELECT'),
  false,
  'authenticated has no committed SELECT privilege on visible_sources'
);

select is(
  has_table_privilege('anon', 'private.visible_sources', 'SELECT'),
  false,
  'anon has no SELECT privilege on visible_sources'
);

select is(
  has_table_privilege('service_role', 'private.visible_sources', 'SELECT'),
  true,
  'service_role keeps SELECT on visible_sources'
);

-- -----------------------------------------------------------------------------
-- Rolled-back fixtures
-- -----------------------------------------------------------------------------

insert into auth.users (id, aud, role, email)
values
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'r2.member@symposium.local'),
  ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'r2.outsider@symposium.local')
on conflict (id) do nothing;

insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

-- Workspace B source with a post_reveal link whose gating revision is unresolved
-- (the workspace-B observation has no active revision).
insert into private.sources (id, workspace_id, created_by, title, authors, source_type, normalized_url)
values
  ('62000000-0000-4000-8000-000000000001', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   '22222222-2222-4222-8222-222222222222', 'R2 workspace B source', array['B'], 'manual', null),
  ('62000000-0000-4000-8000-000000000002', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   '22222222-2222-4222-8222-222222222222', 'R2 workspace B unlinked source', array['B'], 'manual', null);
insert into private.observation_sources
  (workspace_id, observation_id, revision_id, source_id, citation_key, visibility)
values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '10000000-0000-4000-8000-0000000000b1', null,
   '62000000-0000-4000-8000-000000000001', 'R2B1', 'post_reveal');

-- Workspace A edge cases.
--   ...0001: revision-less post_reveal link on observation 0005 (active revision
--            0002, revealed by avery in the seed).
--   ...0002: two pinned post_reveal links (observation 0001 revision 0001 —
--            unrevealed — and observation 0005 revision 0002 — revealed).
--   ...0003: revision-less post_reveal link on observation 0001 (active revision
--            is switched to a new revision 50000000-…-00a1 below).
insert into private.sources (id, workspace_id, created_by, title, authors, source_type, normalized_url)
values
  ('62010000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'R2 unpinned A source', array['A'], 'manual', null),
  ('62010000-0000-4000-8000-000000000002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'R2 multi-link A source', array['A'], 'manual', null),
  ('62010000-0000-4000-8000-000000000003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   '11111111-1111-4111-8111-111111111111', 'R2 revision-less A source', array['A'], 'manual', null);

insert into private.observation_sources
  (workspace_id, observation_id, revision_id, source_id, citation_key, visibility)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000005', null,
   '62010000-0000-4000-8000-000000000001', 'R2U1', 'post_reveal'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000001',
   '50000000-0000-4000-8000-000000000001',
   '62010000-0000-4000-8000-000000000002', 'R2M1', 'post_reveal'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000005',
   '50000000-0000-4000-8000-000000000002',
   '62010000-0000-4000-8000-000000000002', 'R2M2', 'post_reveal'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '10000000-0000-4000-8000-000000000001', null,
   '62010000-0000-4000-8000-000000000003', 'R2V1', 'post_reveal');

-- A second revision for observation 0001, made active (the historical revision
-- 50000000-…-0001 stays addressable).
insert into private.observation_revisions
  (id, workspace_id, observation_id, revision_no, stage1, stage2, provenance, schema_version, created_by)
select '50000000-0000-4000-8000-0000000000a1', workspace_id, observation_id, 2,
       stage1, stage2, '{}'::jsonb, 1, created_by
  from private.observation_revisions
 where id = '50000000-0000-4000-8000-000000000001';

update public.observations
   set active_revision_id = '50000000-0000-4000-8000-0000000000a1'
 where id = '10000000-0000-4000-8000-000000000001';

-- Transaction-local grant so the membership predicate can be asserted directly.
grant select on private.visible_sources to authenticated;

-- -----------------------------------------------------------------------------
-- Membership and workspace isolation through the view
-- -----------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated"}';

select is(
  (select count(*)::integer from private.visible_sources),
  0,
  'an authenticated session without a verified subject sees no sources'
);

set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  (select count(*)::integer from private.visible_sources
    where workspace_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  0,
  'a workspace-A member cannot see workspace-B sources through the view'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62000000-0000-4000-8000-000000000002'
  ),
  false,
  'membership hides an otherwise visible (unlinked) source in another workspace'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000001'
  ),
  true,
  'a revision-less post_reveal link is visible once the active revision is revealed'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000002'
  ),
  false,
  'a source stays hidden while any post_reveal link is unrevealed'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000003'
  ),
  false,
  'a revision-less post_reveal link stays hidden until the active revision is revealed'
);

set local request.jwt.claims =
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000001'
  ),
  false,
  'another workspace member does not inherit the first member reveal'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '60000000-0000-4000-8000-000000000001'
  ),
  true,
  'a pre_reveal source stays visible to a workspace member without reveals'
);

select is(
  (select count(*)::integer from private.visible_sources
    where workspace_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  0,
  'a workspace-A member never sees workspace-B sources'
);

set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::integer from private.visible_sources
    where workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  0,
  'a workspace-B member sees no workspace-A sources'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62000000-0000-4000-8000-000000000001'
  ),
  false,
  'a post_reveal link with an unresolved gating revision stays hidden for its own workspace'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62000000-0000-4000-8000-000000000002'
  ),
  true,
  'the unlinked workspace-B source is visible to its own workspace member'
);

set local request.jwt.claims =
  '{"sub": "44444444-4444-4444-8444-444444444444", "role": "authenticated"}';

select is(
  (select count(*)::integer from private.visible_sources),
  0,
  'a user with no workspace membership sees no sources at all'
);

-- -----------------------------------------------------------------------------
-- Reveal scoping preserved (multi-link and revision-less rules)
-- -----------------------------------------------------------------------------

set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    '10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'
  ) -> 'stage2' ->> 'state',
  'locked',
  'revealing a historical revision leaves the new active revision locked'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000002'
  ),
  true,
  'the multi-link source appears once every post_reveal link is revealed for this user'
);

set local request.jwt.claims =
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000002'
  ),
  false,
  'another member still does not see the source the first member revealed'
);

-- Documented revision-less semantics: the workspace listing gates on the entity
-- active revision, while a revision read gates on the viewed revision.
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.get_learning_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    '10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'
  )::text like '%62010000-0000-4000-8000-000000000003%',
  true,
  'a revealed historical revision exposes its revision-less post_reveal source'
);

select is(
  exists (
    select 1 from private.visible_sources
     where id = '62010000-0000-4000-8000-000000000003'
  ),
  false,
  'the workspace listing keeps a revision-less post_reveal source hidden until the active revision is revealed'
);

-- -----------------------------------------------------------------------------
-- ACLs restored (fixture grant revoked before the transaction rolls back)
-- -----------------------------------------------------------------------------

reset role;
revoke select on private.visible_sources from authenticated;

select is(
  has_table_privilege('authenticated', 'private.visible_sources', 'SELECT'),
  false,
  'the temporary fixture grant is revoked again'
);

select is(
  has_table_privilege('service_role', 'private.visible_sources', 'SELECT'),
  true,
  'service_role keeps SELECT after the fixture grant is revoked'
);

select * from finish();
rollback;


