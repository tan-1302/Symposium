import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "@playwright/test";

import { createHarness } from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-11");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, shotDir);
const { consoleErrors, log, freshPage, queryCacheEntries, shot } = harness;

const IDS = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  workspaceB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  adminUser: "33333333-3333-4333-8333-333333333333",
  observationFourier: "10000000-0000-4000-8000-000000000005",
};

async function waitForIncludes(page, selector, expected, timeout = 20_000) {
  await page.waitForFunction(
    ({ selector, expected }) => {
      const element = document.querySelector(selector);
      return (element?.textContent ?? "").includes(expected);
    },
    { selector, expected },
    { timeout },
  );
}


async function dumpAllStores(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return {};
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const result = {};
    for (const storeName of [...db.objectStoreNames]) {
      result[storeName] = await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const request = tx.objectStore(storeName).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    db.close();
    return result;
  });
}

async function goAdmin(page, tab = "overview") {
  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Administrative overview" }).waitFor({
    timeout: 20_000,
  });
  if (tab !== "overview") {
    await page.getByTestId(`admin-tab-${tab}`).click();
    await page.getByRole("tabpanel").waitFor({ timeout: 10_000 });
  }
}

async function signOutToLogin(page) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  const signedIn = await page
    .getByTestId("login-signed-in")
    .isVisible()
    .catch(() => false);
  if (signedIn) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(300);
  }
  await page.getByTestId("login-email").waitFor({ timeout: 15_000 });
}

async function signInQuick(page, username, expectedPath = null) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  const signedIn = await page
    .getByTestId("login-signed-in")
    .isVisible()
    .catch(() => false);
  if (signedIn) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(300);
  }
  await page.getByTestId(`login-demo-account-${username}`).waitFor({
    timeout: 15_000,
  });
  await page.getByTestId(`login-demo-account-${username}`).click();
  if (expectedPath) {
    await page.waitForFunction(
      (path) => window.location.pathname === path,
      expectedPath,
      { timeout: 20_000 },
    );
  } else {
    await page.waitForFunction(
      () => !window.location.pathname.startsWith("/login"),
      undefined,
      { timeout: 20_000 },
    );
  }
  await page.waitForLoadState("networkidle");
}

async function seedAccounts(page, count) {
  await page.evaluate(async (count) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["meta"], "readwrite");
    const store = tx.objectStore("meta");
    const requestValue = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const base = Date.parse("2026-12-21T09:00:00.000Z");
    for (let index = 0; index < count; index += 1) {
      const pad = String(index).padStart(12, "0");
      const username = `researcher${String(index).padStart(2, "0")}`;
      const createdAt = new Date(base + index * 1000).toISOString();
      const account = {
        userId: `66666666-6666-4666-8666-${pad}`,
        email: `${username}@symposium.test`,
        username,
        displayName: `Researcher ${String(index).padStart(2, "0")}`,
        workspaceId: `77777777-7777-4777-8777-${pad}`,
        workspaceName: `Research workspace ${index}`,
        platformRole: "user",
        status: "active",
        version: 1,
        createdAt,
        updatedAt: createdAt,
      };
      await requestValue(
        store.put({ key: `fe10:account:${account.userId}`, value: account }),
      );
    }
    const revisionKey = "fe10:admin-revision:accounts";
    const revisionRecord = await requestValue(store.get(revisionKey));
    const current =
      revisionRecord?.value && typeof revisionRecord.value.revision === "number"
        ? revisionRecord.value.revision
        : 0;
    await requestValue(
      store.put({
        key: revisionKey,
        value: {
          kind: "admin-revision",
          dataset: "accounts",
          revision: current + 1,
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, count);
}

async function seedJobs(page, count) {
  return page.evaluate(async (count) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const ids = [];
    const base = Date.parse("2026-12-21T12:00:00.000Z");
    const tx = db.transaction(["generationJobs"], "readwrite");
    const store = tx.objectStore("generationJobs");
    for (let index = 0; index < count; index += 1) {
      const id = `88888888-8888-4888-8888-${String(index).padStart(12, "0")}`;
      ids.push(id);
      const created = new Date(base + index * 1000).toISOString();
      const failed = index >= count - 2;
      store.put({
        id,
        workspaceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        requestedBy: "22222222-2222-4222-8222-222222222222",
        operation: index % 3 === 0 ? "connection" : "observation",
        target: {
          type: index % 3 === 0 ? "connection" : "observation",
          id: "10000000-0000-4000-8000-000000000005",
        },
        targetVersion: 1,
        memberSnapshot: null,
        fixtureKey: "fixture-browser-CANARY-secret-prompt",
        state: failed ? "failed" : "queued",
        attempt: 1,
        maxAttempts: 3,
        safeErrorCode: failed ? "simulated_transient" : null,
        retryable: failed,
        result: null,
        revisionId: null,
        cacheStatus: "miss",
        cacheKey: "cache-browser-CANARY-secret",
        quotaUnits: 1,
        quotaState: failed ? "released" : "reserved",
        quotaPeriodKey: "2026-12-21",
        createdAt: created,
        updatedAt: created,
        startedAt: null,
        completedAt: null,
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return ids;
  }, count);
}

async function seedAudits(page, count) {
  await page.evaluate(async (count) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["meta"], "readwrite");
    const store = tx.objectStore("meta");
    const requestValue = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const revisionKey = "fe10:admin-revision:audit";
    const revisionRecord = await requestValue(store.get(revisionKey));
    let revision =
      revisionRecord?.value && typeof revisionRecord.value.revision === "number"
        ? revisionRecord.value.revision
        : 0;
    const base = Date.now() + 60_000;
    for (let index = 0; index < count; index += 1) {
      revision += 1;
      const createdAt = new Date(base + index * 1000).toISOString();
      const id = `99999999-9999-4999-8999-${String(index).padStart(12, "0")}`;
      const event = {
        id,
        actorId: "33333333-3333-4333-8333-333333333333",
        action: "provider.enabled",
        targetType: "provider",
        targetId: `seeded-provider-${index}`,
        metadata: { provider: "exa", enabled: true, seeded: true },
        createdAt,
      };
      await requestValue(
        store.put({
          key: `fe10:audit:${createdAt}:${String(revision).padStart(12, "0")}:${id}`,
          value: event,
        }),
      );
    }
    await requestValue(
      store.put({
        key: revisionKey,
        value: {
          kind: "admin-revision",
          dataset: "audit",
          revision,
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, count);
}

async function setPersistedAccountStatus(page, userId, status, broadcast) {
  await page.evaluate(
    async ({ userId, status, broadcast }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(["meta"], "readwrite");
      const store = tx.objectStore("meta");
      const requestValue = (request) =>
        new Promise((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const key = `fe10:account:${userId}`;
      const record = await requestValue(store.get(key));
      const account = record.value;
      await requestValue(
        store.put({
          key,
          value: {
            ...account,
            status,
            version: account.version + 1,
            updatedAt: new Date().toISOString(),
          },
        }),
      );
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
      if (broadcast) {
        const channel = new BroadcastChannel("symposium.account.status.v1");
        channel.postMessage({
          kind: "account-status",
          userId,
          status,
          at: new Date().toISOString(),
        });
        await new Promise((resolve) => setTimeout(resolve, 100));
        channel.close();
      }
    },
    { userId, status, broadcast },
  );
}

/* ------------------------------------------------------------------------- */
/* Scenario A: protected admin boundary and accurate overview                */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe11-access");
  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.getByTestId("admin-access-denied").waitFor({ timeout: 20_000 });
  assert.equal(
    await page.getByRole("heading", { name: "Administrative overview" }).count(),
    0,
  );
  assert.equal(
    (await queryCacheEntries(page)).filter(
      (entry) => Array.isArray(entry.queryKey) && entry.queryKey[0] === "admin",
    ).length,
    0,
    "regular user must not trigger administrative queries",
  );
  await shot(page, "admin-access-denied.png");
  log("FE-11 regular workspace owner denied admin route; no admin queries fire");

  await signOutToLogin(page);
  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/login\?next=(%2F|\/)admin/, { timeout: 20_000 });
  await page.getByTestId("login-email").waitFor();
  await page.getByTestId("login-demo-account-morgan.admin").waitFor({
    timeout: 15_000,
  });
  await page.getByTestId("login-demo-account-morgan.admin").click();
  await page.getByRole("heading", { name: "Administrative overview" }).waitFor({
    timeout: 20_000,
  });
  await waitForIncludes(page, '[data-testid="admin-overview-users"]', "3");
  const overviewText = await page.getByTestId("admin-overview-sponsorship").textContent();
  assert.ok(overviewText.includes("1"));
  assert.ok(overviewText.includes("groq: 1 active / 1 user"));
  const providersText = await page.getByTestId("admin-overview-providers").textContent();
  assert.ok(providersText.includes("exa"));
  assert.ok(providersText.includes("groq"));
  assert.ok(providersText.includes("Unavailable"));
  assert.ok(providersText.includes("Available"));
  const healthText = await page.locator("body").textContent();
  assert.ok(healthText.includes("liveProviderHealth") || healthText.includes("Live Provider Health") || /Live Provider Health/i.test(healthText));
  assert.ok(await page.getByTestId("admin-overview-audit-empty").isVisible());
  assert.ok(await page.getByRole("navigation", { name: /primary/i }).count() === 0);
  await shot(page, "admin-overview-desktop.png");
  log("FE-11 admin sign-in restores protected route; overview reflects persisted mock data honestly");

  // Admin navigation link appears in the workstation sidebar only for admins.
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Administration" }).click();
  await page.getByRole("heading", { name: "Administrative overview" }).waitFor({
    timeout: 20_000,
  });
  await context.close();
}

/* ------------------------------------------------------------------------- */
/* Scenario B: users, sponsorship, providers, policies, monitoring & audit   */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe11-admin");
  await signInQuick(page, "morgan.admin");
  await goAdmin(page, "users");

  await seedAccounts(page, 25);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Administrative overview" }).waitFor({
    timeout: 20_000,
  });
  await page.getByTestId("admin-tab-users").click();
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "of 28 matching users");
  assert.equal(await page.locator('[data-testid^="admin-user-row-"]').count(), 10);
  await page.getByTestId("admin-users-load-more").click();
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 20 of 28");
  await page.getByTestId("admin-users-load-more").click();
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 28 of 28");
  assert.equal(await page.locator('[data-testid^="admin-user-row-"]').count(), 28);
  log("FE-11 user listing uses bounded pages and loads large list to completion");

  await page.getByTestId("admin-user-search").fill("researcher17");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  assert.ok(await page.getByTestId("admin-user-row-researcher17").isVisible());
  await page.getByTestId("admin-user-search").fill("");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "of 28 matching users");

  await page.getByTestId("admin-user-sponsorship-filter").selectOption("sponsored");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  assert.ok(await page.getByTestId("admin-user-row-rowan.diaz").isVisible());
  await page.getByTestId("admin-user-sponsorship-filter").selectOption("all");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "of 28 matching users");
  await page.getByTestId("admin-user-search").fill("rowan.diaz");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");

  // Disable then re-enable a user with confirmation and audit.
  await page.getByTestId("admin-user-toggle-rowan.diaz").click();
  await page.getByTestId("admin-status-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "disabled");
  await waitForIncludes(page, '[data-testid="admin-user-row-rowan.diaz"]', "disabled");
  await page.getByTestId("admin-user-toggle-rowan.diaz").click();
  await page.getByTestId("admin-status-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "active");
  await page.getByTestId("admin-user-search").fill("");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "of 28 matching users");
  log("FE-11 user disable/enable requires confirmation, persists and updates audit");

  // Sponsorship: reject invalid limits, then grant and revoke.
  await page.getByTestId("admin-user-search").fill("researcher00");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  await page.getByTestId("admin-user-manage-researcher00").click();
  await page.getByTestId("sponsor-provider").waitFor();
  await page.getByTestId("sponsor-daily").fill("-1");
  await page.getByTestId("sponsor-grant-button").click();
  assert.equal(await page.getByTestId("sponsor-confirm-panel").count(), 0);
  assert.ok((await page.getByRole("dialog").innerText()).includes("positive whole number"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  await page.getByTestId("admin-user-search").fill("rowan.diaz");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  await page.getByTestId("admin-user-manage-rowan.diaz").click();
  await page.getByTestId("sponsor-provider").selectOption("exa");
  await page.getByTestId("sponsor-daily").fill("10");
  await page.getByTestId("sponsor-monthly").fill("100");
  await page.getByTestId("sponsor-concurrency").fill("2");
  await page.getByTestId("sponsor-grant-button").click();
  await page.getByTestId("sponsor-confirm-panel").waitFor();
  await page.getByTestId("sponsor-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "Granted exa sponsorship");
  await waitForIncludes(page, '[data-testid="admin-user-row-rowan.diaz"]', "exa: active");
  assert.ok(
    (await page.getByTestId("admin-user-feedback").textContent()).includes(
      "No administrator privileges were granted",
    ),
  );

  await page.getByTestId("admin-user-manage-rowan.diaz").click();
  await page.getByTestId("sponsor-provider").selectOption("exa");
  await page.getByTestId("sponsor-revoke-button").click();
  await page.getByTestId("sponsor-confirm-panel").waitFor();
  await page.getByTestId("sponsor-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "Revoked exa sponsorship");
  await waitForIncludes(page, '[data-testid="admin-user-row-rowan.diaz"]', "exa: revoked");
  log("FE-11 sponsorship validation, grant/revoke confirmation and audit state persist");

  // Provider configuration: write-only admin canary, simulated check, toggle,
  // two-tab conflict recovery, removal.
  await page.getByTestId("admin-tab-providers").click();
  await page.getByTestId("admin-provider-card-exa").waitFor();
  await waitForIncludes(page, '[data-testid="admin-provider-card-exa"]', "No credential");
  const adminCanary = "admin-fe11-browser-CANARY-7c1d2e3f4a5b";
  await page.getByTestId("admin-provider-credential-input-exa").fill(adminCanary);
  await page.getByTestId("admin-provider-credential-save-exa").click();
  await waitForIncludes(page, '[data-testid="admin-provider-feedback"]', "discarded");
  assert.equal(
    await page.getByTestId("admin-provider-credential-input-exa").inputValue(),
    "",
  );
  await waitForIncludes(page, '[data-testid="admin-provider-card-exa"]', "Available");
  assert.ok(
    (await page.getByTestId("admin-provider-masked-exa").textContent()).startsWith("EXA•"),
  );
  assert.ok(!(await page.locator("body").innerText()).includes(adminCanary));
  const providerCache = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!providerCache.includes(adminCanary));
  const providerStores = await dumpAllStores(page);
  assert.ok(!JSON.stringify(providerStores).includes(adminCanary));
  const webStorage = await page.evaluate(() =>
    JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
  );
  assert.ok(!webStorage.includes(adminCanary));
  await page.getByTestId("admin-provider-test-exa").click();
  await waitForIncludes(
    page,
    '[data-testid="admin-provider-test-result"]',
    "No external request was sent",
  );
  assert.ok(
    (await page.getByTestId("admin-provider-test-result").textContent()).includes(
      "Simulated",
    ),
  );
  log("FE-11 admin provider credential input is write-only; canary never leaks; validation is simulated");

  // Cross-tab provider conflict recovery.
  await page.getByTestId("admin-provider-toggle-groq").click();
  await page.getByTestId("admin-provider-toggle-confirm").waitFor();
  const page2 = await context.newPage();
  harness.watch(page2, "fe11-admin-tab2");
  await goAdmin(page2, "providers");
  await page2.getByTestId("admin-provider-card-groq").waitFor();
  await page2.getByTestId("admin-provider-toggle-groq").click();
  await page2.getByTestId("admin-provider-toggle-confirm").click();
  await waitForIncludes(page2, '[data-testid="admin-provider-feedback"]', "disabled");
  await page.getByTestId("admin-provider-toggle-confirm").click();
  await page.getByTestId("admin-provider-dialog-reload").waitFor({ timeout: 10_000 });
  assert.ok(
    (await page.getByRole("dialog").innerText()).includes("changed in another session"),
  );
  await page.getByTestId("admin-provider-dialog-reload").click();
  await waitForIncludes(page, '[data-testid="admin-provider-feedback"]', "Latest provider configuration loaded.");
  await waitForIncludes(page, '[data-testid="admin-provider-card-groq"]', "Disabled");
  await page2.close();
  await page.getByTestId("admin-provider-toggle-groq").click();
  await page.getByTestId("admin-provider-toggle-confirm").click();
  await waitForIncludes(page, '[data-testid="admin-provider-feedback"]', "enabled");
  await waitForIncludes(page, '[data-testid="admin-provider-card-groq"]', "Available");
  log("FE-11 concurrent provider changes surface conflict and recover from latest config");

  // Remove Exa credential with confirmation.
  await page.getByTestId("admin-provider-credential-remove-exa").click();
  await page.getByTestId("admin-provider-remove-confirm").click();
  await waitForIncludes(page, '[data-testid="admin-provider-feedback"]', "removed");
  await waitForIncludes(page, '[data-testid="admin-provider-card-exa"]', "No credential");
  assert.equal(await page.getByTestId("admin-provider-masked-exa").textContent(), "—");
  assert.ok(!JSON.stringify(await dumpAllStores(page)).includes(adminCanary));

  // Usage policy validation, persistence and two-tab conflict.
  await page.getByTestId("admin-tab-policies").click();
  await waitForIncludes(page, '[data-testid="policy-version"]', "Version 1");
  const policyText = await page.locator("body").innerText();
  assert.ok(/Live usage, billing and provider health: unavailable/i.test(policyText));
  assert.ok(policyText.includes("not approved production billing policy"));

  await page.getByTestId("policy-globalDailyUnits").fill("-5");
  await page.getByTestId("policy-save-button").click();
  await waitForIncludes(page, '[data-testid="policy-error"]', "Rejected");
  assert.ok((await page.locator("body").innerText()).includes("positive whole number"));
  await page.getByTestId("policy-globalDailyUnits").fill("abc");
  await page.getByTestId("policy-save-button").click();
  await waitForIncludes(page, '[data-testid="policy-error"]', "Rejected");
  await page.getByTestId("policy-globalDailyUnits").fill("50000");
  await page.getByTestId("policy-save-button").click();
  await waitForIncludes(page, '[data-testid="policy-error"]', "Rejected");
  assert.ok(!(await page.getByTestId("policy-save-feedback").isVisible().catch(() => false)));
  assert.ok((await page.getByTestId("policy-version").textContent()).includes("Version 1"));

  const validPolicy = {
    "policy-globalDailyUnits": "1500",
    "policy-globalMonthlyUnits": "30000",
    "policy-perUserDailyUnits": "10",
    "policy-perUserMonthlyUnits": "200",
    "policy-sponsoredDailyUnits": "30",
    "policy-sponsoredMonthlyUnits": "400",
    "policy-defaultConcurrencyLimit": "3",
    "policy-exaDailyUnits": "700",
    "policy-exaMonthlyUnits": "15000",
    "policy-exaMaxConcurrent": "3",
    "policy-groqDailyUnits": "800",
    "policy-groqMonthlyUnits": "16000",
    "policy-groqMaxConcurrent": "4",
  };
  for (const [testId, value] of Object.entries(validPolicy)) {
    await page.getByTestId(testId).fill(value);
  }
  await page.getByTestId("policy-save-button").click();
  await waitForIncludes(page, '[data-testid="policy-save-feedback"]', "Usage policy saved as version 2");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Administrative overview" }).waitFor();
  await page.getByTestId("admin-tab-policies").click();
  await waitForIncludes(page, '[data-testid="policy-version"]', "Version 2");
  assert.equal(await page.getByTestId("policy-globalDailyUnits").inputValue(), "1500");
  assert.equal(await page.getByTestId("policy-defaultConcurrencyLimit").inputValue(), "3");
  log("FE-11 usage policy rejects negative/malformed/inconsistent limits and persists valid config");

  await page.getByTestId("policy-perUserDailyUnits").fill("12");
  const page3 = await context.newPage();
  harness.watch(page3, "fe11-admin-tab3");
  await goAdmin(page3, "policies");
  await waitForIncludes(page3, '[data-testid="policy-version"]', "Version 2");
  await page3.getByTestId("policy-perUserDailyUnits").fill("11");
  await page3.getByTestId("policy-save-button").click();
  await waitForIncludes(page3, '[data-testid="policy-save-feedback"]', "version 3");
  await page.getByTestId("policy-save-button").click();
  await page.getByTestId("policy-reload-latest").waitFor({ timeout: 10_000 });
  await page.getByTestId("policy-reload-latest").click();
  await waitForIncludes(page, '[data-testid="policy-save-feedback"]', "Latest usage policy loaded.");
  await waitForIncludes(page, '[data-testid="policy-version"]', "Version 3");
  assert.equal(await page.getByTestId("policy-perUserDailyUnits").inputValue(), "11");
  await page3.close();
  log("FE-11 concurrent policy update surfaces conflict and reloads latest version");

  // Monitoring: redacted jobs, filters, load more and concurrent mutation recovery.
  const jobIds = await seedJobs(page, 12);
  await page.getByTestId("admin-tab-monitoring").click();
  await page.getByTestId("admin-health").waitFor({ timeout: 15_000 });
  const healthPanel = await page.getByTestId("admin-health").textContent();
  assert.ok(/Indexeddb Local Demo/i.test(healthPanel));
  assert.ok(/Unavailable/i.test(healthPanel));
  await waitForIncludes(page, '[data-testid="admin-jobs-count"]', "Showing 10 of 12 matching jobs.");
  assert.ok(!(await page.locator("body").innerText()).includes("fixture-browser-CANARY"));
  assert.ok(!(await page.locator("body").innerText()).includes("cache-browser-CANARY"));
  await waitForIncludes(page, '[data-testid="admin-error-summary"]', "Simulated Transient");

  // Mutate a loaded job concurrently, then continue pagination.
  await page.evaluate(async (id) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["generationJobs"], "readwrite");
    const store = tx.objectStore("generationJobs");
    const record = await new Promise((resolve, reject) => {
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    store.put({
      ...record,
      state: "failed",
      attempt: 2,
      safeErrorCode: "simulated_transient",
      retryable: true,
      updatedAt: new Date(Date.now() + 5000).toISOString(),
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, jobIds[9]);
  await page.getByTestId("admin-jobs-load-more").click();
  await page.waitForFunction(
    () => {
      const countText =
        document.querySelector('[data-testid="admin-jobs-count"]')?.textContent ?? "";
      const conflict =
        document.querySelector('[data-testid="admin-jobs-conflict-reload"]');
      return countText.includes("Showing 12 of 12") || Boolean(conflict);
    },
    undefined,
    { timeout: 20_000 },
  );
  if (await page.getByTestId("admin-jobs-conflict-reload").isVisible().catch(() => false)) {
    await page.getByTestId("admin-jobs-conflict-reload").click();
    await waitForIncludes(page, '[data-testid="admin-jobs-count"]', "Showing 10 of 12");
    if (await page.getByTestId("admin-jobs-load-more").isVisible().catch(() => false)) {
      await page.getByTestId("admin-jobs-load-more").click();
    }
  }
  await waitForIncludes(page, '[data-testid="admin-jobs-count"]', "Showing 12 of 12");
  const jobRows = await page.locator('[data-testid^="admin-job-row-"]').evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-testid")),
  );
  assert.equal(new Set(jobRows).size, 12);
  assert.equal(jobRows.length, 12);
  assert.ok(!(await page.locator("body").innerText()).includes("fixture-browser-CANARY"));

  await page.getByTestId("admin-jobs-state-filter").selectOption("failed");
  await waitForIncludes(page, '[data-testid="admin-jobs-count"]', "Showing 3 of 3");
  await page.getByTestId("admin-jobs-state-filter").selectOption("all");
  await waitForIncludes(page, '[data-testid="admin-jobs-count"]', "of 12 matching jobs");
  log("FE-11 job monitoring is redacted, filtered and recovers from concurrent job mutation");

  // Audit pagination, filter, revision conflict safety and safe metadata.
  await seedAudits(page, 18);
  const auditSection = page.locator('section[aria-labelledby="admin-audit-heading"]');
  await auditSection.getByRole("button", { name: "Refresh" }).click();
  await page.waitForFunction(
    () => {
      const text =
        document.querySelector('[data-testid="admin-audit-count"]')?.textContent ?? "";
      const match = text.match(/Showing (\d+) of (\d+)/);
      return Boolean(match) && Number(match[2]) > 15;
    },
    undefined,
    { timeout: 15_000 },
  );
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (await page.getByTestId("admin-audit-conflict-reload").isVisible().catch(() => false)) {
      await page.getByTestId("admin-audit-conflict-reload").click();
      await page.waitForTimeout(500);
      continue;
    }
    const progress = await page.getByTestId("admin-audit-count").textContent();
    const shown = Number(progress?.match(/Showing (\d+)/)?.[1] ?? "0");
    const total = Number(progress?.match(/of (\d+)/)?.[1] ?? "0");
    if (shown >= total && total > 15) break;
    if (await page.getByTestId("admin-audit-load-more").isVisible().catch(() => false)) {
      await page.getByTestId("admin-audit-load-more").click();
      await page.waitForTimeout(600);
    }
  }
  const finalAudit = await page.getByTestId("admin-audit-count").textContent();
  const finalShown = Number(finalAudit?.match(/Showing (\d+)/)?.[1] ?? "0");
  const finalTotal = Number(finalAudit?.match(/of (\d+)/)?.[1] ?? "0");
  assert.ok(finalTotal > 15);
  assert.equal(finalShown, finalTotal);
  const auditActionText = await page.getByTestId("admin-audit-list").textContent();
  assert.ok(auditActionText.includes("Provider Enabled"));
  assert.ok(auditActionText.includes("Sponsorship Granted"));
  assert.ok(auditActionText.includes("User Disabled"));
  assert.ok(!auditActionText.includes(adminCanary));
  assert.ok(!auditActionText.includes("fixture-browser-CANARY"));
  assert.ok(!auditActionText.toLowerCase().includes("apikey"));

  await page.getByTestId("admin-audit-action-filter").selectOption("provider.enabled");
  await waitForIncludes(page, '[data-testid="admin-audit-list"]', "Provider Enabled");
  const seededRows = await page.getByTestId("admin-audit-list").locator("li").count();
  assert.ok(seededRows > 0 && seededRows <= 15);
  await page.getByTestId("admin-audit-action-filter").selectOption("all");
  log("FE-11 audit list filters, paginates and contains only safe metadata");

  // Keyboard tab navigation and mobile layout.
  await page.getByTestId("admin-tab-overview").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="admin-tab-users"]')
        ?.getAttribute("aria-selected") === "true",
    undefined,
    { timeout: 5_000 },
  );
  await page.keyboard.press("End");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="admin-tab-monitoring"]')
        ?.getAttribute("aria-selected") === "true",
    undefined,
    { timeout: 5_000 },
  );
  await page.getByTestId("admin-tab-overview").click();
  await shot(page, "admin-overview-desktop.png");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  const adminOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(adminOverflow <= 2, `admin mobile overflow ${adminOverflow}px`);
  await shot(page, "admin-overview-mobile.png");
  await page.getByTestId("admin-tab-policies").click();
  await page.getByTestId("policy-save-button").waitFor();
  const policyOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(policyOverflow <= 2, `admin policies mobile overflow ${policyOverflow}px`);
  await context.close();
  log("FE-11 admin tabs support keyboard navigation and mobile layouts avoid overflow");
}

/* ------------------------------------------------------------------------- */
/* Scenario C: sponsorship reflected in user experience, no admin escalation  */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe11-sponsorship-reflection");
  await signInQuick(page, "morgan.admin");
  await goAdmin(page, "providers");
  const adminCanary = "admin-fe11-sponsor-CANARY-4d5e6f7a8b9c";
  await page.getByTestId("admin-provider-credential-input-exa").fill(adminCanary);
  await page.getByTestId("admin-provider-credential-save-exa").click();
  await waitForIncludes(page, '[data-testid="admin-provider-feedback"]', "discarded");

  await page.getByTestId("admin-tab-users").click();
  await page.getByTestId("admin-user-search").fill("rowan.diaz");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  await page.getByTestId("admin-user-manage-rowan.diaz").click();
  await page.getByTestId("sponsor-provider").selectOption("exa");
  await page.getByTestId("sponsor-daily").fill("10");
  await page.getByTestId("sponsor-monthly").fill("100");
  await page.getByTestId("sponsor-concurrency").fill("2");
  await page.getByTestId("sponsor-grant-button").click();
  await page.getByTestId("sponsor-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "Granted exa sponsorship");

  await signInQuick(page, "rowan.diaz");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="sponsorship-status-exa"]', "Sponsored");
  const exaText = await page.getByTestId("sponsorship-status-exa").textContent();
  assert.ok(exaText.includes("10 units/day"));
  assert.ok(exaText.includes("100 units/month"));
  assert.ok(exaText.includes("2 concurrent jobs"));
  const rowanBody = await page.locator("body").innerText();
  assert.ok(!rowanBody.includes(adminCanary));
  assert.ok(!rowanBody.includes("EXA•"));
  log("FE-11 sponsorship grant is reflected in sponsored user's settings; admin credential metadata is not exposed");

  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.getByTestId("admin-access-denied").waitFor({ timeout: 20_000 });
  assert.equal(
    await page.getByRole("heading", { name: "Administrative overview" }).count(),
    0,
  );
  const sponsoredCache = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!sponsoredCache.includes(IDS.adminUser));
  log("FE-11 sponsored user cannot open administration or trigger admin queries");

  await signInQuick(page, "morgan.admin");
  await goAdmin(page, "users");
  await page.getByTestId("admin-user-search").fill("rowan.diaz");
  await waitForIncludes(page, '[data-testid="admin-users-count"]', "Showing 1 of 1");
  await page.getByTestId("admin-user-manage-rowan.diaz").click();
  await page.getByTestId("sponsor-provider").selectOption("exa");
  await page.getByTestId("sponsor-revoke-button").click();
  await page.getByTestId("sponsor-confirm-panel").waitFor();
  await page.getByTestId("sponsor-confirm-button").click();
  await waitForIncludes(page, '[data-testid="admin-user-feedback"]', "Revoked exa sponsorship");

  await signInQuick(page, "rowan.diaz");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="sponsorship-status-exa"]', "Sponsorship revoked");
  log("FE-11 sponsorship revocation is reflected in user-facing settings");
  await context.close();
}

/* ------------------------------------------------------------------------- */
/* Scenario D: disabled-account browser lifecycle and cache invalidation     */
/* ------------------------------------------------------------------------- */
{
  // Disable with prompt cross-tab notification while the account has protected
  // graph data loaded/cached.
  const { context, page } = await freshPage("fe11-disabled-notify");
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.getByTestId("graph-page-status").waitFor({ timeout: 20_000 });
  await page.waitForFunction(
    () => {
      const status = document.querySelector('[data-testid="graph-page-status"]');
      return Number(status?.getAttribute("data-total-nodes") ?? "0") > 0;
    },
    undefined,
    { timeout: 20_000 },
  );
  const cacheBefore = JSON.stringify(await queryCacheEntries(page));
  assert.ok(cacheBefore.includes("graph"), "positive control: graph cache populated before disable");
  const otherTab = await context.newPage();
  harness.watch(otherTab, "fe11-disabled-admin-source");
  await otherTab.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await setPersistedAccountStatus(otherTab, IDS.userA, "disabled", true);
  await page.waitForURL(/\/login\?expired=1/, { timeout: 20_000 });
  await waitForIncludes(page, '[data-testid="login-expired-notice"]', "session expired");
  // Cached protected data must be cleared and absent from rendered output.
  assert.equal((await queryCacheEntries(page)).length, 0, "query cache must clear on disablement");
  const loginBody = await page.locator("body").innerText();
  assert.ok(!loginBody.includes("Fourier Analysis"));
  assert.ok(!loginBody.includes("Researcher identity"));
  // Disabled account cannot sign in again.
  await page.getByTestId("login-email").fill("avery@symposium.test");
  await page.getByTestId("login-password").fill("demo-value");
  await page.getByTestId("login-submit").click();
  await waitForIncludes(page, '[data-testid="login-error"]', "disabled");
  // Switching to another active account works and is isolated.
  await page.getByTestId("login-demo-account-rowan.diaz").waitFor({ timeout: 15_000 });
  await page.getByTestId("login-demo-account-rowan.diaz").click();
  await page.waitForFunction(
    () => !window.location.pathname.startsWith("/login"),
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForLoadState("networkidle");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Rowan Diaz");
  const rowanCache = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!rowanCache.includes(IDS.userA));
  assert.ok(!rowanCache.includes(IDS.workspaceA));
  await otherTab.close();
  await context.close();
  log("FE-11 disabled account with cross-tab notification loses cached access, cannot sign in, and active account switch works");

  // Disable WITHOUT notification: explicit session restoration, SPA protected
  // navigation, full page reload, and explicit reauthentication policy.
  const second = await freshPage("fe11-disabled-no-notify");
  const target = second.page;
  await target.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await target.getByTestId("graph-page-status").waitFor({ timeout: 20_000 });
  await target.waitForFunction(
    () => {
      const status = document.querySelector('[data-testid="graph-page-status"]');
      return Number(status?.getAttribute("data-total-nodes") ?? "0") > 0;
    },
    undefined,
    { timeout: 20_000 },
  );

  // 1) Disable silently, then trigger authoritative session restoration.
  await setPersistedAccountStatus(target, IDS.userA, "disabled", false);
  await target.evaluate(() => window.__SYMPOSIUM_DEMO__.auth.restore());
  await target.waitForURL(/\/login\?expired=1/, { timeout: 20_000 });
  assert.equal((await queryCacheEntries(target)).length, 0);
  assert.ok(!(await target.locator("body").innerText()).includes("Fourier Analysis"));

  // 2) Re-enable requires explicit sign-in; then disable silently again and
  // attempt an SPA navigation to a protected route with cached data present.
  await setPersistedAccountStatus(target, IDS.userA, "active", false);
  await target.getByTestId("login-demo-account-avery.chen").waitFor({ timeout: 15_000 });
  await target.getByTestId("login-demo-account-avery.chen").click();
  await target.waitForFunction(
    () => !window.location.pathname.startsWith("/login"),
    undefined,
    { timeout: 20_000 },
  );
  await target.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await target.getByTestId("graph-page-status").waitFor({ timeout: 20_000 });
  await target.waitForFunction(
    () => {
      const status = document.querySelector('[data-testid="graph-page-status"]');
      return Number(status?.getAttribute("data-total-nodes") ?? "0") > 0;
    },
    undefined,
    { timeout: 20_000 },
  );
  await setPersistedAccountStatus(target, IDS.userA, "disabled", false);
  // Navigate directly to another protected route (if focus/visibility
  // revalidation has not already invalidated the session, exercise the SPA
  // route-change revalidation path).
  await target.evaluate(() => {
    const notesLink = document.querySelector('a[href="/notes"]');
    if (notesLink instanceof HTMLElement) notesLink.click();
  });
  await target.waitForURL(/\/login\?expired=1/, { timeout: 20_000 });
  await waitForIncludes(target, '[data-testid="login-expired-notice"]', "session expired");
  assert.equal((await queryCacheEntries(target)).length, 0);
  assert.ok(!(await target.locator("body").innerText()).includes("Research notebook"));

  // 3) Full page reload of a protected route after disablement fails closed.
  await target.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await target.waitForURL(/\/login\?expired=1/, { timeout: 20_000 });
  await waitForIncludes(target, '[data-testid="login-expired-notice"]', "session expired");
  assert.ok(!(await target.locator("body").innerText()).includes("Fourier Analysis"));

  // 4) Re-enable + explicit sign-in restores legitimate access.
  await setPersistedAccountStatus(target, IDS.userA, "active", false);
  await target.getByTestId("login-demo-account-avery.chen").waitFor({ timeout: 15_000 });
  await target.getByTestId("login-demo-account-avery.chen").click();
  await target.waitForFunction(
    () => !window.location.pathname.startsWith("/login"),
    undefined,
    { timeout: 20_000 },
  );
  await target.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await target.getByTestId("graph-page-status").waitFor({ timeout: 20_000 });
  await target.waitForFunction(
    () => {
      const status = document.querySelector('[data-testid="graph-page-status"]');
      return Number(status?.getAttribute("data-total-nodes") ?? "0") > 0;
    },
    undefined,
    { timeout: 20_000 },
  );
  await second.context.close();
  log("FE-11 disabled account without notification fails closed on restore, SPA navigation and reload; explicit re-auth restores access");
}

assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(" | ")}`);
await browser.close();
console.log("FE-11 browser verification passed.");
