#!/usr/bin/env node
/**
 * BE-02 authentication / workspace-isolation integration verification.
 *
 * Runs against a production build of the Next.js server in api mode, the local
 * Supabase Auth/PostgREST stack and the local Mailpit email service. No real
 * secret is committed: the caller supplies the local publishable key through the
 * environment (see docs/BE-02-AUTHENTICATION.md).
 *
 * Required env:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
 * Optional env:
 *   SYMPOSIUM_URL (default http://127.0.0.1:3000)
 *   SYMPOSIUM_MAILPIT_URL (default http://127.0.0.1:54324)
 *
 * Synthetic accounts created here are local-only; `npm run db:reset` removes
 * them. Every assertion prints PASS; any failure throws and exits non-zero.
 */
import assert from "node:assert/strict";

const appUrl = (process.env.SYMPOSIUM_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const appOrigin = new URL(appUrl).origin;
const mailpitUrl = (process.env.SYMPOSIUM_MAILPIT_URL ?? "http://127.0.0.1:54324").replace(/\/$/, "");
const supabaseUrl = (
  process.env.NEXT_PUBLIC_SUPABASE_URL ??
  process.env.SYMPOSIUM_SUPABASE_URL ??
  ""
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

const SEED_A = {
  email: "avery@symposium.local",
  password: "symposium-local-seed-only",
  userId: "11111111-1111-4111-8111-111111111111",
  workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  observationId: "10000000-0000-4000-8000-000000000001",
};
const SEED_B = {
  email: "rowan@symposium.local",
  password: "symposium-local-seed-only",
  userId: "22222222-2222-4222-8222-222222222222",
  workspaceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  observationId: "10000000-0000-4000-8000-0000000000b1",
};

let passed = 0;
function pass(message) {
  passed += 1;
  console.log(`PASS  ${message}`);
}

function assertNoTokenLeak(text) {
  for (const needle of [
    "access_token",
    "refresh_token",
    "provider_token",
    "encrypted_password",
    "sb_secret_",
  ]) {
    assert.equal(text.includes(needle), false, `response leaked ${needle}`);
  }
}

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  apply(response) {
    const setCookies = response.headers.getSetCookie
      ? response.headers.getSetCookie()
      : [];
    for (const raw of setCookies) {
      const [pair, ...attributes] = raw.split(";");
      const index = pair.indexOf("=");
      if (index <= 0) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired =
        value === "" ||
        attributes.some((attribute) => attribute.trim().toLowerCase() === "max-age=0");
      if (expired) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return setCookies;
  }

  hasEntries() {
    return this.cookies.size > 0;
  }

  header() {
    return [...this.cookies.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  authCookieNames() {
    return [...this.cookies.keys()].filter(
      (name) => name.includes("auth-token") && !name.includes("code-verifier"),
    );
  }

  hasAuthSession() {
    return this.authCookieNames().length > 0;
  }

  cloneWithCookie(name, value) {
    const copy = new CookieJar();
    copy.cookies = new Map(this.cookies);
    copy.cookies.set(name, value);
    return copy;
  }

  clear() {
    this.cookies.clear();
  }
}

async function apiRequest(
  path,
  { method = "GET", body, jar, origin = appOrigin, headers = {} } = {},
) {
  const response = await fetch(`${appUrl}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(origin ? { origin } : {}),
      ...(jar && jar.hasEntries() ? { cookie: jar.header() } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookies = jar
    ? jar.apply(response)
    : response.headers.getSetCookie?.() ?? [];
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON redirect/error body
  }
  return { status: response.status, json, text, headers: response.headers, setCookies };
}

async function waitForEmail(email, subjectIncludes, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(`${mailpitUrl}/api/v1/messages`);
    if (response.ok) {
      const list = await response.json();
      const matches = (list.messages ?? []).filter(
        (message) =>
          message.To?.some((to) => to.Address === email) &&
          message.Subject.toLowerCase().includes(subjectIncludes.toLowerCase()),
      );
      if (matches.length > 0) {
        matches.sort((a, b) => String(b.Created).localeCompare(String(a.Created)));
        const detail = await fetch(`${mailpitUrl}/api/v1/message/${matches[0].ID}`);
        if (detail.ok) return await detail.json();
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No '${subjectIncludes}' email arrived for ${email}`);
}

function extractLink(message) {
  const match = String(message.Text ?? "").match(/https?:\/\/[^\s)]+/);
  assert.ok(match, "email contains an action link");
  return match[0];
}

async function followEmailLink(jar, message) {
  const link = extractLink(message);
  let response = await fetch(link, {
    redirect: "manual",
    headers: { cookie: jar.header() },
  });
  jar.apply(response);
  let location = response.headers.get("location");
  assert.ok(location, "Supabase verify link redirects");

  if (location.includes("/api/v1/auth/callback")) {
    response = await fetch(location, {
      redirect: "manual",
      headers: { cookie: jar.header() },
    });
    jar.apply(response);
    return {
      callbackStatus: response.status,
      location: response.headers.get("location"),
    };
  }
  return { callbackStatus: response.status, location };
}

async function supabasePasswordGrant(email, password) {
  const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, `password grant for ${email}`);
  assert.ok(body.access_token, "password grant returns an access token");
  return body;
}

async function restRequest(path, token, { method = "GET", body, schema } = {}) {
  const headers = { apikey: publishableKey, "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (schema) {
    headers["accept-profile"] = schema;
    headers["content-profile"] = schema;
  }
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // empty or non-JSON response
  }
  return { status: response.status, json, text };
}

async function verifyAuthFlows() {
  const stamp = Date.now();
  const password = "SecurePass123";
  const newPassword = "NewSecure456";
  const userA = {
    email: `be02.a.${stamp}@symposium.local`,
    username: `be02a${stamp % 1000000}`,
    workspaceName: "BE-02 verification workspace A",
    password,
  };
  const userB = {
    email: `be02.b.${stamp}@symposium.local`,
    username: `be02b${stamp % 1000000}`,
    workspaceName: "BE-02 verification workspace B",
    password,
  };

  let res = await apiRequest("/api/v1/auth/session");
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, "unauthenticated");
  assert.ok(res.json.error.requestId);
  assertNoTokenLeak(res.text);
  pass("anonymous session request returns a typed 401 envelope");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    origin: null,
    body: { email: SEED_A.email, password: SEED_A.password },
  });
  assert.equal(res.status, 403);
  pass("cookie-auth mutation without Origin is rejected");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    origin: "https://evil.example",
    body: { email: SEED_A.email, password: SEED_A.password },
  });
  assert.equal(res.status, 403);
  pass("cross-origin auth mutation is rejected");

  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: { email: userA.email, password: "short", username: userA.username },
  });
  assert.equal(res.status, 422);
  assert.equal(res.json.error.code, "validation");
  assert.ok(res.json.error.fieldErrors?.password);
  pass("weak password registration is rejected with field errors");

  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: { email: userA.email, password, username: "Bad Username" },
  });
  assert.equal(res.status, 422);
  assert.ok(res.json.error.fieldErrors?.username);
  pass("invalid username registration is rejected");

  const badJson = await fetch(`${appUrl}/api/v1/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: appOrigin },
    body: "{not-json",
  });
  assert.equal(badJson.status, 400);
  pass("malformed JSON request is rejected as invalid_request");

  const jarA = new CookieJar();
  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    jar: jarA,
    body: {
      email: userA.email,
      password,
      username: userA.username,
      workspaceName: userA.workspaceName,
    },
  });
  assert.equal(res.status, 202);
  assert.equal(res.json.data.status, "verification_required");
  assertNoTokenLeak(res.text);
  assert.equal(jarA.hasAuthSession(), false);
  pass("registration returns verification_required with no session");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password },
  });
  assert.equal(res.status, 403);
  assert.equal(res.json.error.code, "forbidden");
  pass("login before email verification is rejected");

  res = await apiRequest("/api/v1/auth/session", { jar: jarA });
  assert.equal(res.status, 401);
  pass("pre-verification PKCE cookie does not authenticate a session");

  const mailA = await waitForEmail(userA.email, "Confirm your email");
  const followA = await followEmailLink(jarA, mailA);
  assert.equal(followA.callbackStatus, 303);
  assert.ok(followA.location?.endsWith("/playground"));
  assert.ok(jarA.hasAuthSession());
  pass("email verification callback creates an authenticated session");

  res = await apiRequest("/api/v1/auth/session", { jar: jarA });
  assert.equal(res.status, 200);
  const contextA = res.json.data;
  assert.equal(contextA.profile.email, userA.email);
  assert.equal(contextA.session.displayName, userA.username);
  assert.equal(contextA.session.workspaceName, userA.workspaceName);
  assert.equal(contextA.session.role, "owner");
  assert.equal(contextA.session.userId, contextA.profile.userId);
  assertNoTokenLeak(res.text);
  pass("session restores the verified identity, profile and private workspace");

  const repeat = await apiRequest("/api/v1/auth/session", { jar: jarA });
  assert.equal(repeat.status, 200);
  assert.equal(repeat.json.data.session.workspaceId, contextA.session.workspaceId);
  pass("repeated session restoration never creates a second workspace");

  const jarB = new CookieJar();
  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    jar: jarB,
    body: {
      email: userB.email,
      password,
      username: userB.username,
      workspaceName: userB.workspaceName,
    },
  });
  assert.equal(res.status, 202);
  const mailB = await waitForEmail(userB.email, "Confirm your email");
  const followB = await followEmailLink(jarB, mailB);
  assert.equal(followB.callbackStatus, 303);
  res = await apiRequest("/api/v1/auth/session", { jar: jarB });
  assert.equal(res.status, 200);
  const contextB = res.json.data;
  assert.notEqual(contextB.session.userId, contextA.session.userId);
  assert.notEqual(contextB.session.workspaceId, contextA.session.workspaceId);
  assert.notEqual(contextB.profile.username, contextA.profile.username);
  pass("second account receives an isolated identity and private workspace");

  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: {
      email: userA.email,
      password,
      username: `${userA.username}x`,
    },
  });
  assert.equal(res.status, 202);
  assert.equal(res.json.data.status, "verification_required");
  assertNoTokenLeak(res.text);
  pass("duplicate email registration returns the generic pending response");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password: "WrongPass123" },
  });
  assert.equal(res.status, 401);
  assert.equal(res.json.error.code, "unauthenticated");
  assertNoTokenLeak(res.text);
  pass("invalid credentials return a generic 401");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { email: `missing.${stamp}@symposium.local`, password },
  });
  assert.equal(res.status, 401);
  pass("unknown email returns the same generic 401");

  const userC = {
    email: `be02.c.${stamp}@symposium.local`,
    username: `be02c${stamp % 1000000}`,
  };
  res = await apiRequest("/api/v1/auth/register", {
    method: "POST",
    body: { email: userC.email, password, username: userC.username },
  });
  assert.equal(res.status, 202);
  // Supabase Auth enforces `max_frequency: 1s` per user for resend.
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  res = await apiRequest("/api/v1/auth/resend-verification", {
    method: "POST",
    body: { email: userC.email },
  });
  assert.equal(res.status, 202);
  assert.equal(res.json.data.status, "accepted");
  pass("resend verification returns a generic accepted response");

  const beforeRefresh = jarA.header();
  res = await apiRequest("/api/v1/auth/refresh", {
    method: "POST",
    jar: jarA,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.session.userId, contextA.session.userId);
  assert.notEqual(jarA.header(), beforeRefresh);
  pass("session refresh rotates the stored session cookie");

  const authCookieName = jarA.authCookieNames()[0];
  assert.ok(authCookieName, "an auth-token cookie exists");
  const tampered = jarA.cloneWithCookie(authCookieName, "tampered-token");
  res = await apiRequest("/api/v1/auth/session", { jar: tampered });
  assert.equal(res.status, 401);
  pass("a tampered session cookie is rejected as unauthenticated");

  res = await apiRequest("/api/v1/auth/logout", {
    method: "POST",
    jar: jarA,
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.signedOut, true);
  assert.equal(jarA.hasAuthSession(), false);
  res = await apiRequest("/api/v1/auth/session", { jar: jarA });
  assert.equal(res.status, 401);
  pass("logout clears the session and rejects later access");

  const resetJar = new CookieJar();
  res = await apiRequest("/api/v1/auth/password-reset", {
    method: "POST",
    jar: resetJar,
    body: { email: userA.email },
  });
  assert.equal(res.status, 202);
  assert.equal(res.json.data.status, "accepted");
  const resetMail = await waitForEmail(userA.email, "Reset your password");
  const followReset = await followEmailLink(resetJar, resetMail);
  assert.equal(followReset.callbackStatus, 303);
  assert.ok(followReset.location?.endsWith("/reset-password"));
  pass("password reset email establishes a recovery session");

  res = await apiRequest("/api/v1/auth/password-update", {
    method: "POST",
    jar: resetJar,
    body: { password: newPassword },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.updated, true);
  await apiRequest("/api/v1/auth/logout", { method: "POST", jar: resetJar });
  pass("authenticated password update succeeds");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password },
  });
  assert.equal(res.status, 401);
  pass("old password is rejected after password update");

  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    body: { email: userA.email, password: newPassword },
  });
  assert.equal(res.status, 200);
  pass("new password signs in successfully");

  res = await apiRequest("/api/v1/auth/verify-email", {
    method: "POST",
    body: { email: userA.email, token: "000000" },
  });
  assert.ok(res.status >= 400 && res.status < 500);
  assertNoTokenLeak(res.text);
  pass("invalid verification code is rejected without leaking provider detail");

}

async function verifyIsolationAndStage2() {
  const jarSeedA = new CookieJar();
  let res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    jar: jarSeedA,
    body: { email: SEED_A.email, password: SEED_A.password },
  });
  assert.equal(res.status, 200);
  const authCookie = res.setCookies.find(
    (cookie) => cookie.includes("auth-token") && !cookie.includes("code-verifier"),
  );
  assert.ok(authCookie, "login sets an auth-token cookie");
  assert.match(authCookie, /HttpOnly/i);
  assert.match(authCookie, /SameSite=lax/i);
  assert.match(authCookie, /Path=\//i);
  pass("login session cookie has HttpOnly, SameSite=Lax and Path=/ flags");

  const jarSeedB = new CookieJar();
  res = await apiRequest("/api/v1/auth/login", {
    method: "POST",
    jar: jarSeedB,
    body: { email: SEED_B.email, password: SEED_B.password },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.session.workspaceId, SEED_B.workspaceId);
  pass("seed user B session context resolves workspace B");

  const grantA = await supabasePasswordGrant(SEED_A.email, SEED_A.password);
  const grantB = await supabasePasswordGrant(SEED_B.email, SEED_B.password);
  const tokenA = grantA.access_token;
  const tokenB = grantB.access_token;

  let r = await restRequest("observations?select=id,workspace_id", tokenA);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json) && r.json.length > 0);
  assert.ok(r.json.every((row) => row.workspace_id === SEED_A.workspaceId));
  pass("direct API read as user A returns only workspace A observations");

  r = await restRequest(
    `observations?id=eq.${SEED_B.observationId}&select=id`,
    tokenA,
  );
  assert.deepEqual(r.json, []);
  pass("direct API read cannot see user B observation by id");

  r = await restRequest("observations?select=id,workspace_id", tokenB);
  assert.equal(r.status, 200);
  assert.ok(r.json.length > 0);
  assert.ok(r.json.every((row) => row.workspace_id === SEED_B.workspaceId));
  pass("direct API read as user B returns only workspace B observations");

  r = await restRequest(`observations?id=eq.${SEED_B.observationId}`, tokenA, {
    method: "PATCH",
    body: { title: "TAMPERED_BY_A" },
  });
  assert.ok(r.status >= 400);
  pass("user A cannot modify user B observations through the direct API");

  r = await restRequest("observations", tokenA, {
    method: "POST",
    body: {
      workspace_id: SEED_B.workspaceId,
      created_by: SEED_A.userId,
      kind: "standard",
      origin: "manual",
      title: "UNAUTHORIZED_INSERT",
    },
  });
  assert.ok(r.status >= 400);
  pass("direct API observation insert is refused for authenticated users");

  r = await restRequest(
    `connections?workspace_id=eq.${SEED_B.workspaceId}`,
    tokenA,
    { method: "DELETE" },
  );
  assert.ok(r.status >= 400);
  pass("direct API relationship delete is refused for authenticated users");

  r = await restRequest(
    `observations?id=eq.${SEED_B.observationId}&select=title`,
    tokenB,
  );
  assert.equal(r.status, 200);
  assert.notEqual(r.json[0]?.title, "TAMPERED_BY_A");
  pass("user B observation remains unchanged after the cross-user update attempt");

  r = await restRequest(
    `profiles?user_id=eq.${SEED_B.userId}&select=user_id`,
    tokenA,
  );
  assert.deepEqual(r.json, []);
  pass("user A cannot read user B profile");

  await restRequest(`profiles?user_id=eq.${SEED_B.userId}`, tokenA, {
    method: "PATCH",
    body: { bio: "PWNED_BY_A" },
  });
  r = await restRequest(
    `profiles?user_id=eq.${SEED_B.userId}&select=bio`,
    tokenB,
  );
  assert.equal(r.status, 200);
  assert.notEqual(r.json[0]?.bio, "PWNED_BY_A");
  pass("user A cannot modify user B profile");

  r = await restRequest("workspaces?select=id,owner_id", tokenA);
  assert.equal(r.status, 200);
  assert.ok(
    r.json.every(
      (row) =>
        row.id === SEED_A.workspaceId && row.owner_id === SEED_A.userId,
    ),
  );
  pass("user A direct API read returns only their own workspace");

  r = await restRequest(`workspaces?id=eq.${SEED_B.workspaceId}`, tokenA, {
    method: "PATCH",
    body: { owner_id: SEED_A.userId },
  });
  assert.ok(r.status >= 400);
  r = await restRequest(
    `workspaces?id=eq.${SEED_B.workspaceId}&select=owner_id`,
    tokenB,
  );
  assert.equal(r.json[0]?.owner_id, SEED_B.userId);
  pass("user A cannot reassign ownership of workspace B");

  r = await restRequest("graph_layouts?select=id,workspace_id,user_id", tokenA);
  assert.equal(r.status, 200);
  assert.ok(
    r.json.every(
      (row) =>
        row.workspace_id === SEED_A.workspaceId && row.user_id === SEED_A.userId,
    ),
  );
  pass("user A direct API read returns only their own graph layouts");

  r = await restRequest(
    `graph_layouts?workspace_id=eq.${SEED_B.workspaceId}&select=id`,
    tokenA,
  );
  assert.deepEqual(r.json, []);
  pass("user B graph layout is hidden from user A");

  r = await restRequest("research_entries?select=id,workspace_id", tokenA);
  assert.equal(r.status, 200);
  assert.ok(r.json.every((row) => row.workspace_id === SEED_A.workspaceId));
  r = await restRequest(
    `research_entries?workspace_id=eq.${SEED_B.workspaceId}&select=id`,
    tokenA,
  );
  assert.deepEqual(r.json, []);
  pass("user A cannot read user B personal research");

  r = await restRequest("connections?select=id,workspace_id", tokenA);
  assert.equal(r.status, 200);
  assert.ok(r.json.every((row) => row.workspace_id === SEED_A.workspaceId));
  r = await restRequest(
    `connections?workspace_id=eq.${SEED_B.workspaceId}&select=id`,
    tokenA,
  );
  assert.deepEqual(r.json, []);
  pass("user A cannot read user B connections");

  r = await restRequest("workspace_members?select=workspace_id", tokenA, {
    schema: "private",
  });
  assert.ok(r.status >= 400);
  assert.equal(r.text.includes(SEED_A.workspaceId), false);
  pass("private schema is not exposed through the Data API");

  r = await restRequest("rpc/get_graph_snapshot", null, {
    method: "POST",
    schema: "api",
    body: { p_workspace_id: SEED_A.workspaceId, p_view_key: "canvas" },
  });
  assert.ok(r.status >= 400);
  pass("anonymous direct RPC call is refused");

  r = await restRequest("rpc/get_graph_snapshot", tokenA, {
    method: "POST",
    schema: "api",
    body: { p_workspace_id: SEED_A.workspaceId, p_view_key: "canvas" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.text.includes("STAGE2_CANARY_DO_NOT_LEAK"), false);
  assert.equal(r.text.includes(SEED_B.workspaceId), false);
  pass("authenticated own-workspace graph snapshot is safe and scoped");

  r = await restRequest("rpc/get_graph_snapshot", tokenA, {
    method: "POST",
    schema: "api",
    body: { p_workspace_id: SEED_B.workspaceId, p_view_key: "canvas" },
  });
  assert.ok(r.status >= 400);
  assert.equal(r.text.includes(SEED_B.workspaceId), false);
  pass("cross-workspace graph snapshot RPC call is refused");

  r = await restRequest("rpc/create_observation", tokenA, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_B.workspaceId,
      p_input: { kind: "observation", title: "UNAUTHORIZED_RPC_WRITE" },
      p_request_hash: "a".repeat(64),
      p_idempotency_key: "be02-cross-write-0001",
    },
  });
  assert.ok(r.status >= 400);
  r = await restRequest("observations?select=title", tokenB);
  assert.equal(
    r.json.some((row) => row.title === "UNAUTHORIZED_RPC_WRITE"),
    false,
  );
  pass("cross-workspace write RPC is refused and creates no row");

  r = await restRequest("rpc/create_connection", tokenA, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_A.workspaceId,
      p_input: {
        kind: "self-string",
        memberIds: [SEED_A.observationId, SEED_B.observationId],
        rationale: "cross tenant member",
      },
      p_request_hash: "b".repeat(64),
      p_idempotency_key: "be02-cross-conn-01",
    },
  });
  assert.ok(r.status >= 400);
  pass("relationship RPC rejects another workspace's observation");

  r = await restRequest("rpc/get_learning", tokenA, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_A.workspaceId,
      p_entity_type: "observation",
      p_entity_id: SEED_A.observationId,
    },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.stage2.state, "locked");
  assert.equal("content" in r.json.stage2, false);
  assert.equal(r.text.includes("STAGE2_CANARY_DO_NOT_LEAK"), false);
  assert.equal(r.text.includes("POST_REVEAL_SOURCE_CANARY"), false);
  pass("locked Stage 2 projection contains no content or canary");

  r = await restRequest("rpc/get_learning", tokenB, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_A.workspaceId,
      p_entity_type: "observation",
      p_entity_id: SEED_A.observationId,
    },
  });
  assert.ok(r.status >= 400);
  assert.equal(r.text.includes("STAGE2_CANARY_DO_NOT_LEAK"), false);
  pass("user B cannot read user A learning through the direct RPC");

  r = await restRequest("rpc/reveal_learning", tokenB, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_A.workspaceId,
      p_entity_type: "observation",
      p_entity_id: SEED_A.observationId,
      p_revision_id: "50000000-0000-4000-8000-000000000001",
    },
  });
  assert.ok(r.status >= 400);
  r = await restRequest("rpc/get_learning", tokenA, {
    method: "POST",
    schema: "api",
    body: {
      p_workspace_id: SEED_A.workspaceId,
      p_entity_type: "observation",
      p_entity_id: SEED_A.observationId,
    },
  });
  assert.equal(r.json.stage2.state, "locked");
  pass("cross-workspace reveal is refused and does not alter reveal state");

  res = await apiRequest("/api/v1/profile", { jar: jarSeedA });
  assert.equal(res.status, 200);
  const profileBefore = res.json.data;
  assert.equal(profileBefore.userId, SEED_A.userId);

  res = await apiRequest("/api/v1/profile", {
    method: "PATCH",
    jar: jarSeedA,
    body: { expectedVersion: profileBefore.version + 99, bio: "stale" },
  });
  assert.equal(res.status, 409);
  assert.equal(res.json.error.code, "conflict");
  pass("stale profile update is a typed conflict");

  res = await apiRequest("/api/v1/profile", {
    method: "PATCH",
    jar: jarSeedA,
    body: {
      expectedVersion: profileBefore.version,
      userId: SEED_B.userId,
      bio: "hijack",
    },
  });
  assert.equal(res.status, 422);
  pass("profile update rejects client-supplied userId fields");

  res = await apiRequest("/api/v1/profile", {
    method: "PATCH",
    jar: jarSeedA,
    body: { expectedVersion: profileBefore.version, bio: "BE-02 profile bio" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.bio, "BE-02 profile bio");
  assert.equal(res.json.data.version, profileBefore.version + 1);
  pass("own profile update increments the profile version");

  res = await apiRequest(
    "/api/v1/auth/callback?code=invalid&next=https://evil.example",
    { origin: null },
  );
  assert.equal(res.status, 303);
  const redirectLocation = res.headers.get("location");
  assert.ok(redirectLocation?.startsWith(`${appOrigin}/`));
  assert.equal(redirectLocation?.includes("evil.example"), false);
  pass("auth callback rejects an external next redirect");
}

async function main() {
  await verifyAuthFlows();
  await verifyIsolationAndStage2();
  console.log(`\nBE-02 verification passed: ${passed} checks`);
}

main().catch((error) => {
  console.error("BE-02 verification failed:", error);
  process.exit(1);
});


