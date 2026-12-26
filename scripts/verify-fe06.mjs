import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-06");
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
  revisionLight: "50000000-0000-4000-8000-000000000001",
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

async function scrollWorkspaceTop(page) {
  await page.evaluate(() => {
    const root = Array.from(
      document.querySelectorAll(
        '[data-testid="connection-workspace"], [data-testid="observation-workspace"]',
      ),
    ).find((element) => element.getBoundingClientRect().width > 0);
    if (root) root.scrollTop = 0;
  });
  await page.waitForTimeout(200);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(shotDir, name) });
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
  await page.waitForTimeout(350);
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

async function queryCacheText(page) {
  const entries = await page.evaluate(
    () => window.__SYMPOSIUM_DEMO__?.queryCache?.() ?? null,
  );
  assert.ok(
    Array.isArray(entries),
    "Demo query-cache inspection hook should be available",
  );
  return JSON.stringify(entries);
}

async function currentGenerationInfo(page) {
  return page.evaluate(() => {
    const element = document.querySelector('[data-testid="generation-status"]');
    if (!element) return null;
    return {
      id: element.getAttribute("data-job-id"),
      state: element.getAttribute("data-job-state"),
      attempt: element.getAttribute("data-job-attempt"),
    };
  });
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
  while (Date.now() < deadline) {
    const info = await currentGenerationInfo(page);
    if (info && (!expectedJobId || info.id === expectedJobId)) {
      if (info.id) jobId = info.id;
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
  return { states, finalState, jobId };
}

async function waitForNewJob(page, previousJobId, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const info = await currentGenerationInfo(page);
    if (info && info.id && info.id !== previousJobId) return info;
    await page.waitForTimeout(100);
  }
  throw new Error("A new generation job was not observed");
}

async function waitForNewJobStatus(page, previousJobId, timeout = 25_000) {
  const info = await waitForNewJob(page, previousJobId, timeout);
  return waitForGenerationStatus(page, timeout, info.id);
}

async function retryAndWait(page) {
  const previous = await currentGenerationInfo(page);
  assert.ok(previous?.id, "Expected an existing failed generation job before retry");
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

async function waitForGenerationState(page, state, timeout = 20_000) {
  await page.waitForFunction(
    (target) =>
      document
        .querySelector('[data-testid="generation-status"]')
        ?.getAttribute("data-job-state") === target,
    state,
    { timeout },
  );
  return page
    .locator('[data-testid="generation-status"]')
    .first()
    .getAttribute("data-job-id");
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

async function revealStage2(page, { expectCancel = false } = {}) {
  await gotoSection(page, "stage-2");
  const stage2 = activeWorkspace(page).locator("#stage-2");
  await stage2.getByRole("button", { name: "Reveal Stage 2" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const description = await dialog.innerText();
  assert.ok(
    description.includes("established solution") ||
      description.includes("model-generated solution"),
    "Reveal confirmation should explain Stage 2 contents",
  );
  if (expectCancel) {
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    return false;
  }
  await dialog.getByRole("button", { name: "Reveal Stage 2" }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForTimeout(350);
  return true;
}

async function regenerateFromWorkspace(page) {
  await gotoSection(page, "stage-1");
  const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
  await panel.getByRole("button", { name: "Regenerate research" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const description = await dialog.innerText();
  assert.ok(
    description.includes("new immutable research revision") &&
      description.includes("begins locked"),
    "Regeneration dialog should explain new revision and lock semantics",
  );
  await dialog.getByRole("button", { name: "Create new revision" }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
}

async function generateFromWorkspace(page) {
  await gotoSection(page, "stage-1");
  const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
  await panel.getByRole("button", { name: "Generate research" }).click();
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
  await page.locator("#create-observation-summary").fill("Created for FE-06 verification");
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

async function createConnectionViaUI(
  page,
  title,
  memberTitles,
  { generate = false } = {},
) {
  await openPlaygroundCreate(page);
  await page.getByRole("group", { name: "Entity kind" }).getByRole("button", { name: "Connection", exact: true }).click();
  await page.waitForTimeout(250);
  for (const memberTitle of memberTitles) {
    await page.locator(`button[aria-label="Add ${memberTitle}"]`).click({ force: true });
    await page.waitForTimeout(150);
  }
  await page.locator("#create-connection-title").fill(title);
  await page.locator("#create-connection-summary").fill("Created for FE-06 verification");
  if (generate) {
    await page.getByRole("button", { name: "Create & generate" }).click();
    await page.waitForURL(/\/connections\/[0-9a-f-]+$/, { timeout: 15_000 });
    const id = page.url().split("/").pop();
    await waitReady(page);
    return id;
  }
  await page.getByRole("button", { name: "Create Connection" }).click();
  await page.waitForTimeout(700);
  const connections = await readStore(page, "connections");
  const created = connections.find((item) => item.title === title);
  assert.ok(created, `Connection "${title}" should be persisted`);
  return created.id;
}

async function switchDemoSession(page, displayName) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
  await page.locator("details summary", { hasText: "Demo · IndexedDB" }).click();
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: new RegExp(displayName) }).first().click();
  await page.waitForTimeout(600);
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

function assertNoCanary(haystack, canary, label) {
  assert.ok(
    !haystack.includes(canary),
    `${label} leaked canary "${canary}"`,
  );
}

try {
  // =========================================================================
  // Scenario A — Complete Observation learning journey
  // =========================================================================
  {
    console.log("\n=== Scenario A: Complete Observation learning journey ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-A");
    const observationId = await createObservationViaUI(page, "Light", {
      generate: true,
    });
    assert.match(observationId, /^[0-9a-f-]+$/);
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.ok(
      progress.states.some((state) =>
        ["queued", "retrieving", "generating", "validating", "publishing"].includes(
          state,
        ),
      ),
      `Expected observable nonterminal progress, saw ${progress.states.join(", ")}`,
    );
    assert.ok(
      progress.states.includes("generating") ||
        progress.states.includes("validating") ||
        progress.states.includes("publishing"),
      `Expected simulated lifecycle progress states, saw ${progress.states.join(", ")}`,
    );

    const stores = await readStores(page, [
      "observations",
      "revisions",
      "sourceLinks",
      "sources",
      "generationJobs",
    ]);
    const observation = stores.observations.find(
      (item) => item.id === observationId,
    );
    const revisions = stores.revisions.filter(
      (item) => item.entityId === observationId,
    );
    assert.equal(revisions.length, 1, "Exactly one revision should be published");
    const revision = revisions[0];
    assert.equal(revision.revisionNo, 1);
    assert.equal(revision.provenance.source, "simulated-demo");
    assert.equal(observation.activeRevisionId, revision.id);
    assert.equal(observation.status, "ready");
    assert.equal(revision.memberSnapshot, null);
    assert.ok(revision.stage1.investigationQuestions.length >= 3);
    const stage2Text = stage2Signature(revision);
    assert.ok(stage2Text.length > 10, "Stage 2 signature text should exist");

    await gotoSection(page, "stage-1");
    const stage1Text = await activeWorkspace(page).locator("#stage-1").innerText();
    assert.ok(stage1Text.includes("Investigation questions"));
    assert.ok(stage1Text.includes("Original problem"));
    assert.ok(
      stage1Text.toLowerCase().includes("simulated demo research"),
      "Stage 1 should clearly identify simulated demo research",
    );
    assert.ok(
      (await activeWorkspace(page).locator('[data-testid="investigation-question"]').count()) >= 3,
      "Investigation questions should be individually referenceable",
    );
    await shot(page, "observation-investigation.png");
    const lockedDom = await page.content();
    assertNoCanary(lockedDom, stage2Text, "Locked Observation DOM");
    const lockedCache = await queryCacheText(page);
    assertNoCanary(lockedCache, stage2Text, "Locked Observation query cache");
    const lockedStage2 = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(lockedStage2.includes("Stage 2 is locked"));

    await createPersonalEntry(
      page,
      "New hypothesis",
      "Personal observation hypothesis",
      "Independent hypothesis with E = mc^2 before reveal.",
    );
    const researchBefore = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === observationId || entry.entityId === observationId,
      ),
    );

    // Cancelled confirmation must reveal nothing.
    await revealStage2(page, { expectCancel: true });
    let reveals = await readStore(page, "reveals");
    assert.equal(
      reveals.filter((reveal) => reveal.revisionId === revision.id).length,
      0,
      "Cancelled confirmation must not persist a reveal",
    );
    assert.ok(
      !(await activeWorkspace(page).locator("#stage-2").innerText()).includes(stage2Text),
    );

    await revealStage2(page);
    await page.waitForTimeout(400);
    const revealedText = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(revealedText.includes(stage2Text), "Stage 2 content should be shown after reveal");
    const revealedHtml = await page.content();
    assert.ok(revealedHtml.includes(stage2Text));
    reveals = await readStore(page, "reveals");
    const revisionReveals = reveals.filter(
      (reveal) => reveal.revisionId === revision.id,
    );
    assert.equal(revisionReveals.length, 1);
    assert.equal(revisionReveals[0].userId, IDS.userA);
    assert.equal(revisionReveals[0].workspaceId, IDS.workspaceA);
    assert.equal(revisionReveals[0].entityId, observationId);

    await gotoSection(page, "sources");
    const sourcesText = await activeWorkspace(page).locator("#sources").innerText();
    assert.ok(sourcesText.includes("Simulated post-reveal dossier: Light"));
    assert.ok(sourcesText.includes("Post-reveal"));

    const researchAfter = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === observationId || entry.entityId === observationId,
      ),
    );
    assert.equal(researchAfter, researchBefore, "Personal research must be unchanged");

    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await gotoSection(page, "stage-2");
    const afterReload = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(afterReload.includes(stage2Text), "Reveal state must persist after reload");
    assert.ok(
      (await activeWorkspace(page).locator("#personal-research").innerText()).includes(
        "Personal observation hypothesis",
      ),
      "Personal hypothesis should persist after reload",
    );
    log("Scenario A: Complete Observation generation, investigation, personal hypothesis and explicit reveal journey persisted");
    await context.close();
  }

  // =========================================================================
  // Scenario B — Complete Connection learning journey (multi-member)
  // =========================================================================
  {
    console.log("\n=== Scenario B: Complete Connection learning journey ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-B");
    const connectionId = await createConnectionViaUI(
      page,
      "Light, Music and Wave triangle",
      ["Light", "Music", "Wave Phenomena"],
      { generate: true },
    );
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    const stores = await readStores(page, [
      "connections",
      "revisions",
      "connectionMembers",
      "generationJobs",
    ]);
    const connection = stores.connections.find((item) => item.id === connectionId);
    const revisions = stores.revisions.filter(
      (item) => item.entityId === connectionId,
    );
    const members = stores.connectionMembers
      .filter((item) => item.connectionId === connectionId)
      .sort((a, b) => a.ordinal - b.ordinal);
    assert.equal(revisions.length, 1, "One canonical revision for the Connection");
    const revision = revisions[0];
    assert.equal(revision.entityType, "connection");
    assert.equal(revision.memberSnapshot.memberIds.length, 3);
    assert.deepEqual(
      revision.memberSnapshot.memberIds,
      members.map((member) => member.observationId),
      "Revision should capture canonical ordered membership",
    );
    assert.deepEqual(revision.memberSnapshot.memberIds, [
      IDS.light,
      IDS.music,
      IDS.wave,
    ]);
    assert.ok(revision.stage2.relationshipDetails, "Connection Stage 2 should include relationshipDetails");
    assert.equal(connection.activeRevisionId, revision.id);
    const stage2Text = stage2Signature(revision);

    await gotoSection(page, "stage-1");
    const stage1Text = await activeWorkspace(page).locator("#stage-1").innerText();
    assert.ok(stage1Text.includes("Original problem"));
    assert.ok(stage1Text.includes("Investigation questions"));
    assert.ok(stage1Text.includes("Participating concepts"));
    const lockedStage2 = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(lockedStage2.includes("Stage 2 is locked"));
    const lockedHtml = await page.content();
    assertNoCanary(lockedHtml, stage2Text, "Locked Connection DOM");
    assertNoCanary(await queryCacheText(page), stage2Text, "Locked Connection query cache");

    await createPersonalEntry(
      page,
      "New hypothesis",
      "Connection relationship hypothesis",
      "Independent hypothesis about the three-way relationship.",
    );
    await revealStage2(page);
    await page.waitForTimeout(400);
    const revealedStage2 = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(revealedStage2.includes(stage2Text));
    assert.ok(revealedStage2.includes("Shared principles"));
    assert.ok(revealedStage2.includes("Differences"));

    await gotoSection(page, "revisions");
    const revisionsText = await activeWorkspace(page).locator("#revisions").innerText();
    assert.ok(revisionsText.includes("Revision 1"));
    assert.ok(
      revisionsText.toLowerCase().includes("current"),
      "Revisions list should mark the active revision as current",
    );
    const membership = await activeWorkspace(page)
      .locator('[data-testid="revision-membership"]')
      .first()
      .innerText();
    assert.ok(
      membership.includes("Light → Music → Wave Phenomena"),
      `Ordered membership should be displayed, got: ${membership}`,
    );
    log("Scenario B: Multi-member Connection generated one canonical relationship revision with ordered membership and full journey");
    await context.close();
  }

  // =========================================================================
  // Scenario C — Locked Stage 2 protection
  // =========================================================================
  {
    console.log("\n=== Scenario C: Locked Stage 2 protection ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-C");
    await gotoWorkspace(page, "observation", IDS.music);
    await generateFromWorkspace(page);
    const first = await waitForGenerationStatus(page);
    assert.equal(first.finalState, "succeeded");
    const firstJobs = (await readStore(page, "generationJobs")).filter(
      (job) => job.target.id === IDS.music,
    );
    assert.ok(firstJobs.length >= 1);
    await regenerateFromWorkspace(page);
    const second = await waitForNewJobStatus(page, first.jobId);
    assert.equal(second.finalState, "succeeded");

    const unique = crypto.randomUUID().slice(0, 8).toUpperCase();
    const CURRENT_STAGE2_CANARY = `CURRENT_STAGE2_LEAK_CANARY_${unique}`;
    const HISTORICAL_STAGE2_CANARY = `HISTORICAL_STAGE2_LEAK_CANARY_${unique}`;
    const HIDDEN_SOURCE_TITLE = `HIDDEN_SOURCE_TITLE_CANARY_${unique}`;
    const HIDDEN_SOURCE_META = `HIDDEN_SOURCE_META_CANARY_${unique}`;
    const HIDDEN_CITATION = `HIDDEN_CITATION_CANARY_${unique}`;

    const stores = await readStores(page, ["revisions", "observations"]);
    const musicRevisions = stores.revisions
      .filter((item) => item.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(musicRevisions.length, 2);
    const [rev1, rev2] = musicRevisions;
    const observation = stores.observations.find((item) => item.id === IDS.music);
    assert.equal(observation.activeRevisionId, rev2.id);

    const patchStage2Canary = (revision, canary, sourceId) => {
      revision.stage2.coreSolution = {
        schemaVersion: 1,
        blocks: [
          {
            type: "paragraph",
            inlines: [{ type: "text", text: canary }],
          },
        ],
      };
      revision.stage2.sourceIds = [...revision.stage2.sourceIds, sourceId];
      return revision;
    };
    const addHiddenSource = async (revisionId, suffix, visibility = "post_reveal") => {
      const sourceId = crypto.randomUUID();
      await putStore(page, "sources", {
        id: sourceId,
        workspaceId: IDS.workspaceA,
        createdBy: IDS.userA,
        title: HIDDEN_SOURCE_TITLE,
        url: "https://example.org/hidden-canary",
        authors: ["Canary Author"],
        publisher: "Canary Publisher",
        publishedAt: null,
        retrievedAt: null,
        sourceType: "web",
        snippet: HIDDEN_SOURCE_META,
      });
      await putStore(page, "sourceLinks", {
        key: `canary:${revisionId}:${sourceId}`,
        workspaceId: IDS.workspaceA,
        sourceId,
        entityType: "observation",
        entityId: IDS.music,
        revisionId,
        citationKey: HIDDEN_CITATION,
        visibility,
      });
      return sourceId;
    };

    const source2 = await addHiddenSource(rev2.id, "current");
    const source1 = await addHiddenSource(rev1.id, "historical");
    await putStore(page, "revisions", patchStage2Canary(rev2, CURRENT_STAGE2_CANARY, source2));
    await putStore(page, "revisions", patchStage2Canary(rev1, HISTORICAL_STAGE2_CANARY, source1));

    const physical = await readStores(page, ["revisions", "sources", "sourceLinks"]);
    const rawDump = JSON.stringify(physical);
    for (const canary of [
      CURRENT_STAGE2_CANARY,
      HISTORICAL_STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_CITATION,
    ]) {
      assert.ok(rawDump.includes(canary), `Canary should exist in storage: ${canary}`);
    }

    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await gotoSection(page, "stage-2");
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
    const cache = await queryCacheText(page);
    const visibleText = await activeWorkspace(page).innerText();
    for (const canary of [
      CURRENT_STAGE2_CANARY,
      HISTORICAL_STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_CITATION,
    ]) {
      assertNoCanary(html, canary, "Locked workspace HTML");
      assertNoCanary(hiddenDom, canary, "Locked workspace hidden DOM");
      assertNoCanary(cache, canary, "Locked workspace query cache");
      assertNoCanary(visibleText, canary, "Locked workspace visible text");
    }

    await gotoSection(page, "sources");
    const sourcesText = await activeWorkspace(page).locator("#sources").innerText();
    assertNoCanary(sourcesText, HIDDEN_SOURCE_TITLE, "Locked sources list");
    assertNoCanary(sourcesText, HIDDEN_SOURCE_META, "Locked sources metadata");
    assertNoCanary(sourcesText, HIDDEN_CITATION, "Locked sources citation");

    await gotoSection(page, "revisions");
    const revisionsText = await activeWorkspace(page).locator("#revisions").innerText();
    for (const canary of [
      CURRENT_STAGE2_CANARY,
      HISTORICAL_STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_CITATION,
    ]) {
      assertNoCanary(revisionsText, canary, "Revisions summary");
    }

    // Switching to the locked historical revision must not reveal either.
    await activeWorkspace(page)
      .getByRole("button", { name: "View Revision 1" })
      .click();
    await page.waitForTimeout(700);
    const historicalBanner = await activeWorkspace(page)
      .locator('[data-testid="historical-revision-banner"]')
      .innerText();
    assert.ok(historicalBanner.includes("Viewing historical Revision 1"));
    const historicalHtml = await page.content();
    const historicalCache = await queryCacheText(page);
    for (const canary of [
      CURRENT_STAGE2_CANARY,
      HISTORICAL_STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_CITATION,
    ]) {
      assertNoCanary(historicalHtml, canary, "Locked historical revision DOM");
      assertNoCanary(historicalCache, canary, "Locked historical revision query cache");
    }
    await activeWorkspace(page)
      .getByRole("button", { name: "Return to current revision" })
      .click();
    await page.waitForTimeout(600);

    // Playground search, member previews and related previews must not leak.
    const searchText = await searchFor(page, "CANARY");
    for (const canary of [
      CURRENT_STAGE2_CANARY,
      HISTORICAL_STAGE2_CANARY,
      HIDDEN_SOURCE_TITLE,
      HIDDEN_SOURCE_META,
      HIDDEN_CITATION,
    ]) {
      assertNoCanary(searchText, canary, "Playground search");
    }
    await gotoWorkspace(page, "connection", IDS.lightMusic);
    for (const section of ["members", "related"]) {
      await gotoSection(page, section);
      const text = await activeWorkspace(page).locator(`#${section}`).innerText();
      for (const canary of [
        CURRENT_STAGE2_CANARY,
        HISTORICAL_STAGE2_CANARY,
        HIDDEN_SOURCE_TITLE,
        HIDDEN_SOURCE_META,
        HIDDEN_CITATION,
      ]) {
        assertNoCanary(text, canary, `Connection ${section} previews`);
      }
    }
    const connectionCache = await queryCacheText(page);
    for (const canary of [CURRENT_STAGE2_CANARY, HISTORICAL_STAGE2_CANARY, HIDDEN_SOURCE_TITLE]) {
      assertNoCanary(connectionCache, canary, "Connection query cache");
    }

    // Reveal current revision: current canary appears, historical stays hidden.
    await gotoWorkspace(page, "observation", IDS.music);
    await revealStage2(page);
    await page.waitForTimeout(450);
    const revealedText = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(revealedText.includes(CURRENT_STAGE2_CANARY));
    assertNoCanary(revealedText, HISTORICAL_STAGE2_CANARY, "Revealed current revision");
    const revealedHtml = await page.content();
    assertNoCanary(revealedHtml, HISTORICAL_STAGE2_CANARY, "Revealed current revision DOM");
    log("Scenario C: Locked Stage 2 canaries absent from DOM, hidden DOM, query cache, search, previews, sources and revisions; historical revision isolated");
    await context.close();
  }

  // =========================================================================
  // Scenario D — Regeneration and revision isolation
  // =========================================================================
  {
    console.log("\n=== Scenario D: Regeneration and revision isolation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-D");
    await gotoWorkspace(page, "observation", IDS.music);
    await generateFromWorkspace(page);
    const firstProgress = await waitForGenerationStatus(page);
    assert.equal(firstProgress.finalState, "succeeded");

    const unique = crypto.randomUUID().slice(0, 8).toUpperCase();
    const REV1_REVEALED_CANARY = `REV1_REVEALED_CANARY_${unique}`;
    const REV2_LOCKED_CANARY = `REV2_LOCKED_CANARY_${unique}`;
    const musicRevisionsAfterFirst = (await readStore(page, "revisions")).filter(
      (item) => item.entityId === IDS.music,
    );
    assert.equal(musicRevisionsAfterFirst.length, 1);
    const generatedRev1 = musicRevisionsAfterFirst[0];
    generatedRev1.stage2.coreSolution = {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: REV1_REVEALED_CANARY }],
        },
      ],
    };
    await putStore(page, "revisions", generatedRev1);

    await revealStage2(page);
    await page.waitForTimeout(400);
    assert.ok(
      (await activeWorkspace(page).locator("#stage-2").innerText()).includes(
        REV1_REVEALED_CANARY,
      ),
      "Revision 1 revealed projection should show its own content",
    );

    const beforeRegen = await readStores(page, [
      "revisions",
      "sourceLinks",
      "sources",
      "reveals",
      "observations",
      "generationJobs",
    ]);
    const rev1 = beforeRegen.revisions.find((item) => item.entityId === IDS.music);
    const rev1Snapshot = JSON.stringify(rev1);
    const rev1LinksSnapshot = JSON.stringify(
      beforeRegen.sourceLinks.filter((link) => link.revisionId === rev1.id),
    );
    const rev1Reveals = beforeRegen.reveals.filter(
      (reveal) => reveal.revisionId === rev1.id,
    );
    assert.equal(rev1Reveals.length, 1);
    const musicJobsBefore = beforeRegen.generationJobs.filter(
      (job) => job.target.id === IDS.music,
    );
    assert.equal(musicJobsBefore.length, 1);

    // Cancelled regeneration dialog must not create a job.
    await gotoSection(page, "stage-1");
    const panel = activeWorkspace(page).locator('[data-testid="generation-panel"]');
    await panel.getByRole("button", { name: "Regenerate research" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    let jobsNow = (await readStore(page, "generationJobs")).filter(
      (job) => job.target.id === IDS.music,
    );
    assert.equal(jobsNow.length, 1, "Cancelling regeneration must not create a job");

    await regenerateFromWorkspace(page);
    const progress = await waitForNewJobStatus(page, firstProgress.jobId);
    assert.equal(progress.finalState, "succeeded");
    assert.notEqual(progress.jobId, musicJobsBefore[0].id);

    const afterRegen = await readStores(page, [
      "revisions",
      "sourceLinks",
      "reveals",
      "observations",
      "researchEntries",
    ]);
    const musicRevisions = afterRegen.revisions
      .filter((item) => item.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(musicRevisions.length, 2);
    assert.equal(musicRevisions[0].id, rev1.id);
    assert.equal(JSON.stringify(musicRevisions[0]), rev1Snapshot, "Revision 1 must remain immutable");
    assert.equal(
      JSON.stringify(
        afterRegen.sourceLinks.filter((link) => link.revisionId === rev1.id),
      ),
      rev1LinksSnapshot,
      "Historical revision sources and links must be preserved",
    );
    assert.equal(
      afterRegen.reveals.filter((reveal) => reveal.revisionId === rev1.id).length,
      1,
      "Historical reveal record must be preserved",
    );
    const rev2 = musicRevisions[1];
    assert.equal(rev2.revisionNo, 2);
    assert.equal(
      afterRegen.reveals.filter((reveal) => reveal.revisionId === rev2.id).length,
      0,
      "New revision must begin locked",
    );
    rev2.stage2.coreSolution = {
      schemaVersion: 1,
      blocks: [
        {
          type: "paragraph",
          inlines: [{ type: "text", text: REV2_LOCKED_CANARY }],
        },
      ],
    };
    await putStore(page, "revisions", rev2);
    const rev2Links = afterRegen.sourceLinks.filter(
      (link) => link.revisionId === rev2.id,
    );
    const rev1SourceIds = new Set(
      beforeRegen.sourceLinks
        .filter((link) => link.revisionId === rev1.id)
        .map((link) => link.sourceId),
    );
    assert.ok(rev2Links.length >= 2);
    for (const link of rev2Links) {
      assert.ok(!rev1SourceIds.has(link.sourceId), "New revision should allocate fresh sources");
    }
    const observation = afterRegen.observations.find((item) => item.id === IDS.music);
    assert.equal(observation.activeRevisionId, rev2.id);

    await gotoSection(page, "stage-2");
    const activeStage2Text = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(activeStage2Text.includes("Stage 2 is locked"));
    assertNoCanary(await page.content(), REV2_LOCKED_CANARY, "New active revision DOM");
    assertNoCanary(await queryCacheText(page), REV2_LOCKED_CANARY, "New active revision query cache");
    assertNoCanary(await page.content(), REV1_REVEALED_CANARY, "New active revision should not display old revealed content");

    await gotoSection(page, "revisions");
    const rows = await activeWorkspace(page).locator('[data-testid="revision-row"]').count();
    assert.equal(rows, 2);
    await activeWorkspace(page).getByRole("button", { name: "View Revision 1" }).click();
    await page.waitForTimeout(700);
    const historicalBanner = await activeWorkspace(page)
      .locator('[data-testid="historical-revision-banner"]')
      .innerText();
    assert.ok(historicalBanner.includes("Viewing historical Revision 1"));
    const historicalStage2 = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(historicalStage2.includes(REV1_REVEALED_CANARY), "Historical revision should load its revealed projection");
    assertNoCanary(historicalStage2, REV2_LOCKED_CANARY, "Historical revision view");
    const historicalHtml = await page.content();
    assertNoCanary(historicalHtml, REV2_LOCKED_CANARY, "Historical view DOM must not contain new locked revision content");

    await activeWorkspace(page).getByRole("button", { name: "Return to current revision" }).click();
    await page.waitForTimeout(700);
    const returned = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(returned.includes("Stage 2 is locked"));
    assertNoCanary(returned, REV1_REVEALED_CANARY, "Returned active revision view");
    assertNoCanary(returned, REV2_LOCKED_CANARY, "Returned active revision view (new canary)");
    assertNoCanary(await queryCacheText(page), REV2_LOCKED_CANARY, "Returned active revision query cache");

    await revealStage2(page);
    await page.waitForTimeout(400);
    const revealsAfter = await readStore(page, "reveals");
    assert.equal(revealsAfter.filter((reveal) => reveal.revisionId === rev1.id).length, 1);
    assert.equal(revealsAfter.filter((reveal) => reveal.revisionId === rev2.id).length, 1);
    log("Scenario D: Regeneration preserved revision 1, sources and reveal records; revision 2 started locked and navigates independently");
    await context.close();
  }

  // =========================================================================
  // Scenario E — Personal research preservation
  // =========================================================================
  {
    console.log("\n=== Scenario E: Personal research preservation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-E");
    await gotoWorkspace(page, "observation", IDS.music);
    await createPersonalEntry(
      page,
      "New hypothesis",
      "Preserved personal hypothesis",
      "Personal hypothesis: frequency ratios may explain stability, E = mc^2.",
    );
    await createPersonalEntry(
      page,
      "New investigation",
      "Preserved personal investigation",
      "Independent investigation notes before any formal research exists.",
    );
    const entriesBefore = (await readStore(page, "researchEntries"))
      .filter((entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music)
      .sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(entriesBefore.length, 2);
    const snapshotBefore = JSON.stringify(entriesBefore);

    await generateFromWorkspace(page);
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    await revealStage2(page);
    await page.waitForTimeout(350);
    const previousJobId = progress.jobId;
    await regenerateFromWorkspace(page);
    progress = await waitForNewJobStatus(page, previousJobId);
    assert.equal(progress.finalState, "succeeded");

    const entriesAfter = (await readStore(page, "researchEntries"))
      .filter((entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music)
      .sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(JSON.stringify(entriesAfter), snapshotBefore, "Personal research must remain structurally unchanged");
    await gotoSection(page, "personal-research");
    const personalText = await activeWorkspace(page).locator("#personal-research").innerText();
    assert.ok(personalText.includes("Preserved personal hypothesis"));
    assert.ok(personalText.includes("Preserved personal investigation"));
    log("Scenario E: Personal hypotheses and investigations remained structurally unchanged across generate, reveal and regenerate");
    await context.close();
  }

  // =========================================================================
  // Scenario F — Duplicate generation prevention
  // =========================================================================
  {
    console.log("\n=== Scenario F: Duplicate generation prevention ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-F");
    await gotoWorkspace(page, "observation", IDS.music);
    await gotoSection(page, "stage-1");
    await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="generation-panel"]');
      const button = Array.from(panel?.querySelectorAll("button") ?? []).find(
        (candidate) => candidate.textContent?.includes("Generate research"),
      );
      if (!button) throw new Error("Generate button not found");
      button.click();
      button.click();
      button.click();
    });
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    const stores = await readStores(page, ["generationJobs", "revisions", "sourceLinks"]);
    const jobs = stores.generationJobs.filter((job) => job.target.id === IDS.music);
    const revisions = stores.revisions.filter((revision) => revision.entityId === IDS.music);
    assert.equal(jobs.length, 1, "Overlapping requests must create one job");
    assert.equal(revisions.length, 1, "Overlapping requests must create one revision");
    assert.equal(jobs[0].state, "succeeded");
    assert.equal(jobs[0].revisionId, revisions[0].id);
    const activeJobs = jobs.filter((job) =>
      ["queued", "retrieving", "generating", "validating", "publishing", "retry_wait"].includes(
        job.state,
      ),
    );
    assert.equal(activeJobs.length, 0);
    log("Scenario F: Rapid overlapping generation requests produced one persisted job and one revision");
    await context.close();
  }

  // =========================================================================
  // Scenario G — Membership-change race
  // =========================================================================
  {
    console.log("\n=== Scenario G: Membership-change race ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-G");
    const connectionId = await createConnectionViaUI(
      page,
      "Membership race connection",
      ["Light", "Music", "Wave Phenomena"],
      { generate: false },
    );
    await gotoWorkspace(page, "connection", connectionId);
    await createPersonalEntry(
      page,
      "New hypothesis",
      "Membership race personal note",
      "Personal hypothesis preserved through membership race.",
    );
    const entriesBefore = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityId === connectionId || entry.entityRef?.id === connectionId,
      ),
    );

    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(page);
    const held = await waitForGenerationState(page, "publishing");
    assert.ok(held, "Job should be held at publishing barrier");

    await activeWorkspace(page).getByRole("button", { name: "Edit details" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#edit-title").fill("Membership race connection · edited");
    // Reorder canonical membership (Wave Phenomena moved earlier twice).
    await dialog.getByRole("button", { name: "Move Wave Phenomena earlier" }).click();
    await page.waitForTimeout(150);
    await dialog.getByRole("button", { name: "Move Wave Phenomena earlier" }).click();
    await page.waitForTimeout(150);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await dialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(600);
    const updatedConnection = (await readStore(page, "connections")).find(
      (item) => item.id === connectionId,
    );
    assert.deepEqual(updatedConnection.memberIds, [IDS.wave, IDS.light, IDS.music]);

    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "failed");
    const failedText = await activeWorkspace(page).locator('[data-testid="generation-status"]').innerText();
    assert.ok(failedText.includes("Connection membership changed during generation"));
    const stores = await readStores(page, [
      "revisions",
      "connections",
      "researchEntries",
    ]);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === connectionId).length,
      0,
      "Stale membership research must not be published",
    );
    const staleConnection = stores.connections.find((item) => item.id === connectionId);
    assert.equal(staleConnection.activeRevisionId, null);
    assert.equal(staleConnection.status, "draft");
    assert.equal(
      JSON.stringify(
        stores.researchEntries.filter(
          (entry) => entry.entityId === connectionId || entry.entityRef?.id === connectionId,
        ),
      ),
      entriesBefore,
      "Personal research must survive stale generation",
    );

    // Regenerate from the current membership and verify the new snapshot order.
    const failedJobId = progress.jobId;
    await generateFromWorkspace(page);
    const recovered = await waitForNewJobStatus(page, failedJobId);
    assert.equal(recovered.finalState, "succeeded");
    const after = await readStores(page, ["revisions", "connections"]);
    const connectionRevisions = after.revisions.filter(
      (revision) => revision.entityId === connectionId,
    );
    assert.equal(connectionRevisions.length, 1);
    assert.deepEqual(connectionRevisions[0].memberSnapshot.memberIds, [
      IDS.wave,
      IDS.light,
      IDS.music,
    ]);
    assert.equal(
      after.connections.find((item) => item.id === connectionId).activeRevisionId,
      connectionRevisions[0].id,
    );
    log("Scenario G: Membership change during generation rejected stale publication and regenerated from current ordered membership");
    await context.close();
  }

  // =========================================================================
  // Scenario H — Failure and retry
  // =========================================================================
  {
    console.log("\n=== Scenario H: Failure and retry ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-H");
    await gotoWorkspace(page, "observation", IDS.music);
    await createPersonalEntry(
      page,
      "New hypothesis",
      "Failure recovery personal note",
      "Personal hypothesis survives failed generation.",
    );
    const personalBefore = JSON.stringify(
      (await readStore(page, "researchEntries")).filter(
        (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
      ),
    );
    const sourcesBefore = (await readStore(page, "sources")).length;
    const linksBefore = (await readStore(page, "sourceLinks")).length;
    const entityBefore = (await readStore(page, "observations")).find(
      (item) => item.id === IDS.music,
    );

    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.failNext("validation"));
    await generateFromWorkspace(page);
    let progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "failed");
    const failedPanel = await activeWorkspace(page).locator('[data-testid="generation-status"]').innerText();
    assert.ok(failedPanel.includes("Generated content failed validation"));
    let stores = await readStores(page, ["revisions", "sources", "sourceLinks", "observations", "generationJobs", "researchEntries"]);
    let musicJobs = stores.generationJobs.filter((job) => job.target.id === IDS.music);
    assert.equal(musicJobs.length, 1);
    const failedJobId = musicJobs[0].id;
    assert.equal(musicJobs[0].attempt, 1);
    assert.equal(musicJobs[0].revisionId, null);
    assert.equal(
      stores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      0,
    );
    assert.equal(stores.sources.length, sourcesBefore);
    assert.equal(stores.sourceLinks.length, linksBefore);
    const entityAfterFailure = stores.observations.find((item) => item.id === IDS.music);
    assert.equal(entityAfterFailure.version, entityBefore.version);
    assert.equal(entityAfterFailure.activeRevisionId, null);

    progress = await retryAndWait(page);
    assert.equal(progress.finalState, "succeeded");
    stores = await readStores(page, ["revisions", "generationJobs", "researchEntries", "sourceLinks"]);
    musicJobs = stores.generationJobs.filter((job) => job.target.id === IDS.music);
    assert.equal(musicJobs.length, 1);
    assert.equal(musicJobs[0].id, failedJobId);
    assert.equal(musicJobs[0].attempt, 2);
    assert.equal(musicJobs[0].state, "succeeded");
    const revisions = stores.revisions.filter((revision) => revision.entityId === IDS.music);
    assert.equal(revisions.length, 1);
    assert.equal(musicJobs[0].revisionId, revisions[0].id);
    const rev1Snapshot = JSON.stringify(revisions[0]);
    const rev1LinkSnapshot = JSON.stringify(
      stores.sourceLinks.filter((link) => link.revisionId === revisions[0].id),
    );

    // Publication failure on regeneration.
    const successfulJobId = progress.jobId;
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.failNext("publication"));
    await regenerateFromWorkspace(page);
    progress = await waitForNewJobStatus(page, successfulJobId);
    assert.equal(progress.finalState, "failed");
    const publicationPanel = await activeWorkspace(page).locator('[data-testid="generation-status"]').innerText();
    assert.ok(publicationPanel.includes("Publication failed"));
    stores = await readStores(page, ["revisions", "observations", "sourceLinks", "researchEntries", "sources"]);
    const revisionsAfterFailure = stores.revisions.filter(
      (revision) => revision.entityId === IDS.music,
    );
    assert.equal(revisionsAfterFailure.length, 1, "Failed regeneration must not create a revision");
    assert.equal(JSON.stringify(revisionsAfterFailure[0]), rev1Snapshot, "Active revision must remain unchanged");
    const entityAfterPubFailure = stores.observations.find((item) => item.id === IDS.music);
    assert.equal(entityAfterPubFailure.activeRevisionId, revisions[0].id);
    assert.equal(
      JSON.stringify(
        stores.sourceLinks.filter((link) => link.revisionId === revisions[0].id),
      ),
      rev1LinkSnapshot,
      "Existing revision source links must be preserved",
    );

    progress = await retryAndWait(page);
    assert.equal(progress.finalState, "succeeded");
    stores = await readStores(page, ["revisions", "generationJobs", "researchEntries"]);
    const finalRevisions = stores.revisions
      .filter((revision) => revision.entityId === IDS.music)
      .sort((a, b) => a.revisionNo - b.revisionNo);
    assert.equal(finalRevisions.length, 2, "Retry should publish exactly one new revision");
    assert.equal(JSON.stringify(finalRevisions[0]), rev1Snapshot);
    assert.equal(finalRevisions[1].revisionNo, 2);
    assert.equal(
      JSON.stringify(
        stores.researchEntries.filter(
          (entry) => entry.entityRef?.id === IDS.music || entry.entityId === IDS.music,
        ),
      ),
      personalBefore,
      "Personal research must survive failures and retries",
    );
    log("Scenario H: Validation and publication failures rolled back without partial publication; retry recovered without duplicates or lost personal research");
    await context.close();
  }

  // =========================================================================
  // Scenario I — Actor and workspace isolation
  // =========================================================================
  {
    console.log("\n=== Scenario I: Actor and workspace isolation ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-I");
    await gotoWorkspace(page, "observation", IDS.music);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(page);
    const jobId = await waitForGenerationState(page, "publishing");
    assert.ok(jobId);
    const jobBefore = (await readStore(page, "generationJobs")).find(
      (job) => job.id === jobId,
    );
    assert.equal(jobBefore.workspaceId, IDS.workspaceA);
    assert.equal(jobBefore.requestedBy, IDS.userA);

    // Switch to Rowan's workspace while the job is pending.
    await switchDemoSession(page, "Rowan Diaz");
    const cacheAfterSwitch = await queryCacheText(page);
    assert.ok(!cacheAfterSwitch.includes(IDS.music), "Previous actor's entity id should not remain in query cache");
    assert.ok(!cacheAfterSwitch.includes(jobId), "Previous actor's job should not remain in query cache");
    const searchText = await searchFor(page, "Music");
    assert.ok(!searchText.includes("Music"), "Workspace B must not expose workspace A entities");
    const route = `observations/${IDS.music}`;
    await page.goto(`${baseUrl}/${route}`, { waitUntil: "networkidle" });
    await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="not-found"]')
      .waitFor({ timeout: 15_000 });
    const notFoundVisible = await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="not-found"]')
      .count();
    assert.equal(notFoundVisible, 1, "Workspace B cannot open workspace A's entity");
    const jobsDuringSwitch = (await readStore(page, "generationJobs")).filter(
      (job) => job.id === jobId,
    );
    assert.equal(jobsDuringSwitch.length, 1);
    assert.equal(jobsDuringSwitch[0].workspaceId, IDS.workspaceA);
    assert.equal(jobsDuringSwitch[0].requestedBy, IDS.userA);
    assert.equal(jobsDuringSwitch[0].state, "publishing");
    assert.equal(
      (await readStore(page, "revisions")).filter(
        (revision) => revision.entityId === IDS.music,
      ).length,
      0,
      "Pending job must not publish into workspace B",
    );

    // Switch back, release the barrier, complete and reveal in workspace A.
    await switchDemoSession(page, "Avery Chen");
    await gotoWorkspace(page, "observation", IDS.music);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.release());
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    await revealStage2(page);
    await page.waitForTimeout(400);
    const reveals = await readStore(page, "reveals");
    const musicReveals = reveals.filter((reveal) => reveal.entityId === IDS.music);
    assert.equal(musicReveals.length, 1);
    assert.equal(musicReveals[0].workspaceId, IDS.workspaceA);
    assert.equal(musicReveals[0].userId, IDS.userA);

    await switchDemoSession(page, "Rowan Diaz");
    const revealsAfterSwitch = await readStore(page, "reveals");
    assert.equal(
      revealsAfterSwitch.filter((reveal) => reveal.entityId === IDS.music && reveal.workspaceId === IDS.workspaceB).length,
      0,
      "Reveal authorization must not transfer across actors/workspaces",
    );
    const cacheAfterSecondSwitch = await queryCacheText(page);
    assert.ok(!cacheAfterSecondSwitch.includes(jobId));
    log("Scenario I: Pending generation and reveal operations remained scoped to their actor/workspace across demo session switches");
    await context.close();
  }

  // =========================================================================
  // Scenario J — Persistence after reload
  // =========================================================================
  {
    console.log("\n=== Scenario J: Persistence after reload ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "scenario-J");
    await gotoWorkspace(page, "observation", IDS.music);
    await createPersonalEntry(
      page,
      "New hypothesis",
      "Reload persistence hypothesis",
      "Personal hypothesis persisted across reload and generation.",
    );
    await generateFromWorkspace(page);
    await page.waitForFunction(
      () => {
        const state = document
          .querySelector('[data-testid="generation-status"]')
          ?.getAttribute("data-job-state");
        return state && state !== "succeeded" && state !== "failed" && state !== "cancelled";
      },
      undefined,
      { timeout: 8_000 },
    );
    const preReloadState = await activeWorkspace(page)
      .locator('[data-testid="generation-status"]')
      .getAttribute("data-job-state");
    assert.ok(["queued", "retrieving", "generating", "validating", "publishing"].includes(preReloadState));
    const preReloadJobId = await activeWorkspace(page)
      .locator('[data-testid="generation-status"]')
      .getAttribute("data-job-id");
    assert.ok(preReloadJobId);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    const progress = await waitForGenerationStatus(page);
    assert.equal(progress.finalState, "succeeded");
    assert.equal(progress.jobId, preReloadJobId, "Reload should resume the same persisted job");
    const stores = await readStores(page, ["revisions", "generationJobs", "reveals", "researchEntries"]);
    const revisions = stores.revisions.filter((revision) => revision.entityId === IDS.music);
    assert.equal(revisions.length, 1, "Reload must not duplicate revisions");
    const stage2Text = stage2Signature(revisions[0]);
    const logs = stores.generationJobs.filter((job) => job.id === preReloadJobId);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].state, "succeeded");
    assert.equal(
      stores.reveals.filter((reveal) => reveal.revisionId === revisions[0].id).length,
      0,
      "Reload must not auto-reveal Stage 2",
    );
    assert.ok(
      !(await page.content()).includes(stage2Text),
      "Locked Stage 2 must not appear after reload",
    );

    await revealStage2(page);
    await page.waitForTimeout(450);
    await page.reload({ waitUntil: "networkidle" });
    await waitReady(page);
    await gotoSection(page, "stage-2");
    const revealedAfterReload = await activeWorkspace(page).locator("#stage-2").innerText();
    assert.ok(revealedAfterReload.includes(stage2Text), "Revealed Stage 2 must persist after reload");
    const storesAfter = await readStores(page, ["revisions", "reveals", "researchEntries"]);
    assert.equal(
      storesAfter.revisions.filter((revision) => revision.entityId === IDS.music).length,
      1,
    );
    assert.equal(
      storesAfter.reveals.filter((reveal) => reveal.revisionId === revisions[0].id).length,
      1,
    );
    assert.ok(
      (await activeWorkspace(page).locator("#personal-research").innerText()).includes(
        "Reload persistence hypothesis",
      ),
    );
    log("Scenario J: Reload during generation resumed same job without duplicate revisions; reveal and personal research persisted across reloads");
    await context.close();
  }

  // =========================================================================
  // Additional coverage — cancellation, unsupported fixture demo state
  // =========================================================================
  {
    console.log("\n=== Additional coverage: cancellation and unsupported fixture ===");
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    watch(page, "additional-fe06");

    // Cancel a held publication: no revision may be created.
    await gotoWorkspace(page, "observation", IDS.music);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.generation.holdBeforePublish());
    await generateFromWorkspace(page);
    await waitForGenerationState(page, "publishing");
    const cancelButton = activeWorkspace(page).getByRole("button", {
      name: "Cancel generation",
    });
    await cancelButton.click();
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
    const cancelledStores = await readStores(page, ["revisions", "generationJobs"]);
    assert.equal(
      cancelledStores.revisions.filter((revision) => revision.entityId === IDS.music).length,
      0,
      "Cancelled job must not publish research",
    );
    const cancelledJob = cancelledStores.generationJobs.find(
      (job) => job.target.id === IDS.music,
    );
    assert.equal(cancelledJob.state, "cancelled");
    log("Additional: Cancelling a held publication prevented any revision from being created");

    // Unsupported fixture gives an accurate demo state instead of invented research.
    const unsupportedId = await createObservationViaUI(page, "Unsupported Personal Topic", {
      generate: false,
    });
    await gotoWorkspace(page, "observation", unsupportedId);
    await generateFromWorkspace(page);
    const unsupported = await waitForGenerationStatus(page);
    assert.equal(unsupported.finalState, "failed");
    const panelText = await activeWorkspace(page)
      .locator('[data-testid="generation-status"]')
      .innerText();
    assert.ok(panelText.includes("No simulated fixture is available"));
    const unsupportedStores = await readStores(page, ["revisions", "observations"]);
    assert.equal(
      unsupportedStores.revisions.filter((revision) => revision.entityId === unsupportedId).length,
      0,
    );
    const unsupportedEntity = unsupportedStores.observations.find(
      (item) => item.id === unsupportedId,
    );
    assert.equal(unsupportedEntity.activeRevisionId, null);
    assert.equal(unsupportedEntity.status, "draft");
    log("Additional: Unsupported topic reported accurate fixture_unavailable state with no invented research");
    await context.close();
  }

  // =========================================================================
  // Themes, screenshots, mobile, keyboard and reduced motion
  // =========================================================================
  {
    console.log("\n=== Themes and screenshots ===");
    for (const theme of ["Obsidian", "Pearl", "Sand"]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      const page = await context.newPage();
      watch(page, `theme-${theme}`);
      await gotoWorkspace(page, "observation", IDS.light);
      await setTheme(page, theme);
      await gotoSection(page, "stage-1");
      await scrollWorkspaceTop(page);
      await shot(page, `fe06-investigation-${theme.toLowerCase()}.png`);
      const previousJob = await currentGenerationInfo(page);
      await regenerateFromWorkspace(page);
      const newJob = await waitForNewJob(page, previousJob?.id ?? "", 15_000);
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        const info = await currentGenerationInfo(page);
        if (!info || info.id !== newJob.id) break;
        if (info.state === "generating" || ["succeeded", "failed", "cancelled"].includes(info.state)) {
          break;
        }
        await page.waitForTimeout(80);
      }
      await scrollWorkspaceTop(page);
      await shot(page, `fe06-generation-${theme.toLowerCase()}.png`);
      const progress = await waitForGenerationStatus(page, 25_000, newJob.id);
      assert.equal(progress.finalState, "succeeded");
      await revealStage2(page);
      await page.waitForTimeout(400);
      await gotoSection(page, "stage-2");
      await shot(page, `fe06-reveal-${theme.toLowerCase()}.png`);
      await gotoSection(page, "revisions");
      await page.waitForTimeout(400);
      await shot(page, `fe06-revision-history-${theme.toLowerCase()}.png`);
      await context.close();
    }
    log("Additional: Screenshots captured for investigation, generation, reveal and revision history in Obsidian, Pearl and Sand");

    console.log("\n=== Mobile, keyboard and reduced motion ===");
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileContext.newPage();
    watch(mobile, "mobile");
    await gotoWorkspace(mobile, "observation", IDS.music);
    await gotoSection(mobile, "stage-1");
    const mobileOverflow = await mobile.evaluate(() => {
      const root = document.querySelector('[data-testid="observation-workspace"]');
      return {
        doc: document.documentElement.scrollWidth - window.innerWidth,
        root: root ? root.scrollWidth - root.clientWidth : 0,
      };
    });
    assert.ok(mobileOverflow.doc <= 1, `mobile document overflow ${mobileOverflow.doc}px`);
    assert.ok(mobileOverflow.root <= 1, `mobile workspace overflow ${mobileOverflow.root}px`);
    await shot(mobile, "fe06-observation-mobile.png");
    await mobileContext.close();
    log("Additional: Mobile 390px workspace with generation panel has no horizontal overflow");

    const keyboardContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const keyboardPage = await keyboardContext.newPage();
    watch(keyboardPage, "keyboard");
    await gotoWorkspace(keyboardPage, "observation", IDS.light);
    await gotoSection(keyboardPage, "stage-2");
    const stage2 = activeWorkspace(keyboardPage).locator("#stage-2");
    const revealTrigger = stage2.getByRole("button", { name: "Reveal Stage 2" });
    await revealTrigger.focus();
    await keyboardPage.keyboard.press("Enter");
    const dialog = keyboardPage.getByRole("dialog");
    await dialog.waitFor();
    await keyboardPage.waitForTimeout(250);
    const dialogFocused = await keyboardPage.evaluate(() => {
      const active = document.activeElement;
      const dialogEl = document.querySelector('[role="dialog"]');
      return Boolean(active && dialogEl && dialogEl.contains(active));
    });
    assert.ok(dialogFocused, "Dialog should receive focus");
    await keyboardPage.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await keyboardPage.waitForTimeout(250);
    const focusRestored = await keyboardPage.evaluate(() => {
      const active = document.activeElement;
      return Boolean(active && active.textContent?.includes("Reveal Stage 2"));
    });
    assert.ok(focusRestored, "Dialog should restore focus to reveal trigger");
    await gotoSection(keyboardPage, "stage-1");
    const headingFocused = await keyboardPage.evaluate(() => {
      const heading = document.querySelector("#stage-1-heading");
      return Boolean(heading && heading === document.activeElement);
    });
    assert.ok(headingFocused, "Section navigation should focus target heading");
    const questionButton = activeWorkspace(keyboardPage)
      .locator('[data-testid="investigation-question"] button')
      .first();
    assert.equal(await questionButton.count(), 1, "Investigation question copy control should be keyboard reachable");
    await keyboardContext.close();
    log("Additional: Keyboard dialog focus, Escape restoration, section focus and question controls work");

    const reducedContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    const reducedPage = await reducedContext.newPage();
    watch(reducedPage, "reduced-motion");
    await gotoWorkspace(reducedPage, "observation", IDS.music);
    await generateFromWorkspace(reducedPage);
    const reducedInfo = await reducedPage.evaluate(() => {
      const hero = document.querySelector(".motion-rise-enter");
      return {
        media: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        animation: hero ? getComputedStyle(hero).animationName : null,
      };
    });
    assert.equal(reducedInfo.media, true);
    assert.ok(
      reducedInfo.animation === "none" || reducedInfo.animation === undefined,
      `reduced motion animation ${reducedInfo.animation}`,
    );
    const reducedProgress = await waitForGenerationStatus(reducedPage);
    assert.equal(reducedProgress.finalState, "succeeded");
    await reducedContext.close();
    log("Additional: prefers-reduced-motion disables workspace motion while generation correctness is preserved");
  }

  assert.deepEqual(
    consoleErrors,
    [],
    `Browser console/hydration errors: ${consoleErrors.join(" | ")}`,
  );
  console.log(`\nFE-06 browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}
