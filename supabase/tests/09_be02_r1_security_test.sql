-- =============================================================================
-- BE-02-R1 / pgTAP 09 — auth_api surface, service_role privileges, default ACLs
-- and NULL-safe validation regression tests
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(61);

insert into auth.users (id, aud, role, email)
values ('66666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated',
        'r1@symposium.local')
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Narrow auth_api schema and privileged boundary
-- ---------------------------------------------------------------------------

select ok(to_regnamespace('auth_api') is not null, 'auth_api schema exists');

select ok(
  has_schema_privilege('authenticated', 'auth_api', 'USAGE'),
  'authenticated has USAGE on auth_api'
);

select is(
  has_schema_privilege('anon', 'auth_api', 'USAGE'),
  false,
  'anon has no USAGE on auth_api'
);

select is(
  has_function_privilege('authenticated', 'auth_api.get_session_context()', 'EXECUTE'),
  true,
  'authenticated may execute auth_api.get_session_context'
);

select is(
  has_function_privilege('anon', 'auth_api.get_session_context()', 'EXECUTE'),
  false,
  'anon may not execute auth_api.get_session_context'
);

select is(
  has_function_privilege('authenticated', 'auth_api.bootstrap_account(text,text)', 'EXECUTE'),
  true,
  'authenticated may execute auth_api.bootstrap_account'
);

select is(
  has_function_privilege('anon', 'auth_api.bootstrap_account(text,text)', 'EXECUTE'),
  false,
  'anon may not execute auth_api.bootstrap_account'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  auth_api.get_session_context() ->> 'userId',
  '11111111-1111-4111-8111-111111111111',
  'auth_api.get_session_context derives the actor from auth.uid()'
);

select is(
  auth_api.get_session_context() ->> 'workspaceId',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'auth_api.get_session_context returns the actor workspace'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"role": "authenticated"}';

select throws_ok(
  $sql$select auth_api.get_session_context()$sql$,
  'SY001', null,
  'auth_api.get_session_context rejects a missing verified subject'
);

reset role;
set local role anon;

select throws_ok(
  $sql$select auth_api.get_session_context()$sql$,
  '42501', null,
  'anon direct auth_api RPC call is refused'
);

reset role;

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "66666666-6666-4666-8666-666666666666", "role": "authenticated"}';

select is(
  auth_api.get_session_context(),
  null::jsonb,
  'unprovisioned account has no auth_api session context'
);

select set_config(
  'r1.workspace_id',
  auth_api.bootstrap_account('r1user', 'R1 workspace')::text,
  true
);

select is(
  (auth_api.get_session_context() ->> 'workspaceId')::uuid,
  current_setting('r1.workspace_id')::uuid,
  'auth_api.bootstrap_account provisions an idempotent private workspace'
);

select is(
  auth_api.get_session_context() ->> 'role',
  'owner',
  'auth_api bootstrap assigns the owner role'
);

reset role;

-- ---------------------------------------------------------------------------
-- 2. service_role helper grants and privileged table operations
-- ---------------------------------------------------------------------------

select ok(
  has_function_privilege('service_role', 'private.tags_within_limits(text[])', 'EXECUTE')
  and has_function_privilege('service_role', 'private.link_style_is_valid(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.viewport_is_valid(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.text_array_within_limits(text[],integer,integer)', 'EXECUTE'),
  'service_role can execute constraint helper functions'
);

select ok(
  has_function_privilege('service_role', 'private.assert_rich_doc(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.rich_doc_violation(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.tiptap_node_violation(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.tiptap_attrs_violation(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.tiptap_marks_violation(jsonb)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.tiptap_node_allowed(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.tiptap_child_allowed(text,text)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.doc_url_is_safe(text)', 'EXECUTE')
  and has_function_privilege('service_role', 'private.latex_violation(text)', 'EXECUTE'),
  'service_role can execute the complete RichDoc validation dependency chain'
);

select is(
  has_function_privilege('authenticated', 'private.assert_rich_doc(jsonb)', 'EXECUTE'),
  false,
  'authenticated still cannot execute private RichDoc helpers'
);

select is(
  has_function_privilege('anon', 'private.tags_within_limits(text[])', 'EXECUTE'),
  false,
  'anon still cannot execute private constraint helpers'
);

select is(
  has_function_privilege('authenticated', 'private.link_style_is_valid(jsonb)', 'EXECUTE'),
  false,
  'authenticated still cannot execute the style validator'
);

set local role service_role;

select lives_ok(
  $sql$insert into public.observations
         (id, workspace_id, created_by, kind, origin, title, raw_context, tags)
       values ('30000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'self_observation', 'self_observation', 'r1 service probe',
               jsonb_build_object('schemaVersion', 1, 'doc',
                 jsonb_build_object('type', 'doc', 'content', jsonb_build_array())),
               array['probe'])$sql$,
  'service_role can insert an observation with rawContext/tag validation'
);

select lives_ok(
  $sql$insert into public.connections
         (id, workspace_id, created_by, kind, title, rationale, style)
       values ('40000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'self_string', 'r1 service probe', 'r1 rationale',
               jsonb_build_object('tone', 'normal', 'weight', 1, 'dash', 'dashed'))$sql$,
  'service_role can insert a relationship with style validation'
);

select lives_ok(
  $sql$insert into public.connection_members
         (workspace_id, connection_id, observation_id, ordinal)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '40000000-0000-4000-8000-00000000bb01',
               '30000000-0000-4000-8000-00000000bb01', 0)$sql$,
  'service_role can insert relationship membership triggers'
);

select lives_ok(
  $sql$insert into public.research_entries
         (workspace_id, created_by, observation_id, type, content)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               '10000000-0000-4000-8000-000000000001', 'hypothesis',
               jsonb_build_object('schemaVersion', 1, 'doc',
                 jsonb_build_object('type', 'doc', 'content', jsonb_build_array())))$sql$,
  'service_role can insert research content with RichDoc validation'
);

select lives_ok(
  $sql$insert into public.graph_layouts
         (id, workspace_id, user_id, view_key, viewport)
       values ('70000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111', 'focus',
               jsonb_build_object('x', 0, 'y', 0, 'zoom', 1))$sql$,
  'service_role can insert a graph layout with viewport validation'
);

select lives_ok(
  $sql$insert into public.graph_layout_positions
         (workspace_id, layout_id, observation_id, x, y)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '70000000-0000-4000-8000-00000000bb01',
               '30000000-0000-4000-8000-00000000bb01', 10, 20)$sql$,
  'service_role can insert graph layout positions'
);

select lives_ok(
  $sql$insert into private.sources
         (id, workspace_id, created_by, title, authors)
       values ('91000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111', 'r1 service source',
               array['Probe Author'])$sql$,
  'service_role can insert a private source with authors validation'
);

select lives_ok(
  $sql$insert into private.observation_revisions
         (id, workspace_id, observation_id, revision_no, stage1, stage2,
          provenance, schema_version, created_by)
       values ('90000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '30000000-0000-4000-8000-00000000bb01', 1,
               jsonb_build_object('schemaVersion', 1, 'doc',
                 jsonb_build_object('type', 'doc', 'content', jsonb_build_array())),
               jsonb_build_object('schemaVersion', 1, 'doc',
                 jsonb_build_object('type', 'doc', 'content', jsonb_build_array())),
               jsonb_build_object(), 1,
               '11111111-1111-4111-8111-111111111111')$sql$,
  'service_role can insert a private revision with RichDoc validation'
);

select lives_ok(
  $sql$insert into private.observation_sources
         (id, workspace_id, observation_id, revision_id, source_id, citation_key)
       values ('92000000-0000-4000-8000-00000000bb01',
               'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '30000000-0000-4000-8000-00000000bb01',
               '90000000-0000-4000-8000-00000000bb01',
               '91000000-0000-4000-8000-00000000bb01', '[S1]')$sql$,
  'service_role can insert private revision source links'
);

select throws_ok(
  $sql$insert into public.connections
         (workspace_id, created_by, kind, title, rationale, style)
       values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
               '11111111-1111-4111-8111-111111111111',
               'self_string', 'r1 invalid style', 'r1 rationale',
               jsonb_build_object('tone', null::text, 'weight', 1, 'dash', 'solid'))$sql$,
  '23514', null,
  'service_role null-tone style is rejected by the CHECK constraint'
);

reset role;

-- ---------------------------------------------------------------------------
-- 3. Effective default privileges for future functions
-- ---------------------------------------------------------------------------

create function private.r1_default_probe() returns integer language sql as 'select 1';
create function auth_api.r1_default_probe() returns integer language sql as 'select 1';
create function api.r1_default_probe() returns integer language sql as 'select 1';

select is(
  (select count(*)::integer from (values
     ('private.r1_default_probe()'),
     ('auth_api.r1_default_probe()'),
     ('api.r1_default_probe()')) as probe(fn)
    where has_function_privilege('anon', probe.fn, 'EXECUTE')),
  0,
  'future functions deny PUBLIC/anon execute'
);

select is(
  (select count(*)::integer from (values
     ('private.r1_default_probe()'),
     ('auth_api.r1_default_probe()'),
     ('api.r1_default_probe()')) as probe(fn)
    where has_function_privilege('authenticated', probe.fn, 'EXECUTE')),
  0,
  'future functions deny authenticated execute'
);

select is(
  (select count(*)::integer from (values
     ('private.r1_default_probe()'),
     ('auth_api.r1_default_probe()'),
     ('api.r1_default_probe()')) as probe(fn)
    where has_function_privilege('service_role', probe.fn, 'EXECUTE')),
  0,
  'future functions deny service_role execute unless explicitly granted'
);

select is(
  (select count(*)::integer from (values
     ('private.r1_default_probe()'),
     ('auth_api.r1_default_probe()'),
     ('api.r1_default_probe()')) as probe(fn)
    where has_function_privilege('postgres', probe.fn, 'EXECUTE')),
  3,
  'future functions remain executable by the owner role'
);

select ok(
  has_function_privilege('authenticated', 'api.get_graph_snapshot(uuid,text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'auth_api.get_session_context()', 'EXECUTE'),
  'existing intentional function grants are preserved'
);

drop function private.r1_default_probe();
drop function auth_api.r1_default_probe();
drop function api.r1_default_probe();

-- ---------------------------------------------------------------------------
-- 4. NULL-safe validation regressions
-- ---------------------------------------------------------------------------

select is(
  private.link_style_is_valid(jsonb_build_object('tone', null::text, 'weight', 1, 'dash', 'solid')),
  false,
  'link style with JSON null tone is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('weight', 1, 'dash', 'solid')),
  false,
  'link style with missing tone is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('tone', 'normal', 'weight', 1, 'dash', null::text)),
  false,
  'link style with JSON null dash is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('tone', 'normal', 'weight', 1)),
  false,
  'link style with missing dash is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('tone', 'normal', 'weight', null::text, 'dash', 'solid')),
  false,
  'link style with JSON null weight is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('tone', 'normal', 'weight', 5, 'dash', 'solid')),
  false,
  'link style with invalid weight is rejected'
);

select is(
  private.link_style_is_valid(jsonb_build_object('tone', 'normal', 'weight', 1, 'dash', 'solid')),
  true,
  'valid link style is accepted'
);

select is(
  private.link_style_is_valid(null),
  true,
  'null style remains valid for structured Connections'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('id', '10000000-0000-4000-8000-000000000001'))))))))),
  'invalid_entity_ref',
  'entityRef with missing type is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', null::text, 'id', '10000000-0000-4000-8000-000000000001'))))))))),
  'invalid_entity_ref',
  'entityRef with null type is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'note', 'id', '10000000-0000-4000-8000-000000000001'))))))))),
  'invalid_entity_ref',
  'entityRef with invalid type is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'observation'))))))))),
  'invalid_entity_ref',
  'entityRef with missing id is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'observation', 'id', null::text))))))))),
  'invalid_entity_ref',
  'entityRef with null id is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'observation', 'id', 'not-a-uuid'))))))))),
  'invalid_entity_ref',
  'entityRef with malformed id is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'observation', 'id', '10000000-0000-4000-8000-000000000001'))))))))),
  null,
  'valid entityRef is accepted'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('type', 'observation',
            'id', '10000000-0000-4000-8000-000000000001', 'extra', 1))))))))),
  'invalid_entity_ref',
  'entityRef with an unexpected extra key is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'entityReference', 'attrs', jsonb_build_object(
          'entityRef', jsonb_build_object('foo', 'x', 'bar', 'y'))))))))),
  'invalid_entity_ref',
  'entityRef with arbitrary two-key object is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'x',
          'marks', jsonb_build_array(jsonb_build_object('attrs', jsonb_build_object()))))))))),
  'unsupported_mark',
  'mark with missing type is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'x',
          'marks', jsonb_build_array(jsonb_build_object('type', null::text))))))))),
  'unsupported_mark',
  'mark with null type is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'x',
          'marks', jsonb_build_array(jsonb_build_object('type', 'link',
            'attrs', jsonb_build_object('href', 'https://example.com',
              'target', null::text)))))))))),
  'invalid_link_target',
  'link mark with null target is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'x',
          'marks', jsonb_build_array(jsonb_build_object('type', 'bold',
            'attrs', null::jsonb))))))))),
  'mark_attrs_not_object',
  'mark with JSON null attrs is rejected'
);

select is(
  private.rich_doc_violation(jsonb_build_object('schemaVersion', 1, 'doc',
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'x',
          'marks', jsonb_build_array(jsonb_build_object('type', 'link',
            'attrs', jsonb_build_object('href', 'https://example.com')))))))))),
  null,
  'valid link mark is accepted'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object('type', null::text,
             'id', '10000000-0000-4000-8000-000000000001'),
           'type', 'hypothesis',
           'content', jsonb_build_object('schemaVersion', 1, 'doc',
             jsonb_build_object('type', 'doc', 'content', jsonb_build_array()))),
         repeat('1', 64), 'r1-research-type-null-1')$sql$,
  'SY006', null,
  'research create rejects a null entityRef type'
);

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object('type', 'observation', 'id', null::text),
           'type', 'hypothesis',
           'content', jsonb_build_object('schemaVersion', 1, 'doc',
             jsonb_build_object('type', 'doc', 'content', jsonb_build_array()))),
         repeat('2', 64), 'r1-research-id-null-0001')$sql$,
  'SY006', null,
  'research create rejects a null entityRef id'
);

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object('type', 'observation'),
           'type', 'hypothesis',
           'content', jsonb_build_object('schemaVersion', 1, 'doc',
             jsonb_build_object('type', 'doc', 'content', jsonb_build_array()))),
         repeat('3', 64), 'r1-research-id-missing1')$sql$,
  'SY006', null,
  'research create rejects a missing entityRef id'
);

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object('type', 'observation',
             'id', '10000000-0000-4000-8000-000000000001'),
           'content', jsonb_build_object('schemaVersion', 1, 'doc',
             jsonb_build_object('type', 'doc', 'content', jsonb_build_array()))),
         repeat('4', 64), 'r1-research-type-missing')$sql$,
  'SY005', null,
  'research create rejects a missing research type'
);

select throws_ok(
  $sql$select api.create_research_entry(
         'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
         jsonb_build_object(
           'entityRef', jsonb_build_object('type', 'observation',
             'id', '10000000-0000-4000-8000-000000000001'),
           'type', 'hypothesis',
           'content',
           '{"schemaVersion":1,"doc":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"entityReference","attrs":{"entityRef":{"type":null,"id":"10000000-0000-4000-8000-000000000001"}}}]}]}}'::jsonb),
         repeat('5', 64), 'r1-research-doc-entityref1')$sql$,
  'SY005', null,
  'research create rejects a nested null entityRef type in RichDoc'
);

reset role;

select * from finish();
rollback;




