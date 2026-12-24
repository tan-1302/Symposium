import { beforeEach, describe, expect, it } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeAccountData } from "@/adapters/mock/indexeddb/account-seed";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAccountRepository } from "@/adapters/mock/indexeddb/mock-account-repository";
import { MockAuthRepository } from "@/adapters/mock/indexeddb/mock-auth-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import { MockCollectionRepository } from "@/adapters/mock/indexeddb/mock-collection-repository";
import { emptyRichDoc } from "@/features/notes/notes-model";
import { simulatedQuotaPeriodFor } from "@/domain/quota";
import type { DemoDB } from "@/adapters/mock/indexeddb/schema";
import type { IDBPDatabase } from "idb";

const A = {
  userId: demoIds.userA,
  workspaceId: demoIds.workspaceA,
};
const B = {
  userId: demoIds.userB,
  workspaceId: demoIds.workspaceB,
};

async function setup(): Promise<IDBPDatabase<DemoDB>> {
  const database = new DemoDatabase(`fe10-account-${crypto.randomUUID()}`);
  const db = await database.open();
  await initializeDemoData(db);
  await initializeAccountData(db);
  return db;
}

function repo(
  db: IDBPDatabase<DemoDB>,
  actor: { userId: string; workspaceId: string },
  now?: () => string,
) {
  // DemoDatabase is stateless around the shared fake-indexeddb factory; a new
  // instance with the same name opens the same populated database.
  const name = db.name;
  const database = new DemoDatabase(name);
  return new MockAccountRepository({
    database,
    userId: actor.userId,
    workspaceId: actor.workspaceId,
    now,
  });
}

function authRepo(db: IDBPDatabase<DemoDB>) {
  return new MockAuthRepository({ database: new DemoDatabase(db.name) });
}

describe("FE-10 account repository", () => {
  let db: IDBPDatabase<DemoDB>;
  beforeEach(async () => {
    db = await setup();
  });

  it("persists profile updates with optimistic concurrency and cannot alter role or status", async () => {
    const account = repo(db, A, () => "2026-12-21T10:00:00.000Z");
    const initial = await account.getProfile();
    expect(initial.displayName).toBe("Avery Chen");
    expect(initial.version).toBe(1);

    const saved = await account.updateProfile({
      expectedVersion: 1,
      displayName: "Avery Chen Updated",
      username: "avery.updated",
      bio: "Updated biography persists.",
      avatarPath: "avatars/avery",
    });
    expect(saved.version).toBe(2);
    expect(saved.displayName).toBe("Avery Chen Updated");
    expect(saved.username).toBe("avery.updated");

    const reopened = repo(db, A);
    expect(await reopened.getProfile()).toMatchObject({
      displayName: "Avery Chen Updated",
      username: "avery.updated",
      bio: "Updated biography persists.",
      avatarPath: "avatars/avery",
      version: 2,
    });

    await expect(
      reopened.updateProfile({ expectedVersion: 1, bio: "stale" }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      reopened.updateProfile({
        expectedVersion: 2,
        avatarPath: null,
      }),
    ).resolves.toMatchObject({ version: 3, avatarPath: null });

    // Extra fields such as platformRole/status are rejected by the strict
    // write input and never reach the persisted account record.
    await expect(
      account.updateProfile({
        expectedVersion: 3,
        displayName: "Hijack",
        platformRole: "admin",
      } as never),
    ).rejects.toMatchObject({ code: "validation" });
    const stored = await db.get(
      "meta",
      `fe10:account:${A.userId}`,
    );
    const value = (stored?.value ?? {}) as Record<string, unknown>;
    expect(value.platformRole).toBe("user");
    expect(value.status).toBe("active");
    expect(value.displayName).toBe("Avery Chen Updated");

    // Username uniqueness is enforced across accounts.
    const other = repo(db, B);
    await expect(
      other.updateProfile({
        expectedVersion: 1,
        username: "avery.updated",
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      fieldErrors: { username: ["That username is already taken."] },
    });
  });

  it("initializes account metadata additively without touching existing dataset revisions or workspace state", async () => {
    const database = new DemoDatabase(`fe10-additive-${crypto.randomUUID()}`);
    const additiveDb = await database.open();
    await initializeDemoData(additiveDb);
    const revisionKey = `dataset-revision:${A.workspaceId}:notes`;
    await additiveDb.put("meta", {
      key: revisionKey,
      value: {
        kind: "dataset-revision",
        workspaceId: A.workspaceId,
        dataset: "notes",
        revision: 7,
        updatedAt: "2026-12-20T10:00:00.000Z",
      },
    });
    await additiveDb.put("generationJobs", {
      id: "88888888-8888-4888-8888-888888888888",
      workspaceId: A.workspaceId,
      requestedBy: A.userId,
      operation: "observation",
      target: { type: "observation", id: demoIds.observations.light },
      targetVersion: 1,
      memberSnapshot: null,
      fixtureKey: "fixture-existing-job",
      state: "queued",
      attempt: 1,
      maxAttempts: 3,
      safeErrorCode: null,
      retryable: false,
      result: null,
      revisionId: null,
      cacheStatus: "miss",
      cacheKey: null,
      quotaUnits: 1,
      quotaState: "reserved",
      quotaPeriodKey: "2026-12-20",
      createdAt: "2026-12-20T10:00:00.000Z",
      updatedAt: "2026-12-20T10:00:00.000Z",
      startedAt: null,
      completedAt: null,
    } as never);
    const before = {
      metaRevision: await additiveDb.get("meta", revisionKey),
      observations: await additiveDb.getAll("observations"),
      connections: await additiveDb.getAll("connections"),
      revisions: await additiveDb.getAll("revisions"),
      reveals: await additiveDb.getAll("reveals"),
      notes: await additiveDb.getAll("notes"),
      attachments: await additiveDb.getAll("attachments"),
      generationJobs: await additiveDb.getAll("generationJobs"),
    };

    await expect(initializeAccountData(additiveDb)).resolves.toBe(true);
    const after = {
      metaRevision: await additiveDb.get("meta", revisionKey),
      observations: await additiveDb.getAll("observations"),
      connections: await additiveDb.getAll("connections"),
      revisions: await additiveDb.getAll("revisions"),
      reveals: await additiveDb.getAll("reveals"),
      notes: await additiveDb.getAll("notes"),
      attachments: await additiveDb.getAll("attachments"),
      generationJobs: await additiveDb.getAll("generationJobs"),
    };
    expect(after).toEqual(before);
    expect(await additiveDb.get("meta", `fe10:account:${A.userId}`)).toBeTruthy();

    // A second initialization is idempotent and never overwrites user edits.
    const account = repo(additiveDb, A);
    await account.updateProfile({
      expectedVersion: 1,
      displayName: "Preserved Across Seed",
    });
    await expect(initializeAccountData(additiveDb)).resolves.toBe(false);
    expect((await repo(additiveDb, A).getProfile()).displayName).toBe(
      "Preserved Across Seed",
    );
  });

  it("computes research statistics from persisted active workspace records", async () => {
    const account = repo(db, A);
    expect(await account.getStats()).toEqual({
      observations: 10,
      selfObservations: 4,
      connections: 8,
      selfStrings: 5,
      researchEntries: 1,
      notes: 0,
      checklists: 0,
      collections: 0,
    });

    const database = new DemoDatabase(db.name);
    const notes = new MockNotesRepository({
      database,
      ...A,
      now: () => "2026-12-21T10:00:00.000Z",
    });
    const checklists = new MockChecklistRepository({
      database,
      ...A,
      now: () => "2026-12-21T10:00:00.000Z",
    });
    const collections = new MockCollectionRepository({
      database,
      ...A,
      now: () => "2026-12-21T10:00:00.000Z",
    });
    const note = await notes.create(
      { title: "Persisted note", content: emptyRichDoc() },
      { idempotencyKey: crypto.randomUUID() },
    );
    const checklist = await checklists.create(
      { title: "Persisted checklist" },
      { idempotencyKey: crypto.randomUUID() },
    );
    const collection = await collections.create(
      { name: "Persisted collection", description: "Stats control" },
      { idempotencyKey: crypto.randomUUID() },
    );
    expect(await account.getStats()).toMatchObject({
      notes: 1,
      checklists: 1,
      collections: 1,
    });

    await notes.archive(note.id, { expectedVersion: note.version });
    await checklists.archive(checklist.id, checklist.version);
    await collections.archive(collection.id, collection.version);
    expect(await account.getStats()).toMatchObject({
      notes: 0,
      checklists: 0,
      collections: 0,
    });
  });

  it("persists preferences with validation and stale-version conflict recovery", async () => {
    const account = repo(db, A, () => "2026-12-21T11:00:00.000Z");
    const initial = await account.getSettings();
    expect(initial.version).toBe(1);
    expect(initial.preferences.privacy.includeRevealedStageTwoInExport).toBe(
      true,
    );

    const nextPreferences = {
      ...initial.preferences,
      language: "hi" as const,
      generation: {
        ...initial.preferences.generation,
        providerMode: "sponsored" as const,
        mode: "thorough" as const,
        cacheReuse: false,
      },
      notifications: {
        generationComplete: true,
        weeklyReview: false,
        checklistReminders: true,
      },
      privacy: {
        includeActivityInExport: true,
        includeRevealedStageTwoInExport: false,
      },
    };
    const saved = await account.updateSettings({
      expectedVersion: 1,
      preferences: nextPreferences,
    });
    expect(saved.version).toBe(2);
    expect(saved.preferences).toEqual(nextPreferences);
    expect((await repo(db, A).getSettings()).preferences).toEqual(nextPreferences);

    await expect(
      account.updateSettings({ expectedVersion: 1, preferences: nextPreferences }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      account.updateSettings({
        expectedVersion: 2,
        preferences: { ...nextPreferences, language: "xx" },
      } as never),
    ).rejects.toMatchObject({ code: "validation" });
    expect(await repo(db, A).getSettings()).toMatchObject({
      version: 2,
      preferences: nextPreferences,
    });
  });

  it("keeps credentials write-only: canaries are never persisted, cached or returned", async () => {
    const canary = "sk-exa-CANARY-9f8e7d6c5b4a";
    const replacement = "sk-exa-REPLACE-CANARY-1a2b3c4d";
    const account = repo(db, A, () => "2026-12-21T12:00:00.000Z");

    const initial = await account.listCredentials();
    expect(initial.find((item) => item.provider === "exa")).toMatchObject({
      configured: false,
      enabled: false,
      maskedSuffix: null,
    });

    const configured = await account.setCredential({
      provider: "exa",
      apiKey: canary,
    });
    expect(configured).toMatchObject({
      provider: "exa",
      configured: true,
      enabled: true,
      version: 1,
    });
    expect(configured.maskedSuffix).toBeTruthy();
    expect(JSON.stringify(configured)).not.toContain(canary);

    const replaced = await account.setCredential({
      provider: "exa",
      apiKey: replacement,
    });
    expect(replaced.version).toBe(2);
    expect(replaced.maskedSuffix).not.toBe(configured.maskedSuffix);
    expect(JSON.stringify(replaced)).not.toContain(replacement);

    const tested = await account.testCredential({ provider: "exa" });
    expect(tested.simulated).toBe(true);
    expect(tested.status).toBe("simulated_pass");
    expect(tested.message).toMatch(/No provider request was sent/i);
    expect(JSON.stringify(tested)).not.toContain(canary);
    expect(JSON.stringify(tested)).not.toContain(replacement);

    const list = await account.listCredentials();
    expect(JSON.stringify(list)).not.toContain(canary);
    expect(JSON.stringify(list)).not.toContain(replacement);
    expect(await repo(db, A).listCredentials()).toMatchObject([
      { provider: "exa", configured: true, lastTestStatus: "simulated_pass" },
      { provider: "groq", configured: false },
    ]);

    const allMeta = await db.getAll("meta");
    const serialized = JSON.stringify(allMeta);
    expect(serialized).not.toContain(canary);
    expect(serialized).not.toContain(replacement);

    // Too-short input is rejected without echoing the submitted value.
    const shortCanary = "CANARY";
    let shortError: unknown;
    try {
      await account.setCredential({ provider: "groq", apiKey: shortCanary });
    } catch (error) {
      shortError = error;
    }
    expect(shortError).toMatchObject({ code: "validation" });
    expect(String(shortError)).not.toContain(shortCanary);

    // Removing affects only the caller's own metadata.
    const removed = await account.removeCredential({ provider: "exa" });
    expect(removed).toMatchObject({ configured: false, enabled: false, maskedSuffix: null });
    const other = repo(db, B);
    await other.setCredential({ provider: "exa", apiKey: "b-user-synthetic-key" });
    expect((await account.listCredentials()).find((item) => item.provider === "exa")).toMatchObject({
      configured: false,
    });
  });

  it("denies cross-account, cross-workspace and disabled-account access", async () => {
    const wrongWorkspace = repo(db, {
      userId: A.userId,
      workspaceId: B.workspaceId,
    });
    await expect(wrongWorkspace.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(wrongWorkspace.getSettings()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(wrongWorkspace.getUsageSummary()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(wrongWorkspace.getExportPreview()).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(wrongWorkspace.getStats()).rejects.toMatchObject({
      code: "forbidden",
    });

    const foreignUser = repo(db, {
      userId: B.userId,
      workspaceId: A.workspaceId,
    });
    await expect(foreignUser.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });

    const unknown = repo(db, {
      userId: "99999999-9999-4999-8999-999999999999",
      workspaceId: A.workspaceId,
    });
    await expect(unknown.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });

    // User B never sees user A's profile, notes or export data.
    const bAccount = repo(db, B);
    expect((await bAccount.getProfile()).displayName).toBe("Rowan Diaz");
    const exportB = await bAccount.getExportPreview();
    expect(exportB.data.profile).toMatchObject({ userId: B.userId });
    expect(JSON.stringify(exportB.data)).not.toContain(A.userId);
    expect(exportB.counts.observations).toBe(0);

    // A disabled account fails closed even with a correctly scoped repository.
    const raw = await db.get("meta", `fe10:account:${A.userId}`);
    const accountValue = (raw?.value ?? {}) as Record<string, unknown>;
    await db.put("meta", {
      key: `fe10:account:${A.userId}`,
      value: { ...accountValue, status: "disabled" },
    });
    await expect(repo(db, A).getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("derives usage and sponsorship from persisted quotas, jobs and grants", async () => {
    const now = "2026-12-21T13:00:00.000Z";
    const period = simulatedQuotaPeriodFor(now);
    await db.put("generationQuota", {
      key: `${B.userId}:${period.periodKey}`,
      userId: B.userId,
      periodKey: period.periodKey,
      allowance: 7,
      used: 2,
      reserved: 1,
      workspaceUsage: { [B.workspaceId]: { used: 1, reserved: 1 } },
      createdAt: now,
      updatedAt: now,
      resetsAt: period.resetsAt,
    });
    const baseJob = {
      id: "88888888-8888-4888-8888-888888888881",
      workspaceId: B.workspaceId,
      requestedBy: B.userId,
      operation: "observation",
      target: { type: "observation", id: demoIds.observations.light },
      targetVersion: 1,
      memberSnapshot: null,
      fixtureKey: "fixture-secret-canary",
      attempt: 1,
      maxAttempts: 3,
      safeErrorCode: null,
      retryable: false,
      result: null,
      revisionId: null,
      cacheStatus: "miss",
      cacheKey: null,
      quotaUnits: 1,
      quotaState: "reserved",
      quotaPeriodKey: period.periodKey,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
    };
    await db.put("generationJobs", { ...baseJob, state: "queued" } as never);
    await db.put("generationJobs", {
      ...baseJob,
      id: "88888888-8888-4888-8888-888888888882",
      state: "succeeded",
      target: { type: "connection", id: demoIds.relationships.lightMusic },
      quotaState: "consumed",
    } as never);

    const rowan = repo(db, B, () => now);
    const usage = await rowan.getUsageSummary();
    expect(usage.simulated).toBe(true);
    expect(usage.quota).toMatchObject({
      allowance: 7,
      used: 2,
      reserved: 1,
      remaining: 4,
      workspaceUsed: 1,
      workspaceReserved: 1,
    });
    expect(usage.jobs).toEqual({
      total: 2,
      active: 1,
      succeeded: 1,
      failed: 0,
      cancelled: 0,
    });
    expect(
      usage.sponsorship.find((item) => item.provider === "groq"),
    ).toMatchObject({
      providerEnabled: true,
      providerAvailable: true,
      sponsoredStatus: "active",
      grant: { dailyUnits: 20, monthlyUnits: 200, concurrencyLimit: 2 },
    });
    expect(
      usage.sponsorship.find((item) => item.provider === "exa"),
    ).toMatchObject({
      providerEnabled: true,
      providerAvailable: false,
      sponsoredStatus: "not_granted",
      grant: null,
    });
    // The administrator's masked credential metadata is not exposed to users.
    expect(JSON.stringify(usage)).not.toContain("GROQ•7X2M");

    // Avery has no grant and no persisted jobs.
    const averyUsage = await repo(db, A).getUsageSummary();
    expect(averyUsage.jobs.total).toBe(0);
    expect(averyUsage.quota.allowance).toBe(5);
    expect(averyUsage.sponsorship.every((item) => item.sponsoredStatus === "not_granted")).toBe(
      true,
    );

    // Provider availability reflects persisted admin configuration.
    const rawConfig = await db.get("meta", "fe10:provider-config:groq");
    const configValue = (rawConfig?.value ?? {}) as Record<string, unknown>;
    await db.put("meta", {
      key: "fe10:provider-config:groq",
      value: { ...configValue, enabled: false },
    });
    const afterDisable = await rowan.getUsageSummary();
    expect(
      afterDisable.sponsorship.find((item) => item.provider === "groq"),
    ).toMatchObject({ providerEnabled: false, providerAvailable: false });
  });

  it("builds a safe export: no credentials, no locked Stage 2, honors reveal privacy", async () => {
    const canary = "sk-groq-EXPORT-CANARY-123456";
    const account = repo(db, A, () => "2026-12-21T14:00:00.000Z");
    await account.setCredential({ provider: "groq", apiKey: canary });

    const preview = await account.getExportPreview();
    const serialized = JSON.stringify(preview);
    expect(serialized).not.toContain(canary);
    expect(serialized).not.toContain("STAGE2_CANARY_DO_NOT_LEAK");
    expect(serialized).not.toContain("GROQ•7X2M");
    expect(preview.schemaVersion).toBe("symposium.export.v1");
    expect(preview.counts).toMatchObject({
      observations: 14,
      connections: 13,
      revisions: 2,
      revealedRevisions: 1,
      researchEntries: 1,
    });
    const revisions = preview.data.revisions as {
      id: string;
      stage2: unknown;
      stage2Included: boolean;
    }[];
    const locked = revisions.find((item) => item.id === demoIds.revisionLight);
    const revealed = revisions.find((item) => item.id === demoIds.revisionFourier);
    expect(locked).toMatchObject({ stage2: null, stage2Included: false });
    expect(revealed?.stage2Included).toBe(true);
    expect(revealed?.stage2).not.toBeNull();
    expect(preview.data.data).toBeUndefined();
    expect(preview.data).toMatchObject({
      profile: { userId: A.userId },
      workspace: { id: A.workspaceId },
    });
    expect(preview.excluded.join(" ")).toMatch(/Locked Stage 2/i);
    expect(preview.excluded.join(" ")).toMatch(/credentials/i);

    // Disabling revealed Stage 2 inclusion removes even the revealed payload.
    const settings = await account.getSettings();
    await account.updateSettings({
      expectedVersion: settings.version,
      preferences: {
        ...settings.preferences,
        privacy: {
          ...settings.preferences.privacy,
          includeRevealedStageTwoInExport: false,
          includeActivityInExport: true,
        },
      },
    });
    const safePreview = await account.getExportPreview();
    expect(safePreview.counts.revealedRevisions).toBe(0);
    const safeRevisions = safePreview.data.revisions as {
      stage2: unknown;
      stage2Included: boolean;
    }[];
    expect(safeRevisions.every((item) => item.stage2 === null)).toBe(true);
    expect(safeRevisions.every((item) => !item.stage2Included)).toBe(true);
    expect(JSON.stringify(safePreview)).not.toContain("STAGE2_CANARY_DO_NOT_LEAK");
    expect(JSON.stringify(safePreview)).not.toContain(canary);
  });
});

describe("FE-11 mock authentication repository", () => {
  let db: IDBPDatabase<DemoDB>;
  beforeEach(async () => {
    db = await setup();
  });

  it("authenticates fake identities without storing or checking passwords", async () => {
    const auth = authRepo(db);
    const passwordCanary = "DemoPass1234-NEVER-STORED";
    const result = await auth.authenticate({
      email: "avery@symposium.test",
      password: passwordCanary,
    });
    expect(result.account).toMatchObject({
      userId: A.userId,
      email: "avery@symposium.test",
      platformRole: "user",
      status: "active",
    });
    expect(result.session).toMatchObject({
      userId: A.userId,
      workspaceId: A.workspaceId,
      role: "owner",
    });
    const metaDump = JSON.stringify(await db.getAll("meta"));
    expect(metaDump).not.toContain(passwordCanary);
    expect(metaDump).not.toContain("DemoPass1234");
    const sessions = await auth.listAccounts();
    expect(sessions.map((item) => item.email).sort()).toEqual([
      "admin@symposium.test",
      "avery@symposium.test",
      "rowan@symposium.test",
    ]);

    await expect(
      auth.authenticate({
        email: "missing@symposium.test",
        password: "demo",
      }),
    ).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(
      auth.authenticate({ email: "not-an-email", password: "demo" }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("registers regular users only, enforces uniqueness and records audit", async () => {
    const auth = authRepo(db);
    await expect(
      auth.register({
        email: "new@symposium.test",
        password: "DemoPass1234",
        username: "new.user",
        platformRole: "admin",
      } as never),
    ).rejects.toMatchObject({ code: "validation" });

    const created = await auth.register({
      email: "new@symposium.test",
      password: "DemoPass1234",
      username: "new.user",
      workspaceName: "New private workspace",
    });
    expect(created.account).toMatchObject({
      email: "new@symposium.test",
      username: "new.user",
      platformRole: "user",
      status: "active",
      workspaceName: "New private workspace",
    });
    expect(created.account.userId).not.toBe(A.userId);
    expect(created.account.workspaceId).not.toBe(A.workspaceId);
    const stored = await db.get("meta", `fe10:settings:${created.account.userId}`);
    expect(stored).toBeTruthy();
    expect(JSON.stringify(await db.getAll("meta"))).not.toContain("DemoPass1234");

    await expect(
      auth.register({
        email: "new@symposium.test",
        password: "DemoPass1234",
        username: "other.user",
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      fieldErrors: { email: ["That email address is already registered."] },
    });
    await expect(
      auth.register({
        email: "other@symposium.test",
        password: "DemoPass1234",
        username: "new.user",
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      fieldErrors: { username: ["That username is already taken."] },
    });

    // Registered accounts are immediately authenticatable and never inherit
    // the administrator's role.
    const signedIn = await auth.authenticate({
      email: "new@symposium.test",
      password: "anything",
    });
    expect(signedIn.account.platformRole).toBe("user");

    const audits = (await db.getAll("meta")).filter((record) =>
      record.key.startsWith("fe10:audit:"),
    );
    expect(
      audits.some(
        (record) =>
          (record.value as { action?: string }).action === "user.registered",
      ),
    ).toBe(true);
  });

  it("rejects disabled accounts and reports password reset honestly as simulated", async () => {
    const raw = await db.get("meta", `fe10:account:${B.userId}`);
    const value = (raw?.value ?? {}) as Record<string, unknown>;
    await db.put("meta", {
      key: `fe10:account:${B.userId}`,
      value: { ...value, status: "disabled" },
    });
    const auth = authRepo(db);
    await expect(
      auth.authenticate({ email: "rowan@symposium.test", password: "demo" }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const reset = auth.requestPasswordReset({ email: "rowan@symposium.test" });
    expect(reset).toMatchObject({ simulated: true, delivered: false });
    expect(reset.message).toMatch(/sends no email/i);
    expect(reset.message).toMatch(/Supabase/i);
    expect(() =>
      auth.requestPasswordReset({ email: "invalid" } as never),
    ).toThrow();
  });
});
