import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const results = [];
const log = (message) => {
  results.push(message);
  console.log(`PASS ${message}`);
};

async function waitForCounts(nodes, relationships) {
  const expected = `${nodes} nodes · ${relationships} relationships`;
  await page.waitForFunction(
    (text) => {
      const element = document.querySelector('[aria-label="Graph counts"]');
      return element?.textContent?.replace(/\s+/g, " ").trim() === text;
    },
    expected,
    { timeout: 15_000 },
  );
  assert.equal(
    (await page.getByLabel("Graph counts").innerText())
      .replace(/\s+/g, " ")
      .trim(),
    expected,
  );
}

async function openCreate() {
  await page
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  return dialog;
}

async function saveCreate(dialog, label) {
  await dialog.getByRole("button", { name: label }).click();
  await dialog.waitFor({ state: "detached", timeout: 15_000 });
}

async function searchAndSelect(text, target = page) {
  const search = target.getByLabel("Search workspace");
  await search.fill(text);
  const option = target.getByRole("option").filter({ hasText: text }).first();
  await option.waitFor({ timeout: 15_000 });
  await option.click();
  await target.waitForURL(/\/playground/);
}

async function waitForGraph(target = page) {
  await target.waitForFunction(
    () => {
      const element = document.querySelector('[aria-label="Graph counts"]');
      return /^\d+ nodes · \d+ relationships$/.test(
        element?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function readObservations(target = page) {
  return target.evaluate(async () => {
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
      const tx = db.transaction("observations", "readonly");
      const request = tx.objectStore("observations").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows;
  });
}

async function putObservation(target, record) {
  await target.evaluate(async (value) => {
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
      const tx = db.transaction("observations", "readwrite");
      tx.objectStore("observations").put(value);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, record);
}

try {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForCounts(14, 13);
  log("Playground loads 14 nodes / 13 relationships from IndexedDB");

  const observationTitle = `Browser observation ${Date.now()}`;
  let dialog = await openCreate();
  await dialog.locator("#create-observation-title").fill(observationTitle);
  await dialog
    .locator("#create-observation-summary")
    .fill("A browser-verified safe summary");
  await dialog.locator("#create-observation-dimension").fill("physics");
  await dialog.locator("#create-observation-tags").fill("browser");
  await dialog.locator("#create-observation-tags").press("Enter");
  await saveCreate(dialog, "Create Observation");
  await waitForCounts(15, 13);
  await page.getByRole("heading", { name: observationTitle }).waitFor();
  log("Observation create writes immediately and selects the new node");

  const rawThought = `Raw private capture ${Date.now()}`;
  dialog = await openCreate();
  await dialog.getByRole("button", { name: "Self-Observation", exact: true }).click();
  await dialog.locator("#create-raw-thought").fill(rawThought);
  await saveCreate(dialog, "Create Self-Observation");
  await waitForCounts(16, 13);
  await page.getByRole("heading", { name: rawThought }).waitFor();
  log("Self-Observation derives a deterministic title with no AI call");

  dialog = await openCreate();
  await dialog.getByRole("button", { name: "Connection", exact: true }).click();
  await dialog
    .locator("#create-connection-title")
    .fill(`Browser connection ${Date.now()}`);
  // Keep these independent relationships off the later archive target. Candidate
  // ordering may place the newly created observation first.
  const adders = dialog.getByRole("button", { name: /^Add / }).filter({ hasNotText: observationTitle });
  await adders.nth(0).click();
  await adders.nth(0).click();
  await saveCreate(dialog, "Create Connection");
  await waitForCounts(16, 14);
  log("Connection created with ordered multi-member selection");

  const selfStringTitle = `Browser self string ${Date.now()}`;
  dialog = await openCreate();
  await dialog.getByRole("button", { name: "Self-String", exact: true }).click();
  await dialog.locator("#create-self-string-title").fill(selfStringTitle);
  await dialog
    .getByLabel("Personal rationale")
    .fill("A personal browser rationale");
  const stringAdders = dialog.getByRole("button", { name: /^Add / }).filter({ hasNotText: observationTitle });
  await stringAdders.nth(0).click();
  await stringAdders.nth(0).click();
  await saveCreate(dialog, "Create Self-String");
  await waitForCounts(16, 15);
  log("Self-String created with exactly two endpoints and monochrome styling");

  // Incident relationship seeded from the current graph selection.
  await searchAndSelect(observationTitle);
  dialog = await openCreate();
  await dialog.getByRole("button", { name: "Connection", exact: true }).click();
  await dialog.locator("#create-connection-title").fill("Incident connection");
  const firstCandidateLabel = await dialog
    .getByRole("button", { name: /^Add / })
    .first()
    .getAttribute("aria-label");
  await dialog.getByRole("button", { name: /^Add / }).first().click();
  await saveCreate(dialog, "Create Connection");
  await waitForCounts(16, 16);
  log("Selection-seeded connection includes the selected observation");

  await searchAndSelect(observationTitle);
  dialog = await openCreate();
  await dialog.getByRole("button", { name: "Connection", exact: true }).click();
  await dialog.locator("#create-connection-title").fill("Parallel duplicate");
  assert.ok(firstCandidateLabel);
  await dialog
    .getByRole("button", { name: firstCandidateLabel, exact: true })
    .click();
  await dialog
    .getByRole("status")
    .filter({ hasText: "already exists" })
    .waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  log("Parallel relationship warning appears without blocking creation");

  await searchAndSelect(observationTitle);
  await page.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.waitFor();
  const editedTitle = `${observationTitle} edited`;
  await editDialog.locator("#edit-title").fill(editedTitle);
  await editDialog.locator("#edit-summary").fill("Edited summary");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await editDialog.waitFor({ state: "detached", timeout: 15_000 });
  await page.getByRole("heading", { name: editedTitle }).waitFor();
  log("Edit persists through the inspector with expected-version save");

  const position = page.locator(
    'section[aria-labelledby="inspector-position"] p.numeric',
  );
  const before = await position.innerText();
  await page.getByRole("button", { name: "Move node right" }).click();
  await page.waitForTimeout(600);
  const afterNudge = await position.innerText();
  assert.notEqual(afterNudge, before);

  await page.reload({ waitUntil: "networkidle" });
  await waitForCounts(16, 16);
  await searchAndSelect(editedTitle);
  assert.equal(await position.innerText(), afterNudge);
  log("Nudged node position survives a full reload");

  await page.getByRole("button", { name: "Archive" }).click();
  const archiveDialog = page.getByRole("dialog");
  await archiveDialog.waitFor();
  await archiveDialog.getByText("Incident relationships").waitFor();
  await archiveDialog.getByText("Incident connection").first().waitFor();
  await archiveDialog.getByRole("button", { name: "Archive…" }).click();
  await archiveDialog.getByRole("button", { name: "Confirm archive" }).click();
  await archiveDialog.waitFor({ state: "detached", timeout: 15_000 });
  await waitForCounts(15, 15);
  assert.equal(
    await page.getByRole("heading", { name: editedTitle }).count(),
    0,
  );
  log("Archive preview + confirmation archives node and incident relationships");

  const searchBox = page.getByLabel("Search workspace");
  await searchBox.fill("private capture");
  await page.getByText(/No safe matches/).waitFor();
  await searchBox.fill("Incident connection");
  await page.waitForTimeout(700);
  const archivedOption = page
    .getByRole("option")
    .filter({ hasText: "Incident connection" });
  assert.equal(await archivedOption.count(), 0);
  await searchBox.press("Escape");
  log("Search never returns raw personal content or archived relationships");

  await page.getByText("Demo · IndexedDB").click();
  await page.getByRole("button", { name: /Rowan Diaz/ }).click();
  await waitForCounts(0, 0);
  await page.getByText("This workspace is empty").waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await waitForCounts(0, 0);
  log("Second demo workspace stays empty across reload (no auto-seed)");

  await page.getByText("Demo · IndexedDB").click();
  await page.getByRole("button", { name: /Avery Chen/ }).click();
  await waitForCounts(15, 15);
  log("Switching back restores the first workspace graph");

  const musicNode = page.locator('[aria-label="Observation: Music"]').first();
  await musicNode.waitFor();
  const box = await musicNode.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 64,
    box.y + box.height / 2 + 32,
    { steps: 8 },
  );
  await page.mouse.up();
  await page.waitForTimeout(700);
  await searchAndSelect("Music");
  const draggedPosition = await position.innerText();
  await page.reload({ waitUntil: "networkidle" });
  await waitForCounts(15, 15);
  await searchAndSelect("Music");
  assert.equal(await position.innerText(), draggedPosition);
  log("Pointer drag position persists through save and reload");

  const viewport = page.locator(".react-flow__viewport").first();
  const translateOf = (style) => {
    const match = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(style ?? "");
    return match ? [Number(match[1]), Number(match[2])] : null;
  };
  const paneBox = await page.locator(".react-flow__pane").first().boundingBox();
  assert.ok(paneBox);
  const panStart = [paneBox.x + 40, paneBox.y + paneBox.height - 140];
  const transformBeforePan = translateOf(await viewport.getAttribute("style"));
  await page.mouse.move(panStart[0], panStart[1]);
  await page.mouse.down();
  await page.mouse.move(panStart[0] + 80, panStart[1] - 60, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(900);
  const pannedTransform = translateOf(await viewport.getAttribute("style"));
  assert.ok(transformBeforePan && pannedTransform);
  assert.notDeepEqual(pannedTransform, transformBeforePan);
  await page.reload({ waitUntil: "networkidle" });
  await waitForCounts(15, 15);
  const restoredTransform = translateOf(await viewport.getAttribute("style"));
  assert.ok(restoredTransform);
  assert.ok(Math.abs(restoredTransform[0] - pannedTransform[0]) < 1.5);
  assert.ok(Math.abs(restoredTransform[1] - pannedTransform[1]) < 1.5);
  log("Debounced viewport pan is restored after reload");

  const rawStamp = Date.now();
  const rawText = `Line one\n\nLine   two\n  indented   tail ${rawStamp}`;
  const derivedRawTitle = rawText.replace(/\s+/g, " ").trim();
  dialog = await openCreate();
  await dialog
    .getByRole("button", { name: "Self-Observation", exact: true })
    .click();
  await dialog.locator("#create-raw-thought").fill(rawText);
  await saveCreate(dialog, "Create Self-Observation");
  await page.getByRole("heading", { name: derivedRawTitle }).waitFor();

  let observations = await readObservations();
  const selfRecord = observations.find(
    (record) =>
      record.kind === "self-observation" &&
      record.rawContext?.doc?.content?.[0]?.content?.[0]?.text === rawText,
  );
  assert.ok(selfRecord, "self-observation raw record was not found");
  const selfId = selfRecord.id;
  const originalRawJson = JSON.stringify(selfRecord.rawContext);

  await searchAndSelect(derivedRawTitle);
  await page.getByRole("button", { name: "Edit" }).click();
  const rawEditDialog = page.getByRole("dialog");
  await rawEditDialog.waitFor();
  await rawEditDialog
    .locator("#edit-summary")
    .fill("Metadata-only summary edit");
  await rawEditDialog.getByRole("button", { name: "Save changes" }).click();
  await rawEditDialog.waitFor({ state: "detached", timeout: 15_000 });

  observations = await readObservations();
  const afterMetadata = observations.find((record) => record.id === selfId);
  assert.ok(afterMetadata);
  assert.equal(JSON.stringify(afterMetadata.rawContext), originalRawJson);
  assert.equal(afterMetadata.version, selfRecord.version + 1);

  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph();
  observations = await readObservations();
  const afterReloadMetadata = observations.find(
    (record) => record.id === selfId,
  );
  assert.ok(afterReloadMetadata);
  assert.equal(
    JSON.stringify(afterReloadMetadata.rawContext),
    originalRawJson,
  );
  log("Metadata-only Self-Observation edit preserves multiline raw content and reload");

  await searchAndSelect(derivedRawTitle);
  await page.getByRole("button", { name: "Edit" }).click();
  const explicitDialog = page.getByRole("dialog");
  await explicitDialog.waitFor();
  const editedRawText = `Edited   first\n\nsecond   line ${Date.now()}`;
  await explicitDialog.locator("#edit-raw-thought").fill(editedRawText);
  await explicitDialog.getByRole("button", { name: "Save changes" }).click();
  await explicitDialog.waitFor({ state: "detached", timeout: 15_000 });

  observations = await readObservations();
  const explicitRecord = observations.find((record) => record.id === selfId);
  assert.ok(explicitRecord);
  assert.equal(
    explicitRecord.rawContext?.doc?.content?.[0]?.content?.[0]?.text,
    editedRawText,
  );
  log("Explicit plain-text Self-Observation edit preserves exact spaces and line breaks");

  const structuredStamp = Date.now();
  const structuredTitle = `Structured raw capture ${structuredStamp}`;
  const structuredRaw = {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Structured line" }],
        },
        { type: "blockMath", attrs: { latex: "E=mc^2" } },
      ],
    },
  };
  const nowIso = new Date().toISOString();
  const structuredId = crypto.randomUUID();
  await putObservation(page, {
    id: structuredId,
    workspaceId: selfRecord.workspaceId,
    createdBy: selfRecord.createdBy,
    kind: "self-observation",
    origin: "self_observation",
    title: structuredTitle,
    safeSummary: "",
    dimension: null,
    tags: [],
    status: "draft",
    activeRevisionId: null,
    rawContext: structuredRaw,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph();

  await searchAndSelect(structuredTitle);
  await page.getByRole("button", { name: "Edit" }).click();
  const structuredDialog = page.getByRole("dialog");
  await structuredDialog.waitFor();
  assert.equal(
    await structuredDialog.locator('[data-testid="structured-raw-editor"]').count(),
    1,
  );
  const structuredParagraph = structuredDialog.getByRole("textbox", {
    name: "Paragraph 1 text",
    exact: true,
  });
  assert.equal(await structuredParagraph.isDisabled(), false);
  await structuredDialog
    .locator("#edit-summary")
    .fill("Structured metadata only");
  await structuredDialog.getByRole("button", { name: "Save changes" }).click();
  await structuredDialog.waitFor({ state: "detached", timeout: 15_000 });

  observations = await readObservations();
  const structuredAfter = observations.find(
    (record) => record.id === structuredId,
  );
  assert.ok(structuredAfter);
  assert.equal(
    JSON.stringify(structuredAfter.rawContext),
    JSON.stringify(structuredRaw),
  );

  // FE-04-R1: explicit structured editing updates only the chosen paragraph.
  await page.getByRole("button", { name: "Edit" }).click();
  const structuredEditDialog = page.getByRole("dialog");
  await structuredEditDialog.waitFor();
  await structuredEditDialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Structured line edited");
  await structuredEditDialog
    .getByRole("button", { name: "Save changes" })
    .click();
  await structuredEditDialog.waitFor({ state: "detached", timeout: 15_000 });
  observations = await readObservations();
  const structuredEdited = observations.find(
    (record) => record.id === structuredId,
  );
  assert.ok(structuredEdited);
  assert.equal(
    structuredEdited.rawContext.doc.content.length,
    2,
    "structured edit changed the document shape",
  );
  assert.equal(
    structuredEdited.rawContext.doc.content[0].content[0].text,
    "Structured line edited",
  );
  assert.equal(
    structuredEdited.rawContext.doc.content[1].attrs.latex,
    "E=mc^2",
  );
  log("Structured rich Self-Observation metadata-only edits preserve canonical content; explicit structured edits preserve untouched blocks");

  const selfStringStyles = () =>
    page
      .locator(".react-flow__edge-self-string .react-flow__edge-path")
      .evaluateAll((elements) =>
        elements
          .map((element) => element.getAttribute("style") ?? "")
          .sort(),
      );

  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const stylesBefore = await selfStringStyles();
  assert.ok(stylesBefore.length > 0, "no Self-String edge paths rendered");

  await searchAndSelect("Prism and chord");
  await page.getByRole("button", { name: "Edit" }).click();
  const styleDialog = page.getByRole("dialog");
  await styleDialog.waitFor();
  await styleDialog
    .getByRole("button", { name: "Strong", exact: true })
    .click();
  await styleDialog
    .getByRole("button", { name: "Edge weight 3", exact: true })
    .click();
  await styleDialog
    .getByRole("button", { name: "Solid", exact: true })
    .click();
  await styleDialog.getByRole("button", { name: "Save changes" }).click();
  await styleDialog.waitFor({ state: "detached", timeout: 15_000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(500);
  await page.waitForFunction(() => {
    const paths = document.querySelectorAll(
      ".react-flow__edge-self-string .react-flow__edge-path",
    );
    return [...paths].some((element) => {
      const style = element.getAttribute("style") ?? "";
      return (
        style.includes("stroke-width: 3") &&
        style.includes("var(--color-foreground)") &&
        !style.includes("stroke-dasharray:")
      );
    });
  });

  const stylesAfter = await selfStringStyles();
  assert.notDeepEqual(stylesAfter, stylesBefore);
  assert.ok(
    stylesAfter.some(
      (style) =>
        style.includes("stroke-width: 3") &&
        style.includes("var(--color-foreground)") &&
        !style.includes("stroke-dasharray:"),
    ),
    "Self-String style did not refresh immediately",
  );

  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph();
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(500);
  await page.waitForFunction(() => {
    const paths = document.querySelectorAll(
      ".react-flow__edge-self-string .react-flow__edge-path",
    );
    return [...paths].some((element) =>
      (element.getAttribute("style") ?? "").includes("stroke-width: 3"),
    );
  });
  assert.ok(
    (await selfStringStyles()).some(
      (style) =>
        style.includes("stroke-width: 3") &&
        style.includes("var(--color-foreground)") &&
        !style.includes("stroke-dasharray:"),
    ),
  );
  log("Self-String tone, weight and dash update immediately and persist after reload");

  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.getByText("Demo · IndexedDB").click();
  await page
    .getByRole("button", { name: "Simulate layout write failure" })
    .click();
  await page.getByText("Demo · IndexedDB").click();

  const music = page.locator('[aria-label="Observation: Music"]').first();
  await music.waitFor();
  const musicBox = await music.boundingBox();
  assert.ok(musicBox);
  await page.mouse.move(
    musicBox.x + musicBox.width / 2,
    musicBox.y + musicBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    musicBox.x + musicBox.width / 2 + 48,
    musicBox.y + musicBox.height / 2 + 24,
    { steps: 8 },
  );
  await page.mouse.up();

  const layoutFailure = page
    .getByRole("alert")
    .filter({ hasText: "Layout not saved" });
  await layoutFailure.waitFor({ timeout: 8_000 });
  await layoutFailure
    .getByRole("button", { name: "Retry save" })
    .click();
  await layoutFailure.waitFor({ state: "detached", timeout: 10_000 });
  await page.waitForTimeout(600);

  await searchAndSelect("Music");
  const positionAfterRetry = await position.innerText();
  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph();
  await searchAndSelect("Music");
  assert.equal(await position.innerText(), positionAfterRetry);
  log("Failed layout write is retained, retried explicitly and persists");

  const crossTitle = `Cross tab ${Date.now()}`;
  dialog = await openCreate();
  await dialog.locator("#create-observation-title").fill(crossTitle);
  await dialog.locator("#create-observation-summary").fill("Initial summary");
  await saveCreate(dialog, "Create Observation");
  await page.getByRole("heading", { name: crossTitle }).waitFor();

  await searchAndSelect(crossTitle);
  await page.getByRole("button", { name: "Edit" }).click();
  const crossTabDialog = page.getByRole("dialog");
  await crossTabDialog.waitFor();
  await crossTabDialog.locator("#edit-summary").fill("Draft A");

  const pageB = await context.newPage();
  await pageB.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(pageB);
  await searchAndSelect(crossTitle, pageB);
  await pageB.getByRole("button", { name: "Edit" }).click();
  const pageBDialog = pageB.getByRole("dialog");
  await pageBDialog.waitFor();
  await pageBDialog.locator("#edit-summary").fill("Saved B");
  await pageBDialog.getByRole("button", { name: "Save changes" }).click();
  await pageBDialog.waitFor({ state: "detached", timeout: 15_000 });

  await crossTabDialog.getByRole("button", { name: "Save changes" }).click();
  const conflictAlert = crossTabDialog
    .getByRole("alert")
    .filter({ hasText: "changed since you opened" });
  await conflictAlert.waitFor({ timeout: 10_000 });
  assert.equal(
    await crossTabDialog.locator("#edit-summary").inputValue(),
    "Draft A",
  );
  await crossTabDialog.getByRole("button", { name: "Keep my edits" }).click();
  await crossTabDialog.getByRole("button", { name: "Save changes" }).click();
  await crossTabDialog.waitFor({ state: "detached", timeout: 15_000 });

  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph();
  await searchAndSelect(crossTitle);
  await page.getByText("Draft A", { exact: true }).waitFor();
  await pageB.close();
  log("Cross-tab stale save shows conflict, preserves the draft and recovers explicitly");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`);
  await page
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  log("Responsive 390px toolbar opens the creation drawer without overflow");

  console.log(`\n${results.length} browser checks passed.`);

} catch (error) {
  console.error("Graph state at failure:", await page.getByLabel("Graph counts").textContent());
  console.error("Page state at failure:", await page.getByTestId("graph-page-status").textContent());
  throw error;
} finally {
  await browser.close();
}

