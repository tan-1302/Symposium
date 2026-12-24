import { beforeEach, describe, expect, it } from "vitest";
import type { IDBPDatabase } from "idb";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import {
  ADMIN_ACCOUNT,
  initializeAccountData,
} from "@/adapters/mock/indexeddb/account-seed";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockAccountRepository } from "@/adapters/mock/indexeddb/mock-account-repository";
import { MockAdminRepository } from "@/adapters/mock/indexeddb/mock-admin-repository";
import { MockAuthRepository } from "@/adapters/mock/indexeddb/mock-auth-repository";
import type { DemoDB, GenerationJobRecord } from "@/adapters/mock/indexeddb/schema";
import type { UsagePolicyValues } from "@/domain/admin";
import {
  fetchConsistentListPage,
  ListConsistencyError,
} from "@/application/services/list-consistency";

const A = { userId: demoIds.userA, workspaceId: demoIds.workspaceA };
const B = { userId: demoIds.userB, workspaceId: demoIds.workspaceB };

function databaseFor(db: IDBPDatabase<DemoDB>): DemoDatabase {
  return new DemoDatabase(db.name);
}

async function setup(): Promise<IDBPDatabase<DemoDB>> {
  const database = new DemoDatabase(`fe11-admin-${crypto.randomUUID()}`);
  const db = await database.open();
  await initializeDemoData(db);
  await initializeAccountData(db);
  return db;
}

function adminRepo(db: IDBPDatabase<DemoDB>, actorId: string = ADMIN_ACCOUNT.userId) {
  return new MockAdminRepository({
    database: databaseFor(db),
    actorId,
    now: () => "2026-12-22T10:00:00.000Z",
  });
}

function userRepo(
  db: IDBPDatabase<DemoDB>,
  actor: { userId: string; workspaceId: string },
) {
  return new MockAccountRepository({
    database: databaseFor(db),
    ...actor,
    now: () => "2026-12-22T10:00:00.000Z",
  });
}

function authRepo(db: IDBPDatabase<DemoDB>) {
  return new MockAuthRepository({
    database: databaseFor(db),
    now: () => "2026-12-22T10:00:00.000Z",
  });
}

function policyValuesFrom(policy: {
  globalDailyUnits: number;
  globalMonthlyUnits: number;
  perUserDailyUnits: number;
  perUserMonthlyUnits: number;
  sponsoredDailyUnits: number;
  sponsoredMonthlyUnits: number;
  defaultConcurrencyLimit: number;
  providerLimits: UsagePolicyValues["providerLimits"];
}): UsagePolicyValues {
  return {
    globalDailyUnits: policy.globalDailyUnits,
    globalMonthlyUnits: policy.globalMonthlyUnits,
    perUserDailyUnits: policy.perUserDailyUnits,
    perUserMonthlyUnits: policy.perUserMonthlyUnits,
    sponsoredDailyUnits: policy.sponsoredDailyUnits,
    sponsoredMonthlyUnits: policy.sponsoredMonthlyUnits,
    defaultConcurrencyLimit: policy.defaultConcurrencyLimit,
    providerLimits: policy.providerLimits,
  };
}

function jobRecord(
  index: number,
  overrides: Partial<GenerationJobRecord> = {},
): GenerationJobRecord {
  const created = new Date(Date.UTC(2026, 11, 22, 9, 0, index)).toISOString();
  return {
    id: crypto.randomUUID(),
    workspaceId: B.workspaceId,
    requestedBy: B.userId,
    operation: "observation",
    target: { type: "observation", id: demoIds.observations.light },
    targetVersion: 1,
    memberSnapshot: null,
    fixtureKey: "fixture-secret-canary",
    state: "queued",
    attempt: 1,
    maxAttempts: 3,
    safeErrorCode: null,
    retryable: false,
    result: null,
    revisionId: null,
    cacheStatus: "miss",
    cacheKey: "cache-secret-canary",
    quotaUnits: 1,
    quotaState: "reserved",
    quotaPeriodKey: "2026-12-22",
    createdAt: created,
    updatedAt: created,
    startedAt: null,
    completedAt: null,
    ...overrides,
  };
}

describe("FE-11 administrative authorization and functionality", () => {
  let db: IDBPDatabase<DemoDB>;
  beforeEach(async () => {
    db = await setup();
  });

  it("rejects every admin operation for regular workspace owners with valid inputs", async () => {
    const admin = adminRepo(db);
    const policy = await admin.getUsagePolicy();
    const validPolicy = policyValuesFrom(policy);
    const regular = adminRepo(db, A.userId);

    const attempts: Promise<unknown>[] = [
      regular.getOverview(),
      regular.listUsers({ limit: 10 }),
      regular.setUserStatus({
        userId: B.userId,
        expectedVersion: 1,
        status: "disabled",
      }),
      regular.getProviderConfigs(),
      regular.setProviderEnabled({
        provider: "exa",
        expectedVersion: 1,
        enabled: false,
      }),
      regular.setSponsoredCredential({
        provider: "exa",
        expectedVersion: 1,
        apiKey: "synthetic-valid-credential-0001",
      }),
      regular.removeSponsoredCredential({
        provider: "groq",
        expectedVersion: 1,
      }),
      regular.testSponsoredCredential({ provider: "groq" }),
      regular.setSponsorship({
        userId: B.userId,
        provider: "groq",
        active: true,
        expectedVersion: 1,
        dailyUnits: 20,
        monthlyUnits: 200,
        concurrencyLimit: 2,
      }),
      regular.getUsagePolicy(),
      regular.updateUsagePolicy({
        expectedVersion: 1,
        policy: validPolicy,
      }),
      regular.listAudit({ limit: 10 }),
      regular.listJobs({ limit: 10 }),
    ];
    for (const attempt of attempts) {
      await expect(attempt).rejects.toMatchObject({ code: "forbidden" });
    }

    // No regular-user mutation leaked through.
    expect((await userRepo(db, B).getProfile()).displayName).toBe("Rowan Diaz");
    expect(await admin.listAudit()).toMatchObject({ total: 0 });

    // A disabled administrator is also denied.
    const raw = await db.get("meta", `fe10:account:${ADMIN_ACCOUNT.userId}`);
    const value = (raw?.value ?? {}) as Record<string, unknown>;
    await db.put("meta", {
      key: `fe10:account:${ADMIN_ACCOUNT.userId}`,
      value: { ...value, status: "disabled" },
    });
    await expect(admin.getOverview()).rejects.toMatchObject({ code: "forbidden" });
  });

  it("returns an accurate overview with honest unavailable live states", async () => {
    const overview = await adminRepo(db).getOverview();
    expect(overview.users).toEqual({
      total: 3,
      active: 3,
      disabled: 0,
      admins: 1,
    });
    expect(overview.sponsorships).toMatchObject({
      activeGrants: 1,
      revokedGrants: 0,
      sponsoredUsers: 1,
    });
    expect(overview.providers).toMatchObject([
      {
        provider: "exa",
        enabled: true,
        credentialConfigured: false,
      },
      {
        provider: "groq",
        enabled: true,
        credentialConfigured: true,
        maskedSuffix: "GROQ•7X2M",
      },
    ]);
    expect(overview.jobs.total).toBe(0);
    expect(overview.usage).toMatchObject({
      simulated: true,
      quotaBuckets: 0,
      totalUsed: 0,
    });
    expect(overview.health).toMatchObject({
      mockRuntime: "operational",
      storage: "indexeddb-local-demo",
      liveProviderHealth: "unavailable",
      liveUsageBilling: "unavailable",
    });
    expect(overview.recentAudit).toEqual([]);
  });

  it("paginates users with revision-validated continuation under concurrent mutations", async () => {
    const auth = authRepo(db);
    for (let index = 0; index < 23; index += 1) {
      await auth.register({
        email: `researcher${index}@symposium.test`,
        password: "DemoPass1234",
        username: `researcher${index}`,
        workspaceName: `Workspace ${index}`,
      });
    }
    const admin = adminRepo(db);
    const first = await admin.listUsers({ limit: 10, offset: 0 });
    expect(first.items).toHaveLength(10);
    expect(first.total).toBe(26);
    expect(first.revision).toBe(23);

    const second = await admin.listUsers({ limit: 10, offset: 10 });
    expect(second.items).toHaveLength(10);
    expect(second.total).toBe(26);
    expect(second.revision).toBe(first.revision);
    expect(
      new Set([...first.items, ...second.items].map((item) => item.id)).size,
    ).toBe(20);

    const searched = await admin.listUsers({ q: "researcher17", limit: 10 });
    expect(searched.total).toBe(1);
    expect(searched.items[0]).toMatchObject({ username: "researcher17" });

    const third = await fetchConsistentListPage({
      pageSize: 10,
      offset: 20,
      expectedRevision: first.revision,
      expectedTotal: first.total,
      fetchPage: (offset, limit) =>
        admin.listUsers({ limit, offset }),
    });
    expect(third.items).toHaveLength(6);
    expect(third.consistencyRevision).toBe(first.revision);

    // A concurrent registration bumps the authoritative revision; stale
    // continuations are rejected rather than merged.
    await auth.register({
      email: "late@synposium.test".replace("synposium", "symposium"),
      password: "DemoPass1234",
      username: "late.researcher",
    });
    await expect(
      fetchConsistentListPage({
        pageSize: 10,
        offset: 10,
        expectedRevision: first.revision,
        expectedTotal: first.total,
        fetchPage: (offset, limit) => admin.listUsers({ limit, offset }),
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);
    const fresh = await admin.listUsers({ limit: 10, offset: 0 });
    expect(fresh.revision).toBe(24);
    expect(fresh.total).toBe(27);

    // Filters respect status and sponsorship state.
    const sponsored = await admin.listUsers({ sponsorship: "sponsored" });
    expect(sponsored.items.map((item) => item.username)).toEqual(["rowan.diaz"]);
    const unsponsored = await admin.listUsers({ sponsorship: "unsponsored" });
    expect(unsponsored.items.some((item) => item.username === "rowan.diaz")).toBe(
      false,
    );
    await expect(admin.listUsers({ limit: 101 })).rejects.toMatchObject({
      code: "validation",
    });
    // User summaries contain only safe account metadata.
    expect(JSON.stringify(first)).not.toMatch(/safeSummary|content|rawContext|stage2/i);
  });

  it("disables and re-enables users with version checks, audit and fail-closed access", async () => {
    const admin = adminRepo(db);
    await userRepo(db, B).getProfile();

    const disabled = await admin.setUserStatus({
      userId: B.userId,
      expectedVersion: 1,
      status: "disabled",
    });
    expect(disabled).toMatchObject({ status: "disabled", version: 2 });
    expect(JSON.stringify(disabled)).not.toContain("safeSummary");

    await expect(
      admin.setUserStatus({
        userId: B.userId,
        expectedVersion: 1,
        status: "active",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    // Disabled account cannot sign in or call account services.
    await expect(
      authRepo(db).authenticate({ email: "rowan@symposium.test", password: "x" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(userRepo(db, B).getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });

    // Self and administrator protections.
    await expect(
      admin.setUserStatus({
        userId: ADMIN_ACCOUNT.userId,
        expectedVersion: 1,
        status: "disabled",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const enabled = await admin.setUserStatus({
      userId: B.userId,
      expectedVersion: 2,
      status: "active",
    });
    expect(enabled).toMatchObject({ status: "active", version: 3 });
    expect((await userRepo(db, B).getProfile()).displayName).toBe("Rowan Diaz");

    const audit = await admin.listAudit();
    expect(audit.total).toBe(2);
    expect(audit.items.map((event) => event.action).sort()).toEqual([
      "user.disabled",
      "user.enabled",
    ]);
    expect(audit.items[0]).toMatchObject({
      actorId: ADMIN_ACCOUNT.userId,
      targetType: "user",
      targetId: B.userId,
    });
    expect(JSON.stringify(audit)).not.toMatch(/password|apiKey|token/i);
    const filtered = await admin.listAudit({ action: "user.disabled" });
    expect(filtered.total).toBe(1);
    expect((await admin.listUsers({ status: "disabled" })).total).toBe(0);
  });

  it("validates sponsorship limits, records audit and updates user-facing access without admin escalation", async () => {
    const admin = adminRepo(db);
    const rowan = userRepo(db, B);

    const granted = await admin.setSponsorship({
      userId: B.userId,
      provider: "exa",
      active: true,
      expectedVersion: 0,
      dailyUnits: 10,
      monthlyUnits: 100,
      concurrencyLimit: 2,
    });
    expect(granted).toMatchObject({
      provider: "exa",
      active: true,
      dailyUnits: 10,
      monthlyUnits: 100,
      concurrencyLimit: 2,
      version: 1,
      grantedBy: ADMIN_ACCOUNT.userId,
    });
    let usage = await rowan.getUsageSummary();
    expect(usage.sponsorship.find((item) => item.provider === "exa")).toMatchObject({
      sponsoredStatus: "active",
      grant: { dailyUnits: 10, monthlyUnits: 100, concurrencyLimit: 2 },
    });

    // Invalid numeric limits are rejected without changing state.
    const base = {
      userId: B.userId,
      provider: "exa" as const,
      active: true,
      expectedVersion: 1,
      dailyUnits: 10,
      monthlyUnits: 100,
      concurrencyLimit: 2,
    };
    const invalidInputs: unknown[] = [
      { ...base, dailyUnits: -1 },
      { ...base, dailyUnits: 0 },
      { ...base, dailyUnits: 1.5 },
      { ...base, monthlyUnits: 5 },
      { ...base, monthlyUnits: "100" },
      { ...base, concurrencyLimit: 0 },
      { ...base, concurrencyLimit: 101 },
      { ...base, dailyUnits: 26 },
      { ...base, concurrencyLimit: 3 },
      { ...base, expectedVersion: 0 },
    ];
    for (const input of invalidInputs) {
      await expect(admin.setSponsorship(input as never)).rejects.toBeDefined();
    }
    // The stale/negative/invalid attempts above must not change the grant.
    expect(
      (await rowan.getUsageSummary()).sponsorship.find(
        (item) => item.provider === "exa",
      )?.grant?.version,
    ).toBe(1);

    // Sponsorship cannot be granted to an administrator account.
    await expect(
      admin.setSponsorship({
        userId: ADMIN_ACCOUNT.userId,
        provider: "groq",
        active: true,
        expectedVersion: 0,
        dailyUnits: 10,
        monthlyUnits: 100,
        concurrencyLimit: 1,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    // Revocation is visible to the user-facing summary.
    const revoked = await admin.setSponsorship({
      userId: B.userId,
      provider: "exa",
      active: false,
      expectedVersion: 1,
    });
    expect(revoked).toMatchObject({ active: false, version: 2 });
    usage = await rowan.getUsageSummary();
    expect(usage.sponsorship.find((item) => item.provider === "exa")).toMatchObject({
      sponsoredStatus: "revoked",
      grant: { active: false },
    });
    await expect(
      admin.setSponsorship({
        userId: B.userId,
        provider: "exa",
        active: true,
        expectedVersion: 1,
        dailyUnits: 10,
        monthlyUnits: 100,
        concurrencyLimit: 2,
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    // Sponsorship never escalates the user's platform role.
    expect((await rowan.getProfile()).userId).toBe(B.userId);
    expect(rowan.scope).toEqual({ userId: B.userId, workspaceId: B.workspaceId });
    expect(
      (await admin.listUsers({ q: "rowan.diaz" })).items[0]?.platformRole,
    ).toBe("user");
    await expect(adminRepo(db, B.userId).getOverview()).rejects.toMatchObject({
      code: "forbidden",
    });

    const audit = await admin.listAudit();
    expect(audit.items.map((event) => event.action)).toEqual([
      "sponsorship.revoked",
      "sponsorship.granted",
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/apiKey|credential|token/i);
  });

  it("manages sponsored provider configuration with write-only credentials and simulated checks", async () => {
    const admin = adminRepo(db);
    const canary = "admin-exa-CANARY-5f4e3d2c1b0a";
    const rowan = userRepo(db, B);

    const exa0 = (await admin.getProviderConfigs()).find(
      (item) => item.provider === "exa",
    )!;
    expect(exa0).toMatchObject({
      enabled: true,
      credentialConfigured: false,
      version: 1,
    });

    const configured = await admin.setSponsoredCredential({
      provider: "exa",
      expectedVersion: 1,
      apiKey: canary,
    });
    expect(configured.version).toBe(2);
    expect(configured.credentialConfigured).toBe(true);
    expect(configured.maskedSuffix).toBeTruthy();
    expect(JSON.stringify(configured)).not.toContain(canary);
    expect(JSON.stringify(await db.getAll("meta"))).not.toContain(canary);

    // Configured provider is available for eligible sponsored users, and the
    // administrator's credential metadata is never exposed to them.
    let usage = await rowan.getUsageSummary();
    expect(
      usage.sponsorship.find((item) => item.provider === "exa")?.providerAvailable,
    ).toBe(true);
    expect(JSON.stringify(usage)).not.toContain("EXA•");
    expect(JSON.stringify(usage)).not.toContain(canary);
    expect(JSON.stringify(await admin.listUsers())).not.toContain(canary);

    const tested = await admin.testSponsoredCredential({ provider: "exa" });
    expect(tested).toMatchObject({ simulated: true, status: "simulated_pass" });
    expect(tested.message).toMatch(/No external request/i);
    expect(JSON.stringify(tested)).not.toContain(canary);

    // Stale version conflict after the simulated check bumped config version.
    await expect(
      admin.setProviderEnabled({
        provider: "exa",
        expectedVersion: 2,
        enabled: false,
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const current = (await admin.getProviderConfigs()).find(
      (item) => item.provider === "exa",
    )!;
    const disabled = await admin.setProviderEnabled({
      provider: "exa",
      expectedVersion: current.version,
      enabled: false,
    });
    expect(disabled).toMatchObject({ enabled: false });
    usage = await rowan.getUsageSummary();
    expect(
      usage.sponsorship.find((item) => item.provider === "exa")?.providerAvailable,
    ).toBe(false);

    const removed = await admin.removeSponsoredCredential({
      provider: "exa",
      expectedVersion: disabled.version,
    });
    expect(removed).toMatchObject({
      credentialConfigured: false,
      maskedSuffix: null,
    });
    expect(JSON.stringify(removed)).not.toContain(canary);
    expect(JSON.stringify(await db.getAll("meta"))).not.toContain(canary);

    // Simulated check on an unconfigured provider is rejected.
    await expect(
      admin.testSponsoredCredential({ provider: "exa" }),
    ).rejects.toMatchObject({ code: "validation" });

    const audit = await admin.listAudit();
    expect(audit.items.map((event) => event.action)).toEqual([
      "provider.credential_removed",
      "provider.disabled",
      "provider.credential_tested_simulated",
      "provider.credential_configured",
    ]);
    expect(JSON.stringify(audit)).not.toContain(canary);
    expect(JSON.stringify(audit)).not.toMatch(/apiKey/i);
  });

  it("validates and persists usage policies with concurrency recovery and audit", async () => {
    const admin = adminRepo(db);
    const initial = await admin.getUsagePolicy();
    expect(initial).toMatchObject({
      version: 1,
      globalDailyUnits: 1000,
      globalMonthlyUnits: 20000,
      updatedBy: ADMIN_ACCOUNT.userId,
    });
    const valid: UsagePolicyValues = {
      globalDailyUnits: 2000,
      globalMonthlyUnits: 40000,
      perUserDailyUnits: 10,
      perUserMonthlyUnits: 200,
      sponsoredDailyUnits: 50,
      sponsoredMonthlyUnits: 500,
      defaultConcurrencyLimit: 3,
      providerLimits: {
        exa: { dailyUnits: 900, monthlyUnits: 20000, maxConcurrent: 3 },
        groq: { dailyUnits: 800, monthlyUnits: 18000, maxConcurrent: 4 },
      },
    };
    const saved = await admin.updateUsagePolicy({
      expectedVersion: 1,
      policy: valid,
    });
    expect(saved).toMatchObject({ ...valid, version: 2 });
    expect(await admin.getUsagePolicy()).toMatchObject({ ...valid, version: 2 });

    const invalidPolicies: unknown[] = [
      { ...valid, globalDailyUnits: -1 },
      { ...valid, globalDailyUnits: "100" },
      { ...valid, globalDailyUnits: 1.5 },
      { ...valid, globalDailyUnits: 0 },
      { ...valid, globalMonthlyUnits: 1000 },
      { ...valid, perUserDailyUnits: 5000 },
      { ...valid, perUserMonthlyUnits: 40001 },
      { ...valid, sponsoredDailyUnits: 5000 },
      {
        ...valid,
        providerLimits: {
          ...valid.providerLimits,
          exa: { dailyUnits: 500, monthlyUnits: 100, maxConcurrent: 2 },
        },
      },
      {
        ...valid,
        providerLimits: {
          ...valid.providerLimits,
          groq: { dailyUnits: 0, monthlyUnits: 100, maxConcurrent: 2 },
        },
      },
      { ...valid, globalDailyUnits: 999_999_999_999 },
    ];
    for (const policy of invalidPolicies) {
      await expect(
        admin.updateUsagePolicy({
          expectedVersion: 2,
          policy: policy as never,
        }),
      ).rejects.toMatchObject({ code: "validation" });
    }
    expect(await admin.getUsagePolicy()).toMatchObject({ ...valid, version: 2 });

    await expect(
      admin.updateUsagePolicy({ expectedVersion: 1, policy: valid }),
    ).rejects.toMatchObject({ code: "conflict" });

    const next = await admin.updateUsagePolicy({
      expectedVersion: 2,
      policy: { ...valid, perUserDailyUnits: 12 },
    });
    expect(next.version).toBe(3);
    expect(next.perUserDailyUnits).toBe(12);

    const audit = await admin.listAudit({ action: "usage_policy.updated" });
    expect(audit.total).toBe(2);
    expect(audit.items[0]).toMatchObject({
      actorId: ADMIN_ACCOUNT.userId,
      targetType: "usage_policy",
      targetId: "global",
      metadata: {
        version: 3,
        globalDailyUnits: 2000,
        perUserDailyUnits: 12,
      },
    });
    expect(JSON.stringify(audit)).not.toMatch(/apiKey|token|password/i);
  });

  it("monitors redacted generation jobs with filters and revision conflict detection", async () => {
    const jobs: GenerationJobRecord[] = [];
    for (let index = 0; index < 13; index += 1) {
      jobs.push(jobRecord(index));
    }
    jobs.push(
      jobRecord(14, {
        state: "failed",
        safeErrorCode: "simulated_transient",
        retryable: true,
      }),
      jobRecord(15, {
        state: "failed",
        safeErrorCode: "fixture_unavailable",
        retryable: false,
        quotaState: "released",
      }),
      jobRecord(16, { state: "succeeded", quotaState: "consumed" }),
    );
    for (const job of jobs) {
      await db.put("generationJobs", job);
    }

    const admin = adminRepo(db);
    const first = await admin.listJobs({ limit: 5, offset: 0 });
    expect(first.items).toHaveLength(5);
    expect(first.total).toBe(16);
    expect(first.summary).toMatchObject({
      total: 16,
      active: 13,
      failed: 2,
      succeeded: 1,
      byErrorCode: { simulated_transient: 1, fixture_unavailable: 1 },
    });
    const serialized = JSON.stringify(first);
    expect(serialized).not.toContain("fixture-secret-canary");
    expect(serialized).not.toContain("cache-secret-canary");
    expect(serialized).not.toMatch(/safeSummary|rawContext|title|prompt/i);

    const failed = await admin.listJobs({ state: "failed", limit: 10 });
    expect(failed.total).toBe(2);
    expect(failed.items.every((item) => item.state === "failed")).toBe(true);
    expect(failed.items.map((item) => item.safeErrorCode).sort()).toEqual([
      "fixture_unavailable",
      "simulated_transient",
    ]);

    const second = await fetchConsistentListPage({
      pageSize: 5,
      offset: 5,
      expectedRevision: first.revision,
      expectedTotal: first.total,
      fetchPage: (offset, limit) => admin.listJobs({ limit, offset }),
    });
    expect(second.items).toHaveLength(5);
    expect(second.consistencyRevision).toBe(first.revision);

    // Simulate a concurrent job state update: the revision fingerprint changes
    // and stale continuation is rejected instead of silently skipping rows.
    const target = jobs[0];
    await db.put("generationJobs", {
      ...target,
      state: "failed",
      attempt: 2,
      safeErrorCode: "simulated_transient",
      retryable: true,
      updatedAt: "2026-12-22T09:59:59.000Z",
    });
    await expect(
      fetchConsistentListPage({
        pageSize: 5,
        offset: 5,
        expectedRevision: first.revision,
        expectedTotal: first.total,
        fetchPage: (offset, limit) => admin.listJobs({ limit, offset }),
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);
    const fresh = await admin.listJobs({ limit: 5, offset: 0 });
    expect(fresh.revision).not.toBe(first.revision);
    expect(fresh.summary.failed).toBe(3);

    // Regular users cannot inspect job summaries.
    await expect(
      adminRepo(db, A.userId).listJobs({ limit: 5 }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("audits are append-only, filterable, revision-consistent and secret-free", async () => {
    const admin = adminRepo(db);
    await admin.setUserStatus({
      userId: B.userId,
      expectedVersion: 1,
      status: "disabled",
    });
    await admin.setProviderEnabled({
      provider: "exa",
      expectedVersion: 1,
      enabled: false,
    });
    await admin.setSponsorship({
      userId: B.userId,
      provider: "groq",
      active: false,
      expectedVersion: 1,
    });
    const first = await admin.listAudit({ limit: 2, offset: 0 });
    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(first.revision).toBe(3);
    const second = await admin.listAudit({ limit: 2, offset: 2 });
    expect(second.items).toHaveLength(1);
    expect(second.revision).toBe(first.revision);

    // New admin action bumps the audit revision; stale continuation rejects.
    await admin.setSponsorship({
      userId: B.userId,
      provider: "groq",
      active: true,
      expectedVersion: 2,
      dailyUnits: 20,
      monthlyUnits: 200,
      concurrencyLimit: 2,
    });
    await expect(
      fetchConsistentListPage({
        pageSize: 2,
        offset: 2,
        expectedRevision: first.revision,
        expectedTotal: first.total,
        fetchPage: (offset, limit) => admin.listAudit({ limit, offset }),
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);

    const filtered = await admin.listAudit({ action: "sponsorship.granted" });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]).toMatchObject({
      targetType: "sponsor_grant",
      targetId: `${B.userId}:groq`,
    });
    const byActor = await admin.listAudit({ actorId: ADMIN_ACCOUNT.userId });
    expect(byActor.total).toBe(4);
    const otherActor = await admin.listAudit({ actorId: demoIds.userA });
    expect(otherActor.total).toBe(0);
    expect(JSON.stringify(await admin.listAudit({ limit: 100 }))).not.toMatch(
      /apiKey|password|token|secret/i,
    );
  });
});
