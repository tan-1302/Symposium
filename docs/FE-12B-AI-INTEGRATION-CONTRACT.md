# FE-12B — AI Integration Contract

## Summary

This document defines the frontend integration contract for System 1 to
begin FE-12B without guessing backend interfaces. It documents AI
availability, credential configuration, generation DTOs, validation
errors, provider failures, research publication, Stage 2 authorization,
and no-source behavior.

Frontend-dev is **not** modified by this document.

## Backend Base URL

Same origin as the application API. All endpoints are server-side Next.js
API routes under `/api/v1/ai/`.

---

## 1. AI Availability Response

### GET `/api/v1/ai/availability`

Returns whether AI generation is available for the current actor and
which providers are configured.

**Response:**

```json
{
  "providers": [
    {
      "provider": "groq",
      "available": true,
      "source": "personal" | "sponsored" | null,
      "reason": null | "provider_disabled" | "usage_policy_disabled" |
                "sponsored_disabled" | "sponsorship_not_active" |
                "sponsored_credential_unavailable" |
                "personal_credential_unavailable"
    }
  ],
  "defaultProvider": "groq",
  "defaultModel": "openai/gpt-oss-120b",
  "supportedModels": [
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "llama-3.2-3b-preview",
    "llama-3.2-11b-preview",
    "mixtral-8x7b-32768",
    "gemma-7b-it"
  ],
  "exaRequired": false
}
```

**Exa:** `exaRequired` is `false`. Exa is not required for Groq-only
generation. Exa credential infrastructure is preserved for optional
future use.

---

## 2. Required Groq Credential Configuration

Groq generation requires a personal Groq API credential configured
through the existing BE-06 credential UI/API:

- `POST /api/v1/account/credentials` — save personal Groq credential
- `GET /api/v1/account/credentials/availability` — check availability
- `GET /api/v1/account/credentials` — list credential metadata

No Exa API key is required.

---

## 3. Generation Request DTO

### POST `/api/v1/ai/generate`

**Request:**

```json
{
  "operation": "observation" | "connection" | "enrich_self" |
               "analyze_string" | "suggest_links" | "refresh",
  "model": "openai/gpt-oss-120b",
  "prompt": "user-supplied topic or phenomenon",
  "systemPrompt": "optional system instructions",
  "temperature": 0.3,
  "maxTokens": 4096,
  "responseFormat": "json_object" | "text",
  "requestId": "idempotency-key-string"
}
```

**Fields:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `operation` | enum | Yes | Generation purpose |
| `model` | string | Yes | Must be in supportedModels list |
| `prompt` | string | Yes | User-supplied topic/question |
| `systemPrompt` | string | No | Optional system instructions |
| `temperature` | number | No | 0–2, default 0.3 |
| `maxTokens` | integer | No | 1–32768, default 4096 |
| `responseFormat` | enum | No | `"json_object"` for structured output |
| `requestId` | string | Yes | Idempotency key |

---

## 4. Generation Response DTO

**Success response (200):**

```json
{
  "content": "validated JSON string matching the requested schema",
  "model": "llama-3.1-70b-versatile",
  "usage": {
    "promptTokens": 100,
    "completionTokens": 50,
    "totalTokens": 150
  },
  "finishReason": "stop"
}
```

**Error response (4xx/5xx):**

```json
{
  "error": {
    "code": "invalid_request" | "unauthenticated" | "rate_limited" |
            "transient" | "internal" | "unsupported",
    "message": "human-readable message",
    "requestId": "uuid",
    "fieldErrors": { "field": ["message"] }
  }
}
```

No API keys or credentials are ever included in responses.

---

## 5. Observation Generation

Operation: `"observation"`

The `content` field contains a JSON string with:

```json
{
  "title": "string",
  "safeSummary": "string",
  "disciplines": ["string"],
  "tags": ["string"],
  "stage1": { ... stage1 schema ... },
  "stage2": { ... stage2 schema ... },
  "sources": []
}
```

**Stage 2 is locked** — the `stage2` field contains the full structure
but Stage 2 content is not revealed to the frontend until explicit
per-user, per-revision reveal authorization.

**Sources:** Empty array `[]` when no external sources were retrieved.
Model-generated knowledge is not labeled as verified evidence.

---

## 6. Connection Generation

Operation: `"connection"`

The `content` field contains a JSON string with:

```json
{
  "title": "string",
  "safeSummary": "string",
  "sharedPrinciples": [...],
  "similarities": [...],
  "differences": [...],
  "evidence": [...],
  "analogyLimits": [...],
  "verification": "supported" | "partial" | "uncertain" | "unsupported",
  "stage1": { ... },
  "stage2": { ... },
  "sourceIds": []
}
```

Multi-member connections (2+ members) are supported. Connections are
NOT reduced to arbitrary pairs. Weak or unsupported relationships are
explicitly identified with `verification: "unsupported"`.

---

## 7. Validation Errors

**422 Unprocessable Entity** — request fails schema validation:

```json
{
  "error": {
    "code": "validation",
    "message": "Invalid generation request.",
    "requestId": "uuid",
    "fieldErrors": {
      "model": ["Unsupported model."],
      "prompt": ["Prompt is required."]
    }
  }
}
```

**400 Bad Request** — provider returns 400:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "HTTP 400",
    "requestId": "uuid"
  }
}
```

---

## 8. Provider Failures

| HTTP status | Error code | Retryable | Description |
|-------------|------------|-----------|-------------|
| 401 | `unauthenticated` | No | Invalid or missing Groq credential |
| 429 | `rate_limited` | Yes | Groq rate limit exceeded |
| 502/503/504 | `transient` | Yes | Provider transient error |
| 500 | `internal` | No | Internal server error |

Client should implement bounded retry for `rate_limited` and `transient`
errors (max 3 attempts with exponential backoff).

---

## 9. Research Publication

Validated generation results are persisted through authorized
application services:

- `POST /api/v1/research` — create research entry
- `GET /api/v1/research/:entityType/:entityId` — list research entries
- `POST /api/v1/research/:id` — update research entry (optimistic concurrency)

Research revisions are immutable. Active revision pointers track the
current version. Prior revisions are preserved.

**Stage 2 reveal:** Stage 2 content is locked until explicit
per-user, per-entity-revision reveal. The `reveal` endpoint returns
Stage 2 content only after authorization is verified.

---

## 10. Stage 2 Authorization

Stage 2 content is NOT returned in generation responses. It is stored
as a locked revision. To access Stage 2:

1. User requests reveal for a specific entity revision
2. Server verifies authorization (ownership, sponsorship, etc.)
3. `GET /api/v1/learning/:entityType/:entityId/reveal?revisionId=...`
4. Returns Stage 2 content only if authorized

---

## 11. No-Source Generation Behavior

When no external sources are retrieved (Groq-only generation without
Exa):

- `sources` array is empty `[]`
- `sourceIds` array is empty `[]`
- No claim is made that model-generated references were independently
  retrieved
- No unverified content is labeled as verified evidence
- Generation succeeds with model knowledge only

---

## 12. Existing Generation Lifecycle Compatibility

The generation endpoint is compatible with the existing FE-06 generation
lifecycle:

- `GenerationJobDTO` with `id`, `state`, `operation`, `target`, `result`
- Job states: `queued`, `retrieving`, `generating`, `validating`,
  `publishing`, `succeeded`, `failed`, `cancelled`
- Idempotency keys for safe retries
- Generation quota (simulated, `liveUsageAvailable: false`)

---

## 13. Operations Available Now

| Operation | Endpoint | Status |
|-----------|----------|--------|
| AI availability | `GET /api/v1/ai/availability` | Available |
| Credential configuration | BE-06 credential API | Available |
| Generation request | `POST /api/v1/ai/generate` | Available (needs Groq credential) |
| Research publication | `POST /api/v1/research` | Available |
| Research listing | `GET /api/v1/research` | Available |
| Stage 2 reveal | `GET /api/v1/learning/.../reveal` | Available |
| Generation job management | `GET/POST /api/v1/ai/generation/jobs` | Available (FE-06 simulated) |

---

## 14. Operations Awaiting AI-03/AI-04

| Operation | Status |
|-----------|--------|
| Durable job worker (background generation) | AI-03 |
| Full caching (generation result cache) | AI-03/AI-04 |
| Production usage accounting | AI-04 |
| Unrestricted sponsored generation | Awaits usage controls (AI-04) |
| Live Groq smoke test | Owner authorization required |

---

## 15. Operation Type Classification

| Category | Examples | Status |
|----------|----------|--------|
| **Actual implemented API operations** (frontend-callable HTTP endpoints) | `GET /api/v1/ai/availability`, `POST /api/v1/ai/generate`, `GET/POST /api/v1/research`, `GET /api/v1/learning/.../reveal` | Available |
| **Internal service methods** (not HTTP endpoints; server-only) | `GroqProvider.generate()`, `GenerationService.generate()`, `generateObservation()`, `generateStage1()`, `generateStage2()`, `generateConnection()`, `CredentialService.resolveCredentialKey()` | Available (server-side only) |
| **Test-only generation harnesses** (deterministic mocks, no live provider) | `MockProvider` in unit tests, `scripts/verify-be07-boundary.mjs` | Available (test only) |
| **Operations requiring AI-03** | Durable job worker, background generation queue | Not started |
| **Operations requiring AI-04** | Full caching, production usage accounting, unrestricted sponsored generation | Not started |

---

## 16. Example Frontend Flow

```typescript
// 1. Check AI availability
const availability = await fetch('/api/v1/ai/availability').then(r => r.json());
// => { providers: [{ provider: "groq", available: true, source: "personal" }], exaRequired: false }

// 2. Generate an observation
const response = await fetch('/api/v1/ai/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    operation: 'observation',
    model: 'openai/gpt-oss-120b',
    prompt: 'Thin-film interference in soap bubbles',
    responseFormat: 'json_object',
    requestId: 'user-123-obs-456'
  })
});

const { content, usage, finishReason } = await response.json();
// content is a JSON string with stage1 (unlocked) and stage2 (locked)

// 3. Publish research
const research = await fetch('/api/v1/research', {
  method: 'POST',
  body: JSON.stringify({
    entityRef: { type: 'observation', id: obsId },
    type: 'investigation',
    content: { ... }
  })
});

// 4. Reveal Stage 2 (when authorized)
const revealed = await fetch(
  `/api/v1/learning/observation/${obsId}/reveal?revisionId=${revId}`
).then(r => r.json());
// => { stage2: { state: 'revealed', content: { ... } } }
```
