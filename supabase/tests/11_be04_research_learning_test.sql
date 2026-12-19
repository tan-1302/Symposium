-- =============================================================================
-- BE-04 / pgTAP 11 — research publication, immutable revisions, reveal
-- authorization, personal research, sources and Stage 2 canaries
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(46);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- Fixtures ------------------------------------------------------------------

select set_config(
  't.src',
  (research_api.create_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"title":"BE04 canary source","url":"https://example.org/be04","authors":["Historian"],"sourceType":"web"}'::jsonb
  ) ->> 'id'),
  true
);

select set_config(
  't.src2',
  (research_api.create_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"title":"BE04 second source","authors":["Historian"],"sourceType":"manual"}'::jsonb
  ) ->> 'id'),
  true
);

select set_config(
  't.obs',
  (api.create_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"kind":"observation","title":"BE04 research target"}'::jsonb,
    repeat('a', 64), 'be04-observation-0001'
  ) ->> 'id'),
  true
);

select ok(
  has_function_privilege('authenticated', 'research_api.get_learning(uuid,text,uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'research_api.list_research_revisions(uuid,text,uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'research_api.create_source(uuid,jsonb)', 'EXECUTE'),
  'authenticated may execute the research_api wrappers'
);

select is(
  has_function_privilege('anon', 'research_api.get_learning(uuid,text,uuid)', 'EXECUTE'),
  false,
  'anon may not execute research_api wrappers'
);

select is(
  has_function_privilege(
    'authenticated',
    'private.publish_research_revision(uuid,text,uuid,jsonb,jsonb,jsonb,text,text,text,integer,uuid,jsonb,boolean)',
    'EXECUTE'
  ),
  false,
  'research publication is not executable by authenticated users'
);

select is(
  has_function_privilege(
    'service_role',
    'private.publish_research_revision(uuid,text,uuid,jsonb,jsonb,jsonb,text,text,text,integer,uuid,jsonb,boolean)',
    'EXECUTE'
  ),
  true,
  'research publication is executable by the service role'
);

-- Stage 1 only publication (no Stage 2 yet) ---------------------------------

reset role;

select set_config(
  't.rev1',
  (private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid,
    jsonb_build_object(
      'schemaVersion', 1,
      'originators', jsonb_build_array(jsonb_build_object(
        'name', 'Analyst', 'context', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'context')),
        'sourceIds', jsonb_build_array(current_setting('t.src'))
      )),
      'historicalPeriod', '17th century',
      'originalContext', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'STAGE1_ONLY_CONTEXT')),
      'significance', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'significance')),
      'bottleneck', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'bottleneck')),
      'problemStatement', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'problem')),
      'investigationQuestions', jsonb_build_array(jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'why?'))),
      'sourceIds', jsonb_build_array(current_setting('t.src'))
    ),
    null, '{"fixture":"stage1-only"}'::jsonb, 'synthetic', 'fixture', 'v1', 1, null,
    jsonb_build_array(jsonb_build_object('sourceId', current_setting('t.src'), 'visibility', 'pre_reveal', 'citationKey', '[S1]')),
    true
  ) ->> 'revisionId'),
  true
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.get_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  ) -> 'stage2' ->> 'state',
  'not_generated',
  'a Stage 1 only revision projects stage 2 as not_generated'
);

reset role;

select set_config(
  't.rev2',
  (private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid,
    jsonb_build_object(
      'schemaVersion', 1,
      'originators', jsonb_build_array(),
      'historicalPeriod', null,
      'originalContext', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'Stage 1 context')),
      'significance', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'significance')),
      'bottleneck', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'bottleneck')),
      'problemStatement', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'problem')),
      'investigationQuestions', jsonb_build_array(),
      'sourceIds', jsonb_build_array(current_setting('t.src'))
    ),
    jsonb_build_object(
      'schemaVersion', 1,
      'coreSolution', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'STAGE2_CANARY_BE04_SOLUTION')),
      'mechanism', jsonb_build_array(jsonb_build_object('type', 'paragraph', 'text', 'mechanism')),
      'timeline', jsonb_build_array(),
      'originalBreakthrough', null,
      'intermediateWorkarounds', jsonb_build_array(),
      'modernDevelopments', jsonb_build_array(),
      'limitations', jsonb_build_array(),
      'crossDimensionalFraming', jsonb_build_array(),
      'claims', jsonb_build_array(),
      'sourceIds', jsonb_build_array(current_setting('t.src'))
    ),
    '{"fixture":"stage1-and-2"}'::jsonb, 'synthetic', 'fixture', 'v1', 1, null,
    jsonb_build_array(
      jsonb_build_object('sourceId', current_setting('t.src'), 'visibility', 'pre_reveal', 'citationKey', '[S1]'),
      jsonb_build_object('sourceId', current_setting('t.src2'), 'visibility', 'post_reveal', 'citationKey', '[S2]')
    ),
    true
  ) ->> 'revisionId'),
  true
);

select is(
  (select count(*)::integer from private.observation_revisions
    where observation_id = current_setting('t.obs')::uuid),
  2,
  'each publication creates a new immutable revision'
);

select is(
  (select active_revision_id from public.observations
    where id = current_setting('t.obs')::uuid),
  current_setting('t.rev2')::uuid,
  'publication activates the new revision'
);

select is(
  (select status from public.observations where id = current_setting('t.obs')::uuid),
  'ready',
  'publication marks the entity ready'
);

select is(
  (select revision_no from private.observation_revisions
    where id = current_setting('t.rev2')::uuid),
  2,
  'revision numbers increment safely'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config(
  't.locked',
  research_api.get_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  )::text,
  true
);

select is(
  current_setting('t.locked')::jsonb -> 'stage2' ->> 'state',
  'locked',
  'an unrevealed revision projects stage 2 as locked'
);

select is(
  current_setting('t.locked')::text like '%STAGE2_CANARY_BE04_SOLUTION%',
  false,
  'the locked projection contains no Stage 2 canary'
);

select is(
  current_setting('t.locked')::text like '%BE04 canary source%',
  true,
  'pre-reveal sources are visible while locked'
);

select is(
  jsonb_array_length(current_setting('t.locked')::jsonb -> 'sources'),
  1,
  'post-reveal source links stay hidden while locked'
);

select is(
  (select count(*)::integer
     from jsonb_array_elements(current_setting('t.locked')::jsonb -> 'sources') as e(value)
    where e.value ->> 'visibility' = 'post_reveal'),
  0,
  'no post_reveal source leaks before reveal'
);

select set_config(
  't.revisions',
  research_api.list_research_revisions(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  )::text,
  true
);

select is(
  jsonb_array_length(current_setting('t.revisions')::jsonb),
  2,
  'revision history lists both revisions'
);

select is(
  current_setting('t.revisions')::text like '%STAGE2_CANARY_BE04_SOLUTION%',
  false,
  'revision history carries no Stage 2 content'
);

select is(
  (select e.value ->> 'stage2State'
     from jsonb_array_elements(current_setting('t.revisions')::jsonb) as e(value)
    where e.value ->> 'id' = current_setting('t.rev2')),
  'locked',
  'revision history reports the per-user locked state'
);

select is(
  (select e.value ->> 'stage2State'
     from jsonb_array_elements(current_setting('t.revisions')::jsonb) as e(value)
    where e.value ->> 'id' = current_setting('t.rev1')),
  'none',
  'a Stage 1 only revision reports no Stage 2'
);

select is(
  research_api.get_learning_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    current_setting('t.obs')::uuid, current_setting('t.rev1')::uuid
  ) -> 'stage2' ->> 'state',
  'not_generated',
  'historical Stage 1 only revision stays not_generated'
);

select set_config(
  't.revealed',
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    current_setting('t.obs')::uuid, current_setting('t.rev2')::uuid
  )::text,
  true
);

select is(
  current_setting('t.revealed')::jsonb -> 'stage2' ->> 'state',
  'revealed',
  'an explicit reveal returns the Stage 2 projection'
);

select is(
  current_setting('t.revealed')::text like '%STAGE2_CANARY_BE04_SOLUTION%',
  true,
  'the revealed projection contains the Stage 2 content'
);

select is(
  jsonb_array_length(current_setting('t.revealed')::jsonb -> 'sources'),
  2,
  'post-reveal sources become visible after reveal'
);

select set_config(
  't.revealed_again',
  research_api.reveal_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    current_setting('t.obs')::uuid, current_setting('t.rev2')::uuid
  )::text,
  true
);

select is(
  current_setting('t.revealed_again')::jsonb,
  current_setting('t.revealed')::jsonb,
  'repeated reveal requests are idempotent'
);

reset role;

select is(
  (select count(*)::integer from private.observation_reveals
    where revision_id = current_setting('t.rev2')::uuid),
  1,
  'one reveal record is stored per user and revision'
);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select is(
  research_api.get_learning_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    current_setting('t.obs')::uuid, current_setting('t.rev1')::uuid
  )::text like '%STAGE2_CANARY_BE04_SOLUTION%',
  false,
  'revealing one revision does not reveal another revision'
);

-- A second workspace member never inherits the first user's reveal -----------

reset role;
insert into auth.users (id, aud, role, email)
values ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated', 'be04.member@symposium.local')
on conflict (id) do nothing;
insert into private.workspace_members (workspace_id, user_id, role)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '33333333-3333-4333-8333-333333333333', 'member')
on conflict do nothing;

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated"}';

select is(
  research_api.get_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  ) -> 'stage2' ->> 'state',
  'locked',
  'another workspace member never inherits a reveal'
);

select is(
  research_api.get_learning(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  )::text like '%STAGE2_CANARY_BE04_SOLUTION%',
  false,
  'another member sees no Stage 2 canary'
);

set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select throws_ok(
  format(
    $sql$select research_api.get_learning('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid)$sql$,
    current_setting('t.obs')
  ),
  'SY003', null,
  'another workspace cannot read this learning projection'
);

-- Publication validation ----------------------------------------------------

reset role;

select throws_ok(
  format($sql$select private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid,
    '{"schemaVersion":1,"originators":[],"historicalPeriod":null,"originalContext":[],"bottleneck":[],"problemStatement":[],"investigationQuestions":[],"sourceIds":[]}'::jsonb,
    null, '{}'::jsonb, null, null, null, 1, null, '[]'::jsonb, true)$sql$, current_setting('t.obs')),
  'SY005', null,
  'publication rejects a Stage 1 document missing required sections'
);

select throws_ok(
  format($sql$select private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid,
    '{"schemaVersion":2,"originators":[],"historicalPeriod":null,"originalContext":[],"significance":[],"bottleneck":[],"problemStatement":[],"investigationQuestions":[],"sourceIds":[]}'::jsonb,
    null, '{}'::jsonb, null, null, null, 1, null, '[]'::jsonb, true)$sql$, current_setting('t.obs')),
  'SY005', null,
  'publication rejects an unsupported research schema version'
);

select throws_ok(
  format($sql$select private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid,
    '{"schemaVersion":1,"originators":[],"historicalPeriod":null,"originalContext":[],"significance":[],"bottleneck":[],"problemStatement":[],"investigationQuestions":[],"sourceIds":["99999999-9999-4999-8999-999999999999"]}'::jsonb,
    null, '{}'::jsonb, null, null, null, 1, null, '[]'::jsonb, true)$sql$, current_setting('t.obs')),
  'SY005', null,
  'publication rejects a citation to a source outside the workspace'
);

select is(
  (select count(*)::integer from private.observation_revisions
    where observation_id = current_setting('t.obs')::uuid),
  2,
  'failed publications leave no partial revision rows'
);

select is(
  (select active_revision_id from public.observations
    where id = current_setting('t.obs')::uuid),
  current_setting('t.rev2')::uuid,
  'failed publications leave the active revision unchanged'
);

-- Personal research entries --------------------------------------------------

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select set_config(
  't.entry',
  (research_api.create_research_entry(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'entityRef', jsonb_build_object('type', 'observation', 'id', current_setting('t.obs')),
      'type', 'hypothesis',
      'content', jsonb_build_object(
        'schemaVersion', 1,
        'doc', jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', 'inline $\frac{a}{b}$ math')
          ))
        ))
      )
    ),
    repeat('b', 64), 'be04-research-entry-1'
  ) ->> 'id'),
  true
);

select is(
  (research_api.create_research_entry(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'entityRef', jsonb_build_object('type', 'observation', 'id', current_setting('t.obs')),
      'type', 'hypothesis',
      'content', jsonb_build_object(
        'schemaVersion', 1,
        'doc', jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', 'inline $\frac{a}{b}$ math')
          ))
        ))
      )
    ),
    repeat('b', 64), 'be04-research-entry-1'
  ) ->> 'id'),
  current_setting('t.entry'),
  'idempotent research creation replays the original entry'
);

select is(
  (select count(*)::integer from jsonb_array_elements(
     research_api.list_research_entries(
       'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
     )) as e(value)
    where e.value ->> 'id' = current_setting('t.entry')),
  1,
  'research entries are listed for their entity'
);

select is(
  (research_api.list_research_entries(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid
  ) -> 0 -> 'content' -> 'doc' -> 'content' -> 0 -> 'content' -> 0 ->> 'text'),
  'inline $\frac{a}{b}$ math',
  'exact LaTeX text round-trips through JSONB'
);

select is(
  (research_api.update_research_entry(
    current_setting('t.entry')::uuid, 1,
    jsonb_build_object(
      'expectedVersion', 1, 'content', jsonb_build_object(
        'schemaVersion', 1,
        'doc', jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
          jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
            jsonb_build_object('type', 'text', 'text', 'updated research')
          ))
        ))
      )
    )
  ) ->> 'version')::integer,
  2,
  'updating research increments the entry version'
);

select throws_ok(
  format(
    $sql$select research_api.update_research_entry(%L::uuid, 1,
      jsonb_build_object('expectedVersion', 1, 'content',
        '{"schemaVersion":1,"doc":{"type":"doc","content":[]}}'::jsonb))$sql$,
    current_setting('t.entry')
  ),
  'SY004', null,
  'a stale research update is a conflict'
);

select throws_ok(
  format(
    $sql$select research_api.delete_research_entry(%L::uuid, 1, 'be04-delete-stale-1', repeat('c', 64))$sql$,
    current_setting('t.entry')
  ),
  'SY004', null,
  'a stale research deletion is a conflict'
);

select is(
  (select count(*)::integer from public.research_entries
    where id = current_setting('t.entry')::uuid),
  1,
  'a stale deletion leaves the entry intact'
);

select is(
  (research_api.delete_research_entry(
    current_setting('t.entry')::uuid, 2, 'be04-delete-entry-1', repeat('d', 64)
  ) ->> 'deleted')::boolean,
  true,
  'versioned deletion removes the research entry'
);

-- Sources --------------------------------------------------------------------

select throws_ok(
  $sql$select research_api.create_source('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"title":"Unsafe","url":"ftp://example.org/file"}'::jsonb)$sql$,
  'SY005', null,
  'unsafe source URL protocols are rejected'
);

select set_config(
  't.link_manual',
  (research_api.link_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid,
    jsonb_build_object('sourceId', current_setting('t.src'), 'citationKey', '[M1]', 'visibility', 'pre_reveal')
  ) ->> 'id'),
  true
);

select set_config(
  't.link_revision',
  (research_api.link_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('t.obs')::uuid,
    jsonb_build_object('sourceId', current_setting('t.src2'), 'citationKey', '[R1]', 'visibility', 'pre_reveal',
      'revisionId', current_setting('t.rev1'))
  ) ->> 'id'),
  true
);

select throws_ok(
  format(
    $sql$select research_api.unlink_source('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid, %L::uuid)$sql$,
    current_setting('t.obs'), current_setting('t.link_revision')
  ),
  'SY005', null,
  'a source linked to a published revision cannot be unlinked'
);

select is(
  (research_api.unlink_source(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation',
    current_setting('t.obs')::uuid, current_setting('t.link_manual')::uuid
  ) ->> 'deleted')::boolean,
  true,
  'a manual source link can be removed'
);

set local request.jwt.claims =
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select set_config(
  't.foreign_src',
  (research_api.create_source(
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '{"title":"Foreign source"}'::jsonb
  ) ->> 'id'),
  true
);

set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

select throws_ok(
  format(
    $sql$select research_api.link_source('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid,
      jsonb_build_object('sourceId', %L, 'citationKey', '[X1]'))$sql$,
    current_setting('t.obs'), current_setting('t.foreign_src')
  ),
  'SY005', null,
  'a source from another workspace cannot be linked'
);

-- Publication is rejected for archived entities ------------------------------

select set_config(
  't.archived_obs',
  (api.create_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"kind":"observation","title":"BE04 archived target"}'::jsonb,
    repeat('e', 64), 'be04-observation-0002'
  ) ->> 'id'),
  true
);

select api.archive_observation(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', current_setting('t.archived_obs')::uuid, 1
);

reset role;

select throws_ok(
  format($sql$select private.publish_research_revision(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid,
    '{"schemaVersion":1,"originators":[],"historicalPeriod":null,"originalContext":[],"significance":[],"bottleneck":[],"problemStatement":[],"investigationQuestions":[],"sourceIds":[]}'::jsonb,
    null, '{}'::jsonb, null, null, null, 1, null, '[]'::jsonb, true)$sql$,
    current_setting('t.archived_obs')),
  'SY005', null,
  'archived entities cannot receive new research'
);

reset role;

select * from finish();
rollback;





