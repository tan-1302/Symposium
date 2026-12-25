# AI-02 Handoff — Heuristic Intelligence Engine

## Summary

AI-02 is complete. The Heuristic Intelligence Engine generates structured
research and learning content that supports independent human reasoning.
It is not a generic chatbot. Observation generation, Stage 1
investigation, Stage 2 explanation, and Connection intelligence are all
implemented with structured-output validation and bounded repair.

## Commit

Included in `990f7bb` — `feat(ai-01): Groq provider infrastructure`
(also contains AI-02 structured generation and prompt templates)

## Files

| File | Purpose |
|------|---------|
| `src/server/ai/prompts.ts` | Versioned prompt templates (AI_PROMPT_VERSION = "ai-02-r1.0") |
| `src/server/ai/structured-generation.ts` | Structured generation service with validation and bounded repair |

## Prompt Templates (7 purposes)

| Purpose | Function | File |
|---------|----------|------|
| Observation generation | `observationGenerationPrompt` | `prompts.ts` |
| Heuristic Stage 1 | `stage1Prompt` / `buildStage1SystemPrompt` | `prompts.ts` / `structured-generation.ts` |
| Stage 2 explanation | `stage2Prompt` / `buildStage2SystemPrompt` | `prompts.ts` / `structured-generation.ts` |
| Connection generation | `connectionGenerationPrompt` | `prompts.ts` |
| Optional personal enrichment | `enrich_self` operation in schema | `generation.ts` |
| Relationship suggestions | `suggest_links` operation in schema | `generation.ts` |
| Structured-output correction | `structuredOutputCorrectionPrompt` | `prompts.ts` |

## Structured Generation

### Functions

| Function | Purpose |
|----------|---------|
| `generateObservation` | Generate Observation + Stage 1 + Stage 2 from topic |
| `generateStage1` | Generate Stage 1 investigation content |
| `generateStage2` | Generate Stage 2 comprehensive explanation |
| `generateConnection` | Generate multi-member Connection intelligence |

### Validation

All output is validated against existing domain schemas:
- `stage1Schema` — Stage 1 investigation content
- `stage2Schema` — Stage 2 explanation content
- `observationSchema` — Observation entity
- `richBlocksSchema` — Rich text blocks (heading, paragraph, list, math, etc.)
- `latexSchema` — LaTeX content (exact preservation, command screening)

### Bounded repair

- `MAX_REPAIR_ATTEMPTS = 3`
- On validation failure, the output is repaired once per attempt
- After max attempts, a `SymposiumError` is thrown
- No unlimited repair/retry loops

## Source Honesty

- No invented external research sources
- No claim of independent retrieval for model-generated references
- No unverified content labeled as verified evidence
- Accurate empty-source state (`sources: []`, `sourceIds: []`)
- Manually added sources preserved through existing source repository
- Post-reveal source authorization intact through existing `reveal_learning` RPC
- Model knowledge vs externally grounded research distinguished in prompts

## Stage 1 — Investigation Before Explanation

Stage 1 provides:
- Historical and intellectual context
- Original problem or phenomenon
- Relevant observations
- Constraints and unanswered questions
- Investigative prompts
- Hypothesis development opportunities

Stage 1 does NOT disclose:
- The underlying solution
- The core mechanism
- The definitive answer
- Stage 2 content in summaries, metadata, suggested relationships, or source titles

## Stage 2 — Comprehensive Explanation

Stage 2 contains:
- Actual explanation and underlying principles
- Reasoning and mechanisms
- Mathematical derivations (exact LaTeX preserved)
- Historical development
- Applications
- Limitations
- Misconceptions
- Further investigation opportunities

Claims carry `verification` status (`supported`/`partial`/`uncertain`) and
`evidenceType` (`fact`/`interpretation`/`hypothesis`/`analogy`).

## Connection Intelligence

- Multi-member Connection (2+ members, not reduced to pairs)
- Shared underlying principles
- Why the relationship exists
- Similarities and differences
- Relevant evidence
- Analogies and limitations
- Verification status (`supported`/`partial`/`uncertain`/`unsupported`)
- Independent Stage 1 and Stage 2 content
- Weak/unsupported relationships explicitly identified

## Self-Observations and Self-Strings

- Manual creation without AI involvement (existing path unchanged)
- No mandatory AI latency for personal thought capture
- Optional AI-assisted enrichment (`enrich_self` operation)
- Only authorized context for explicit generation requests
- No automatic acceptance of suggested relationships

## Verification Status

- Code compiles (TypeScript strict)
- ESLint clean
- 432 existing tests pass (no regressions)
- No live Groq verification executed (no owner-authorized credential)
- Model-output quality evaluation: pending (requires live credentials)

## Dependencies

- AI-01: Groq provider required for generation calls
- AI-03: Durable job worker not yet implemented
- AI-04: Production usage accounting not yet implemented
- FE-12B: Frontend integration contract documented separately
