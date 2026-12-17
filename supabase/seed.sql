-- =============================================================================
-- Symposium BE-01 / deterministic synthetic seed
-- -----------------------------------------------------------------------------
-- Local development and database-test fixture only. Every value here is
-- synthetic: no real person, credential, private thought or provider payload.
-- The fixed UUIDs are the same ones the FE-03A demo fixtures use, so the shared
-- contract can be compared between the IndexedDB adapter and PostgreSQL.
--
-- Contents: two isolated accounts/workspaces, all four knowledge entity kinds,
-- a three-member Connection, ordered Self-Strings, a locked and a revealed
-- revision with pre/post-reveal sources and canaries, a mathematical personal
-- document, and one canvas layout per user.
--
-- Wrapped in one transaction because connection membership is validated by a
-- deferrable constraint trigger at COMMIT.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Synthetic auth users (Supabase-managed table, local only)
-- -----------------------------------------------------------------------------

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token,
  reauthentication_token,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
)
values
  (
    '11111111-1111-4111-8111-111111111111',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'avery@symposium.local',
    extensions.crypt('symposium-local-seed-only', extensions.gen_salt('bf')),
    '2026-12-12T09:00:00Z',
    '', '', '', '', '', '', '', '',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    '{"username": "avery"}'::jsonb
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'rowan@symposium.local',
    extensions.crypt('symposium-local-seed-only', extensions.gen_salt('bf')),
    '2026-12-12T09:00:00Z',
    '', '', '', '', '', '', '', '',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    '{"username": "rowan"}'::jsonb
  )
on conflict (id) do nothing;

insert into auth.identities (
  id, provider_id, user_id, identity_data, provider,
  last_sign_in_at, created_at, updated_at
)
values
  (
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111111',
    '11111111-1111-4111-8111-111111111111',
    '{"sub": "11111111-1111-4111-8111-111111111111", "email": "avery@symposium.local"}'::jsonb,
    'email', '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
    '2026-12-12T09:00:00Z'
  ),
  (
    '22222222-2222-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222222',
    '22222222-2222-4222-8222-222222222222',
    '{"sub": "22222222-2222-4222-8222-222222222222", "email": "rowan@symposium.local"}'::jsonb,
    'email', '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
    '2026-12-12T09:00:00Z'
  )
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 2. Profile + private workspace + owner membership (the BE-02 bootstrap path)
-- -----------------------------------------------------------------------------

select private.provision_account(
  '11111111-1111-4111-8111-111111111111',
  'avery',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'Avery''s private workspace'
);

select private.provision_account(
  '22222222-2222-4222-8222-222222222222',
  'rowan',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'Rowan''s private workspace'
);

-- -----------------------------------------------------------------------------
-- 3. Graph nodes (workspace A: all four kinds; workspace B: isolation fixture)
-- -----------------------------------------------------------------------------

insert into public.observations (
  id, workspace_id, created_by, kind, origin, title, safe_summary,
  raw_context, dimension, tags, status
)
values
  (
    '10000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'standard', 'ai_generated', 'Light',
    'Electromagnetic radiation that behaves as a wave and as discrete photons.',
    null, 'physics', '{optics,electromagnetism,waves}', 'ready'
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'standard', 'manual', 'Music',
    'Organised sound: pitch, rhythm and timbre arranged over time.',
    null, 'arts', '{sound,harmony,perception}', 'draft'
  ),
  (
    '10000000-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'standard', 'manual', 'Wave Phenomena',
    'Propagation of disturbances through a medium or field.',
    null, 'physics', '{oscillation,interference,resonance}', 'ready'
  ),
  (
    '10000000-0000-4000-8000-000000000005',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'standard', 'manual', 'Fourier Analysis',
    'Decomposition of functions and signals into sums of sinusoids.',
    null, 'mathematics', '{spectrum,transform,signal}', 'ready'
  ),
  (
    '10000000-0000-4000-8000-000000000011',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'self_observation', 'self_observation',
    'Light feels like a wave until it does not',
    'A personal note about the wave/particle picture.',
    $j${
      "schemaVersion": 1,
      "doc": {
        "type": "doc",
        "content": [
          {
            "type": "paragraph",
            "content": [
              {
                "type": "text",
                "text": "Watching a prism split a beam, I keep picturing a wave. Then the photoelectric effect breaks the picture."
              }
            ]
          },
          {
            "type": "blockMath",
            "attrs": { "latex": "c = \\lambda f" }
          }
        ]
      }
    }$j$::jsonb,
    'physics', '{perception,optics}', 'draft'
  ),
  (
    '10000000-0000-4000-8000-000000000012',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'self_observation', 'self_observation',
    'Why chord progressions feel inevitable',
    'A personal note about resolution and expectation.',
    $j${
      "schemaVersion": 1,
      "doc": {
        "type": "doc",
        "content": [
          {
            "type": "paragraph",
            "content": [
              {
                "type": "text",
                "text": "A dominant chord wants to resolve. Is that cultural conditioning, shared overtones, or both?"
              }
            ]
          }
        ]
      }
    }$j$::jsonb,
    'arts', '{music,perception}', 'draft'
  ),
  (
    '10000000-0000-4000-8000-0000000000b1',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'standard', 'manual', 'Rowan private node one',
    'Synthetic isolation fixture for the second workspace.',
    null, 'physics', '{private}', 'draft'
  ),
  (
    '10000000-0000-4000-8000-0000000000b2',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'standard', 'manual', 'Rowan private node two',
    'Synthetic isolation fixture for the second workspace.',
    null, 'arts', '{private}', 'draft'
  )
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 4. Relationships (2-member and 3-member Connections, ordered Self-Strings)
-- -----------------------------------------------------------------------------

insert into public.connections (
  id, workspace_id, created_by, kind, title, safe_summary, rationale, style, status
)
values
  (
    '20000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'structured', 'Shared wave mathematics',
    'Both are described by frequency, amplitude and wavelength.',
    null, null, 'ready'
  ),
  (
    '20000000-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'structured', 'Decomposing periodic disturbance',
    'Superposition and Fourier decomposition are two views of one structure.',
    null, null, 'ready'
  ),
  (
    '20000000-0000-4000-8000-000000000010',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'structured', 'Three-member wave thread',
    'A deliberately n-ary Connection used to prove ordered multi-member support.',
    null, null, 'draft'
  ),
  (
    '30000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'self_string', 'Wave or particle, depending on the question',
    'My intuition keeps flipping because the experiment decides.',
    'My intuition keeps flipping because the experiment decides which description applies.',
    '{"tone": "normal", "weight": 1, "dash": "dashed"}'::jsonb, 'draft'
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'self_string', 'Resolution as learned gravity',
    'Is the pull of a dominant chord physics or habit?',
    'I want to test whether the pull of a dominant chord is overtone physics or listening habits.',
    '{"tone": "strong", "weight": 2, "dash": "solid"}'::jsonb, 'draft'
  ),
  (
    '30000000-0000-4000-8000-0000000000b1',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'self_string', 'Rowan isolated thread',
    'Second-workspace fixture that must never be visible to the first user.',
    'Private rationale for the isolation fixture.',
    '{"tone": "muted", "weight": 1, "dash": "dashed"}'::jsonb, 'draft'
  )
on conflict (id) do nothing;

insert into public.connection_members (
  workspace_id, connection_id, observation_id, ordinal
)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001', 0
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', 1
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000003', 0
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000005', 1
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000003', 0
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000001', 1
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '20000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000002', 2
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000011', 0
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001', 1
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '30000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000012', 0
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '30000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002', 1
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '30000000-0000-4000-8000-0000000000b1',
    '10000000-0000-4000-8000-0000000000b1', 0
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '30000000-0000-4000-8000-0000000000b1',
    '10000000-0000-4000-8000-0000000000b2', 1
  )
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 5. Private sources (pre-reveal and post-reveal canaries)
-- -----------------------------------------------------------------------------

insert into private.sources (
  id, workspace_id, created_by, title, normalized_url, authors, publisher,
  published_at, retrieved_at, source_type, metadata, snippet
)
values
  (
    '60000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'Waves: a synthetic primer',
    'https://example.org/synthetic/waves',
    '{Demo Fixture}', 'Symposium Demo',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z', 'web',
    '{"fixture": true}'::jsonb,
    'A safe pre-reveal summary of oscillating systems.'
  ),
  (
    '60000000-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'Fourier and the analysis of heat',
    'https://example.org/synthetic/fourier-history',
    '{Demo Fixture}', 'Symposium Demo',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z', 'web',
    '{"fixture": true}'::jsonb,
    'Historical context that does not reveal the solution.'
  ),
  (
    '60000000-0000-4000-8000-000000000003',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'Post-reveal source: spectral decomposition',
    'https://example.org/synthetic/fourier-revealed',
    '{Demo Fixture}', 'Symposium Demo',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z', 'web',
    '{"fixture": true}'::jsonb,
    'Visible only after an explicit reveal.'
  ),
  (
    '60000000-0000-4000-8000-000000000004',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'POST_REVEAL_SOURCE_CANARY: hidden spectral appendix',
    'https://example.org/synthetic/light-revealed',
    '{Demo Fixture}', 'Symposium Demo',
    '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z', 'web',
    '{"fixture": true}'::jsonb,
    'This source must not appear in a locked response.'
  )
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 6. Private revisions: one locked, one revealed for user A
-- -----------------------------------------------------------------------------

insert into private.observation_revisions (
  id, workspace_id, observation_id, revision_no, stage1, stage2,
  provenance, schema_version, created_by
)
values
  (
    '50000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000001',
    1,
    $s1${
      "schemaVersion": 1,
      "originators": [],
      "historicalPeriod": "17th-20th century",
      "originalContext": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Light was first treated as rays, then as a wave, then as a quantum field."}]}]
      },
      "significance": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "The debate forced physics to accept a dual description."}]}]
      },
      "bottleneck": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Classical wave theory could not explain energy transfer in the photoelectric effect."}]}]
      },
      "problemStatement": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Explain how energy is transferred without revealing the mechanism."}]}]
      },
      "investigationQuestions": [
        {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Which observation distinguishes a wave from a particle?"}]}]}
      ],
      "sourceIds": ["60000000-0000-4000-8000-000000000001"]
    }$s1$::jsonb,
    $s2${
      "schemaVersion": 1,
      "coreSolution": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "STAGE2_CANARY_DO_NOT_LEAK: light energy is exchanged in discrete quanta proportional to frequency."}]}]
      },
      "mechanism": {
        "schemaVersion": 1,
        "blocks": [{"type": "math_block", "latex": "E = h f"}]
      },
      "timeline": [],
      "originalBreakthrough": null,
      "intermediateWorkarounds": [],
      "modernDevelopments": [],
      "limitations": [
        {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Synthetic fixture; not a verified reference."}]}]}
      ],
      "crossDimensionalFraming": [],
      "claims": [
        {
          "text": {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Quantisation explains the threshold frequency."}]}]},
          "sourceIds": ["60000000-0000-4000-8000-000000000001", "60000000-0000-4000-8000-000000000004"],
          "evidenceType": "hypothesis",
          "verification": "uncertain"
        }
      ],
      "sourceIds": ["60000000-0000-4000-8000-000000000001", "60000000-0000-4000-8000-000000000004"]
    }$s2$::jsonb,
    '{"source": "synthetic-seed", "promptVersion": "be01-1"}'::jsonb,
    1,
    '11111111-1111-4111-8111-111111111111'
  )
on conflict do nothing;

insert into private.observation_revisions (
  id, workspace_id, observation_id, revision_no, stage1, stage2,
  provenance, schema_version, created_by
)
values
  (
    '50000000-0000-4000-8000-000000000002',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000005',
    1,
    $s3${
      "schemaVersion": 1,
      "originators": [],
      "historicalPeriod": "19th century",
      "originalContext": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Heat flow was studied as a continuous field before Fourier's series appeared."}]}]
      },
      "significance": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "A single technique reorganised analysis, acoustics and signal theory."}]}]
      },
      "bottleneck": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "It was unclear that discontinuous functions could be rebuilt from sinusoids."}]}]},
      "problemStatement": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Represent an arbitrary periodic function without assuming smoothness."}]}]
      },
      "investigationQuestions": [
        {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Why does convolution become multiplication in the frequency domain?"}]}]}
      ],
      "sourceIds": ["60000000-0000-4000-8000-000000000002"]
    }$s3$::jsonb,
    $s4${
      "schemaVersion": 1,
      "coreSolution": {
        "schemaVersion": 1,
        "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Any well-behaved periodic signal can be rebuilt from sinusoidal components."}]}]
      },
      "mechanism": {
        "schemaVersion": 1,
        "blocks": [{"type": "math_block", "latex": "F(\\omega)=\\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}\\,dt"}]
      },
      "timeline": [],
      "originalBreakthrough": null,
      "intermediateWorkarounds": [],
      "modernDevelopments": [],
      "limitations": [
        {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "Synthetic fixture; not a verified reference."}]}]}
      ],
      "crossDimensionalFraming": [],
      "claims": [
        {
          "text": {"schemaVersion": 1, "blocks": [{"type": "paragraph", "inlines": [{"type": "text", "text": "The transform diagonalises convolution."}]}]},
          "sourceIds": ["60000000-0000-4000-8000-000000000002", "60000000-0000-4000-8000-000000000003"],
          "evidenceType": "fact",
          "verification": "supported"
        }
      ],
      "sourceIds": ["60000000-0000-4000-8000-000000000002", "60000000-0000-4000-8000-000000000003"]
    }$s4$::jsonb,
    '{"source": "synthetic-seed", "promptVersion": "be01-1"}'::jsonb,
    1,
    '11111111-1111-4111-8111-111111111111'
  )
on conflict do nothing;

-- Active revision pointers (base row -> its own immutable revision).
update public.observations o
   set active_revision_id = r.revision_id
  from (
    values
      ('10000000-0000-4000-8000-000000000001'::uuid,
       '50000000-0000-4000-8000-000000000001'::uuid),
      ('10000000-0000-4000-8000-000000000005'::uuid,
       '50000000-0000-4000-8000-000000000002'::uuid)
  ) as r(observation_id, revision_id)
 where o.id = r.observation_id
   and o.workspace_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

-- -----------------------------------------------------------------------------
-- 7. Reveal state and typed source links
-- -----------------------------------------------------------------------------
-- User A has explicitly revealed the Fourier revision; the Light revision stays
-- locked. Post-reveal sources must therefore be absent from the Light projection.
-- -----------------------------------------------------------------------------

insert into private.observation_reveals (
  workspace_id, user_id, observation_id, revision_id, revealed_at
)
values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '10000000-0000-4000-8000-000000000005',
  '50000000-0000-4000-8000-000000000002',
  '2026-12-12T09:00:00Z'
)
on conflict do nothing;

insert into private.observation_sources (
  workspace_id, observation_id, revision_id, source_id, citation_key, visibility
)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000001',
    '50000000-0000-4000-8000-000000000001',
    '60000000-0000-4000-8000-000000000001',
    'waves', 'pre_reveal'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000001',
    '50000000-0000-4000-8000-000000000001',
    '60000000-0000-4000-8000-000000000004',
    'spectral', 'post_reveal'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000005',
    '50000000-0000-4000-8000-000000000002',
    '60000000-0000-4000-8000-000000000002',
    'heat', 'pre_reveal'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '10000000-0000-4000-8000-000000000005',
    '50000000-0000-4000-8000-000000000002',
    '60000000-0000-4000-8000-000000000003',
    'spectrum', 'post_reveal'
  )
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 8. Personal research entry with LaTeX (never Stage 1/2 content)
-- -----------------------------------------------------------------------------

insert into public.research_entries (
  id, workspace_id, created_by, observation_id, type, title, content, version
)
values (
  '70000000-0000-4000-8000-000000000001',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '10000000-0000-4000-8000-000000000001',
  'hypothesis',
  'Hypothesis: light as a probability pattern',
  $r1${
    "schemaVersion": 1,
    "doc": {
      "type": "doc",
      "content": [
        {
          "type": "paragraph",
          "content": [
            {
              "type": "text",
              "text": "Perhaps the wave description is a probability amplitude rather than a physical medium."
            }
          ]
        },
        {
          "type": "blockMath",
          "attrs": { "latex": "E = h f" }
        }
      ]
    }
  }$r1$::jsonb,
  1
)
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 9. Canvas layouts (one per user, positions as a projection of the same graph)
-- -----------------------------------------------------------------------------

insert into public.graph_layouts (
  id, workspace_id, user_id, view_key, viewport, version
)
values
  (
    '40000000-0000-4000-8000-000000000001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'canvas', '{"x": 0, "y": 0, "zoom": 1}'::jsonb, 1
  ),
  (
    '40000000-0000-4000-8000-000000000002',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'canvas', '{"x": 0, "y": 0, "zoom": 1}'::jsonb, 1
  )
on conflict do nothing;

insert into public.graph_layout_positions (
  workspace_id, layout_id, observation_id, x, y, pinned
)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001', 0, 0, false
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002', 320, 0, false
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000003', 0, 220, false
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000005', 320, 220, false
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000011', 0, -240, true
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000012', 320, -240, false
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '40000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-0000000000b1', 0, 0, false
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '40000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-0000000000b2', 320, 0, false
  )
on conflict do nothing;

commit;
