import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

import { createHarness } from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-10");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, shotDir);
const {
  consoleErrors,
  log,
  freshPage,
  readStore,
  queryCacheEntries,
  openDemoControls,
  shot,
} = harness;

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  workspaceB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
};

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

async function waitForIncludes(page, selector, expected, timeout = 15_000) {
  await page.waitForFunction(
    ({ selector, expected }) => {
      const element = document.querySelector(selector);
      return (element?.textContent ?? "").includes(expected);
    },
    { selector, expected },
    { timeout },
  );
}

async function statNumber(page, key) {
  const text = await page.getByTestId(`profile-stat-${key}`).textContent();
  const match = (text ?? "").match(/\d+/);
  assert.ok(match, `stat ${key} must expose a number, got ${text}`);
  return Number(match[0]);
}


async function signInWithQuickAccount(page, username) {
  if (!page.url().includes("/login")) {
    await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  }
  const signedIn = await page.getByTestId("login-signed-in").isVisible().catch(() => false);
  if (signedIn) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(400);
  }
  await page.getByTestId(`login-demo-account-${username}`).waitFor({ timeout: 15_000 });
  await page.getByTestId(`login-demo-account-${username}`).click();
  await page.waitForFunction(
    () => !window.location.pathname.startsWith("/login"),
    undefined,
    { timeout: 20_000 },
  );
  await page.waitForLoadState("networkidle");
}

async function setThemeCard(page, name) {
  const section = page.locator('section[aria-labelledby="appearance-heading"]');
  await section.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.waitForFunction(
    (expected) => document.documentElement.dataset.theme === expected,
    name.toLowerCase(),
    { timeout: 5_000 },
  );
}

/* ------------------------------------------------------------------------- */
/* Scenario A: Profile editing, statistics, collections, activity, conflicts */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe10-profile");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Researcher identity" }).waitFor({
    timeout: 20_000,
  });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Avery Chen");

  assert.equal(await statNumber(page, "observations"), 10);
  assert.equal(await statNumber(page, "selfObservations"), 4);
  assert.equal(await statNumber(page, "connections"), 8);
  assert.equal(await statNumber(page, "selfStrings"), 5);
  assert.equal(await statNumber(page, "researchEntries"), 1);
  assert.equal(await statNumber(page, "notes"), 0);
  assert.equal(await statNumber(page, "checklists"), 0);
  assert.equal(await statNumber(page, "collections"), 0);
  assert.ok((await page.getByTestId("profile-email").textContent()).includes("avery@symposium.test"));
  log("FE-10 profile statistics reflect seeded persisted workspace records");

  // Keyboard-accessible profile editing and persistence across reload.
  const editButton = page.getByTestId("profile-edit-button");
  await editButton.focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("Display name").waitFor();
  await page.getByLabel("Display name").fill("Avery Chen Verified");
  await page.getByLabel("Username").fill("avery.verified");
  await page.getByLabel("Biography").fill("Verified biography persisted across reloads.");
  await page.getByLabel("Avatar reference").fill("avatars/avery-monogram");
  await page.getByTestId("profile-save-button").click();
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Avery Chen Verified");
  await page.reload({ waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Avery Chen Verified");
  await waitForIncludes(page, '[data-testid="profile-username"]', "@avery.verified");
  assert.ok(
    (await page.getByTestId("profile-bio").textContent()).includes(
      "Verified biography persisted across reloads.",
    ),
  );
  assert.ok(await page.getByTestId("profile-avatar-reference").isVisible());

  // Cross-tab profile conflict and recovery from the latest persisted version.
  await page.getByTestId("profile-edit-button").click();
  await page.getByLabel("Biography").fill("Stale first tab biography.");

  const page2 = await context.newPage();
  harness.watch(page2, "fe10-profile-tab2");
  await page2.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await waitForIncludes(page2, '[data-testid="profile-display-name"]', "Avery Chen Verified");
  await page2.getByTestId("profile-edit-button").click();
  await page2.getByLabel("Biography").fill("Second tab biography.");
  await page2.getByTestId("profile-save-button").click();
  await waitForIncludes(page2, '[data-testid="profile-bio"]', "Second tab biography.");

  await page.getByTestId("profile-save-button").click();
  await page.getByRole("alert").filter({ hasText: "changed in another tab" }).waitFor({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Reload latest" }).click();
  await page.waitForFunction(
    () =>
      document.querySelector("#profile-bio-input")?.value ===
      "Second tab biography.",
    undefined,
    { timeout: 10_000 },
  );
  await page.getByTestId("profile-save-button").click();
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Avery Chen Verified");
  assert.ok(
    (await page.getByTestId("profile-bio").textContent()).includes(
      "Second tab biography.",
    ),
  );
  await page2.close();
  log("FE-10 profile edit persists; cross-tab stale edit recovers via reload latest");

  // Collections on the profile update stats and activity via the real UI.
  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByLabel("New collection name").fill("Profile verification collection");
  await page.getByLabel("New collection description").fill("Created from the profile surface.");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByTestId("collection-detail").waitFor({ timeout: 10_000 });
  await page.waitForFunction(
    () => {
      const text =
        document.querySelector('[data-testid="profile-stat-collections"]')?.textContent ??
        "";
      const match = text.match(/\d+/);
      return Boolean(match) && Number(match[0]) === 1;
    },
    undefined,
    { timeout: 15_000 },
  );
  await waitForIncludes(page, '[data-testid="profile-activity-list"]', "Collection Created");
  log("FE-10 profile collections update persisted statistics and recent activity");

  // Stat link navigates to the associated research surface.
  await page.getByTestId("profile-stat-notes").click();
  await page.getByRole("heading", { name: "Research notebook" }).waitFor({
    timeout: 20_000,
  });
  await page.goBack({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Researcher identity" }).waitFor();

  await shot(page, "profile-desktop.png");
  await context.close();
}

/* ------------------------------------------------------------------------- */
/* Scenario B: Settings, themes, preferences conflict, credentials, usage    */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe10-settings");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Workspace configuration" }).waitFor({
    timeout: 20_000,
  });
  const appearance = page.locator('section[aria-labelledby="appearance-heading"]');
  assert.equal(
    await appearance.getByRole("group", { name: "Appearance theme" }).getByRole("button").count(),
    3,
  );
  await setThemeCard(page, "Sand");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Workspace configuration" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "sand");
  await setThemeCard(page, "Pearl");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "pearl");
  await setThemeCard(page, "Obsidian");
  await setThemeCard(page, "Sand");
  log("FE-10 settings appearance integrates existing themes and survives reload");

  // Preferences save and persist.
  await page.getByTestId("settings-version").waitFor();
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 1");
  await page.locator("#settings-language").selectOption("hi");
  await page.locator("#settings-cache-reuse").uncheck();
  await page.locator("#settings-notify-generation").check();
  await page.locator("#settings-export-activity").check();
  await page.getByTestId("settings-save-button").click();
  await waitForIncludes(page, '[data-testid="settings-save-feedback"]', "Preferences saved (version 2)");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Workspace configuration" }).waitFor();
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 2");
  assert.equal(await page.locator("#settings-language").inputValue(), "hi");
  assert.equal(await page.locator("#settings-cache-reuse").isChecked(), false);
  assert.equal(await page.locator("#settings-notify-generation").isChecked(), true);
  assert.equal(await page.locator("#settings-export-activity").isChecked(), true);
  log("FE-10 preferences persist across reload with stored version");

  // Cross-tab settings conflict and recovery.
  await page.locator("#settings-notify-weekly").check();

  const page2 = await context.newPage();
  harness.watch(page2, "fe10-settings-tab2");
  await page2.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page2, '[data-testid="settings-version"]', "Version 2");
  await page2.locator("#settings-language").selectOption("es");
  await page2.getByTestId("settings-save-button").click();
  await waitForIncludes(page2, '[data-testid="settings-save-feedback"]', "Preferences saved (version 3)");

  await page.getByTestId("settings-save-button").click();
  await page.getByTestId("settings-reload-latest").waitFor({ timeout: 10_000 });
  const conflictAlerts = await page.getByRole("alert").allTextContents();
  assert.ok(
    conflictAlerts.some(
      (text) =>
        text.includes("Settings changed") &&
        text.includes("Reload the latest version"),
    ),
  );
  await page.getByTestId("settings-reload-latest").click();
  await waitForIncludes(page, '[data-testid="settings-save-feedback"]', "Latest saved settings loaded.");
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 3");
  assert.equal(await page.locator("#settings-language").inputValue(), "es");
  await page.locator("#settings-notify-weekly").check();
  await page.getByTestId("settings-save-button").click();
  await waitForIncludes(page, '[data-testid="settings-save-feedback"]', "Preferences saved (version 4)");
  await page2.close();
  log("FE-10 settings stale save surfaces conflict and recovers by reloading latest");

  // Private BYOK credentials: write-only input, canary absence, simulated test,
  // replacement and removal.
  const canary = "sk-fe10-browser-CANARY-9f8e7d6c5b4a";
  const replacement = "sk-fe10-browser-REPLACED-1a2b3c4d";
  await page.locator("#credential-input-exa").fill(canary);
  await page.getByTestId("credential-save-exa").click();
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Configured");
  assert.equal(await page.locator("#credential-input-exa").inputValue(), "");
  const pageTextAfterSave = await page.locator("body").innerText();
  assert.ok(!pageTextAfterSave.includes(canary));
  const cacheText = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!cacheText.includes(canary), "credential canary leaked into query cache");
  const storageText = await page.evaluate(() =>
    JSON.stringify({
      local: { ...localStorage },
      session: { ...sessionStorage },
    }),
  );
  assert.ok(!storageText.includes(canary), "credential canary leaked into web storage");
  const storeDump = await dumpAllStores(page);
  assert.ok(!JSON.stringify(storeDump).includes(canary), "credential canary leaked into IndexedDB");

  await page.getByTestId("credential-test-exa").click();
  await waitForIncludes(page, '[data-testid="credential-test-result"]', "No provider request was sent");
  assert.ok(
    (await page.getByTestId("credential-test-result").textContent()).includes("Simulated"),
  );
  assert.ok(!(await page.locator("body").innerText()).includes(canary));

  await page.locator("#credential-input-exa").fill(replacement);
  await page.getByTestId("credential-save-exa").click();
  await page.waitForFunction(
    () => document.querySelector("#credential-input-exa")?.value === "",
    undefined,
    { timeout: 15_000 },
  );
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Configured");
  assert.equal(await page.locator("#credential-input-exa").inputValue(), "");
  const replacedText = await page.locator("body").innerText();
  assert.ok(!replacedText.includes(canary));
  assert.ok(!replacedText.includes(replacement));
  const secondDump = await dumpAllStores(page);
  assert.ok(!JSON.stringify(secondDump).includes(canary));
  assert.ok(!JSON.stringify(secondDump).includes(replacement));
  assert.ok(!JSON.stringify(await queryCacheEntries(page)).includes(replacement));

  await page.getByTestId("credential-remove-exa").click();
  await page.getByRole("button", { name: "Remove credential" }).click();
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Not configured");
  log("FE-10 BYOK credentials are write-only; canaries never leak into UI, cache, storage or IndexedDB");

  // Usage and sponsorship user-facing honesty.
  await waitForIncludes(page, '[data-testid="usage-quota-remaining"]', "5");
  await waitForIncludes(page, '[data-testid="sponsorship-status-exa"]', "Not configured");
  const usageText = (await page.locator("section", { has: page.locator("#settings-usage-heading") }).innerText()).toLowerCase();
  assert.ok(usageText.includes("simulated demo generation allowance"));
  assert.ok(usageText.includes("not production usage") || usageText.includes("no live provider usage"));
  const exaSponsor = (await page.getByTestId("sponsorship-status-exa").textContent()) ?? "";
  assert.ok(exaSponsor.includes("Not sponsored"));
  assert.ok(exaSponsor.includes("Not configured"));
  const groqSponsor = (await page.getByTestId("sponsorship-status-groq").textContent()) ?? "";
  assert.ok(groqSponsor.includes("Not sponsored"));
  assert.ok(groqSponsor.includes("Provider enabled"));
  log("FE-10 usage and sponsorship distinguish simulated quota from live accounting");

  // Export preview and downloaded JSON apply the same authorized projection:
  // locked Stage 2 text and post-reveal sources are excluded while permitted
  // pre-reveal and revealed content remain available.
  const lockedSourceCanaries = [
    "POST_REVEAL_SOURCE_CANARY",
    "https://example.org/synthetic/light-revealed",
    "This source must not appear in a locked response.",
  ];
  await page.getByTestId("open-export-preview").click();
  await page.getByTestId("export-preview-json").waitFor({ timeout: 15_000 });
  const exportText = await page.getByTestId("export-preview-json").innerText();
  assert.ok(exportText.includes("symposium.export.v1"));
  assert.ok(!exportText.includes("STAGE2_CANARY_DO_NOT_LEAK"));
  for (const locked of lockedSourceCanaries) {
    assert.ok(!exportText.includes(locked), `locked source canary leaked in preview: ${locked}`);
  }
  assert.ok(exportText.includes("Waves: a synthetic primer"));
  assert.ok(exportText.includes("Post-reveal source: spectral decomposition"));
  assert.ok(!exportText.includes(canary));
  assert.ok(!exportText.includes(replacement));

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-download-button").click(),
  ]);
  const downloadPath = await download.path();
  assert.ok(downloadPath, "download path must be available");
  const downloadedText = fs.readFileSync(downloadPath, "utf8");
  assert.ok(downloadedText.includes("symposium.export.v1"));
  assert.ok(downloadedText.includes("Waves: a synthetic primer"));
  assert.ok(downloadedText.includes("Post-reveal source: spectral decomposition"));
  assert.ok(!downloadedText.includes("STAGE2_CANARY_DO_NOT_LEAK"));
  for (const locked of lockedSourceCanaries) {
    assert.ok(
      !downloadedText.includes(locked),
      `locked source canary leaked in downloaded bytes: ${locked}`,
    );
  }
  assert.ok(!downloadedText.includes(canary));
  assert.ok(!downloadedText.includes(replacement));
  await page.getByRole("button", { name: "Close" }).last().click();
  log("FE-10 export preview and downloaded JSON exclude locked Stage 2 sources and credentials");

  // Revealed-Stage-2 privacy preference consistently removes revealed content,
  // post-reveal sources/links and reveal metadata from preview and download.
  await page.locator("#settings-export-stage2").uncheck();
  await page.getByTestId("settings-save-button").click();
  await waitForIncludes(page, '[data-testid="settings-save-feedback"]', "Preferences saved (version 5)");
  await page.getByTestId("open-export-preview").click();
  await page.getByTestId("export-preview-json").waitFor({ timeout: 15_000 });
  const closedPreviewText = await page.getByTestId("export-preview-json").innerText();
  assert.ok(closedPreviewText.includes("Waves: a synthetic primer"));
  assert.ok(!closedPreviewText.includes("Post-reveal source: spectral decomposition"));
  assert.ok(!closedPreviewText.includes('"visibility": "post_reveal"'));
  assert.ok(!closedPreviewText.includes('"stage2Included": true'));
  assert.ok(!closedPreviewText.includes("STAGE2_CANARY_DO_NOT_LEAK"));
  for (const locked of lockedSourceCanaries) {
    assert.ok(!closedPreviewText.includes(locked));
  }
  const [closedDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-download-button").click(),
  ]);
  const closedDownloadText = fs.readFileSync(await closedDownload.path(), "utf8");
  assert.ok(closedDownloadText.includes("Waves: a synthetic primer"));
  assert.ok(!closedDownloadText.includes("Post-reveal source: spectral decomposition"));
  assert.ok(!closedDownloadText.includes('"visibility": "post_reveal"'));
  assert.ok(!closedDownloadText.includes("STAGE2_CANARY_DO_NOT_LEAK"));
  for (const locked of lockedSourceCanaries) {
    assert.ok(!closedDownloadText.includes(locked));
  }
  await page.getByRole("button", { name: "Close" }).last().click();
  log("FE-10 revealed-Stage-2 export preference applies consistently to preview and download");

  await shot(page, "settings-desktop.png");

  // Demo account deletion reset with confirmation.
  await page.getByTestId("open-delete-account").click();
  await page.getByTestId("delete-account-confirmation").fill("DELETE");
  await page.getByTestId("delete-account-confirm").click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  await page.getByTestId("login-email").waitFor({ timeout: 20_000 });
  await signInWithQuickAccount(page, "avery.chen");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Avery Chen");
  assert.equal(await statNumber(page, "collections"), 0);
  log("FE-10 demo account deletion requires confirmation, resets data and signs out");
  await context.close();
}

/* ------------------------------------------------------------------------- */
/* Scenario C: Auth flows, protected routes, account isolation, mobile        */
/* ------------------------------------------------------------------------- */
{
  const { context, page } = await freshPage("fe10-auth");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Workspace configuration" }).waitFor({
    timeout: 20_000,
  });
  const canary = "sk-fe10-isolation-CANARY-abcdef012345";
  await page.locator("#credential-input-exa").fill(canary);
  await page.getByTestId("credential-save-exa").click();
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Configured");
  await page.locator("#settings-language").selectOption("hi");
  await page.getByTestId("settings-save-button").click();
  await waitForIncludes(page, '[data-testid="settings-save-feedback"]', "Preferences saved (version 2)");

  // Sign out clears actor scope and protected routes reject direct access.
  await page.getByTestId("settings-sign-out").click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  await page.getByTestId("login-email").waitFor();
  const cacheAfterSignOut = await queryCacheEntries(page);
  assert.equal(cacheAfterSignOut.length, 0, "query cache must be cleared on sign out");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/login\?next=(%2F|\/)profile/, { timeout: 20_000 });
  assert.equal(await page.getByRole("heading", { name: "Researcher identity" }).count(), 0);

  // Invalid credentials/validation errors.
  await page.getByTestId("login-email").fill("nobody@symposium.test");
  await page.getByTestId("login-password").fill("demo-value");
  await page.getByTestId("login-submit").click();
  await waitForIncludes(page, '[data-testid="login-error"]', "No demo account matches");

  // Account recovery is explicitly simulated and callback never renders tokens.
  await page.goto(`${baseUrl}/reset-password`, { waitUntil: "networkidle" });
  await page.getByTestId("reset-email").fill("avery@symposium.test");
  await page.getByTestId("reset-submit").click();
  await waitForIncludes(page, '[data-testid="reset-result"]', "sends no email");
  assert.ok((await page.getByTestId("reset-result").innerText()).includes("Simulated only"));
  await page.goto(`${baseUrl}/callback?type=recovery&code=SECRET-CODE-CANARY`, {
    waitUntil: "networkidle",
  });
  await page.getByTestId("callback-status").waitFor();
  assert.ok(!(await page.locator("body").innerText()).includes("SECRET-CODE-CANARY"));
  log("FE-10/FE-11 auth recovery is honest and callback never exposes tokens");

  // Sign in as Rowan: no cache leakage from Avery, default preferences, sponsor.
  await signInWithQuickAccount(page, "rowan.diaz");
  const rowanCache = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!rowanCache.includes(IDS.userA), "Avery data leaked into Rowan query cache");
  assert.ok(!rowanCache.includes(IDS.workspaceA));
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "Rowan Diaz");
  assert.equal(await statNumber(page, "observations"), 0);
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 1");
  assert.equal(await page.locator("#settings-language").inputValue(), "en");
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Not configured");
  assert.equal(await page.locator("#credential-input-exa").inputValue(), "");
  await waitForIncludes(page, '[data-testid="sponsorship-status-groq"]', "Sponsored");
  const groqSponsor = (await page.getByTestId("sponsorship-status-groq").textContent()) ?? "";
  assert.ok(groqSponsor.includes("20 units/day"));
  assert.ok(groqSponsor.includes("200 units/month"));
  assert.ok(groqSponsor.includes("2 concurrent jobs"));
  assert.ok(!(await page.locator("body").innerText()).includes(canary));
  log("FE-10 account switching isolates caches, settings, credentials and sponsorship");

  // Back to Avery: persisted preferences and personal credential metadata remain.
  await signInWithQuickAccount(page, "avery.chen");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 2");
  assert.equal(await page.locator("#settings-language").inputValue(), "hi");
  await waitForIncludes(page, '[data-testid="credential-card-exa"]', "Configured");
  assert.ok(!(await page.locator("body").innerText()).includes(canary));

  // Actor switch while an export preview is open: the old actor's export
  // dialog/data must not remain visible, and caches must clear.
  await page.getByTestId("open-export-preview").click();
  await page.getByTestId("export-preview-json").waitFor({ timeout: 15_000 });
  const averyPreview = await page.getByTestId("export-preview-json").innerText();
  assert.ok(averyPreview.includes("Waves: a synthetic primer"));
  assert.ok(!averyPreview.includes("STAGE2_CANARY_DO_NOT_LEAK"));

  // Cross-tab account change updates this tab, clears actor-scoped caches and
  // isolates the new account's preferences.
  const tab2 = await context.newPage();
  harness.watch(tab2, "fe10-cross-tab");
  await tab2.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await openDemoControls(tab2);
  await tab2.getByRole("button", { name: /Rowan Diaz/ }).first().click();
  await tab2.waitForTimeout(1500);
  await waitForIncludes(page, '[data-testid="settings-account-email"]', "rowan@symposium.test");
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 1");
  assert.equal(await page.locator("#settings-language").inputValue(), "en");
  const crossTabCache = JSON.stringify(await queryCacheEntries(page));
  assert.ok(!crossTabCache.includes(IDS.userA), "previous actor leaked after cross-tab switch");
  assert.ok(!crossTabCache.includes(IDS.workspaceA));
  assert.equal(await page.getByTestId("export-preview-json").count(), 0);
  assert.ok(!(await page.locator("body").innerText()).includes("Waves: a synthetic primer"));
  await tab2.close();
  log("FE-10 cross-tab account switch clears caches and isolates the new actor");

  await signInWithQuickAccount(page, "avery.chen");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="settings-version"]', "Version 2");

  // Session expiry returns to sign in with an explicit expired state.
  await page.evaluate(() => window.__SYMPOSIUM_DEMO__.auth.expire());
  await page.waitForURL(/\/login\?expired=1/, { timeout: 20_000 });
  await waitForIncludes(page, '[data-testid="login-expired-notice"]', "session expired");
  await signInWithQuickAccount(page, "avery.chen");
  log("FE-10 expired session redirects to sign-in and restores authorized access");

  // Registration creates a regular user with its own isolated empty workspace.
  await page.goto(`${baseUrl}/register`, { waitUntil: "networkidle" });
  await page.getByTestId("register-email").fill("newbie@symposium.test");
  await page.getByTestId("register-username").fill("newbie.user");
  await page.getByTestId("register-workspace").fill("Newbie private workspace");
  await page.getByTestId("register-password").fill("DemoPass1234");
  await page.getByTestId("register-submit").click();
  await page.waitForURL(/\/home/, { timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  const metaAfterRegister = await readStore(page, "meta");
  assert.ok(!JSON.stringify(metaAfterRegister).includes("DemoPass1234"));
  const localAfterRegister = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  assert.ok(!localAfterRegister.includes("DemoPass1234"));
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await waitForIncludes(page, '[data-testid="profile-display-name"]', "newbie.user");
  assert.equal(await statNumber(page, "observations"), 0);
  assert.equal(
    await page.getByRole("link", { name: "Administration" }).count(),
    0,
    "regular user must not see administration navigation",
  );
  log("FE-10 registration creates a regular account with isolated empty workspace");

  // Mobile layouts for profile and settings.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Researcher identity" }).waitFor();
  const profileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(profileOverflow <= 2, `profile mobile overflow ${profileOverflow}px`);
  await shot(page, "profile-mobile.png");
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Workspace configuration" }).waitFor();
  const settingsOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(settingsOverflow <= 2, `settings mobile overflow ${settingsOverflow}px`);
  await shot(page, "settings-mobile.png");
  log("FE-10 profile and settings mobile layouts avoid horizontal overflow");

  await context.close();
}

assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(" | ")}`);
await browser.close();
console.log("FE-10 browser verification passed.");
