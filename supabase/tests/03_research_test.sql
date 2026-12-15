-- =============================================================================
-- BE-01 / pgTAP 03 — research foundation, immutability and the reveal gate
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(29);

select is(
  (select count(*)::integer from private.observation_revisions),
  2,
  'the seed contains two immutable observation revisions'
);

select throws_ok(
  $sql$insert into private.observation_revisions
         (workspace_id, observation_id, revision_no, stage2, created_by)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '10000000-0000-4000-8000-000000000001', 9,
               '{"schemaVersion": 1}'::jsonb,
               '11111111-1111-4111-8111-111111111111')$sql$,
  '23514', null,
  'Stage 2 cannot exist without Stage 1'
);

select throws_ok(
  $sql$insert into private.observation_revisions
         (workspace_id, observation_id, revision_no, stage1, created_by)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '10000000-0000-4000-8000-000000000001', 1,
               '{"schemaVersion": 1}'::jsonb,
               '11111111-1111-4111-8111-111111111111')$sql$,
  '23505', null,
  'a revision number is unique per entity'
);

select throws_ok(
  $sql$insert into private.observation_revisions
         (workspace_id, observation_id, revision_no, stage1, created_by)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '10000000-0000-4000-8000-0000000000b1', 2,
               '{"schemaVersion": 1}'::jsonb,
               '11111111-1111-4111-8111-111111111111')$sql$,
  '23503', null,
  'a revision cannot reference another workspace entity'
);

select throws_ok(
  $sql$update public.observations
          set active_revision_id = '50000000-0000-4000-8000-000000000002'
        where id = '10000000-0000-4000-8000-000000000001'$sql$,
  '23503', null,
  'the active pointer must reference a revision of the same entity'
);

select throws_ok(
  $sql$update private.observation_revisions
          set stage2 = '{"schemaVersion": 1, "tampered": true}'::jsonb
        where id = '50000000-0000-4000-8000-000000000001'$sql$,
  'SY005', null,
  'published research cannot be edited'
);

select throws_ok(
  $sql$delete from private.observation_revisions
        where id = '50000000-0000-4000-8000-000000000001'$sql$,
  'SY002', null,
  'revisions cannot be deleted without an authorised purge'
);

select throws_ok(
  $sql$insert into private.observation_reveals
         (workspace_id, user_id, observation_id, revision_id)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               '10000000-0000-4000-8000-000000000005',
               '50000000-0000-4000-8000-000000000002')$sql$,
  '23505', null,
  'a reveal is unique per user and revision'
);

select throws_ok(
  $sql$insert into private.observation_reveals
         (workspace_id, user_id, observation_id, revision_id)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               '10000000-0000-4000-8000-000000000002',
               '50000000-0000-4000-8000-000000000001')$sql$,
  '23503', null,
  'a reveal cannot target a revision of another entity'
);

select throws_ok(
  $sql$insert into public.research_entries
         (workspace_id, created_by, observation_id, connection_id, type, content)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               '10000000-0000-4000-8000-000000000001',
               '20000000-0000-4000-8000-000000000001',
               'hypothesis',
               '{"schemaVersion": 1, "doc": {"type": "doc"}}'::jsonb)$sql$,
  '23514', null,
  'personal research has exactly one parent'
);

select throws_ok(
  $sql$insert into public.research_entries
         (workspace_id, created_by, type, content)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'hypothesis',
               '{"schemaVersion": 1, "doc": {"type": "doc"}}'::jsonb)$sql$,
  '23514', null,
  'personal research cannot be parentless'
);

select throws_ok(
  $sql$insert into public.research_entries
         (workspace_id, created_by, observation_id, type, content)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               '10000000-0000-4000-8000-0000000000b1',
               'hypothesis',
               '{"schemaVersion": 1, "doc": {"type": "doc"}}'::jsonb)$sql$,
  '23503', null,
  'personal research cannot attach to another workspace entity'
);

-- A Stage 1-only revision for the reveal-negative case.
insert into private.observation_revisions
  (id, workspace_id, observation_id, revision_no, stage1, created_by)
values (
  '50000000-0000-4000-8000-000000000009',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '10000000-0000-4000-8000-000000000002',
  1,
  '{"schemaVersion": 1, "originators": [], "historicalPeriod": null,
    "originalContext": {"schemaVersion": 1, "blocks": []},
    "significance": {"schemaVersion": 1, "blocks": []},
    "bottleneck": {"schemaVersion": 1, "blocks": []},
    "problemStatement": {"schemaVersion": 1, "blocks": []},
    "investigationQuestions": [], "sourceIds": []}'::jsonb,
  '11111111-1111-4111-8111-111111111111'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

create temp table learning_probe on commit drop as
select
  api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                   '10000000-0000-4000-8000-000000000001') as locked_light,
  api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                   '10000000-0000-4000-8000-000000000005') as revealed_fourier,
  api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
                   '10000000-0000-4000-8000-000000000002') as empty_music;

select is(
  (select locked_light -> 'stage2' ->> 'state' from learning_probe),
  'locked',
  'an unrevealed revision projects a locked Stage 2'
);

select is(
  (select locked_light -> 'stage2' ->> 'revisionId' from learning_probe),
  '50000000-0000-4000-8000-000000000001',
  'the locked projection names the revision without its content'
);

select is(
  (select position('STAGE2_CANARY_DO_NOT_LEAK' in locked_light::text) from learning_probe),
  0,
  'the locked projection contains no Stage 2 canary'
);

select is(
  (select jsonb_array_length(locked_light -> 'sources') from learning_probe),
  1,
  'a locked projection exposes only pre-reveal sources'
);

select is(
  (select position('POST_REVEAL_SOURCE_CANARY' in locked_light::text) from learning_probe),
  0,
  'post-reveal source metadata is excluded before the reveal'
);

select is(
  (select revealed_fourier -> 'stage2' ->> 'state' from learning_probe),
  'revealed',
  'the explicitly revealed revision projects Stage 2 content'
);

select is(
  (select jsonb_array_length(revealed_fourier -> 'sources') from learning_probe),
  2,
  'the revealed projection includes post-reveal sources'
);

select is(
  (select revealed_fourier -> 'stage2' -> 'content' -> 'mechanism' -> 'blocks' -> 0 -> 'latex' from learning_probe),
  to_jsonb('F(\omega)=\int_{-\infty}^{\infty} f(t)e^{-i\omega t}\,dt'::text),
  'the stored LaTeX arrives byte-exact through the safe projection'
);

select is(
  (select empty_music -> 'stage2' ->> 'state' from learning_probe),
  'not_generated',
  'an entity without a revision projects not_generated'
);

select is(
  (select empty_music -> 'revisionId' from learning_probe),
  'null'::jsonb,
  'an entity without a revision has a null revision id'
);

create temp table reveal_probe on commit drop as
select api.reveal_learning(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
  '10000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000001') as revealed_light;

select is(
  (select revealed_light -> 'stage2' ->> 'state' from reveal_probe),
  'revealed',
  'an explicit reveal returns the revealed union for that revision'
);

select cmp_ok(
  (select position('STAGE2_CANARY_DO_NOT_LEAK' in revealed_light::text) from reveal_probe),
  '>',
  0,
  'the revealed projection contains the Stage 2 canary'
);

select is(
  (select jsonb_array_length(revealed_light -> 'sources') from reveal_probe),
  2,
  'the reveal unlocks the post-reveal source of that revision'
);

select throws_ok(
  $sql$select api.reveal_learning(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
         '10000000-0000-4000-8000-000000000002',
         '50000000-0000-4000-8000-000000000009')$sql$,
  'SY003', null,
  'a revision without Stage 2 cannot be revealed'
);

select throws_ok(
  $sql$select api.reveal_learning(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
         '10000000-0000-4000-8000-000000000002',
         '50000000-0000-4000-8000-000000000001')$sql$,
  'SY003', null,
  'a reveal cannot target a revision of another entity'
);

select throws_ok(
  $sql$select count(*) from private.observation_reveals$sql$,
  '42501', null,
  'the browser role cannot read the private reveal table'
);

select throws_ok(
  $sql$select count(*) from private.sources$sql$,
  '42501', null,
  'the browser role cannot read private source records'
);

reset role;

select * from finish();
rollback;

