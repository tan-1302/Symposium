import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-04");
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
  missing: "99999999-9999-4999-8999-999999999999",
};

const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";
const POST_SOURCE_CANARY = "POST_REVEAL_SOURCE_CANARY";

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
  return page.locator('[data-testid="observation-workspace"]:visible');
}

async function waitReady(page) {
  await page
    .locator(
      '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
    )
    .waitFor({ timeout: 15_000 });
  await page.waitForTimeout(420);
}

async function waitState(page, state) {
  await page
    .locator(
      `[data-testid="observation-workspace"][data-workspace-state="${state}"]:visible`,
    )
    .waitFor({ timeout: 15_000 });
  await page.waitForTimeout(420);
}

async function scrollWorkspaceTop(page) {
  await page.evaluate(() => {
    const root = Array.from(
      document.querySelectorAll('[data-testid="observation-workspace"]'),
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

try {
  // -------------------------------------------------------------------------
  // 1. Formal Observation workspace: direct URL, Stage 1, locked Stage 2.
  // -------------------------------------------------------------------------
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: baseUrl,
  });
  const page = await context.newPage();
  const ws = activeWorkspace(page);
  watch(page, "desktop");

  await page.goto(`${baseUrl}/observations/${IDS.light}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  assert.equal(await ws.locator("h1").innerText(), "Light");
  assert.ok(await ws.getByText("Stage 1").first().isVisible());
  const stage1Text = await ws.locator("#stage-1").innerText();
  for (const phrase of [
    "Historical context",
    "Significance",
    "Intellectual bottleneck",
    "Original problem",
    "Investigation questions",
  ]) {
    assert.ok(stage1Text.includes(phrase), `missing Stage 1 phrase: ${phrase}`);
  }
  const beforeHtml = await page.content();
  assert.ok(!beforeHtml.includes(STAGE2_CANARY), "Stage 2 canary leaked before reveal");
  assert.ok(
    !beforeHtml.includes(POST_SOURCE_CANARY),
    "post-reveal source leaked before reveal",
  );
  assert.ok(!beforeHtml.includes("Stage 2 revealed"), "Stage 2 not locked");
  assert.equal(await ws.getByText("Stage 2 is locked").count(), 1);
  const beforeSources = await ws.locator("#sources").innerText();
  assert.ok(beforeSources.includes("[waves]"));
  assert.ok(!beforeSources.includes("POST-REVEAL"));
  assert.ok(!beforeSources.includes("[spectral]"));
  await ws.locator("#revisions").getByText("Revision 1").waitFor({ timeout: 10_000 });
  const revisionsText = await ws.locator("#revisions").innerText();
  assert.ok(revisionsText.includes("Revision 1"));
  assert.ok(revisionsText.includes("Stage 1 available"));
  assert.ok(revisionsText.includes("Stage 2 locked"));
  assert.ok(/current/i.test(revisionsText));
  log(
    "Direct Light workspace renders metadata, Stage 1 framing, revision info and a locked Stage 2 with no hidden content or post-reveal source",
  );

  const seededCard = page
    .locator("article", { hasText: "Hypothesis: light as a probability pattern" })
    .first();
  await seededCard.waitFor({ timeout: 10_000 });
  assert.ok((await seededCard.innerText()).includes("HYPOTHESIS"));
  assert.ok((await seededCard.locator('[data-math-block="true"]').count()) >= 1);
  assert.ok((await seededCard.locator(".katex").count()) >= 1);
  await seededCard.getByRole("button", { name: "Copy LaTeX" }).first().click();
  assert.equal(await readClipboard(page), "E = h f");
  log("Seeded personal hypothesis renders KaTeX from exact stored LaTeX and copies the original source");
  await page.waitForTimeout(1800);

  await gotoSection(page, "related");
  const relatedText = await ws.locator("#related").innerText();
  assert.ok(relatedText.includes("Shared wave mathematics"));
  const musicLink = page
    .locator('#related a[href="/observations/' + IDS.music + '"]')
    .first();
  await musicLink.click();
  await page.waitForURL(new RegExp(`/observations/${IDS.music}$`));
  await waitReady(page);
  assert.equal(await ws.locator("h1").innerText(), "Music");
  const musicStage1 = await ws.locator("#stage-1").innerText();
  assert.ok(musicStage1.includes("Stage 1 research is not available"));
  const musicStage2 = await ws.locator("#stage-2").innerText();
  assert.ok(musicStage2.includes("Stage 2 has not been generated"));
  assert.equal(await ws.getByRole("button", { name: "Reveal Stage 2" }).count(), 0);
  assert.ok((await ws.locator("#personal-research").innerText()).includes("No personal research yet"));
  log("Related entity navigation opens the Music workspace; a manual draft shows empty/draft Stage 1 and Stage 2 states without fabrication");

  // Returning to Playground restores the selected observation in the inspector.
  await ws.getByRole("link", { name: "Playground", exact: true }).first().click();
  await page.waitForURL(/\/playground$/);
  await page
    .locator('[aria-label="Graph counts"]')
    .waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500);
  assert.ok(
    (await page.getByRole("heading", { name: "Music", exact: true }).count()) >= 1,
  );
  await page.locator('[aria-label="Observation: Light"]').first().click();
  await page.waitForTimeout(300);
  const openWorkspace = page.getByRole("link", { name: /Open workspace/ }).first();
  await openWorkspace.click();
  await page.waitForURL(new RegExp(`/observations/${IDS.light}$`));
  await waitReady(page);
  log("Back to Playground restores selection and the inspector Open workspace action routes to the stable workspace URL");

  // -------------------------------------------------------------------------
  // 2. Reveal confirmation, Stage 2 content and post-reveal sources.
  // -------------------------------------------------------------------------
  await ws.getByRole("button", { name: "Reveal Stage 2" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.ok((await dialog.innerText()).includes("Reveal Stage 2?"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.ok(!(await page.content()).includes(STAGE2_CANARY), "Cancel leaked hidden content");

  await ws.getByRole("button", { name: "Reveal Stage 2" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Reveal Stage 2" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  await ws.getByText("Stage 2 revealed for Revision 1").waitFor({ timeout: 10_000 });
  const stage2Text = await ws.locator("#stage-2").innerText();
  assert.ok(stage2Text.includes(STAGE2_CANARY));
  assert.ok(stage2Text.includes("Core solution"));
  assert.ok(stage2Text.includes("Mechanism"));
  assert.ok(stage2Text.includes("Claims and evidence"));
  assert.ok((await ws.locator("#stage-2 .katex").count()) >= 1);
  const afterSources = await ws.locator("#sources").innerText();
  assert.ok(afterSources.includes("POST-REVEAL"));
  assert.ok(afterSources.includes(POST_SOURCE_CANARY));
  assert.ok(
    (await ws.locator("article", { hasText: "Hypothesis: light as a probability pattern" }).count()) >= 1,
    "reveal modified personal research",
  );
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  await ws.getByText("Stage 2 revealed for Revision 1").waitFor({ timeout: 10_000 });
  assert.ok((await ws.locator("#stage-2").innerText()).includes(STAGE2_CANARY));
  assert.ok((await ws.locator("#sources").innerText()).includes(POST_SOURCE_CANARY));
  assert.ok((await ws.locator("#revisions").innerText()).includes("Stage 2 revealed"));
  log("Explicit reveal is revision-scoped, cancel-safe, persists across reload, exposes post-reveal sources and leaves personal research untouched");

  // Fourier is already revealed in the seed and renders directly.
  await page.goto(`${baseUrl}/observations/${IDS.fourier}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  assert.equal(await ws.locator("h1").innerText(), "Fourier Analysis");
  assert.ok(/revealed/i.test(await ws.locator("#stage-2").innerText()));
  assert.ok((await ws.locator("#stage-2").innerText()).includes("Core solution"));
  log("Already-revealed Fourier workspace renders Stage 2 immediately");

  // -------------------------------------------------------------------------
  // 3. Failed-save recovery, retry, drafts, editing, conflicts and deletion.
  // -------------------------------------------------------------------------
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Observation: Light"]').first().waitFor({ timeout: 15_000 });
  await page.locator("summary", { hasText: /Demo/ }).click();
  await page.getByRole("button", { name: "Simulate research save failure" }).click();
  await page.locator("summary", { hasText: /Demo/ }).click();
  await page.locator('[aria-label="Observation: Light"]').first().click();
  await page.waitForTimeout(300);
  await page.getByRole("link", { name: /Open workspace/ }).first().click();
  await page.waitForURL(new RegExp(`/observations/${IDS.light}$`));
  await waitReady(page);

  await ws.getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Recovery hypothesis");
  await dialog.getByRole("textbox", { name: "Paragraph 1 text" }).fill("Body survives a failed save");
  await dialog.getByRole("button", { name: "Save hypothesis" }).click();
  await dialog.getByText(/Simulated research save failure/).waitFor({ timeout: 10_000 });
  assert.ok((await dialog.innerText()).includes("draft is preserved"));
  await dialog.getByRole("button", { name: "Save hypothesis" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  const recoveryCard = ws.locator("article", { hasText: "Recovery hypothesis" }).first();
  await recoveryCard.waitFor({ timeout: 10_000 });
  const lightEntries = await readStore(page, "researchEntries");
  assert.equal(
    lightEntries.filter((entry) => entry.title === "Recovery hypothesis").length,
    1,
    "retry duplicated the research entry",
  );
  log("Failed research save preserves the editor draft and an idempotent retry creates exactly one entry");

  // Draft autosave/restore and discard.
  await ws.getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Draft to restore");
  await dialog.getByRole("textbox", { name: "Paragraph 1 text" }).fill("Unsaved draft body");
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  await ws.getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByText("Unsaved local draft restored").waitFor();
  assert.equal(await dialog.locator("#research-entry-title").inputValue(), "Draft to restore");
  assert.equal(
    await dialog.getByRole("textbox", { name: "Paragraph 1 text" }).inputValue(),
    "Unsaved draft body",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByRole("alertdialog", { name: "Unsaved research draft" }).waitFor();
  await dialog.getByRole("button", { name: "Discard draft" }).click();
  await dialog.waitFor({ state: "detached" });
  await ws.getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(await dialog.locator("#research-entry-title").inputValue(), "");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  log("Unsaved drafts restore after reload, and cancelling requires confirmation before discarding");

  // Edit and optimistic concurrency conflict recovery.
  await recoveryCard.getByRole("button", { name: /Edit Recovery hypothesis/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("textbox", { name: "Paragraph 1 text" }).fill("Local edit against stale version");
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readonly");
      const request = tx.objectStore("researchEntries").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const target = rows.find((entry) => entry.title === "Recovery hypothesis");
    target.version += 1;
    target.updatedAt = new Date().toISOString();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readwrite");
      tx.objectStore("researchEntries").put(target);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.getByText("changed since you opened it").waitFor({ timeout: 10_000 });
  await dialog.getByRole("button", { name: "Keep my edits" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  await page.waitForTimeout(300);
  const updatedCard = ws.locator("article", { hasText: "Recovery hypothesis" }).first();
  assert.ok((await updatedCard.innerText()).includes("Local edit against stale version"));
  assert.ok((await updatedCard.innerText()).includes("v3"));
  log("Optimistic concurrency conflict is detected without overwriting; keeping edits targets the latest version and saves cleanly");

  // Versioned deletion with conflict recovery.
  await updatedCard.getByRole("button", { name: /Delete Recovery hypothesis/ }).click();
  let deleteDialog = page.getByRole("dialog");
  await deleteDialog.waitFor();
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readonly");
      const request = tx.objectStore("researchEntries").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const target = rows.find((entry) => entry.title === "Recovery hypothesis");
    target.version += 1;
    await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readwrite");
      tx.objectStore("researchEntries").put(target);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await deleteDialog.getByRole("button", { name: "Delete entry" }).click();
  await deleteDialog.getByText("Nothing was deleted").waitFor({ timeout: 10_000 });
  await deleteDialog.getByRole("button", { name: "Delete entry" }).click();
  await deleteDialog.waitFor({ state: "detached", timeout: 10_000 });
  await page.waitForTimeout(300);
  assert.equal(await ws.locator("article", { hasText: "Recovery hypothesis" }).count(), 0);
  log("Research deletion requires explicit confirmation and reloads the latest version after a conflict");

  // -------------------------------------------------------------------------
  // 4. Self-Observation workspace, exact original content and math notebook.
  // -------------------------------------------------------------------------
  const exactRawContext = {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "  two  spaces\nsecond line  " }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Energy " },
            { type: "inlineMath", attrs: { latex: "E = mc^2" } },
            { type: "text", text: " stays exact." },
          ],
        },
        { type: "blockMath", attrs: { latex: "\\frac{d}{dx}x^2=2x" } },
      ],
    },
  };
  const exactRecord = {
    id: IDS.exactSelf,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    kind: "self-observation",
    origin: "self_observation",
    title: "Exact formatting capture",
    safeSummary: "Private context summary",
    dimension: "mathematics",
    tags: ["exact", "raw"],
    status: "draft",
    activeRevisionId: null,
    rawContext: exactRawContext,
    version: 1,
    createdAt: "2026-12-12T09:00:00.000Z",
    updatedAt: "2026-12-12T09:00:00.000Z",
  };
  await putStore(page, "observations", exactRecord);

  await page.goto(`${baseUrl}/observations/${IDS.exactSelf}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  assert.equal(await ws.locator("h1").innerText(), "Exact formatting capture");
  const originalPanel = ws.locator("#overview [data-rich-doc]").first();
  await originalPanel.waitFor();
  const firstParagraphText = await originalPanel.locator("p").first().textContent();
  assert.equal(firstParagraphText, "  two  spaces\nsecond line  ");
  const mathLabels = await originalPanel
    .locator('[role="math"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  assert.ok(mathLabels.includes("E = mc^2"));
  assert.ok(mathLabels.includes("\\frac{d}{dx}x^2=2x"));
  assert.ok((await originalPanel.locator(".katex").count()) >= 1);
  assert.ok((await ws.locator("#overview").innerText()).includes("Private"));
  assert.ok((await ws.locator("#personal-research").innerText()).includes("No personal research yet"));
  assert.ok((await ws.locator("#optional-stages").innerText()).includes("Stage 1 research is not available"));
  assert.ok((await ws.locator("#optional-stages").innerText()).includes("Stage 2 has not been generated"));
  log("Self-Observation workspace renders exact whitespace, paragraph structure and KaTeX from preserved original content without AI");

  // Copy the block LaTeX exactly.
  const blockCopy = originalPanel
    .locator('[data-math-block="true"] [data-testid="copy-latex"]')
    .first();
  await blockCopy.click();
  assert.equal(await readClipboard(page), "\\frac{d}{dx}x^2=2x");
  await page.waitForTimeout(1800);

  // Metadata-only edit via the existing editor preserves rawContext byte-for-byte.
  await ws.getByRole("button", { name: "Edit details" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#edit-title").fill("Exact formatting capture · updated");
  await dialog.locator("#edit-summary").fill("Updated private context summary");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  await page
    .getByRole("heading", { name: "Exact formatting capture · updated" })
    .waitFor({ timeout: 10_000 });
  const storedExact = (await readStore(page, "observations")).find(
    (record) => record.id === IDS.exactSelf,
  );
  assert.deepEqual(storedExact.rawContext, exactRawContext);
  assert.equal(
    await originalPanel.locator("p").first().textContent(),
    "  two  spaces\nsecond line  ",
  );
  assert.ok((await ws.locator("#overview").innerText()).includes("Updated private context summary"));
  log("Metadata edits update title/context without rewriting original personal content");

  // Self-Observation personal research with inline and block mathematics.
  await page.goto(`${baseUrl}/observations/${IDS.selfLight}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  const originalSelfText = await page
    .locator("#overview [data-rich-doc]")
    .first()
    .textContent();
  assert.ok(originalSelfText?.includes("Watching a prism split a beam"));
  await ws.getByRole("button", { name: "New question" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Structured math note");
  await dialog.getByRole("textbox", { name: "Paragraph 1 text" }).fill("What carries the wave picture?");
  await dialog.getByRole("button", { name: "Inline math", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Inline LaTeX" }).fill("E = h f");
  await dialog.getByRole("button", { name: "Add heading block" }).click();
  await dialog.getByRole("textbox", { name: "Heading 2 text" }).fill("Working relation");
  await dialog.getByRole("button", { name: "Add math block" }).click();
  await dialog.getByRole("textbox", { name: "LaTeX expression 3" }).fill("\\frac{d}{dx}x^2=2x");
  await dialog.getByRole("button", { name: "Add quote block" }).click();
  await dialog.getByRole("textbox", { name: "Quotation 4 paragraph 1 text" }).fill("A quotation kept as structured content.");
  assert.ok((await dialog.locator('[data-math-block="true"]').count()) >= 1);
  await dialog.getByRole("button", { name: "Save hypothesis" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  const selfCard = page
    .locator("#personal-research article", { hasText: "Structured math note" })
    .first();
  await selfCard.waitFor({ timeout: 10_000 });
  assert.ok((await selfCard.locator('[role="math"]').count()) >= 2);
  assert.ok((await selfCard.locator(".katex").count()) >= 2);
  assert.ok((await selfCard.innerText()).includes("Working relation"));
  assert.ok((await selfCard.innerText()).includes("A quotation kept as structured content."));
  const mathSection = ws.locator("#mathematical");
  assert.ok((await mathSection.innerText()).includes("Structured math note"));
  assert.ok((await mathSection.locator('[data-math-block="true"]').count()) >= 1);
  assert.equal(
    await ws.locator("#overview [data-rich-doc]").first().textContent(),
    originalSelfText,
  );
  log("Self-Observation personal research supports inline/block LaTeX, headings and quotations while keeping original thought unchanged");

  // Persistence after reload and editing.
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  const reloadedCard = page
    .locator("#personal-research article", { hasText: "Structured math note" })
    .first();
  await reloadedCard.waitFor({ timeout: 10_000 });
  assert.ok((await reloadedCard.innerText()).includes("v1"));
  await reloadedCard.getByRole("button", { name: /Edit Structured math note/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("textbox", { name: "Paragraph 1 text", exact: true }).fill("What carries the wave picture now?");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 10_000 });
  const editedCard = page
    .locator("#personal-research article", { hasText: "Structured math note" })
    .first();
  await editedCard.getByText("What carries the wave picture now?").waitFor({ timeout: 10_000 });
  assert.ok((await editedCard.innerText()).includes("v2"));
  assert.ok((await editedCard.locator(".katex").count()) >= 2);
  log("Personal research persists across reload and edits keep untouched math blocks intact");

  // -------------------------------------------------------------------------
  // 5. Screenshots across all three themes (formal + self workspaces).
  // -------------------------------------------------------------------------
  await page.goto(`${baseUrl}/observations/${IDS.light}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  await ws.getByText("Stage 2 revealed for Revision 1").waitFor({ timeout: 10_000 });
  for (const theme of ["Obsidian", "Pearl", "Sand"]) {
    await setTheme(page, theme);
    await scrollWorkspaceTop(page);
    await page.screenshot({
      path: path.join(shotDir, `observation-light-${theme.toLowerCase()}.png`),
    });
    await gotoSection(page, "stage-2");
    await page.screenshot({
      path: path.join(
        shotDir,
        `observation-light-stage2-${theme.toLowerCase()}.png`,
      ),
    });
    await scrollWorkspaceTop(page);
  }
  log("Formal Light workspace screenshots captured in Obsidian, Pearl and Sand");

  await page.goto(`${baseUrl}/observations/${IDS.selfLight}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
  for (const theme of ["Obsidian", "Pearl", "Sand"]) {
    await setTheme(page, theme);
    await scrollWorkspaceTop(page);
    await page.screenshot({
      path: path.join(shotDir, `self-observation-${theme.toLowerCase()}.png`),
    });
    await gotoSection(page, "mathematical");
    await page.screenshot({
      path: path.join(
        shotDir,
        `self-observation-math-${theme.toLowerCase()}.png`,
      ),
    });
    await scrollWorkspaceTop(page);
  }
  log("Self-Observation workspace screenshots captured in Obsidian, Pearl and Sand");

  // -------------------------------------------------------------------------
  // 6. Isolation, missing IDs, mobile layout, reduced motion.
  // -------------------------------------------------------------------------
  await page.goto(`${baseUrl}/observations/${IDS.missing}`, {
    waitUntil: "networkidle",
  });
  await waitState(page, "not-found");
  assert.ok((await page.locator("main:visible").innerText()).includes("Observation not found"));
  await page.goto(`${baseUrl}/observations/not-a-uuid`, {
    waitUntil: "networkidle",
  });
  await waitState(page, "not-found");
  log("Unknown and malformed observation URLs return safe not-found states with a route back to Playground");

  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Observation: Light"]').first().waitFor({ timeout: 15_000 });
  await page.locator("summary", { hasText: /Demo/ }).click();
  await page.getByRole("button", { name: /Rowan Diaz/ }).click();
  await page.waitForTimeout(700);
  await page.goto(`${baseUrl}/observations/${IDS.light}`, {
    waitUntil: "networkidle",
  });
  await waitState(page, "not-found");
  const forbiddenText = await page.locator("main:visible").innerText();
  assert.ok(forbiddenText.includes("Observation not found"));
  assert.ok(!forbiddenText.includes("Electromagnetic radiation"));
  log("Second workspace session cannot access the first workspace observation through a direct URL");
  await context.close();

  // Mobile 390px layout.
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const mobile = await mobileContext.newPage();
  watch(mobile, "mobile");
  await mobile.goto(`${baseUrl}/observations/${IDS.light}`, {
    waitUntil: "networkidle",
  });
  await waitReady(mobile);
  const mobileOverflow = await mobile.evaluate(() => {
    const root = document.querySelector('[data-testid="observation-workspace"]');
    return {
      doc: document.documentElement.scrollWidth - window.innerWidth,
      root: root ? root.scrollWidth - root.clientWidth : 0,
      sidebar: getComputedStyle(document.querySelector('aside[aria-label="Sidebar"]')).display,
    };
  });
  assert.ok(mobileOverflow.doc <= 1, `mobile document overflow ${mobileOverflow.doc}px`);
  assert.ok(mobileOverflow.root <= 1, `mobile workspace overflow ${mobileOverflow.root}px`);
  assert.equal(mobileOverflow.sidebar, "none");
  await mobile.screenshot({
    path: path.join(shotDir, "observation-light-mobile.png"),
  });
  // Native scroll and section navigation on mobile.
  const scrolled = await mobile.evaluate(() => {
    const root = document.querySelector('[data-testid="observation-workspace"]');
    if (!root) return false;
    root.scrollTop = 420;
    return root.scrollTop > 0;
  });
  assert.ok(scrolled, "workspace does not scroll natively on mobile");
  await mobile.getByRole("button", { name: "Open navigation" }).click();
  const mobileNav = mobile.getByRole("dialog");
  await mobileNav.waitFor();
  await mobileNav.getByRole("button", { name: "Sand theme" }).click();
  await mobile.waitForFunction(
    () => document.documentElement.dataset.theme === "sand",
    undefined,
    { timeout: 5_000 },
  );
  await mobile.keyboard.press("Escape");
  await mobileNav.waitFor({ state: "detached" });
  await mobile.evaluate(() => {
    const root = document.querySelector('[data-testid="observation-workspace"]');
    if (root) root.scrollTop = 0;
  });
  await mobile.waitForTimeout(420);
  await mobile.screenshot({
    path: path.join(shotDir, "observation-light-mobile-sand.png"),
  });
  log("390px workspace has no horizontal overflow, keeps native scrolling and switches theme from the mobile navigation sheet");
  await mobileContext.close();

  // Reduced motion.
  const reducedContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const reducedPage = await reducedContext.newPage();
  watch(reducedPage, "reduced-motion");
  await reducedPage.goto(`${baseUrl}/observations/${IDS.selfFourierPractice}`, {
    waitUntil: "networkidle",
  });
  await waitReady(reducedPage);
  const reduced = await reducedPage.evaluate(() => {
    const hero = document.querySelector(".motion-rise-enter");
    const reveal = document.querySelector(".scroll-reveal");
    return {
      media: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      animation: hero ? getComputedStyle(hero).animationName : null,
      revealTransition: reveal ? getComputedStyle(reveal).transitionDuration : null,
    };
  });
  assert.equal(reduced.media, true);
  assert.ok(
    reduced.animation === "none" || reduced.animation === undefined,
    `reduced motion animation ${reduced.animation}`,
  );
  assert.ok(
    Number.parseFloat(reduced.revealTransition ?? "1") <= 0.001,
    `reduced motion reveal transition ${reduced.revealTransition}`,
  );
  // Scroll reveals become visible without motion.
  await gotoSection(reducedPage, "sources");
  assert.ok(
    (await activeWorkspace(reducedPage).locator(".scroll-reveal.is-visible").count()) >= 1,
  );
  log("prefers-reduced-motion disables workspace motion while native scrolling and reveals remain functional");

  if (consoleErrors.length > 0) {
    console.error(consoleErrors.join("\n"));
    assert.fail(`Browser console/hydration errors: ${consoleErrors.length}`);
  }
  console.log(`\n${results.length} FE-04 browser checks passed.`);
} finally {
  await browser.close();
}
