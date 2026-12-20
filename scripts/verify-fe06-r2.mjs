import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-06-r2");
fs.mkdirSync(shotDir, { recursive: true });

const IDS = {
  music: "10000000-0000-4000-8000-000000000002",
  signal: "10000000-0000-4000-8000-000000000006",
  userA: "11111111-1111-4111-8111-111111111111",
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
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

async function waitForQuotaReserved(page, reserved, timeout = 12_000) {
  await page.waitForFunction(
    (target) =>
      document
        .querySelector('[data-testid="generation-quota"]')
        ?.getAttribute("data-quota-reserved") === String(target),
    reserved,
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

async function waitForGenerationState(page, state, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const info = await currentGenerationInfo(page);
    if (info?.state === state) return info;
    await page.waitForTimeout(100);
  }
  throw new Error(`Generation did not reach state ${state}`);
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

async function openPlaygroundCreate(page) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
  await page.locator('button:has-text("Create")').first().click();
  await page.waitForTimeout(350);
}

async function createObservationUnique(page, title) {
  await openPlaygroundCreate(page);
  const beforeIds = new Set(
    (await readStore(page, "observations")).map((item) => item.id),
  );
  await page.locator("#create-observation-title").fill(title);
  await page
    .locator("#create-observation-summary")
    .fill("Created for FE-06-R2 verification");
  await page.getByRole("button", { name: "Create Observation" }).click();
  await page.waitForTimeout(700);
  const observations = await readStore(page, "observations");
  const created = observations.find(
    (item) => item.title === title && !beforeIds.has(item.id),
  );
  assert.ok(created, `New observation "${title}" should be persisted`);
  return created.id;
}

async function createObservationViaCreateAndGenerate(page, title) {
  await openPlaygroundCreate(page);
  await page.locator("#create-observation-title").fill(title);
  await page
    .locator("#create-observation-summary")
    .fill("Created for FE-06-R2 verification");
  await page.getByRole("button", { name: "Create & generate" }).click();
  await page.waitForURL(/\/observations\/[0-9a-f-]+$/, { timeout: 15_000 });
  const id = page.url().split("/").pop();
  await waitReady(page);
  return id;
}

async function setQuotaAllowance(page, units) {
  await page.evaluate((value) => {
    window.__SYMPOSIUM_DEMO__.quota.setAllowance(value);
  }, units);
}

async function generateFromWorkspace(page) {
  await gotoSection(page, "stage-1");
  const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
  await panel.getByRole("button", { name: "Generate research", exact: true }).click();
}

async function createPersonalEntry(page, title, body) {
  const workspace = activeWorkspace(page);
  await gotoSection(page, "personal-research");
  await workspace.getByRole("button", { name: "New hypothesis" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill(title);
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill(body);
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 20_000 },
  );
  await dialog.getByRole("button", { name: /^Save / }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
  await workspace.locator("article", { hasText: title }).first().waitFor({
    timeout: 12_000,
  });
}

function assertInvariant(record) {
  assert.ok(record, "Quota record should exist");
  assert.ok(Number.isInteger(record.used) && record.used >= 0);
  assert.ok(Number.isInteger(record.reserved) && record.reserved >= 0);
  assert.ok(
    record.used + record.reserved <= record.allowance,
    `Quota invariant violated: used ${record.used} + reserved ${record.reserved} > allowance ${record.allowance}`,
  );
}

function quotaRecordFor(records) {
  return records.find((record) => record.userId === IDS.userA);
}

try {
  // =========================================================================
  // Scenario Q — Reset with outstanding reservation
  // =========================================================================
  {
    console.log("\n=== Scenario Q: Reset with outstanding reservation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const setup = await context.newPage();
    await setup.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await waitForGraph(setup);
    await setQuotaAllowance(setup, 1);
    await setup.evaluate(() => window.__SYMPOSIUM_DEMO__.quota.reset());
    await setup.waitForTimeout(300);
    await setup.close();

    const pageA = await context.newPage();
    watch(pageA, "scenario-Q-A");
    const observationA = await createObservationUnique(pageA, "Light");
    await gotoWorkspace(pageA, "observation", observationA);
    await createPersonalEntry(
      pageA,
      "Reset integrity personal note",
      "Personal research must survive reset rejection and completion.",
    );
    const personalBefore = JSON.stringify(
      (await readStore(pageA, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === observationA || entry.entityId === observationA,
      ),
    );

    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageA);
    const jobA = await waitForGenerationState(pageA, "publishing");
    assert.ok(jobA.id, "Job A should hold at publishing");
    await waitForQuotaReserved(pageA, 1);
    let stores = await readStores(pageA, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "sourceLinks",
    ]);
    let quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(quotaRecord.used, 0);
    assert.equal(quotaRecord.reserved, 1);
    const persistedJobA = stores.generationJobs.find((job) => job.id === jobA.id);
    assert.ok(persistedJobA);
    assert.equal(persistedJobA.state, "publishing");
    assert.equal(persistedJobA.quotaState, "reserved");
    assert.equal(persistedJobA.quotaUnits, 1);

    // UI clearly communicates that reset is temporarily unavailable.
    await gotoSection(pageA, "stage-1");
    const resetButton = activeWorkspace(pageA)
      .locator('[data-testid="generation-panel"]')
      .getByRole("button", { name: "Reset simulated quota (demo)" });
    assert.equal(await resetButton.isDisabled(), true);
    const unavailableText = await activeWorkspace(pageA)
      .locator('[data-testid="quota-reset-unavailable"]')
      .innerText();
    assert.ok(unavailableText.includes("temporarily unavailable"));
    assert.ok(unavailableText.includes("Complete or cancel pending generation first"));
    const disabledReason = await resetButton.getAttribute("aria-describedby");
    assert.equal(disabledReason, "quota-reset-unavailable");
    await shot(pageA, "quota-reset-unavailable.png");

    // Second tab cannot bypass the restriction through repository/global control.
    const pageB = await context.newPage();
    watch(pageB, "scenario-Q-B");
    await gotoWorkspace(pageB, "observation", IDS.signal);
    const resetResult = await pageB.evaluate(async () => {
      try {
        await window.__SYMPOSIUM_DEMO__.quota.reset();
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          code: error?.code ?? null,
          message: error?.message ?? String(error),
          fieldErrors: error?.fieldErrors ?? null,
        };
      }
    });
    assert.equal(resetResult.ok, false, "Repository reset must reject while a reservation exists");
    assert.equal(resetResult.code, "conflict");
    assert.deepEqual(resetResult.fieldErrors?.quota, ["simulated_quota_reset_blocked"]);
    assert.ok(resetResult.message.includes("reservations are pending"));
    stores = await readStores(pageB, ["generationQuota", "generationJobs"]);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 0);
    assert.equal(quotaRecord.reserved, 1);
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(stores.generationJobs.length, 1);

    // Job B cannot start while job A holds the only allowance unit.
    await generateFromWorkspace(pageB);
    const rejection = await waitTabOutcome(pageB);
    assert.equal(rejection.type, "quota_rejected");
    const alertText = await activeWorkspace(pageB).locator('[role="alert"]').first().innerText();
    assert.ok(alertText.includes("Simulated demo generation allowance is exhausted"));
    stores = await readStores(pageB, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "generationCache",
    ]);
    assert.equal(stores.generationJobs.length, 1);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.signal).length,
      0,
    );
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 0);
    assert.equal(quotaRecord.reserved, 1);

    // Complete job A; then reset becomes safe and available.
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    const completedA = await waitForGenerationStatus(pageA, 30_000, jobA.id);
    assert.equal(completedA.finalState, "succeeded");
    await pageA.waitForTimeout(600);
    await waitForQuotaState(pageA, "exhausted");
    stores = await readStores(pageA, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "sourceLinks",
      "observations",
      "researchEntries",
    ]);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    const revisionsA = stores.revisions.filter(
      (revision) => revision.entityId === observationA,
    );
    assert.equal(revisionsA.length, 1);
    assert.equal(
      stores.observations.find((item) => item.id === observationA).activeRevisionId,
      revisionsA[0].id,
    );
    const linksA = stores.sourceLinks.filter(
      (link) => link.revisionId === revisionsA[0].id,
    );
    assert.ok(linksA.length >= 2);
    assert.equal(
      JSON.stringify(
        stores.researchEntries.filter(
          (entry) => entry.entityRef?.id === observationA || entry.entityId === observationA,
        ),
      ),
      personalBefore,
    );

    await gotoSection(pageA, "stage-1");
    await setQuotaAllowance(pageA, 1);
    const resetButtonReady = activeWorkspace(pageA)
      .locator('[data-testid="generation-panel"]')
      .getByRole("button", { name: "Reset simulated quota (demo)" });
    assert.equal(await resetButtonReady.isDisabled(), false);
    assert.equal(
      await activeWorkspace(pageA).locator('[data-testid="quota-reset-unavailable"]').count(),
      0,
    );
    await resetButtonReady.click();
    await waitForQuotaState(pageA, "available");
    await pageA.waitForTimeout(300);
    stores = await readStores(pageA, ["generationQuota"]);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(quotaRecord.used, 0);
    assert.equal(quotaRecord.reserved, 0);

    // Reload and re-check persisted reset state; job B now consumes one unit.
    await pageA.reload({ waitUntil: "networkidle" });
    await waitReady(pageA);
    await waitForQuotaState(pageA, "available");
    let quotaUi = await currentQuotaInfo(pageA);
    assert.equal(quotaUi.allowance, "1");
    assert.equal(quotaUi.remaining, "1");
    assert.equal(quotaUi.used, "0");
    assert.equal(
      JSON.stringify(
        (await readStore(pageA, "researchEntries")).filter(
          (entry) => entry.entityRef?.id === observationA || entry.entityId === observationA,
        ),
      ),
      personalBefore,
    );

    await gotoWorkspace(pageA, "observation", IDS.music);
    await generateFromWorkspace(pageA);
    const completedB = await waitForGenerationStatus(pageA);
    assert.equal(completedB.finalState, "succeeded");
    await pageA.waitForTimeout(600);
    stores = await readStores(pageA, [
      "generationQuota",
      "generationJobs",
      "revisions",
      "observations",
      "researchEntries",
    ]);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.allowance, 1);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    assert.equal(stores.generationJobs.length, 2);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === observationA).length,
      1,
    );
    const revisionsMusic = stores.revisions.filter(
      (revision) => revision.entityId === IDS.music,
    );
    assert.equal(revisionsMusic.length, 1);
    assert.equal(
      stores.observations.find((item) => item.id === IDS.music).activeRevisionId,
      revisionsMusic[0].id,
    );

    await pageA.reload({ waitUntil: "networkidle" });
    await waitReady(pageA);
    await waitForQuotaState(pageA, "exhausted");
    quotaUi = await currentQuotaInfo(pageA);
    assert.equal(quotaUi.allowance, "1");
    assert.equal(quotaUi.remaining, "0");
    assert.equal(quotaUi.used, "1");
    const finalStores = await readStores(pageA, ["generationQuota", "revisions"]);
    const finalQuota = quotaRecordFor(finalStores.generationQuota);
    assertInvariant(finalQuota);
    assert.equal(finalQuota.used, 1);
    assert.equal(finalQuota.reserved, 0);
    assert.equal(
      finalStores.revisions.filter((revision) => revision.entityId === observationA).length,
      1,
    );
    assert.equal(
      finalStores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      1,
    );
    log("Scenario Q: Reset with an outstanding reservation was rejected in UI and repository across two tabs, allowance was never exceeded, completion restored reset availability, and persisted quota/revision state survived reload");
    await context.close();
  }

  // =========================================================================
  // Scenario R — Cache concurrency and recovery
  // =========================================================================
  {
    console.log("\n=== Scenario R: Cache concurrency and recovery ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const pageA = await context.newPage();
    const pageB = await context.newPage();
    watch(pageA, "scenario-R-A");
    watch(pageB, "scenario-R-B");

    // Seed valid cache entry with first cache miss and personal research.
    const seedId = await createObservationViaCreateAndGenerate(pageA, "Light");
    const seedProgress = await waitForGenerationStatus(pageA);
    assert.equal(seedProgress.finalState, "succeeded");
    assert.equal(seedProgress.cacheStatus, "miss");
    await pageA.waitForTimeout(600);
    await createPersonalEntry(
      pageA,
      "Cache concurrency personal note",
      "Personal research must survive concurrent cache-hit publication.",
    );
    const personalBefore = JSON.stringify(
      (await readStore(pageA, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === seedId || entry.entityId === seedId,
      ),
    );
    let stores = await readStores(pageA, [
      "generationQuota",
      "generationCache",
      "revisions",
      "sourceLinks",
      "reveals",
      "generationJobs",
    ]);
    let quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 1);
    assert.equal(quotaRecord.reserved, 0);
    let cacheEntry = stores.generationCache.find(
      (record) => record.fixtureKey === "obs:light",
    );
    assert.ok(cacheEntry);
    assert.equal(cacheEntry.hitCount, 0);
    assert.equal(cacheEntry.policyVersion, "fe06-r1.1");
    assert.ok(cacheEntry.canonicalIdentity);
    const seedRevision = stores.revisions.find(
      (revision) => revision.entityId === seedId,
    );
    assert.ok(seedRevision);
    const sourceIdsByRevision = new Map();
    sourceIdsByRevision.set(
      seedRevision.id,
      new Set(
        stores.sourceLinks
          .filter((link) => link.revisionId === seedRevision.id)
          .map((link) => link.sourceId),
      ),
    );

    // Cache-hit publication versus cancellation.
    const draft2 = await createObservationUnique(pageA, "Light");
    await gotoWorkspace(pageA, "observation", draft2);
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageA);
    const heldCancelledJob = await waitForGenerationState(pageA, "publishing");
    await pageA.waitForTimeout(300);
    const cancelledJobRecord = (
      await readStore(pageA, "generationJobs")
    ).find((job) => job.id === heldCancelledJob.id);
    assert.equal(cancelledJobRecord.cacheStatus, "hit");
    assert.equal(cancelledJobRecord.quotaUnits, 0);
    assert.equal(cancelledJobRecord.quotaState, "none");
    await activeWorkspace(pageA)
      .getByRole("button", { name: "Cancel generation" })
      .click();
    await pageA.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="generation-status"]')
          ?.getAttribute("data-job-state") === "cancelled",
      undefined,
      { timeout: 10_000 },
    );
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    await pageA.waitForTimeout(800);
    stores = await readStores(pageA, [
      "generationCache",
      "generationQuota",
      "revisions",
      "sourceLinks",
      "observations",
    ]);
    assert.equal(stores.generationCache[0].hitCount, 0);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === draft2).length,
      0,
    );
    assert.equal(
      stores.observations.find((item) => item.id === draft2).activeRevisionId,
      null,
    );
    assert.equal(
      stores.sourceLinks.filter((link) => link.entityId === draft2).length,
      0,
    );
    assert.equal(quotaRecordFor(stores.generationQuota).used, 1);

    // Concurrent cache-hit publications for two eligible entities in two tabs.
    const draft3 = await createObservationUnique(pageA, "Light");
    await gotoWorkspace(pageA, "observation", draft3);
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageA);
    const hitJob3 = await waitForGenerationState(pageA, "publishing");

    const draft4 = await createObservationUnique(pageB, "Light");
    await gotoWorkspace(pageB, "observation", draft4);
    await pageB.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageB);
    const hitJob4 = await waitForGenerationState(pageB, "publishing");

    await Promise.all([
      pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release()),
      pageB.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release()),
    ]);
    const [done3, done4] = await Promise.all([
      waitForGenerationStatus(pageA, 30_000, hitJob3.id),
      waitForGenerationStatus(pageB, 30_000, hitJob4.id),
    ]);
    assert.equal(done3.finalState, "succeeded");
    assert.equal(done3.cacheStatus, "hit");
    assert.equal(done4.finalState, "succeeded");
    assert.equal(done4.cacheStatus, "hit");
    await pageA.waitForTimeout(700);
    stores = await readStores(pageA, [
      "generationQuota",
      "generationCache",
      "revisions",
      "sourceLinks",
      "reveals",
      "observations",
      "generationJobs",
    ]);
    cacheEntry = stores.generationCache.find(
      (record) => record.fixtureKey === "obs:light",
    );
    assert.equal(cacheEntry.hitCount, 2);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 1, "Valid cache hits must not consume quota");
    assert.equal(quotaRecord.reserved, 0);
    for (const [entityId, jobId] of [
      [draft3, hitJob3.id],
      [draft4, hitJob4.id],
    ]) {
      const jobRecord = stores.generationJobs.find((job) => job.id === jobId);
      assert.equal(jobRecord.cacheStatus, "hit");
      assert.equal(jobRecord.quotaUnits, 0);
      assert.equal(jobRecord.quotaState, "none");
      assert.equal(jobRecord.state, "succeeded");
      const revision = stores.revisions.find(
        (candidate) => candidate.entityId === entityId,
      );
      assert.ok(revision, `Cache hit should publish one revision for ${entityId}`);
      assert.equal(
        stores.revisions.filter((candidate) => candidate.entityId === entityId).length,
        1,
      );
      assert.equal(revision.provenance.cacheStatus, "hit");
      assert.equal(
        stores.observations.find((item) => item.id === entityId).activeRevisionId,
        revision.id,
      );
      const sourceIds = new Set(
        stores.sourceLinks
          .filter((link) => link.revisionId === revision.id)
          .map((link) => link.sourceId),
      );
      assert.ok(sourceIds.size >= 2);
      for (const [otherRevisionId, existingSources] of sourceIdsByRevision) {
        for (const sourceId of sourceIds) {
          assert.ok(
            !existingSources.has(sourceId),
            `Revision ${revision.id} reused source ${sourceId} from ${otherRevisionId}`,
          );
        }
      }
      sourceIdsByRevision.set(revision.id, sourceIds);
      assert.equal(
        stores.reveals.filter((reveal) => reveal.revisionId === revision.id).length,
        0,
      );
    }

    // Cache corruption between lookup and publication fails safely, then a
    // fresh generation repairs the cache without corrupt content.
    const draft5 = await createObservationUnique(pageA, "Light");
    await gotoWorkspace(pageA, "observation", draft5);
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageA);
    const hitJob5 = await waitForGenerationState(pageA, "publishing");
    const CORRUPT_CANARY = "FE06_R2_CORRUPT_CACHE_CANARY";
    const cacheBeforeCorrupt = (await readStore(pageA, "generationCache")).find(
      (record) => record.fixtureKey === "obs:light",
    );
    const corrupted = JSON.parse(JSON.stringify(cacheBeforeCorrupt));
    corrupted.document.stage2.schemaVersion = 99;
    corrupted.document.stage2.coreSolution = {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: CORRUPT_CANARY }],
        },
      ],
    };
    await putStore(pageA, "generationCache", corrupted);
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    const failedHit = await waitForGenerationStatus(pageA, 30_000, hitJob5.id);
    assert.equal(failedHit.finalState, "failed");
    await pageA.waitForTimeout(600);
    stores = await readStores(pageA, [
      "generationQuota",
      "generationCache",
      "revisions",
      "sourceLinks",
      "observations",
      "generationJobs",
    ]);
    const failedHitRecord = stores.generationJobs.find((job) => job.id === hitJob5.id);
    assert.equal(failedHitRecord.safeErrorCode, "cache_unavailable");
    assert.equal(failedHitRecord.retryable, false);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === draft5).length,
      0,
    );
    assert.equal(
      stores.observations.find((item) => item.id === draft5).activeRevisionId,
      null,
    );
    assert.equal(
      stores.sourceLinks.filter((link) => link.entityId === draft5).length,
      0,
    );
    assert.equal(
      stores.generationCache.find((record) => record.fixtureKey === "obs:light").hitCount,
      2,
    );
    assert.equal(quotaRecordFor(stores.generationQuota).used, 1);
    assert.equal(quotaRecordFor(stores.generationQuota).reserved, 0);

    await generateFromWorkspace(pageA);
    const repairProgress = await waitForNewJobStatus(pageA, hitJob5.id);
    assert.equal(repairProgress.finalState, "succeeded");
    assert.equal(repairProgress.cacheStatus, "unavailable");
    await pageA.waitForTimeout(600);
    stores = await readStores(pageA, [
      "generationQuota",
      "generationCache",
      "revisions",
      "sourceLinks",
      "observations",
    ]);
    const draft5Revision = stores.revisions.find(
      (revision) => revision.entityId === draft5,
    );
    assert.ok(draft5Revision);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === draft5).length,
      1,
    );
    assert.ok(!JSON.stringify(draft5Revision).includes(CORRUPT_CANARY));
    assert.equal(
      stores.observations.find((item) => item.id === draft5).activeRevisionId,
      draft5Revision.id,
    );
    const draft5Links = stores.sourceLinks.filter(
      (link) => link.revisionId === draft5Revision.id,
    );
    assert.ok(draft5Links.length >= 2);
    const repairedCache = stores.generationCache.find(
      (record) => record.fixtureKey === "obs:light",
    );
    assert.equal(repairedCache.schemaVersion, 1);
    assert.equal(repairedCache.document.stage2.schemaVersion, 1);
    assert.ok(repairedCache.canonicalIdentity);
    assert.equal(repairedCache.hitCount, 2);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 2, "Fresh repair generation consumes one unit");
    assert.equal(quotaRecord.reserved, 0);

    // Reload recovery during a held cache-hit publication.
    const draft6 = await createObservationUnique(pageA, "Light");
    await gotoWorkspace(pageA, "observation", draft6);
    await pageA.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(pageA);
    const hitJob6 = await waitForGenerationState(pageA, "publishing");
    await pageA.reload({ waitUntil: "networkidle" });
    await waitReady(pageA);
    const resumed6 = await waitForGenerationStatus(pageA, 30_000, hitJob6.id);
    assert.equal(resumed6.finalState, "succeeded");
    assert.equal(resumed6.cacheStatus, "hit");
    await pageA.waitForTimeout(700);
    stores = await readStores(pageA, [
      "generationQuota",
      "generationCache",
      "revisions",
      "sourceLinks",
      "observations",
      "reveals",
      "generationJobs",
      "researchEntries",
    ]);
    cacheEntry = stores.generationCache.find(
      (record) => record.fixtureKey === "obs:light",
    );
    assert.equal(cacheEntry.hitCount, 3);
    quotaRecord = quotaRecordFor(stores.generationQuota);
    assertInvariant(quotaRecord);
    assert.equal(quotaRecord.used, 2);
    assert.equal(quotaRecord.reserved, 0);
    const draft6Revision = stores.revisions.find(
      (revision) => revision.entityId === draft6,
    );
    assert.ok(draft6Revision);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === draft6).length,
      1,
    );
    assert.equal(
      stores.observations.find((item) => item.id === draft6).activeRevisionId,
      draft6Revision.id,
    );
    assert.equal(
      stores.generationJobs.find((job) => job.id === hitJob6.id).state,
      "succeeded",
    );
    assert.equal(
      stores.reveals.filter((reveal) => reveal.revisionId === draft6Revision.id).length,
      0,
    );

    // No orphan source associations and historical/personal preservation.
    const allSourceIds = new Set(stores.sourceLinks.map((link) => link.sourceId));
    assert.ok(allSourceIds.size > 0);
    for (const link of stores.sourceLinks.filter((item) => item.revisionId !== null)) {
      assert.ok(
        stores.revisions.some((revision) => revision.id === link.revisionId),
        `Source link ${link.key} points to a missing revision`,
      );
    }
    assert.equal(
      stores.sourceLinks.some((link) => link.entityId === draft2),
      false,
      "Cancelled cache-hit publication left an orphan source association",
    );
    assert.equal(
      JSON.stringify(
        stores.researchEntries.filter(
          (entry) => entry.entityRef?.id === seedId || entry.entityId === seedId,
        ),
      ),
      personalBefore,
      "Personal research must remain unchanged",
    );
    assert.ok(
      stores.revisions.some((revision) => revision.id === seedRevision.id),
      "Initial historical revision must remain preserved",
    );
    log("Scenario R: Concurrent cache hits, cancellation, corruption-between-lookup-and-publication and reload recovery preserved job/revision identity, revision-local source disjointness, active pointers, free-hit accounting, no reveal transfer and personal research");
    await context.close();
  }

  assert.deepEqual(
    consoleErrors,
    [],
    `Browser console/hydration errors: ${consoleErrors.join(" | ")}`,
  );
  console.log(`\nFE-06-R2 browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}
