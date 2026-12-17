#!/usr/bin/env node
/**
 * BE-03 HTTP graph verification.
 *
 * Runs against a production build of the Next.js server in api mode with the
 * local Supabase stack. Signs in two seeded users through the real auth routes,
 * then exercises the authenticated graph endpoints and cross-workspace
 * isolation over HTTP.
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

let passed = 0;
function pass(message) {
  passed += 1;
  console.log(`PASS  ${message}`);
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  apply(response) {
    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const header of setCookies) {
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

const idempotencyHeaders = () => ({ "Idempotency-Key": crypto.randomUUID() });

async function main() {
  // Unauthenticated + CSRF guards.
  let res = await apiRequest("/api/v1/graph");
  assert.equal(res.status, 401);
  pass("unauthenticated graph request returns 401");

  const jarA = await signIn(SEED_A);
  const jarB = await signIn(SEED_B);
  pass("two seeded users sign in through the auth routes");

  res = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: { kind: "observation", title: "No origin write" },
    headers: idempotencyHeaders(),
    origin: null,
    jar: jarA,
  });
  assert.equal(res.status, 403);
  pass("graph mutation without Origin is rejected (CSRF)");

  res = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: { kind: "observation", title: "Missing idempotency key" },
    jar: jarA,
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.error.code, "invalid_request");
  pass("create without an Idempotency-Key header is rejected");

  // Snapshot is scoped to the caller's workspace.
  const snapshotA = await apiRequest("/api/v1/graph", { jar: jarA });
  assert.equal(snapshotA.status, 200);
  assert.ok(snapshotA.json.data.nodes.length >= 1);
  const snapshotB = await apiRequest("/api/v1/graph", { jar: jarB });
  assert.equal(snapshotB.status, 200);
  const workspaceAIds = new Set(snapshotA.json.data.nodes.map((n) => n.id));
  assert.equal(
    snapshotB.json.data.nodes.some((n) => workspaceAIds.has(n.id)),
    false,
  );
  pass("graph snapshots are workspace scoped");

  // Idempotent observation create.
  const key = crypto.randomUUID();
  const createBody = {
    kind: "observation",
    title: `BE-03 HTTP verification ${key.slice(0, 8)}`,
    dimension: "physics",
    tags: ["be03", "http"],
  };
  const created = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: createBody,
    headers: { "Idempotency-Key": key },
    jar: jarA,
  });
  assert.equal(created.status, 201, created.text);
  const replay = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: createBody,
    headers: { "Idempotency-Key": key },
    jar: jarA,
  });
  assert.equal(replay.status, 201);
  assert.equal(replay.json.data.id, created.json.data.id);
  pass("idempotent observation creation replays the committed entity");

  const observationId = created.json.data.id;

  // Versioned update + stale conflict.
  const updated = await apiRequest(`/api/v1/graph/observations/${observationId}`, {
    method: "PATCH",
    body: { expectedVersion: 1, title: "BE-03 edited title" },
    jar: jarA,
  });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.data.version, 2);

  const stale = await apiRequest(`/api/v1/graph/observations/${observationId}`, {
    method: "PATCH",
    body: { expectedVersion: 1, title: "stale write" },
    jar: jarA,
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error.code, "conflict");
  pass("versioned update succeeds and a stale update is a typed conflict");

  // Relationship creation and membership replacement.
  const second = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: { kind: "observation", title: "BE-03 second member" },
    headers: idempotencyHeaders(),
    jar: jarA,
  });
  const third = await apiRequest("/api/v1/graph/observations", {
    method: "POST",
    body: { kind: "observation", title: "BE-03 third member" },
    headers: idempotencyHeaders(),
    jar: jarA,
  });
  const connection = await apiRequest("/api/v1/graph/connections", {
    method: "POST",
    body: {
      kind: "connection",
      title: "BE-03 HTTP connection",
      memberIds: [observationId, second.json.data.id],
    },
    headers: idempotencyHeaders(),
    jar: jarA,
  });
  assert.equal(connection.status, 201, connection.text);

  const extended = await apiRequest(
    `/api/v1/graph/connections/${connection.json.data.id}`,
    {
      method: "PATCH",
      body: {
        expectedVersion: connection.json.data.version,
        memberIds: [third.json.data.id, observationId, second.json.data.id],
      },
      jar: jarA,
    },
  );
  assert.equal(extended.status, 200, extended.text);
  assert.deepEqual(extended.json.data.memberIds, [
    third.json.data.id,
    observationId,
    second.json.data.id,
  ]);
  assert.equal(extended.json.data.activeRevisionId, null);
  pass("relationship creation and ordered membership replacement work over HTTP");

  // Search.
  const search = await apiRequest(
    `/api/v1/graph/search?q=${encodeURIComponent("BE-03 edited title")}`,
    { jar: jarA },
  );
  assert.equal(search.status, 200);
  assert.ok(search.json.data.some((entry) => entry.id === observationId));
  const crossSearch = await apiRequest(
    `/api/v1/graph/search?q=${encodeURIComponent("BE-03 edited title")}`,
    { jar: jarB },
  );
  assert.equal(crossSearch.json.data.length, 0);
  pass("safe search returns own entities only");

  // Archive preview + archival.
  const preview = await apiRequest(
    `/api/v1/graph/observations/${observationId}/archive-preview`,
    { jar: jarA },
  );
  assert.equal(preview.status, 200);
  assert.equal(preview.json.data.counts.affectedRelationships, 1);

  const archived = await apiRequest(`/api/v1/graph/observations/${observationId}/archive`, {
    method: "POST",
    body: { expectedVersion: 2 },
    jar: jarA,
  });
  assert.equal(archived.status, 200, archived.text);
  assert.deepEqual(archived.json.data.archivedRelationshipIds, [connection.json.data.id]);

  const afterArchive = await apiRequest("/api/v1/graph", { jar: jarA });
  assert.equal(
    afterArchive.json.data.nodes.some((n) => n.id === observationId),
    false,
  );
  assert.equal(
    afterArchive.json.data.relationships.some((r) => r.id === connection.json.data.id),
    false,
  );
  pass("archive preview and atomic incident relationship archival work over HTTP");

  const archivedConnection = await apiRequest(
    `/api/v1/graph/connections/${connection.json.data.id}`,
    { jar: jarA },
  );
  assert.equal(archivedConnection.json.data.status, "archived");
  assert.equal(archivedConnection.json.data.memberIds.length, 3);
  pass("archived relationship keeps its historical membership");

  // Layout persistence and per-user isolation.
  const layout = await apiRequest("/api/v1/graph/layouts/canvas", { jar: jarA });
  assert.equal(layout.status, 200);
  const patched = await apiRequest("/api/v1/graph/layouts/canvas", {
    method: "PATCH",
    body: {
      expectedVersion: layout.json.data.version,
      positions: [{ observationId: second.json.data.id, x: 12, y: -8, pinned: true }],
      viewport: { x: 1, y: 2, zoom: 1.25 },
    },
    jar: jarA,
  });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.json.data.positions[second.json.data.id].x, 12);

  const layoutB = await apiRequest("/api/v1/graph/layouts/canvas", { jar: jarB });
  assert.equal(layoutB.json.data.positions[second.json.data.id], undefined);
  pass("layouts remain per user, per workspace and per view");

  // Cross-workspace isolation over HTTP.
  for (const [method, path, body] of [
    ["GET", `/api/v1/graph/observations/${second.json.data.id}`, undefined],
    [
      "PATCH",
      `/api/v1/graph/observations/${second.json.data.id}`,
      { expectedVersion: 1, title: "intruder" },
    ],
    ["GET", `/api/v1/graph/connections/${connection.json.data.id}`, undefined],
    [
      "POST",
      `/api/v1/graph/observations/${second.json.data.id}/archive`,
      { expectedVersion: 1 },
    ],
  ]) {
    const res = await apiRequest(path, { method, body, jar: jarB });
    assert.notEqual(res.status, 200, `${method} ${path} unexpectedly succeeded`);
  }
  pass("another user cannot read, edit or archive workspace A entities");

  console.log(`\nBE-03 verification passed: ${passed} checks`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});


