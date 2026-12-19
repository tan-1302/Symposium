#!/usr/bin/env node
/**
 * BE-04 HTTP research/learning verification.
 *
 * Runs against a production build of the Next.js server in api mode with the
 * local Supabase stack. Verifies Stage 2 spoiler protection over HTTP, explicit
 * reveal, revision history, personal research CRUD, idempotency, optimistic
 * concurrency and manual source management with the seeded accounts.
 *
 * Required env: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 * Optional env: SYMPOSIUM_URL (default http://127.0.0.1:3000)
 */
import assert from "node:assert/strict";

const appUrl = (process.env.SYMPOSIUM_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const appOrigin = new URL(appUrl).origin;
const supabaseUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SYMPOSIUM_SUPABASE_URL ?? ""
).replace(/\/$/, "");
const publishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.SYMPOSIUM_SUPABASE_PUBLISHABLE_KEY ??
  "";

if (!supabaseUrl || !publishableKey) {
  console.error(
    "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (local values from `npx supabase@3.6.0 status`).",
  );
  process.exit(2);
}

const SEED_A = { email: "avery@symposium.local", password: "symposium-local-seed-only" };
const SEED_B = { email: "rowan@symposium.local", password: "symposium-local-seed-only" };

const SEED_OBSERVATION = "10000000-0000-4000-8000-000000000001";
const SEED_REVISION = "50000000-0000-4000-8000-000000000001";
const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";
const POST_REVEAL_CANARY = "POST_REVEAL_SOURCE_CANARY";

let passed = 0;
const pass = (message) => {
  passed += 1;
  console.log(`PASS  ${message}`);
};

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  apply(response) {
    for (const header of response.headers.getSetCookie?.() ?? []) {
      const [pair] = header.split(";");
      const index = pair.indexOf("=");
      if (index > 0) this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function apiRequest(path, { method = "GET", body, jar, origin = appOrigin, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.Origin = origin;
  if (jar?.header()) requestHeaders.Cookie = jar.header();
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  const response = await fetch(`${appUrl}${path}`, {
    method,
    redirect: "manual",
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  jar?.apply(response);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, text, json };
}

async function signIn(credentials) {
  const jar = new CookieJar();
  const res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: credentials,
    jar,
  });
  assert.equal(res.status, 200, `login failed for ${credentials.email}: ${res.text}`);
  return jar;
}

async function main() {
  let res = await apiRequest(`/api/v1/learning/observation/${SEED_OBSERVATION}`);
  assert.equal(res.status, 401);
  pass("unauthenticated learning request returns 401");

  const jarA = await signIn(SEED_A);
  const jarB = await signIn(SEED_B);
  pass("two seeded users sign in through the auth routes");

  // Source metadata must be reveal-aware (BE-04-R1) ---------------------------
  const sourcesBefore = await apiRequest("/api/v1/sources", { jar: jarA });
  assert.equal(sourcesBefore.status, 200, sourcesBefore.text);
  assert.equal(sourcesBefore.text.includes(POST_REVEAL_CANARY), false);
  assert.equal(sourcesBefore.json.data.length, 3);
  pass("source listing hides post-reveal source metadata before reveal");

  const badId = await apiRequest("/api/v1/learning/observation/not-a-uuid", { jar: jarA });
  assert.equal(badId.status, 400);
  assert.equal(badId.json.error.code, "invalid_request");
  pass("malformed path identifiers return 400 invalid_request");

  // Stage 2 spoiler protection (locked projection) ---------------------------
  const locked = await apiRequest(`/api/v1/learning/observation/${SEED_OBSERVATION}`, { jar: jarA });
  assert.equal(locked.status, 200, locked.text);
  assert.equal(locked.json.data.stage2.state, "locked");
  assert.equal("content" in locked.json.data.stage2, false);
  assert.equal(locked.text.includes(STAGE2_CANARY), false, "locked projection leaked Stage 2");
  assert.equal(locked.text.includes(POST_REVEAL_CANARY), false, "locked projection leaked a source");
  assert.ok(locked.json.data.stage1);
  pass("locked learning projection carries Stage 1 only and no Stage 2 canary");

  const history = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/revisions`,
    { jar: jarA },
  );
  assert.equal(history.status, 200, history.text);
  assert.ok(history.json.data.length >= 1);
  assert.equal(history.text.includes(STAGE2_CANARY), false);
  const activeSummary = history.json.data.find((entry) => entry.id === SEED_REVISION);
  assert.equal(activeSummary.stage2State, "locked");
  pass("revision history exposes safe metadata only");

  const historical = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/revisions/${SEED_REVISION}`,
    { jar: jarA },
  );
  assert.equal(historical.status, 200, historical.text);
  assert.equal(historical.json.data.stage2.state, "locked");
  assert.equal(historical.text.includes(STAGE2_CANARY), false);
  pass("historical revision projection stays locked until revealed");

  const crossRead = await apiRequest(`/api/v1/learning/observation/${SEED_OBSERVATION}`, {
    jar: jarB,
  });
  assert.notEqual(crossRead.status, 200);
  assert.equal(crossRead.text.includes(STAGE2_CANARY), false);
  pass("another workspace cannot read this learning projection");

  const noOrigin = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/reveal`,
    { method: "POST", body: { revisionId: SEED_REVISION }, jar: jarA, origin: null },
  );
  assert.equal(noOrigin.status, 403);
  pass("reveal without an Origin header is rejected (CSRF)");

  const revealed = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/reveal`,
    { method: "POST", body: { revisionId: SEED_REVISION }, jar: jarA },
  );
  assert.equal(revealed.status, 200, revealed.text);
  assert.equal(revealed.json.data.stage2.state, "revealed");
  assert.equal(revealed.text.includes(STAGE2_CANARY), true);
  pass("explicit reveal returns Stage 2 content");

  const sourcesAfter = await apiRequest("/api/v1/sources", { jar: jarA });
  assert.equal(sourcesAfter.status, 200, sourcesAfter.text);
  assert.equal(sourcesAfter.text.includes(POST_REVEAL_CANARY), true);
  assert.equal(sourcesAfter.json.data.length, 4);
  pass("the gated source appears in the listing only after the user reveal");

  const reloaded = await apiRequest(`/api/v1/learning/observation/${SEED_OBSERVATION}`, { jar: jarA });
  assert.equal(reloaded.json.data.stage2.state, "revealed");
  const revealedAgain = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/reveal`,
    { method: "POST", body: { revisionId: SEED_REVISION }, jar: jarA },
  );
  assert.equal(revealedAgain.status, 200);
  assert.deepEqual(revealedAgain.json.data, revealed.json.data);
  pass("reveal persists on reload and repeated reveals are idempotent");

  const otherUser = await apiRequest(`/api/v1/learning/observation/${SEED_OBSERVATION}`, {
    jar: jarB,
  });
  assert.notEqual(otherUser.status, 200);
  const otherReveal = await apiRequest(
    `/api/v1/learning/observation/${SEED_OBSERVATION}/reveal`,
    { method: "POST", body: { revisionId: SEED_REVISION }, jar: jarB },
  );
  assert.notEqual(otherReveal.status, 200);
  assert.equal(otherReveal.text.includes(STAGE2_CANARY), false);
  pass("another workspace user cannot reveal or read Stage 2");

  // Personal research entries ------------------------------------------------
  const key = crypto.randomUUID();
  const entryBody = {
    entityRef: { type: "observation", id: SEED_OBSERVATION },
    type: "hypothesis",
    content: {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "BE-04 hypothesis $\\int_0^1 x^2 dx$" }],
          },
        ],
      },
    },
  };
  const created = await apiRequest("/api/v1/research/entries", {
    method: "POST",
    body: entryBody,
    headers: { "Idempotency-Key": key },
    jar: jarA,
  });
  assert.equal(created.status, 201, created.text);
  const replayed = await apiRequest("/api/v1/research/entries", {
    method: "POST",
    body: entryBody,
    headers: { "Idempotency-Key": key },
    jar: jarA,
  });
  assert.equal(replayed.status, 201);
  assert.equal(replayed.json.data.id, created.json.data.id);
  pass("idempotent research creation replays the committed entry");

  const entryId = created.json.data.id;
  const listed = await apiRequest(
    `/api/v1/research/entries?entityType=observation&entityId=${SEED_OBSERVATION}`,
    { jar: jarA },
  );
  assert.equal(listed.status, 200, listed.text);
  const stored = listed.json.data.find((entry) => entry.id === entryId);
  assert.equal(
    stored.content.doc.content[0].content[0].text,
    "BE-04 hypothesis $\\int_0^1 x^2 dx$",
  );
  pass("research entries list and preserve exact LaTeX text");

  const edited = await apiRequest(`/api/v1/research/entries/${entryId}`, {
    method: "PATCH",
    body: {
      expectedVersion: 1,
      content: entryBody.content,
      title: "Edited hypothesis",
    },
    jar: jarA,
  });
  assert.equal(edited.status, 200, edited.text);
  assert.equal(edited.json.data.version, 2);

  const stale = await apiRequest(`/api/v1/research/entries/${entryId}`, {
    method: "PATCH",
    body: { expectedVersion: 1, content: entryBody.content },
    jar: jarA,
  });
  assert.equal(stale.status, 409);
  const staleDelete = await apiRequest(`/api/v1/research/entries/${entryId}`, {
    method: "DELETE",
    body: { expectedVersion: 1 },
    jar: jarA,
  });
  assert.equal(staleDelete.status, 409);
  pass("versioned edit increments the version and stale writes are conflicts");

  const deleted = await apiRequest(`/api/v1/research/entries/${entryId}`, {
    method: "DELETE",
    body: { expectedVersion: 2 },
    jar: jarA,
  });
  assert.equal(deleted.status, 200, deleted.text);
  const afterDelete = await apiRequest(
    `/api/v1/research/entries?entityType=observation&entityId=${SEED_OBSERVATION}`,
    { jar: jarA },
  );
  assert.equal(afterDelete.json.data.some((entry) => entry.id === entryId), false);
  pass("versioned deletion removes the entry without resurrection");

  // Manual sources -----------------------------------------------------------
  const createdSource = await apiRequest("/api/v1/sources", {
    method: "POST",
    body: {
      title: "BE-04 HTTP source",
      url: "https://example.org/be04",
      authors: ["Historian"],
      sourceType: "web",
    },
    jar: jarA,
  });
  assert.equal(createdSource.status, 201, createdSource.text);
  const sourceId = createdSource.json.data.id;

  const unsafe = await apiRequest("/api/v1/sources", {
    method: "POST",
    body: { title: "Unsafe", url: "ftp://example.org/file" },
    jar: jarA,
  });
  assert.ok(unsafe.status === 422 || unsafe.status === 400);
  pass("manual source creation validates URLs");

  const linked = await apiRequest("/api/v1/sources/links", {
    method: "POST",
    body: {
      entityRef: { type: "observation", id: SEED_OBSERVATION },
      link: { sourceId, citationKey: "[H1]", visibility: "pre_reveal" },
    },
    jar: jarA,
  });
  assert.equal(linked.status, 201, linked.text);

  const unlinked = await apiRequest(
    `/api/v1/sources/links/${linked.json.data.id}?entityType=observation&entityId=${SEED_OBSERVATION}`,
    { method: "DELETE", jar: jarA },
  );
  assert.equal(unlinked.status, 200, unlinked.text);
  const sourceList = await apiRequest("/api/v1/sources", { jar: jarA });
  assert.ok(sourceList.json.data.some((source) => source.id === sourceId));
  pass("manual source links can be created and removed");

  console.log(`\nBE-04 verification passed: ${passed} checks`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});


