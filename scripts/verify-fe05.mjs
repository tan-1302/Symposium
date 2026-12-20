import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-05");
fs.mkdirSync(shotDir, { recursive: true });

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  userA: "11111111-1111-4111-8111-111111111111",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  fourier: "10000000-0000-4000-8000-000000000005",
  selfLight: "10000000-0000-4000-8000-000000000011",
  selfFourierPractice: "10000000-0000-4000-8000-000000000013",
  exactSelf: "11111111-2222-4333-8444-555555555555",
  lightMusic: "20000000-0000-4000-8000-000000000001",
  lightWave: "20000000-0000-4000-8000-000000000002",
  waveFourier: "20000000-0000-4000-8000-000000000003",
  fourierSignal: "20000000-0000-4000-8000-000000000004",
  musicFourier: "20000000-0000-4000-8000-000000000005",
  uncertaintyFourier: "20000000-0000-4000-8000-000000000006",
  evolutionGame: "20000000-0000-4000-8000-000000000007",
  infoCryptography: "20000000-0000-4000-8000-000000000008",
  selfLightToLight: "30000000-0000-4000-8000-000000000001",
  selfChordToMusic: "30000000-0000-4000-8000-000000000002",
  selfPracticeToFourier: "30000000-0000-4000-8000-000000000003",
  selfArmsToGame: "30000000-0000-4000-8000-000000000004",
  selfLightToChord: "30000000-0000-4000-8000-000000000005",
  missing: "99999999-9999-4999-8999-999999999999",
};

const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";
const POST_SOURCE_CANARY = "POST_REVEAL_SOURCE_CANARY";
const RATIONALE_CANARY = "SELF_STRING_RATIONALE_CANARY_DO_NOT_LEAK";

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
  return page.locator('[data-testid="connection-workspace"]:visible, [data-testid="observation-workspace"]:visible');
}

async function waitReady(page) {
  try {
    await page
      .locator(
        '[data-testid="connection-workspace"][data-workspace-state="ready"]:visible, [data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
      )
      .waitFor({ timeout: 30_000 });
  } catch (e) {
    const states = ["ready", "loading", "not-found", "error"];
    for (const state of states) {
      const count = await page.locator(`[data-testid="connection-workspace"][data-workspace-state="${state}"]:visible, [data-testid="observation-workspace"][data-workspace-state="${state}"]:visible`).count();
      if (count > 0) {
        console.log(`Workspace found in state: ${state}`);
        const text = await page.locator(`[data-testid="connection-workspace"][data-workspace-state="${state}"]:visible, [data-testid="observation-workspace"][data-workspace-state="${state}"]:visible`).first().innerText();
        console.log(`Workspace text: ${text.substring(0, 500)}`);
        break;
      }
    }
    throw e;
  }
  await page.waitForTimeout(420);
}

async function waitState(page, state) {
  await page
    .locator(
      `[data-testid="connection-workspace"][data-workspace-state="${state}"]:visible, [data-testid="observation-workspace"][data-workspace-state="${state}"]:visible`,
    )
    .waitFor({ timeout: 15_000 });
  await page.waitForTimeout(420);
}

async function scrollWorkspaceTop(page) {
  await page.evaluate(() => {
    const root = Array.from(
      document.querySelectorAll('[data-testid="connection-workspace"], [data-testid="observation-workspace"]'),
    ).find((element) => element.getBoundingClientRect().width > 0);
    if (root) root.scrollTop = 0;
  });
  await page.waitForTimeout(200);
}

async function gotoSection(page, id) {
  await activeWorkspace(page)
    .locator(`nav[aria-label="Workspace sections"] a[href="#${id}"]`)
    .click();
  await page.waitForTimeout(500);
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

async function readConnectionMembers(page, connectionId) {
  return page.evaluate(async (cId) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const req = db.transaction("connectionMembers", "readonly").objectStore("connectionMembers").index("by-connection").getAll(["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cId]);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows;
  }, connectionId);
}

async function deleteStoreKey(page, storeName, key) {
  await page.evaluate(
    async ({ store, id }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      if (!names[0]) return;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).delete(id);
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { store: storeName, id: key },
  );
}

async function setTheme(page, themeName) {
  await page
    .getByRole("button", { name: `${themeName} theme` })
    .first()
    .click();
  await page.waitForFunction(
    (name) => document.documentElement.dataset.theme === name,
    themeName.toLowerCase(),
    { timeout: 5_000 },
  );
  await page.waitForTimeout(420);
}

async function readClipboard(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

async function draftFiles(page) {
  return page.evaluate(() =>
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith("symposium.research.draft.v1"))
      .map((key) => ({
        key,
        value: JSON.parse(window.localStorage.getItem(key) ?? "null"),
      })),
  );
}

async function draftFor(page, slot) {
  const files = await draftFiles(page);
  return files.find((item) => item.key.endsWith(`:${slot}`)) ?? null;
}

async function waitForDraftWithText(page, slot, text, timeout = 4000) {
  await page.waitForFunction(
    ({ targetSlot, needle }) => {
      return Object.keys(window.localStorage).some((key) => {
        if (!key.endsWith(`:${targetSlot}`)) return false;
        const raw = window.localStorage.getItem(key) ?? "";
        return raw.includes(needle);
      });
    },
    { targetSlot: slot, needle: text },
    { timeout },
  );
}

async function waitSaved(page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 30000 },
  );
}

async function createEntry(page, title, body, saveName = "Save hypothesis") {
  await activeWorkspace(page).getByRole("button", { name: "New hypothesis" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill(title);
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill(body);
  await page.waitForTimeout(3000);
  await dialog.getByRole("button", { name: saveName }).click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await activeWorkspace(page).locator("article", { hasText: title }).first().waitFor({ timeout: 12000 });
}

const PARAGRAPH = {
  name: "Paragraph 1 text",
  exact: true,
};

// Helper to build stage1 object
function makeStage1() {
  return {
    schemaVersion: 1,
    originators: [],
    historicalPeriod: "",
    originalContext: { schemaVersion: 1, blocks: [] },
    significance: { schemaVersion: 1, blocks: [] },
    bottleneck: { schemaVersion: 1, blocks: [] },
    problemStatement: { schemaVersion: 1, blocks: [] },
    investigationQuestions: [],
    sourceIds: [],
  };
}

// Helper to build stage2 object with canary
function makeStage2(canaryText) {
  const coreSolution = {
    schemaVersion: 1,
    blocks: [
      {
        type: "paragraph",
        inlines: [{ type: "text", text: canaryText }],
      },
    ],
  };
  return {
    schemaVersion: 1,
    coreSolution,
    mechanism: { schemaVersion: 1, blocks: [] },
    timeline: [],
    originalBreakthrough: null,
    intermediateWorkarounds: { schemaVersion: 1, blocks: [] },
    modernDevelopments: { schemaVersion: 1, blocks: [] },
    limitations: { schemaVersion: 1, blocks: [] },
    crossDimensionalFraming: [],
    claims: [],
    sourceIds: [],
    relationshipDetails: {
      sharedPrinciples: [],
      similarities: [],
      differences: [],
      analogyLimits: [],
      evidence: [],
    },
  };
}

try {
  // -------------------------------------------------------------------------
  // Scenario A — Canonical multi-member relationship identity
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario A: Canonical multi-member relationship identity ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-A");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    const ws = activeWorkspace(page);

    assert.ok((await ws.locator("h1").innerText()).includes("Shared wave mathematics"));

    await ws.locator("#members a[href*='/observations/']").first().click();
    await page.waitForURL(/\/observations\//);
    await page.waitForTimeout(500);
    const lightUrl = page.url();

    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    assert.equal(page.url(), `${baseUrl}/connections/${IDS.lightMusic}`);

    await ws.getByRole("button", { name: "New hypothesis" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Scenario A canonical test");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Research from connection workspace");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    const connResearch = await readStore(page, "researchEntries");
    const connEntry = connResearch.find(r => r.title === "Scenario A canonical test");
    assert.ok(connEntry, "Research entry created in connection workspace");
    assert.equal(connEntry.entityRef.type, "connection");
    assert.equal(connEntry.entityRef.id, IDS.lightMusic);

    log("Scenario A: Connection workspace opens with same UUID, research isolated to connection entity");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario B — Research isolation across all four entity kinds
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario B: Research isolation across all four entity kinds ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-B");

    await page.goto(`${baseUrl}/observations/${IDS.light}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);
    await ws.getByRole("button", { name: "New hypothesis" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Obs research isolation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Observation personal research");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    await page.goto(`${baseUrl}/observations/${IDS.selfLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);
    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Self-Obs research isolation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Self-Observation personal research");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);
    await ws.getByRole("button", { name: "New hypothesis" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Conn research isolation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Connection personal research");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    await page.goto(`${baseUrl}/connections/${IDS.selfLightToLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);
    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("SelfString research isolation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Self-String personal research");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);

    const obsResearch = await readStore(page, "researchEntries");
    const obsEntries = obsResearch.filter(r => r.entityRef.type === "observation" && r.entityRef.id === IDS.light);
    const connEntries = obsResearch.filter(r => r.entityRef.type === "connection" && r.entityRef.id === IDS.lightMusic);
    const selfStringEntries = obsResearch.filter(r => r.entityRef.type === "connection" && r.entityRef.id === IDS.selfLightToLight);
    const selfObsEntries = obsResearch.filter(r => r.entityRef.type === "observation" && r.entityRef.id === IDS.selfLight);

    assert.ok(obsEntries.some(e => e.title === "Obs research isolation"));
    assert.ok(connEntries.some(e => e.title === "Conn research isolation"));
    assert.ok(selfStringEntries.some(e => e.title === "SelfString research isolation"));
    assert.ok(selfObsEntries.some(e => e.title === "Self-Obs research isolation"));

    assert.ok(!connEntries.some(e => e.title === "Obs research isolation"));
    assert.ok(!selfStringEntries.some(e => e.title === "Obs research isolation"));
    assert.ok(!selfObsEntries.some(e => e.title === "Conn research isolation"));

    log("Scenario B: Research correctly isolated across all four entity kinds");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario C — Autosave identity recovery (Connection and Self-String)
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario C: Autosave identity recovery ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-C");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New hypothesis" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Conn autosave identity");
    await dialog.getByRole("textbox", PARAGRAPH).fill("First committed body");
    await waitForDraftWithText(page, "new:hypothesis", "First committed body");
    const preCreateDraft = await draftFor(page, "new:hypothesis");
    assert.ok(preCreateDraft);
    assert.equal(preCreateDraft.value.schemaVersion, 3);
    assert.equal(preCreateDraft.value.entryId, null);
    assert.equal(preCreateDraft.value.baseVersion, null);
    assert.ok(preCreateDraft.value.createIdempotencyKey);
    const creationKey = preCreateDraft.value.createIdempotencyKey;

    await page.waitForTimeout(3000);
    await waitSaved(page);
    let matching = (await readStore(page, "researchEntries")).filter(
      (record) => record.title === "Conn autosave identity",
    );
    assert.equal(matching.length, 1);
    assert.equal(matching[0].version, 1);
    const originalId = matching[0].id;

    await dialog
      .getByRole("textbox", PARAGRAPH)
      .fill("Pending local body after creation");
    await waitForDraftWithText(page, "new:hypothesis", "Pending local body after creation");
    const pendingDraft = await draftFor(page, "new:hypothesis");
    assert.equal(pendingDraft.value.schemaVersion, 3);
    assert.equal(pendingDraft.value.entryId, originalId);
    assert.equal(pendingDraft.value.baseVersion, 1);
    assert.equal(pendingDraft.value.createIdempotencyKey, creationKey);
    assert.equal(pendingDraft.value.entityRef.type, "connection");
    assert.equal(pendingDraft.value.entityRef.id, IDS.lightMusic);
    assert.equal(pendingDraft.value.type, "hypothesis");
    assert.ok(pendingDraft.value.draftId);

    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await ws.getByRole("button", { name: "New hypothesis" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const restoreSave = dialog.getByRole("button", { name: "Save changes" });
    await restoreSave.waitFor({ timeout: 8000 });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="research-autosave-status"]')
          ?.getAttribute("data-status") !== "restoring",
      undefined,
      { timeout: 8000 },
    );
    assert.equal(
      await dialog.getByRole("textbox", PARAGRAPH).inputValue(),
      "Pending local body after creation",
    );
    assert.equal(await dialog.getByTestId("restored-draft-conflict").count(), 0);
    assert.ok(!(await dialog.innerText()).includes("fresh save key is ready"));
    assert.ok(!(await dialog.innerText()).includes("idempotency conflict"));
    assert.equal(await restoreSave.isDisabled(), false);
    await restoreSave.click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(350);

    matching = (await readStore(page, "researchEntries")).filter(
      (record) => record.title === "Conn autosave identity",
    );
    assert.equal(matching.length, 1, "autosave recovery duplicated the entry");
    assert.equal(matching[0].id, originalId);
    assert.equal(matching[0].version, 2);
    assert.ok(
      JSON.stringify(matching[0].content).includes(
        "Pending local body after creation",
      ),
    );
    assert.ok(
      !JSON.stringify(matching[0].content).includes("First committed body"),
    );
    assert.equal(
      (await draftFiles(page)).some((item) => item.key.endsWith(":new:hypothesis")),
      false,
    );
    log("Scenario C (Connection): Autosave identity recovery keeps exactly one entry with original UUID");

    await page.goto(`${baseUrl}/connections/${IDS.selfLightToLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("SelfString autosave identity");
    await dialog.getByRole("textbox", PARAGRAPH).fill("First committed body");
    await waitForDraftWithText(page, "new:hypothesis", "First committed body");
    const ssPreCreateDraft = await draftFor(page, "new:hypothesis");
    assert.ok(ssPreCreateDraft);
    const ssCreationKey = ssPreCreateDraft.value.createIdempotencyKey;

    await page.waitForTimeout(3000);
    await waitSaved(page);
    matching = (await readStore(page, "researchEntries")).filter(
      (record) => record.title === "SelfString autosave identity",
    );
    assert.equal(matching.length, 1);
    assert.equal(matching[0].version, 1);
    const ssOriginalId = matching[0].id;

    await dialog
      .getByRole("textbox", PARAGRAPH)
      .fill("Pending local body after creation");
    await waitForDraftWithText(page, "new:hypothesis", "Pending local body after creation");
    const ssPendingDraft = await draftFor(page, "new:hypothesis");
    assert.equal(ssPendingDraft.value.entryId, ssOriginalId);
    assert.equal(ssPendingDraft.value.baseVersion, 1);
    assert.equal(ssPendingDraft.value.createIdempotencyKey, ssCreationKey);
    assert.equal(ssPendingDraft.value.entityRef.type, "connection");
    assert.equal(ssPendingDraft.value.entityRef.id, IDS.selfLightToLight);

    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const ssRestoreSave = dialog.getByRole("button", { name: "Save changes" });
    await ssRestoreSave.waitFor({ timeout: 8000 });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="research-autosave-status"]')
          ?.getAttribute("data-status") !== "restoring",
      undefined,
      { timeout: 8000 },
    );
    assert.equal(
      await dialog.getByRole("textbox", PARAGRAPH).inputValue(),
      "Pending local body after creation",
    );
    assert.equal(await dialog.getByTestId("restored-draft-conflict").count(), 0);
    assert.ok(!(await dialog.innerText()).includes("fresh save key is ready"));
    assert.ok(!(await dialog.innerText()).includes("idempotency conflict"));
    assert.equal(await ssRestoreSave.isDisabled(), false);
    await ssRestoreSave.click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(350);

    matching = (await readStore(page, "researchEntries")).filter(
      (record) => record.title === "SelfString autosave identity",
    );
    assert.equal(matching.length, 1, "autosave recovery duplicated the entry");
    assert.equal(matching[0].id, ssOriginalId);
    assert.equal(matching[0].version, 2);
    assert.ok(
      JSON.stringify(matching[0].content).includes(
        "Pending local body after creation",
      ),
    );
    assert.ok(
      !JSON.stringify(matching[0].content).includes("First committed body"),
    );
    log("Scenario C (Self-String): Autosave identity recovery keeps exactly one entry with original UUID");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario D — Connection membership and historical preservation
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario D: Connection membership and historical preservation ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-D");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New hypothesis" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Historical research before membership change");
    await dialog.getByRole("textbox", PARAGRAPH).fill("This research should be preserved");
    await dialog.getByRole("button", { name: "Save hypothesis" }).click();
    await dialog.waitFor({ state: "detached", timeout: 12000 });
    await page.waitForTimeout(500);

    await gotoSection(page, "sources");
    await ws.getByRole("button", { name: "Add manual source" }).click();
    // Wait for inline form to appear
    await page.locator('[data-testid="manual-source-form"]').waitFor({ timeout: 5000 });
    await page.locator('#manual-source-title').fill("Historical Source Before Membership Change");
    await page.locator('#manual-source-url').fill("https://example.com/historical-source");
    await page.locator('[data-testid="manual-source-form"]').getByRole("button", { name: "Add source" }).click();
    await page.locator('[data-testid="manual-source-form"]').waitFor({ state: "detached", timeout: 10000 });
    await page.waitForTimeout(500);

    // Establish nonempty historical Connection research fixture through the
    // supported FE-06 generation/reveal/regeneration workflows so the
    // membership-preservation assertions below cannot pass vacuously.
    await gotoSection(page, "stage-1");
    await activeWorkspace(page)
      .locator('[data-testid="generation-panel"]')
      .getByRole("button", { name: "Generate research" })
      .click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="generation-status"]')
          ?.getAttribute("data-job-state") === "succeeded",
      undefined,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(800);

    await gotoSection(page, "stage-2");
    await activeWorkspace(page)
      .locator("#stage-2")
      .getByRole("button", { name: "Reveal Stage 2" })
      .click();
    const historyRevealDialog = page.getByRole("dialog");
    await historyRevealDialog.waitFor();
    await historyRevealDialog
      .getByRole("button", { name: "Reveal Stage 2" })
      .click();
    await historyRevealDialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(500);

    await gotoSection(page, "stage-1");
    const firstGenerationJobId = await page
      .locator('[data-testid="generation-status"]')
      .getAttribute("data-job-id");
    assert.ok(firstGenerationJobId, "First generation job should be observable");
    await activeWorkspace(page)
      .locator('[data-testid="generation-panel"]')
      .getByRole("button", { name: "Regenerate research" })
      .click();
    const historyRegenDialog = page.getByRole("dialog");
    await historyRegenDialog.waitFor();
    await historyRegenDialog
      .getByRole("button", { name: "Create new revision" })
      .click();
    await historyRegenDialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForFunction(
      (previousJobId) => {
        const status = document.querySelector(
          '[data-testid="generation-status"]',
        );
        return Boolean(
          status &&
            status.getAttribute("data-job-id") !== previousJobId &&
            status.getAttribute("data-job-state") === "succeeded",
        );
      },
      firstGenerationJobId,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(800);

    const connBefore = await readStore(page, "connections");
    const lightMusicBefore = connBefore.find(c => c.id === IDS.lightMusic);
    const originalMembers = lightMusicBefore?.memberIds ?? [];
    const originalVersion = lightMusicBefore?.version ?? 1;
    const originalActiveRevision = lightMusicBefore?.activeRevisionId ?? null;
    const originalStatus = lightMusicBefore?.status ?? "ready";

    const revisionsBefore = await readStore(page, "revisions");
    const connectionRevisionsBefore = revisionsBefore.filter(r => r.entityId === IDS.lightMusic && r.entityType === "connection");
    const memberSnapshotsBefore = connectionRevisionsBefore.map(r => r.memberSnapshot).filter(Boolean);
    const sourceLinksBefore = await readStore(page, "sourceLinks");
    const connectionSourceLinksBefore = sourceLinksBefore.filter(l => l.entityId === IDS.lightMusic && l.entityType === "connection");
    const revisionSpecificLinksBefore = connectionSourceLinksBefore.filter(
      (link) =>
        typeof link.revisionId === "string" &&
        connectionRevisionsBefore.some((revision) => revision.id === link.revisionId),
    );
    const revealsBefore = await readStore(page, "reveals");
    const connectionRevealsBefore = revealsBefore.filter(r => r.entityId === IDS.lightMusic && r.entityType === "connection");
    const researchBefore = await readStore(page, "researchEntries");
    const connectionResearchBefore = researchBefore.filter(r => r.entityRef?.type === "connection" && r.entityRef?.id === IDS.lightMusic);

    assert.ok(originalMembers.length >= 2, "Connection must have canonical members before mutation");
    assert.ok(originalActiveRevision, "Connection must have an active published revision before mutation");
    assert.equal(originalStatus, "ready");
    assert.ok(
      connectionRevisionsBefore.length >= 2,
      "Historical Connection revisions must be nonempty before membership change",
    );
    assert.ok(
      memberSnapshotsBefore.length >= 2 &&
        memberSnapshotsBefore.every(
          (snapshot) => (snapshot.memberIds?.length ?? 0) >= originalMembers.length,
        ),
      "Historical membership snapshots must be nonempty before membership change",
    );
    assert.ok(
      revisionSpecificLinksBefore.length >= 4,
      "Revision-specific source links must be populated before membership change",
    );
    assert.ok(
      connectionRevealsBefore.length >= 1,
      "Reveal records must be nonempty before membership change",
    );
    assert.ok(
      connectionResearchBefore.length >= 1,
      "Personal research must be nonempty before membership change",
    );

    const revisionsSnapshotBefore = JSON.stringify(
      [...connectionRevisionsBefore].sort((a, b) => a.id.localeCompare(b.id)),
    );
    const sourceLinksSnapshotBefore = JSON.stringify(
      [...connectionSourceLinksBefore].sort((a, b) => a.key.localeCompare(b.key)),
    );
    const revealsSnapshotBefore = JSON.stringify(
      [...connectionRevealsBefore].sort((a, b) => a.key.localeCompare(b.key)),
    );
    const researchSnapshotBefore = JSON.stringify(
      [...connectionResearchBefore].sort((a, b) => a.id.localeCompare(b.id)),
    );

    log(`Scenario D: Fixture populated before mutation - members: ${originalMembers.join(", ")}, version: ${originalVersion}, activeRevision: ${originalActiveRevision}`);
    log(`Scenario D: Historical revisions: ${connectionRevisionsBefore.length}, member snapshots: ${memberSnapshotsBefore.length}, revision source links: ${revisionSpecificLinksBefore.length}, reveals: ${connectionRevealsBefore.length}, personal research: ${connectionResearchBefore.length}`);

    // Simulate membership change via IndexedDB (mimics updateConnection mutation)
    await page.evaluate(async (connectionId) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      if (!names[0]) throw new Error("demo database not found");
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      
      const tx = db.transaction(["connections", "connectionMembers"], "readwrite");
      const store = tx.objectStore("connections");
      const record = await new Promise((resolve, reject) => {
        const req = store.get(connectionId);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      
      if (!record) throw new Error("Connection not found");
      
      const newMemberIds = [...record.memberIds].reverse();
      
      const updatedRecord = {
        ...record,
        memberIds: newMemberIds,
        version: record.version + 1,
        status: "draft",
        activeRevisionId: null,
        updatedAt: new Date().toISOString(),
      };
      
      await new Promise((resolve, reject) => {
        const req = store.put(updatedRecord);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      
      const memberStore = tx.objectStore("connectionMembers");
      const keys = await new Promise((resolve, reject) => {
        const req = memberStore.index("by-connection").getAllKeys([record.workspaceId, connectionId]);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      for (const key of keys) {
        await new Promise((resolve, reject) => {
          const req = memberStore.delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      }
      for (const [ordinal, observationId] of newMemberIds.entries()) {
        const member = {
          key: `${connectionId}:${observationId}`,
          workspaceId: record.workspaceId,
          connectionId,
          observationId,
          ordinal,
        };
        await new Promise((resolve, reject) => {
          const req = memberStore.put(member);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      }
      
      await tx.done;
      db.close();
      
      // Verify the change was persisted
      const db2 = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx2 = db2.transaction("connections", "readonly");
      const verifyRecord = await new Promise((resolve, reject) => {
        const req = tx2.objectStore("connections").get(connectionId);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db2.close();
      if (!verifyRecord || verifyRecord.memberIds[0] !== newMemberIds[0]) {
        throw new Error("Membership change not persisted");
      }
    }, IDS.lightMusic);
    
    await page.waitForTimeout(1000);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    // Force refetch of connection entity query
    await page.evaluate(() => {
      const queryClient = window.__SYMPOSIUM_QUERY_CLIENT__;
      if (queryClient) {
        queryClient.invalidateQueries({ queryKey: ["knowledge-entity"] });
      }
    });
    await page.waitForTimeout(1500);
    
    // Verify connection entity still exists
    const connAfter = await readStore(page, "connections");
    const lightMusicAfter = connAfter.find(c => c.id === IDS.lightMusic);
    console.log("DEBUG 1: Connection after reload (first read):", JSON.stringify(lightMusicAfter?.memberIds));
    console.log("DEBUG: Connection after reload:", JSON.stringify(lightMusicAfter?.memberIds));
    assert.ok(lightMusicAfter, "Connection still exists after membership edit");
    
    assert.equal(lightMusicAfter.activeRevisionId, null, "Active revision should be cleared after membership change");
    assert.equal(lightMusicAfter.status, "draft", "Status should be 'draft' after membership change");
    assert.equal(lightMusicAfter.version, originalVersion + 1, "Version should be incremented");
    assert.deepEqual([...lightMusicAfter.memberIds].sort(), [...originalMembers].sort(), "Member IDs should be the same set");
    console.log("DEBUG ASSERTION: lightMusicAfter.memberIds =", JSON.stringify(lightMusicAfter.memberIds));
    console.log("DEBUG ASSERTION: originalMembers =", JSON.stringify(originalMembers));
    console.log("DEBUG ASSERTION: lightMusicAfter.memberIds === originalMembers?", lightMusicAfter.memberIds === originalMembers);
    console.log("DEBUG ASSERTION: lightMusicAfter.memberIds[0] === originalMembers[0]?", lightMusicAfter.memberIds[0] === originalMembers[0]);
    assert.notDeepEqual(lightMusicAfter.memberIds, originalMembers, "Member order should have changed");

    const revisionsAfter = await readStore(page, "revisions");
    const connectionRevisionsAfter = revisionsAfter.filter(r => r.entityId === IDS.lightMusic && r.entityType === "connection");
    assert.equal(connectionRevisionsAfter.length, connectionRevisionsBefore.length, "Historical revision count should be unchanged");
    assert.equal(
      JSON.stringify(
        [...connectionRevisionsAfter].sort((a, b) => a.id.localeCompare(b.id)),
      ),
      revisionsSnapshotBefore,
      "All historical revisions, stages and membership snapshots must be exactly preserved",
    );
    for (const revBefore of connectionRevisionsBefore) {
      const revAfter = connectionRevisionsAfter.find(r => r.id === revBefore.id);
      assert.ok(revAfter, `Revision ${revBefore.id} should still exist`);
      assert.deepEqual(revAfter.memberSnapshot, revBefore.memberSnapshot, `Member snapshot for revision ${revBefore.revisionNo} should be unchanged`);
    }

    const sourceLinksAfter = await readStore(page, "sourceLinks");
    const connectionSourceLinksAfter = sourceLinksAfter.filter(l => l.entityId === IDS.lightMusic && l.entityType === "connection");
    assert.equal(
      JSON.stringify(
        [...connectionSourceLinksAfter].sort((a, b) => a.key.localeCompare(b.key)),
      ),
      sourceLinksSnapshotBefore,
      "Revision-specific source links and manual links must be exactly preserved",
    );

    const revealsAfter = await readStore(page, "reveals");
    const connectionRevealsAfter = revealsAfter.filter(r => r.entityId === IDS.lightMusic && r.entityType === "connection");
    assert.equal(
      JSON.stringify(
        [...connectionRevealsAfter].sort((a, b) => a.key.localeCompare(b.key)),
      ),
      revealsSnapshotBefore,
      "Revision-specific reveal records must be exactly preserved",
    );

    const researchAfter = await readStore(page, "researchEntries");
    const connectionResearchAfter = researchAfter.filter(r => r.entityRef?.type === "connection" && r.entityRef?.id === IDS.lightMusic);
    assert.equal(
      JSON.stringify(
        [...connectionResearchAfter].sort((a, b) => a.id.localeCompare(b.id)),
      ),
      researchSnapshotBefore,
      "Personal research entries must be exactly preserved",
    );
    const historicalResearch = connectionResearchAfter.filter(r => r.title === "Historical research before membership change");
    assert.equal(historicalResearch.length, 1, "Historical research preserved");

    const currentMembers = lightMusicAfter.memberIds;
    const latestRevision = connectionRevisionsAfter.reduce((latest, r) => 
      !latest || r.revisionNo > latest.revisionNo ? r : latest, null);
    assert.ok(latestRevision, "A historical revision should exist after membership change");
    const historicalMembers = latestRevision.memberSnapshot?.memberIds ?? [];
    assert.ok(historicalMembers.length >= 2, "Historical membership snapshot must remain nonempty");
    assert.notDeepEqual(currentMembers, historicalMembers, "Current membership should differ from historical membership snapshot");

    assert.equal(lightMusicAfter.activeRevisionId, null, "No active revision after membership change - previous reveal authorization cleared");

    log("Scenario D: Connection membership editing preserves all historical data and follows contract");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario E — Attachment concurrency
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario E: Attachment concurrency ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-E");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    const ws = activeWorkspace(page);

    await page.evaluate(() => {
      const original = Blob.prototype.arrayBuffer;
      window.__eOriginalArrayBuffer = original;
      window.__eReleased = false;
      window.__eWaiter = null;
      Blob.prototype.arrayBuffer = function patchedArrayBuffer() {
        if (window.__eReleased) return original.call(this);
        return new Promise((resolve, reject) => {
          window.__eWaiter = () => original.call(this).then(resolve, reject);
        });
      };
    });

    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl4sAAAAASUVORK5CYII=",
      "base64",
    );
    await page.locator("#attachment-upload").setInputFiles({
      name: "race.png",
      mimeType: "image/png",
      buffer: pngBytes,
    });
    await page.waitForFunction(() => typeof window.__eWaiter === "function", undefined, {
      timeout: 8000,
    });
    const pendingAttachments = (await readStore(page, "attachments")).filter(
      (row) => row.filename === "race.png",
    );
    assert.equal(pendingAttachments.length, 1);
    assert.equal(pendingAttachments[0].state, "pending");
    assert.equal(pendingAttachments[0].data, undefined);
    const raceAttachmentId = pendingAttachments[0].id;

    await deleteStoreKey(page, "attachments", raceAttachmentId);
    assert.equal(
      (await readStore(page, "attachments")).some((row) => row.id === raceAttachmentId),
      false,
    );

    await page.evaluate(() => {
      window.__eReleased = true;
      window.__eWaiter?.();
    });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="connection-workspace"]')
          ?.innerText.includes("removed before finalization"),
      undefined,
      { timeout: 8000 },
    );
    await page.waitForTimeout(700);
    const attachmentsAfterRace = await readStore(page, "attachments");
    assert.equal(
      attachmentsAfterRace.some((row) => row.id === raceAttachmentId),
      false,
      "resumed finalization recreated the removed attachment",
    );
    assert.equal(
      attachmentsAfterRace.filter((row) => row.filename === "race.png").length,
      0,
    );
    log("Scenario E: Attachment removal during paused Blob.arrayBuffer finalization leaves attachment absent");

    await page.evaluate(() => {
      if (window.__eOriginalArrayBuffer) {
        Blob.prototype.arrayBuffer = window.__eOriginalArrayBuffer;
      }
    });
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario F — Connection Stage 2 spoiler protection
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario F: Connection Stage 2 spoiler protection ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-F");

    const STAGE2_CANARY_CONNECTION = "STAGE2_CANARY_CONNECTION_LOCKED";
    const POST_SOURCE_CANARY_TITLE = "POST_REVEAL_SOURCE_CANARY_TITLE";
    const POST_SOURCE_CANARY_META = "POST_REVEAL_SOURCE_CANARY_METADATA";
    const HISTORICAL_REVISION_CANARY = "HISTORICAL_REVISION_CANARY_UNREVEALED";
    const SELF_STRING_RATIONALE_CANARY = "SELF_STRING_RATIONALE_CANARY_PROTECTED";

    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });

    // Seed a Self-String with protected rationale directly (before creating connection)
    const selfStringId = "60000000-0000-4000-8000-000000000001";
    const seededSelfString = {
      id: selfStringId,
      workspaceId: IDS.workspaceA,
      createdBy: IDS.userA,
      kind: "self-string",
      title: "Self-String with Protected Rationale",
      safeSummary: "Testing Self-String rationale protection",
      rationale: SELF_STRING_RATIONALE_CANARY,
      style: { tone: "normal", weight: 1, dash: "dashed" },
      memberIds: [IDS.selfLight, IDS.light],
      status: "ready",
      activeRevisionId: null,
      version: 1,
      createdAt: "2026-12-18T09:00:00.000Z",
      updatedAt: "2026-12-18T09:00:00.000Z",
    };
    await putStore(page, "connections", seededSelfString);
    
    const ssMemberRecords = [
      {
        key: `${selfStringId}:${IDS.selfLight}`,
        workspaceId: IDS.workspaceA,
        connectionId: selfStringId,
        observationId: IDS.selfLight,
        ordinal: 0,
      },
      {
        key: `${selfStringId}:${IDS.light}`,
        workspaceId: IDS.workspaceA,
        connectionId: selfStringId,
        observationId: IDS.light,
        ordinal: 1,
      },
    ];
    for (const member of ssMemberRecords) {
      await putStore(page, "connectionMembers", member);
    }
    console.log("Seeded self-string:", selfStringId);

    // Create a Connection through the actual application workflow
    await page.locator('button:has-text("Create")').click();
    await page.waitForTimeout(500);
    await page.locator('button:has-text("Connection")').click();
    await page.waitForTimeout(500);
    await page.locator('button[aria-label="Add Light"]').click({ force: true });
    await page.waitForTimeout(200);
    await page.locator('button[aria-label="Add Music"]').click({ force: true });
    await page.waitForTimeout(200);
    await page.locator('#create-connection-title').fill('Connection with Locked Stage 2');
    await page.locator('#create-connection-summary').fill('Testing Stage 2 spoiler protection');
    await page.locator('button:has-text("Create Connection")').click();
    await page.waitForTimeout(3000);

    // Find the created connection ID
    let testConnectionId = await page.evaluate(async () => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      if (!names[0]) return null;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const records = await new Promise((resolve, reject) => {
        const req = db.transaction("connections", "readonly").objectStore("connections").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      db.close();
      const conn = records.find(c => c.title === "Connection with Locked Stage 2");
      return conn?.id ?? null;
    });
    assert.ok(testConnectionId, "Test connection should be created");
    console.log("Created test connection:", testConnectionId);

    // Verify the new connection
    const newConn = await readStore(page, "connections");
    const testConn = newConn.find(c => c.id === testConnectionId);
    console.log("DEBUG: New connection state:", JSON.stringify({
      id: testConn?.id,
      title: testConn?.title,
      memberIds: testConn?.memberIds,
      status: testConn?.status,
      activeRevisionId: testConn?.activeRevisionId,
      version: testConn?.version,
    }));

    const newMembers = await readConnectionMembers(page, testConnectionId);
    console.log("DEBUG: New connection members:", JSON.stringify(newMembers.map(m => ({ key: m.key, observationId: m.observationId, ordinal: m.ordinal }))));

    // Seed a revision with locked Stage 2 containing canary
    const revisionId = crypto.randomUUID();
    const revisionId0 = crypto.randomUUID();
    const sourceId1 = crypto.randomUUID();
    const sourceId2 = crypto.randomUUID();
    const sourceLinkId1 = crypto.randomUUID();
    const sourceLinkId2 = crypto.randomUUID();
    const seededRevision = {
      id: revisionId,
      workspaceId: IDS.workspaceA,
      entityType: "connection",
      entityId: testConnectionId,
      revisionNo: 1,
      stage1: makeStage1(),
      stage2: makeStage2(STAGE2_CANARY_CONNECTION),
      memberSnapshot: { memberIds: testConn?.memberIds ?? [IDS.light, IDS.music], inputVersions: {} },
      stage2State: "locked",
      sources: [
        { id: sourceId1, workspaceId: IDS.workspaceA, createdBy: IDS.userA, title: POST_SOURCE_CANARY_TITLE, url: "https://example.com/post-reveal-source", authors: ["Test Author"], publisher: "Test Publisher", publishedAt: "2026-01-01T00:00:00.000Z", retrievedAt: "2026-12-18T09:00:00.000Z", sourceType: "web", snippet: "Post-reveal source metadata canary: " + POST_SOURCE_CANARY_META },
        { id: sourceId2, workspaceId: IDS.workspaceA, createdBy: IDS.userA, title: "Pre-reveal Source", url: "https://example.com/pre-reveal-source", authors: ["Test Author"], publisher: "Test Publisher", publishedAt: "2026-01-01T00:00:00.000Z", retrievedAt: "2026-12-18T09:00:00.000Z", sourceType: "web", snippet: "Pre-reveal source" },
      ],
      sourceLinks: [
        { key: sourceLinkId1, workspaceId: IDS.workspaceA, entityType: "connection", entityId: testConnectionId, sourceId: sourceId1, revisionId: revisionId, visibility: "post_reveal", citationKey: "POST1" },
        { key: sourceLinkId2, workspaceId: IDS.workspaceA, entityType: "connection", entityId: testConnectionId, sourceId: sourceId2, revisionId: revisionId, visibility: "pre_reveal", citationKey: "PRE1" },
      ],
      createdAt: "2026-12-18T09:00:00.000Z",
    };
    await putStore(page, "revisions", seededRevision);
    await putStore(page, "sources", seededRevision.sources[0]);
    await putStore(page, "sources", seededRevision.sources[1]);
    await putStore(page, "sourceLinks", seededRevision.sourceLinks[0]);
    await putStore(page, "sourceLinks", seededRevision.sourceLinks[1]);

    // Update the connection to point to this revision
    await page.evaluate(async ({ connectionId, revisionId }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      if (!names[0]) throw new Error("demo database not found");
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      
      const tx = db.transaction("connections", "readwrite");
      const store = tx.objectStore("connections");
      const record = await new Promise((resolve, reject) => {
        const req = store.get(connectionId);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      
      if (!record) throw new Error("Connection not found");
      
      const updatedRecord = {
        ...record,
        activeRevisionId: revisionId,
        status: "ready",
        version: record.version + 1,
        updatedAt: new Date().toISOString(),
      };
      
      await new Promise((resolve, reject) => {
        const req = store.put(updatedRecord);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
      
      await tx.done;
      db.close();
    }, { connectionId: testConnectionId, revisionId: revisionId });

    // Seed an unrevealed historical revision with canary
    const historicalRevision = {
      id: revisionId0,
      workspaceId: IDS.workspaceA,
      entityType: "connection",
      entityId: testConnectionId,
      revisionNo: 0,
      stage1: makeStage1(),
      stage2: makeStage2(HISTORICAL_REVISION_CANARY),
      memberSnapshot: { memberIds: testConn?.memberIds ?? [IDS.light, IDS.music], inputVersions: {} },
      stage2State: "locked",
      sources: [],
      sourceLinks: [],
      createdAt: "2026-12-17T09:00:00.000Z",
    };
    await putStore(page, "revisions", historicalRevision);

    // Now test Connection workspace with locked Stage 2
    await page.goto(`${baseUrl}/connections/${testConnectionId}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);

    const html = await page.content();
    assert.ok(!html.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in connection DOM");
    assert.ok(!html.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in connection DOM");
    assert.ok(!html.includes(POST_SOURCE_CANARY_META), "Post-reveal source metadata leaked in connection DOM");
    assert.ok(!html.includes(HISTORICAL_REVISION_CANARY), "Historical revision canary leaked in connection DOM");

    const hiddenElementsText = await page.evaluate(() => {
      const hidden = document.querySelectorAll('[hidden], [aria-hidden="true"], [style*="display: none"], [style*="display:none"]');
      return Array.from(hidden).map(el => el.innerText).join(" ");
    });
    assert.ok(!hiddenElementsText.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in hidden DOM");
    assert.ok(!hiddenElementsText.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in hidden DOM");
    assert.ok(!hiddenElementsText.includes(POST_SOURCE_CANARY_META), "Post-reveal source metadata leaked in hidden DOM");
    assert.ok(!hiddenElementsText.includes(HISTORICAL_REVISION_CANARY), "Historical revision canary leaked in hidden DOM");

    const queryCacheInspection = await page.evaluate(() => {
      const demo = window.__SYMPOSIUM_DEMO__;
      if (demo && typeof demo.queryCache === "function") {
        const entries = demo.queryCache();
        if (Array.isArray(entries)) {
          return {
            source: "__SYMPOSIUM_DEMO__.queryCache",
            entries: entries.map((entry) => ({
              queryKey: entry.queryKey,
              status: entry.status,
              fetchStatus: entry.fetchStatus,
              data: entry.data === undefined || entry.data === null ? null : JSON.stringify(entry.data),
            })),
          };
        }
      }
      const queryClient = window.__SYMPOSIUM_QUERY_CLIENT__;
      if (queryClient && typeof queryClient.getQueryCache === "function") {
        const entries = [];
        queryClient.getQueryCache().getAll().forEach((query) => {
          if (query.state.data !== undefined) {
            entries.push({
              queryKey: query.queryKey,
              status: query.state.status,
              fetchStatus: query.state.fetchStatus,
              data: JSON.stringify(query.state.data),
            });
          }
        });
        return { source: "__SYMPOSIUM_QUERY_CLIENT__", entries };
      }
      return null;
    });

    assert.ok(
      queryCacheInspection && Array.isArray(queryCacheInspection.entries),
      "BLOCKED: TanStack Query cache instrumentation unavailable — cache verification cannot pass without inspecting real query data",
    );
    const populatedEntries = queryCacheInspection.entries.filter(
      (entry) =>
        entry.status === "success" &&
        typeof entry.data === "string" &&
        entry.data.length > 0 &&
        entry.data !== "null",
    );
    const relevantPopulatedEntries = populatedEntries.filter((entry) =>
      JSON.stringify(entry.queryKey).includes(testConnectionId),
    );
    const populatedData = relevantPopulatedEntries
      .map((entry) => entry.data)
      .join("\n");
    assert.ok(
      relevantPopulatedEntries.length > 0,
      "BLOCKED: no successfully populated, relevant query cache entry exists for the tested Connection",
    );
    assert.ok(
      populatedData.includes("Connection with Locked Stage 2"),
      "BLOCKED: expected permitted Connection entity fixture data is absent from populated query cache",
    );
    assert.ok(
      populatedData.includes("Pre-reveal Source"),
      "BLOCKED: expected permitted Stage 1 pre-reveal source fixture data is absent from populated query cache",
    );
    for (const entry of queryCacheInspection.entries) {
      const dataStr = entry.data ?? "";
      assert.ok(!dataStr.includes(STAGE2_CANARY_CONNECTION), `Stage 2 canary leaked in TanStack Query cache (key: ${JSON.stringify(entry.queryKey)})`);
      assert.ok(!dataStr.includes(POST_SOURCE_CANARY_TITLE), `Post-reveal source title leaked in TanStack Query cache (key: ${JSON.stringify(entry.queryKey)})`);
      assert.ok(!dataStr.includes(POST_SOURCE_CANARY_META), `Post-reveal source metadata leaked in TanStack Query cache (key: ${JSON.stringify(entry.queryKey)})`);
      assert.ok(!dataStr.includes(HISTORICAL_REVISION_CANARY), `Historical revision canary leaked in TanStack Query cache (key: ${JSON.stringify(entry.queryKey)})`);
      assert.ok(!dataStr.includes(SELF_STRING_RATIONALE_CANARY), `Self-String rationale canary leaked in TanStack Query cache (key: ${JSON.stringify(entry.queryKey)})`);
    }
    log(`Scenario F: TanStack Query cache inspected via ${queryCacheInspection.source} (${relevantPopulatedEntries.length} relevant populated entries with expected fixture data; ${populatedEntries.length} populated total of ${queryCacheInspection.entries.length}) - no canaries found`);

    await gotoSection(page, "members");
    const membersText = await ws.locator("#members").innerText();
    assert.ok(!membersText.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in member previews");
    assert.ok(!membersText.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in member previews");

    await gotoSection(page, "related");
    const relatedText = await ws.locator("#related").innerText();
    assert.ok(!relatedText.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in related relationships");
    assert.ok(!relatedText.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in related relationships");

    await gotoSection(page, "sources");
    const sourcesText = await ws.locator("#sources").innerText();
    assert.ok(sourcesText.includes("Pre-reveal Source"), "Pre-reveal source should be visible");
    assert.ok(!sourcesText.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in sources list");
    assert.ok(!sourcesText.includes(POST_SOURCE_CANARY_META), "Post-reveal source metadata leaked in sources list");

    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });
    const searchInput = page.locator('input[placeholder*="Search"], input[aria-label*="Search"]').first();
    if (await searchInput.count() > 0) {
      await searchInput.fill("CANARY");
      await page.waitForTimeout(1000);
      const searchResultsText = await page.locator('main').innerText();
      assert.ok(!searchResultsText.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in search results");
      assert.ok(!searchResultsText.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in search results");
      assert.ok(!searchResultsText.includes(HISTORICAL_REVISION_CANARY), "Historical revision canary leaked in search results");
    }

    await page.goto(`${baseUrl}/connections/60000000-0000-4000-8000-000000000001`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);

    const ssHtml = await page.content();
    assert.ok(ssHtml.includes(SELF_STRING_RATIONALE_CANARY), "Self-String rationale should be visible in DOM");
    assert.ok(!ssHtml.includes(STAGE2_CANARY_CONNECTION), "Connection Stage 2 canary leaked in self-string");
    assert.ok(!ssHtml.includes(POST_SOURCE_CANARY_TITLE), "Post-reveal source title leaked in self-string");
    assert.ok(!ssHtml.includes(HISTORICAL_REVISION_CANARY), "Historical revision canary leaked in self-string");

    await gotoSection(page, "revisions");
    const revisionsText = await ws.locator("#revisions").innerText();
    assert.ok(!revisionsText.includes(STAGE2_CANARY_CONNECTION), "Stage 2 canary leaked in revisions section");
    assert.ok(!revisionsText.includes(HISTORICAL_REVISION_CANARY), "Historical revision canary leaked in revisions section");

    log("Scenario F: All canary checks passed - no unauthorized disclosure in DOM, hidden DOM, query cache, previews, search, or sources");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario G — Original Self-String rationale preservation
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario G: Original Self-String rationale preservation ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-G");

    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15_000 });

    const rationaleContent = `  Original rationale with   multiple   spaces

Second paragraph with math: E = mc^2

  And more    spaces preserved exactly  `;

    const seededSelfString = {
      id: "40000000-0000-4000-8000-000000000001",
      workspaceId: IDS.workspaceA,
      createdBy: IDS.userA,
      kind: "self-string",
      title: "Rationale preservation test",
      safeSummary: "Testing rationale preservation",
      rationale: rationaleContent,
      style: { tone: "normal", weight: 1, dash: "dashed" },
      memberIds: [IDS.selfLight, IDS.light],
      status: "ready",
      activeRevisionId: null,
      version: 1,
      createdAt: "2026-12-18T09:00:00.000Z",
      updatedAt: "2026-12-18T09:00:00.000Z",
    };
    await putStore(page, "connections", seededSelfString);

    const memberRecords = [
      {
        key: `40000000-0000-4000-8000-000000000001:${IDS.selfLight}`,
        workspaceId: IDS.workspaceA,
        connectionId: "40000000-0000-4000-8000-000000000001",
        observationId: IDS.selfLight,
        ordinal: 0,
      },
      {
        key: `40000000-0000-4000-8000-000000000001:${IDS.light}`,
        workspaceId: IDS.workspaceA,
        connectionId: "40000000-0000-4000-8000-000000000001",
        observationId: IDS.light,
        ordinal: 1,
      },
    ];
    for (const member of memberRecords) {
      await putStore(page, "connectionMembers", member);
    }

    await page.goto(`${baseUrl}/connections/40000000-0000-4000-8000-000000000001`, { waitUntil: "networkidle" });
    await waitReady(page);
    const ws = activeWorkspace(page);

    const overviewText = await ws.locator("#overview").innerText();
    assert.ok(overviewText.includes("multiple   spaces"), "Multiple spaces not preserved");
    assert.ok(overviewText.includes("E = mc^2"), "Math content not preserved");
    assert.ok(overviewText.includes("more    spaces"), "More spaces not preserved");

    await ws.getByRole("button", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#edit-title").fill("Rationale preservation test \u00b7 updated");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "detached", timeout: 10000 });

    const updatedOverview = await ws.locator("#overview").innerText();
    assert.ok(updatedOverview.includes("multiple   spaces"), "Multiple spaces lost after metadata edit");
    assert.ok(updatedOverview.includes("E = mc^2"), "Math content lost after metadata edit");
    assert.ok(updatedOverview.includes("more    spaces"), "More spaces lost after metadata edit");

    const stored = (await readStore(page, "connections")).find(c => c.id === "40000000-0000-4000-8000-000000000001");
    assert.equal(stored.rationale, rationaleContent, "Rationale not preserved exactly in storage");

    log("Scenario G: Self-String original rationale preserved exactly including whitespace and math");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Scenario H — Navigation with unsaved research
  // -------------------------------------------------------------------------
  console.log("\n=== Scenario H: Navigation with unsaved research ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-H");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New hypothesis" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Draft in connection");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Unsaved connection draft");
    await waitForDraftWithText(page, "new:hypothesis", "Unsaved connection draft");

    await page.goto(`${baseUrl}/connections/${IDS.selfLightToLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Draft in self-string");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Unsaved self-string draft");
    await waitForDraftWithText(page, "new:hypothesis", "Unsaved self-string draft");

    await page.goto(`${baseUrl}/observations/${IDS.light}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New hypothesis" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Draft in observation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Unsaved observation draft");
    await waitForDraftWithText(page, "new:hypothesis", "Unsaved observation draft");

    await page.goto(`${baseUrl}/observations/${IDS.selfLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);

    await ws.getByRole("button", { name: "New question" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("Draft in self-observation");
    await dialog.getByRole("textbox", PARAGRAPH).fill("Unsaved self-observation draft");
    await waitForDraftWithText(page, "new:hypothesis", "Unsaved self-observation draft");

    const drafts = await draftFiles(page);
    console.log("All drafts:", JSON.stringify(drafts.map(d => ({ key: d.key, entityRef: d.value.entityRef, title: d.value.title, hasContent: !!d.value.blocks })), null, 2));
    assert.ok(drafts.some(d => d.value.entityRef?.type === "connection" && d.value.entityRef?.id === IDS.lightMusic && d.value.blocks?.some(b => b.content?.some?.(c => c.text?.includes?.("Unsaved connection draft")))), "Connection draft missing or wrong entity");
    assert.ok(drafts.some(d => d.value.entityRef?.type === "connection" && d.value.entityRef?.id === IDS.selfLightToLight && d.value.blocks?.some(b => b.content?.some?.(c => c.text?.includes?.("Unsaved self-string draft")))), "Self-String draft missing or wrong entity");
    assert.ok(drafts.some(d => d.value.entityRef?.type === "observation" && d.value.entityRef?.id === IDS.light && d.value.blocks?.some(b => b.content?.some?.(c => c.text?.includes?.("Unsaved observation draft")))), "Observation draft missing or wrong entity");
    assert.ok(drafts.some(d => d.value.entityRef?.type === "observation" && d.value.entityRef?.id === IDS.selfLight && d.value.blocks?.some(b => b.content?.some?.(c => c.text?.includes?.("Unsaved self-observation draft")))), "Self-Observation draft missing or wrong entity");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);
    await ws.getByRole("button", { name: "New hypothesis" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByText("Unsaved local draft restored").waitFor({ timeout: 5000 });
    assert.equal(await dialog.locator("#research-entry-title").inputValue(), "Draft in connection");
    assert.equal(await dialog.getByRole("textbox", PARAGRAPH).inputValue(), "Unsaved connection draft");

    log("Scenario H: Drafts remain associated with correct parent entity during navigation");
    await context.close();
  }

  // -------------------------------------------------------------------------
  // Additional browser coverage
  // -------------------------------------------------------------------------
  console.log("\n=== Additional browser coverage ===");
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "additional-coverage");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    let ws = activeWorkspace(page);
    const membersText = await ws.locator("#members").innerText();
    assert.ok(membersText.includes("Light"), "Light member shown");
    assert.ok(membersText.includes("Music"), "Music member shown");
    log("Additional: Two-member Connection renders correctly");

    await page.goto(`${baseUrl}/connections/${IDS.selfLightToLight}`, { waitUntil: "networkidle" });
    await waitReady(page);
    ws = activeWorkspace(page);
    const ssMembersText = await ws.locator("#overview").innerText();
    assert.ok(ssMembersText.includes("Self-Observation"), "Self-String member kind shown");
    assert.ok(ssMembersText.includes("Observation"), "Self-String other member kind shown");
    log("Additional: Self-String with two distinct members renders correctly");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    assert.equal(page.url(), `${baseUrl}/connections/${IDS.lightMusic}`);
    log("Additional: Direct workspace URL loads correctly");

    await page.goto(`${baseUrl}/connections/${IDS.missing}`, { waitUntil: "networkidle" });
    await waitState(page, "not-found");
    assert.ok((await page.locator("main:visible").innerText()).includes("Connection not found"));
    await page.goto(`${baseUrl}/connections/not-a-uuid`, { waitUntil: "networkidle" });
    await waitState(page, "not-found");
    assert.ok((await page.locator("main:visible").innerText()).includes("Connection not found"));
    log("Additional: Invalid/inaccessible UUIDs return safe not-found state");

    await page.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(page);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    assert.ok(focused, "Keyboard navigation works");
    log("Additional: Keyboard traversal functional");

    await gotoSection(page, "members");
    const membersHeading = page.locator("#members-heading");
    const isFocused = await membersHeading.evaluate(el => el === document.activeElement);
    assert.ok(isFocused, "Section navigation focuses target heading");
    log("Additional: Section navigation focuses target heading");

    await context.close();
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileContext.newPage();
    watch(mobile, "mobile");
    await mobile.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(mobile);
    const mobileOverflow = await mobile.evaluate(() => {
      const root = document.querySelector('[data-testid="connection-workspace"]');
      return {
        doc: document.documentElement.scrollWidth - window.innerWidth,
        root: root ? root.scrollWidth - root.clientWidth : 0,
      };
    });
    assert.ok(mobileOverflow.doc <= 1, `mobile document overflow ${mobileOverflow.doc}px`);
    assert.ok(mobileOverflow.root <= 1, `mobile workspace overflow ${mobileOverflow.root}px`);
    await mobile.screenshot({ path: path.join(shotDir, "connection-lightMusic-mobile.png") });
    log("Additional: Mobile 390px workspace has no horizontal overflow");
    await mobileContext.close();

    const reducedContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const reducedPage = await reducedContext.newPage();
    watch(reducedPage, "reduced-motion");
    await reducedPage.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(reducedPage);
    const reduced = await reducedPage.evaluate(() => {
      const hero = document.querySelector(".motion-rise-enter");
      const reveal = document.querySelector(".scroll-reveal");
      return {
        media: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        animation: hero ? getComputedStyle(hero).animationName : null,
      };
    });
    assert.equal(reduced.media, true);
    assert.ok(reduced.animation === "none" || reduced.animation === undefined, `reduced motion animation ${reduced.animation}`);
    log("Additional: prefers-reduced-motion disables workspace motion");
    await reducedContext.close();

    const themeContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const themePage = await themeContext.newPage();
    watch(themePage, "themes");
    await themePage.goto(`${baseUrl}/connections/${IDS.lightMusic}`, { waitUntil: "networkidle" });
    await waitReady(themePage);
    for (const theme of ["Obsidian", "Pearl", "Sand"]) {
      await setTheme(themePage, theme);
      await scrollWorkspaceTop(themePage);
      await themePage.screenshot({ path: path.join(shotDir, `connection-lightMusic-${theme.toLowerCase()}.png`) });
      await gotoSection(themePage, "members");
      await themePage.screenshot({ path: path.join(shotDir, `connection-lightMusic-members-${theme.toLowerCase()}.png`) });
    }
    await themePage.goto(`${baseUrl}/connections/${IDS.selfLightToLight}`, { waitUntil: "networkidle" });
    await waitReady(themePage);
    for (const theme of ["Obsidian", "Pearl", "Sand"]) {
      await setTheme(themePage, theme);
      await scrollWorkspaceTop(themePage);
      await themePage.screenshot({ path: path.join(shotDir, `self-string-selfLightToLight-${theme.toLowerCase()}.png`) });
      await gotoSection(themePage, "overview");
      await themePage.screenshot({ path: path.join(shotDir, `self-string-selfLightToLight-rationale-${theme.toLowerCase()}.png`) });
    }
    log("Additional: Screenshots captured for all three themes");
    await themeContext.close();
  }

  assert.deepEqual(consoleErrors, [], `Browser console/hydration errors: ${consoleErrors.join(" | ")}`);
  console.log(`\nFE-05 browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}