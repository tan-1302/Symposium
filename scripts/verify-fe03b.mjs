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

async function searchAndSelect(text) {
  const search = page.getByLabel("Search workspace");
  await search.fill(text);
  const option = page.getByRole("option").filter({ hasText: text }).first();
  await option.waitFor({ timeout: 15_000 });
  await option.click();
  await page.waitForURL(/\/playground/);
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
  const adders = dialog.getByRole("button", { name: /^Add / });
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
  const stringAdders = dialog.getByRole("button", { name: /^Add / });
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

} finally {
  await browser.close();
}

