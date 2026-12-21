#!/usr/bin/env node
/**
 * BE-05 HTTP + PostgreSQL + Supabase Storage verification (local stack).
 * Env: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
 * SYMPOSIUM_SUPABASE_SECRET_KEY, optional SYMPOSIUM_URL (default :3000).
 */
import assert from "node:assert/strict";

import { createClient } from "@supabase/supabase-js";

import { queryValue } from "../db/psql.mjs";

const appUrl = (process.env.SYMPOSIUM_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const appOrigin = new URL(appUrl).origin;
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secretKey = process.env.SYMPOSIUM_SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SECRET_KEY ?? "";
if (!supabaseUrl || !publishableKey || !secretKey) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SYMPOSIUM_SUPABASE_SECRET_KEY.");
  process.exit(2);
}

const OBS_A = "10000000-0000-4000-8000-000000000001";
const OBS_A_SELF = "10000000-0000-4000-8000-000000000011";
const CONN_A = "20000000-0000-4000-8000-000000000001";
const SELF_STRING_A = "30000000-0000-4000-8000-000000000001";
const AVERY = { email: "avery@symposium.local", password: "symposium-local-seed-only" };
const AVERY_ID = "11111111-1111-4111-8111-111111111111";
const ROWAN = { email: "rowan@symposium.local", password: "symposium-local-seed-only" };
const BUCKET = "attachments";
const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60)]);

let passed = 0;
function pass(message) {
  passed += 1;
  console.log(`PASS  ${message}`);
}

const service = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

class CookieJar {
  constructor() { this.cookies = new Map(); }
  apply(response) {
    for (const header of response.headers.getSetCookie?.() ?? []) {
      const [pair] = header.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
  }
  header() { return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); }
}

async function apiRequest(path, { method = "GET", body, jar, origin = appOrigin, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (origin) requestHeaders.Origin = origin;
  if (jar?.header()) requestHeaders.Cookie = jar.header();
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  const response = await fetch(`${appUrl}${path}`, {
    method, redirect: "manual", headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  jar?.apply(response);
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, text, json };
}

async function signIn(credentials) {
  const jar = new CookieJar();
  const res = await apiRequest("/api/v1/auth/login", { method: "POST", body: credentials, jar });
  assert.equal(res.status, 200, `login failed: ${res.text}`);
  return jar;
}

function doc(text) {
  return { schemaVersion: 1, doc: { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text }] },
    { type: "paragraph", content: [{ type: "text", text: "second paragraph" }] },
  ] } };
}

async function noteFlow(jarA, jarB) {
  const unauth = await apiRequest("/api/v1/notes");
  assert.equal(unauth.status, 401);
  pass("unauthenticated notes request returns 401");

  const noOrigin = await apiRequest("/api/v1/notes", { method: "POST", body: { title: "x", content: doc("x") }, jar: jarA, origin: null });
  assert.equal(noOrigin.status, 403);
  pass("notes mutation without Origin is rejected (CSRF)");

  const key = `be05-note-${Date.now()}`;
  const noteInput = {
    title: "BE05 verification note", content: doc("exact $\\frac{a}{b}$ latex"), tags: ["verify", "math"],
    entities: [
      { type: "observation", id: OBS_A }, { type: "observation", id: OBS_A_SELF },
      { type: "connection", id: CONN_A }, { type: "connection", id: SELF_STRING_A },
    ],
  };
  const created = await apiRequest("/api/v1/notes", {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": key }, body: noteInput,
  });
  assert.equal(created.status, 201, created.text);
  const noteId = created.json.data.id;
  assert.equal(created.json.data.entities.length, 4);
  pass("note creation persists associations for all four entity kinds");

  const replay = await apiRequest("/api/v1/notes", {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": key }, body: noteInput,
  });
  assert.equal(replay.status, 201, replay.text);
  assert.equal(replay.json.data.id, noteId);
  pass("repeated note creation with the same key replays the original note");

  const updated = await apiRequest(`/api/v1/notes/${noteId}`, { method: "PATCH", jar: jarA, body: { expectedVersion: 1, title: "BE05 verification note v2" } });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.data.version, 2);
  assert.equal(updated.json.data.content.doc.content[0].content[0].text, "exact $\\frac{a}{b}$ latex");
  pass("metadata-only note update preserves the exact document and LaTeX");

  const stale = await apiRequest(`/api/v1/notes/${noteId}`, { method: "PATCH", jar: jarA, body: { expectedVersion: 1, title: "stale write" } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error.code, "conflict");
  pass("stale note update returns a typed 409 conflict");

  const search = await apiRequest(`/api/v1/notes?q=BE05&tag=verify&entityType=connection&entityId=${SELF_STRING_A}`, { jar: jarA });
  assert.equal(search.status, 200, search.text);
  assert.ok(search.json.data.items.some((item) => item.id === noteId));
  assert.equal("content" in search.json.data.items[0], false);
  pass("private note search and filters return lightweight summaries only");

  const cross = await apiRequest(`/api/v1/notes/${noteId}`, { jar: jarB });
  assert.equal(cross.status, 404);
  pass("another workspace cannot read this note over HTTP");

  const archived = await apiRequest(`/api/v1/notes/${noteId}`, { method: "DELETE", jar: jarA, body: { expectedVersion: 2 } });
  assert.equal(archived.status, 200, archived.text);
  assert.equal(archived.json.data.status, "archived");
  pass("note archive is versioned and preserves the record");
}

async function checklistFlow(jarA, jarB) {
  const created = await apiRequest("/api/v1/checklists", {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": `be05-list-${Date.now()}` },
    body: { title: "BE05 verification checklist" },
  });
  assert.equal(created.status, 201, created.text);
  const listId = created.json.data.id;

  const a = await apiRequest(`/api/v1/checklists/${listId}/items`, {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": `be05-item-a-${Date.now()}` },
    body: { title: "Task A", priority: "high", entities: [{ type: "observation", id: OBS_A }] },
  });
  assert.equal(a.status, 201, a.text);
  const b = await apiRequest(`/api/v1/checklists/${listId}/items`, {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": `be05-item-b-${Date.now()}` },
    body: { title: "Task B" },
  });
  assert.equal(b.status, 201, b.text);
  const itemA = a.json.data.id;
  const itemB = b.json.data.id;

  const done = await apiRequest(`/api/v1/checklist-items/${itemA}`, {
    method: "PATCH", jar: jarA, body: { expectedVersion: 1, status: "done" },
  });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json.data.status, "done");
  assert.ok(done.json.data.completedAt);
  pass("task completion records a completion timestamp");

  const repeat = await apiRequest(`/api/v1/checklist-items/${itemA}`, {
    method: "PATCH", jar: jarA, body: { expectedVersion: 2, status: "done" },
  });
  assert.equal(repeat.status, 200, repeat.text);
  assert.equal(repeat.json.data.version, 2);
  pass("repeated completion is an idempotent no-op");

  const reorder = await apiRequest(`/api/v1/checklists/${listId}/reorder`, {
    method: "POST", jar: jarA, body: { expectedVersion: 1, itemIds: [itemB, itemA] },
  });
  assert.equal(reorder.status, 200, reorder.text);
  assert.deepEqual(reorder.json.data.items.map((i) => i.id), [itemB, itemA]);
  pass("atomic reorder applies the requested deterministic order");

  const badReorder = await apiRequest(`/api/v1/checklists/${listId}/reorder`, {
    method: "POST", jar: jarA, body: { expectedVersion: 2, itemIds: [itemA, itemA] },
  });
  assert.equal(badReorder.status, 422);
  const after = await apiRequest(`/api/v1/checklists/${listId}`, { jar: jarA });
  assert.deepEqual(after.json.data.items.map((i) => i.id), [itemB, itemA]);
  pass("invalid reorder is rejected without partial changes");

  const cross = await apiRequest(`/api/v1/checklists/${listId}`, { jar: jarB });
  assert.equal(cross.status, 404);
  pass("another workspace cannot read this checklist");
}

async function collectionFlow(jarA, jarB) {
  const created = await apiRequest("/api/v1/collections", {
    method: "POST", jar: jarA, headers: { "Idempotency-Key": `be05-coll-${Date.now()}` },
    body: { name: "BE05 verification collection" },
  });
  assert.equal(created.status, 201, created.text);
  const id = created.json.data.id;

  const members = await apiRequest(`/api/v1/collections/${id}/members`, {
    method: "PUT", jar: jarA,
    body: { expectedVersion: 1, members: [{ type: "connection", id: CONN_A }, { type: "observation", id: OBS_A }] },
  });
  assert.equal(members.status, 200, members.text);
  assert.equal(members.json.data.members.length, 2);
  assert.equal(members.json.data.members[0].entityRef.id, CONN_A);
  pass("collection membership is replaced transactionally in order");

  const obsCount = await queryValue(`select count(*) from public.observations where id = '${OBS_A}';`);
  assert.equal(obsCount, "1");
  pass("collection membership never duplicates or removes canonical entities");

  const cross = await apiRequest(`/api/v1/collections/${id}`, { jar: jarB });
  assert.equal(cross.status, 404);
  pass("another workspace cannot read this collection");
}

async function createTicket(jarA, filename, bytes = PNG_BYTES.length) {
  const res = await apiRequest("/api/v1/attachments", {
    method: "POST", jar: jarA,
    body: { parent: { type: "observation", id: OBS_A }, filename, mime: "image/png", bytes },
  });
  assert.equal(res.status, 201, res.text);
  return res.json.data;
}

async function uploadTicket(ticket) {
  const client = createClient(supabaseUrl, publishableKey, { auth: { persistSession: false } });
  const res = await client.storage.from(BUCKET).uploadToSignedUrl(ticket.path, ticket.token, PNG_BYTES, { contentType: "image/png" });
  assert.equal(res.error, null, JSON.stringify(res.error));
}

/** Direct PostgREST RPC call with a real authenticated user JWT (no Next server). */
async function directWorkspaceRpc(name, body) {
  const tokenRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify(AVERY),
  });
  const tokenJson = await tokenRes.json();
  assert.ok(tokenJson.access_token, `password grant failed: ${JSON.stringify(tokenJson)}`);
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${tokenJson.access_token}`,
      "Content-Type": "application/json",
      "Accept-Profile": "workspace_api",
      "Content-Profile": "workspace_api",
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

async function attachmentFlow(jarA, jarB) {
  const ticket = await createTicket(jarA, "pixel.png");
  assert.ok(ticket.path.startsWith("workspace/"));
  assert.equal(ticket.path.includes("pixel.png"), false);
  await uploadTicket(ticket);
  const storage = service.storage.from(BUCKET);
  const uploaded = await storage.download(ticket.path);
  assert.equal(uploaded.error, null);
  pass("upload intent issues a signed upload ticket for an opaque private path");

  const attachedId = ticket.attachment.id;

  // BE-05-R1 trust boundary: an authenticated browser caller cannot finalize
  // through PostgREST with fabricated verification values, and the attachment
  // stays pending (never ready) without server-side byte validation.
  const bypass = await directWorkspaceRpc("finalize_attachment", {
    p_attachment_id: attachedId,
    p_actor_id: AVERY_ID,
    p_actual_bytes: PNG_BYTES.length,
    p_mime_ok: true,
    p_checksum: null,
  });
  assert.ok(bypass.status >= 400, `direct authenticated finalization returned ${bypass.status}: ${bypass.text}`);
  assert.equal(
    await queryValue(`select upload_state from private.attachments where id = '${attachedId}';`),
    "pending",
  );
  pass("direct authenticated finalization over PostgREST is refused and leaves the intent pending");

  const fin = await apiRequest(`/api/v1/attachments/${attachedId}/finalize`, { method: "POST", jar: jarA });
  assert.equal(fin.status, 200, fin.text);
  assert.equal(fin.json.data.state, "ready");
  pass("attachment finalizes to ready after server-side binary validation");

  const finAgain = await apiRequest(`/api/v1/attachments/${attachedId}/finalize`, { method: "POST", jar: jarA });
  assert.equal(finAgain.status, 200, finAgain.text);
  assert.equal(finAgain.json.data.id, attachedId);
  assert.equal(finAgain.json.data.state, "ready");
  pass("repeated finalization returns the prior ready result");

  const content = await apiRequest(`/api/v1/attachments/${attachedId}`, { jar: jarA });
  assert.equal(content.status, 200, content.text);
  const download = await fetch(content.json.data.url);
  assert.equal(download.status, 200);
  assert.ok(Buffer.from(await download.arrayBuffer()).equals(PNG_BYTES));
  pass("authorized attachment reads return content via a short-lived signed URL");

  const direct = await fetch(`${supabaseUrl}/storage/v1/object/authenticated/${BUCKET}/${ticket.path}`, {
    headers: { apikey: publishableKey },
  });
  assert.ok(direct.status >= 400, `direct storage access returned ${direct.status}`);
  pass("direct Storage access without a signed URL is denied");

  const crossList = await apiRequest(`/api/v1/attachments?type=observation&id=${OBS_A}`, { jar: jarB });
  assert.equal(crossList.status, 404);
  const crossContent = await apiRequest(`/api/v1/attachments/${attachedId}`, { jar: jarB });
  assert.equal(crossContent.status, 404);
  pass("another workspace cannot list or read this workspace attachments");

  // 1. FE-04-R2 race: remove before the authoritative finalize transition.
  const race = await createTicket(jarA, "race.png");
  await uploadTicket(race);
  const inspected = await service.storage.from(BUCKET).download(race.path);
  assert.equal(inspected.error, null);
  const removed = await apiRequest(`/api/v1/attachments/${race.attachment.id}`, { method: "DELETE", jar: jarA });
  assert.equal(removed.status, 200, removed.text);
  const raceFinalize = await apiRequest(`/api/v1/attachments/${race.attachment.id}/finalize`, { method: "POST", jar: jarA });
  assert.ok(raceFinalize.status === 404 || raceFinalize.status === 409, raceFinalize.text);
  const raceState = await queryValue(`select coalesce((select upload_state from private.attachments where id = '${race.attachment.id}'), 'deleted');`);
  assert.notEqual(raceState, "ready");
  pass("removal before the authoritative transition blocks finalization (FE-04-R2 race)");

  // BE-05-R1 cleanup trust boundary: an authenticated caller cannot complete
  // cleanup (and delete metadata) while the Storage object still exists.
  const raceCleanupId = await queryValue(
    `select id from private.attachment_cleanup where attachment_id = '${race.attachment.id}';`,
  );
  const bypassCleanup = await directWorkspaceRpc("complete_attachment_cleanup", {
    p_cleanup_id: raceCleanupId,
    p_actor_id: AVERY_ID,
    p_succeeded: true,
    p_error: null,
  });
  assert.ok(
    bypassCleanup.status >= 400,
    `direct authenticated cleanup completion returned ${bypassCleanup.status}: ${bypassCleanup.text}`,
  );
  assert.equal(
    await queryValue(`select state from private.attachment_cleanup where id = '${raceCleanupId}';`),
    "pending",
  );
  assert.equal(
    await queryValue(`select count(*) from private.attachments where id = '${race.attachment.id}';`),
    "1",
  );
  pass("direct authenticated cleanup completion over PostgREST is refused");

  const cleanup = await apiRequest("/api/v1/attachments/cleanup?limit=50", { method: "POST", jar: jarA });
  assert.equal(cleanup.status, 200, cleanup.text);
  const removedObject = await service.storage.from(BUCKET).download(race.path);
  assert.ok(removedObject.error);
  const raceRow = await queryValue(`select count(*) from private.attachments where id = '${race.attachment.id}';`);
  assert.equal(raceRow, "0");
  pass("cleanup deletes the storage object and attachment metadata durably");

  const cleanupAgain = await apiRequest("/api/v1/attachments/cleanup?limit=50", { method: "POST", jar: jarA });
  assert.equal(cleanupAgain.status, 200, cleanupAgain.text);
  pass("repeated cleanup is idempotent");

  // 2. Late upload after removal using the still-valid signed upload URL.
  const late = await createTicket(jarA, "late.png");
  const lateRemove = await apiRequest(`/api/v1/attachments/${late.attachment.id}`, { method: "DELETE", jar: jarA });
  assert.equal(lateRemove.status, 200, lateRemove.text);
  await uploadTicket(late);
  const lateObject = await service.storage.from(BUCKET).download(late.path);
  assert.equal(lateObject.error, null);
  const lateFinalize = await apiRequest(`/api/v1/attachments/${late.attachment.id}/finalize`, { method: "POST", jar: jarA });
  assert.ok(lateFinalize.status === 404 || lateFinalize.status === 409, lateFinalize.text);
  const lateCleanup = await apiRequest("/api/v1/attachments/cleanup?limit=50", { method: "POST", jar: jarA });
  assert.equal(lateCleanup.status, 200, lateCleanup.text);
  assert.ok((await service.storage.from(BUCKET).download(late.path)).error);
  assert.equal(await queryValue(`select count(*) from private.attachments where id = '${late.attachment.id}';`), "0");
  pass("late uploads with stale signed authorization are never readable and get cleaned up");

  // 3. Simultaneous finalization produces one ready attachment.
  const sim = await createTicket(jarA, "sim.png");
  await uploadTicket(sim);
  const [f1, f2] = await Promise.all([
    apiRequest(`/api/v1/attachments/${sim.attachment.id}/finalize`, { method: "POST", jar: jarA }),
    apiRequest(`/api/v1/attachments/${sim.attachment.id}/finalize`, { method: "POST", jar: jarA }),
  ]);
  assert.equal(f1.status, 200, f1.text);
  assert.equal(f2.status, 200, f2.text);
  assert.equal(f1.json.data.id, sim.attachment.id);
  assert.equal(f2.json.data.id, sim.attachment.id);
  assert.equal(await queryValue(`select count(*) from private.attachments where id = '${sim.attachment.id}' and upload_state = 'ready';`), "1");
  pass("simultaneous finalization yields one ready attachment");

  // 4. Failure marking cannot finalize, cleanup enqueues failed intents.
  const failed = await createTicket(jarA, "failed.png");
  const failRes = await apiRequest(`/api/v1/attachments/${failed.attachment.id}/fail`, { method: "POST", jar: jarA });
  assert.equal(failRes.status, 200, failRes.text);
  assert.equal(failRes.json.data.state, "failed");
  const failFinalize = await apiRequest(`/api/v1/attachments/${failed.attachment.id}/finalize`, { method: "POST", jar: jarA });
  assert.equal(failFinalize.status, 422);
  await apiRequest("/api/v1/attachments/cleanup?limit=50", { method: "POST", jar: jarA });
  assert.equal(await queryValue(`select count(*) from private.attachments where id = '${failed.attachment.id}';`), "0");
  pass("failed uploads cannot finalize and are cleaned up");

  // 5. Removal after ready revokes reads; cleanup removes the object.
  const removeReady = await apiRequest(`/api/v1/attachments/${sim.attachment.id}`, { method: "DELETE", jar: jarA });
  assert.equal(removeReady.status, 200, removeReady.text);
  assert.equal((await apiRequest(`/api/v1/attachments/${sim.attachment.id}`, { jar: jarA })).status, 404);
  await apiRequest("/api/v1/attachments/cleanup?limit=50", { method: "POST", jar: jarA });
  assert.ok((await service.storage.from(BUCKET).download(sim.path)).error);
  pass("removal after ready blocks further reads and cleans up storage");

  const activity = await apiRequest(`/api/v1/activity?entityType=attachment&entityId=${sim.attachment.id}`, { jar: jarA });
  assert.equal(activity.status, 200, activity.text);
  assert.ok(activity.json.data.items.some((e) => e.event === "attachment.finalized"));
  assert.equal(activity.text.includes("workspace/"), false);
  pass("attachment activity is recorded without private storage details");
}

async function main() {
  const jarA = await signIn(AVERY);
  const jarB = await signIn(ROWAN);
  pass("two seeded users sign in through the auth routes");
  await noteFlow(jarA, jarB);
  await checklistFlow(jarA, jarB);
  await collectionFlow(jarA, jarB);
  await attachmentFlow(jarA, jarB);
  console.log(`\nBE-05 verification passed: ${passed} checks`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});



