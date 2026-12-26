#!/usr/bin/env node
/**
 * BE-06 HTTP + application-service + PostgreSQL verification (local stack).
 *
 * Env:
 *   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
 *   CREDENTIAL_ENCRYPTION_KEYS, CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION,
 *   optional SYMPOSIUM_URL (default http://127.0.0.1:3000).
 *
 * The server under test must run in api mode with the same Supabase and
 * credential-encryption environment. The test uses isolated synthetic provider
 * key canaries and never calls a provider. It inspects persisted ciphertext
 * only through local PostgreSQL and decrypts it with the test key ring to prove
 * the encrypted-storage path; secrets are never printed.
 */
import { createDecipheriv } from "node:crypto";

import { queryJson, queryValue, runSql } from "../db/psql.mjs";

const appUrl = (process.env.SYMPOSIUM_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const appOrigin = new URL(appUrl).origin;
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const rawKeys = process.env.CREDENTIAL_ENCRYPTION_KEYS ?? "";
const activeKeyVersion = process.env.CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION ?? "";
if (!supabaseUrl || !publishableKey || !rawKeys || !activeKeyVersion) {
  console.error(
    "Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, " +
      "CREDENTIAL_ENCRYPTION_KEYS and CREDENTIAL_ENCRYPTION_ACTIVE_KEY_VERSION.",
  );
  process.exit(2);
}
let keyRing;
try {
  keyRing = JSON.parse(rawKeys);
} catch {
  console.error("CREDENTIAL_ENCRYPTION_KEYS must be valid JSON for the verification run.");
  process.exit(2);
}

const SEED_PASSWORD = "symposium-local-seed-only";
const AVERY = { email: "avery@symposium.local", password: SEED_PASSWORD };
const AVERY_ID = "11111111-1111-4111-8111-111111111111";
const AVERY_WORKSPACE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROWAN = { email: "rowan@symposium.local", password: SEED_PASSWORD };
const ROWAN_ID = "22222222-2222-4222-8222-222222222222";
const ROWAN_WORKSPACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN = { email: "be06.admin@symposium.local", password: SEED_PASSWORD };
const ADMIN_ID = "99999999-9999-4999-8999-999999999991";
const ADMIN_WORKSPACE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const STAMP = Date.now();
const CANARY_PERSONAL = `groq-verify-personal-${STAMP}-AAAA`;
const CANARY_REPLACED = `groq-verify-replaced-${STAMP}-BBBB`;
const CANARY_ROWAN = `groq-verify-rowan-${STAMP}-CCCC`;
const CANARY_SPONSORED = `groq-verify-sponsored-${STAMP}-DDDD`;

let passed = 0;
function pass(message) {
  passed += 1;
  console.log(`PASS  ${message}`);
}
function safeAssert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}
function statusOk(response, expected, label) {
  if (response.status !== expected) {
    const code = response.json?.error?.code ?? "unknown";
    throw new Error(
      `${label}: expected HTTP ${expected}, got ${response.status} (${code})`,
    );
  }
}

const responseTexts = [];
function scanForSecrets(text, label) {
  for (const secret of [CANARY_PERSONAL, CANARY_REPLACED, CANARY_ROWAN, CANARY_SPONSORED]) {
    if (text.includes(secret)) {
      throw new Error(`Sensitive provider key leaked in ${label}`);
    }
  }
  if (/\\x[0-9a-f]{32,}/i.test(text)) {
    throw new Error(`Raw bytea ciphertext-like value leaked in ${label}`);
  }
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  apply(response) {
    for (const header of response.headers.getSetCookie?.() ?? []) {
      const [pair] = header.split(";");
      const index = pair.indexOf("=");
      if (index > 0) {
        this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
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
  responseTexts.push({ label: `${method} ${path}`, text });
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
  const response = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: credentials,
    jar,
  });
  statusOk(response, 200, `login ${credentials.email}`);
  return jar;
}

async function passwordToken(credentials) {
  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  const json = await response.json();
  if (!json.access_token) throw new Error(`password grant failed for ${credentials.email}`);
  return json.access_token;
}

async function directRpc(schema, name, body, credentials) {
  const token = await passwordToken(credentials);
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Accept-Profile": schema,
      "Content-Profile": schema,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

async function directRest(table, { method = "GET", body, query = "", credentials = AVERY }) {
  const token = await passwordToken(credentials);
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}${query}`, {
    method,
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

function decryptEnvelope(row, aad) {
  const keyBase64 = keyRing[String(row.key_version)];
  if (!keyBase64) throw new Error("Stored ciphertext references an unknown key version");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(keyBase64, "base64"),
    Buffer.from(row.nonce.slice(2), "hex"),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(row.auth_tag.slice(2), "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext.slice(2), "hex")),
    decipher.final(),
  ]).toString("utf8");
}

function providerAad(provider) {
  return `symposium:v1:provider_credential:aes-256-gcm:${provider}`;
}
function userAad(userId, provider) {
  return `symposium:v1:user_credential:aes-256-gcm:${userId}:${provider}`;
}

function prepareFixtures() {
  queryValue(`
    insert into auth.users (
      id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token,
      reauthentication_token, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data
    )
    values (
      '${ADMIN_ID}', '00000000-0000-0000-0000-000000000000',
      'authenticated', 'authenticated', '${ADMIN.email}',
      extensions.crypt('${SEED_PASSWORD}', extensions.gen_salt('bf')),
      '2026-12-12T09:00:00Z', '', '', '', '', '', '', '', '',
      '2026-12-12T09:00:00Z', '2026-12-12T09:00:00Z',
      '{"provider": "email", "providers": ["email"]}'::jsonb,
      '{"username": "be06admin"}'::jsonb
    )
    on conflict (id) do update set encrypted_password = excluded.encrypted_password;
    select private.provision_account(
      '${ADMIN_ID}', 'be06admin', '${ADMIN_WORKSPACE}', 'BE-06 admin workspace'
    );
    insert into private.admin_roles (user_id, role)
    values ('${ADMIN_ID}', 'admin')
    on conflict (user_id) do nothing;

    delete from private.user_credentials
     where user_id in ('${AVERY_ID}', '${ROWAN_ID}', '${ADMIN_ID}');
    delete from private.provider_credentials;
    delete from private.sponsor_grants
     where user_id in ('${AVERY_ID}', '${ROWAN_ID}', '${ADMIN_ID}');
    delete from private.usage_policies where user_id is not null;
    update private.admin_settings
       set config = '{"schemaVersion":1,"groq":{"enabled":true,"sponsoredEnabled":false},"groq":{"enabled":true,"sponsoredEnabled":false}}'::jsonb,
           version = 1,
           updated_at = now()
     where key = 'providers';
  `);
}

async function main() {
  prepareFixtures();

  // --- Unauthenticated + CSRF boundaries -----------------------------------
  for (const [path, method, body] of [
    ["/api/v1/settings", "GET", undefined],
    ["/api/v1/profile/statistics", "GET", undefined],
    ["/api/v1/credentials", "GET", undefined],
    ["/api/v1/credentials/availability", "GET", undefined],
    ["/api/v1/sponsorship", "GET", undefined],
    ["/api/v1/usage", "GET", undefined],
    ["/api/v1/admin/users", "GET", undefined],
    ["/api/v1/admin/audit", "GET", undefined],
    ["/api/v1/credentials/groq", "PUT", { apiKey: "groq-unauth-secret-123456" }],
    ["/api/v1/admin/providers/groq/credential", "PUT", { apiKey: "groq-unauth-secret-123456" }],
  ]) {
    const response = await apiRequest(path, { method, body });
    statusOk(response, 401, `unauthenticated ${method} ${path}`);
  }
  pass("unauthenticated account and administration requests return 401");

  const jarA = await signIn(AVERY);
  const jarR = await signIn(ROWAN);
  const jarAdmin = await signIn(ADMIN);

  const noOriginSettings = await apiRequest("/api/v1/settings", {
    method: "PATCH",
    jar: jarA,
    origin: null,
    body: { expectedVersion: 1, locale: "en" },
  });
  statusOk(noOriginSettings, 403, "settings mutation without Origin");
  const noOriginCredential = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    origin: null,
    body: { apiKey: CANARY_PERSONAL },
  });
  statusOk(noOriginCredential, 403, "credential mutation without Origin");
  pass("account mutations enforce exact-origin CSRF protection");

  // --- Profile protection + settings ---------------------------------------
  const profileBefore = await apiRequest("/api/v1/profile", { jar: jarA });
  statusOk(profileBefore, 200, "profile get");
  const profileVersion = profileBefore.json.data.version;

  const protectedProfile = await apiRequest("/api/v1/profile", {
    method: "PATCH",
    jar: jarA,
    body: { expectedVersion: profileVersion, bio: "protected attempt", role: "admin" },
  });
  statusOk(protectedProfile, 422, "profile protected attribute rejection");
  const profileAfterProtected = await apiRequest("/api/v1/profile", { jar: jarA });
  safeAssert(
    profileAfterProtected.json.data.version === profileVersion,
    "rejected profile update must not bump version",
  );
  pass("profile payloads reject administrative/protected attributes");

  const validProfile = await apiRequest("/api/v1/profile", {
    method: "PATCH",
    jar: jarA,
    body: { expectedVersion: profileVersion, bio: `BE-06 verification bio ${STAMP}` },
  });
  statusOk(validProfile, 200, "profile positive update");
  safeAssert(
    validProfile.json.data.version === profileVersion + 1,
    "profile positive update should advance version",
  );
  safeAssert(
    (await queryValue(
      `select count(*) from private.admin_roles where user_id = '${AVERY_ID}';`,
    )) === "0",
    "regular user must never acquire an admin role",
  );
  pass("profile positive update works without exposing protected account state");

  const settingsBefore = await apiRequest("/api/v1/settings", { jar: jarA });
  statusOk(settingsBefore, 200, "settings get");
  const currentTheme = settingsBefore.json.data.settings.appearance.theme;
  const nextTheme = currentTheme === "sand" ? "pearl" : "sand";
  const settingsVersion = settingsBefore.json.data.version;

  statusOk(
    await apiRequest("/api/v1/settings", {
      method: "PATCH",
      jar: jarA,
      body: { expectedVersion: settingsVersion, appearance: { theme: "neon" } },
    }),
    422,
    "invalid theme",
  );
  statusOk(
    await apiRequest("/api/v1/settings", {
      method: "PATCH",
      jar: jarA,
      body: { expectedVersion: settingsVersion, locale: "en", role: "admin" },
    }),
    422,
    "protected settings field",
  );
  const updatedSettings = await apiRequest("/api/v1/settings", {
    method: "PATCH",
    jar: jarA,
    body: {
      expectedVersion: settingsVersion,
      appearance: { theme: nextTheme },
      locale: "en-GB",
      notifications: { weeklyDigest: true },
    },
  });
  statusOk(updatedSettings, 200, "settings valid update");
  safeAssert(
    updatedSettings.json.data.version === settingsVersion + 1,
    "settings update should advance version",
  );
  safeAssert(
    updatedSettings.json.data.settings.appearance.theme === nextTheme &&
      updatedSettings.json.data.settings.locale === "en-GB" &&
      updatedSettings.json.data.settings.notifications.weeklyDigest === true &&
      updatedSettings.json.data.settings.notifications.productUpdates === false,
    "settings values should merge with defaults",
  );
  const staleSettings = await apiRequest("/api/v1/settings", {
    method: "PATCH",
    jar: jarA,
    body: { expectedVersion: settingsVersion, locale: "en" },
  });
  statusOk(staleSettings, 409, "stale settings update");
  safeAssert(
    staleSettings.json.error.code === "conflict",
    "stale settings update must be a typed conflict",
  );
  const settingsAfter = await apiRequest("/api/v1/settings", { jar: jarA });
  safeAssert(
    settingsAfter.json.data.settings.appearance.theme === nextTheme,
    "settings should persist after reload",
  );
  pass("settings validate themes/locales, persist and reject stale updates");

  const directPreferences = await directRest("profiles", {
    method: "PATCH",
    query: `?user_id=eq.${AVERY_ID}`,
    body: { preferences: { schemaVersion: 1, appearance: { theme: "pearl" } } },
  });
  safeAssert(
    directPreferences.status >= 400,
    "direct PostgREST preference write must be refused",
  );
  const afterDirect = await apiRequest("/api/v1/settings", { jar: jarA });
  safeAssert(
    afterDirect.json.data.settings.appearance.theme === nextTheme,
    "direct preference attempt must not change settings",
  );
  pass("direct authenticated preference writes are refused");

  // --- Derived statistics and lifecycle ------------------------------------
  const statsBefore = await apiRequest("/api/v1/profile/statistics", { jar: jarA });
  statusOk(statsBefore, 200, "statistics get");
  safeAssert(
    typeof statsBefore.json.data.observations.total === "number" &&
      typeof statsBefore.json.data.connections.selfStrings === "number" &&
      typeof statsBefore.json.data.checklists.itemsCompleted === "number" &&
      statsBefore.json.data.generatedAt.endsWith("Z"),
    "statistics shape must be complete",
  );
  const noteDoc = {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "BE-06 stats note" }] }],
    },
  };
  const createdNote = await apiRequest("/api/v1/notes", {
    method: "POST",
    jar: jarA,
    headers: { "Idempotency-Key": `be06-note-${STAMP}` },
    body: { title: `BE-06 stats note ${STAMP}`, content: noteDoc },
  });
  statusOk(createdNote, 201, "statistics note create");
  const createdList = await apiRequest("/api/v1/checklists", {
    method: "POST",
    jar: jarA,
    headers: { "Idempotency-Key": `be06-list-${STAMP}` },
    body: { title: `BE-06 stats checklist ${STAMP}` },
  });
  statusOk(createdList, 201, "statistics checklist create");
  const createdItem = await apiRequest(
    `/api/v1/checklists/${createdList.json.data.id}/items`,
    {
      method: "POST",
      jar: jarA,
      headers: { "Idempotency-Key": `be06-item-${STAMP}` },
      body: { title: "BE-06 stats item" },
    },
  );
  statusOk(createdItem, 201, "statistics checklist item create");
  const doneItem = await apiRequest(
    `/api/v1/checklist-items/${createdItem.json.data.id}`,
    {
      method: "PATCH",
      jar: jarA,
      body: { expectedVersion: 1, status: "done" },
    },
  );
  statusOk(doneItem, 200, "statistics checklist item done");
  const createdCollection = await apiRequest("/api/v1/collections", {
    method: "POST",
    jar: jarA,
    headers: { "Idempotency-Key": `be06-coll-${STAMP}` },
    body: { name: `BE-06 stats collection ${STAMP}` },
  });
  statusOk(createdCollection, 201, "statistics collection create");

  const statsAfter = await apiRequest("/api/v1/profile/statistics", { jar: jarA });
  statusOk(statsAfter, 200, "statistics get after");
  safeAssert(
    statsAfter.json.data.notes.total === statsBefore.json.data.notes.total + 1 &&
      statsAfter.json.data.checklists.total === statsBefore.json.data.checklists.total + 1 &&
      statsAfter.json.data.checklists.itemsCompleted ===
        statsBefore.json.data.checklists.itemsCompleted + 1 &&
      statsAfter.json.data.collections.total ===
        statsBefore.json.data.collections.total + 1,
    "statistics should reflect newly persisted records",
  );
  pass("research statistics derive live counts for notes, checklists and collections");

  await apiRequest(`/api/v1/notes/${createdNote.json.data.id}`, {
    method: "DELETE",
    jar: jarA,
    body: { expectedVersion: 1 },
  });
  const statsArchived = await apiRequest("/api/v1/profile/statistics", { jar: jarA });
  safeAssert(
    statsArchived.json.data.notes.archived === statsAfter.json.data.notes.archived + 1 &&
      statsArchived.json.data.notes.active === statsAfter.json.data.notes.active - 1,
    "statistics should separate archived and active notes",
  );
  const averyWorkspaceObs = await queryValue(
    `select count(*) from public.observations where workspace_id = '${AVERY_WORKSPACE}';`,
  );
  safeAssert(
    String(statsArchived.json.data.observations.total) === averyWorkspaceObs,
    "avery statistics should match the authorized workspace count",
  );
  const rowanStats = await apiRequest("/api/v1/profile/statistics", { jar: jarR });
  statusOk(rowanStats, 200, "rowan statistics");
  const rowanWorkspaceObs = await queryValue(
    `select count(*) from public.observations where workspace_id = '${ROWAN_WORKSPACE}';`,
  );
  safeAssert(
    String(rowanStats.json.data.observations.total) === rowanWorkspaceObs,
    "rowan statistics should be scoped to rowan workspace",
  );
  pass("statistics distinguish active/archived records and workspace ownership");

  // --- Personal encrypted credentials --------------------------------------
  const emptyCreds = await apiRequest("/api/v1/credentials", { jar: jarA });
  statusOk(emptyCreds, 200, "credentials list");
  safeAssert(
    emptyCreds.json.data.total === 1 &&
      emptyCreds.json.data.items.every((item) => item.configured === false),
    "fresh account should report the supported provider unconfigured",
  );
  pass("credential metadata lists the supported provider as unconfigured");

  const invalidKey = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: "short" },
  });
  statusOk(invalidKey, 422, "invalid key format");
  const extraCredentialField = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: CANARY_PERSONAL, role: "admin" },
  });
  statusOk(extraCredentialField, 422, "credential extra field");
  const invalidProvider = await apiRequest("/api/v1/credentials/other", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: CANARY_PERSONAL },
  });
  statusOk(invalidProvider, 400, "invalid provider path");
  const retiredProvider = await apiRequest("/api/v1/credentials/exa", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: CANARY_PERSONAL },
  });
  statusOk(retiredProvider, 400, "retired provider path");
  pass("credential input rejects invalid/retired providers, format and extra fields");

  const putPersonal = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: `  ${CANARY_PERSONAL}  ` },
  });
  statusOk(putPersonal, 200, "personal credential put");
  scanForSecrets(putPersonal.text, "put credential response");
  safeAssert(putPersonal.json.data.configured === true, "credential should be configured");
  safeAssert(
    putPersonal.json.data.maskedSuffix === CANARY_PERSONAL.slice(-4),
    "credential response should expose only the masked suffix",
  );
  safeAssert(
    !("ciphertext" in putPersonal.json.data) &&
      !("nonce" in putPersonal.json.data) &&
      !("authTag" in putPersonal.json.data),
    "credential response must not contain ciphertext fields",
  );
  pass("personal credential PUT persists metadata only");

  const storedAvery = await queryJson(`
    select jsonb_build_object(
      'ciphertext', ciphertext, 'nonce', nonce, 'auth_tag', auth_tag,
      'key_version', key_version, 'algorithm', algorithm,
      'masked_suffix', masked_suffix, 'version', version
    ) from private.user_credentials
     where user_id = '${AVERY_ID}' and provider = 'groq';
  `);
  safeAssert(
    storedAvery.ciphertext.toLowerCase() !== `\\x${Buffer.from(CANARY_PERSONAL).toString("hex")}`,
    "database must not store plaintext credential bytes",
  );
  const decryptedAvery = decryptEnvelope(storedAvery, userAad(AVERY_ID, "groq"));
  safeAssert(
    decryptedAvery === CANARY_PERSONAL,
    "persisted ciphertext should decrypt with owner/provider AAD",
  );
  safeAssert(
    storedAvery.key_version === Number(activeKeyVersion) &&
      storedAvery.algorithm === "aes-256-gcm",
    "persisted envelope should record active key version and algorithm",
  );
  safeAssert(
    !storedAvery.ciphertext.toLowerCase().includes(
      Buffer.from(CANARY_PERSONAL).toString("hex"),
    ),
    "ciphertext must not contain encoded plaintext",
  );
  pass("persisted personal credential is AES-256-GCM ciphertext bound to user and provider");

  const metaAvery = await apiRequest("/api/v1/credentials", { jar: jarA });
  statusOk(metaAvery, 200, "credentials metadata after put");
  scanForSecrets(metaAvery.text, "credentials list response");
  safeAssert(
    metaAvery.json.data.items[0].configured === true &&
      metaAvery.json.data.items[0].maskedSuffix === CANARY_PERSONAL.slice(-4),
    "credential metadata should reflect stored suffix",
  );
  const auditCheck = await queryValue(`
    select coalesce(jsonb_agg(redacted_metadata)::text, '[]')
      from private.audit_logs where target_type = 'user_credential';
  `);
  scanForSecrets(auditCheck, "credential audit rows");
  pass("credential metadata and audit rows contain no plaintext or ciphertext");

  const crossCreds = await apiRequest("/api/v1/credentials", { jar: jarR });
  statusOk(crossCreds, 200, "rowan credentials list");
  safeAssert(
    crossCreds.json.data.items.every((item) => item.configured === false),
    "rowan must not see avery credential metadata",
  );
  const rowanPut = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarR,
    body: { apiKey: CANARY_ROWAN },
  });
  statusOk(rowanPut, 200, "rowan personal credential put");
  const averyStoredAfterRowan = await queryJson(`
    select jsonb_build_object(
      'ciphertext', ciphertext, 'nonce', nonce, 'auth_tag', auth_tag,
      'key_version', key_version, 'algorithm', algorithm
    ) from private.user_credentials
     where user_id = '${AVERY_ID}' and provider = 'groq';
  `);
  safeAssert(
    decryptEnvelope(averyStoredAfterRowan, userAad(AVERY_ID, "groq")) === CANARY_PERSONAL,
    "another user credential write must not alter avery ciphertext",
  );
  pass("personal credentials are owner-isolated");

  const forgedCredential = await directRpc(
    "account_api",
    "save_credential",
    {
      p_actor_id: AVERY_ID,
      p_provider: "groq",
      p_ciphertext: "\\x00",
      p_nonce: "\\x00",
      p_auth_tag: "\\x00",
      p_key_version: 1,
      p_algorithm: "aes-256-gcm",
      p_masked_suffix: "xxxx",
      p_expected_version: null,
    },
    AVERY,
  );
  safeAssert(
    forgedCredential.status >= 400 && !forgedCredential.text.includes(CANARY_PERSONAL),
    "direct authenticated credential write must be refused",
  );
  const directPrivate = await directRest("user_credentials", {
    query: "?select=*",
    credentials: AVERY,
  });
  safeAssert(
    directPrivate.status >= 400,
    "private credential table must not be readable over PostgREST",
  );
  pass("authenticated users cannot bypass encryption or read private credential tables");

  const replace = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: CANARY_REPLACED, expectedVersion: 1 },
  });
  statusOk(replace, 200, "credential replace");
  scanForSecrets(replace.text, "replace credential response");
  safeAssert(
    replace.json.data.maskedSuffix === CANARY_REPLACED.slice(-4),
    "replacement should update masked suffix",
  );
  const staleReplace = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarA,
    body: { apiKey: CANARY_PERSONAL, expectedVersion: 1 },
  });
  statusOk(staleReplace, 409, "stale credential replace");
  const replacedStored = await queryJson(`
    select jsonb_build_object(
      'ciphertext', ciphertext, 'nonce', nonce, 'auth_tag', auth_tag,
      'key_version', key_version, 'algorithm', algorithm, 'version', version
    ) from private.user_credentials
     where user_id = '${AVERY_ID}' and provider = 'groq';
  `);
  safeAssert(
    replacedStored.version === 2 &&
      decryptEnvelope(replacedStored, userAad(AVERY_ID, "groq")) === CANARY_REPLACED,
    "replacement should re-encrypt and increment version",
  );
  pass("credential replacement is versioned and re-encrypts the new key");

  const formatTest = await apiRequest("/api/v1/credentials/groq/test", {
    method: "POST",
    jar: jarA,
    body: { apiKey: "groq-format-only-key-123456" },
  });
  statusOk(formatTest, 200, "credential format test");
  safeAssert(
    formatTest.json.data.stored === false &&
      formatTest.json.data.connectivityTested === false,
    "format test must not call the provider",
  );
  const storedTest = await apiRequest("/api/v1/credentials/groq/test", {
    method: "POST",
    jar: jarA,
    body: {},
  });
  statusOk(storedTest, 200, "credential stored test");
  safeAssert(
    storedTest.json.data.stored === true &&
      storedTest.json.data.connectivityTested === false,
    "stored test should decrypt locally without provider connectivity",
  );
  pass("credential test validates format and stored decryption without paid provider calls");

  // Tampered ciphertext must fail safely and never be treated as success.
  const tamper = await runSql(`
    update private.user_credentials
       set ciphertext = '\\x00'::bytea
     where user_id = '${ROWAN_ID}' and provider = 'groq';
  `);
  safeAssert(tamper.code === 0, "tamper fixture update should succeed");
  const tamperedTest = await apiRequest("/api/v1/credentials/groq/test", {
    method: "POST",
    jar: jarR,
    body: {},
  });
  statusOk(tamperedTest, 500, "tampered ciphertext test");
  scanForSecrets(tamperedTest.text, "tampered credential response");
  safeAssert(
    tamperedTest.json.error.code === "internal" &&
      tamperedTest.json.data === undefined,
    "tampered ciphertext must fail safely",
  );
  pass("tampered stored ciphertext is rejected safely");

  const deleteGroq = await apiRequest("/api/v1/credentials/groq", {
    method: "DELETE",
    jar: jarR,
  });
  statusOk(deleteGroq, 200, "credential delete");
  safeAssert(deleteGroq.json.data.configured === false, "deleted credential should be unconfigured");
  const deleteAgain = await apiRequest("/api/v1/credentials/groq", {
    method: "DELETE",
    jar: jarR,
  });
  statusOk(deleteAgain, 200, "credential delete idempotent");
  safeAssert(
    (await queryValue(
      `select count(*) from private.user_credentials where user_id = '${ROWAN_ID}' and provider = 'groq';`,
    )) === "0",
    "deleted credential row should be removed",
  );
  pass("credential removal is idempotent and deletes stored ciphertext");

  // --- Availability and administrative authorization -----------------------
  const averyAvailability = await apiRequest("/api/v1/credentials/availability", { jar: jarA });
  statusOk(averyAvailability, 200, "avery availability");
  const groqAvery = averyAvailability.json.data.items.find((item) => item.provider === "groq");
  safeAssert(
    groqAvery.available === true && groqAvery.source === "personal",
    "personal credential should resolve as personal source",
  );
  pass("credential availability resolves the configured personal source");

  const adminPaths = [
    ["GET", "/api/v1/admin/users"],
    ["GET", "/api/v1/admin/sponsors"],
    ["GET", "/api/v1/admin/settings"],
    ["PATCH", "/api/v1/admin/settings", { expectedVersion: 1, providers: { groq: { sponsoredEnabled: true } } }],
    ["GET", "/api/v1/admin/providers"],
    ["PATCH", "/api/v1/admin/providers/groq", { expectedVersion: 1, sponsoredEnabled: true }],
    ["PUT", "/api/v1/admin/providers/groq/credential", { apiKey: CANARY_SPONSORED }],
    ["DELETE", "/api/v1/admin/providers/groq/credential"],
    ["PATCH", `/api/v1/admin/sponsors/${ROWAN_ID}`, { provider: "groq", active: true }],
    ["GET", "/api/v1/admin/usage-policies"],
    ["PUT", "/api/v1/admin/usage-policies", { provider: "groq", dailyUnits: 1, monthlyUnits: 1, concurrencyLimit: 1, enabled: true }],
    ["GET", "/api/v1/admin/audit"],
    ["GET", "/api/v1/admin/usage"],
    ["GET", "/api/v1/admin/health"],
    ["GET", "/api/v1/admin/jobs"],
  ];
  for (const [method, path, body] of adminPaths) {
    const response = await apiRequest(path, { method, body, jar: jarR });
    statusOk(response, 403, `non-admin ${method} ${path}`);
  }
  const directAdmin = await directRpc("admin_api", "get_admin_context", {}, AVERY);
  safeAssert(
    directAdmin.status >= 400,
    "non-admin direct admin_api RPC must be refused",
  );
  pass("regular users cannot access any administrative operation directly or over HTTP");

  // --- Admin settings + provider credentials -------------------------------
  const adminSettings = await apiRequest("/api/v1/admin/settings", { jar: jarAdmin });
  statusOk(adminSettings, 200, "admin settings get");
  safeAssert(
    adminSettings.json.data.providers.groq.enabled === true &&
      adminSettings.json.data.providers.groq.sponsoredEnabled === false &&
      !("exa" in adminSettings.json.data.providers),
    "admin settings should expose only Groq provider policy",
  );
  const policyVersion = adminSettings.json.data.version;
  statusOk(
    await apiRequest("/api/v1/admin/settings", {
      method: "PATCH",
      jar: jarAdmin,
      body: {
        expectedVersion: policyVersion,
        providers: { groq: { sponsoredEnabled: "yes" } },
      },
    }),
    422,
    "malformed provider policy patch",
  );
  statusOk(
    await apiRequest("/api/v1/admin/settings", {
      method: "PATCH",
      jar: jarAdmin,
      body: {
        expectedVersion: policyVersion,
        providers: { exa: { enabled: true } },
      },
    }),
    422,
    "retired provider policy patch",
  );
  const patchedPolicy = await apiRequest("/api/v1/admin/settings", {
    method: "PATCH",
    jar: jarAdmin,
    body: {
      expectedVersion: policyVersion,
      providers: { groq: { sponsoredEnabled: true } },
    },
  });
  statusOk(patchedPolicy, 200, "admin settings patch");
  safeAssert(
    patchedPolicy.json.data.version === policyVersion + 1 &&
      patchedPolicy.json.data.providers.groq.sponsoredEnabled === true &&
      !("exa" in patchedPolicy.json.data.providers),
    "provider policy should merge and advance version with Groq only",
  );
  const storedProviderPolicy = await queryJson(
    `select config from private.admin_settings where key = 'providers';`,
  );
  safeAssert(
    storedProviderPolicy.exa?.enabled === true &&
      storedProviderPolicy.groq?.sponsoredEnabled === true,
    "legacy stored provider entry should be preserved without being exposed",
  );
  statusOk(
    await apiRequest("/api/v1/admin/settings", {
      method: "PATCH",
      jar: jarAdmin,
      body: {
        expectedVersion: policyVersion,
        providers: { groq: { enabled: false } },
      },
    }),
    409,
    "stale provider policy",
  );
  pass("administrator provider policy changes are validated and versioned");

  const rowanBeforeGrant = await apiRequest("/api/v1/credentials/availability", { jar: jarR });
  safeAssert(
    rowanBeforeGrant.json.data.items.find((item) => item.provider === "groq").reason ===
      "sponsorship_not_active",
    "sponsorship must not be inferred from account existence",
  );
  pass("sponsorship eligibility is never inferred from account existence");

  const sponsorPut = await apiRequest("/api/v1/admin/providers/groq/credential", {
    method: "PUT",
    jar: jarAdmin,
    body: { apiKey: CANARY_SPONSORED },
  });
  statusOk(sponsorPut, 200, "admin provider credential put");
  scanForSecrets(sponsorPut.text, "admin provider credential response");
  safeAssert(
    sponsorPut.json.data.configured === true &&
      sponsorPut.json.data.maskedSuffix === CANARY_SPONSORED.slice(-4) &&
      !("ciphertext" in sponsorPut.json.data),
    "admin credential response must return metadata only",
  );
  const providerStatus = await apiRequest("/api/v1/admin/providers", { jar: jarAdmin });
  statusOk(providerStatus, 200, "admin provider status");
  scanForSecrets(providerStatus.text, "admin provider status response");
  const groqProvider = providerStatus.json.data.items.find((item) => item.provider === "groq");
  safeAssert(
    groqProvider.credentialConfigured === true &&
      groqProvider.maskedSuffix === CANARY_SPONSORED.slice(-4),
    "provider status should expose masked metadata only",
  );
  const storedProvider = await queryJson(`
    select jsonb_build_object(
      'ciphertext', ciphertext, 'nonce', nonce, 'auth_tag', auth_tag,
      'key_version', key_version, 'algorithm', algorithm
    ) from private.provider_credentials where provider = 'groq';
  `);
  safeAssert(
    decryptEnvelope(storedProvider, providerAad("groq")) === CANARY_SPONSORED,
    "sponsored ciphertext should decrypt only with provider AAD",
  );
  safeAssert(
    (() => {
      try {
        decryptEnvelope(storedProvider, userAad(AVERY_ID, "groq"));
        return false;
      } catch {
        return true;
      }
    })(),
    "sponsored ciphertext must not decrypt in a personal-credential context",
  );
  pass("sponsored provider credential is encrypted, metadata-only and context-bound");

  const sponsorshipBefore = await apiRequest("/api/v1/sponsorship", { jar: jarR });
  statusOk(sponsorshipBefore, 200, "sponsorship eligibility");
  safeAssert(
    sponsorshipBefore.json.data.eligible === false,
    "rowan should not yet be eligible",
  );
  const grant = await apiRequest(`/api/v1/admin/sponsors/${ROWAN_ID}`, {
    method: "PATCH",
    jar: jarAdmin,
    body: {
      provider: "groq",
      active: true,
      dailyUnits: 3,
      monthlyUnits: 50,
      concurrencyLimit: 1,
    },
  });
  statusOk(grant, 200, "sponsor grant");
  safeAssert(grant.json.data.active === true && grant.json.data.dailyUnits === 3, "grant should persist");
  const repeatGrant = await apiRequest(`/api/v1/admin/sponsors/${ROWAN_ID}`, {
    method: "PATCH",
    jar: jarAdmin,
    body: {
      provider: "groq",
      active: true,
      dailyUnits: 3,
      monthlyUnits: 50,
      concurrencyLimit: 1,
    },
  });
  statusOk(repeatGrant, 200, "sponsor grant replay");
  safeAssert(
    repeatGrant.json.data.version === grant.json.data.version,
    "identical grant replay should be idempotent",
  );
  statusOk(
    await apiRequest(`/api/v1/admin/sponsors/${ROWAN_ID}`, {
      method: "PATCH",
      jar: jarAdmin,
      body: { provider: "groq", active: true, dailyUnits: -1 },
    }),
    422,
    "negative sponsor limit",
  );
  const sponsorshipAfter = await apiRequest("/api/v1/sponsorship", { jar: jarR });
  safeAssert(
    sponsorshipAfter.json.data.eligible === true &&
      sponsorshipAfter.json.data.providers.find((item) => item.provider === "groq")
        .sponsoredEligible === true,
    "active grant should make rowan sponsored-eligible",
  );
  const sponsoredAvailability = await apiRequest("/api/v1/credentials/availability", {
    jar: jarR,
  });
  const groqRowanSponsored = sponsoredAvailability.json.data.items.find(
    (item) => item.provider === "groq",
  );
  safeAssert(
    groqRowanSponsored.available === true && groqRowanSponsored.source === "sponsored",
    "sponsored availability should resolve without exposing a secret",
  );
  pass("sponsorship grants enable sponsored resolution and reject invalid limits");

  // Personal credential precedence and no fallback.
  const rowanPersonal = await apiRequest("/api/v1/credentials/groq", {
    method: "PUT",
    jar: jarR,
    body: { apiKey: CANARY_PERSONAL },
  });
  statusOk(rowanPersonal, 200, "rowan personal credential put");
  const precedence = await apiRequest("/api/v1/credentials/availability", { jar: jarR });
  safeAssert(
    precedence.json.data.items.find((item) => item.provider === "groq").source ===
      "personal",
    "personal credential must take precedence over sponsorship",
  );
  const currentPolicy = await apiRequest("/api/v1/admin/settings", { jar: jarAdmin });
  const disableProvider = await apiRequest("/api/v1/admin/providers/groq", {
    method: "PATCH",
    jar: jarAdmin,
    body: { expectedVersion: currentPolicy.json.data.version, enabled: false },
  });
  statusOk(disableProvider, 200, "disable provider");
  const blocked = await apiRequest("/api/v1/credentials/availability", { jar: jarR });
  safeAssert(
    blocked.json.data.items.find((item) => item.provider === "groq").reason ===
      "provider_disabled",
    "disabled provider must block personal and sponsored availability without fallback",
  );
  statusOk(
    await apiRequest("/api/v1/admin/providers/groq", {
      method: "PATCH",
      jar: jarAdmin,
      body: { expectedVersion: disableProvider.json.data.version, enabled: true },
    }),
    200,
    "re-enable provider",
  );
  statusOk(
    await apiRequest("/api/v1/credentials/groq", { method: "DELETE", jar: jarR }),
    200,
    "remove rowan personal credential",
  );
  pass("personal credentials take precedence and disabled providers block without fallback");

  const revoke = await apiRequest(`/api/v1/admin/sponsors/${ROWAN_ID}`, {
    method: "PATCH",
    jar: jarAdmin,
    body: { provider: "groq", active: false },
  });
  statusOk(revoke, 200, "sponsor revoke");
  const afterRevoke = await apiRequest("/api/v1/credentials/availability", { jar: jarR });
  safeAssert(
    afterRevoke.json.data.items.find((item) => item.provider === "groq").reason ===
      "sponsorship_not_active",
    "revoked sponsorship must affect subsequent authorization",
  );
  pass("sponsorship revocation affects subsequent credential authorization");

  // --- Usage policies and admin summaries ----------------------------------
  const policiesBefore = await apiRequest("/api/v1/admin/usage-policies", { jar: jarAdmin });
  statusOk(policiesBefore, 200, "usage policies list");
  safeAssert(
    policiesBefore.json.data.items.some(
      (item) => item.userId === null && item.provider === null,
    ),
    "global usage policy should exist",
  );
  statusOk(
    await apiRequest("/api/v1/admin/usage-policies", {
      method: "PUT",
      jar: jarAdmin,
      body: { dailyUnits: -1, monthlyUnits: 10, concurrencyLimit: 1, enabled: true },
    }),
    422,
    "negative usage policy",
  );
  const usagePolicy = await apiRequest("/api/v1/admin/usage-policies", {
    method: "PUT",
    jar: jarAdmin,
    body: {
      userId: ROWAN_ID,
      provider: "groq",
      dailyUnits: 4,
      monthlyUnits: 40,
      concurrencyLimit: 1,
      enabled: false,
    },
  });
  statusOk(usagePolicy, 200, "usage policy create");
  safeAssert(usagePolicy.json.data.enabled === false, "usage policy should persist disabled state");
  const usagePolicyReplay = await apiRequest("/api/v1/admin/usage-policies", {
    method: "PUT",
    jar: jarAdmin,
    body: {
      userId: ROWAN_ID,
      provider: "groq",
      dailyUnits: 4,
      monthlyUnits: 40,
      concurrencyLimit: 1,
      enabled: false,
    },
  });
  statusOk(usagePolicyReplay, 200, "usage policy replay");
  safeAssert(
    usagePolicyReplay.json.data.version === usagePolicy.json.data.version,
    "identical usage policy replay should be idempotent",
  );
  const rowanUsage = await apiRequest("/api/v1/usage", { jar: jarR });
  statusOk(rowanUsage, 200, "user usage summary");
  safeAssert(
    rowanUsage.json.data.liveUsageAvailable === false &&
      rowanUsage.json.data.limits.find((item) => item.provider === "groq").dailyUnits === 4 &&
      rowanUsage.json.data.limits.find((item) => item.provider === "groq").enabled === false,
    "user usage summary should expose effective configured limits only",
  );
  statusOk(
    await apiRequest("/api/v1/admin/usage-policies", {
      method: "PUT",
      jar: jarAdmin,
      body: {
        userId: ROWAN_ID,
        provider: "groq",
        dailyUnits: 5,
        monthlyUnits: 40,
        concurrencyLimit: 1,
        enabled: false,
        expectedVersion: 99,
      },
    }),
    409,
    "stale usage policy",
  );
  await apiRequest("/api/v1/admin/usage-policies", {
    method: "PUT",
    jar: jarAdmin,
    body: {
      userId: ROWAN_ID,
      provider: "groq",
      dailyUnits: 4,
      monthlyUnits: 40,
      concurrencyLimit: 1,
      enabled: true,
      expectedVersion: usagePolicy.json.data.version,
    },
  });
  pass("usage policies validate limits, are versioned and distinguish config from live usage");

  const adminUsage = await apiRequest("/api/v1/admin/usage", { jar: jarAdmin });
  statusOk(adminUsage, 200, "admin usage summary");
  safeAssert(
    adminUsage.json.data.liveUsageAvailable === false &&
      Array.isArray(adminUsage.json.data.usageRecords) &&
      adminUsage.json.data.usageRecords.length === 0,
    "admin usage must not fabricate live usage records",
  );
  const health = await apiRequest("/api/v1/admin/health", { jar: jarAdmin });
  statusOk(health, 200, "admin health");
  safeAssert(
    health.json.data.status === "ok" && health.json.data.liveAiWorker === "not_configured",
    "admin health should report honest AI availability",
  );
  const jobs = await apiRequest("/api/v1/admin/jobs", { jar: jarAdmin });
  statusOk(jobs, 200, "admin jobs");
  safeAssert(
    jobs.json.data.available === false &&
      Array.isArray(jobs.json.data.items) &&
      jobs.json.data.items.length === 0 &&
      jobs.json.data.nextCursor === null,
    "admin jobs should report an unavailable empty state",
  );
  pass("admin usage, health and job summaries are honest and non-fabricated");

  // --- Admin lists, pagination and audit ------------------------------------
  const usersPage1 = await apiRequest("/api/v1/admin/users?limit=1", { jar: jarAdmin });
  statusOk(usersPage1, 200, "admin users page 1");
  safeAssert(
    usersPage1.json.data.items.length === 1 &&
      typeof usersPage1.json.data.nextCursor === "string" &&
      !("email" in usersPage1.json.data.items[0]),
    "bounded user listing should not expose email",
  );
  const usersPage2 = await apiRequest(
    `/api/v1/admin/users?limit=1&cursor=${encodeURIComponent(usersPage1.json.data.nextCursor)}`,
    { jar: jarAdmin },
  );
  statusOk(usersPage2, 200, "admin users page 2");
  safeAssert(
    usersPage2.json.data.items[0].userId !== usersPage1.json.data.items[0].userId,
    "cursor pagination must not repeat the previous row",
  );
  statusOk(await apiRequest("/api/v1/admin/users?limit=0", { jar: jarAdmin }), 422, "limit zero");
  statusOk(await apiRequest("/api/v1/admin/users?limit=101", { jar: jarAdmin }), 422, "limit over max");
  statusOk(await apiRequest("/api/v1/admin/users?cursor=bad!!", { jar: jarAdmin }), 400, "bad cursor");
  pass("administrative account lists are bounded and cursor-paginated without defects");

  const sponsorsList = await apiRequest(
    `/api/v1/admin/sponsors?userId=${ROWAN_ID}`,
    { jar: jarAdmin },
  );
  statusOk(sponsorsList, 200, "admin sponsor list");
  safeAssert(
    sponsorsList.json.data.items.length === 1 &&
      sponsorsList.json.data.items[0].userId === ROWAN_ID &&
      sponsorsList.json.data.items[0].active === false,
    "sponsor list should reflect the revoked grant",
  );

  const auditPage1 = await apiRequest("/api/v1/admin/audit?limit=2", { jar: jarAdmin });
  statusOk(auditPage1, 200, "admin audit page 1");
  safeAssert(
    auditPage1.json.data.items.length === 2 &&
      typeof auditPage1.json.data.nextCursor === "string",
    "audit retrieval should be bounded with a cursor",
  );
  const auditPage2 = await apiRequest(
    `/api/v1/admin/audit?limit=2&cursor=${encodeURIComponent(auditPage1.json.data.nextCursor)}`,
    { jar: jarAdmin },
  );
  statusOk(auditPage2, 200, "admin audit page 2");
  safeAssert(
    auditPage2.json.data.items[0].id !== auditPage1.json.data.items[0].id,
    "audit cursor must advance",
  );
  const allAudit = await apiRequest("/api/v1/admin/audit?limit=100", { jar: jarAdmin });
  statusOk(allAudit, 200, "admin audit full");
  const auditActions = new Set(allAudit.json.data.items.map((item) => item.action));
  for (const expected of [
    "credential.personal.configured",
    "credential.personal.replaced",
    "credential.personal.removed",
    "provider.credential.configured",
    "sponsor.granted",
    "sponsor.revoked",
    "admin.settings.updated",
    "usage_policy.updated",
  ]) {
    safeAssert(auditActions.has(expected), `audit should contain ${expected}`);
  }
  scanForSecrets(allAudit.text, "admin audit response");
  pass("audit events are recorded, bounded and redacted");

  const appendOnlyUpdate = await runSql(`
    update private.audit_logs set action = 'tampered' where true;
  `);
  safeAssert(appendOnlyUpdate.code !== 0, "audit logs must reject updates");
  const appendOnlyDelete = await runSql(`delete from private.audit_logs where true;`);
  safeAssert(appendOnlyDelete.code !== 0, "audit logs must reject deletes");
  pass("audit logs are append-only in PostgreSQL");

  // Provider credential revocation lifecycle.
  const providerDelete = await apiRequest("/api/v1/admin/providers/groq/credential", {
    method: "DELETE",
    jar: jarAdmin,
  });
  statusOk(providerDelete, 200, "admin provider credential delete");
  safeAssert(
    providerDelete.json.data.configured === false &&
      (await queryValue(`select count(*) from private.provider_credentials;`)) === "0",
    "provider credential revocation should remove stored secret",
  );
  const adminProvidersAfter = await apiRequest("/api/v1/admin/providers", { jar: jarAdmin });
  safeAssert(
    adminProvidersAfter.json.data.items.find((item) => item.provider === "groq")
      .credentialConfigured === false,
    "provider status should reflect revocation",
  );
  const revokedAudit = await apiRequest(
    "/api/v1/admin/audit?limit=10&action=provider.credential.revoked",
    { jar: jarAdmin },
  );
  statusOk(revokedAudit, 200, "revoked credential audit query");
  safeAssert(
    revokedAudit.json.data.items.some(
      (item) =>
        item.metadata.provider === "groq" && !("ciphertext" in item.metadata),
    ),
    "provider credential revocation should be audited without secret material",
  );
  pass("administrator can revoke sponsored provider credentials");

  // Global leak scan over every collected response body.
  for (const { label, text } of responseTexts) {
    scanForSecrets(text, label);
  }
  pass("no provider key or ciphertext leaked into any collected HTTP response");

  console.log(`\n${passed} BE-06 verification checks passed`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
