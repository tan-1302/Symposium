import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-04-r1");
fs.mkdirSync(shotDir, { recursive: true });

const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  userA: "11111111-1111-4111-8111-111111111111",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  selfLight: "10000000-0000-4000-8000-000000000011",
  structuredSelf: "77777777-7777-4777-8777-777777777772",
  nestedEntry: "77777777-7777-4777-8777-777777777771",
};
const STAGE2_CANARY = "STAGE2_CANARY_DO_NOT_LEAK";
const POST_SOURCE_CANARY = "POST_REVEAL_SOURCE_CANARY";
const RAW_CANARY = "RAW_PRIVATE_CONTENT_CANARY";
const UNSUPPORTED_ENTRY = "77777777-7777-4777-8777-777777777773";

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
  page.on("dialog", (dialog) => void dialog.accept());
}

function ws(page) {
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

async function openWorkspace(page, id) {
  await page.goto(`${baseUrl}/observations/${id}`, {
    waitUntil: "networkidle",
  });
  await waitReady(page);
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

async function deleteStoreKey(page, storeName, key) {
  await page.evaluate(
    async ({ store, id }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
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

async function createEntry(page, buttonName, title, body, saveName) {
  await ws(page).getByRole("button", { name: buttonName }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill(title);
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill(body);
  await dialog.getByRole("button", { name: saveName }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  await ws(page).locator("article", { hasText: title }).first().waitFor({ timeout: 12_000 });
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

async function statusOf(dialog) {
  return dialog.getByTestId("research-autosave-status").getAttribute("data-status");
}

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: baseUrl,
  });
  const page = await context.newPage();
  watch(page, "desktop");

  // -----------------------------------------------------------------------
  // 1. Nested document integrity (exact Codex destructive-editing probe).
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.light);
  const nestedDoc = {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Quote one", marks: [{ type: "bold" }] },
              ],
            },
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Quote two", marks: [{ type: "italic" }] },
              ],
            },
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
                  content: [{ type: "text", text: "Item one" }],
                },
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "Item two " },
                    { type: "inlineMath", attrs: { latex: "E = mc^2" } },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Header one" }],
                    },
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Header two" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Cell one" }],
                    },
                    {
                      type: "paragraph",
                      content: [
                        {
                          type: "text",
                          text: "Cell two",
                          marks: [
                            { type: "link", attrs: { href: "https://example.org/cell" } },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          attrs: { language: "ts" },
          content: [
            { type: "text", text: "const ", marks: [{ type: "bold" }] },
            { type: "text", text: "preserved = true;" },
          ],
        },
      ],
    },
  };
  await putStore(page, "researchEntries", {
    id: IDS.nestedEntry,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    entityType: "observation",
    entityId: IDS.light,
    entityRef: { type: "observation", id: IDS.light },
    type: "investigation",
    content: nestedDoc,
    title: "Nested integrity",
    version: 1,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
  });
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  const nestedCard = ws(page).locator("article", { hasText: "Nested integrity" }).first();
  await nestedCard.waitFor({ timeout: 10_000 });
  await nestedCard.getByRole("button", { name: /Edit Nested integrity/ }).click();
  let dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const labels = await dialog
    .locator("textarea")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
  assert.ok(labels.includes("Quotation 1 paragraph 1 text"));
  assert.ok(labels.includes("Quotation 1 paragraph 2 text"));
  assert.ok(labels.includes("Bullet list 2 item 1 paragraph 1 text"));
  assert.ok(labels.includes("Bullet list 2 item 1 paragraph 2 text"));
  assert.ok(labels.includes("Table 3 cell 1,1 paragraph 2 text"));
  assert.ok(labels.includes("Table 3 cell 1,2 paragraph 2 text"));
  await dialog
    .getByRole("textbox", { name: "Quotation 1 paragraph 2 text", exact: true })
    .fill("Quote two edited");
  await dialog
    .getByRole("textbox", { name: "Bullet list 2 item 1 paragraph 1 text", exact: true })
    .fill("Item one edited");
  await dialog
    .getByRole("textbox", { name: "Table 3 cell 1,2 paragraph 2 text", exact: true })
    .fill("Cell two edited");
  assert.ok(
    (await dialog.innerText()).includes("This code block contains marks"),
    "marked code block should be protected read-only",
  );
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  await page.waitForTimeout(400);

  const nestedStored = (await readStore(page, "researchEntries")).find(
    (record) => record.id === IDS.nestedEntry,
  );
  assert.ok(nestedStored);
  const storedBlocks = nestedStored.content.doc.content;
  assert.equal(storedBlocks[0].content[0].content[0].text, "Quote one");
  assert.equal(storedBlocks[0].content[0].content[0].marks[0].type, "bold");
  assert.equal(storedBlocks[0].content[1].content[0].text, "Quote two edited");
  assert.equal(storedBlocks[0].content[1].content[0].marks[0].type, "italic");
  assert.equal(storedBlocks[1].content[0].content[0].content[0].text, "Item one edited");
  assert.equal(storedBlocks[1].content[0].content[1].content[0].text, "Item two ");
  assert.equal(storedBlocks[1].content[0].content[1].content[1].attrs.latex, "E = mc^2");
  assert.equal(storedBlocks[2].content[0].content[0].content[1].content[0].text, "Header two");
  assert.equal(storedBlocks[2].content[0].content[1].content[1].content[0].text, "Cell two edited");
  assert.equal(
    storedBlocks[2].content[0].content[1].content[1].content[0].marks[0].attrs.href,
    "https://example.org/cell",
  );
  assert.equal(storedBlocks[3].content[0].marks[0].type, "bold");
  assert.equal(storedBlocks[3].content[1].text, "preserved = true;");
  log("Nested paragraph editing updates only the intended quotation/list/table paragraph and preserves sibling paragraphs, marks, links, LaTeX and marked code blocks");

  // -----------------------------------------------------------------------
  // 2. Safe link editing and removal.
  // -----------------------------------------------------------------------
  await createEntry(
    page,
    "New investigation",
    "Link editing note",
    "Reference resource",
    "Save investigation",
  );
  const linkCard = ws(page).locator("article", { hasText: "Link editing note" }).first();
  await linkCard.getByRole("button", { name: /Edit Link editing note/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Bold text segment" }).click();
  await dialog.getByRole("button", { name: "Add link to text segment" }).click();
  await dialog.getByRole("textbox", { name: "Link URL" }).fill("javascript:alert(1)");
  await dialog.getByRole("button", { name: "Apply link" }).click();
  assert.ok((await dialog.getByRole("alert").innerText()).includes("safe http"));
  await dialog.getByRole("textbox", { name: "Link URL" }).fill("https://example.org/ref");
  await dialog.getByRole("button", { name: "Apply link" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  const linkedCard = ws(page).locator("article", { hasText: "Link editing note" }).first();
  await linkedCard.locator('a[href="https://example.org/ref"]').waitFor({ timeout: 10_000 });
  assert.ok((await linkedCard.locator("strong").count()) >= 1);
  await linkedCard.getByRole("button", { name: /Edit Link editing note/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Edit link on text segment" }).click();
  await dialog.getByRole("textbox", { name: "Link URL" }).fill("mailto:research@example.org");
  await dialog.getByRole("button", { name: "Apply link" }).click();
  await dialog.getByRole("button", { name: "Edit link on text segment" }).click();
  await dialog.getByRole("button", { name: "Remove link" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  const unlinkedCard = ws(page).locator("article", { hasText: "Link editing note" }).first();
  await page.waitForTimeout(300);
  assert.equal(await unlinkedCard.locator("a").count(), 0);
  assert.ok((await unlinkedCard.locator("strong").count()) >= 1);
  const linkStored = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Link editing note",
  );
  const linkMarks = JSON.stringify(linkStored.content);
  assert.ok(!linkMarks.includes('"link"'));
  assert.ok(linkMarks.includes('"bold"'));
  assert.ok(!linkMarks.includes("javascript:"));
  log("Safe link creation, editing and removal preserve other marks and reject unsafe protocols");

  // -----------------------------------------------------------------------
  // 3. Stale draft conflict restoration, legacy drafts and two-tab editing.
  // -----------------------------------------------------------------------
  await createEntry(
    page,
    "New investigation",
    "Stale draft target",
    "Base content",
    "Save investigation",
  );
  let targetRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Stale draft target",
  );
  assert.ok(targetRecord);
  const targetId = targetRecord.id;

  await ws(page)
    .locator("article", { hasText: "Stale draft target" })
    .first()
    .getByRole("button", { name: /Edit Stale draft target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Stale local draft version");
  await page.waitForTimeout(500);
  const drafts = await draftFiles(page);
  const targetDraft = drafts.find((item) => item.key.includes(targetId));
  assert.ok(targetDraft);
  assert.equal(targetDraft.value.baseVersion, 1);
  assert.equal(targetDraft.value.schemaVersion, 3);
  assert.ok(targetDraft.value.draftId);
  // Close while keeping the draft locally so tab one's autosave cannot race the
  // second-tab save used to reproduce the stale-draft restoration probe.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByRole("alertdialog").getByRole("button", { name: "Keep draft & close" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.ok((await draftFiles(page)).some((item) => item.key.includes(targetId)));

  // Another client/session saves a newer version while the draft is stored.
  await page.evaluate(async (id) => {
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
    const target = rows.find((record) => record.id === id);
    target.version += 1;
    target.content = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Newer saved version from tab two" }] },
        ],
      },
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readwrite");
      tx.objectStore("researchEntries").put(target);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, targetId);

  // Reload tab one while draft is stale; restoration must surface a conflict.
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  await ws(page)
    .locator("article", { hasText: "Stale draft target" })
    .first()
    .getByRole("button", { name: /Edit Stale draft target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByTestId("restored-draft-conflict").waitFor({ timeout: 10_000 });
  const conflictText = await dialog.getByTestId("restored-draft-conflict").innerText();
  assert.ok(conflictText.includes("v1"));
  assert.ok(conflictText.includes("v2"));
  assert.equal(await dialog.getByRole("button", { name: "Save changes" }).isDisabled(), true);
  assert.equal(await statusOf(dialog), "conflict");
  await page.waitForTimeout(1900);
  targetRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.id === targetId,
  );
  assert.equal(targetRecord.version, 2);
  assert.ok(
    JSON.stringify(targetRecord.content).includes("Newer saved version from tab two"),
  );
  assert.ok(!JSON.stringify(targetRecord.content).includes("Stale local draft version"));

  // Save draft as a separate entry leaves newer version untouched.
  await dialog.getByRole("button", { name: "Save draft as new entry" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  await page.waitForTimeout(400);
  const staleEntries = (await readStore(page, "researchEntries")).filter(
    (record) => record.title === "Stale draft target",
  );
  assert.equal(staleEntries.length, 2);
  assert.ok(staleEntries.some((record) => record.id === targetId && record.version === 2));
  assert.ok(
    staleEntries.some(
      (record) =>
        record.id !== targetId &&
        JSON.stringify(record.content).includes("Stale local draft version"),
    ),
  );
  log("Restored stale draft detects base-version mismatch, blocks autosave overwrite, and supports saving as a separate entry");

  // Keep-draft-on-latest explicit resolution.
  await createEntry(
    page,
    "New investigation",
    "Stale keep target",
    "Keep base",
    "Save investigation",
  );
  let keepRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Stale keep target",
  );
  const keepId = keepRecord.id;
  await ws(page)
    .locator("article", { hasText: "Stale keep target" })
    .first()
    .getByRole("button", { name: /Edit Stale keep target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Keep local draft on latest");
  await page.waitForTimeout(500);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByRole("alertdialog").getByRole("button", { name: "Keep draft & close" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.evaluate(async (id) => {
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
    const target = rows.find((record) => record.id === id);
    target.version += 1;
    target.content = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Latest external keep" }] },
        ],
      },
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readwrite");
      tx.objectStore("researchEntries").put(target);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, keepId);
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  await ws(page)
    .locator("article", { hasText: "Stale keep target" })
    .first()
    .getByRole("button", { name: /Edit Stale keep target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByTestId("restored-draft-conflict").waitFor();
  await dialog.getByRole("button", { name: "Keep my draft on latest" }).click();
  assert.equal(await dialog.getByRole("button", { name: "Save changes" }).isDisabled(), false);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  keepRecord = (await readStore(page, "researchEntries")).find((record) => record.id === keepId);
  assert.equal(keepRecord.version, 3);
  assert.ok(JSON.stringify(keepRecord.content).includes("Keep local draft on latest"));
  log("Keep-my-draft-on-latest requires explicit resolution before overwriting newer content");

  // Live two-tab editing: tab two saves before tab one's stale save.
  await createEntry(
    page,
    "New investigation",
    "Live two tab target",
    "Shared base",
    "Save investigation",
  );
  const liveRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Live two tab target",
  );
  const liveId = liveRecord.id;
  const tabTwo = await context.newPage();
  watch(tabTwo, "live-tab-two");
  await openWorkspace(tabTwo, IDS.light);
  await ws(tabTwo)
    .locator("article", { hasText: "Live two tab target" })
    .first()
    .getByRole("button", { name: /Edit Live two tab target/ })
    .click();
  const tabTwoDialog = tabTwo.getByRole("dialog");
  await tabTwoDialog.waitFor();
  await ws(page)
    .locator("article", { hasText: "Live two tab target" })
    .first()
    .getByRole("button", { name: /Edit Live two tab target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Tab one local edit");
  await tabTwoDialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Tab two saved newer");
  await tabTwoDialog.getByRole("button", { name: "Save changes" }).click();
  await tabTwoDialog.waitFor({ state: "detached", timeout: 12_000 });
  await tabTwo.close();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.getByRole("alert", { name: "Research entry conflict" }).waitFor({ timeout: 10_000 });
  let liveStored = (await readStore(page, "researchEntries")).find((record) => record.id === liveId);
  assert.equal(liveStored.version, 2);
  assert.ok(JSON.stringify(liveStored.content).includes("Tab two saved newer"));
  assert.ok(!JSON.stringify(liveStored.content).includes("Tab one local edit"));
  await dialog.getByRole("button", { name: "Keep my edits" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  liveStored = (await readStore(page, "researchEntries")).find((record) => record.id === liveId);
  assert.equal(liveStored.version, 3);
  assert.ok(JSON.stringify(liveStored.content).includes("Tab one local edit"));
  log("Live two-tab editing detects the newer saved version without overwriting and resolves explicitly");

  // Legacy v1 draft without base version is treated as a conflict, never silently applied.
  await page.evaluate(
    async ({ key, title }) => {
      const legacy = {
        schemaVersion: 1,
        title,
        type: "investigation",
        blocks: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Legacy stale draft content" }],
          },
        ],
        savedAt: "2026-12-17T10:00:00.000Z",
      };
      window.localStorage.setItem(key, JSON.stringify(legacy));
    },
    {
      key: `symposium.research.draft.v1:${IDS.workspaceA}:${IDS.userA}:observation:${IDS.light}:edit:${keepId}`,
      title: "Stale keep target",
    },
  );
  await ws(page)
    .locator("article", { hasText: "Stale keep target" })
    .first()
    .getByRole("button", { name: /Edit Stale keep target/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByTestId("restored-draft-conflict").waitFor();
  assert.ok((await dialog.getByTestId("restored-draft-conflict").innerText()).includes("legacy local draft"));
  await dialog.getByRole("button", { name: "Discard draft and load current" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  keepRecord = (await readStore(page, "researchEntries")).find((record) => record.id === keepId);
  assert.equal(keepRecord.version, 3);
  assert.ok(JSON.stringify(keepRecord.content).includes("Keep local draft on latest"));
  const legacyDrafts = (await draftFiles(page)).filter((item) => item.key.includes(keepId));
  assert.equal(legacyDrafts.length, 0);
  log("Legacy drafts without a recorded base version require explicit conflict resolution and are never applied silently");

  // -----------------------------------------------------------------------
  // 4. Structured Self-Observation editing preserves untouched structures.
  // -----------------------------------------------------------------------
  const structuredRaw = {
    schemaVersion: 1,
    doc: {
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Raw quote one" }] },
            { type: "paragraph", content: [{ type: "text", text: "Raw quote two" }] },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 1 },
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Raw item one" }] },
                { type: "paragraph", content: [{ type: "text", text: "Raw item two" }] },
              ],
            },
          ],
        },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "Raw cell one" }] },
                    { type: "paragraph", content: [{ type: "text", text: "Raw cell two" }] },
                  ],
                },
              ],
            },
          ],
        },
        { type: "blockMath", attrs: { latex: "\\frac{d}{dx}x^2=2x" } },
      ],
    },
  };
  await putStore(page, "observations", {
    id: IDS.structuredSelf,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    kind: "self-observation",
    origin: "self_observation",
    title: "Structured raw self note",
    safeSummary: "Private context",
    dimension: "mathematics",
    tags: [],
    status: "draft",
    activeRevisionId: null,
    rawContext: structuredRaw,
    version: 1,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
  });
  await openWorkspace(page, IDS.structuredSelf);
  await ws(page).getByRole("button", { name: "Edit details" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByTestId("structured-raw-editor").waitFor();
  assert.equal(await dialog.locator("#edit-raw-thought").count(), 1);
  await dialog
    .getByRole("textbox", { name: "Quotation 1 paragraph 2 text", exact: true })
    .fill("Raw quote two edited");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  let selfStored = (await readStore(page, "observations")).find(
    (record) => record.id === IDS.structuredSelf,
  );
  assert.equal(selfStored.rawContext.doc.content[0].content[0].content[0].text, "Raw quote one");
  assert.equal(selfStored.rawContext.doc.content[0].content[1].content[0].text, "Raw quote two edited");
  assert.equal(selfStored.rawContext.doc.content[1].content[0].content[0].content[0].text, "Raw item one");
  assert.equal(selfStored.rawContext.doc.content[2].content[0].content[0].content[1].content[0].text, "Raw cell two");
  assert.equal(selfStored.rawContext.doc.content[3].attrs.latex, "\\frac{d}{dx}x^2=2x");
  const rawBeforeMetadata = JSON.stringify(selfStored.rawContext);

  await ws(page).getByRole("button", { name: "Edit details" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#edit-title").fill("Structured raw self note updated");
  await dialog.locator("#edit-summary").fill("Metadata only change");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  selfStored = (await readStore(page, "observations")).find(
    (record) => record.id === IDS.structuredSelf,
  );
  assert.equal(JSON.stringify(selfStored.rawContext), rawBeforeMetadata);
  log("Structured Self-Observation editing updates only the chosen nested paragraph; metadata-only edits preserve canonical content byte-for-byte");

  // -----------------------------------------------------------------------
  // 5. Manual sources, validation, stage protection and unlink safety.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.music);
  await ws(page).getByRole("button", { name: "Add manual source" }).click();
  let sourceForm = page.getByTestId("manual-source-form");
  await sourceForm.locator("#manual-source-title").fill("Unsafe source");
  await sourceForm.locator("#manual-source-url").fill("javascript:alert(1)");
  await sourceForm.getByRole("button", { name: "Add source" }).click();
  assert.ok((await sourceForm.getByRole("alert").innerText()).includes("safe http"));
  await sourceForm.locator("#manual-source-title").fill("Manual wave reference");
  await sourceForm.locator("#manual-source-url").fill("https://example.org/waves");
  await sourceForm.locator("#manual-source-authors").fill("Ada Lovelace, Grace Hopper");
  await sourceForm.locator("#manual-source-publisher").fill("Symposium Press");
  await sourceForm.locator("#manual-source-published-at").fill("2026-02-03");
  await sourceForm.locator("#manual-source-snippet").fill("Manual preview text.");
  await sourceForm.locator("#manual-source-citation-key").fill("manual-waves");
  await sourceForm.getByRole("button", { name: "Add source" }).click();
  const manualItem = ws(page).locator("[data-manual-source]").first();
  await manualItem.waitFor({ timeout: 10_000 });
  assert.ok((await manualItem.innerText()).includes("Manual wave reference"));
  assert.ok((await manualItem.innerText()).includes("PRE-REVEAL"));
  assert.ok((await manualItem.innerText()).includes("Manual preview text."));
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  const persistedManual = ws(page).locator("[data-manual-source]").first();
  await persistedManual.waitFor({ timeout: 10_000 });
  await ws(page).getByRole("button", { name: "Edit source Manual wave reference" }).click();
  sourceForm = page.getByTestId("manual-source-form");
  await sourceForm.locator("#manual-source-title").fill("Manual wave reference revised");
  await sourceForm.locator("#manual-source-url").fill("https://example.org/waves-revised");
  await sourceForm.getByRole("button", { name: "Save source" }).click();
  await ws(page).getByText("Manual wave reference revised").waitFor({ timeout: 10_000 });
  await ws(page).getByRole("button", { name: "Unlink source Manual wave reference revised" }).click();
  await ws(page).getByRole("alertdialog", { name: /Confirm unlink/ }).waitFor();
  await ws(page).getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  assert.equal(await ws(page).locator("[data-manual-source]").count(), 1);
  await ws(page).getByRole("button", { name: "Unlink source Manual wave reference revised" }).click();
  await ws(page).getByRole("alertdialog").getByRole("button", { name: "Confirm unlink" }).click();
  await page.waitForTimeout(500);
  assert.equal(await ws(page).locator("[data-manual-source]").count(), 0);
  log("Manual sources validate titles/URLs, persist, edit metadata and require confirmation before unlinking");

  // Locked Stage 2 remains protected while manual sources are present.
  await openWorkspace(page, IDS.light);
  await ws(page).getByRole("button", { name: "Add manual source" }).click();
  sourceForm = page.getByTestId("manual-source-form");
  await sourceForm.locator("#manual-source-title").fill("Light manual supplement");
  await sourceForm.locator("#manual-source-url").fill("https://example.org/light-manual");
  await sourceForm.getByRole("button", { name: "Add source" }).click();
  await ws(page).locator("[data-manual-source]").first().waitFor({ timeout: 10_000 });
  const beforeRevealHtml = await page.content();
  assert.ok(!beforeRevealHtml.includes(STAGE2_CANARY));
  assert.ok(!beforeRevealHtml.includes(POST_SOURCE_CANARY));
  assert.ok((await ws(page).locator("#sources").innerText()).includes("Light manual supplement"));
  assert.ok((await ws(page).locator("#sources").innerText()).includes("[waves]"));
  log("Manual source visibility stays pre-reveal and locked Stage 2/post-reveal sources remain absent");

  // -----------------------------------------------------------------------
  // 6. Local attachment lifecycle, previews, object URL cleanup and safety.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.selfLight);
  await page.evaluate(() => {
    window.__r1Urls = { created: [], revoked: [] };
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      window.__r1Urls.created.push(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      window.__r1Urls.revoked.push(url);
      return revoke(url);
    };
  });
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl4sAAAAASUVORK5CYII=",
    "base64",
  );
  await page.locator("#attachment-upload").setInputFiles({
    name: "pixel.png",
    mimeType: "image/png",
    buffer: pngBytes,
  });
  const readyAttachment = ws(page).locator(
    '[data-attachment-id][data-attachment-state="ready"]',
  ).first();
  await readyAttachment.waitFor({ timeout: 12_000 });
  const preview = ws(page).getByTestId("attachment-image-preview").first();
  await preview.waitFor({ timeout: 10_000 });
  const previewSrc = await preview.getAttribute("src");
  assert.ok(previewSrc?.startsWith("blob:"));
  const urlsAfterUpload = await page.evaluate(() => window.__r1Urls);
  assert.ok(urlsAfterUpload.created.includes(previewSrc));
  const storedAttachments = await readStore(page, "attachments");
  assert.equal(storedAttachments.filter((item) => item.filename === "pixel.png").length, 1);
  assert.equal(storedAttachments.find((item) => item.filename === "pixel.png").state, "ready");
  const storedAttachmentBytes = await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("attachments", "readonly");
      const request = tx.objectStore("attachments").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows.find((item) => item.filename === "pixel.png")?.data?.byteLength ?? 0;
  });
  assert.ok(storedAttachmentBytes > 0);

  // Insert the uploaded attachment image into a personal research entry.
  await ws(page).getByRole("button", { name: "New investigation" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Attachment image note");
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Image follows");
  await dialog.locator('select[aria-label="Attachment for image block"]').selectOption({ label: "pixel.png" });
  await dialog.getByRole("button", { name: "Add image block" }).click();
  assert.ok((await dialog.getByRole("textbox", { name: "Image alt text 2" }).inputValue()) === "pixel.png");
  await dialog.getByRole("button", { name: "Save investigation" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  const attachmentCard = ws(page).locator("article", { hasText: "Attachment image note" }).first();
  const cardImage = attachmentCard.locator('img[alt="pixel.png"]');
  await cardImage.waitFor({ timeout: 10_000 });
  assert.ok((await cardImage.getAttribute("src"))?.startsWith("blob:"));

  // Remove the attachment; the stored image node falls back safely and URLs revoke.
  await ws(page).getByRole("button", { name: "Remove attachment pixel.png" }).click();
  await ws(page).getByRole("alertdialog").getByRole("button", { name: "Confirm remove" }).click();
  await page.waitForTimeout(600);
  assert.equal(await ws(page).locator('[data-attachment-id][data-attachment-state="ready"]').count(), 0);
  const revoked = await page.evaluate(() => window.__r1Urls.revoked);
  assert.ok(revoked.includes(previewSrc));
  await attachmentCard.getByText("Attachment preview unavailable").waitFor({ timeout: 10_000 });
  assert.equal(await attachmentCard.locator("img").count(), 0);

  // Reject SVG (active content), spoofed bytes and oversized files.
  await page.locator("#attachment-upload").setInputFiles({
    name: "bad.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg><script>alert(1)</script></svg>"),
  });
  await ws(page)
    .getByRole("alert")
    .filter({ hasText: "HTML, SVG and other active content are rejected" })
    .waitFor();
  await page.locator("#attachment-upload").setInputFiles({
    name: "spoofed.png",
    mimeType: "image/png",
    buffer: Buffer.from("<html><script>alert(1)</script></html>"),
  });
  const failedAttachment = ws(page).locator(
    '[data-attachment-id][data-attachment-state="failed"]',
  ).first();
  await failedAttachment.waitFor({ timeout: 12_000 });
  await ws(page).getByText("The uploaded bytes do not match the declared safe file type.").waitFor();
  await ws(page).getByRole("button", { name: "Remove attachment spoofed.png" }).click();
  await ws(page).getByRole("alertdialog").getByRole("button", { name: "Confirm remove" }).click();
  await page.waitForTimeout(400);
  await page.locator("#attachment-upload").setInputFiles({
    name: "oversized.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 1),
  });
  await ws(page).getByText(/5 MB or smaller/).waitFor();
  log("Local attachments validate type/size/signature, persist, preview via revocable object URLs, insert into research images and fall back safely on removal");

  // -----------------------------------------------------------------------
  // 7. Repository autosave states, conflicts and deleted-entry protection.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.light);
  await ws(page).getByRole("button", { name: "New investigation" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Autosaved note");
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Autosave first body");
  assert.equal(await statusOf(dialog), "unsaved");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 8_000 },
  );
  let autosaved = (await readStore(page, "researchEntries")).filter(
    (record) => record.title === "Autosaved note",
  );
  assert.equal(autosaved.length, 1);
  assert.equal(autosaved[0].version, 1);
  const autosaveId = autosaved[0].id;
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Autosave second body");
  assert.equal(await statusOf(dialog), "unsaved");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 8_000 },
  );
  autosaved = (await readStore(page, "researchEntries")).filter(
    (record) => record.title === "Autosaved note",
  );
  assert.equal(autosaved.length, 1);
  assert.equal(autosaved[0].id, autosaveId);
  assert.equal(autosaved[0].version, 2);
  assert.ok(JSON.stringify(autosaved[0].content).includes("Autosave second body"));

  // Autosave conflict: concurrent write must not be overwritten.
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Autosave local conflict draft");
  await page.evaluate(async (id) => {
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
    const target = rows.find((record) => record.id === id);
    target.version += 1;
    target.content = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "External concurrent autosave target" }] },
        ],
      },
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("researchEntries", "readwrite");
      tx.objectStore("researchEntries").put(target);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, autosaveId);
  await page
    .getByRole("alert", { name: "Research entry conflict" })
    .waitFor({ timeout: 8_000 });
  assert.equal(await statusOf(dialog), "conflict");
  const conflictRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.id === autosaveId,
  );
  assert.equal(conflictRecord.version, 3);
  assert.ok(
    JSON.stringify(conflictRecord.content).includes("External concurrent autosave target"),
  );
  await dialog.getByRole("button", { name: "Load latest version" }).click();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .waitFor();
  assert.equal(
    await dialog
      .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
      .inputValue(),
    "External concurrent autosave target",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });

  // Autosave failure preserves local draft; explicit Save remains reliable.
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
  await ws(page).getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("Autosave failure recovery");
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Draft survives autosave failure");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "error",
    undefined,
    { timeout: 8_000 },
  );
  assert.ok((await dialog.innerText()).includes("Simulated research save failure"));
  assert.ok((await draftFiles(page)).some((item) => JSON.stringify(item.value).includes("Draft survives autosave failure")));
  await dialog.getByRole("button", { name: "Save hypothesis" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  assert.equal(
    (await readStore(page, "researchEntries")).filter(
      (record) => record.title === "Autosave failure recovery",
    ).length,
    1,
  );

  // Stale autosave must not resurrect a deleted entry.
  await createEntry(
    page,
    "New investigation",
    "Deleted elsewhere autosave",
    "Base before deletion",
    "Save investigation",
  );
  let deletedAutosave = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Deleted elsewhere autosave",
  );
  const deletedAutosaveId = deletedAutosave.id;
  await ws(page)
    .locator("article", { hasText: "Deleted elsewhere autosave" })
    .first()
    .getByRole("button", { name: /Edit Deleted elsewhere autosave/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Draft must not resurrect deleted entry");
  await deleteStoreKey(page, "researchEntries", deletedAutosaveId);
  await page
    .getByRole("alert", { name: "Deleted research entry recovery" })
    .waitFor({ timeout: 8_000 });
  const afterDeletedAutosave = (await readStore(page, "researchEntries")).filter(
    (record) => record.id === deletedAutosaveId,
  );
  assert.equal(afterDeletedAutosave.length, 0);
  assert.ok(
    (await draftFiles(page)).some((item) =>
      JSON.stringify(item.value).includes("Draft must not resurrect deleted entry"),
    ),
  );
  await dialog.getByRole("button", { name: "Save as new entry" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12_000 });
  await page.waitForTimeout(400);
  const recreated = (await readStore(page, "researchEntries")).filter(
    (record) => record.title === "Deleted elsewhere autosave",
  );
  assert.equal(recreated.length, 1);
  assert.notEqual(recreated[0].id, deletedAutosaveId);
  assert.ok(JSON.stringify(recreated[0].content).includes("Draft must not resurrect deleted entry"));
  log("Repository autosave distinguishes unsaved/saving/saved/conflict/error, never overwrites concurrent changes and never resurrects deleted entries");

  // Deleted-elsewhere authorization recheck (temporary observation + entry removed).
  const authObservationId = "77777777-7777-4777-8777-777777777774";
  await putStore(page, "observations", {
    id: authObservationId,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    kind: "self-observation",
    origin: "self_observation",
    title: "Temporary recovery observation",
    safeSummary: "Temporary",
    dimension: null,
    tags: [],
    status: "draft",
    activeRevisionId: null,
    rawContext: {
      schemaVersion: 1,
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Temp" }] }] },
    },
    version: 1,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: "2026-12-17T10:00:00.000Z",
  });
  await openWorkspace(page, authObservationId);
  await createEntry(
    page,
    "New investigation",
    "Deletion auth recheck",
    "Original body",
    "Save investigation",
  );
  const authRecord = (await readStore(page, "researchEntries")).find(
    (record) => record.title === "Deletion auth recheck",
  );
  await ws(page)
    .locator("article", { hasText: "Deletion auth recheck" })
    .first()
    .getByRole("button", { name: /Edit Deletion auth recheck/ })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill("Preserved draft without valid entity");
  await deleteStoreKey(page, "researchEntries", authRecord.id);
  await deleteStoreKey(page, "observations", authObservationId);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.getByText("Recovery is unavailable because access could not be confirmed").waitFor({ timeout: 10_000 });
  assert.equal(await dialog.getByRole("button", { name: "Save as new entry" }).count(), 0);
  assert.ok(
    (await draftFiles(page)).some((item) =>
      JSON.stringify(item.value).includes("Preserved draft without valid entity"),
    ),
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.getByRole("alertdialog").getByRole("button", { name: "Keep draft & close" }).click();
  await dialog.waitFor({ state: "detached" });
  log("Deleted-elsewhere recovery rechecks authorization; unavailable access is not offered as recoverable deletion and the draft is kept");

  // -----------------------------------------------------------------------
  // 8. Unsupported research entry isolation in the workspace UI.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.music);
  await createEntry(
    page,
    "New investigation",
    "Valid beside unsupported",
    "Valid entry body",
    "Save investigation",
  );
  const unsupportedRecord = {
    id: UNSUPPORTED_ENTRY,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    entityType: "observation",
    entityId: IDS.music,
    entityRef: { type: "observation", id: IDS.music },
    type: "hypothesis",
    content: {
      schemaVersion: 99,
      doc: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: RAW_CANARY }] }],
      },
    },
    title: "Unsupported private title",
    version: 1,
    createdAt: "2026-12-17T11:00:00.000Z",
    updatedAt: "2026-12-17T11:01:00.000Z",
  };
  await putStore(page, "researchEntries", unsupportedRecord);
  await page.reload({ waitUntil: "networkidle" });
  await waitReady(page);
  await ws(page).locator("article", { hasText: "Valid beside unsupported" }).first().waitFor({ timeout: 10_000 });
  const unavailableCard = ws(page).locator(`[data-unavailable-research="${UNSUPPORTED_ENTRY}"]`);
  await unavailableCard.waitFor({ timeout: 10_000 });
  assert.ok((await unavailableCard.innerText()).includes("cannot be safely displayed"));
  assert.equal(await unavailableCard.getByRole("button").count(), 0);
  const pageHtml = await page.content();
  assert.ok(!pageHtml.includes(RAW_CANARY));
  assert.ok(!pageHtml.includes("Unsupported private title"));
  const unsupportedStored = (await readStore(page, "researchEntries")).find(
    (record) => record.id === UNSUPPORTED_ENTRY,
  );
  assert.deepEqual(unsupportedStored, unsupportedRecord);
  log("Unsupported stored research is isolated per entry, valid research remains accessible and unknown documents stay untouched without leaking private content");

  // -----------------------------------------------------------------------
  // 9. Keyboard accessibility for collapsible panels and section focus.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.light);
  const relatedPanelButton = page
    .locator("aside")
    .getByRole("button", { name: "Related entities" });
  await relatedPanelButton.waitFor();
  assert.equal(await relatedPanelButton.getAttribute("aria-expanded"), "false");
  await relatedPanelButton.click();
  assert.equal(await relatedPanelButton.getAttribute("aria-expanded"), "true");
  const panelId = await relatedPanelButton.getAttribute("aria-controls");
  assert.ok(panelId);
  const panelContent = page.locator(`[id="${panelId}"]`);
  const firstPanelLink = panelContent.locator("a").first();
  await firstPanelLink.waitFor();
  // Collapse programmatically without moving focus first; focus must return to trigger.
  await page.evaluate((id) => {
    const content = document.getElementById(id);
    const link = content?.querySelector("a");
    link?.focus();
    const button = document.querySelector(
      'button[aria-controls="' + id + '"]',
    );
    button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }, panelId);
  await page.waitForTimeout(150);
  assert.equal(await relatedPanelButton.getAttribute("aria-expanded"), "false");
  assert.equal(await panelContent.getAttribute("aria-hidden"), "true");
  assert.equal(await panelContent.getAttribute("inert"), "");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-controls")),
    panelId,
  );
  // Tab through and ensure focus never enters collapsed content.
  await page.keyboard.press("Tab");
  for (let index = 0; index < 8; index += 1) {
    const inside = await page.evaluate((id) => {
      const active = document.activeElement;
      const content = document.getElementById(id);
      return Boolean(active && content && content.contains(active));
    }, panelId);
    assert.equal(inside, false);
    await page.keyboard.press("Tab");
  }
  await relatedPanelButton.click();
  assert.equal(await relatedPanelButton.getAttribute("aria-expanded"), "true");
  assert.equal(await panelContent.getAttribute("inert"), null);
  log("Collapsed panels are inert, skip keyboard focus and restore focus to their trigger on collapse");

  const navLink = ws(page).locator('nav[aria-label="Workspace sections"] a[href="#stage-2"]');
  await navLink.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  assert.ok(page.url().endsWith("#stage-2"));
  assert.equal(await page.evaluate(() => document.activeElement?.id), "stage-2-heading");
  await page.waitForFunction(
    () => {
      const scroller = Array.from(
        document.querySelectorAll('[data-testid="observation-workspace"]'),
      ).find((element) => element.getBoundingClientRect().width > 0);
      const section = document.getElementById("stage-2");
      if (!scroller || !section) return false;
      const position =
        section.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top;
      return position >= 0 && position < 360;
    },
    undefined,
    { timeout: 4_000 },
  );
  await ws(page).locator('nav[aria-label="Workspace sections"] a[href="#notes-activity"]').focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  assert.ok(page.url().endsWith("#notes-activity"));
  assert.equal(await page.evaluate(() => document.activeElement?.id), "notes-activity-heading");
  const notesActivityText = await ws(page).locator("#notes-activity").innerText();
  // FE-08 replaces the historical placeholder with real linked-notes and
  // checklist-task backlinks; keep the section navigation/focus assertions.
  assert.ok(notesActivityText.includes("Notes and tasks"));
  assert.ok(notesActivityText.includes("Linked notes"));
  assert.ok(notesActivityText.includes("Linked checklist tasks"));
  log("Section navigation updates hash, scrolls to the target and moves keyboard focus to the section heading; Notes/tasks backlinks are rendered from local workspace contracts");

  // Native scrolling remains untouched.
  await page.evaluate(() => {
    const scroller = Array.from(
      document.querySelectorAll('[data-testid="observation-workspace"]'),
    ).find((element) => element.getBoundingClientRect().width > 0);
    if (scroller) scroller.scrollTop = 0;
  });
  const box = await ws(page).boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(250);
  const scrolledTop = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="observation-workspace"]'))
      .find((element) => element.getBoundingClientRect().width > 0)?.scrollTop,
  );
  assert.ok((scrolledTop ?? 0) > 100);
  log("Native workspace scrolling is preserved without hijacking");

  // -----------------------------------------------------------------------
  // 10. Screenshots of the corrected workspaces.
  // -----------------------------------------------------------------------
  await openWorkspace(page, IDS.structuredSelf);
  await page.screenshot({
    path: path.join(shotDir, "structured-self-edit-surface-obsidian.png"),
    fullPage: false,
  });
  await openWorkspace(page, IDS.light);
  await page.screenshot({
    path: path.join(shotDir, "observation-light-obsidian.png"),
    fullPage: false,
  });
  await context.close();

  // -----------------------------------------------------------------------
  // 11. Reduced motion section navigation and session isolation.
  // -----------------------------------------------------------------------
  const reducedContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const reducedPage = await reducedContext.newPage();
  watch(reducedPage, "reduced");
  await openWorkspace(reducedPage, IDS.light);
  const reducedNav = ws(reducedPage).locator(
    'nav[aria-label="Workspace sections"] a[href="#sources"]',
  );
  await reducedNav.focus();
  await reducedPage.keyboard.press("Enter");
  await reducedPage.waitForTimeout(150);
  assert.ok(reducedPage.url().endsWith("#sources"));
  assert.equal(
    await reducedPage.evaluate(() => document.activeElement?.id),
    "sources-heading",
  );
  log("Reduced-motion section navigation still scrolls to and focuses the target heading");
  await reducedContext.close();

  const isolationContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const isolationPage = await isolationContext.newPage();
  watch(isolationPage, "isolation");
  await isolationPage.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await isolationPage.locator('[aria-label="Observation: Light"]').first().waitFor({ timeout: 15_000 });
  await isolationPage.locator("summary", { hasText: /Demo/ }).click();
  await isolationPage.getByRole("button", { name: /Rowan Diaz/ }).click();
  await isolationPage.waitForTimeout(700);
  await isolationPage.goto(`${baseUrl}/observations/${IDS.light}`, {
    waitUntil: "networkidle",
  });
  await isolationPage
    .locator('[data-testid="observation-workspace"][data-workspace-state="not-found"]:visible')
    .waitFor({ timeout: 15_000 });
  const isolationHtml = await isolationPage.content();
  assert.ok(!isolationHtml.includes("Manual wave reference"));
  assert.ok(!isolationHtml.includes("pixel.png"));
  assert.ok(!isolationHtml.includes(STAGE2_CANARY));
  log("Second workspace cannot read workspace A research, manual sources or attachments via direct URLs");
  await isolationContext.close();

  if (consoleErrors.length > 0) {
    console.error(consoleErrors.join("\n"));
    assert.fail(`Browser console/hydration errors: ${consoleErrors.length}`);
  }
  console.log(`\n${results.length} FE-04-R1 browser checks passed.`);
} finally {
  await browser.close();
}
