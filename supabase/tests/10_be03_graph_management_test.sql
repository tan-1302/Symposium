-- =============================================================================
-- BE-03 / pgTAP 10 — graph management RPCs, archival, search, clusters,
-- graph_api surface
-- =============================================================================

create extension if not exists pgtap;

begin;

select plan(37);

set local role authenticated;
set local request.jwt.claims =
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- ---------------------------------------------------------------------------
-- 1. graph_api surface
-- ---------------------------------------------------------------------------

select ok(
  has_function_privilege('authenticated', 'graph_api.get_graph_snapshot(uuid,text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'graph_api.update_observation(uuid,uuid,jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'graph_api.search_knowledge(uuid,text)', 'EXECUTE'),
  'authenticated may execute the graph_api wrappers'
);

select is(
  has_function_privilege('anon', 'graph_api.get_graph_snapshot(uuid,text)', 'EXECUTE'),
  false,
  'anon may not execute graph_api wrappers'
);

select is(
  has_schema_privilege('anon', 'graph_api', 'USAGE'),
  false,
  'anon has no usage on graph_api'
);

-- ---------------------------------------------------------------------------
-- 2. Observation and Self-Observation updates
-- ---------------------------------------------------------------------------

select set_config(
  'be03.obs',
  (api.create_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"kind":"observation","title":"BE03 observation","tags":["be03"]}'::jsonb,
    repeat('a', 64), 'be03-observation-0001'
  ) ->> 'id'),
  true
);

select is(
  (api.get_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.obs')::uuid
  ) ->> 'title'),
  'BE03 observation',
  'get_observation returns the stored entity'
);

select is(
  (api.update_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.obs')::uuid,
    '{"expectedVersion":1,"title":"BE03 observation edited","safeSummary":"edited summary"}'::jsonb
  ) ->> 'version')::integer,
  2,
  'update_observation increments the version'
);

select throws_ok(
  format(
    $sql$select api.update_observation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      '{"expectedVersion":1,"title":"stale"}'::jsonb)$sql$,
    current_setting('be03.obs')
  ),
  'SY004', null,
  'a stale expectedVersion is rejected as a conflict'
);

select is(
  (api.get_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.obs')::uuid
  ) ->> 'title'),
  'BE03 observation edited',
  'a rejected update leaves the record unchanged'
);

select throws_ok(
  format(
    $sql$select api.update_observation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      '{"expectedVersion":2,"rawContext":{"schemaVersion":1,"doc":{"type":"doc","content":[]}}}'::jsonb)$sql$,
    current_setting('be03.obs')
  ),
  'SY005', null,
  'raw context is rejected on a formal observation'
);

select ok(
  (api.update_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.obs')::uuid,
    '{"expectedVersion":2,"dimension":"physics","tags":["be03","graph"]}'::jsonb
  ) ->> 'dimension') = 'physics',
  'update_observation persists dimension and tags'
);

-- ---------------------------------------------------------------------------
-- 3. Relationships: membership replacement and validation
-- ---------------------------------------------------------------------------

select set_config(
  'be03.obs2',
  (api.create_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"kind":"observation","title":"BE03 observation two"}'::jsonb,
    repeat('b', 64), 'be03-observation-0002'
  ) ->> 'id'),
  true
);

select set_config(
  'be03.obs3',
  (api.create_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"kind":"observation","title":"BE03 observation three"}'::jsonb,
    repeat('c', 64), 'be03-observation-0003'
  ) ->> 'id'),
  true
);

select set_config(
  'be03.conn',
  (api.create_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'kind', 'connection', 'title', 'BE03 connection',
      'memberIds', jsonb_build_array(current_setting('be03.obs'), current_setting('be03.obs2'))
    ),
    repeat('d', 64), 'be03-connection-0001'
  ) ->> 'id'),
  true
);

select is(
  (select count(*)::integer from public.connection_members m
    where m.connection_id = current_setting('be03.conn')::uuid),
  2,
  'relationship membership is stored in order'
);

select throws_ok(
  format(
    $sql$select api.create_connection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      jsonb_build_object('kind','connection','title','BE03 duplicate members',
        'memberIds', jsonb_build_array(%L, %L)),
      repeat('e',64), 'be03-connection-0002')$sql$,
    current_setting('be03.obs'), current_setting('be03.obs')
  ),
  'SY005', null,
  'duplicate relationship members are rejected'
);

select throws_ok(
  format(
    $sql$select api.create_connection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      jsonb_build_object('kind','connection','title','BE03 cross workspace',
        'memberIds', jsonb_build_array(%L, '10000000-0000-4000-8000-0000000000b1')),
      repeat('f',64), 'be03-connection-0003')$sql$,
    current_setting('be03.obs')
  ),
  'SY005', null,
  'cross-workspace members are rejected'
);

select throws_ok(
  format(
    $sql$select api.update_connection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      jsonb_build_object('expectedVersion', 1, 'memberIds',
        jsonb_build_array(%L, %L)))$sql$,
    current_setting('be03.conn'),
    current_setting('be03.obs'), current_setting('be03.obs')
  ),
  'SY005', null,
  'membership replacement rejects duplicate members'
);

select is(
  (api.update_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.conn')::uuid,
    jsonb_build_object(
      'expectedVersion', 1,
      'memberIds', jsonb_build_array(
        current_setting('be03.obs3'), current_setting('be03.obs'), current_setting('be03.obs2')
      )
    )
  ) ->> 'activeRevisionId'),
  null,
  'membership replacement clears the active research revision'
);

select is(
  (api.get_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.conn')::uuid
  ) ->> 'memberIds')::jsonb,
  jsonb_build_array(
    current_setting('be03.obs3'), current_setting('be03.obs'), current_setting('be03.obs2')
  ),
  'ordered membership persists after replacement'
);

select set_config(
  'be03.self',
  (api.create_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'kind', 'self-string', 'rationale', 'BE03 personal thread',
      'style', jsonb_build_object('tone', 'strong', 'weight', 2, 'dash', 'dashed'),
      'memberIds', jsonb_build_array(current_setting('be03.obs'), current_setting('be03.obs2'))
    ),
    repeat('1', 64), 'be03-selfstring-0001'
  ) ->> 'id'),
  true
);

select is(
  (api.update_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.self')::uuid,
    '{"expectedVersion":1,"title":null,"rationale":"Edited rationale","style":{"tone":"muted","weight":1,"dash":"solid"}}'::jsonb
  ) ->> 'style')::jsonb,
  '{"tone":"muted","weight":1,"dash":"solid"}'::jsonb,
  'Self-String styling persists across updates'
);

select throws_ok(
  format(
    $sql$select api.update_connection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      jsonb_build_object('expectedVersion', 2, 'memberIds',
        jsonb_build_array(%L, %L, %L)))$sql$,
    current_setting('be03.self'),
    current_setting('be03.obs'), current_setting('be03.obs2'), current_setting('be03.obs3')
  ),
  'SY005', null,
  'a Self-String still requires exactly two members after an update'
);

select throws_ok(
  format(
    $sql$select api.update_connection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      '{"expectedVersion":2,"rationale":"not allowed"}'::jsonb)$sql$,
    current_setting('be03.conn')
  ),
  'SY005', null,
  'a formal Connection rejects a rationale update'
);

-- ---------------------------------------------------------------------------
-- 4. Archive preview and archival
-- ---------------------------------------------------------------------------

select set_config(
  'be03.archive_preview',
  api.preview_archive(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', current_setting('be03.obs')::uuid
  )::text,
  true
);

select is(
  (current_setting('be03.archive_preview')::jsonb -> 'counts' ->> 'affectedRelationships')::integer,
  2,
  'archive preview reports the incident relationships'
);

select is(
  (current_setting('be03.archive_preview')::jsonb -> 'counts' ->> 'preservedResearchEntries')::integer,
  0,
  'archive preview reports preserved research entries'
);

select throws_ok(
  format(
    $sql$select api.archive_observation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid, 99)$sql$,
    current_setting('be03.obs')
  ),
  'SY004', null,
  'archiving with a stale version is a conflict'
);

select is(
  jsonb_array_length(
    api.archive_observation(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', current_setting('be03.obs')::uuid, 3
    ) -> 'archivedRelationshipIds'
  ),
  2,
  'archiving an observation archives both incident relationships'
);

select is(
  (api.get_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', current_setting('be03.obs')::uuid
  ) ->> 'status'),
  'archived',
  'the archived observation is no longer active'
);

select is(
  (api.get_connection(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', current_setting('be03.conn')::uuid
  ) ->> 'status'),
  'archived',
  'incident relationships are archived atomically'
);

select is(
  jsonb_array_length(
    (api.get_connection(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', current_setting('be03.conn')::uuid
    ) -> 'memberIds')
  ),
  3,
  'historical relationship membership is preserved after archival'
);

select throws_ok(
  format(
    $sql$select api.archive_observation('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid, 4)$sql$,
    current_setting('be03.obs')
  ),
  'SY004', null,
  'archiving an already archived observation is a conflict'
);

select throws_ok(
  format(
    $sql$select api.preview_archive('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'observation', %L::uuid)$sql$,
    current_setting('be03.obs')
  ),
  'SY005', null,
  'previewing an archived entity is rejected'
);

select throws_ok(
  format(
    $sql$select api.archive_connection('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', %L::uuid, 1)$sql$,
    current_setting('be03.self')
  ),
  'SY003', null,
  'another workspace cannot archive this relationship'
);

-- ---------------------------------------------------------------------------
-- 5. Safe lexical search
-- ---------------------------------------------------------------------------

select is(
  (select count(*)::integer
     from jsonb_array_elements(
       api.search_knowledge('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'BE03 observation two')
     ) as e(value)
    where e.value ->> 'id' = current_setting('be03.obs2')),
  1,
  'search finds an active observation by title'
);

select set_config(
  'be03.tagged',
  (api.update_observation(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.obs2')::uuid,
    jsonb_build_object('expectedVersion', 1, 'tags', jsonb_build_array('graph', 'be03'))
  ) ->> 'id'),
  true
);

select is(
  (select count(*)::integer
     from jsonb_array_elements(
       api.search_knowledge('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'graph')
     ) as r(value),
     jsonb_array_elements_text(r.value -> 'matchedFields') as f(field)
    where r.value ->> 'id' = current_setting('be03.obs2')
      and f.field = 'tag'),
  1,
  'search reports the matched tag field'
);

select is(
  (select count(*)::integer
     from jsonb_array_elements(
       api.search_knowledge('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'be03 observation')
     ) as e(value)
    where e.value ->> 'id' = current_setting('be03.obs')),
  0,
  'search excludes archived entities'
);

select throws_ok(
  $sql$select api.search_knowledge('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a')$sql$,
  'SY005', null,
  'search rejects a one-character query'
);

-- ---------------------------------------------------------------------------
-- 6. Cluster persistence
-- ---------------------------------------------------------------------------

select set_config(
  'be03.cluster',
  (api.create_cluster(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    jsonb_build_object(
      'label', 'BE03 cluster',
      'safeSummary', 'Cluster foundation',
      'memberIds', jsonb_build_array(current_setting('be03.obs2'), current_setting('be03.obs3'))
    )
  ) ->> 'id'),
  true
);

select is(
  jsonb_array_length(
    api.get_clusters('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') -> 0 -> 'memberIds'
  ),
  2,
  'cluster membership is persisted in order'
);

select is(
  (api.update_cluster(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    current_setting('be03.cluster')::uuid,
    jsonb_build_object('expectedVersion', 1, 'label', 'BE03 cluster renamed',
      'memberIds', jsonb_build_array(current_setting('be03.obs3')))
  ) ->> 'version')::integer,
  2,
  'update_cluster bumps the cluster version'
);

select throws_ok(
  format(
    $sql$select api.update_cluster('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', %L::uuid,
      '{"expectedVersion":1,"label":"stale"}'::jsonb)$sql$,
    current_setting('be03.cluster')
  ),
  'SY004', null,
  'a stale cluster update is a conflict'
);

select throws_ok(
  format(
    $sql$select api.create_cluster('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      jsonb_build_object('label','Cross workspace cluster',
        'memberIds', jsonb_build_array('10000000-0000-4000-8000-0000000000b1')))$sql$
  ),
  'SY005', null,
  'cluster membership rejects another workspace''s observation'
);

select is(
  (select count(*)::integer from public.clusters c
    where c.workspace_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  0,
  'clusters remain workspace scoped'
);

reset role;

select * from finish();
rollback;


