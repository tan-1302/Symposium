-- =============================================================================
-- BE-04-R1 / pgTAP 12 — reveal-aware source visibility and source-link guards
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(20);

-- A second workspace-A member without any reveal ------------------------------

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'r1.member@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

select is(
  has_table_privilege('authenticated', 'private.visible_sources', 'SELECT'),
  false,
  'the visibility view is not readable by authenticated directly'
);

-- Avery (seed: revealed revision 0002 only) -----------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%POST_REVEAL_SOURCE_CANARY%',
  false,
  'a post-reveal source canary is absent before the user reveals its revision'
);

select is(
  jsonb_array_length(research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  3,
  'only pre-reveal sources and sources revealed for this user are listed'
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%60000000-0000-4000-8000-000000000001%',
  true,
  'a legitimate pre-reveal source stays visible'
);

select set_config(
  'r1.manual',
  (research_api.create_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"title":"R1 manual source","authors":["Historian"],"sourceType":"manual"}'::jsonb
  ) ->> 'id'),
  true
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like ('%' || current_setting('r1.manual') || '%'),
  true,
  'an unlinked manual source is visible immediately'
);

select set_config(
  'r1.manual_link',
  (research_api.link_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', '10000000-0000-4000-8000-000000000001',
    jsonb_build_object('sourceId', current_setting('r1.manual'), 'citationKey', '[R1M]', 'visibility', 'post_reveal')
  ) ->> 'id'),
  true
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like ('%' || current_setting('r1.manual') || '%'),
  false,
  'a manual post-reveal link hides its source until the active revision is revealed'
);

select is(
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    '10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'
  ) -> 'stage2' ->> 'state',
  'revealed',
  'the user explicitly reveals the gating revision'
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%POST_REVEAL_SOURCE_CANARY%',
  true,
  'the gated source appears after this user reveals the exact revision'
);

select is(
  jsonb_array_length(research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  5,
  'revealed post-reveal sources and the manual post-reveal source are now listed'
);

-- Another member never inherits the reveal ------------------------------------

set local request.jwt.claims =
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "member"}';

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%POST_REVEAL_SOURCE_CANARY%',
  false,
  'another workspace member does not inherit the first user reveal'
);

select is(
  jsonb_array_length(research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')),
  2,
  'the second member sees only pre-reveal sources before their own reveal'
);

select is(
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    '10000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000002'
  ) -> 'stage2' ->> 'state',
  'revealed',
  'the second member reveals a different revision'
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%POST_REVEAL_SOURCE_CANARY%',
  false,
  'revealing another revision does not expose the still-gated source'
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like ('%' || current_setting('r1.manual') || '%'),
  false,
  'the manual post-reveal source stays hidden for a member without that reveal'
);

select is(
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    '10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001'
  ) -> 'stage2' ->> 'state',
  'revealed',
  'the second member reveals the gating revision explicitly'
);

select is(
  research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')::text like '%POST_REVEAL_SOURCE_CANARY%',
  true,
  'the gated source becomes visible for the second member after their own reveal'
);

-- Cross-workspace isolation ---------------------------------------------------

set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  research_api.list_sources('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::text like '%POST_REVEAL_SOURCE_CANARY%',
  false,
  'another workspace never sees this workspace source metadata'
);

select throws_ok(
  $sql$select research_api.list_sources('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$sql$,
  'SY003', null,
  'another workspace cannot list this workspace sources'
);

-- Source-link guards ----------------------------------------------------------

set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok(
  format(
    $sql$select research_api.link_source('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
      '10000000-0000-4000-8000-000000000001',
      jsonb_build_object('sourceId', %L, 'citationKey', '[DUP]', 'visibility', 'pre_reveal'))$sql$,
    current_setting('r1.manual')
  ),
  'SY005', null,
  'linking the same source to the same entity twice is a validation error'
);

reset role;

select throws_ok(
  format($sql$select private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', '10000000-0000-4000-8000-000000000005',
    '{"schemaVersion":1,"originators":[],"historicalPeriod":null,"originalContext":[],"significance":[],"bottleneck":[],"problemStatement":[],"investigationQuestions":[],"sourceIds":[]}'::jsonb,
    null, '{}'::jsonb, null, null, null, 1, null,
    jsonb_build_array(
      jsonb_build_object('sourceId', %L, 'visibility', 'pre_reveal', 'citationKey', '[A1]'),
      jsonb_build_object('sourceId', %L, 'visibility', 'pre_reveal', 'citationKey', '[A2]')
    ), true)$sql$,
    current_setting('r1.manual'), current_setting('r1.manual')
  ),
  'SY005', null,
  'publishing duplicate source links for one revision is a validation error'
);

reset role;

select * from finish();
rollback;

