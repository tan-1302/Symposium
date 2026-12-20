import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-06-r1");
fs.mkdirSync(shotDir, { recursive: true });

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  workspaceB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  wave: "10000000-0000-4000-8000-000000000003",
  fourier: "10000000-0000-4000-8000-000000000005",
  evolution: "10000000-0000-4000-8000-000000000010",
  signal: "10000000-0000-4000-8000-000000000006",
  lightMusic: "20000000-0000-4000-8000-000000000001",
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
const consoleErrors = [];
const results = [];

const log = (message) => {
  results.push(message);
  console.log(`PASS ${message}`);
};

function watch(page, label) {
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(`${label} console: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(`${label} pageerror: ${error.message}`);
  });
  page.on("dialog", (dialog) => {
    void dialog.accept();
  });
}

function activeWorkspace(page) {
  return page.locator(
    '[data-testid="connection-workspace"]:visible, [data-testid="observation-workspace"]:visible',
  );
}

async function waitReady(page) {
  await page
    .locator(
      '[data-testid="connection-workspace"][data-workspace-state="ready"]:visible, [data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
    )
    .waitFor({ timeout: 30_000 });
  await page.waitForTimeout(350);
}

async function gotoWorkspace(page, type, id) {
  const route = type === "observation" ? "observations" : "connections";
  await page.goto(`${baseUrl}/${route}/${id}`, { waitUntil: "networkidle" });
  await waitReady(page);
}

async function waitForGraph(page) {
  await page
    .locator('[aria-label="Graph counts"]')
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(250);
}

async function gotoSection(page, id) {
  await activeWorkspace(page)
    .locator(`nav[aria-label="Workspace sections"] a[href="#${id}"]`)
    .click();
  await page.waitForTimeout(450);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(shotDir, name) });
}

async function readStore(page, storeName) {
  return page.evaluate(async (store) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return [];
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows;
  }, storeName);
}

async function readStores(page, storeNames) {
  return page.evaluate(async (stores) => {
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
    for (const store of stores) {
      result[store] = await new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    db.close();
    return result;
  }, storeNames);
}

async function putStore(page, storeName, record) {
  await page.evaluate(
    async ({ store, value }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      if (!names[0]) throw new Error("demo database not found");
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(value);
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { store: storeName, value: record },
  );
}

function firstParagraphText(content) {
  for (const block of content?.blocks ?? []) {
    if (block.type === "paragraph") {
      return (block.inlines ?? [])
        .map((inline) => inline.text ?? "")
        .join("")
        .trim();
    }
  }
  return "";
}

function stage2Signature(revision) {
  const first = firstParagraphText(revision?.stage2?.coreSolution);
  const second = firstParagraphText(revision?.stage2?.mechanism);
  return (first || second || "").slice(0, 80);
}

async function queryCacheEntries(page) {
  const entries = await page.evaluate(
    () => window.__SYMPOSIUM_DEMO__?.queryCache?.() ?? null,
  );
  assert.ok(
    Array.isArray(entries) && entries.length > 0,
    "BLOCKED: approved demo query-cache instrumentation is unavailable or empty",
  );
  return entries;
}

async function queryCacheText(page) {
  return JSON.stringify(await queryCacheEntries(page));
}

function assertNoCanary(haystack, canary, label) {
  assert.ok(!haystack.includes(canary), `${label} leaked canary "${canary}"`);
}

async function currentGenerationInfo(page) {
  return page.evaluate(() => {
    const element = document.querySelector('[data-testid="generation-status"]');
    if (!element) return null;
    return {
      id: element.getAttribute("data-job-id"),
      state: element.getAttribute("data-job-state"),
      attempt: element.getAttribute("data-job-attempt"),
      cacheStatus: element.getAttribute("data-job-cache-status"),
    };
  });
}

async function currentQuotaInfo(page) {
  return page.evaluate(() => {
    const element = document.querySelector('[data-testid="generation-quota"]');
    if (!element) return null;
    return {
      state: element.getAttribute("data-quota-state"),
      remaining: element.getAttribute("data-quota-remaining"),
      allowance: element.getAttribute("data-quota-allowance"),
      used: element.getAttribute("data-quota-used"),
      reserved: element.getAttribute("data-quota-reserved"),
      resetAt: element.getAttribute("data-quota-reset-at"),
    };
  });
}

async function waitForQuotaState(page, state, timeout = 12_000) {
  await page.waitForFunction(
    (target) =>
      document
        .querySelector('[data-testid="generation-quota"]')
        ?.getAttribute("data-quota-state") === target,
    state,
    { timeout },
  );
}

async function waitForGenerationStatus(
  page,
  timeout = 25_000,
  expectedJobId = null,
) {
  const deadline = Date.now() + timeout;
  const states = [];
  let jobId = null;
  let finalState = null;
  let cacheStatus = null;
  while (Date.now() < deadline) {
    const info = await currentGenerationInfo(page);
    if (info && (!expectedJobId || info.id === expectedJobId)) {
      if (info.id) jobId = info.id;
      if (info.cacheStatus) cacheStatus = info.cacheStatus;
      if (states[states.length - 1] !== info.state) states.push(info.state);
      if (["succeeded", "failed", "cancelled"].includes(info.state)) {
        finalState = info.state;
        break;
      }
    }
    await page.waitForTimeout(120);
  }
  assert.ok(
    finalState,
    `Generation did not reach a terminal state. Observed states: ${states.join(", ")}`,
  );
  return { states, finalState, jobId, cacheStatus };
}

async function waitForNewJobStatus(page, previousJobId, timeout = 25_000) {
  const deadline = Date.now() + timeout;
  let info = null;
  while (Date.now() < deadline) {
    const current = await currentGenerationInfo(page);
    if (current && current.id && current.id !== previousJobId) {
      info = current;
      break;
    }
    await page.waitForTimeout(100);
  }
  assert.ok(info, "A new generation job was not observed");
  return waitForGenerationStatus(page, timeout, info.id);
}

async function waitTabOutcome(page, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const state = await currentGenerationInfo(page);
    if (state && ["succeeded", "failed", "cancelled"].includes(state.state)) {
      return { type: state.state, jobId: state.id };
    }
    const quotaErrorVisible = await page.evaluate(() => {
      const alerts = Array.from(document.querySelectorAll('[role="alert"]'));
      return alerts.some((alert) =>
        (alert.textContent ?? "").includes(
          "Simulated demo generation allowance is exhausted",
        ),
      );
    });
    if (quotaErrorVisible && !state) {
      return { type: "quota_rejected" };
    }
    await page.waitForTimeout(150);
  }
  throw new Error("Timed out waiting for tab outcome");
}

async function waitSaved(page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 20_000 },
  );
}

async function createPersonalEntry(page, buttonName, title, body) {
  const workspace = activeWorkspace(page);
  await workspace.getByRole("button", { name: buttonName }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill(title);
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill(body);
  await waitSaved(page);
  await dialog.getByRole("button", { name: /^Save / }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
  await workspace.locator("article", { hasText: title }).first().waitFor({
    timeout: 12_000,
  });
}

async function revealStage2(page) {
  await gotoSection(page, "stage-2");
  const stage2 = activeWorkspace(page).locator("#stage-2");
  await stage2.getByRole("button", { name: "Reveal Stage 2" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Reveal Stage 2" }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForTimeout(400);
}

async function generateFromWorkspace(page) {
  await gotoSection(page, "stage-1");
  const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
  await panel.getByRole("button", { name: "Generate research", exact: true }).click();
}

async function regenerateFromWorkspace(page) {
  await gotoSection(page, "stage-1");
  const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
  await panel.getByRole("button", { name: "Regenerate research", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Create new revision" }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
}

async function retryAndWait(page) {
  const previous = await currentGenerationInfo(page);
  assert.ok(previous?.id, "Expected a failed generation job before retry");
  await activeWorkspace(page)
    .getByRole("button", { name: "Retry generation" })
    .click();
  const deadline = Date.now() + 15_000;
  let restarted = false;
  while (Date.now() < deadline) {
    const info = await currentGenerationInfo(page);
    if (
      info &&
      info.id === previous.id &&
      (info.attempt !== previous.attempt ||
        !["failed", "retry_wait"].includes(info.state))
    ) {
      restarted = true;
      break;
    }
    await page.waitForTimeout(100);
  }
  assert.ok(restarted, "Retry did not restart the generation job");
  return waitForGenerationStatus(page, 25_000, previous.id);
}

async function openPlaygroundCreate(page) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
  await page.locator('button:has-text("Create")').first().click();
  await page.waitForTimeout(350);
}

async function createObservationViaUI(page, title, { generate = false } = {}) {
  await openPlaygroundCreate(page);
  await page.locator("#create-observation-title").fill(title);
  await page.locator("#create-observation-summary").fill("Created for FE-06-R1 verification");
  if (generate) {
    await page.getByRole("button", { name: "Create & generate" }).click();
    await page.waitForURL(/\/observations\/[0-9a-f-]+$/, { timeout: 15_000 });
    const id = page.url().split("/").pop();
    await waitReady(page);
    return id;
  }
  await page.getByRole("button", { name: "Create Observation" }).click();
  await page.waitForTimeout(700);
  const observations = await readStore(page, "observations");
  const created = observations.find((item) => item.title === title);
  assert.ok(created, `Observation "${title}" should be persisted`);
  return created.id;
}

async function createConnectionViaUI(page, title, memberTitles) {
  await openPlaygroundCreate(page);
  await page
    .getByRole("group", { name: "Entity kind" })
    .getByRole("button", { name: "Connection", exact: true })
    .click();
  await page.waitForTimeout(250);
  for (const memberTitle of memberTitles) {
    await page.locator(`button[aria-label="Add ${memberTitle}"]`).click({ force: true });
    await page.waitForTimeout(150);
  }
  await page.locator("#create-connection-title").fill(title);
  await page.locator("#create-connection-summary").fill("Created for FE-06-R1 verification");
  await page.getByRole("button", { name: "Create Connection" }).click();
  await page.waitForTimeout(700);
  const connections = await readStore(page, "connections");
  const created = connections.find((item) => item.title === title);
  assert.ok(created, `Connection "${title}" should be persisted`);
  return created.id;
}

async function setQuotaAllowance(page, units) {
  await page.evaluate((value) => {
    window.__SYMPOSIUM_DEMO__.quota.setAllowance(value);
  }, units);
}

async function searchFor(page, term) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
  const search = page.locator('input[aria-label="Search workspace"]');
  await search.waitFor({ timeout: 10_000 });
  await search.fill(term);
  await page.waitForTimeout(1100);
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="option"]'))
      .map((option) => option.textContent ?? "")
      .join(" "),
  );
}

function quotaRecordFor(quotaRows, userId, periodKey) {
  return quotaRows.find(
    (record) => record.userId === userId && record.periodKey === periodKey,
  );
}

try {
  // =========================================================================
  // Scenario K — Quota lifecycle
  // =========================================================================
  {
    console.log("\n=== Scenario K: Quota lifecycle ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-K");
    await gotoWorkspace(page, "observation", IDS.music);
    await setQuotaAllowance(page, 2);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.quota.reset());
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await waitForQuotaState(page, "available");
    let quotaUi = await currentQuotaInfo(page);
    assert.equal(quotaUi.allowance, "2");
    assert.equal(quotaUi.remaining, "2");

    await createPersonalEntry(
      page,
      "New hypothesis",
      "Quota lifecycle personal research",
      "Personal hypothesis must remain accessible after quota exhaustion.",
    );
    const personalBefore = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
      ),
    );

    await generateFromWorkspace(page);
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "miss");
    await page.waitForTimeout(500);
    let stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "generationCache",
    ]);
    let quotaRecord = quotaRecordFor(stores.generationQuota, IDS.userA, "2026-12-19");
    if (!quotaRecord) {
      quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    }
    assert.ok(quotaRecord, "Quota record should be persisted");
    assert.equal(quotaRecord.allowance, 2);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    quotaUi = await currentQuotaInfo(page);
    assert.equal(quotaUi.state, "approaching");
    assert.equal(quotaUi.remaining, "1");
    assert.equal(quotaUi.used, "1");
    await shot(page, "quota-approaching.png");

    await gotoWorkspace(page, "observation", IDS.evolution);
    await generateFromWorkspace(page);
    progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    await page.waitForTimeout(500);
    await waitForQuotaState(page, "exhausted");
    quotaUi = await currentQuotaInfo(page);
    assert.equal(quotaUi.remaining, "0");
    assert.equal(quotaUi.used, "2");
    assert.equal(quotaUi.allowance, "2");
    const exhaustedPanelText = await activeWorkspace(page)
      .locator('[data-testid="generation-panel"]')
      .innerText();
    assert.ok(
      exhaustedPanelText.includes("Simulated demo allowance exhausted") ||
        exhaustedPanelText.includes("Simulated demo allowance is exhausted"),
    );
    assert.ok(exhaustedPanelText.includes("No real AI credits, provider balances or money"));
    await shot(page, "quota-exhausted.png");

    await gotoWorkspace(page, "observation", IDS.signal);
    await generateFromWorkspace(page);
    const rejection = await waitTabOutcome(page);
    assert.equal(rejection.type, "quota_rejected");
    const alertText = await activeWorkspace(page).locator('[role="alert"]').first().innerText();
    assert.ok(alertText.includes("Simulated demo generation allowance is exhausted"));
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "generationCache",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(
      stores.generationJobs.filter((job) => job.target.id === IDS.signal).length,
      0,
      "Quota rejection must not create a job",
    );
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.signal).length,
      0,
      "Quota rejection must not publish research",
    );

    // Existing research remains accessible and reveal still works.
    await gotoWorkspace(page, "observation", IDS.music);
    await gotoSection(page, "stage-1");
    const stage1Text = await activeWorkspace(page).locator("#stage-1").innerText();
    assert.ok(stage1Text.includes("Original problem"));
    await gotoSection(page, "personal-research");
    assert.ok(
      (await activeWorkspace(page).locator("#personal-research").innerText()).includes(
        "Quota lifecycle personal research",
      ),
    );
    await revealStage2(page);
    const reveals = await readStore(page, "reveals");
    assert.equal(
      reveals.filter((reveal) => reveal.entityId === IDS.music).length,
      1,
      "Reveal remains available while quota is exhausted",
    );

    // Reload preserves exhausted quota and existing research.
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await waitForQuotaState(page, "exhausted");
    quotaUi = await currentQuotaInfo(page);
    assert.equal(quotaUi.allowance, "2");
    assert.equal(quotaUi.used, "2");
    assert.equal(quotaUi.remaining, "0");
    const afterReloadStores = await readStores(page, [
      "generationQuota",
      "researchEntries",
    ]);
    const reloadedQuota = afterReloadStores.generationQuota.find(
      (record) => record.userId === IDS.userA,
    );
    assert.equal(reloadedQuota.used, 2);
    assert.equal(reloadedQuota.allowance, 2);
    assert.equal(
      JSON.stringify(
        afterReloadStores.researchEntries.filter(
          (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
        ),
      ),
      personalBefore,
    );
    await gotoSection(page, "stage-2");
    assert.ok(
      (await activeWorkspace(page).locator("#stage-2").innerText()).includes(
        "Stage 2 revealed",
      ),
    );

    // Demo recovery control resets the simulated allowance explicitly.
    await setQuotaAllowance(page, 2);
    await gotoSection(page, "stage-1");
    await activeWorkspace(page)
      .getByRole("button", { name: "Reset simulated quota (demo)" })
      .click();
    await waitForQuotaState(page, "available");
    quotaUi = await currentQuotaInfo(page);
    assert.equal(quotaUi.allowance, "2");
    assert.equal(quotaUi.remaining, "2");
    assert.equal(quotaUi.used, "0");
    const afterReset = await readStore(page, "generationQuota");
    const resetRecord = afterReset.find((record) => record.userId === IDS.userA);
    assert.equal(resetRecord.used, 0);
    assert.equal(resetRecord.reserved, 0);
    assert.equal(resetRecord.allowance, 2);
    log("Scenario K: Simulated quota lifecycle (available → approaching → exhausted → persisted reload → demo reset) verified with existing research preserved");
    await context.close();
  }

  // =========================================================================
  // Scenario L — Concurrent quota enforcement
  // =========================================================================
  {
    console.log("\n=== Scenario L: Concurrent quota enforcement ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const setup = await context.newPage();
    await setup.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await waitForGraph(setup);
    await setQuotaAllowance(setup, 1);
    await setup.evaluate(() => window.__SYMPOSIUM_DEMO__.quota.reset());
    await setup.waitForTimeout(300);
    await setup.close();

    const pageA = await context.newPage();
    const pageB = await context.newPage();
    watch(pageA, "scenario-L-A");
    watch(pageB, "scenario-L-B");
    await Promise.all([
      gotoWorkspace(pageA, "observation", IDS.signal),
      gotoWorkspace(pageB, "observation", IDS.wave),
    ]);
    await Promise.all([gotoSection(pageA, "stage-1"), gotoSection(pageB, "stage-1")]);
    await Promise.all([
      activeWorkspace(pageA)
        .locator('[data-testid="generation-panel"]')
        .getByRole("button", { name: "Generate research" })
        .click(),
      activeWorkspace(pageB)
        .locator('[data-testid="generation-panel"]')
        .getByRole("button", { name: "Generate research" })
        .click(),
    ]);
    const [outcomeA, outcomeB] = await Promise.all([
      waitTabOutcome(pageA),
      waitTabOutcome(pageB),
    ]);
    const outcomes = [outcomeA, outcomeB];
    const winners = outcomes.filter((outcome) => outcome.type === "succeeded");
    const rejected = outcomes.filter((outcome) => outcome.type === "quota_rejected");
    assert.equal(winners.length, 1, `Expected one winner, got ${JSON.stringify(outcomes)}`);
    assert.equal(rejected.length, 1, `Expected one quota rejection, got ${JSON.stringify(outcomes)}`);
    const winnerPage = outcomeA.type === "succeeded" ? pageA : pageB;
    await winnerPage.waitForTimeout(600);
    const stores = await readStores(pageA, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "generationCache",
    ]);
    const quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.ok(quotaRecord, "Quota record should be persisted");
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    assert.ok(quotaRecord.used <= quotaRecord.allowance, "Allowance must not be exceeded");
    assert.equal(stores.generationJobs.length, 1, "Only one job may be created");
    const winnerJob = stores.generationJobs[0];
    assert.equal(winnerJob.state, "succeeded");
    const winnerTargetId = winnerJob.target.id;
    const winnerRevisions = stores.revisions.filter(
      (revision) => revision.entityId === winnerTargetId,
    );
    assert.equal(winnerRevisions.length, 1);
    const loserTargetId = winnerTargetId === IDS.signal ? IDS.wave : IDS.signal;
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === loserTargetId).length,
      0,
    );
    assert.equal(
      stores.generationJobs.filter((job) => job.target.id === loserTargetId).length,
      0,
    );
    assert.equal(quotaRecord.workspaceUsage[IDS.workspaceA].used, 1);
    assert.equal(quotaRecord.workspaceUsage[IDS.workspaceA].reserved, 0);
    log("Scenario L: Two concurrent tabs competing for the final simulated allowance produced one job/revision and one typed quota rejection without exceeding allowance");
    await context.close();
  }

  // =========================================================================
  // Scenario M — Cache miss and cache hit
  // =========================================================================
  {
    console.log("\n=== Scenario M: Cache miss and cache hit ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-M");
    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await waitForGraph(page);
    await setQuotaAllowance(page, 1);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.quota.reset());

    const firstId = await createObservationViaUI(page, "Light", { generate: true });
    const missProgress = await waitForGenerationStatus(page);
    assert.equal(missProgress.finalState, "succeeded");
    assert.equal(missProgress.cacheStatus, "miss");
    assert.ok(
      missProgress.states.includes("retrieving") &&
        missProgress.states.includes("generating"),
      `Cache miss should run retrieval/generation phases: ${missProgress.states.join(", ")}`,
    );
    await page.waitForTimeout(600);
    let stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
      "sourceLinks",
    ]);
    assert.equal(stores.generationJobs.length, 1);
    assert.equal(stores.generationJobs[0].cacheStatus, "miss");
    assert.equal(stores.generationJobs[0].quotaUnits, 1);
    assert.equal(stores.generationJobs[0].quotaState, "consumed");
    const cacheEntry = stores.generationCache.find((record) => record.fixtureKey === "obs:light");
    assert.ok(cacheEntry, "Cache entry should be persisted after cache miss");
    assert.equal(cacheEntry.hitCount, 0);
    assert.equal(cacheEntry.policyVersion, "fe06-r1.1");
    let quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance, 1);

    await revealStage2(page);
    const firstReveals = (await readStore(page, "reveals")).filter(
      (reveal) => reveal.entityId === firstId,
    );
    assert.equal(firstReveals.length, 1);
    const firstRevision = stores.revisions.find((revision) => revision.entityId === firstId);
    assert.ok(firstRevision);
    const firstSourceIds = new Set(
      stores.sourceLinks
        .filter((link) => link.revisionId === firstRevision.id)
        .map((link) => link.sourceId),
    );

    // Second entity with the same normalized input gets a free cache hit even
    // though the simulated allowance is exhausted.
    const secondId = await createObservationViaUI(page, "  LIGHT  ", { generate: true });
    const hitProgress = await waitForGenerationStatus(page);
    assert.equal(hitProgress.finalState, "succeeded");
    assert.equal(hitProgress.cacheStatus, "hit");
    assert.ok(
      hitProgress.states.includes("validating") &&
        hitProgress.states.includes("publishing") &&
        !hitProgress.states.includes("retrieving") &&
        !hitProgress.states.includes("generating"),
      `Cache hit must skip retrieval/generation phases: ${hitProgress.states.join(", ")}`,
    );
    await page.waitForTimeout(600);
    assert.equal(await waitForQuotaState(page, "exhausted").then(() => true), true);
    const cacheBadge = await activeWorkspace(page)
      .locator('[data-testid="cache-status"]')
      .first();
    assert.equal(await cacheBadge.getAttribute("data-cache-status"), "hit");
    assert.ok(
      (await cacheBadge.innerText()).toLowerCase().includes("cache hit"),
    );
    const statusText = await activeWorkspace(page)
      .locator('[data-testid="generation-status"]')
      .innerText();
    assert.ok(statusText.includes("Skipped — valid cached result reused."));
    assert.ok(
      (await activeWorkspace(page).locator('[data-testid="generation-panel"]').innerText()).includes(
        "Simulated demo allowance exhausted",
      ) ||
        (await activeWorkspace(page).locator('[data-testid="generation-panel"]').innerText()).includes(
          "Simulated demo allowance is exhausted",
        ),
    );
    await shot(page, "cache-hit-exhausted-quota.png");

    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
      "sourceLinks",
      "reveals",
      "observations",
    ]);
    const secondJob = stores.generationJobs.find((job) => job.target.id === secondId);
    assert.ok(secondJob, "Cache hit job should be persisted");
    assert.equal(secondJob.cacheStatus, "hit");
    assert.equal(secondJob.state, "succeeded");
    assert.equal(secondJob.quotaUnits, 0);
    assert.equal(secondJob.quotaState, "none");
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 1, "Cache hit must not consume allowance");
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance, 1);
    const updatedCache = stores.generationCache.find(
      (record) => record.key === cacheEntry.key,
    );
    assert.equal(updatedCache.hitCount, 1);
    assert.ok(updatedCache.lastHitAt);
    const secondRevisions = stores.revisions.filter(
      (revision) => revision.entityId === secondId,
    );
    assert.equal(secondRevisions.length, 1, "Cache hit publishes a new immutable revision for its entity");
    const secondRevision = secondRevisions[0];
    assert.equal(secondRevision.revisionNo, 1);
    assert.equal(secondRevision.provenance.cacheStatus, "hit");
    const secondObservation = stores.observations.find((item) => item.id === secondId);
    assert.equal(secondObservation.activeRevisionId, secondRevision.id);
    const secondLinks = stores.sourceLinks.filter(
      (link) => link.revisionId === secondRevision.id,
    );
    assert.ok(secondLinks.length >= 2);
    for (const link of secondLinks) {
      assert.ok(!firstSourceIds.has(link.sourceId), "Cache hit must allocate fresh revision-local sources");
    }
    assert.equal(
      stores.reveals.filter((reveal) => reveal.entityId === secondId).length,
      0,
      "Cached revision must start locked without copied reveal records",
    );
    assert.equal(
      stores.reveals.filter((reveal) => reveal.entityId === firstId).length,
      1,
    );
    await gotoSection(page, "stage-2");
    const lockedStage2 = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(lockedStage2.includes("Stage 2 is locked"));
    assertNoCanary(lockedStage2, stage2Signature(secondRevision), "Cache hit locked Stage 2");

    // Create & generate against a cache-miss while exhausted leaves the new
    // entity as a safe, non-duplicated draft and opens its workspace.
    const createdDraftId = await createObservationViaUI(page, "Evolution", {
      generate: true,
    });
    await page.waitForTimeout(900);
    let observations = await readStore(page, "observations");
    const createdDraft = observations.find((item) => item.id === createdDraftId);
    assert.ok(createdDraft, "Entity should be created even when generation is quota-rejected");
    assert.equal(createdDraft.activeRevisionId, null);
    assert.equal(createdDraft.status, "draft");
    assert.equal(createdDraft.version, 1);
    const jobsForDraft = (await readStore(page, "generationJobs")).filter(
      (job) => job.target.id === createdDraftId,
    );
    assert.equal(jobsForDraft.length, 0);
    assert.equal(
      (await readStore(page, "revisions")).filter(
        (revision) => revision.entityId === createdDraftId,
      ).length,
      0,
    );
    await gotoWorkspace(page, "observation", createdDraftId);
    await generateFromWorkspace(page);
    const secondRejection = await waitTabOutcome(page);
    assert.equal(secondRejection.type, "quota_rejected");
    observations = await readStore(page, "observations");
    assert.equal(
      observations.filter((item) => item.id === createdDraftId).length,
      1,
      "Retrying must not duplicate the created entity",
    );
    log("Scenario M: Cache miss ran full simulation, subsequent cache hit skipped retrieval/generation, stayed locked with fresh sources and consumed no quota while exhausted; Create & generate quota rejection preserved a single draft entity");
    await context.close();
  }

  // =========================================================================
  // Scenario N — Cache invalidation
  // =========================================================================
  {
    console.log("\n=== Scenario N: Cache invalidation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-N");

    // Observation input change: title change makes the old cached research
    // incompatible; regeneration produces fresh Wave-only content while
    // preserving the old revision/cache entry.
    await gotoWorkspace(page, "observation", IDS.music);
    await generateFromWorkspace(page);
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "miss");
    await page.waitForTimeout(600);
    let stores = await readStores(page, ["revisions", "generationCache"]);
    const musicCache = stores.generationCache.find((record) => record.fixtureKey === "obs:music");
    assert.ok(musicCache);
    const rev1 = stores.revisions.find((revision) => revision.entityId === IDS.music);
    assert.ok(rev1);

    await activeWorkspace(page).getByRole("button", { name: "Edit details" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#edit-title").fill("Wave Phenomena");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(700);
    assert.ok(await activeWorkspace(page).getByRole("button", { name: "Regenerate research" }).count());

    const previousJobId = (await currentGenerationInfo(page))?.id;
    await regenerateFromWorkspace(page);
    progress = await waitForNewJobStatus(page, previousJobId);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "bypass");
    await page.waitForTimeout(600);
    stores = await readStores(page, ["revisions", "generationCache"]);
    const updatedRevisions = stores.revisions
      .filter((revision) => revision.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(updatedRevisions.length, 2);
    assert.equal(updatedRevisions[0].provenance.fixtureKey, "obs:music");
    assert.equal(updatedRevisions[1].provenance.fixtureKey, "obs:wave phenomena");
    assert.equal(updatedRevisions[1].provenance.cacheStatus, "bypass");
    const waveCache = stores.generationCache.find(
      (record) => record.fixtureKey === "obs:wave phenomena",
    );
    assert.ok(waveCache, "Regeneration should store cache under new input identity");
    assert.equal(waveCache.cacheKey === musicCache.cacheKey, false);
    assert.equal(
      (await readStore(page, "revisions")).filter(
        (revision) => revision.entityId === IDS.music && revision.revisionNo === 1,
      ).length,
      1,
    );

    // Connection membership change clears active revision and produces an
    // explicit cache-invalidation miss on the next Generate request.
    const connectionId = await createConnectionViaUI(
      page,
      "FE-06-R1 invalidation connection",
      ["Fourier Analysis", "Signal Processing"],
    );
    await gotoWorkspace(page, "connection", connectionId);
    await generateFromWorkspace(page);
    progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "miss");
    const firstConnectionJobId = progress.jobId;
    await page.waitForTimeout(600);
    stores = await readStores(page, ["revisions", "generationCache", "connections"]);
    const connBefore = stores.connections.find((item) => item.id === connectionId);
    const connRev1 = stores.revisions.find(
      (revision) => revision.entityId === connectionId,
    );
    assert.deepEqual(connRev1.memberSnapshot.memberIds, [IDS.fourier, IDS.signal]);

    await activeWorkspace(page).getByRole("button", { name: "Edit details" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Move Signal Processing earlier" }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(800);
    const connAfter = (await readStore(page, "connections")).find(
      (item) => item.id === connectionId,
    );
    assert.deepEqual(connAfter.memberIds, [IDS.signal, IDS.fourier]);
    assert.equal(connAfter.activeRevisionId, null);
    assert.equal(connAfter.version, connBefore.version + 1);

    await generateFromWorkspace(page);
    progress = await waitForNewJobStatus(page, firstConnectionJobId);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "invalidated");
    await page.waitForTimeout(600);
    const cacheBadge = activeWorkspace(page).locator('[data-testid="cache-status"]').first();
    assert.equal(await cacheBadge.getAttribute("data-cache-status"), "invalidated");
    assert.ok(
      (await cacheBadge.innerText()).toLowerCase().includes("cache invalidated"),
    );
    stores = await readStores(page, ["revisions", "generationCache", "connections"]);
    const connRevisions = stores.revisions
      .filter((revision) => revision.entityId === connectionId)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(connRevisions.length, 2);
    assert.deepEqual(connRevisions[1].memberSnapshot.memberIds, [IDS.signal, IDS.fourier]);
    assert.equal(connRevisions[1].provenance.cacheStatus, "invalidated");
    assert.equal(
      stores.generationCache.filter(
        (record) => record.fixtureKey === "conn:fourier analysis|signal processing",
      ).length,
      2,
    );
    const finalConn = stores.connections.find((item) => item.id === connectionId);
    assert.equal(finalConn.activeRevisionId, connRevisions[1].id);
    await gotoSection(page, "stage-2");
    assert.ok((await activeWorkspace(page).locator("#stage-2").innerText()).includes("Stage 2 is locked"));
    log("Scenario N: Observation title change and Connection membership reorder invalidated cached inputs; new revisions match current inputs and old revisions/cache entries remained preserved");
    await context.close();
  }

  // =========================================================================
  // Scenario O — Cached Stage 2 isolation
  // =========================================================================
  {
    console.log("\n=== Scenario O: Cached Stage 2 isolation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-O");
    const firstId = await createObservationViaUI(page, "Light", { generate: true });
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "miss");
    await page.waitForTimeout(600);

    const unique = crypto.randomUUID().slice(0, 8).toUpperCase();
    const STAGE2_CANARY = `CACHED_STAGE2_CANARY_${unique}`;
    const HIDDEN_SOURCE_TITLE = `CACHED_HIDDEN_SOURCE_TITLE_${unique}`;
    const HIDDEN_SOURCE_META = `CACHED_HIDDEN_SOURCE_META_${unique}`;
    const HIDDEN_SOURCE_CITATION = `CACHED_HIDDEN_CITATION_${unique}`;
    const cacheRows = await readStore(page, "generationCache");
    const cacheEntry = cacheRows.find((record) => record.fixtureKey === "obs:light");
    assert.ok(cacheEntry);
    const hiddenSourceId = crypto.randomUUID();
    const modified = JSON.parse(JSON.stringify(cacheEntry));
    modified.document.stage2.coreSolution = {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: STAGE2_CANARY }],
        },
      ],
    };
    modified.document.sources.push({
      id: hiddenSourceId,
      title: HIDDEN_SOURCE_TITLE,
      url: "https://example.org/cached-canary",
      authors: ["Symposium Demo"],
      publisher: "Symposium Demo (synthetic)",
      publishedAt: null,
      retrievedAt: "2026-12-19T09:00:00.000Z",
      sourceType: "web",
      snippet: HIDDEN_SOURCE_META,
      visibility: "post_reveal",
      citationKey: HIDDEN_SOURCE_CITATION,
    });
    modified.document.stage2.sourceIds.push(hiddenSourceId);
    await putStore(page, "generationCache", modified);

    const secondId = await createObservationViaUI(page, "Light", { generate: true });
    progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.cacheStatus, "hit");
    await page.waitForTimeout(700);
    await gotoSection(page, "stage-2");

    const physical = await readStores(page, [
      "revisions",
      "generationCache",
      "generationJobs",
      "generationQuota",
      "sourceLinks",
      "sources",
    ]);
    const secondRevision = physical.revisions.find(
      (revision) => revision.entityId === secondId,
    );
    assert.ok(secondRevision);
    assert.ok(JSON.stringify(secondRevision).includes(STAGE2_CANARY));
    assert.ok(JSON.stringify(physical.generationCache).includes(HIDDEN_SOURCE_TITLE));
    assert.equal(
      physical.generationJobs.filter((job) => job.target.id === secondId).length,
      1,
    );

    const html = await page.content();
    const hiddenDom = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          '[hidden], [aria-hidden="true"], [style*="display: none"], [style*="display:none"]',
        ),
      )
        .map((element) => element.textContent ?? "")
        .join(" "),
    );
    const cacheJson = await queryCacheText(page);
    const jobRowsJson = JSON.stringify(
      physical.generationJobs.filter((job) => job.target.id === secondId),
    );
    const quotaJson = JSON.stringify(physical.generationQuota);
    const workspaceText = await activeWorkspace(page).locator("#stage-2").innerText();
    for (const canary of [
      STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_SOURCE_CITATION,
    ]) {
      assertNoCanary(html, canary, "Cached Stage 2 workspace HTML");
      assertNoCanary(hiddenDom, canary, "Cached Stage 2 hidden DOM");
      assertNoCanary(cacheJson, canary, "Cached Stage 2 TanStack Query cache");
      assertNoCanary(jobRowsJson, canary, "Persisted job DTO/record");
      assertNoCanary(quotaJson, canary, "Quota information");
      assertNoCanary(workspaceText, canary, "Locked Stage 2 visible text");
    }
    await gotoSection(page, "sources");
    const sourcesText = await activeWorkspace(page).locator("#sources").innerText();
    for (const canary of [HIDDEN_SOURCE_TITLE, HIDDEN_SOURCE_META, HIDDEN_SOURCE_CITATION]) {
      assertNoCanary(sourcesText, canary, "Locked sources list");
    }
    await gotoSection(page, "revisions");
    const revisionsText = await activeWorkspace(page).locator("#revisions").innerText();
    assertNoCanary(revisionsText, STAGE2_CANARY, "Revision summaries");
    assertNoCanary(revisionsText, HIDDEN_SOURCE_TITLE, "Revision summaries (source)");

    const searchText = await searchFor(page, "CANARY");
    for (const canary of [STAGE2_CANARY, HIDDEN_SOURCE_TITLE, HIDDEN_SOURCE_META]) {
      assertNoCanary(searchText, canary, "Playground search");
    }
    await gotoWorkspace(page, "connection", IDS.lightMusic);
    for (const section of ["members", "related"]) {
      await gotoSection(page, section);
      const text = await activeWorkspace(page).locator(`#${section}`).innerText();
      for (const canary of [STAGE2_CANARY, HIDDEN_SOURCE_TITLE]) {
        assertNoCanary(text, canary, `Connection ${section} previews`);
      }
    }
    assertNoCanary(await queryCacheText(page), STAGE2_CANARY, "Connection query cache");

    await gotoWorkspace(page, "observation", secondId);
    await revealStage2(page);
    const revealedText = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(revealedText.includes(STAGE2_CANARY));
    const revealedHtml = await page.content();
    assert.ok(revealedHtml.includes(STAGE2_CANARY));
    await gotoSection(page, "sources");
    const revealedSources = await activeWorkspace(page).locator("#sources").innerText();
    assert.ok(revealedSources.includes(HIDDEN_SOURCE_TITLE));
    assert.ok(revealedSources.includes(HIDDEN_SOURCE_META));
    const reveals = await readStore(page, "reveals");
    assert.equal(
      reveals.filter((reveal) => reveal.entityId === secondId).length,
      1,
    );
    assert.equal(
      reveals.filter((reveal) => reveal.entityId === firstId).length,
      0,
    );
    log("Scenario O: Cached Stage 2 and protected source canaries were absent from DOM, hidden DOM, query cache, job data, quota info, search, previews, sources and revisions before exact-revision reveal");
    await context.close();
  }

  // =========================================================================
  // Scenario P — Quota/cache recovery
  // =========================================================================
  {
    console.log("\n=== Scenario P: Quota/cache recovery ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-P");
    await gotoWorkspace(page, "observation", IDS.music);
    await createPersonalEntry(
      page,
      "New hypothesis",
      "Recovery personal research",
      "Personal hypothesis preserved through failure, cancellation and recovery.",
    );
    const personalBefore = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
      ),
    );

    // Validation failure: release reservation, no cache/revision.
    await page.evaluate(() =>
      window.__SYMPOSIUM_DEMO__.generation.failNext("validation"),
    );
    await generateFromWorkspace(page);
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "failed");
    assert.equal(progress.cacheStatus, "miss");
    const validationJobId = progress.jobId;
    await page.waitForTimeout(400);
    let stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
    ]);
    let quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 0);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 5);
    const failedJob = stores.generationJobs.find((job) => job.id === validationJobId);
    assert.equal(failedJob.state, "failed");
    assert.equal(failedJob.quotaState, "released");
    assert.equal(
      stores.generationCache.filter((record) => record.fixtureKey === "obs:music").length,
      0,
    );
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      0,
    );

    // Retry succeeds once, consumes one unit and writes cache/revision.
    progress = await retryAndWait(page);
    assert.equal(progress.finalState, "succeeded");
    await page.waitForTimeout(600);
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 4);
    const retriedJob = stores.generationJobs.find((job) => job.id === validationJobId);
    assert.equal(retriedJob.attempt, 2);
    assert.equal(retriedJob.quotaState, "consumed");
    const rev1 = stores.revisions.find((revision) => revision.entityId === IDS.music);
    assert.ok(rev1);
    const rev1Snapshot = JSON.stringify(rev1);
    const cacheEntry = stores.generationCache.find((record) => record.fixtureKey === "obs:music");
    assert.ok(cacheEntry);
    assert.equal(cacheEntry.hitCount, 0);
    const cacheSnapshot = JSON.stringify(cacheEntry.document);

    await revealStage2(page);
    const revealsAfterFirst = (await readStore(page, "reveals")).filter(
      (reveal) => reveal.revisionId === rev1.id,
    );
    assert.equal(revealsAfterFirst.length, 1);

    // Publication failure on regeneration rolls back cache/quota/revision
    // staging and releases the reservation.
    const firstSuccessJobId = progress.jobId;
    await page.evaluate(() =>
      window.__SYMPOSIUM_DEMO__.generation.failNext("publication"),
    );
    await regenerateFromWorkspace(page);
    progress = await waitForNewJobStatus(page, firstSuccessJobId);
    assert.equal(progress.finalState, "failed");
    assert.equal(progress.cacheStatus, "bypass");
    await page.waitForTimeout(500);
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
      "observations",
      "reveals",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 4);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      1,
    );
    assert.equal(
      JSON.stringify(stores.revisions.find((revision) => revision.entityId === IDS.music)),
      rev1Snapshot,
    );
    assert.equal(
      JSON.stringify(
        stores.generationCache.find((record) => record.key === cacheEntry.key).document,
      ),
      cacheSnapshot,
      "Failed publication must roll back cache writes",
    );
    assert.equal(
      stores.observations.find((item) => item.id === IDS.music).activeRevisionId,
      rev1.id,
    );
    assert.equal(
      stores.reveals.filter((reveal) => reveal.revisionId === rev1.id).length,
      1,
    );
    const publicationFailedJob = stores.generationJobs.find(
      (job) => job.id === progress.jobId,
    );
    assert.equal(publicationFailedJob.quotaState, "released");

    // Retry publishes revision 2 exactly once.
    progress = await retryAndWait(page);
    assert.equal(progress.finalState, "succeeded");
    await page.waitForTimeout(600);
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
      "observations",
      "reveals",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 3);
    const musicRevisions = stores.revisions
      .filter((revision) => revision.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(musicRevisions.length, 2);
    assert.equal(JSON.stringify(musicRevisions[0]), rev1Snapshot);
    assert.equal(musicRevisions[1].revisionNo, 2);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.music && revision.revisionNo === 2).length,
      1,
    );
    assert.equal(
      stores.observations.find((item) => item.id === IDS.music).activeRevisionId,
      musicRevisions[1].id,
    );
    assert.equal(
      stores.reveals.filter((reveal) => reveal.revisionId === rev1.id).length,
      1,
    );
    assert.equal(
      stores.reveals.filter((reveal) => reveal.revisionId === musicRevisions[1].id).length,
      0,
    );
    const rev2Snapshot = JSON.stringify(musicRevisions[1]);

    // Cancellation of a held regeneration releases reservation, preserves
    // revisions/cache and never publishes.
    const rev2JobId = progress.jobId;
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await regenerateFromWorkspace(page);
    const cancelJobId = await (async () => {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const info = await currentGenerationInfo(page);
        if (info && info.id !== rev2JobId && info.state === "publishing") {
          return info.id;
        }
        await page.waitForTimeout(100);
      }
      throw new Error("Regeneration did not reach publishing barrier");
    })();
    await page.waitForTimeout(300);
    quotaRecord = (
      await readStore(page, "generationQuota")
    ).find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 1);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 2);
    await activeWorkspace(page)
      .getByRole("button", { name: "Cancel generation" })
      .click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="generation-status"]')
          ?.getAttribute("data-job-state") === "cancelled",
      undefined,
      { timeout: 10_000 },
    );
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    await page.waitForTimeout(900);
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 3);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      2,
      "Cancelled regeneration must not publish",
    );
    assert.equal(
      JSON.stringify(
        stores.revisions.find((revision) => revision.id === musicRevisions[1].id),
      ),
      rev2Snapshot,
    );
    assert.equal(
      stores.generationJobs.find((job) => job.id === cancelJobId).quotaState,
      "released",
    );

    // Interrupted publication: hold at publishing, reload the tab, and verify
    // the persisted job resumes, consumes exactly one unit and publishes one
    // revision without duplicates.
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await regenerateFromWorkspace(page);
    const interruptedJobId = await (async () => {
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const info = await currentGenerationInfo(page);
        if (
          info &&
          info.id !== rev2JobId &&
          info.id !== cancelJobId &&
          info.state === "publishing"
        ) {
          return info.id;
        }
        await page.waitForTimeout(100);
      }
      throw new Error("Regeneration did not reach publishing barrier");
    })();
    await page.waitForTimeout(300);
    quotaRecord = (
      await readStore(page, "generationQuota")
    ).find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 1);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    progress = await waitForGenerationStatus(page, 30_000, interruptedJobId);
    assert.equal(progress.finalState, "succeeded");
    await page.waitForTimeout(700);
    stores = await readStores(page, [
      "generationQuota",
      "generationJobs",
      "generationCache",
      "revisions",
      "observations",
      "reveals",
      "researchEntries",
    ]);
    quotaRecord = stores.generationQuota.find((record) => record.userId === IDS.userA);
    assert.equal(quotaRecord.used, 3);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(quotaRecord.allowance - quotaRecord.used - quotaRecord.reserved, 2);
    const finalRevisions = stores.revisions
      .filter((revision) => revision.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(finalRevisions.length, 3, "No duplicate revisions after interrupted publication");
    assert.equal(JSON.stringify(finalRevisions[0]), rev1Snapshot);
    assert.equal(JSON.stringify(finalRevisions[1]), rev2Snapshot);
    assert.equal(finalRevisions[2].revisionNo, 3);
    assert.equal(
      finalRevisions.filter((revision) => revision.revisionNo === 3).length,
      1,
    );
    assert.equal(
      stores.observations.find((item) => item.id === IDS.music).activeRevisionId,
      finalRevisions[2].id,
    );
    assert.equal(
      JSON.stringify(
        stores.generationCache.find((record) => record.fixtureKey === "obs:music").document,
      ),
      cacheSnapshot,
    );
    assert.equal(
      JSON.stringify(
        stores.researchEntries.filter(
          (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
        ),
      ),
      personalBefore,
      "Personal research must survive every recovery path",
    );
    log("Scenario P: Validation/publication failures, retry, cancellation and interrupted-publication reload all kept quota accounting, cache state, revisions and personal research consistent with zero duplicate publication");
    await context.close();
  }

  assert.deepEqual(
    consoleErrors,
    [],
    `Browser console/hydration errors: ${consoleErrors.join(" | ")}`,
  );
  console.log(`\nFE-06-R1 browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}
