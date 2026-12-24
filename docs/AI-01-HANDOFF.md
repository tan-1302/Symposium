# AI-01 Handoff — Groq Provider Infrastructure

## Summary

AI-01 is complete. A dedicated server-side Groq provider adapter has been
implemented with full credential resolution reuse from BE-06. Groq is the
only required AI provider; Exa is not mandatory and is preserved for
optional future use.

## Commit

`990f7bb` — `feat(ai-01): Groq provider infrastructure`

## Files

| File | Purpose |
|------|---------|
| `src/server/ai/provider.ts` | Provider abstraction: `AIProvider` interface, `AIGenerationRequest`/`AIGenerationResponse` types, error normalization |
| `src/server/ai/groq-provider.ts` | Groq API client: chat completions, model validation, retries, timeouts, cancellation, error normalization |
| `src/server/ai/generation-service.ts` | Generation service: coordinates provider + credential resolution |
| `src/server/ai/provider-registry.ts` | Provider registry: resolves Groq provider instances |
| `src/server/ai/structured-generation.ts` | Structured generation: validation and bounded repair (AI-02) |
| `src/server/ai/prompts.ts` | Versioned prompt templates (AI-02) |
| `src/server/account/credential-service.ts` | Added `resolveCredentialKey` method |
| `src/tests/unit/ai/groq-provider.test.ts` | 13 deterministic tests with mocked fetch |

## Provider Adapter

### Supported models

| Model | Use case |
|-------|----------|
| `llama-3.1-70b-versatile` | Default — complex reasoning, research content |
| `llama-3.1-8b-instant` | Faster, simpler tasks |
| `llama-3.2-3b-preview` | Lightweight |
| `llama-3.2-11b-preview` | Mid-weight |
| `mixtral-8x7b-32768` | Mixture of experts |
| `gemma-7b-it` | Google Gemma |

Unsupported model identifiers are rejected before any network call.

### Configuration

`GroqProviderOptions`:
- `baseUrl` — override API base URL (default: `https://api.groq.com/openai/v1`)
- `defaultModel` — default model (default: `llama-3.1-70b-versatile`)
- `maxTokens` — max output tokens (default: 4096)
- `temperature` — sampling temperature (default: 0.3)
- `maxRetries` — bounded retries (default: 3)
- `requestTimeoutMs` — request timeout (default: 60000)

### Error handling

- 400 → `invalid_request`
- 401 → `unauthenticated`
- 429 → `rate_limited` (retryable, exponential backoff)
- 502/503/504 → `transient` (retryable)
- Other → `internal`

API keys are never included in error messages, logs, or responses.

## Credential Resolution

Reuses BE-06 `CredentialService`:
- `resolveSource("groq")` — checks availability (personal or sponsored)
- `resolveCredentialKey("groq")` — decrypts and returns personal key
- Personal credentials are preferred; never silently fall back to sponsored
- If no personal credential, throws `forbidden` error
- Sponsored credentials remain available through existing BE-06 paths

## Verification

- 13 deterministic unit tests with mocked `fetch`
- No network calls, no real credentials, no API costs
- Live Groq smoke test: pending (requires owner-authorized credential)

## Dependencies

- AI-02: `structured-generation.ts` and `prompts.ts` depend on `GroqProvider`
- FE-12B: Frontend integration contract documented separately
- AI-03: Durable job worker not yet implemented
- AI-04: Production usage accounting not yet implemented
