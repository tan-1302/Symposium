/**
 * Authorized in-process HTTP test double for FE-12A verification.
 *
 * It simulates the accepted BE-02 ... BE-06 HTTP contracts on top of real
 * `Request`/`Response` objects passed through `HttpClient`'s fetch injection.
 * It enforces server-side session/admin rules, expected-version conflicts,
 * cursor pagination and write-only credential behavior. No browser storage or
 * production mocks are used by the runtime under test.
 */
import type { HttpMediaOptions } from "@/adapters/http/attachment-repository";

export const TEST_IDS = {
  regularUser: "11111111-1111-4111-8111-111111111111",
  adminUser: "22222222-2222-4222-8222-222222222222",
  regularWorkspace: "33333333-3333-4333-8333-333333333333",
  adminWorkspace: "44444444-4444-4444-8444-444444444444",
  observationOne: "55555555-5555-4555-8555-555555555551",
  observationTwo: "55555555-5555-4555-8555-555555555552",
  observationCreated: "55555555-5555-4555-8555-555555555553",
  connectionOne: "66666666-6666-4666-8666-666666666661",
  connectionCreated: "66666666-6666-4666-8666-666666666662",
  layout: "77777777-7777-4777-8777-777777777771",
  revision: "88888888-8888-4888-8888-888888888881",
  researchEntry: "99999999-9999-4999-8999-999999999991",
  researchEntryCreated: "99999999-9999-4999-8999-999999999992",
  note: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  noteCreated: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  checklist: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  checklistItem: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
  collection: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
  attachment: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
  source: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
  sourceLink: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2",
  activity: "ffffffff-ffff-4fff-8fff-fffffffffff1",
  policyGlobal: "12121212-1212-4121-8121-121212121211",
  policyExa: "12121212-1212-4121-8121-121212121212",
  audit: "13131313-1313-4131-8131-131313131311",
} as const;

export const TEST_NOW = "2026-12-24T10:00:00.000Z";

export const MINIMAL_RICH_DOC = {
  schemaVersion: 1 as const,
  doc: {
    type: "doc" as const,
    content: [
      {
        type: "paragraph" as const,
        content: [{ type: "text" as const, text: "Test content" }],
      },
    ],
  },
};

const EMPTY_BLOCKS = { schemaVersion: 1 as const, blocks: [] };

const REVEALED_STAGE2 = {
  schemaVersion: 1 as const,
  coreSolution: {
    schemaVersion: 1 as const,
    blocks: [
      {
        type: "paragraph" as const,
        inlines: [
          {
            type: "text" as const,
            text: "STAGE2_REVEAL_CANARY: durable Stage 2 content revealed only after authorization.",
          },
        ],
      },
    ],
  },
  mechanism: EMPTY_BLOCKS,
  timeline: [],
  originalBreakthrough: null,
  intermediateWorkarounds: [],
  modernDevelopments: [],
  limitations: [],
  crossDimensionalFraming: [],
  claims: [],
  sourceIds: [],
};

interface TestGenerationJob {
  id: string;
  workspaceId: string;
  userId: string;
  idempotencyKey: string;
  operation: "observation" | "connection" | "refresh";
  target: { type: "observation" | "connection"; id: string } | null;
  result: { type: "observation" | "connection"; id: string } | null;
  state: "queued" | "generating" | "retry_wait" | "succeeded" | "failed" | "cancelled";
  safeErrorCode: string | null;
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function encodeCursor(offset: number): string {
  return `cursor-${offset}`;
}

function decodeCursor(cursor: string | null): number {
  if (!cursor) return 0;
  const match = /^cursor-(\d+)$/.exec(cursor);
  return match ? Number(match[1]) : 0;
}

function paginate<T>(
  items: readonly T[],
  limit: number,
  cursor: string | null,
): { items: T[]; nextCursor: string | null } {
  const offset = decodeCursor(cursor);
  const page = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? encodeCursor(offset + limit) : null;
  return { items: page, nextCursor: next };
}

export interface RecordedRequest {
  readonly kind: "api" | "storage";
  readonly method: string;
  readonly path: string;
  readonly url: string;
  readonly search: URLSearchParams;
  readonly headers: Record<string, string>;
  readonly body: unknown;
  readonly credentials: string | undefined;
}

interface RecordedResponse {
  readonly kind: "api" | "storage";
  readonly status: number;
  readonly bodyText: string;
  readonly url: string;
}

interface TestUser {
  userId: string;
  workspaceId: string;
  workspaceName: string;
  email: string;
  password: string;
  username: string;
  bio: string;
  avatarPath: string | null;
  profileVersion: number;
  isAdmin: boolean;
  createdAt: string;
  settings: {
    schemaVersion: 1;
    appearance: { theme: "obsidian" | "pearl" | "sand" };
    locale: string;
    generation: {
      defaultProviderMode: "byok" | "sponsored";
      language: string | null;
    };
    notifications: {
      productUpdates: boolean;
      researchComplete: boolean;
      weeklyDigest: boolean;
    };
  };
  settingsVersion: number;
}

interface TestGrant {
  userId: string;
  provider: "exa" | "groq";
  active: boolean;
  dailyUnits: number | null;
  monthlyUnits: number | null;
  concurrencyLimit: number | null;
  version: number;
  updatedAt: string;
}

interface TestPolicyRow {
  id: string;
  userId: string | null;
  provider: "exa" | "groq" | null;
  dailyUnits: number;
  monthlyUnits: number;
  concurrencyLimit: number;
  enabled: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface TestAttachment {
  id: string;
  parent: { type: string; id: string };
  filename: string;
  mime: "image/png";
  bytes: number;
  state: "pending" | "ready" | "deleting" | "failed";
  createdAt: string;
  updatedAt: string;
  uploaded: boolean;
}

interface TestNote {
  id: string;
  title: string;
  content: typeof MINIMAL_RICH_DOC;
  tags: string[];
  status: "active" | "archived";
  version: number;
  entities: { type: "observation" | "connection"; id: string }[];
  createdAt: string;
  updatedAt: string;
}

interface TestChecklist {
  id: string;
  title: string;
  description: string;
  status: "active" | "archived";
  version: number;
  createdAt: string;
  updatedAt: string;
  items: {
    id: string;
    checklistId: string;
    title: string;
    description: string;
    status: "todo" | "in_progress" | "done";
    priority: "low" | "normal" | "high";
    dueAt: string | null;
    sortOrder: number;
    completedAt: string | null;
    archivedAt: string | null;
    version: number;
    entities: { type: "observation" | "connection"; id: string }[];
    createdAt: string;
    updatedAt: string;
  }[];
}

interface TestCollection {
  id: string;
  name: string;
  description: string;
  status: "active" | "archived";
  version: number;
  createdAt: string;
  updatedAt: string;
  members: {
    type: "observation" | "connection";
    id: string;
  }[];
}

interface TestCredential {
  maskedSuffix: string;
  updatedAt: string;
}

export class HttpTestBackend implements HttpMediaOptions {
  readonly baseUrl = "https://api.symposium.test/api/v1";
  readonly fetchImpl: typeof fetch = (input, init) => this.handleFetch(input, init);
  readonly requests: RecordedRequest[] = [];
  readonly responses: RecordedResponse[] = [];

  includeDatasetRevision = false;
  datasetRevision = 7;
  activeUserId: string | null = null;
  accessExpired = false;
  readonly registeredEmails: string[] = [];
  readonly passwordResetEmails: string[] = [];
  readonly idempotency = new Map<string, unknown>();

  readonly users = new Map<string, TestUser>();
  readonly credentials = new Map<string, Map<"exa" | "groq", TestCredential>>();
  readonly grants = new Map<string, TestGrant>();
  readonly policies: TestPolicyRow[] = [];
  readonly adminCredentials = new Map<
    "exa" | "groq",
    { maskedSuffix: string; updatedAt: string; version: number }
  >();
  adminSettingsVersion = 3;
  adminProviders = {
    exa: { enabled: true, sponsoredEnabled: true },
    groq: { enabled: true, sponsoredEnabled: true },
  };

  observation = this.baseObservation(TEST_IDS.observationOne, "Observation one");
  observationTwo = this.baseObservation(TEST_IDS.observationTwo, "Observation two");
  connection = this.baseConnection();
  layout = this.baseLayout("canvas");
  revealed = false;
  readonly generationJobs = new Map<string, TestGenerationJob>();
  private generationJobSequence = 0;
  generationCacheTarget: { type: "observation" | "connection"; id: string } | null =
    null;

  researchEntries = [
    {
      id: TEST_IDS.researchEntry,
      entityRef: { type: "observation", id: TEST_IDS.observationOne },
      type: "hypothesis",
      content: MINIMAL_RICH_DOC,
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      title: "Seeded hypothesis",
    },
  ];
  notes: TestNote[] = [
    {
      id: TEST_IDS.note,
      title: "Seeded note",
      content: MINIMAL_RICH_DOC,
      tags: ["seed"],
      status: "active",
      version: 1,
      entities: [{ type: "observation", id: TEST_IDS.observationOne }],
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    },
  ];
  checklists: TestChecklist[] = [
    {
      id: TEST_IDS.checklist,
      title: "Seeded checklist",
      description: "Checklist description",
      status: "active",
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      items: [
        {
          id: TEST_IDS.checklistItem,
          checklistId: TEST_IDS.checklist,
          title: "Seeded task",
          description: "",
          status: "todo",
          priority: "normal",
          dueAt: null,
          sortOrder: 0,
          completedAt: null,
          archivedAt: null,
          version: 1,
          entities: [],
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
      ],
    },
  ];
  collections: TestCollection[] = [
    {
      id: TEST_IDS.collection,
      name: "Seeded collection",
      description: "Collection description",
      status: "active",
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      members: [],
    },
  ];
  attachments: TestAttachment[] = [];
  sources = new Map<string, Record<string, unknown>>();
  sourceLinks = new Map<string, Record<string, unknown>>();

  constructor() {
    this.users.set("avery@symposium.test", {
      userId: TEST_IDS.regularUser,
      workspaceId: TEST_IDS.regularWorkspace,
      workspaceName: "Avery's workspace",
      email: "avery@symposium.test",
      password: "Password1234",
      username: "avery",
      bio: "Researcher bio",
      avatarPath: null,
      profileVersion: 1,
      isAdmin: false,
      createdAt: TEST_NOW,
      settingsVersion: 2,
      settings: {
        schemaVersion: 1,
        appearance: { theme: "obsidian" },
        locale: "en",
        generation: { defaultProviderMode: "byok", language: null },
        notifications: {
          productUpdates: false,
          researchComplete: false,
          weeklyDigest: false,
        },
      },
    });
    this.users.set("admin@symposium.test", {
      userId: TEST_IDS.adminUser,
      workspaceId: TEST_IDS.adminWorkspace,
      workspaceName: "Admin workspace",
      email: "admin@symposium.test",
      password: "Password1234",
      username: "admin",
      bio: "Administrator bio",
      avatarPath: null,
      profileVersion: 1,
      isAdmin: true,
      createdAt: TEST_NOW,
      settingsVersion: 1,
      settings: {
        schemaVersion: 1,
        appearance: { theme: "obsidian" },
        locale: "en",
        generation: { defaultProviderMode: "sponsored", language: null },
        notifications: {
          productUpdates: true,
          researchComplete: true,
          weeklyDigest: true,
        },
      },
    });
    this.credentials.set(TEST_IDS.regularUser, new Map());
    this.credentials.set(TEST_IDS.adminUser, new Map());
    this.policies.push(
      {
        id: TEST_IDS.policyGlobal,
        userId: null,
        provider: null,
        dailyUnits: 100,
        monthlyUnits: 2000,
        concurrencyLimit: 2,
        enabled: true,
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      },
      {
        id: TEST_IDS.policyExa,
        userId: null,
        provider: "exa",
        dailyUnits: 60,
        monthlyUnits: 1500,
        concurrencyLimit: 2,
        enabled: true,
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      },
    );
  }

  private baseObservation(id: string, title: string) {
    return {
      id,
      kind: "observation" as const,
      origin: "manual" as const,
      title,
      safeSummary: "",
      dimension: null,
      tags: [],
      status: "ready" as const,
      activeRevisionId: null,
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
  }

  private baseConnection() {
    return {
      id: TEST_IDS.connectionOne,
      kind: "connection" as const,
      title: "Connection one",
      safeSummary: "",
      memberIds: [TEST_IDS.observationOne, TEST_IDS.observationTwo],
      status: "ready" as const,
      activeRevisionId: null,
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
  }

  private baseLayout(viewKey: "canvas" | "focus" | "cluster" | "sphere") {
    return {
      id: TEST_IDS.layout,
      viewKey,
      positions: {
        [TEST_IDS.observationOne]: { x: 10, y: 20 },
        [TEST_IDS.observationTwo]: { x: 30, y: 40 },
      },
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
      updatedAt: TEST_NOW,
    };
  }

  private baseRevisionSummary() {
    return {
      id: TEST_IDS.revision,
      revisionNo: 1,
      schemaVersion: 1,
      createdAt: TEST_NOW,
      stage1Available: false,
      stage2State: "locked" as const,
    };
  }

  private baseLearning() {    return {
      revisionId: TEST_IDS.revision,
      stage1: null,
      stage2: this.revealed
        ? {
            state: "revealed" as const,
            revisionId: TEST_IDS.revision,
            content: REVEALED_STAGE2,
          }
        : { state: "locked" as const, revisionId: TEST_IDS.revision },
      sources: [],
    };
  }

  private generationJobDto(job: TestGenerationJob) {
    const retryable =
      job.state === "queued" ||
      job.state === "generating" ||
      job.state === "retry_wait" ||
      ((job.state === "failed" || job.state === "cancelled") &&
        job.attempt < job.maxAttempts);
    return {
      id: job.id,
      state: job.state,
      operation: job.operation,
      target: job.target,
      result: job.result,
      safeErrorCode: job.safeErrorCode,
      retryable,
      updatedAt: job.updatedAt,
      createdAt: job.createdAt,
      attempt: job.attempt,
      maxAttempts: job.maxAttempts,
      cacheHit: false,
    };
  }

  private nextGenerationJobId(): string {
    this.generationJobSequence += 1;
    return `20000000-0000-4000-8000-${String(this.generationJobSequence).padStart(12, "0")}`;
  }

  private activeUser(): TestUser | null {
    if (!this.activeUserId) return null;
    for (const user of this.users.values()) {
      if (user.userId === this.activeUserId) return user;
    }
    return null;
  }

  private sessionContext(user: TestUser) {
    return {
      session: {
        userId: user.userId,
        workspaceId: user.workspaceId,
        role: "owner" as const,
        displayName: user.username,
        workspaceName: user.workspaceName,
      },
      profile: {
        userId: user.userId,
        email: user.email,
        username: user.username,
        bio: user.bio,
        avatarPath: user.avatarPath,
        version: user.profileVersion,
        createdAt: user.createdAt,
        updatedAt: TEST_NOW,
      },
    };
  }

  private credentialSuffix(apiKey: string): string {
    return `…${apiKey.slice(-4)}`;
  }

  private effectivePolicy(userId: string, provider: "exa" | "groq"): TestPolicyRow | null {
    return (
      this.policies.find((row) => row.userId === userId && row.provider === provider) ??
      this.policies.find((row) => row.userId === userId && row.provider === null) ??
      this.policies.find((row) => row.userId === null && row.provider === provider) ??
      this.policies.find((row) => row.userId === null && row.provider === null) ??
      null
    );
  }

  private availability(user: TestUser, provider: "exa" | "groq") {
    const providerState = this.adminProviders[provider];
    const policy = this.effectivePolicy(user.userId, provider);
    const personal = this.credentials.get(user.userId)?.get(provider) ?? null;
    const grant = this.grants.get(`${user.userId}:${provider}`);
    const adminCredential = this.adminCredentials.get(provider);

    if (!providerState.enabled) {
      return { provider, available: false, source: null, reason: "provider_disabled" };
    }
    if (!policy || !policy.enabled) {
      return { provider, available: false, source: null, reason: "usage_policy_disabled" };
    }
    if (personal) {
      return { provider, available: true, source: "personal", reason: null };
    }
    if (!grant || !grant.active) {
      return {
        provider,
        available: false,
        source: null,
        reason: "sponsorship_not_active",
      };
    }
    if (!providerState.sponsoredEnabled) {
      return { provider, available: false, source: null, reason: "sponsored_disabled" };
    }
    if (!adminCredential) {
      return {
        provider,
        available: false,
        source: null,
        reason: "sponsored_credential_unavailable",
      };
    }
    return { provider, available: true, source: "sponsored", reason: null };
  }

  revokeSession(): void {
    this.activeUserId = null;
  }

  expireAccessToken(): void {
    this.accessExpired = true;
  }

  private json(
    status: number,
    body: unknown,
    url = "",
    kind: "api" | "storage" = "api",
  ): Response {
    const bodyText = JSON.stringify(body);
    this.responses.push({ kind, status, bodyText, url });
    return new Response(bodyText, {
      status,
      headers: { "content-type": "application/json" },
    });
  }

  private data(status: number, data: unknown): Response {
    return this.json(status, { data });
  }

  private error(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ): Response {
    return this.json(status, {
      error: { code, message, ...(fieldErrors ? { fieldErrors } : {}) },
    });
  }

  private unauthorized(): Response {
    return this.error(401, "unauthenticated", "Authentication is required.");
  }

  private conflict(): Response {
    return this.error(
      409,
      "conflict",
      "The record changed since it was loaded. Reload and try again.",
    );
  }

  private parseBody(init: RequestInit): Record<string, unknown> {
    if (typeof init.body !== "string") return {};
    if (!init.body) return {};
    return JSON.parse(init.body) as Record<string, unknown>;
  }

  private async handleFetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
  ): Promise<Response> {
    const urlString =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(urlString);
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers);
    const headerRecord: Record<string, string> = {};
    headers.forEach((value, key) => {
      headerRecord[key.toLowerCase()] = value;
    });

    if (url.hostname === "storage.test") {
      const body = init.body instanceof Blob ? init.body : undefined;
      this.requests.push({
        kind: "storage",
        method,
        path: url.pathname,
        url: urlString,
        search: url.searchParams,
        headers: headerRecord,
        body: body ? { size: body.size, type: body.type } : undefined,
        credentials: init.credentials,
      });
      return this.handleStorage(method, url, body);
    }

    if (init.credentials !== "same-origin") {
      throw new Error("API requests must use credentials: same-origin");
    }

    const raw =
      typeof init.body === "string" && init.body.length > 0
        ? (JSON.parse(init.body) as unknown)
        : undefined;
    const path = url.pathname.replace(/^\/api\/v1/, "");
    this.requests.push({
      kind: "api",
      method,
      path,
      url: urlString,
      search: url.searchParams,
      headers: headerRecord,
      body: raw,
      credentials: init.credentials,
    });

    const segments = path.split("/").filter(Boolean);
    const body = this.parseBody(init);

    /* --------------------------- BE-02 auth --------------------------- */
    if (method === "POST" && path === "/auth/login") {
      const user = this.users.get(String(body.email ?? "").toLowerCase());
      if (!user || user.password !== body.password) {
        return this.error(401, "unauthenticated", "Invalid email or password.");
      }
      this.activeUserId = user.userId;
      this.accessExpired = false;
      return this.data(200, this.sessionContext(user));
    }
    if (method === "POST" && path === "/auth/register") {
      const email = String(body.email ?? "").toLowerCase();
      if (!this.registeredEmails.includes(email)) this.registeredEmails.push(email);
      return this.data(202, { status: "verification_required" });
    }
    if (method === "POST" && path === "/auth/verify-email") {
      const user = this.users.get(String(body.email ?? "").toLowerCase());
      if (!user || body.token !== "123456") {
        return this.error(422, "validation", "Verification code is invalid.");
      }
      this.activeUserId = user.userId;
      this.accessExpired = false;
      return this.data(200, this.sessionContext(user));
    }
    if (method === "POST" && path === "/auth/resend-verification") {
      return this.data(202, { status: "accepted" });
    }
    if (method === "POST" && path === "/auth/password-reset") {
      this.passwordResetEmails.push(String(body.email ?? "").toLowerCase());
      return this.data(202, { status: "accepted" });
    }
    if (method === "POST" && path === "/auth/refresh") {
      const user = this.activeUser();
      if (!user) return this.unauthorized();
      this.accessExpired = false;
      return this.data(200, this.sessionContext(user));
    }
    if (method === "GET" && path === "/auth/session") {
      const user = this.activeUser();
      if (!user || this.accessExpired) return this.unauthorized();
      return this.data(200, this.sessionContext(user));
    }
    if (method === "POST" && path === "/auth/logout") {
      this.activeUserId = null;
      this.accessExpired = false;
      return this.data(200, { signedOut: true });
    }

    const user = this.activeUser();
    const isPublicAuth = path.startsWith("/auth/");
    if (!user && !isPublicAuth) return this.unauthorized();
    if (user && this.accessExpired && !isPublicAuth) return this.unauthorized();

    if (method === "POST" && path === "/auth/password-update") {
      if (!user) return this.unauthorized();
      user.password = String(body.password);
      return this.data(200, { updated: true });
    }

    if (path.startsWith("/admin/")) {
      if (!user) return this.unauthorized();
      if (!user.isAdmin) {
        return this.error(403, "forbidden", "Administrator access is required.");
      }
      return this.handleAdmin(method, segments, body, user, url);
    }

    if (!user) return this.unauthorized();

    /* --------------------------- Account --------------------------- */
    if (method === "GET" && path === "/profile") {
      return this.data(200, this.sessionContext(user).profile);
    }
    if (method === "PATCH" && path === "/profile") {
      if (body.expectedVersion !== user.profileVersion) return this.conflict();
      if (typeof body.username === "string") user.username = body.username;
      if (typeof body.bio === "string") user.bio = body.bio;
      if ("avatarPath" in body) {
        user.avatarPath = body.avatarPath as string | null;
      }
      user.profileVersion += 1;
      return this.data(200, this.sessionContext(user).profile);
    }
    if (method === "GET" && path === "/profile/statistics") {
      return this.data(200, {
        observations: {
          total: 4,
          active: 3,
          archived: 1,
          formal: 2,
          selfObservations: 1,
        },
        connections: {
          total: 3,
          active: 2,
          archived: 1,
          structured: 1,
          selfStrings: 1,
        },
        researchEntries: 1,
        notes: { total: 2, active: 1, archived: 1 },
        checklists: { total: 2, active: 1, archived: 1 },
        collections: { total: 2, active: 1, archived: 1 },
        sources: 1,
        attachments: 1,
        activity: { total: 2, lastActivityAt: TEST_NOW },
        generatedAt: TEST_NOW,
      });
    }
    if (method === "GET" && path === "/settings") {
      return this.data(200, {
        version: user.settingsVersion,
        settings: user.settings,
        updatedAt: TEST_NOW,
      });
    }
    if (method === "PATCH" && path === "/settings") {
      if (body.expectedVersion !== user.settingsVersion) return this.conflict();
      if (typeof body.locale === "string") user.settings.locale = body.locale;
      if (body.generation && typeof body.generation === "object") {
        const gen = body.generation as { defaultProviderMode?: "byok" | "sponsored" };
        if (gen.defaultProviderMode) {
          user.settings.generation.defaultProviderMode = gen.defaultProviderMode;
        }
      }
      if (body.notifications && typeof body.notifications === "object") {
        const notifications = body.notifications as { weeklyDigest?: boolean };
        if (typeof notifications.weeklyDigest === "boolean") {
          user.settings.notifications.weeklyDigest = notifications.weeklyDigest;
        }
      }
      if (body.appearance && typeof body.appearance === "object") {
        const appearance = body.appearance as { theme?: "obsidian" | "pearl" | "sand" };
        if (appearance.theme) user.settings.appearance.theme = appearance.theme;
      }
      user.settingsVersion += 1;
      return this.data(200, {
        version: user.settingsVersion,
        settings: user.settings,
        updatedAt: TEST_NOW,
      });
    }
    if (method === "GET" && path === "/credentials") {
      const map = this.credentials.get(user.userId) ?? new Map();
      const items = (["exa", "groq"] as const).map((provider) => {
        const credential = map.get(provider);
        return {
          provider,
          configured: Boolean(credential),
          maskedSuffix: credential?.maskedSuffix ?? null,
          updatedAt: credential?.updatedAt ?? null,
        };
      });
      return this.data(200, { items, total: items.length });
    }
    if (method === "GET" && path === "/credentials/availability") {
      const items = (["exa", "groq"] as const).map((provider) =>
        this.availability(user, provider),
      );
      return this.data(200, { items, total: items.length });
    }
    if (
      method === "PUT" &&
      /^\/credentials\/(exa|groq)$/.test(path)
    ) {
      const provider = segments[1] as "exa" | "groq";
      const apiKey = String(body.apiKey ?? "");
      if (apiKey.length < 8 || apiKey.length > 512) {
        return this.error(422, "validation", "Credential format is invalid.", {
          apiKey: ["Credential must be between 8 and 512 characters."],
        });
      }
      const map = this.credentials.get(user.userId) ?? new Map();
      const saved = {
        maskedSuffix: this.credentialSuffix(apiKey),
        updatedAt: TEST_NOW,
      };
      map.set(provider, saved);
      this.credentials.set(user.userId, map);
      return this.data(200, {
        provider,
        configured: true,
        maskedSuffix: saved.maskedSuffix,
        updatedAt: saved.updatedAt,
      });
    }
    if (method === "DELETE" && /^\/credentials\/(exa|groq)$/.test(path)) {
      const provider = segments[1] as "exa" | "groq";
      this.credentials.get(user.userId)?.delete(provider);
      return this.data(200, {
        provider,
        configured: false,
        maskedSuffix: null,
        updatedAt: null,
      });
    }
    if (
      method === "POST" &&
      /^\/credentials\/(exa|groq)\/test$/.test(path)
    ) {
      const provider = segments[1] as "exa" | "groq";
      const stored = Boolean(this.credentials.get(user.userId)?.get(provider));
      return this.data(200, {
        provider,
        formatValid: true,
        stored,
        connectivityTested: false,
      });
    }
    if (method === "GET" && path === "/usage") {
      const grants = (["exa", "groq"] as const)
        .map((provider) => this.grants.get(`${user.userId}:${provider}`))
        .filter((grant): grant is TestGrant => Boolean(grant && grant.active));
      const map = this.credentials.get(user.userId) ?? new Map();
      return this.data(200, {
        liveUsageAvailable: false,
        period: "utc_day",
        limits: (["exa", "groq"] as const).map((provider) => {
          const row = this.effectivePolicy(user.userId, provider);
          return {
            provider,
            dailyUnits: row?.dailyUnits ?? 0,
            monthlyUnits: row?.monthlyUnits ?? 0,
            concurrencyLimit: row?.concurrencyLimit ?? 0,
            enabled: row?.enabled ?? false,
          };
        }),
        personalCredentials: (["exa", "groq"] as const).map((provider) => ({
          provider,
          configured: map.has(provider),
          updatedAt: map.get(provider)?.updatedAt ?? null,
        })),
        sponsoredGrants: grants.map((grant) => ({
          provider: grant.provider,
          active: grant.active,
          dailyUnits: grant.dailyUnits,
          monthlyUnits: grant.monthlyUnits,
          concurrencyLimit: grant.concurrencyLimit,
        })),
      });
    }
    if (method === "GET" && path === "/sponsorship") {
      const grants = (["exa", "groq"] as const)
        .map((provider) => this.grants.get(`${user.userId}:${provider}`))
        .filter((grant): grant is TestGrant => Boolean(grant));
      return this.data(200, {
        eligible: true,
        grants: grants.map((grant) => ({
          provider: grant.provider,
          active: grant.active,
          dailyUnits: grant.dailyUnits,
          monthlyUnits: grant.monthlyUnits,
          concurrencyLimit: grant.concurrencyLimit,
          updatedAt: grant.updatedAt,
        })),
        providers: (["exa", "groq"] as const).map((provider) => ({
          provider,
          sponsoredEligible: true,
          reason: null,
        })),
      });
    }

    /* --------------------------- Graph --------------------------- */
    if (method === "GET" && path === "/graph") {
      const view = (url.searchParams.get("view") ?? "canvas") as
        | "canvas"
        | "focus"
        | "cluster"
        | "sphere";
      this.layout = this.baseLayout(view);
      return this.data(200, {
        nodes: [
          {
            id: this.observation.id,
            kind: this.observation.kind,
            origin: this.observation.origin,
            title: this.observation.title,
            safeSummary: this.observation.safeSummary,
            dimension: this.observation.dimension,
            tags: this.observation.tags,
            linkCount: 1,
            status: this.observation.status,
          },
          {
            id: this.observationTwo.id,
            kind: this.observationTwo.kind,
            origin: this.observationTwo.origin,
            title: this.observationTwo.title,
            safeSummary: this.observationTwo.safeSummary,
            dimension: this.observationTwo.dimension,
            tags: this.observationTwo.tags,
            linkCount: 1,
            status: this.observationTwo.status,
          },
        ],
        relationships: [
          {
            id: this.connection.id,
            kind: this.connection.kind,
            title: this.connection.title,
            safeSummary: this.connection.safeSummary,
            memberIds: this.connection.memberIds,
            status: this.connection.status,
          },
        ],
        layout: this.layout,
        counts: { nodes: 2, relationships: 1 },
        nextCursor: null,
      });
    }
    if (method === "GET" && path === "/graph/search") {
      return this.data(200, [
        {
          type: "node",
          id: TEST_IDS.observationOne,
          kind: "observation",
          title: this.observation.title,
          safeSummary: "",
          dimension: null,
          tags: [],
          matchedFields: ["title"],
        },
      ]);
    }
    if (method === "GET" && path === `/graph/observations/${TEST_IDS.observationOne}`) {
      return this.data(200, this.observation);
    }
    if (method === "GET" && path === `/graph/observations/${TEST_IDS.observationTwo}`) {
      return this.data(200, this.observationTwo);
    }
    if (method === "PATCH" && path === `/graph/observations/${TEST_IDS.observationOne}`) {
      if (body.expectedVersion !== this.observation.version) return this.conflict();
      this.observation = {
        ...this.observation,
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.safeSummary === "string"
          ? { safeSummary: body.safeSummary }
          : {}),
        version: this.observation.version + 1,
        updatedAt: TEST_NOW,
      };
      return this.data(200, this.observation);
    }
    if (method === "POST" && path === "/graph/observations") {
      const key = headerRecord["idempotency-key"];
      if (!key) return this.error(400, "invalid_request", "Idempotency-Key is required.");
      const cacheKey = `obs:${key}`;
      if (this.idempotency.has(cacheKey)) return this.data(201, this.idempotency.get(cacheKey));
      const created = {
        ...this.baseObservation(
          TEST_IDS.observationCreated,
          typeof body.title === "string" ? body.title : "Created observation",
        ),
      };
      this.idempotency.set(cacheKey, created);
      return this.data(201, created);
    }
    if (method === "GET" && path === `/graph/connections/${TEST_IDS.connectionOne}`) {
      return this.data(200, this.connection);
    }
    if (method === "POST" && path === "/graph/connections") {
      const key = headerRecord["idempotency-key"];
      if (!key) return this.error(400, "invalid_request", "Idempotency-Key is required.");
      const cacheKey = `conn:${key}`;
      if (this.idempotency.has(cacheKey)) return this.data(201, this.idempotency.get(cacheKey));
      const created = {
        ...this.baseConnection(),
        id: TEST_IDS.connectionCreated,
        title: typeof body.title === "string" ? body.title : "Created connection",
        memberIds: body.memberIds,
      };
      this.idempotency.set(cacheKey, created);
      return this.data(201, created);
    }
    if (
      method === "PATCH" &&
      path === `/graph/connections/${TEST_IDS.connectionOne}`
    ) {
      if (body.expectedVersion !== this.connection.version) return this.conflict();
      this.connection = {
        ...this.connection,
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        version: this.connection.version + 1,
        updatedAt: TEST_NOW,
      };
      return this.data(200, this.connection);
    }
    if (
      method === "GET" &&
      /^\/graph\/(observations|connections)\/[^/]+\/archive-preview$/.test(path)
    ) {
      const entityType = segments[1] === "observations" ? "observation" : "connection";
      return this.data(200, {
        entityType,
        entityId: segments[2],
        version: 1,
        affectedRelationships: [],
        counts: {
          affectedRelationships: 0,
          preservedResearchEntries: 0,
          preservedRevisions: 0,
          preservedSourceLinks: 0,
          preservedLayoutPositions: 0,
        },
      });
    }
    if (
      method === "POST" &&
      /^\/graph\/(observations|connections)\/[^/]+\/archive$/.test(path)
    ) {
      const entityType = segments[1] === "observations" ? "observation" : "connection";
      if (body.expectedVersion !== 1) return this.conflict();
      return this.data(200, {
        entityType,
        entityId: segments[2],
        version: 2,
        archivedRelationshipIds: [],
      });
    }
    if (method === "GET" && /^\/graph\/layouts\/[a-z]+$/.test(path)) {
      const viewKey = segments[2] as "canvas" | "focus" | "cluster" | "sphere";
      this.layout = this.baseLayout(viewKey);
      return this.data(200, this.layout);
    }
    if (method === "PATCH" && /^\/graph\/layouts\/[a-z]+$/.test(path)) {
      if (body.expectedVersion !== this.layout.version) return this.conflict();
      this.layout = {
        ...this.layout,
        version: this.layout.version + 1,
        updatedAt: TEST_NOW,
      };
      return this.data(200, this.layout);
    }

    /* --------------------------- Learning / research --------------------------- */
    if (method === "GET" && /^\/learning\/(observation|connection)\/[^/]+$/.test(path)) {
      return this.data(200, this.baseLearning());
    }
    if (method === "GET" && /^\/learning\/[^/]+\/[^/]+\/revisions$/.test(path)) {
      return this.data(200, [this.baseRevisionSummary()]);
    }
    if (
      method === "GET" &&
      /^\/learning\/[^/]+\/[^/]+\/revisions\/[^/]+$/.test(path)
    ) {
      return this.data(200, this.baseLearning());
    }
    if (method === "POST" && /^\/learning\/[^/]+\/[^/]+\/reveal$/.test(path)) {
      if (body.revisionId !== TEST_IDS.revision) {
        return this.error(404, "not_found", "Revision not found.");
      }
      this.revealed = true;
      return this.data(200, this.baseLearning());
    }

    /* --------------------------- AI availability / generation jobs --------------------------- */
    if (method === "GET" && path === "/ai/availability") {
      const map = this.credentials.get(user.userId) ?? new Map();
      const providers = (["exa", "groq"] as const).map((provider) => {
        const item = this.availability(user, provider);
        const personalConfigured = map.has(provider);
        const generationAvailable =
          item.available && item.source === "personal";
        const generationReason = generationAvailable
          ? null
          : item.available && item.source === "sponsored"
            ? "sponsored_generation_unavailable"
            : (item.reason ?? "personal_credential_unavailable");
        return {
          ...item,
          generationAvailable,
          generationReason,
          personalConfigured,
        };
      });
      return this.data(200, {
        providers,
        defaultProvider: "groq",
        defaultModel: "openai/gpt-oss-120b",
        supportedModels: [
          "openai/gpt-oss-120b",
          "openai/gpt-oss-20b",
          "llama-3.3-70b-versatile",
        ],
        exaRequired: false,
        usage: {
          liveUsageAvailable: false,
          period: "utc_day",
          limits: (["exa", "groq"] as const).map((provider) => {
            const row = this.effectivePolicy(user.userId, provider);
            return {
              provider,
              dailyUnits: row?.dailyUnits ?? 0,
              monthlyUnits: row?.monthlyUnits ?? 0,
              concurrencyLimit: row?.concurrencyLimit ?? 0,
              enabled: row?.enabled ?? false,
            };
          }),
        },
        worker: {
          observable: false,
          note: "Durable generation workers run separately; worker health is not exposed by the HTTP API.",
        },
      });
    }
    if (method === "GET" && path === "/generation-jobs") {
      const targetType = url.searchParams.get("targetType");
      const targetId = url.searchParams.get("targetId");
      const limit = Number(url.searchParams.get("limit") ?? "20");
      const jobs = [...this.generationJobs.values()]
        .filter((job) => job.workspaceId === user.workspaceId)
        .filter(
          (job) =>
            !targetType ||
            (job.target?.type === targetType && job.target?.id === targetId),
        )
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .slice(0, Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20)
        .map((job) => this.generationJobDto(job));
      return this.data(200, jobs);
    }
    if (method === "POST" && path === "/generation-jobs") {
      const key = headerRecord["idempotency-key"];
      if (!key) {
        return this.error(400, "invalid_request", "Idempotency-Key is required.");
      }
      const operation = String(body.operation ?? "");
      if (!["observation", "connection", "refresh"].includes(operation)) {
        return this.error(
          501,
          "unsupported",
          "This generation operation is not supported by the durable worker yet.",
        );
      }
      if (body.providerMode === "sponsored") {
        return this.error(
          501,
          "unsupported",
          "Sponsored generation is not available yet. Configure a personal Groq credential and use BYOK.",
        );
      }
      if (typeof body.prompt !== "string" || body.prompt.trim().length === 0) {
        return this.error(422, "validation", "A research topic is required.");
      }
      const targetType = body.targetEntityType;
      const targetId = body.targetEntityId;
      const validTarget =
        (targetType === "observation" &&
          (targetId === TEST_IDS.observationOne ||
            targetId === TEST_IDS.observationTwo)) ||
        (targetType === "connection" && targetId === TEST_IDS.connectionOne);
      if (!validTarget) {
        return this.error(404, "not_found", "Generation target was not found.");
      }
      const existing = [...this.generationJobs.values()].find(
        (job) =>
          job.workspaceId === user.workspaceId &&
          job.userId === user.userId &&
          job.idempotencyKey === key,
      );
      if (existing) {
        return this.data(202, this.generationJobDto(existing));
      }
      const target = {
        type: targetType as "observation" | "connection",
        id: String(targetId),
      };
      if (operation !== "refresh" && this.generationCacheTarget) {
        const cachedJob: TestGenerationJob = {
          id: this.nextGenerationJobId(),
          workspaceId: user.workspaceId,
          userId: user.userId,
          idempotencyKey: key,
          operation: operation as TestGenerationJob["operation"],
          target,
          result: target,
          state: "succeeded",
          safeErrorCode: null,
          attempt: 1,
          maxAttempts: 1,
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        };
        this.generationJobs.set(cachedJob.id, cachedJob);
        return this.data(202, {
          ...this.generationJobDto(cachedJob),
          cacheHit: true,
        });
      }
      const job: TestGenerationJob = {
        id: this.nextGenerationJobId(),
        workspaceId: user.workspaceId,
        userId: user.userId,
        idempotencyKey: key,
        operation: operation as TestGenerationJob["operation"],
        target,
        result: null,
        state: "queued",
        safeErrorCode: null,
        attempt: 1,
        maxAttempts:
          typeof body.maxAttempts === "number" ? body.maxAttempts : 3,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      };
      this.generationJobs.set(job.id, job);
      return this.data(202, this.generationJobDto(job));
    }
    if (method === "GET" && /^\/generation-jobs\/[^/]+$/.test(path)) {
      const job = this.generationJobs.get(segments[1] ?? "");
      if (!job || job.workspaceId !== user.workspaceId) {
        return this.error(404, "not_found", "Generation job not found.");
      }
      return this.data(200, this.generationJobDto(job));
    }
    if (method === "POST" && /^\/generation-jobs\/[^/]+\/cancel$/.test(path)) {
      const job = this.generationJobs.get(segments[1] ?? "");
      if (!job || job.workspaceId !== user.workspaceId) {
        return this.error(404, "not_found", "Generation job not found.");
      }
      if (["succeeded", "failed", "cancelled"].includes(job.state)) {
        return this.error(
          404,
          "not_found",
          "Job not found or already in a terminal state.",
        );
      }
      job.state = "cancelled";
      job.updatedAt = TEST_NOW;
      return this.data(200, this.generationJobDto(job));
    }
    if (method === "POST" && /^\/generation-jobs\/[^/]+\/retry$/.test(path)) {
      const job = this.generationJobs.get(segments[1] ?? "");
      if (!job || job.workspaceId !== user.workspaceId) {
        return this.error(404, "not_found", "Generation job not found.");
      }
      if (job.state !== "failed" && job.state !== "cancelled") {
        return this.error(
          409,
          "conflict",
          "This job cannot be retried in its current state.",
        );
      }
      if (job.attempt >= job.maxAttempts) {
        return this.error(
          409,
          "conflict",
          "Retry attempts are exhausted for this job.",
        );
      }
      job.state = "queued";
      job.safeErrorCode = null;
      job.result = null;
      job.updatedAt = TEST_NOW;
      return this.data(200, this.generationJobDto(job));
    }
    if (method === "GET" && path === "/research/entries") {
      const entityType = url.searchParams.get("entityType");
      const entityId = url.searchParams.get("entityId");
      return this.data(
        200,
        this.researchEntries.filter(
          (entry) =>
            entry.entityRef.type === entityType && entry.entityRef.id === entityId,
        ),
      );
    }
    if (method === "POST" && path === "/research/entries") {
      const key = headerRecord["idempotency-key"];
      if (!key) return this.error(400, "invalid_request", "Idempotency-Key is required.");
      const cacheKey = `research:${key}`;
      if (this.idempotency.has(cacheKey)) return this.data(201, this.idempotency.get(cacheKey));
      const created = {
        id: TEST_IDS.researchEntryCreated,
        entityRef: body.entityRef,
        type: body.type,
        content: body.content,
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      };
      this.idempotency.set(cacheKey, created);
      this.researchEntries.push(created as never);
      return this.data(201, created);
    }
    if (method === "PATCH" && /^\/research\/entries\/[^/]+$/.test(path)) {
      const entry = this.researchEntries.find((item) => item.id === segments[2]);
      if (!entry) return this.error(404, "not_found", "Research entry not found.");
      if (body.expectedVersion !== entry.version) return this.conflict();
      entry.content = body.content as typeof MINIMAL_RICH_DOC;
      if (typeof body.title === "string") entry.title = body.title;
      entry.version += 1;
      return this.data(200, entry);
    }
    if (method === "DELETE" && /^\/research\/entries\/[^/]+$/.test(path)) {
      const index = this.researchEntries.findIndex((item) => item.id === segments[2]);
      if (index < 0) return this.error(404, "not_found", "Research entry not found.");
      if (body.expectedVersion !== this.researchEntries[index].version) {
        return this.conflict();
      }
      this.researchEntries.splice(index, 1);
      return this.data(200, { id: segments[2], deleted: true });
    }

    /* --------------------------- Sources / links --------------------------- */
    if (method === "POST" && path === "/sources") {
      const created = {
        id: TEST_IDS.source,
        title: body.title,
        url: body.url ?? null,
        authors: Array.isArray(body.authors) ? body.authors : [],
        publisher: body.publisher ?? null,
        publishedAt: body.publishedAt ?? null,
        retrievedAt: body.retrievedAt ?? null,
        sourceType: body.sourceType ?? "web",
        snippet: body.snippet ?? null,
      };
      this.sources.set(created.id, created);
      return this.data(201, created);
    }
    if (method === "POST" && path === "/sources/links") {
      const link = body.link as Record<string, unknown>;
      const source = this.sources.get(String(link.sourceId));
      if (!source) return this.error(404, "not_found", "Source not found.");
      const created = {
        id: TEST_IDS.sourceLink,
        entityRef: body.entityRef,
        revisionId: link.revisionId ?? null,
        visibility: link.visibility ?? "pre_reveal",
        citationKey: link.citationKey,
        role: link.role ?? null,
        source,
      };
      this.sourceLinks.set(created.id, created);
      return this.data(201, created);
    }
    if (
      method === "DELETE" &&
      /^\/sources\/links\/[^/]+$/.test(path)
    ) {
      const id = segments[2];
      if (!this.sourceLinks.has(id)) {
        return this.error(404, "not_found", "Source link not found.");
      }
      this.sourceLinks.delete(id);
      return this.data(200, { id, deleted: true });
    }

    /* --------------------------- Attachments --------------------------- */
    if (method === "POST" && path === "/attachments") {
      const id = TEST_IDS.attachment;
      const parent = body.parent as { type: string; id: string };
      const existing = this.attachments.find((item) => item.id === id);
      const attachment: TestAttachment =
        existing ??
        ({
          id,
          parent,
          filename: body.filename as string,
          mime: body.mime as "image/png",
          bytes: body.bytes as number,
          state: "pending",
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
          uploaded: false,
        } satisfies TestAttachment);
      if (!existing) this.attachments.push(attachment);
      return this.data(201, {
        attachment: this.attachmentDto(attachment),
        bucket: "attachments",
        path: `workspace/${id}`,
        token: "upload-token",
        signedUrl: `https://storage.test/upload/${id}?token=upload-token`,
        expiresAt: TEST_NOW,
      });
    }
    if (method === "GET" && path === "/attachments") {
      const type = url.searchParams.get("type");
      const id = url.searchParams.get("id");
      return this.data(
        200,
        this.attachments
          .filter((item) => item.parent.type === type && item.parent.id === id)
          .map((item) => this.attachmentDto(item)),
      );
    }
    if (method === "POST" && /^\/attachments\/[^/]+\/finalize$/.test(path)) {
      const attachment = this.attachments.find((item) => item.id === segments[1]);
      if (!attachment) return this.error(404, "not_found", "Attachment not found.");
      if (!attachment.uploaded) {
        return this.error(409, "conflict", "Attachment bytes have not been uploaded.");
      }
      attachment.state = "ready";
      return this.data(200, this.attachmentDto(attachment));
    }
    if (method === "POST" && /^\/attachments\/[^/]+\/fail$/.test(path)) {
      const attachment = this.attachments.find((item) => item.id === segments[1]);
      if (!attachment) return this.error(404, "not_found", "Attachment not found.");
      attachment.state = "failed";
      return this.data(200, this.attachmentDto(attachment));
    }
    if (method === "GET" && /^\/attachments\/[^/]+$/.test(path)) {
      const attachment = this.attachments.find((item) => item.id === segments[1]);
      if (!attachment || attachment.state !== "ready") {
        return this.error(404, "not_found", "Attachment content is not ready.");
      }
      return this.data(200, {
        attachment: this.attachmentDto(attachment),
        bucket: "attachments",
        url: `https://storage.test/content/${attachment.id}`,
        expiresInSeconds: 60,
      });
    }
    if (method === "DELETE" && /^\/attachments\/[^/]+$/.test(path)) {
      const index = this.attachments.findIndex((item) => item.id === segments[1]);
      if (index < 0) return this.error(404, "not_found", "Attachment not found.");
      this.attachments.splice(index, 1);
      return this.data(200, { id: segments[1], deleted: true });
    }
    if (method === "POST" && path === "/attachments/cleanup") {
      return this.data(200, { processed: 1, completed: 1, failed: 0 });
    }

    /* --------------------------- Workspace CRUD --------------------------- */
    if (method === "GET" && path === "/notes") {
      const status = url.searchParams.get("status") ?? "active";
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "50");
      const filtered = this.notes.filter(
        (note) => status === "all" || note.status === status,
      );
      return this.data(200, {
        items: filtered.slice(offset, offset + limit).map((note) => ({
          id: note.id,
          title: note.title,
          tags: note.tags,
          status: note.status,
          version: note.version,
          entities: note.entities,
          createdAt: note.createdAt,
          updatedAt: note.updatedAt,
          plainTextPreview: "Test content",
        })),
        total: filtered.length,
        ...(this.includeDatasetRevision ? { revision: this.datasetRevision } : {}),
      });
    }
    if (method === "GET" && /^\/notes\/[^/]+$/.test(path)) {
      const note = this.notes.find((item) => item.id === segments[1]);
      if (!note) return this.error(404, "not_found", "Note not found.");
      return this.data(200, note);
    }
    if (method === "POST" && path === "/notes") {
      const key = headerRecord["idempotency-key"];
      if (!key) return this.error(400, "invalid_request", "Idempotency-Key is required.");
      const cacheKey = `note:${key}`;
      if (this.idempotency.has(cacheKey)) return this.data(201, this.idempotency.get(cacheKey));
      const created: TestNote = {
        id: TEST_IDS.noteCreated,
        title: String(body.title),
        content: body.content as typeof MINIMAL_RICH_DOC,
        tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
        status: "active",
        version: 1,
        entities: Array.isArray(body.entities) ? body.entities as TestNote["entities"] : [],
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      };
      this.notes.unshift(created);
      this.idempotency.set(cacheKey, created);
      return this.data(201, created);
    }
    if (method === "PATCH" && /^\/notes\/[^/]+$/.test(path)) {
      const note = this.notes.find((item) => item.id === segments[1]);
      if (!note) return this.error(404, "not_found", "Note not found.");
      if (body.expectedVersion !== note.version) return this.conflict();
      if (typeof body.title === "string") note.title = body.title;
      if (body.content) note.content = body.content as typeof MINIMAL_RICH_DOC;
      if (typeof body.status === "string") note.status = body.status as "active";
      note.version += 1;
      return this.data(200, note);
    }
    if (method === "DELETE" && /^\/notes\/[^/]+$/.test(path)) {
      const note = this.notes.find((item) => item.id === segments[1]);
      if (!note) return this.error(404, "not_found", "Note not found.");
      if (body.expectedVersion !== note.version) return this.conflict();
      note.status = "archived";
      note.version += 1;
      return this.data(200, note);
    }
    if (method === "GET" && path === "/checklists") {
      return this.data(200, {
        items: this.checklists.map((item) => this.checklistSummary(item)),
        total: this.checklists.length,
        ...(this.includeDatasetRevision ? { revision: 4 } : {}),
      });
    }
    if (method === "GET" && /^\/checklists\/[^/]+$/.test(path)) {
      const checklist = this.checklists.find((item) => item.id === segments[1]);
      if (!checklist) return this.error(404, "not_found", "Checklist not found.");
      return this.data(200, checklist);
    }
    if (method === "POST" && path === "/checklists") {
      const key = headerRecord["idempotency-key"];
      if (!key) return this.error(400, "invalid_request", "Idempotency-Key is required.");
      const checklist: TestChecklist = {
        id: TEST_IDS.checklist,
        title: String(body.title),
        description: String(body.description ?? ""),
        status: "active",
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
        items: this.checklists[0]?.items ?? [],
      };
      return this.data(201, this.checklistSummary(checklist));
    }
    if (method === "POST" && /^\/checklists\/[^/]+\/items$/.test(path)) {
      const checklist = this.checklists.find((item) => item.id === segments[1]);
      if (!checklist) return this.error(404, "not_found", "Checklist not found.");
      const item = {
        id: TEST_IDS.checklistItem,
        checklistId: checklist.id,
        title: String(body.title),
        description: String(body.description ?? ""),
        status: "todo" as const,
        priority: "normal" as const,
        dueAt: null,
        sortOrder: checklist.items.length,
        completedAt: null,
        archivedAt: null,
        version: 1,
        entities: [],
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      };
      checklist.items.push(item);
      return this.data(201, item);
    }
    if (method === "PATCH" && /^\/checklist-items\/[^/]+$/.test(path)) {
      const checklist = this.checklists.find((item) => item.id === TEST_IDS.checklist);
      const task = checklist?.items.find((item) => item.id === segments[1]);
      if (!task) return this.error(404, "not_found", "Task not found.");
      if (body.expectedVersion !== task.version) return this.conflict();
      if (typeof body.title === "string") task.title = body.title;
      if (typeof body.status === "string") {
        task.status = body.status as typeof task.status;
      }
      task.version += 1;
      return this.data(200, task);
    }
    if (method === "DELETE" && /^\/checklist-items\/[^/]+$/.test(path)) {
      const checklist = this.checklists.find((item) => item.id === TEST_IDS.checklist);
      const task = checklist?.items.find((item) => item.id === segments[1]);
      if (!task) return this.error(404, "not_found", "Task not found.");
      if (body.expectedVersion !== task.version) return this.conflict();
      task.archivedAt = TEST_NOW;
      task.version += 1;
      return this.data(200, task);
    }
    if (method === "POST" && /^\/checklists\/[^/]+\/reorder$/.test(path)) {
      const checklist = this.checklists.find((item) => item.id === segments[1]);
      if (!checklist) return this.error(404, "not_found", "Checklist not found.");
      if (body.expectedVersion !== checklist.version) return this.conflict();
      checklist.version += 1;
      return this.data(200, checklist);
    }
    if (
      (method === "PATCH" || method === "DELETE") &&
      /^\/checklists\/[^/]+$/.test(path) &&
      segments.length === 2
    ) {
      const checklist = this.checklists.find((item) => item.id === segments[1]);
      if (!checklist) return this.error(404, "not_found", "Checklist not found.");
      if (body.expectedVersion !== checklist.version) return this.conflict();
      if (method === "DELETE") checklist.status = "archived";
      if (typeof body.title === "string") checklist.title = body.title;
      checklist.version += 1;
      return this.data(200, this.checklistSummary(checklist));
    }
    if (method === "GET" && path === "/collections") {
      return this.data(200, {
        items: this.collections.map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description,
          status: item.status,
          version: item.version,
          memberCount: item.members.length,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
        total: this.collections.length,
        ...(this.includeDatasetRevision ? { revision: 9 } : {}),
      });
    }
    if (method === "GET" && /^\/collections\/[^/]+$/.test(path)) {
      const collection = this.collections.find((item) => item.id === segments[1]);
      if (!collection) return this.error(404, "not_found", "Collection not found.");
      return this.data(200, this.collectionDto(collection));
    }
    if (method === "POST" && path === "/collections") {
      const creation = {
        id: TEST_IDS.collection,
        name: String(body.name),
        description: String(body.description ?? ""),
        status: "active" as const,
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
        members: [],
      };
      return this.data(201, this.collectionDto(creation));
    }
    if (method === "PUT" && /^\/collections\/[^/]+\/members$/.test(path)) {
      const collection = this.collections.find((item) => item.id === segments[1]);
      if (!collection) return this.error(404, "not_found", "Collection not found.");
      if (body.expectedVersion !== collection.version) return this.conflict();
      collection.members = Array.isArray(body.members)
        ? (body.members as TestCollection["members"])
        : [];
      collection.version += 1;
      return this.data(200, this.collectionDto(collection));
    }
    if (
      (method === "PATCH" || method === "DELETE") &&
      /^\/collections\/[^/]+$/.test(path)
    ) {
      const collection = this.collections.find((item) => item.id === segments[1]);
      if (!collection) return this.error(404, "not_found", "Collection not found.");
      if (body.expectedVersion !== collection.version) return this.conflict();
      if (method === "DELETE") collection.status = "archived";
      if (typeof body.name === "string") collection.name = body.name;
      collection.version += 1;
      return this.data(200, this.collectionDto(collection));
    }
    if (method === "GET" && path === "/activity") {
      return this.data(200, {
        items: [
          {
            id: TEST_IDS.activity,
            actorId: user.userId,
            entityType: "note",
            entityId: TEST_IDS.note,
            event: "note.created",
            metadata: { status: "active" },
            createdAt: TEST_NOW,
          },
        ],
        total: 1,
      });
    }

    return this.error(404, "not_found", `Unhandled test route ${method} ${path}`);
  }

  private collectionDto(collection: TestCollection) {
    return {
      id: collection.id,
      name: collection.name,
      description: collection.description,
      status: collection.status,
      version: collection.version,
      createdAt: collection.createdAt,
      updatedAt: collection.updatedAt,
      members: collection.members.map((member, index) => ({
        entityRef: member,
        ordinal: index,
        kind: "observation",
        title: "Observation",
        safeSummary: "",
        archived: false,
      })),
    };
  }

  private checklistSummary(checklist: TestChecklist) {
    return {
      id: checklist.id,
      title: checklist.title,
      description: checklist.description,
      status: checklist.status,
      version: checklist.version,
      itemCount: checklist.items.length,
      doneCount: checklist.items.filter((item) => item.status === "done").length,
      createdAt: checklist.createdAt,
      updatedAt: checklist.updatedAt,
    };
  }

  private attachmentDto(attachment: TestAttachment) {
    return {
      id: attachment.id,
      parent: attachment.parent,
      ...(attachment.parent.type === "observation" ||
      attachment.parent.type === "connection"
        ? {
            entityRef: {
              type: attachment.parent.type,
              id: attachment.parent.id,
            },
          }
        : {}),
      filename: attachment.filename,
      mime: attachment.mime,
      bytes: attachment.bytes,
      state: attachment.state,
      createdAt: attachment.createdAt,
      updatedAt: attachment.updatedAt,
    };
  }

  private handleStorage(
    method: string,
    url: URL,
    blob: Blob | undefined,
  ): Response {
    if (method === "PUT" && url.pathname.startsWith("/upload/")) {
      const id = url.pathname.split("/")[2];
      const attachment = this.attachments.find((item) => item.id === id);
      if (!attachment || !blob) {
        return this.json(400, { error: "invalid upload" }, url.toString(), "storage");
      }
      attachment.uploaded = true;
      return new Response(null, { status: 200 });
    }
    if (method === "GET" && url.pathname.startsWith("/content/")) {
      return new Response(PNG_BYTES, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    }
    return new Response(null, { status: 404 });
  }

  private handleAdmin(
    method: string,
    segments: string[],
    body: Record<string, unknown>,
    admin: TestUser,
    url: URL,
  ): Response {
    if (method === "GET" && segments.join("/") === "admin/settings") {
      return this.data(200, this.adminSettingsDto());
    }
    if (method === "PATCH" && segments.join("/") === "admin/settings") {
      if (body.expectedVersion !== this.adminSettingsVersion) return this.conflict();
      const providers = body.providers as
        | Record<string, { enabled?: boolean; sponsoredEnabled?: boolean }>
        | undefined;
      for (const provider of ["exa", "groq"] as const) {
        const patch = providers?.[provider];
        if (!patch) continue;
        if (typeof patch.enabled === "boolean") {
          this.adminProviders[provider].enabled = patch.enabled;
        }
        if (typeof patch.sponsoredEnabled === "boolean") {
          this.adminProviders[provider].sponsoredEnabled = patch.sponsoredEnabled;
        }
      }
      this.adminSettingsVersion += 1;
      return this.data(200, this.adminSettingsDto());
    }
    if (method === "GET" && segments.join("/") === "admin/providers") {
      const items = (["exa", "groq"] as const).map((provider) => {
        const credential = this.adminCredentials.get(provider);
        return {
          provider,
          enabled: this.adminProviders[provider].enabled,
          sponsoredEnabled: this.adminProviders[provider].sponsoredEnabled,
          credentialConfigured: Boolean(credential),
          maskedSuffix: credential?.maskedSuffix ?? null,
          credentialUpdatedAt: credential?.updatedAt ?? null,
          credentialVersion: credential?.version ?? null,
        };
      });
      return this.data(200, { items, total: items.length });
    }
    if (
      method === "PATCH" &&
      /^admin\/providers\/(exa|groq)$/.test(segments.join("/"))
    ) {
      const provider = segments[2] as "exa" | "groq";
      if (body.expectedVersion !== this.adminSettingsVersion) return this.conflict();
      if (typeof body.enabled === "boolean") {
        this.adminProviders[provider].enabled = body.enabled;
      }
      if (typeof body.sponsoredEnabled === "boolean") {
        this.adminProviders[provider].sponsoredEnabled = body.sponsoredEnabled;
      }
      this.adminSettingsVersion += 1;
      return this.data(200, this.adminSettingsDto());
    }
    if (
      method === "PUT" &&
      /^admin\/providers\/(exa|groq)\/credential$/.test(segments.join("/"))
    ) {
      const provider = segments[2] as "exa" | "groq";
      const current = this.adminCredentials.get(provider);
      if (
        current &&
        typeof body.expectedVersion === "number" &&
        body.expectedVersion !== current.version
      ) {
        return this.conflict();
      }
      if (current && body.expectedVersion === undefined) {
        // Without expectedVersion BE-06 still allows replacement; explicit
        // tests exercise stale versions above.
      }
      const apiKey = String(body.apiKey ?? "");
      if (apiKey.length < 8) {
        return this.error(422, "validation", "Credential format is invalid.");
      }
      const saved = {
        maskedSuffix: this.credentialSuffix(apiKey),
        updatedAt: TEST_NOW,
        version: (current?.version ?? 0) + 1,
      };
      this.adminCredentials.set(provider, saved);
      return this.data(200, {
        provider,
        configured: true,
        maskedSuffix: saved.maskedSuffix,
        updatedAt: saved.updatedAt,
        version: saved.version,
      });
    }
    if (
      method === "DELETE" &&
      /^admin\/providers\/(exa|groq)\/credential$/.test(segments.join("/"))
    ) {
      const provider = segments[2] as "exa" | "groq";
      const current = this.adminCredentials.get(provider);
      if (!current) {
        return this.error(404, "not_found", "Provider credential not found.");
      }
      this.adminCredentials.delete(provider);
      return this.data(200, {
        provider,
        configured: false,
        maskedSuffix: null,
        updatedAt: null,
        version: null,
      });
    }
    if (method === "GET" && segments.join("/") === "admin/users") {
      const limit = Number(url.searchParams.get("limit") ?? "25");
      const cursor = url.searchParams.get("cursor");
      const summaries = Array.from(this.users.values()).map((user) => ({
        userId: user.userId,
        username: user.username,
        createdAt: user.createdAt,
        updatedAt: TEST_NOW,
        isAdmin: user.isAdmin,
        activeSponsorships: (["exa", "groq"] as const).filter(
          (provider) => this.grants.get(`${user.userId}:${provider}`)?.active,
        ),
      }));
      return this.data(200, paginate(summaries, limit, cursor));
    }
    if (method === "GET" && segments.join("/") === "admin/audit") {
      const limit = Number(url.searchParams.get("limit") ?? "25");
      const cursor = url.searchParams.get("cursor");
      const action = url.searchParams.get("action");
      const events = [
        {
          id: TEST_IDS.audit,
          actorId: admin.userId,
          action: "admin.settings.updated",
          targetType: "admin_settings",
          targetId: null,
          metadata: { providers: ["exa"] },
          createdAt: TEST_NOW,
        },
      ].filter((event) => !action || event.action === action);
      return this.data(200, paginate(events, limit, cursor));
    }
    if (method === "GET" && segments.join("/") === "admin/health") {
      return this.data(200, {
        status: "ok",
        checkedAt: TEST_NOW,
        liveAiWorker: "not_configured",
        usageAccountingEnabled: false,
      });
    }
    if (method === "GET" && segments.join("/") === "admin/usage") {
      return this.data(200, {
        liveUsageAvailable: false,
        period: "utc_day",
        usageRecords: [],
        configuredPolicyCount: this.policies.length,
        activeSponsorGrantCount: Array.from(this.grants.values()).filter(
          (grant) => grant.active,
        ).length,
        configuredProviderCredentialCount: this.adminCredentials.size,
      });
    }
    if (method === "GET" && segments.join("/") === "admin/jobs") {
      return this.data(200, { available: false, items: [], nextCursor: null });
    }
    if (method === "GET" && segments.join("/") === "admin/usage-policies") {
      const limit = Number(url.searchParams.get("limit") ?? "25");
      const cursor = url.searchParams.get("cursor");
      return this.data(200, paginate(this.policies, limit, cursor));
    }
    if (method === "PUT" && segments.join("/") === "admin/usage-policies") {
      const existing = this.policies.find(
        (row) =>
          row.userId === (body.userId ?? null) &&
          row.provider === (body.provider ?? null),
      );
      if (existing) {
        if (
          typeof body.expectedVersion === "number" &&
          body.expectedVersion !== existing.version
        ) {
          return this.conflict();
        }
        existing.dailyUnits = Number(body.dailyUnits);
        existing.monthlyUnits = Number(body.monthlyUnits);
        existing.concurrencyLimit = Number(body.concurrencyLimit);
        existing.enabled = Boolean(body.enabled);
        existing.version += 1;
        existing.updatedAt = TEST_NOW;
        return this.data(200, existing);
      }
      const created: TestPolicyRow = {
        id: TEST_IDS.policyGlobal,
        userId: (body.userId as string | null | undefined) ?? null,
        provider: (body.provider as "exa" | "groq" | null | undefined) ?? null,
        dailyUnits: Number(body.dailyUnits),
        monthlyUnits: Number(body.monthlyUnits),
        concurrencyLimit: Number(body.concurrencyLimit),
        enabled: Boolean(body.enabled),
        version: 1,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      };
      this.policies.push(created);
      return this.data(200, created);
    }
    if (method === "GET" && segments.join("/") === "admin/sponsors") {
      const limit = Number(url.searchParams.get("limit") ?? "25");
      const cursor = url.searchParams.get("cursor");
      const userId = url.searchParams.get("userId");
      const provider = url.searchParams.get("provider");
      const items = Array.from(this.grants.values())
        .filter((grant) => !userId || grant.userId === userId)
        .filter((grant) => !provider || grant.provider === provider)
        .map((grant) => {
          const target = Array.from(this.users.values()).find(
            (user) => user.userId === grant.userId,
          );
          return {
            userId: grant.userId,
            username: target?.username ?? null,
            provider: grant.provider,
            active: grant.active,
            dailyUnits: grant.dailyUnits,
            monthlyUnits: grant.monthlyUnits,
            concurrencyLimit: grant.concurrencyLimit,
            version: grant.version,
            updatedAt: grant.updatedAt,
          };
        });
      return this.data(200, paginate(items, limit, cursor));
    }
    if (
      method === "PATCH" &&
      /^admin\/sponsors\/[^/]+$/.test(segments.join("/"))
    ) {
      const userId = segments[2];
      if (!Array.from(this.users.values()).some((user) => user.userId === userId)) {
        return this.error(404, "not_found", "User not found.");
      }
      const provider = body.provider as "exa" | "groq";
      const key = `${userId}:${provider}`;
      const current = this.grants.get(key);
      if (
        current &&
        typeof body.expectedVersion === "number" &&
        body.expectedVersion !== current.version
      ) {
        return this.conflict();
      }
      if (
        !current &&
        typeof body.expectedVersion === "number" &&
        body.expectedVersion > 0
      ) {
        return this.conflict();
      }
      const grant: TestGrant = current
        ? {
            ...current,
            active: Boolean(body.active),
            dailyUnits:
              typeof body.dailyUnits === "number"
                ? body.dailyUnits
                : current.dailyUnits,
            monthlyUnits:
              typeof body.monthlyUnits === "number"
                ? body.monthlyUnits
                : current.monthlyUnits,
            concurrencyLimit:
              typeof body.concurrencyLimit === "number"
                ? body.concurrencyLimit
                : current.concurrencyLimit,
            version: current.version + 1,
            updatedAt: TEST_NOW,
          }
        : {
            userId,
            provider,
            active: Boolean(body.active),
            dailyUnits:
              typeof body.dailyUnits === "number" ? body.dailyUnits : null,
            monthlyUnits:
              typeof body.monthlyUnits === "number" ? body.monthlyUnits : null,
            concurrencyLimit:
              typeof body.concurrencyLimit === "number"
                ? body.concurrencyLimit
                : null,
            version: 1,
            updatedAt: TEST_NOW,
          };
      this.grants.set(key, grant);
      const target = Array.from(this.users.values()).find(
        (user) => user.userId === userId,
      );
      return this.data(200, {
        userId: grant.userId,
        username: target?.username ?? null,
        provider: grant.provider,
        active: grant.active,
        dailyUnits: grant.dailyUnits,
        monthlyUnits: grant.monthlyUnits,
        concurrencyLimit: grant.concurrencyLimit,
        version: grant.version,
        updatedAt: grant.updatedAt,
      });
    }
    return this.error(404, "not_found", `Unhandled admin route ${method} ${segments.join("/")}`);
  }

  private adminSettingsDto() {
    return {
      providers: {
        schemaVersion: 1 as const,
        exa: { ...this.adminProviders.exa },
        groq: { ...this.adminProviders.groq },
      },
      version: this.adminSettingsVersion,
      updatedAt: TEST_NOW,
    };
  }
}

export function createHttpTestBackend(): HttpTestBackend {
  return new HttpTestBackend();
}

// Keep the stage2 fixture referenced for schema completeness documentation.
export const TEST_STAGE2 = REVEALED_STAGE2;
