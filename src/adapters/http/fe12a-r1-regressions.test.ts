import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { ApiRuntime } from "@/adapters/http/api-runtime";
import { HttpClient } from "@/adapters/http/http-client";
import { backendLogoutSchema } from "@/adapters/http/contracts";
import {
  MINIMAL_RICH_DOC,
  TEST_IDS,
  TEST_NOW,
  createHttpTestBackend,
  type HttpTestBackend,
} from "@/adapters/http/testing/http-test-backend";

const AVERY = { email: "avery@symposium.test", password: "Password1234" };
const ADMIN = { email: "admin@symposium.test", password: "Password1234" };
const PRIVATE_DRAFT = "Account A private draft";
const observationRef = {
  type: "observation" as const,
  id: TEST_IDS.observationOne,
};

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T | PromiseLike<T>) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function errorResponse(
  status: number,
  code: string,
  message: string,
): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function jsonOk(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

interface HoldOptions {
  method?: string;
  beforeBackend?: boolean;
  respond?: () => Response | Promise<Response>;
}

interface HoldEntry {
  pathSuffix: string;
  method?: string;
  beforeBackend?: boolean;
  respond?: () => Response | Promise<Response>;
  used: boolean;
  gate: Deferred<void>;
  captured: Deferred<void>;
}

interface ScriptEntry {
  pathSuffix: string;
  method?: string;
  used: boolean;
  factory: () => Response | Promise<Response>;
}

function createFixture(options?: {
  retryDelayMs?: number;
  timeoutMs?: number;
}) {
  const backend = createHttpTestBackend();
  const holds: HoldEntry[] = [];
  const scripts: ScriptEntry[] = [];

  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    const method = (init.method ?? "GET").toUpperCase();

    const script = scripts.find(
      (entry) =>
        !entry.used &&
        url.pathname.endsWith(entry.pathSuffix) &&
        (!entry.method || entry.method === method),
    );
    if (script) {
      script.used = true;
      return script.factory();
    }

    const hold = holds.find(
      (entry) =>
        !entry.used &&
        url.pathname.endsWith(entry.pathSuffix) &&
        (!entry.method || entry.method === method),
    );
    if (hold) {
      hold.used = true;
      if (hold.respond) {
        const response = await hold.respond();
        hold.captured.resolve();
        await hold.gate.promise;
        return response;
      }
      if (hold.beforeBackend) {
        hold.captured.resolve();
        await hold.gate.promise;
        if (init.signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        return backend.fetchImpl(input, init);
      }
      const response = await backend.fetchImpl(input, init);
      hold.captured.resolve();
      await hold.gate.promise;
      return response;
    }

    return backend.fetchImpl(input, init);
  }) as typeof fetch;

  const runtime = new ApiRuntime({
    apiBaseUrl: backend.baseUrl,
    fetchImpl,
    retryDelayMs: options?.retryDelayMs ?? 0,
    timeoutMs: options?.timeoutMs ?? 2_000,
  });

  return {
    backend,
    runtime,
    fetchImpl,
    hold(pathSuffix: string, holdOptions: HoldOptions = {}) {
      const gate = deferred();
      const captured = deferred();
      holds.push({
        pathSuffix,
        method: holdOptions.method,
        beforeBackend: holdOptions.beforeBackend,
        respond: holdOptions.respond,
        used: false,
        gate,
        captured,
      });
      return { gate, captured };
    },
    nextResponse(
      pathSuffix: string,
      factory: () => Response | Promise<Response>,
      method?: string,
    ) {
      scripts.push({
        pathSuffix,
        method,
        used: false,
        factory,
      });
    },
  };
}

async function settle<T>(promise: Promise<T>) {
  try {
    return { ok: true as const, value: await promise };
  } catch (error) {
    return { ok: false as const, error };
  }
}

function countRequests(
  backend: HttpTestBackend,
  path: string,
  method?: string,
): number {
  return backend.requests.filter(
    (request) =>
      request.path === path && (!method || request.method === method),
  ).length;
}

function requestsContain(backend: HttpTestBackend, needle: string): boolean {
  return backend.requests.some((request) =>
    JSON.stringify(request.body ?? "").includes(needle),
  );
}

/* ==========================================================================
   Original independent acceptance probes (preserved as durable regressions)
   ========================================================================== */

describe("FE-12A-R1 original independent acceptance probes", () => {
  it("probe 1: delayed session response must not restore signed-out identity", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const hold = f.hold("/auth/session");
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    hold.gate.resolve();
    await pending;
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.getSnapshot().userId).not.toBe(TEST_IDS.regularUser);
  });

  it("probe 2: delayed session response must not overwrite switched identity", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const hold = f.hold("/auth/session");
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    await pending;
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.adminUser,
        workspaceId: TEST_IDS.adminWorkspace,
        platformRole: "admin",
      },
    });
  });

  it("probe 3: account A update paused after preflight must not patch account B", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const hold = f.hold("/profile", { method: "GET" });
    const pending = settle(
      account.updateProfile({ expectedVersion: 1, bio: PRIVATE_DRAFT }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatchObject({ code: "forbidden" });
    }
    expect(f.backend.users.get("admin@symposium.test")?.bio).toBe(
      "Administrator bio",
    );
    expect(requestsContain(f.backend, PRIVATE_DRAFT)).toBe(false);
    expect(
      countRequests(f.backend, "/profile", "PATCH"),
    ).toBe(0);
    const profile = await f.runtime.createAccountService().getProfile();
    expect(profile.bio).toBe("Administrator bio");
  });

  it("probe 4: timeout must cover response body consumption after headers", async () => {
    const stream = new ReadableStream({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(
            new TextEncoder().encode('{"data":{"signedOut":true}}'),
          );
          controller.close();
        }, 60);
      },
    });
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      fetchImpl: async () => new Response(stream, { status: 200 }),
    });
    await expect(
      client.request("/auth/logout", {
        method: "POST",
        responseSchema: backendLogoutSchema,
        retry: "none",
      }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
  });
});

/* ==========================================================================
   P1-A — Session-bound HTTP operations
   ========================================================================== */

describe("FE-12A-R1 P1-A session-bound protected operations", () => {
  it("stops sign-out during the settings preliminary GET before PATCH dispatch", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const current = await account.getSettings();
    const hold = f.hold("/settings", { method: "GET" });
    const pending = settle(
      account.updateSettings({
        expectedVersion: current.version,
        preferences: { ...current.preferences, language: "hi" },
      }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(countRequests(f.backend, "/settings", "PATCH")).toBe(0);
    expect(f.backend.users.get("avery@symposium.test")?.settings.locale).toBe("en");
    expect(f.backend.users.get("avery@symposium.test")?.settingsVersion).toBe(2);
  });

  it("does not dispatch a subsequent mutation after local session expiry", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const hold = f.hold("/profile", { method: "GET" });
    const pending = settle(
      account.updateProfile({ expectedVersion: 1, bio: "After expiry draft" }),
    );
    await hold.captured.promise;
    await f.runtime.expireSession();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(countRequests(f.backend, "/profile", "PATCH")).toBe(0);
    expect(f.backend.users.get("avery@symposium.test")?.bio).toBe(
      "Researcher bio",
    );
    expect(f.runtime.auth.getState().status).toBe("expired");
  });

  it("cancels multiple outstanding operations across families on switch without delivering stale results", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const workspace = f.runtime.createWorkspaceService();
    const knowledge = f.runtime.createKnowledgeService();

    const profileHold = f.hold("/profile", { method: "GET" });
    const credentialsHold = f.hold("/credentials", { method: "GET" });
    const notesHold = f.hold("/notes", { method: "GET" });
    const collectionsHold = f.hold("/collections", { method: "GET" });
    const researchHold = f.hold("/research/entries", { method: "GET" });
    const graphHold = f.hold("/graph", { method: "GET" });

    const profile = settle(account.getProfile());
    const credentials = settle(account.listCredentials());
    const notes = settle(workspace.listNotes());
    const collections = settle(workspace.listCollections());
    const research = settle(knowledge.listResearch(observationRef));
    const graph = settle(knowledge.getPlaygroundData());

    await Promise.all([
      profileHold.captured.promise,
      credentialsHold.captured.promise,
      notesHold.captured.promise,
      collectionsHold.captured.promise,
      researchHold.captured.promise,
      graphHold.captured.promise,
    ]);

    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    profileHold.gate.resolve();
    credentialsHold.gate.resolve();
    notesHold.gate.resolve();
    collectionsHold.gate.resolve();
    researchHold.gate.resolve();
    graphHold.gate.resolve();

    for (const result of await Promise.all([
      profile,
      credentials,
      notes,
      collections,
      research,
      graph,
    ])) {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatchObject({ code: "forbidden" });
      }
    }

    // No mutation was dispatched by any stale operation.
    expect(countRequests(f.backend, "/profile", "PATCH")).toBe(0);
    expect(countRequests(f.backend, "/settings", "PATCH")).toBe(0);
    expect(countRequests(f.backend, "/notes", "POST")).toBe(0);
    expect(countRequests(f.backend, "/research/entries", "POST")).toBe(0);

    // Account B remains fully operational.
    const bProfile = await f.runtime.createAccountService().getProfile();
    expect(bProfile.bio).toBe("Administrator bio");
    const bNotes = await f.runtime.createWorkspaceService().listNotes();
    expect(bNotes.total).toBe(1);
    const bGraph = await f.runtime.createKnowledgeService().getPlaygroundData();
    expect(bGraph.snapshot.nodes).toHaveLength(2);
  });

  it("rejects all protected families through an old service instance after actor switch without dispatch", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const oldKnowledge = f.runtime.createKnowledgeService();
    const oldWorkspace = f.runtime.createWorkspaceService();
    const oldAccount = f.runtime.createAccountService();
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    const before = f.backend.requests.length;

    const calls: Array<[string, () => Promise<unknown>]> = [
      ["account", () => oldAccount.getProfile()],
      [
        "graph",
        () =>
          oldKnowledge.updateObservation(TEST_IDS.observationOne, {
            expectedVersion: 1,
            title: "Old service draft",
          }),
      ],
      [
        "connection",
        () =>
          oldKnowledge.updateConnection(TEST_IDS.connectionOne, {
            expectedVersion: 1,
            title: "Old connection draft",
          }),
      ],
      [
        "research",
        () =>
          oldKnowledge.createResearch(
            {
              entityRef: observationRef,
              type: "hypothesis",
              content: MINIMAL_RICH_DOC,
            },
            { idempotencyKey: "old:research:000001" },
          ),
      ],
      [
        "source",
        () =>
          oldKnowledge.createManualSource(observationRef, {
            title: "Old source",
            url: "https://example.test/old",
            authors: [],
            publisher: null,
            publishedAt: null,
            retrievedAt: null,
            sourceType: "manual",
            snippet: null,
            citationKey: null,
          }),
      ],
      [
        "notes",
        () =>
          oldWorkspace.createNote(
            { title: "Old note", content: MINIMAL_RICH_DOC },
            { idempotencyKey: "old:note:00000001" },
          ),
      ],
      [
        "checklist",
        () =>
          oldWorkspace.createChecklist(
            { title: "Old checklist" },
            { idempotencyKey: "old:checklist:0001" },
          ),
      ],
      [
        "collection",
        () =>
          oldWorkspace.createCollection(
            { name: "Old collection" },
            { idempotencyKey: "old:collection:0001" },
          ),
      ],
      [
        "attachment",
        () =>
          oldKnowledge.createAttachmentIntent({
            entityRef: observationRef,
            filename: "old.png",
            mime: "image/png",
            bytes: 8,
          }),
      ],
      [
        "generation-boundary",
        () =>
          oldKnowledge.requestGeneration({
            mode: "standard",
            requestId: "old-generation-request",
          } as never),
      ],
    ];

    for (const [label, call] of calls) {
      const result = await settle(call());
      expect(result.ok, label).toBe(false);
      if (!result.ok) {
        expect(result.error, label).toMatchObject({ code: "forbidden" });
      }
    }
    expect(f.backend.requests.length).toBe(before);

    // Active-session generation now uses the live HTTP adapter; invalid input
    // fails local validation without dispatching a provider or backend request.
    const beforeGeneration = f.backend.requests.length;
    const generation = await settle(
      f.runtime.createKnowledgeService().requestGeneration({
        mode: "standard",
      } as never),
    );
    expect(generation.ok).toBe(false);
    if (!generation.ok) {
      expect(generation.error).toMatchObject({ code: "validation" });
    }
    expect(f.backend.requests.length).toBe(beforeGeneration);
  });

  it("workspace switch during an operation invalidates contexts and old services", async () => {
    const f = createFixture();
    await f.runtime.signIn(ADMIN);
    const oldService = f.runtime.createAccountService();
    const hold = f.hold("/profile", { method: "GET" });
    const pending = settle(
      oldService.updateProfile({
        expectedVersion: 1,
        bio: "Admin workspace draft",
      }),
    );
    await hold.captured.promise;

    const newWorkspace = "44444444-4444-4444-8444-444444444499";
    const admin = f.backend.users.get("admin@symposium.test")!;
    admin.workspaceId = newWorkspace;
    const refreshed = await f.runtime.refreshAuthorization();
    expect(refreshed).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.adminUser,
        workspaceId: newWorkspace,
      },
    });
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(countRequests(f.backend, "/profile", "PATCH")).toBe(0);
    expect(f.backend.users.get("admin@symposium.test")?.bio).toBe(
      "Administrator bio",
    );

    const before = f.backend.requests.length;
    const oldCall = await settle(oldService.getProfile());
    expect(oldCall.ok).toBe(false);
    if (!oldCall.ok) expect(oldCall.error).toMatchObject({ code: "forbidden" });
    expect(f.backend.requests.length).toBe(before);

    const active = await f.runtime.createAccountService().getProfile();
    expect(active.userId).toBe(TEST_IDS.adminUser);
  });

  it("does not resume a retry with a superseding account and aborts the retry delay promptly", async () => {
    const f = createFixture({ retryDelayMs: 1_000 });
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    f.nextResponse(
      "/profile",
      () => errorResponse(503, "transient", "Try again."),
      "GET",
    );
    const pending = settle(account.getProfile());
    // Let the first synthetic 503 enter the retry delay.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(countRequests(f.backend, "/profile", "GET")).toBe(0);

    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    // The retry never reached the backend under either account.
    expect(countRequests(f.backend, "/profile", "GET")).toBe(0);
    expect(await f.runtime.createAccountService().getProfile()).toMatchObject({
      bio: "Administrator bio",
    });
  });

  it("preserves an active operation and service across legitimate same-account token refresh", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const epoch = f.runtime.authClient.getSessionEpoch();
    const hold = f.hold("/profile", { method: "GET" });
    const pending = settle(account.getProfile());
    await hold.captured.promise;

    f.backend.expireAccessToken();
    const refreshed = await f.runtime.refreshAuthorization();
    expect(refreshed).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.regularUser,
        workspaceId: TEST_IDS.regularWorkspace,
      },
    });
    expect(f.runtime.authClient.getSessionEpoch()).toBe(epoch);
    expect(countRequests(f.backend, "/auth/refresh", "POST")).toBe(1);

    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toMatchObject({ username: "avery" });
    }
    expect(
      f.backend.requests.some((request) => request.path === "/profile"),
    ).toBe(true);
    expect(await account.getProfile()).toMatchObject({ username: "avery" });
  });

  it("blocks a manual source link continuation after switching accounts", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const knowledge = f.runtime.createKnowledgeService();
    const hold = f.hold("/sources", { method: "POST" });
    const pending = settle(
      knowledge.createManualSource(observationRef, {
        title: "A private manual source",
        url: "https://example.test/private",
        authors: [],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: null,
        citationKey: null,
      }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    // The source POST was already accepted under A; no link was dispatched
    // under B and B never received A's link.
    expect(countRequests(f.backend, "/sources", "POST")).toBe(1);
    expect(countRequests(f.backend, "/sources/links", "POST")).toBe(0);
    expect(f.backend.sourceLinks.size).toBe(0);
  });

  it("aborts a checklist backlink multi-request fallback before follow-up detail reads", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const workspace = f.runtime.createWorkspaceService();
    const hold = f.hold("/checklists", { method: "GET" });
    const pending = settle(
      workspace.listEntityChecklistBacklinks(observationRef),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(
      countRequests(f.backend, `/checklists/${TEST_IDS.checklist}`, "GET"),
    ).toBe(0);
    expect(countRequests(f.backend, "/checklists", "GET")).toBe(1);
  });

  it("stops an admin credential continuation and follow-up reads after switch", async () => {
    const f = createFixture();
    await f.runtime.signIn(ADMIN);
    const admin = f.runtime.createAdminService();
    const hold = f.hold("/admin/providers", { method: "GET" });
    const pending = settle(
      admin.setSponsoredCredential({
        provider: "groq",
        expectedVersion: 3,
        apiKey: "admin-secret-key-0001",
      }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(AVERY);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(
      countRequests(
        f.backend,
        "/admin/providers/groq/credential",
        "PUT",
      ),
    ).toBe(0);
    expect(f.backend.adminCredentials.has("groq")).toBe(false);
    expect(
      f.backend.requests.every(
        (request) => !JSON.stringify(request.body ?? "").includes("admin-secret-key-0001"),
      ),
    ).toBe(true);
    await expect(f.runtime.createAdminService().getProviderConfigs()).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("rejects an old admin service instance after switching to a regular account without dispatch", async () => {
    const f = createFixture();
    await f.runtime.signIn(ADMIN);
    const oldAdmin = f.runtime.createAdminService();
    await f.runtime.signOut();
    await f.runtime.signIn(AVERY);
    const before = f.backend.requests.length;
    const result = await settle(oldAdmin.getProviderConfigs());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(f.backend.requests.length).toBe(before);
  });

  it("blocks upload and finalize continuations after switch while preserving active attachment flow", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const knowledge = f.runtime.createKnowledgeService();
    const intent = await knowledge.createAttachmentIntent({
      entityRef: observationRef,
      filename: "diagram.png",
      mime: "image/png",
      bytes: 8,
    });
    const blob = new Blob(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      { type: "image/png" },
    );
    const hold = f.hold(`/upload/${intent.id}`, { method: "PUT" });
    const pending = settle(
      knowledge.finalizeAttachment(intent.id, observationRef, blob),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(
      countRequests(f.backend, `/attachments/${intent.id}/finalize`, "POST"),
    ).toBe(0);
    expect(
      f.backend.attachments.find((item) => item.id === intent.id)?.state,
    ).toBe("pending");

    // Active-session split intent -> finalize flow still works through the
    // operation-scoped repository (shared pending ticket store).
    await f.runtime.signOut();
    await f.runtime.signIn(AVERY);
    const activeKnowledge = f.runtime.createKnowledgeService();
    f.backend.attachments = [];
    const activeIntent = await activeKnowledge.createAttachmentIntent({
      entityRef: observationRef,
      filename: "active.png",
      mime: "image/png",
      bytes: 8,
    });
    const finalized = await activeKnowledge.finalizeAttachment(
      activeIntent.id,
      observationRef,
      blob,
    );
    expect(finalized).toMatchObject({ id: activeIntent.id, state: "ready" });

    // Download continuation: switching accounts while content body delivery is
    // delayed rejects without delivering bytes or dispatching under B.
    const downloadHold = f.hold(`/content/${activeIntent.id}`, { method: "GET" });
    const readPending = settle(
      activeKnowledge.readAttachment(activeIntent.id, observationRef),
    );
    await downloadHold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    downloadHold.gate.resolve();
    const readResult = await readPending;
    expect(readResult.ok).toBe(false);
    if (!readResult.ok) {
      expect(readResult.error).toMatchObject({ code: "forbidden" });
    }
  });
});

/* ==========================================================================
   P1-B — Authentication operation ordering
   ========================================================================== */

describe("FE-12A-R1 P1-B authentication ordering", () => {
  it("ignores a delayed restoration after sign-out and never re-enables services", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const oldService = f.runtime.createAccountService();
    const hold = f.hold("/auth/session");
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const refreshed = await pending;
    expect(refreshed.status).toBe("anonymous");
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.authClient.getSessionEpoch()).toBeGreaterThan(0);
    await expect(oldService.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("ignores a delayed restoration after switching accounts", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const oldService = f.runtime.createAccountService();
    const hold = f.hold("/auth/session");
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    await pending;
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.adminUser,
        workspaceId: TEST_IDS.adminWorkspace,
        platformRole: "admin",
      },
    });
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
    await expect(oldService.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await f.runtime.createAccountService().getProfile()).toMatchObject({
      username: "admin",
    });
  });

  it("ignores a delayed admin probe when sign-out occurs during restoration", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const hold = f.hold("/admin/settings", { method: "GET" });
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    await pending;
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.getSnapshot().userId).not.toBe(TEST_IDS.regularUser);
  });

  it("does not grant stale admin permissions from a delayed probe after switching", async () => {
    const f = createFixture();
    await f.runtime.signIn(ADMIN);
    const staleHold = f.hold("/admin/settings", { method: "GET" });
    const pending = f.runtime.refreshAuthorization();
    await staleHold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(AVERY);
    staleHold.gate.resolve();
    await pending;
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.regularUser,
        platformRole: "user",
      },
    });
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.regularUser);
  });

  it("orders overlapping restoration responses so only the newest applies", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const firstHold = f.hold("/auth/session", { method: "GET" });
    const first = f.runtime.refreshAuthorization();
    await firstHold.captured.promise;

    // Simulate another tab's server cookie switching to admin before the
    // second restoration request is issued.
    f.backend.activeUserId = TEST_IDS.adminUser;
    const second = f.runtime.refreshAuthorization();
    const secondState = await second;
    expect(secondState).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser, platformRole: "admin" },
    });

    firstHold.gate.resolve();
    await first;
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser },
    });
  });

  it("ignores a token refresh response superseded by sign-out", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    f.backend.expireAccessToken();
    const hold = f.hold("/auth/refresh", { method: "POST" });
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    await pending;
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.getSnapshot().userId).not.toBe(TEST_IDS.regularUser);
  });

  it("ignores a token refresh response superseded by account switching", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    f.backend.expireAccessToken();
    const hold = f.hold("/auth/refresh", { method: "POST" });
    const pending = f.runtime.refreshAuthorization();
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    await pending;
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: {
        userId: TEST_IDS.adminUser,
        platformRole: "admin",
      },
    });
  });

  it("does not let a late 401 from an earlier session expire the new account", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const gate = deferred();
    const captured = deferred();
    let used = false;
    // Synthetic delayed 401 for the old session's protected request.
    const originalFetch = f.fetchImpl;
    const runtime = new ApiRuntime({
      apiBaseUrl: f.backend.baseUrl,
      retryDelayMs: 0,
      timeoutMs: 2_000,
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
        );
        if (
          !used &&
          url.pathname.endsWith("/profile") &&
          (init?.method ?? "GET").toUpperCase() === "GET"
        ) {
          used = true;
          captured.resolve();
          await gate.promise;
          return errorResponse(401, "unauthenticated", "Old session expired.");
        }
        return originalFetch(input, init);
      }) as typeof fetch,
    });
    await runtime.signIn(AVERY);
    const runtimeAccount = runtime.createAccountService();
    const pending = settle(runtimeAccount.getProfile());
    await captured.promise;
    await runtime.signOut();
    await runtime.signIn(ADMIN);
    const epochBefore = runtime.authClient.getSessionEpoch();
    gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser },
    });
    expect(runtime.authClient.getSessionEpoch()).toBe(epochBefore);
    expect(await runtime.createAccountService().getProfile()).toMatchObject({
      username: "admin",
    });
  });

  it("reconciles cross-tab account transition notifications in order", async () => {
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const originalBroadcast = (globalThis as Record<string, unknown>)
      .BroadcastChannel;
    const channels: FakeBroadcastChannel[] = [];
    class FakeBroadcastChannel {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      constructor(readonly name: string) {
        channels.push(this);
      }
      postMessage(): void {}
      close(): void {}
    }
    try {
      (globalThis as Record<string, unknown>).window = {};
      (globalThis as Record<string, unknown>).BroadcastChannel =
        FakeBroadcastChannel;
      const f = createFixture();
      await f.runtime.signIn(AVERY);
      const channel = channels.find(
        (candidate) => candidate.name === "symposium.api.auth.v1",
      );
      expect(channel).toBeDefined();
      f.backend.activeUserId = TEST_IDS.adminUser;
      channel!.onmessage?.({
        data: { kind: "auth-changed", senderId: "other-tab" },
      });
      await vi.waitFor(() => {
        expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
      });
      expect(f.runtime.auth.getState()).toMatchObject({
        status: "authenticated",
        account: { userId: TEST_IDS.adminUser, platformRole: "admin" },
      });
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = originalWindow;
      }
      if (originalBroadcast === undefined) {
        delete (globalThis as Record<string, unknown>).BroadcastChannel;
      } else {
        (globalThis as Record<string, unknown>).BroadcastChannel =
          originalBroadcast;
      }
    }
  });

  it("rejects a delayed sign-in response superseded by sign-out", async () => {
    const f = createFixture();
    await f.runtime.initialize();
    const hold = f.hold("/auth/login", { method: "POST" });
    const pending = settle(f.runtime.signIn(AVERY));
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "conflict" });
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.getSnapshot().userId).not.toBe(TEST_IDS.regularUser);
  });

  it("rejects a delayed registration response superseded by sign-out", async () => {
    const f = createFixture();
    await f.runtime.initialize();
    const hold = f.hold("/auth/register", { method: "POST" });
    const pending = settle(
      f.runtime.register({
        email: "new@symposium.test",
        password: "Password1234",
        username: "newuser",
        workspaceName: "New workspace",
      }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "conflict" });
    expect(f.runtime.auth.getState().status).toBe("anonymous");
  });

  it("rejects a delayed email-verification response superseded by sign-out", async () => {
    const f = createFixture();
    await f.runtime.initialize();
    const hold = f.hold("/auth/verify-email", { method: "POST" });
    const pending = settle(
      f.runtime.auth.verifyEmail!({
        email: "avery@symposium.test",
        token: "123456",
      }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "conflict" });
    expect(f.runtime.auth.getState().status).toBe("anonymous");
  });

  it("ignores a delayed initialization restoration after sign-out while loading", async () => {
    const f = createFixture();
    f.backend.activeUserId = TEST_IDS.regularUser;
    const hold = f.hold("/auth/session");
    const pending = settle(f.runtime.initialize());
    await hold.captured.promise;
    await f.runtime.signOut();
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    expect(f.runtime.getSnapshot().userId).not.toBe(TEST_IDS.regularUser);
  });

  it("does not let a background refresh overtake a pending sign-in", async () => {
    const f = createFixture();
    await f.runtime.initialize();
    const hold = f.hold("/auth/login", { method: "POST" });
    const signInPending = settle(f.runtime.signIn(AVERY));
    await hold.captured.promise;
    const sessionsBefore = countRequests(f.backend, "/auth/session", "GET");
    const during = await f.runtime.refreshAuthorization();
    expect(during.status).toBe("anonymous");
    expect(countRequests(f.backend, "/auth/session", "GET")).toBe(sessionsBefore);
    hold.gate.resolve();
    const signedIn = await signInPending;
    expect(signedIn.ok).toBe(true);
    if (signedIn.ok) {
      expect(signedIn.value.account.userId).toBe(TEST_IDS.regularUser);
    }
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.regularUser },
    });
  });

  it("cancels a password-update request before dispatch when the account switches", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const hold = f.hold("/auth/password-update", {
      method: "POST",
      beforeBackend: true,
    });
    const pending = settle(
      f.runtime.auth.updatePassword!({ password: "NewPassword1234" }),
    );
    await hold.captured.promise;
    await f.runtime.signOut();
    await f.runtime.signIn(ADMIN);
    hold.gate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(countRequests(f.backend, "/auth/password-update", "POST")).toBe(0);
    expect(f.backend.users.get("avery@symposium.test")?.password).toBe(
      "Password1234",
    );
    expect(f.runtime.getSnapshot().userId).toBe(TEST_IDS.adminUser);
  });

  it("keeps authenticated state after failed sign-out while invalidating old contexts", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const account = f.runtime.createAccountService();
    const hold = f.hold("/profile", { method: "GET" });
    const pending = settle(account.getProfile());
    await hold.captured.promise;
    f.nextResponse(
      "/auth/logout",
      () => errorResponse(500, "internal", "Logout failed."),
      "POST",
    );
    const out = await settle(f.runtime.signOut());
    expect(out.ok).toBe(false);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.regularUser },
    });
    hold.gate.resolve();
    const stale = await pending;
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toMatchObject({ code: "forbidden" });
    // A fresh operation through the still-valid service instance works.
    expect(await account.getProfile()).toMatchObject({ username: "avery" });
  });

  it("keeps ordinary sequential authentication working", async () => {
    const f = createFixture();
    await f.runtime.initialize();
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    await f.runtime.signIn(AVERY);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.regularUser, platformRole: "user" },
    });
    await f.runtime.signOut();
    expect(f.runtime.auth.getState().status).toBe("anonymous");
    await f.runtime.signIn(ADMIN);
    expect(f.runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser, platformRole: "admin" },
    });
    const refreshed = await f.runtime.refreshAuthorization();
    expect(refreshed).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser },
    });
    await f.runtime.signOut();
    expect(f.runtime.auth.getState().status).toBe("anonymous");
  });
});

/* ==========================================================================
   P2 — End-to-end timeout and cancellation
   ========================================================================== */

const okSchema = z.object({ ok: z.boolean() }).strict();

function delayedBodyResponse(
  bodyText: string,
  delayMs: number,
  status = 200,
): Response {
  const stream = new ReadableStream({
    start(controller) {
      setTimeout(() => {
        controller.enqueue(new TextEncoder().encode(bodyText));
        controller.close();
      }, delayMs);
    },
  });
  return new Response(stream, {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stalledBodyResponse(): Response {
  const stream = new ReadableStream({
    start() {
      // Intentionally never enqueue/close.
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("FE-12A-R1 P2 end-to-end timeout and cancellation", () => {
  it("times out delayed headers even when fetch ignores AbortSignal", async () => {
    const gate = deferred<Response>();
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () => gate.promise,
    });
    await expect(
      client.get("/slow-headers", okSchema, { retry: "none" }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
    gate.resolve(jsonOk({ ok: true }));
  });

  it("times out a delayed successful response body", async () => {
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () =>
        delayedBodyResponse('{"data":{"ok":true}}', 60),
    });
    await expect(
      client.get("/slow-body", okSchema, { retry: "none" }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
  });

  it("times out a delayed error response body", async () => {
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () =>
        delayedBodyResponse(
          JSON.stringify({ error: { code: "transient", message: "late" } }),
          60,
          503,
        ),
    });
    await expect(
      client.request("/slow-error-body", {
        method: "POST",
        body: {},
        responseSchema: okSchema,
        retry: "none",
      }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
  });

  it("times out a stalled response body without waiting for the stream", async () => {
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () => stalledBodyResponse(),
    });
    await expect(
      client.get("/stalled-body", okSchema, { retry: "none" }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
  });

  it("preserves caller cancellation after headers before body completion", async () => {
    const controller = new AbortController();
    const headersReceived = deferred();
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5_000,
      retryDelayMs: 0,
      fetchImpl: async () => {
        const response = stalledBodyResponse();
        headersReceived.resolve();
        return response;
      },
    });
    const pending = client.get("/cancel-body", okSchema, {
      signal: controller.signal,
      retry: "none",
    });
    await headersReceived.promise;
    controller.abort();
    await expect(pending).rejects.toMatchObject({
      code: "transient",
      message: "The request was cancelled.",
    });
  });

  it("resolves a successful response within the deadline", async () => {
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 500,
      retryDelayMs: 0,
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    await expect(client.get("/fast", okSchema)).resolves.toEqual({ ok: true });
  });

  it("normalizes timeout errors and cleans up timers and listeners", async () => {
    vi.useFakeTimers();
    try {
      const client = new HttpClient({
        baseUrl: "https://synthetic.test/api/v1",
        timeoutMs: 1_000,
        retryDelayMs: 0,
        fetchImpl: async () =>
          new Response(JSON.stringify({ data: { ok: true } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
      });
      await expect(client.get("/fast", okSchema)).resolves.toEqual({ ok: true });
      expect(vi.getTimerCount()).toBe(0);

      const timeoutClient = new HttpClient({
        baseUrl: "https://synthetic.test/api/v1",
        timeoutMs: 1_000,
        retryDelayMs: 0,
        fetchImpl: async () => stalledBodyResponse(),
      });
      const pending = settle(
        timeoutClient.get("/fake-timeout", okSchema, { retry: "none" }),
      );
      await vi.advanceTimersByTimeAsync(1_000);
      const result = await pending;
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatchObject({
          code: "transient",
          message: "The request timed out. Please try again.",
        });
      }
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }

    const listeners = new Map<string, Set<unknown>>();
    const fakeSignal = {
      aborted: false,
      addEventListener(type: string, listener: unknown) {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener(type: string, listener: unknown) {
        listeners.get(type)?.delete(listener);
      },
    } as unknown as AbortSignal;
    const rejectingClient = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () => stalledBodyResponse(),
    });
    await expect(
      rejectingClient.get("/timeout-cleanup", okSchema, {
        signal: fakeSignal,
        retry: "none",
      }),
    ).rejects.toMatchObject({
      code: "transient",
      message: "The request timed out. Please try again.",
    });
    expect(listeners.get("abort")?.size ?? 0).toBe(0);
  });

  it("applies bounded retries per timeout attempt and never retries unsafe mutations", async () => {
    let calls = 0;
    const getClient = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 10,
      retryDelayMs: 0,
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) return stalledBodyResponse();
        return jsonOk({ ok: true });
      },
    });
    await expect(getClient.get("/retry-timeout", okSchema)).resolves.toEqual({
      ok: true,
    });
    expect(calls).toBe(2);

    let timeoutCalls = 0;
    const alwaysTimeout = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () => {
        timeoutCalls += 1;
        return stalledBodyResponse();
      },
    });
    await expect(
      alwaysTimeout.get("/always-timeout", okSchema),
    ).rejects.toMatchObject({ code: "transient" });
    expect(timeoutCalls).toBe(2);

    let unsafeCalls = 0;
    const unsafeClient = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5,
      retryDelayMs: 0,
      fetchImpl: async () => {
        unsafeCalls += 1;
        return stalledBodyResponse();
      },
    });
    await expect(
      unsafeClient.request("/unsafe-timeout", {
        method: "POST",
        body: {},
        responseSchema: okSchema,
      }),
    ).rejects.toMatchObject({ code: "transient" });
    expect(unsafeCalls).toBe(1);
  });

  it("rejects promptly on caller cancellation even when fetch ignores AbortSignal", async () => {
    const controller = new AbortController();
    const gate = deferred<Response>();
    const client = new HttpClient({
      baseUrl: "https://synthetic.test/api/v1",
      timeoutMs: 5_000,
      retryDelayMs: 0,
      fetchImpl: async () => gate.promise,
    });
    const pending = client.get("/cancel-headers", okSchema, {
      signal: controller.signal,
      retry: "none",
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({
      code: "transient",
      message: "The request was cancelled.",
    });
    gate.resolve(jsonOk({ ok: true }));
  });

  it("invalidates a protected operation during response-body consumption", async () => {
    const f = createFixture();
    await f.runtime.signIn(AVERY);
    const bodyGate = deferred();
    const headersSent = deferred();
    const originalFetch = f.fetchImpl;
    const runtime = new ApiRuntime({
      apiBaseUrl: f.backend.baseUrl,
      retryDelayMs: 0,
      timeoutMs: 5_000,
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
        );
        if (
          url.pathname.endsWith("/profile") &&
          (init?.method ?? "GET").toUpperCase() === "GET" &&
          !url.pathname.endsWith("/profile/statistics")
        ) {
          const stream = new ReadableStream({
            async start(controller) {
              headersSent.resolve();
              await bodyGate.promise;
              controller.enqueue(
                new TextEncoder().encode(
                  JSON.stringify({
                    data: {
                      userId: TEST_IDS.regularUser,
                      email: "avery@symposium.test",
                      username: "avery",
                      bio: "Researcher bio",
                      avatarPath: null,
                      version: 1,
                      createdAt: TEST_NOW,
                      updatedAt: TEST_NOW,
                    },
                  }),
                ),
              );
              controller.close();
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        return originalFetch(input, init);
      }) as typeof fetch,
    });
    await runtime.signIn(AVERY);
    const pending = settle(runtime.createAccountService().getProfile());
    await headersSent.promise;
    await runtime.signOut();
    await runtime.signIn(ADMIN);
    bodyGate.resolve();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "forbidden" });
    expect(runtime.auth.getState()).toMatchObject({
      status: "authenticated",
      account: { userId: TEST_IDS.adminUser },
    });
  });
});
