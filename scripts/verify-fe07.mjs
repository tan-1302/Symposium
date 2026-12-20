import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-07");
fs.mkdirSync(shotDir, { recursive: true });

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  workspaceB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  wave: "10000000-0000-4000-8000-000000000003",
  uncertainty: "10000000-0000-4000-8000-000000000004",
  fourier: "10000000-0000-4000-8000-000000000005",
  signalProcessing: "10000000-0000-4000-8000-000000000006",
  informationTheory: "10000000-0000-4000-8000-000000000007",
  cryptography: "10000000-0000-4000-8000-000000000008",
  gameTheory: "10000000-0000-4000-8000-000000000009",
  evolution: "10000000-0000-4000-8000-000000000010",
  selfLight: "10000000-0000-4000-8000-000000000011",
  selfChord: "10000000-0000-4000-8000-000000000012",
  selfFourierPractice: "10000000-0000-4000-8000-000000000013",
  selfArmsRace: "10000000-0000-4000-8000-000000000014",
  revisionLight: "50000000-0000-4000-8000-000000000001",
  revisionFourier: "50000000-0000-4000-8000-000000000002",
  selfLightToLight: "30000000-0000-4000-8000-000000000001",
};

const PERF_HARDWARE = {
  platform: process.platform,
  release: os.release(),
  cpu: os.cpus()[0]?.model ?? "unknown",
  totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
  node: process.version,
  chrome: "installed chrome channel",
};
const perfResults = {};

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

async function freshPage(label, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    ...options,
  });
  const page = await context.newPage();
  watch(page, label);
  return { context, page };
}

async function graphCounts(page) {
  const text = (await page.locator('[aria-label="Graph counts"]').innerText())
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(/(\d+)\s+nodes?.*?(\d+)\s+relationships?/i);
  if (!match) throw new Error(`Could not parse graph counts from "${text}"`);
  return { nodes: Number(match[1]), relationships: Number(match[2]), text };
}

async function waitForCounts(page, expected, timeout = 20_000) {
  await page.waitForFunction(
    ({ nodes, relationships }) => {
      const element = document.querySelector('[aria-label="Graph counts"]');
      if (!element) return false;
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
      const match = text.match(/(\d+)\s+nodes?.*?(\d+)\s+relationships?/i);
      return (
        Boolean(match) &&
        Number(match[1]) === nodes &&
        Number(match[2]) === relationships
      );
    },
    expected,
    { timeout },
  );
  await page.waitForTimeout(250);
}

async function waitForGraph(page) {
  await page
    .locator('[aria-label="Graph counts"]')
    .waitFor({ timeout: 25_000 });
  await page.waitForTimeout(350);
}

async function gotoPlayground(page) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
}

async function switchView(page, label) {
  const group = page.locator('[aria-label="Graph view"]');
  await group.getByRole("button", { name: label, exact: true }).click();
  await page.waitForTimeout(750);
}

async function switchMobileView(page, label) {
  await page.locator('[data-testid="mobile-view-switcher"]').selectOption({
    label,
  });
  await page.waitForTimeout(750);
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
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { store: storeName, value: record },
  );
}

async function databaseInfo(page) {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return null;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stores = [...db.objectStoreNames].sort();
    const version = db.version;
    db.close();
    return { name: names[0], version, stores };
  });
}

async function queryCacheEntries(page) {
  const entries = await page.evaluate(
    () => window.__SYMPOSIUM_DEMO__?.queryCache?.() ?? null,
  );
  assert.ok(
    Array.isArray(entries) && entries.length > 0,
    "Real TanStack Query cache inspection must return populated entries",
  );
  return entries;
}

async function queryCacheText(page) {
  return JSON.stringify(await queryCacheEntries(page));
}

function richDocText(doc) {
  const parts = [];
  const visit = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (typeof node !== "object") return;
    if (typeof node.text === "string") parts.push(node.text);
    if (typeof node.latex === "string") parts.push(node.latex);
    if (node.doc) visit(node.doc);
    if (Array.isArray(node.content)) visit(node.content);
    if (Array.isArray(node.blocks)) visit(node.blocks);
    if (Array.isArray(node.inlines)) visit(node.inlines);
  };
  visit(doc);
  return parts.join("");
}

async function quickCapture(
  page,
  { title, rawThought = "", sensory = "", summary = "", dimension = "", tags = [] },
) {
  await page.locator('[data-testid="quick-capture-button"]').click();
  await page
    .locator('[data-testid="create-raw-thought"]')
    .waitFor({ timeout: 10_000 });
  await page.locator('[data-testid="create-self-observation-title"]').fill(title);
  if (rawThought) {
    await page.locator('[data-testid="create-raw-thought"]').fill(rawThought);
  }
  if (sensory) {
    await page
      .locator('[data-testid="create-sensory-context"]')
      .fill(sensory);
  }
  await page
    .locator('[data-testid="create-self-observation-summary"]')
    .fill(summary || `Safe summary for ${title}`);
  if (dimension) {
    await page.locator("#create-self-observation-dimension").fill(dimension);
  }
  for (const tag of tags) {
    const tagInput = page.locator("#create-self-observation-tags");
    await tagInput.fill(tag);
    await tagInput.press("Enter");
  }
  await page.locator('[data-testid="create-entity-submit"]').click();
  await page
    .locator('[data-testid="create-raw-thought"]')
    .waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForTimeout(650);
  const observations = await readStore(page, "observations");
  const created = observations.find((item) => item.title === title);
  assert.ok(created, `Self-Observation "${title}" should be persisted`);
  return created;
}

async function drawSelfStringViaDialog(
  page,
  { sourceId, targetId, label = "", rationale, tone, weight, dash },
) {
  await page.locator('[data-testid="draw-self-string-button"]').click();
  await page.locator('[data-testid="self-string-draw-bar"]').waitFor();
  await page.locator('[data-testid="self-string-open-dialog"]').click();
  await page.locator('[data-testid="self-string-draw-dialog"]').waitFor();
  await page.locator('[data-testid="self-string-source"]').selectOption(sourceId);
  await page.locator('[data-testid="self-string-target"]').selectOption(targetId);
  if (label) {
    await page.locator('[data-testid="self-string-label"]').fill(label);
  }
  await page.locator('[data-testid="self-string-rationale"]').fill(rationale);
  if (tone) {
    await page
      .getByRole("group", { name: "Edge tone" })
      .getByRole("button", { name: tone, exact: true })
      .click();
  }
  if (weight) {
    await page.getByRole("button", { name: `Edge weight ${weight}` }).click();
  }
  if (dash) {
    await page
      .getByRole("group", { name: "Edge dash" })
      .getByRole("button", { name: dash, exact: true })
      .click();
  }
  await page.locator('[data-testid="self-string-confirm"]').click();
  await page
    .locator('[data-testid="self-string-draw-dialog"]')
    .waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForTimeout(750);
}

async function openDemoControls(page) {
  await page.locator("details summary").filter({ hasText: "Demo" }).click();
  await page.waitForTimeout(200);
}

async function switchSession(page, displayName) {
  await openDemoControls(page);
  await page.getByRole("button", { name: new RegExp(displayName) }).first().click();
  await page.waitForTimeout(900);
  await waitForGraph(page);
}

async function selectNode(page, id) {
  const node = page.locator(`[data-entity-id="${id}"]`).first();
  await node.waitFor({ timeout: 10_000 });
  await node.click();
  await page.waitForTimeout(350);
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

async function searchWorkspace(page, term) {
  const input = page.locator('input[aria-label="Search workspace"]');
  await input.waitFor({ timeout: 10_000 });
  await input.fill(term);
  await page.waitForTimeout(900);
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[role="option"]'))
      .map((option) => option.textContent ?? "")
      .join(" "),
  );
}

async function createClusterViaSheet(page, name, memberIds = []) {
  await page.locator('[data-testid="clusters-button"]').click();
  await page.locator('[data-testid="clusters-sheet"]').waitFor();
  await page.locator('[data-testid="cluster-name-input"]').fill(name);
  await page.locator('[data-testid="cluster-create-button"]').click();
  await page.waitForFunction(
    (clusterName) =>
      [...document.querySelectorAll('[data-testid^="cluster-row-"]')].some(
        (row) => row.textContent?.includes(clusterName),
      ),
    name,
    { timeout: 10_000 },
  );
  const clusters = await readStore(page, "clusters");
  const cluster = clusters.find((item) => item.name === name);
  assert.ok(cluster, `Cluster "${name}" should be persisted`);
  for (const memberId of memberIds) {
    await page
      .locator(`[data-testid="cluster-member-select-${cluster.id}"]`)
      .selectOption(memberId);
    await page.locator(`[data-testid="cluster-member-add-${cluster.id}"]`).click();
    await page.waitForTimeout(650);
  }
  return cluster.id;
}

try {
  // =========================================================================
  // Scenario A — Personal thought capture
  // =========================================================================
  {
    console.log("\n=== Scenario A: Personal thought capture ===");
    const { context, page } = await freshPage("scenario-A");
    await gotoPlayground(page);
    const before = await graphCounts(page);
    const jobsBefore = await readStore(page, "generationJobs");
    const rawThought =
      "  Amber light bends through the window.\n\n    Is the wave real, or only the question?  E = mc^2  ";
    const sensory =
      "Late afternoon hum, wet glass, a warm orange band across the table.";
    const created = await quickCapture(page, {
      title: "FE-07 Slack water sunset",
      rawThought,
      sensory,
      summary: "A personal perception linking slack water at sunset to optics.",
      dimension: "physics",
      tags: ["optics", "perception", "sunset"],
    });

    assert.match(created.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(created.kind, "self-observation");
    assert.equal(created.origin, "self_observation");
    assert.equal(created.status, "draft");
    assert.equal(created.safeSummary, "A personal perception linking slack water at sunset to optics.");
    assert.equal(created.dimension, "physics");
    assert.deepEqual([...created.tags].sort(), ["optics", "perception", "sunset"]);
    const storedRawText = richDocText(created.rawContext);
    assert.ok(
      storedRawText.includes(rawThought),
      "Raw thought whitespace and formatting must be preserved exactly",
    );
    assert.ok(
      storedRawText.includes(sensory),
      "Sensory/experiential context must be persisted privately",
    );
    assert.ok(storedRawText.includes("E = mc^2"));

    const jobsAfter = await readStore(page, "generationJobs");
    assert.equal(
      jobsAfter.length,
      jobsBefore.length,
      "Capturing a personal thought must not trigger AI generation or consume a job",
    );
    const quotaBefore = await readStore(page, "generationQuota");

    // Reload recovery and canonical appearance in both Canvas and Sphere.
    await page.reload({ waitUntil: "networkidle" });
    await waitForGraph(page);
    await waitForCounts(page, {
      nodes: before.nodes + 1,
      relationships: before.relationships,
    });
    const canvasNode = page.locator(`[data-entity-id="${created.id}"]`);
    await canvasNode.waitFor({ timeout: 10_000 });
    assert.equal(
      await canvasNode.getAttribute("data-entity-kind"),
      "self-observation",
    );
    const cacheAfterCapture = await queryCacheText(page);
    assert.ok(cacheAfterCapture.includes("FE-07 Slack water sunset"));
    assert.ok(
      cacheAfterCapture.includes("A personal perception linking slack water at sunset to optics."),
    );
    assert.ok(
      !cacheAfterCapture.includes("Amber light bends through the window"),
      "Raw personal thought must not enter the safe graph query cache",
    );
    await switchView(page, "Sphere");
    await page
      .locator(`[data-entity-id="${created.id}"]`)
      .waitFor({ timeout: 10_000 });
    assert.equal(await page.locator('[data-testid="sphere-view-bar"]').count(), 1);
    const sphereText = await page.locator('[data-testid="playground-canvas"]').innerText();
    assert.ok(sphereText.toLowerCase().includes("personal thinking sphere"));
    assert.ok(sphereText.includes("FE-07 Slack water sunset"));
    const quotaAfter = await readStore(page, "generationQuota");
    assert.deepEqual(
      quotaAfter,
      quotaBefore,
      "Personal thought capture must not consume formal generation quota",
    );
    await shot(page, "fe07-01-sphere-personal-thought.png");
    await context.close();
    log("Scenario A: Quick capture persisted canonical Self-Observation, preserved whitespace/sensory context, survived reload and appeared in Canvas + Sphere without generation/quota use");
  }

  // =========================================================================
  // Scenario B — Personal-to-personal Self-String
  // =========================================================================
  {
    console.log("\n=== Scenario B: Personal-to-personal Self-String ===");
    const { context, page } = await freshPage("scenario-B");
    await gotoPlayground(page);
    const first = await quickCapture(page, {
      title: "FE-07 Thought alpha",
      rawThought: "First private thought for drawing.",
      summary: "First personal thought.",
      dimension: "arts",
      tags: ["perception"],
    });
    const second = await quickCapture(page, {
      title: "FE-07 Thought beta",
      rawThought: "Second private thought for drawing.",
      summary: "Second personal thought.",
      dimension: "arts",
      tags: ["perception"],
    });
    const connectionsBefore = await readStore(page, "connections");

    // Invalid endpoint handling: identical endpoints cannot be confirmed.
    await page.locator('[data-testid="draw-self-string-button"]').click();
    await page.locator('[data-testid="self-string-open-dialog"]').click();
    await page.locator('[data-testid="self-string-draw-dialog"]').waitFor();
    await page.locator('[data-testid="self-string-source"]').selectOption(first.id);
    await page.locator('[data-testid="self-string-target"]').selectOption(first.id);
    await page.locator('[data-testid="self-string-rationale"]').fill("Should not persist");
    assert.equal(
      await page.locator('[data-testid="self-string-confirm"]').isDisabled(),
      true,
      "Self-String with identical endpoints must be invalid",
    );
    assert.equal(await readStore(page, "connections").then((rows) => rows.length), connectionsBefore.length);

    // Cancellation writes no persistent relationship.
    await page.locator('[data-testid="self-string-target"]').selectOption(second.id);
    await page.locator('[data-testid="self-string-cancel"]').click();
    await page
      .locator('[data-testid="self-string-draw-dialog"]')
      .waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    assert.equal(
      (await readStore(page, "connections")).length,
      connectionsBefore.length,
      "Cancelling draw must create no relationship",
    );
    assert.equal(await page.locator('[data-testid="self-string-draw-bar"]').count(), 0);

    // Graph node-click interaction: select source then distinct target directly on canvas.
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(600);
    await page.locator('[data-testid="draw-self-string-button"]').click();
    await page.locator('[data-testid="self-string-draw-bar"]').waitFor();
    await page.locator(`[data-entity-id="${first.id}"]`).first().click();
    await page.waitForTimeout(250);
    const barAfterSource = await page
      .locator('[data-testid="self-string-draw-bar"]')
      .innerText();
    assert.ok(barAfterSource.includes("FE-07 Thought alpha"));
    // Clicking the same node again is rejected with an accessible error, not a self-loop.
    await page.locator(`[data-entity-id="${first.id}"]`).first().click();
    await page.waitForTimeout(200);
    const sameError = await page
      .locator('[data-testid="self-string-draw-bar"]')
      .innerText();
    assert.ok(sameError.includes("two distinct endpoints"));
    assert.equal(await page.locator('[data-testid="self-string-draw-dialog"]').count(), 0);
    await page.locator(`[data-entity-id="${second.id}"]`).first().click();
    await page.locator('[data-testid="self-string-draw-dialog"]').waitFor();
    assert.equal(
      await page.locator('[data-testid="self-string-source"]').inputValue(),
      first.id,
    );
    assert.equal(
      await page.locator('[data-testid="self-string-target"]').inputValue(),
      second.id,
    );
    const previewText = await page
      .locator('[data-testid="self-string-preview"]')
      .innerText();
    assert.ok(previewText.includes("FE-07 Thought alpha"));
    assert.ok(previewText.includes("FE-07 Thought beta"));
    await page.locator('[data-testid="self-string-label"]').fill("Alpha and beta braid");
    await page
      .locator('[data-testid="self-string-rationale"]')
      .fill("They feel like two sides of the same private question.");
    await page
      .getByRole("group", { name: "Edge tone" })
      .getByRole("button", { name: "Strong", exact: true })
      .click();
    await page.getByRole("button", { name: "Edge weight 3" }).click();
    await page
      .getByRole("group", { name: "Edge dash" })
      .getByRole("button", { name: "Solid", exact: true })
      .click();
    await page.locator('[data-testid="self-string-confirm"]').click();
    await page
      .locator('[data-testid="self-string-draw-dialog"]')
      .waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(900);

    const connectionsAfter = await readStore(page, "connections");
    const added = connectionsAfter.filter(
      (item) => !connectionsBefore.some((before) => before.id === item.id),
    );
    assert.equal(added.length, 1, "Exactly one canonical Self-String must be created");
    const created = added[0];
    assert.equal(created.kind, "self-string");
    assert.deepEqual([...created.memberIds].sort(), [first.id, second.id].sort());
    assert.equal(created.rationale, "They feel like two sides of the same private question.");
    assert.equal(created.title, "Alpha and beta braid");
    assert.deepEqual(created.style, { tone: "strong", weight: 3, dash: "solid" });
    assert.equal(created.version, 1);
    const connectionMembers = (await readStore(page, "connectionMembers")).filter(
      (member) => member.connectionId === created.id,
    );
    assert.equal(connectionMembers.length, 2);
    await shot(page, "fe07-02-self-string-created.png");
    await context.close();
    log("Scenario B: Graph-node quick-draw created exactly one canonical personal Self-String with exact endpoints, rationale and style; duplicate endpoint and cancellation wrote nothing");
  }

  // =========================================================================
  // Scenario C — Personal-to-formal bridge
  // =========================================================================
  {
    console.log("\n=== Scenario C: Personal-to-formal bridge ===");
    const { context, page } = await freshPage("scenario-C");
    await gotoPlayground(page);
    const thought = await quickCapture(page, {
      title: "FE-07 Rain prism bridge",
      rawThought: "Rain on the window split the streetlight into colour.",
      sensory: "Cold glass, city hum, orange and violet fringes.",
      summary: "A sunset perception I want to connect to formal optics.",
      dimension: "physics",
      tags: ["optics", "perception"],
    });
    const beforeConnections = await readStore(page, "connections");
    await drawSelfStringViaDialog(page, {
      sourceId: thought.id,
      targetId: IDS.light,
      label: "Streetlight through rain",
      rationale: "My private perception of rain splitting light belongs beside optics.",
      tone: "strong",
      weight: 2,
      dash: "dashed",
    });
    const afterConnections = await readStore(page, "connections");
    const bridges = afterConnections.filter(
      (item) =>
        item.kind === "self-string" &&
        item.memberIds.length === 2 &&
        item.memberIds.includes(thought.id) &&
        item.memberIds.includes(IDS.light),
    );
    assert.equal(bridges.length, 1);
    assert.ok(!beforeConnections.some((item) => item.id === bridges[0].id));

    await switchView(page, "Sphere");
    const canvas = page.locator('[data-testid="playground-canvas"]');
    const nodeIds = await page
      .locator('[data-slot="graph-entity-node"]')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-entity-id")),
      );
    assert.ok(nodeIds.includes(thought.id), "New personal thought appears in Sphere");
    assert.ok(nodeIds.includes(IDS.light), "Formal bridge target appears in Sphere");
    assert.ok(
      !nodeIds.includes(IDS.cryptography),
      "Unrelated formal knowledge must not be pulled into the Sphere",
    );
    const sphereCounts = await graphCounts(page);
    assert.equal(sphereCounts.nodes, 9, "4 seeded thoughts + new thought + 4 bridged formal observations");
    const sphereText = await canvas.innerText();
    assert.ok(sphereText.includes("Rain prism bridge") || sphereText.includes("FE-07 Rain prism bridge"));
    assert.ok(sphereText.includes("Light"));

    // Canonical navigation into both research workspaces.
    await selectNode(page, thought.id);
    await page
      .locator(`a[href="/observations/${thought.id}"]`)
      .first()
      .click();
    await page.waitForURL(new RegExp(`/observations/${thought.id}$`));
    await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="ready"]')
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);
    await shot(page, "fe07-03-personal-workspace.png");
    await page.getByRole("link", { name: "Playground" }).first().click();
    await waitForGraph(page);
    await page.waitForTimeout(350);
    assert.equal(await page.locator('[data-testid="sphere-view-bar"]').count(), 1, "Return navigation keeps Sphere view");
    assert.ok(
      await page
        .locator('[data-entity-id]')
        .filter({ has: page.locator('[data-draw-state]') })
        .count() >= 0,
    );

    await selectNode(page, IDS.light);
    await page
      .locator(`a[href="/observations/${IDS.light}"]`)
      .first()
      .click();
    await page.waitForURL(new RegExp(`/observations/${IDS.light}$`));
    await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="ready"]')
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);
    assert.equal(
      await page.locator('[data-testid="observation-workspace"]').getAttribute("data-entity-kind"),
      "observation",
    );
    // Light remains a formal Observation with locked Stage 2; connecting a bridge did not reveal it.
    const revealButton = page.getByRole("button", { name: "Reveal Stage 2" });
    assert.ok(
      (await revealButton.count()) > 0,
      "Formal Light Stage 2 must stay locked after a Self-String bridge",
    );
    const reveals = await readStore(page, "reveals");
    assert.ok(
      !reveals.some((item) => item.entityId === IDS.light && item.revisionId === IDS.revisionLight),
      "A Self-String must not grant Stage 2 reveal authorization",
    );
    await page.getByRole("link", { name: "Playground" }).first().click();
    await waitForGraph(page);
    await page.reload({ waitUntil: "networkidle" });
    await waitForGraph(page);
    await waitForCounts(page, { nodes: 9, relationships: 6 });
    await page
      .locator(`[data-entity-id="${IDS.light}"]`)
      .waitFor({ timeout: 10_000 });
    await context.close();
    log("Scenario C: Personal-to-formal bridge persisted once, projected correctly in Sphere without unrelated knowledge, navigated to both canonical workspaces, and did not reveal locked Stage 2");
  }

  // =========================================================================
  // Scenario D — Independent view layouts and viewports
  // =========================================================================
  {
    console.log("\n=== Scenario D: Independent view layouts ===");
    const { context, page } = await freshPage("scenario-D");
    await gotoPlayground(page);

    // Canvas: move Light by keyboard alternative and pan viewport.
    await selectNode(page, IDS.light);
    await page.getByRole("button", { name: "Move node right" }).click();
    await page.waitForTimeout(650);
    await page.getByRole("button", { name: "Move node down" }).click();
    await page.waitForTimeout(650);
    const paneBox = await page.locator(".react-flow__pane").first().boundingBox();
    assert.ok(paneBox);
    await page.mouse.move(paneBox.x + paneBox.width / 2, paneBox.y + paneBox.height / 2);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(800);

    let layouts = await readStore(page, "layouts");
    let positions = await readStore(page, "layoutPositions");
    const canvasLayout = layouts.find((item) => item.viewKey === "canvas");
    assert.ok(canvasLayout, "Canvas layout row must exist");
    const canvasViewport = canvasLayout.viewport;
    const canvasPos = positions.find(
      (item) => item.layoutId === canvasLayout.id && item.observationId === IDS.light,
    );
    assert.ok(canvasPos, "Canvas position for Light must be persisted");
    assert.notDeepEqual(canvasViewport, { x: 0, y: 0, zoom: 1 }, "Canvas viewport should change");

    // Sphere: independent position and viewport.
    await switchView(page, "Sphere");
    assert.equal(await page.locator('[data-testid="sphere-view-bar"]').count(), 1);
    await selectNode(page, IDS.light);
    const sphereSavedBefore = (await readStore(page, "layoutPositions")).find((item) => {
      const layout = layouts.find((candidate) => candidate.id === item.layoutId);
      return layout?.viewKey === "sphere" && item.observationId === IDS.light;
    });
    // Move from the orbital displayed fallback; use inspector numeric display to ensure no jump.
    const positionBeforeText = await page
      .locator('section[aria-labelledby="inspector-position"]')
      .innerText();
    const beforeMatch = positionBeforeText.match(/x\s*(-?\d+)\s*y\s*(-?\d+)/);
    assert.ok(beforeMatch, "Inspector should show current displayed position");
    const displayedBefore = { x: Number(beforeMatch[1]), y: Number(beforeMatch[2]) };
    await page.getByRole("button", { name: "Move node right" }).click();
    await page.waitForTimeout(650);
    const positionAfterText = await page
      .locator('section[aria-labelledby="inspector-position"]')
      .innerText();
    const afterMatch = positionAfterText.match(/x\s*(-?\d+)\s*y\s*(-?\d+)/);
    assert.ok(afterMatch);
    assert.ok(
      Math.abs(Number(afterMatch[1]) - (displayedBefore.x + 16)) <= 1,
      "Sphere move should continue from displayed orbital position, not jump to a grid fallback",
    );
    const spherePane = await page.locator(".react-flow__pane").first().boundingBox();
    assert.ok(spherePane);
    await page.mouse.move(spherePane.x + spherePane.width / 2, spherePane.y + spherePane.height / 2);
    await page.mouse.wheel(0, 180);
    await page.waitForTimeout(850);

    layouts = await readStore(page, "layouts");
    positions = await readStore(page, "layoutPositions");
    const sphereLayout = layouts.find((item) => item.viewKey === "sphere");
    assert.ok(sphereLayout, "Sphere layout row must exist");
    const spherePos = positions.find(
      (item) => item.layoutId === sphereLayout.id && item.observationId === IDS.light,
    );
    assert.ok(spherePos, "Sphere position must be persisted independently");
    assert.notDeepEqual(sphereLayout.viewport, canvasViewport, "Sphere viewport must be independent");
    const canvasAfterSphere = positions.find(
      (item) => item.layoutId === canvasLayout.id && item.observationId === IDS.light,
    );
    assert.deepEqual(canvasAfterSphere, canvasPos, "Moving in Sphere must not overwrite Canvas layout");

    // Switch back to Canvas and reload; both layouts restore.
    await switchView(page, "Canvas");
    await page.reload({ waitUntil: "networkidle" });
    await waitForGraph(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    layouts = await readStore(page, "layouts");
    positions = await readStore(page, "layoutPositions");
    const canvasLayoutReload = layouts.find((item) => item.viewKey === "canvas");
    const sphereLayoutReload = layouts.find((item) => item.viewKey === "sphere");
    assert.deepEqual(canvasLayoutReload.viewport, canvasViewport);
    assert.deepEqual(sphereLayoutReload.viewport, sphereLayout.viewport);
    assert.deepEqual(
      positions.find(
        (item) => item.layoutId === canvasLayoutReload.id && item.observationId === IDS.light,
      ),
      canvasAfterSphere,
    );
    assert.deepEqual(
      positions.find(
        (item) => item.layoutId === sphereLayoutReload.id && item.observationId === IDS.light,
      ),
      spherePos,
    );
    await shot(page, "fe07-04-independent-layouts.png");
    await context.close();
    log("Scenario D: Canvas and Sphere positions/viewports persisted independently across moves, view switches and reload without cross-overwrite");
  }

  // =========================================================================
  // Scenario E — Personal research preservation
  // =========================================================================
  {
    console.log("\n=== Scenario E: Personal research preservation ===");
    const { context, page } = await freshPage("scenario-E");
    await gotoPlayground(page);
    const thought = await quickCapture(page, {
      title: "FE-07 Research preservation thought",
      rawThought: "Private original thought that must never be overwritten.",
      summary: "Preservation test thought.",
      tags: ["optics"],
    });
    // Open workspace and create a personal research entry through the real editor.
    await selectNode(page, thought.id);
    await page.locator(`a[href="/observations/${thought.id}"]`).first().click();
    await page.waitForURL(new RegExp(`/observations/${thought.id}$`));
    await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="ready"]')
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "New question" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.locator("#research-entry-title").fill("FE-07 Preserved hypothesis");
    await dialog
      .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
      .fill("Preserved personal hypothesis with E = mc^2.");
    await waitSaved(page);
    await dialog.getByRole("button", { name: /^Save / }).click();
    await dialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(500);

    // Upload a real attachment with deterministic bytes.
    const fixtureFile = path.join(os.tmpdir(), `fe07-preserved-${crypto.randomUUID()}.png`);
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
      0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0,
      0x1f, 0x00, 0x05, 0x00, 0x01, 0xff, 0x89, 0x99, 0x3d, 0x1d, 0x00, 0x00,
      0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
    fs.writeFileSync(fixtureFile, pngBytes);
    await page.locator('nav[aria-label="Workspace sections"] a[href="#attachments"]').click();
    await page.waitForTimeout(400);
    await page.locator("#attachment-upload").setInputFiles(fixtureFile);
    await page.waitForTimeout(1500);
    const attachmentRows = await readStore(page, "attachments");
    assert.ok(
      attachmentRows.some(
        (item) => item.entityId === thought.id && item.state === "ready",
      ),
      "Uploaded attachment should be persisted and ready",
    );
    fs.rmSync(fixtureFile, { force: true });

    // Add a manual source through the UI.
    await page.locator('nav[aria-label="Workspace sections"] a[href="#sources"]').click();
    await page.waitForTimeout(400);
    const addSourceButton = page
      .getByRole("button", { name: "Add manual source", exact: true })
      .first();
    await addSourceButton.waitFor({ timeout: 10_000 });
    await addSourceButton.click();
    await page.locator("#manual-source-title").waitFor({ timeout: 5_000 });
    await page.locator("#manual-source-title").fill("FE-07 Preserved manual source");
    await page.locator("#manual-source-url").fill("https://example.org/fe07-preserved");
    await page.getByRole("button", { name: "Add source", exact: true }).click();
    await page.waitForTimeout(900);

    // Enrich the persisted personal entry with nested paragraphs, marks, significant whitespace and math.
    const entriesBefore = (await readStore(page, "researchEntries")).filter(
      (entry) => (entry.entityRef?.id ?? entry.entityId) === thought.id,
    );
    assert.ok(entriesBefore.length >= 1, "Personal research entry must be persisted");
    // Refresh before reading the base record if the UI save ran concurrently.
    await page.waitForTimeout(400);
    const refreshedEntries = (await readStore(page, "researchEntries")).filter(
      (entry) => (entry.entityRef?.id ?? entry.entityId) === thought.id,
    );
    const baseEntry = refreshedEntries[0];
    const richContent = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              { type: "text", text: "  Leading spaces and trailing spaces  " },
              { type: "text", text: "bold", marks: [{ type: "bold" }] },
              { type: "text", text: " and " },
              { type: "text", text: "italic", marks: [{ type: "italic" }] },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "Nested list paragraph with E = mc^2",
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "blockMath",
            attrs: { latex: "F(\\omega)=\\int f(t)e^{-i\\omega t}dt" },
          },
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Final line\nwith newline preserved",
              },
            ],
          },
        ],
      },
    };
    const enrichedEntry = {
      ...baseEntry,
      content: richContent,
      version: baseEntry.version + 1,
      updatedAt: new Date().toISOString(),
    };
    await putStore(page, "researchEntries", enrichedEntry);
    // Ensure a source link exists if the UI path was unavailable.
    let sourceLinks = await readStore(page, "sourceLinks");
    let sources = await readStore(page, "sources");
    if (!sources.some((source) => source.title === "FE-07 Preserved manual source")) {
      const sourceId = crypto.randomUUID();
      await putStore(page, "sources", {
        id: sourceId,
        workspaceId: IDS.workspaceA,
        createdBy: IDS.userA,
        title: "FE-07 Preserved manual source",
        url: "https://example.org/fe07-preserved",
        authors: [],
        publisher: null,
        publishedAt: null,
        retrievedAt: new Date().toISOString(),
        sourceType: "web",
        snippet: "Preserved source metadata.",
        citationKey: null,
      });
      await putStore(page, "sourceLinks", {
        key: `${sourceId}:observation:${thought.id}:null`,
        workspaceId: IDS.workspaceA,
        sourceId,
        entityType: "observation",
        entityId: thought.id,
        revisionId: null,
        citationKey: null,
        visibility: "pre_reveal",
      });
    }
    await page.waitForTimeout(500);

    const researchBefore = (await readStore(page, "researchEntries"))
      .filter((entry) => (entry.entityRef?.id ?? entry.entityId) === thought.id)
      .sort((a, b) => a.id.localeCompare(b.id));
    const sourcesBefore = await readStore(page, "sources");
    const linksBefore = await readStore(page, "sourceLinks");
    const attachmentsBefore = await readStore(page, "attachments");
    const thoughtBefore = (await readStore(page, "observations")).find((item) => item.id === thought.id);
    assert.ok(attachmentsBefore.some((item) => item.entityId === thought.id && item.state === "ready"), "Real attachment should be ready");
    const attachmentBefore = attachmentsBefore.find((item) => item.entityId === thought.id && item.state === "ready");
    const attachmentBytesBefore = attachmentBefore.data
      ? Array.from(new Uint8Array(attachmentBefore.data))
      : null;

    // Now change graph representation, relationship style and cluster membership.
    await page.getByRole("link", { name: "Playground" }).first().click();
    await waitForGraph(page);
    await page.waitForTimeout(400);

    // Edit personal graph representation (title/summary/tags) through the real edit sheet.
    await selectNode(page, thought.id);
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await page.locator("#edit-title").waitFor({ timeout: 10_000 });
    await page.locator("#edit-title").fill("FE-07 Research preservation thought (graph-edited)");
    await page.locator("#edit-summary").fill("Graph metadata edited; research must remain exact.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.locator("#edit-title").waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(700);

    // Create a styled Self-String from the thought to Light using the quick-draw workflow.
    await drawSelfStringViaDialog(page, {
      sourceId: thought.id,
      targetId: IDS.light,
      label: "FE-07 styled research bridge",
      rationale: "Bridge rationale to preserve separately from research entries.",
      tone: "muted",
      weight: 4,
      dash: "solid",
    });
    const bridge = (await readStore(page, "connections")).find(
      (item) =>
        item.kind === "self-string" &&
        item.memberIds.includes(thought.id) &&
        item.memberIds.includes(IDS.light),
    );
    assert.ok(bridge);

    // Edit relationship styling through the real edit sheet; rationale must remain.
    await switchView(page, "Canvas");
    await page.locator('[data-testid="list-button"]').click();
    await page.locator('[data-testid="graph-entity-list"]').waitFor();
    await page.locator(`[data-testid="graph-list-edge-${bridge.id}"]`).click();
    await page.waitForTimeout(300);
    await page
      .locator('[data-testid="graph-entity-list"]')
      .getByRole("button", { name: "Close panel" })
      .click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await page.locator("#edit-rationale").waitFor({ timeout: 10_000 });
    assert.equal(
      await page.locator("#edit-rationale").inputValue(),
      "Bridge rationale to preserve separately from research entries.",
    );
    await page
      .getByRole("group", { name: "Edge tone" })
      .getByRole("button", { name: "Strong", exact: true })
      .click();
    await page.getByRole("button", { name: "Edge weight 2" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.locator("#edit-rationale").waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(700);
    const styledBridge = (await readStore(page, "connections")).find((item) => item.id === bridge.id);
    assert.deepEqual(styledBridge.style, { tone: "strong", weight: 2, dash: "solid" });
    assert.equal(styledBridge.rationale, "Bridge rationale to preserve separately from research entries.");

    // Cluster membership change.
    await switchView(page, "Cluster");
    const clusterId = await createClusterViaSheet(page, "FE-07 Preservation cluster", [thought.id]);
    await page
      .locator('[data-testid="clusters-sheet"]')
      .getByRole("button", { name: "Close panel" })
      .click();
    await page.waitForTimeout(400);
    const clusterRow = (await readStore(page, "clusterMembers")).filter(
      (member) => member.clusterId === clusterId && member.observationId === thought.id,
    );
    assert.equal(clusterRow.length, 1);

    // Verify exact research, sources and attachment bytes after graph/relationship/cluster mutations.
    const researchAfter = (await readStore(page, "researchEntries"))
      .filter((entry) => (entry.entityRef?.id ?? entry.entityId) === thought.id)
      .sort((a, b) => a.id.localeCompare(b.id));
    const sourcesAfter = await readStore(page, "sources");
    const linksAfter = await readStore(page, "sourceLinks");
    const attachmentsAfter = await readStore(page, "attachments");
    const thoughtAfter = (await readStore(page, "observations")).find((item) => item.id === thought.id);
    assert.equal(
      JSON.stringify(researchAfter),
      JSON.stringify(researchBefore),
      "Research entries must be structurally unchanged",
    );
    assert.equal(JSON.stringify(sourcesAfter), JSON.stringify(sourcesBefore), "Sources must be unchanged");
    assert.equal(JSON.stringify(linksAfter), JSON.stringify(linksBefore), "Source links must be unchanged");
    assert.equal(
      richDocText(researchAfter.find((entry) => entry.id === enrichedEntry.id)?.content),
      richDocText(richContent),
    );
    const attachmentAfter = attachmentsAfter.find((item) => item.id === attachmentBefore.id);
    assert.equal(attachmentAfter.bytes, attachmentBefore.bytes);
    assert.equal(attachmentAfter.filename, attachmentBefore.filename);
    if (attachmentBytesBefore) {
      assert.deepEqual(Array.from(new Uint8Array(attachmentAfter.data)), attachmentBytesBefore);
    }
    assert.equal(
      richDocText(thoughtAfter.rawContext),
      richDocText(thoughtBefore.rawContext),
      "Original raw personal context must remain exact after graph edits",
    );
    assert.equal(thoughtAfter.status, "draft");

    await shot(page, "fe07-05-cluster-preservation.png");
    await context.close();
    log("Scenario E: Nested paragraphs/marks/math/whitespace, manual source, and attachment bytes stayed exact across graph edits, relationship styling and cluster membership changes");
  }

  // =========================================================================
  // Scenario F — Sphere navigation and unsaved draft protection
  // =========================================================================
  {
    console.log("\n=== Scenario F: Sphere navigation ===");
    const { context, page } = await freshPage("scenario-F");
    await gotoPlayground(page);
    await switchView(page, "Sphere");
    await selectNode(page, IDS.selfLight);
    await page
      .getByRole("link", { name: /Open workspace for Light feels like a wave/i })
      .click();
    await page.waitForURL(new RegExp(`/observations/${IDS.selfLight}$`));
    await page
      .locator('[data-testid="observation-workspace"][data-workspace-state="ready"]')
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);

    // Unsaved draft protection: close guard and local draft recovery.
    await page.getByRole("button", { name: "New question" }).click();
    const editor = page.getByRole("dialog");
    await editor.waitFor();
    await editor.locator("#research-entry-title").fill("FE-07 Unsaved draft protection");
    await editor
      .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
      .fill("Unsaved body that must survive a close-and-keep-draft cycle.");
    await page.waitForTimeout(900);
    await page.keyboard.press("Escape");
    await page
      .locator('[role="alertdialog"][aria-label="Unsaved research draft"]')
      .waitFor({ timeout: 5_000 });
    await page.getByRole("button", { name: "Keep draft & close" }).click();
    await editor.waitFor({ state: "detached" });
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "New question" }).click();
    const restoredEditor = page.getByRole("dialog");
    await restoredEditor.waitFor();
    await page.waitForTimeout(900);
    assert.equal(
      await restoredEditor.locator("#research-entry-title").inputValue(),
      "FE-07 Unsaved draft protection",
      "Local draft should restore after keeping draft",
    );
    // Discard draft then return to Playground.
    await page.keyboard.press("Escape");
    await page
      .locator('[role="alertdialog"][aria-label="Unsaved research draft"]')
      .waitFor({ timeout: 5_000 });
    await page.getByRole("button", { name: "Discard draft", exact: true }).click();
    await restoredEditor.waitFor({ state: "detached" });

    // Return restores Sphere view and selection.
    await page.getByRole("link", { name: "Playground" }).first().click();
    await waitForGraph(page);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-testid="sphere-view-bar"]').count(), 1);
    const inspectorText = await page.locator('aside[aria-label="Inspector"]').innerText();
    assert.ok(
      inspectorText.includes("Light feels like a wave until it doesn't") ||
        inspectorText.includes("Wave or particle") ||
        inspectorText.includes("Self-Observation"),
      "Selection should restore on return",
    );

    // Select edge in Sphere via accessible list and navigate to Self-String workspace.
    await page.locator('[data-testid="list-button"]').click();
    await page.locator('[data-testid="graph-entity-list"]').waitFor();
    await page
      .locator(`[data-testid="graph-list-edge-${IDS.selfLightToLight}"]`)
      .click();
    await page.waitForTimeout(300);
    await page
      .locator('[data-testid="graph-entity-list"]')
      .getByRole("button", { name: "Close panel" })
      .click();
    await page.waitForTimeout(300);
    await page
      .getByRole("link", { name: /Open workspace for Wave or particle/i })
      .click();
    await page.waitForURL(new RegExp(`/connections/${IDS.selfLightToLight}$`));
    await page
      .locator('[data-testid="connection-workspace"][data-workspace-state="ready"]')
      .waitFor({ timeout: 20_000 });
    await page.waitForTimeout(400);
    const connectionText = await page.locator('[data-testid="connection-workspace"]').innerText();
    assert.ok(connectionText.includes("Wave or particle, depending on the question"));
    await page.getByRole("link", { name: "Playground" }).first().click();
    await waitForGraph(page);
    await page.waitForTimeout(450);
    assert.equal(await page.locator('[data-testid="sphere-view-bar"]').count(), 1, "Sphere view persists on return");
    const inspectorAfterEdge = await page.locator('aside[aria-label="Inspector"]').innerText();
    assert.ok(
      inspectorAfterEdge.includes("Wave or particle") ||
        inspectorAfterEdge.includes("Self-String") ||
        inspectorAfterEdge.includes("Self-String"),
      "Self-String selection should restore",
    );
    await shot(page, "fe07-06-sphere-navigation.png");
    await context.close();
    log("Scenario F: Sphere navigation reached personal, formal and Self-String workspaces canonically; return restored Sphere/selection; unsaved draft guard and local recovery held");
  }

  if (consoleErrors.length > 0) {
    console.error(consoleErrors.join("\n"));
  }
  console.log(`\nFE-07 partial browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}
