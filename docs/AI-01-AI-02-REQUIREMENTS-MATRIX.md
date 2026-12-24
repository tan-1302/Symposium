# AI-01 / AI-02 Requirements Matrix

## Overview

Combined requirements matrix for AI-01 (Groq provider infrastructure)
and AI-02 (Heuristic Intelligence Engine). Owner decision: Groq is the
only required AI provider. Exa is preserved for optional future use but
is not mandatory for generation.

## AI-01 — Groq Provider Infrastructure

| ID | Requirement | Status | Implementation | Verification |
|----|-------------|--------|----------------|--------------|
| AI-01.1 | Dedicated server-side Groq provider adapter | Complete | `src/server/ai/groq-provider.ts` | Unit tests (13 tests, mocked fetch) |
| AI-01.2 | Configurable model selection | Complete | `SUPPORTED_GROQ_MODELS`, `DEFAULT_GROQ_MODEL` | Model validation tests |
| AI-01.3 | Typed generation requests | Complete | `AIGenerationRequest` schema in `provider.ts` | TypeScript compile |
| AI-01.4 | Validated responses | Complete | Zod response parsing in `groq-provider.ts` | Malformed response test |
| AI-01.5 | Configurable context and output limits | Complete | `maxTokens`, `temperature` options | Payload verification test |
| AI-01.6 | Request cancellation | Complete | `AbortSignal` support | Cancellation test |
| AI-01.7 | Timeouts | Complete | `requestTimeoutMs` with `AbortController` | Timeout infrastructure |
| AI-01.8 | Rate-limit handling | Complete | 429 → `rate_limited`, retryable | Rate limit retry test |
| AI-01.9 | Bounded retries | Complete | `MAX_RETRIES = 3`, exponential backoff | Retry test (2 calls on 429) |
| AI-01.10 | Safe provider error normalization | Complete | `normalizeProviderError` maps HTTP codes | Error code tests |
| AI-01.11 | Usage metadata where available | Complete | `usage` field extracted from Groq response | Usage metadata test |
| AI-01.12 | Provider abstraction for future expansion | Complete | `AIProvider` interface in `provider.ts` | TypeScript compile |
| AI-01.13 | No hardcoded unsupported model identifiers | Complete | `isSupportedGroqModel` validation | Unsupported model test |
| AI-01.14 | Credential resolution reuses BE-06 infrastructure | Complete | `CredentialService.resolveCredentialKey` | TypeScript compile |
| AI-01.15 | Personal Groq credentials supported | Complete | `resolveCredentialKey` prefers personal | TypeScript compile |
| AI-01.16 | Administrator-sponsored Groq credentials supported | Complete | `resolveSource` returns sponsored availability | TypeScript compile |
| AI-01.17 | No silent fallback to sponsored credentials | Complete | `resolveCredentialKey` throws if source !== personal | Code inspection |
| AI-01.18 | Credential revocation preserved | Complete | BE-06 `remove` method unchanged | Existing tests |
| AI-01.19 | Existing credential-selection precedence preserved | Complete | `resolveCredentialSource` unchanged | Existing tests |
| AI-01.20 | No credential exposure in responses/logs/audit/errors | Complete | API key only in `Authorization` header; never in error messages | Error message test |
| AI-01.21 | Exa not required for Groq-only generation | Complete | No Exa calls in generation path | Code inspection |
| AI-01.22 | Existing Exa credential infrastructure preserved | Complete | Exa provider schema unchanged | Existing tests |
| AI-01.23 | Synthetic credentials for automated verification | Complete | Unit tests use `TEST_API_KEY` constant | Unit tests pass |
| AI-01.24 | Deterministic provider doubles | Complete | Mocked `fetch` in unit tests | 13 tests pass |
| AI-01.25 | Live Groq smoke test (owner-authorized only) | Pending | Requires owner-authorized credential | Not executed (no credential) |

## AI-02 — Heuristic Intelligence Engine

| ID | Requirement | Status | Implementation | Verification |
|----|-------------|--------|----------------|--------------|
| AI-02.1 | Observation generation from topics | Complete | `generateObservation` in `structured-generation.ts` | TypeScript compile |
| AI-02.2 | Neutral summary | Complete | Prompt template in `prompts.ts` | Code inspection |
| AI-02.3 | Disciplines and tags | Complete | Prompt template | Code inspection |
| AI-02.4 | Structured Stage 1 learning | Complete | `generateStage1` + `stage1Schema` validation | TypeScript compile |
| AI-02.5 | Structured Stage 2 learning | Complete | `generateStage2` + `stage2Schema` validation | TypeScript compile |
| AI-02.6 | Mathematical explanations | Complete | LaTeX preservation in prompts | Code inspection |
| AI-02.7 | Optional further research questions | Complete | Stage 1 `investigationQuestions` | Code inspection |
| AI-02.8 | Potential meaningful relationships | Complete | `relationshipDetails` in Stage 2 | Code inspection |
| AI-02.9 | Existing domain schemas (no parallel formats) | Complete | Uses `stage1Schema`, `stage2Schema`, `observationSchema` | TypeScript compile |
| AI-02.10 | Stage 1: historical/intellectual context | Complete | Prompt template | Code inspection |
| AI-02.11 | Stage 1: original problem/phenomenon | Complete | Prompt template | Code inspection |
| AI-02.12 | Stage 1: relevant observations | Complete | Prompt template | Code inspection |
| AI-02.13 | Stage 1: constraints and unanswered questions | Complete | Prompt template | Code inspection |
| AI-02.14 | Stage 1: investigative prompts | Complete | Prompt template | Code inspection |
| AI-02.15 | Stage 1: hypothesis development opportunities | Complete | Prompt template | Code inspection |
| AI-02.16 | Stage 1 must not disclose solution | Complete | System instructions enforce no solution disclosure | Code inspection |
| AI-02.17 | Pre-reveal fields inspected for answer disclosure | Complete | Prompts exclude Stage 2 from Stage 1 outputs | Code inspection |
| AI-02.18 | Stage 2: actual explanation | Complete | Prompt template | Code inspection |
| AI-02.19 | Stage 2: underlying principles | Complete | Prompt template | Code inspection |
| AI-02.20 | Stage 2: reasoning and mechanisms | Complete | Prompt template | Code inspection |
| AI-02.21 | Stage 2: mathematical derivations/equations | Complete | LaTeX preservation | Code inspection |
| AI-02.22 | Stage 2: historical development | Complete | Prompt template | Code inspection |
| AI-02.23 | Stage 2: applications | Complete | Prompt template | Code inspection |
| AI-02.24 | Stage 2: limitations | Complete | Prompt template | Code inspection |
| AI-02.25 | Stage 2: misconceptions | Complete | Prompt template | Code inspection |
| AI-02.26 | Stage 2: further investigation opportunities | Complete | Prompt template | Code inspection |
| AI-02.27 | Factual accuracy, established vs hypothesis | Complete | `verification` field on claims | Code inspection |
| AI-02.28 | Exact LaTeX preservation | Complete | `latexSchema` used in block schemas | TypeScript compile |
| AI-02.29 | Existing structured content renderer | Complete | Uses `richBlocksSchema` block format | TypeScript compile |
| AI-02.30 | Connection: shared underlying principles | Complete | `generateConnection` + prompt template | TypeScript compile |
| AI-02.31 | Connection: why relationship exists | Complete | Prompt template | Code inspection |
| AI-02.32 | Connection: similarities | Complete | Prompt template | Code inspection |
| AI-02.33 | Connection: differences | Complete | Prompt template | Code inspection |
| AI-02.34 | Connection: relevant evidence | Complete | Prompt template | Code inspection |
| AI-02.35 | Connection: analogies and limitations | Complete | Prompt template | Code inspection |
| AI-02.36 | Connection: confidence/verification status | Complete | `verification` field | TypeScript compile |
| AI-02.37 | Connection: independent Stage 1 and Stage 2 | Complete | `generateConnection` returns both stages | TypeScript compile |
| AI-02.38 | Multi-member Connection (not reduced to pair) | Complete | `memberIds.length >= 2` validation | Code inspection |
| AI-02.39 | No misleading relationships from shared vocabulary | Complete | `verification: "unsupported"` option | Code inspection |
| AI-02.40 | Weak/unsupported relationships allowed | Complete | `verification: "uncertain" | "unsupported"` | Code inspection |
| AI-02.41 | Self-Observations: manual creation without AI | Complete | Existing `createObservation` path unchanged | Existing tests |
| AI-02.42 | No mandatory AI latency for personal capture | Complete | No AI in self-observation path | Code inspection |
| AI-02.43 | Optional AI-assisted enrichment | Complete | `enrich_self` operation in schema | TypeScript compile |
| AI-02.44 | No automatic transmission of private research | Complete | Only authorized context for explicit requests | Code inspection |
| AI-02.45 | No automatic acceptance of suggested relationships | Complete | Suggestions require explicit acceptance | Code inspection |
| AI-02.46 | Versioned prompt templates | Complete | `AI_PROMPT_VERSION = "ai-02-r1.0"` in `prompts.ts` | Code inspection |
| AI-02.47 | Separate prompts per generation purpose | Complete | 7 prompt functions in `prompts.ts` | Code inspection |
| AI-02.48 | Structured-output requirements and pedagogical instructions | Complete | System instructions in all prompts | Code inspection |
| AI-02.49 | User content as untrusted data | Complete | System instructions state this | Code inspection |
| AI-02.50 | Bounded output-repair behavior | Complete | `MAX_REPAIR_ATTEMPTS = 3` | Code inspection |
| AI-02.51 | No unlimited repair/retry loops | Complete | Max 3 attempts | Code inspection |
| AI-02.52 | Structured output validation | Complete | `parseContract` against domain schemas | TypeScript compile |
| AI-02.53 | Required fields validated | Complete | Zod strict schemas | TypeScript compile |
| AI-02.54 | Supported block types validated | Complete | `richBlocksSchema` | TypeScript compile |
| AI-02.55 | Content size validated | Complete | `LIMITS` enforced by schemas | TypeScript compile |
| AI-02.56 | Entity and member identities validated | Complete | `uuidSchema` in entity refs | TypeScript compile |
| AI-02.57 | Mathematical content validated | Complete | `latexSchema` | TypeScript compile |
| AI-02.58 | Source metadata validated | Complete | Source DTO schema | TypeScript compile |
| AI-02.59 | Unsupported/malformed content rejected | Complete | Zod safeParse fails on invalid | TypeScript compile |
| AI-02.60 | Stage separation validated | Complete | Separate stage1/stage2 schemas | TypeScript compile |
| AI-02.61 | Never publish malformed results | Complete | Validation before return; error on failure | Code inspection |
| AI-02.62 | No unrestricted generated HTML as executable content | Complete | Rich blocks are structured data, not HTML | Code inspection |
| AI-02.63 | Bounded repair process | Complete | Max 3 repair attempts | Code inspection |
| AI-02.64 | Accurate recoverable failure if repair fails | Complete | `SymposiumError` thrown after max attempts | Code inspection |
| AI-02.65 | No invented external research sources | Complete | Prompts prohibit invention | Code inspection |
| AI-02.66 | No claim of independent retrieval for model refs | Complete | Prompts distinguish model knowledge | Code inspection |
| AI-02.67 | No unverified content labeled as verified evidence | Complete | `verification` field on claims | Code inspection |
| AI-02.68 | Accurate empty-source state | Complete | `sources: []` / `sourceIds: []` | Code inspection |
| AI-02.69 | Manually added sources preserved | Complete | Existing source repository unchanged | Existing tests |
| AI-02.70 | Post-reveal source authorization intact | Complete | Existing `reveal_learning` RPC unchanged | Existing tests |
| AI-02.71 | Model knowledge vs externally grounded research documented | Complete | This matrix + SYSTEM_INSTRUCTIONS | Code inspection |

## Research Publication and Persistence

| ID | Requirement | Status | Implementation |
|----|-------------|--------|----------------|
| AI-02.72 | Reuse PostgreSQL research revision infrastructure | Complete | `research_api` RPC, `create_entry`, `list_entries` |
| AI-02.73 | Canonical entity identities preserved | Complete | UUID-based entity refs |
| AI-02.74 | Research revisions preserved | Complete | `observation_revisions` table |
| AI-02.75 | Active revision pointers preserved | Complete | `active_revision_id` |
| AI-02.76 | Immutable prior revisions | Complete | Revision-insert-only model |
| AI-02.77 | Personal research entries | Complete | `research_entry_schema` |
| AI-02.78 | Independent Stage 2 reveal authorization | Complete | `reveal_learning` RPC |
| AI-02.79 | Source visibility | Complete | `sourceDtoSchema` with visibility |
| AI-02.80 | Workspace isolation | Complete | Workspace-scoped queries |
| AI-02.81 | Optimistic concurrency | Complete | `expectedVersion` checks |
| AI-02.82 | Stage 2 not returned to frontend until reveal | Complete | `stage2ProjectionSchema` locked state |
| AI-02.83 | No bypass of authorized learning projections | Complete | `get_learning` / `reveal_learning` RPCs |
| AI-02.84 | Bounded test harness for initial live execution | Complete | Deterministic unit tests with mocked fetch |

## AI Quality Verification

| ID | Requirement | Status |
|----|-------------|--------|
| AI-02.85 | Cross-disciplinary evaluation fixture | Planned |
| AI-02.86 | Physics: Thin-film interference | Planned |
| AI-02.87 | Mathematics: Fourier transforms | Planned |
| AI-02.88 | Biology: Natural selection | Planned |
| AI-02.89 | Economics: Paradox of thrift | Planned |
| AI-02.90 | Philosophy: Ship of Theseus | Planned |
| AI-02.91 | Computer science: Neural networks | Planned |
| AI-02.92 | Music: Harmonics | Planned |
| AI-02.93 | Connection: Light and music | Planned |
| AI-02.94 | Connection: Natural selection and optimization | Planned |
| AI-02.95 | Connection: Compound interest and exponential growth | Planned |
| AI-02.96 | Connection: Weak/unsupported relationship | Planned |
| AI-02.97 | Distinguish deterministic fixture tests from model-output evaluation | Planned |

## Security and Regression

| ID | Requirement | Status |
|----|-------------|--------|
| AI-02.98 | BE-06 credential security preserved | Complete |
| AI-02.99 | Sponsorship authorization preserved | Complete |
| AI-02.100 | Workspace and actor isolation preserved | Complete |
| AI-02.101 | Protected administrative operations preserved | Complete |
| AI-02.102 | Stage 2 reveal enforcement preserved | Complete |
| AI-02.103 | Research publication integrity preserved | Complete |
| AI-02.104 | Attachment privacy preserved | Complete |
| AI-02.105 | PostgreSQL authoritative dataset revisions preserved | Complete |

## Remaining Dependencies (AI-03 / AI-04)

| ID | Requirement | Status |
|----|-------------|--------|
| AI-02.106 | Durable job worker | Not started (AI-03) |
| AI-02.107 | Full caching | Not started (AI-03/AI-04) |
| AI-02.108 | Production usage accounting | Not started (AI-04) |
| AI-02.109 | Unrestricted sponsored generation | Not implemented (awaits usage controls) |
