import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "@playwright/test";

import { createHarness } from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-08");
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
  observationFourier: "10000000-0000-4000-8000-000000000005",
  observationLight: "10000000-0000-4000-8000-000000000001",
  connectionWaveFourier: "20000000-0000-4000-8000-000000000003",
  connectionLightWave: "20000000-0000-4000-8000-000000000002",
  boundaryNote: "90000000-0000-4000-8000-000000000000",
  boundaryObservation: "93000000-0000-4000-8000-000000000000",
};

// Valid 1x1 PNG (signature-valid and browser-decodable).
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

const INLINE_LATEX = "E = mc^2";
const BLOCK_LATEX = "\\frac{d}{dx}x^2 = 2x";
const CODE_TEXT = "def fourier(x):\n    return x  # exact";

async function waitForNotesHeading(page) {
  await page.getByRole("heading", { name: "Research notebook" }).waitFor({
    timeout: 20_000,
  });
}

async function gotoNotes(page) {
  await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
  await waitForNotesHeading(page);
}

async function waitForSaved(page, timeout = 12_000) {
  await page.waitForFunction(
    () =>
      (
        document.querySelector('[data-testid="note-save-status"]')?.textContent ??
        ""
      ).includes("All changes saved"),
    null,
    { timeout },
  );
}

async function attemptSave(page) {
  await page.waitForTimeout(180);
  const saveButton = page.getByRole("button", { name: "Save", exact: true });
  if (await saveButton.isEnabled().catch(() => false)) {
    await saveButton.click({ timeout: 3000 }).catch(() => {});
  }
}

async function saveNowViaUi(page) {
  await attemptSave(page);
  await waitForSaved(page, 15_000);
}

async function createNoteFromList(page, title, tags = "") {
  await page.getByRole("button", { name: "New note" }).click();
  await page.getByLabel("Note title").fill(title);
  if (tags) await page.getByLabel("Note tags").fill(tags);
  await page.getByRole("button", { name: "Create note" }).click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(400);
  return page.url().split("/").pop();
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
  await page.waitForTimeout(250);
}

async function switchDemoSession(page, displayName) {
  await openDemoControls(page);
  const button = page
    .locator("details")
    .filter({ hasText: "Demo" })
    .getByRole("button", { name: new RegExp(displayName) })
    .first();
  await button.click();
  await page.waitForTimeout(1000);
}

async function readNotesStore(page) {
  return readStore(page, "notes");
}

async function seedBoundaryNotesAndEntities(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["notes", "observations"], "readwrite");
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const padId = (index) => String(index).padStart(12, "0");
    const stamp = (offsetSeconds) =>
      new Date(base + offsetSeconds * 1000).toISOString();
    const doc = (text) => ({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text }],
          },
        ],
      },
    });
    for (let index = 0; index < 101; index += 1) {
      const id = `90000000-0000-4000-8000-${padId(index)}`;
      const isOldest = index === 0;
      const text = isOldest
        ? "Unique boundary note phrase omega"
        : `Boundary note body ${index}`;
      tx.objectStore("notes").put({
        id,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        title: `Boundary note ${String(index).padStart(3, "0")}`,
        content: doc(text),
        plainText: text,
        tags: isOldest ? ["beyond-boundary-tag"] : [`boundary-batch-${index % 3}`],
        status: "active",
        version: 1,
        createdAt: stamp(index + 1),
        updatedAt: stamp(index + 1),
      });
    }
    tx.objectStore("notes").put({
      id: "90000000-0000-4000-8000-000000000101",
      workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      createdBy: "11111111-1111-4111-8111-111111111111",
      title: "Archived boundary note",
      content: doc("Archived boundary body"),
      plainText: "Archived boundary body",
      tags: ["archived-boundary-tag"],
      status: "archived",
      version: 1,
      createdAt: stamp(0),
      updatedAt: stamp(0),
    });
    for (let index = 0; index < 115; index += 1) {
      const id = `93000000-0000-4000-8000-${padId(index)}`;
      const created =
        index === 0 ? "2026-12-10T00:00:00.000Z" : stamp(3600 + index);
      tx.objectStore("observations").put({
        id,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        kind: "observation",
        origin: "manual",
        title: `Boundary observation ${String(index).padStart(3, "0")}`,
        safeSummary: `Boundary safe summary ${index}`,
        dimension: "boundary",
        tags: ["boundary"],
        status: "ready",
        activeRevisionId: null,
        version: 1,
        createdAt: created,
        updatedAt: created,
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
}

async function seedConcurrentNotes(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["notes"], "readwrite");
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const pad12 = (index) => String(index).padStart(12, "0");
    const pad3 = (index) => String(index).padStart(3, "0");
    const stamp = (offsetSeconds) =>
      new Date(base + offsetSeconds * 1000).toISOString();
    const doc = (text) => ({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text }],
          },
        ],
      },
    });
    for (let index = 0; index < 101; index += 1) {
      const title = `Concurrent note ${pad3(index)}`;
      const text = index === 0
        ? "Concurrent alpha unique phrase beyond first page"
        : `Concurrent note body ${index}`;
      tx.objectStore("notes").put({
        id: `90000000-0000-4000-8000-${pad12(index)}`,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        title,
        content: doc(text),
        plainText: text,
        tags: index === 0
          ? ["concurrent-tag", "batch-0", "boundary-tag"]
          : ["concurrent-tag", `batch-${index % 3}`],
        status: "active",
        version: 1,
        createdAt: stamp(index + 1),
        updatedAt: stamp(index + 1),
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
}

async function seedLaterNotes(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["notes"], "readwrite");
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const pad12 = (index) => String(index).padStart(12, "0");
    const pad3 = (index) => String(index).padStart(3, "0");
    const stamp = (index) => new Date(base + index * 1000).toISOString();
    const doc = (text) => ({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text }] },
        ],
      },
    });
    for (let index = 0; index <= 200; index += 1) {
      const text = `Later note body ${index}`;
      tx.objectStore("notes").put({
        id: `90000000-0000-4000-8000-${pad12(index)}`,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        title: `Later note ${pad3(index)}`,
        content: doc(text),
        plainText: text,
        tags: ["later-all"],
        status: index === 125 ? "archived" : "active",
        version: 1,
        createdAt: stamp(index),
        updatedAt: stamp(index),
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
}

async function mutateLaterNotes(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const revisionKey = `dataset-revision:${workspaceId}:notes`;
    const requestValue = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const mutate = async (noteId, stamp, status) => {
      const tx = db.transaction(["notes", "meta"], "readwrite");
      const noteStore = tx.objectStore("notes");
      const metaStore = tx.objectStore("meta");
      const existing = await requestValue(metaStore.get(revisionKey));
      const currentRevision =
        existing &&
        typeof existing === "object" &&
        "value" in existing &&
        existing.value &&
        typeof existing.value.revision === "number"
          ? existing.value.revision
          : 0;
      const record = await requestValue(noteStore.get(noteId));
      if (!record) throw new Error(`Later note ${noteId} not found`);
      record.status = status;
      record.version = record.version + 1;
      record.updatedAt = stamp;
      await requestValue(noteStore.put(record));
      await requestValue(
        metaStore.put({
          key: revisionKey,
          value: {
            kind: "dataset-revision",
            workspaceId,
            dataset: "notes",
            revision: currentRevision + 1,
            updatedAt: stamp,
          },
        }),
      );
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    };
    await mutate(
      "90000000-0000-4000-8000-000000000075",
      "2026-12-20T09:01:15.500Z",
      "archived",
    );
    await mutate(
      "90000000-0000-4000-8000-000000000125",
      "2026-12-20T09:02:05.500Z",
      "active",
    );
    db.close();
  });
}

async function archiveNoteDirectly(page, id, updatedAt) {
  await page.evaluate(
    async ({ noteId, stamp }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(["notes", "meta"], "readwrite");
      const store = tx.objectStore("notes");
      const metaStore = tx.objectStore("meta");
      const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const revisionKey = `dataset-revision:${workspaceId}:notes`;
      const existingRevision = await new Promise((resolve, reject) => {
        const request = metaStore.get(revisionKey);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const currentRevision =
        existingRevision &&
        typeof existingRevision === "object" &&
        "value" in existingRevision &&
        existingRevision.value &&
        typeof existingRevision.value.revision === "number"
          ? existingRevision.value.revision
          : 0;
      const record = await new Promise((resolve, reject) => {
        const request = store.get(noteId);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) throw new Error(`Note ${noteId} not found for direct mutation`);
      record.status = "archived";
      record.version = record.version + 1;
      record.updatedAt = stamp;
      await new Promise((resolve, reject) => {
        const request = store.put(record);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const request = metaStore.put({
          key: revisionKey,
          value: {
            kind: "dataset-revision",
            workspaceId,
            dataset: "notes",
            revision: currentRevision + 1,
            updatedAt: stamp,
          },
        });
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { noteId: id, stamp: updatedAt },
  );
}

function cachedListItems(entry) {
  if (Array.isArray(entry?.data?.items)) return entry.data.items;
  if (Array.isArray(entry?.data?.pages)) {
    return entry.data.pages.flatMap((page) =>
      Array.isArray(page?.items) ? page.items : [],
    );
  }
  return [];
}

async function readAttachmentBytesInPage(page, attachmentId) {
  return page.evaluate(async (id) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const row = await new Promise((resolve, reject) => {
      const tx = db.transaction("attachments", "readonly");
      const request = tx.objectStore("attachments").get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return row?.data ? [...new Uint8Array(row.data)] : [];
  }, attachmentId);
}

try {
  // =========================================================================
  // Scenario A: Empty state, create, rich text, exact LaTeX, persistence
  // =========================================================================
  const { context, page } = await freshPage("fe08-main");
  await gotoNotes(page);
  await page.getByText("No notes yet").waitFor();
  await shot(page, "fe08-01-notes-empty.png");
  log("FE-08 Scenario A1: empty Notes state renders with create entry and no fabricated notes");

  const mainTitle = "Fourier derivation notes";
  const mainNoteId = await createNoteFromList(
    page,
    mainTitle,
    "analysis, signals",
  );
  await page.getByLabel("Note title").fill(mainTitle);
  await page.getByLabel("Note tags").fill("analysis, signals");

  const paragraphText =
    "Unique search phrase omega zeta. Fourier transform: ";
  const paragraph = page.locator('[data-node-type="paragraph"]').first();
  await paragraph.getByRole("button", { name: "Text", exact: true }).click();
  await paragraph.locator("textarea").first().fill(paragraphText);
  await paragraph.getByRole("button", { name: "Bold text segment" }).click();
  await paragraph.getByRole("button", { name: "Add link to text segment" }).click();
  await page.getByLabel("Link URL").fill("https://example.org/fourier");
  await page.getByRole("button", { name: "Apply link" }).click();
  await paragraph.getByRole("button", { name: "Inline math" }).click();
  await paragraph.getByLabel("Inline LaTeX").fill(INLINE_LATEX);

  await page.getByRole("button", { name: "Add heading block" }).click();
  const headingBlock = page.locator('[data-node-type="heading"]').first();
  await headingBlock.getByRole("button", { name: "Text", exact: true }).click();
  await headingBlock.locator("textarea").first().fill("Derivation");
  await page.getByRole("button", { name: "Add bullet list block" }).click();
  const listBlock = page.locator('[data-node-type="bulletList"]').first();
  await listBlock.getByRole("button", { name: "Text", exact: true }).click();
  await listBlock.locator("textarea").first().fill("Check the convergence condition");
  await page.getByRole("button", { name: "Add math block" }).click();
  await page
    .locator('[data-node-type="blockMath"] textarea[aria-label^="LaTeX expression"]')
    .fill(BLOCK_LATEX);
  await page.getByRole("button", { name: "Add code block" }).click();
  await page.getByLabel("Code language").fill("python");
  await page
    .locator('[data-node-type="codeBlock"] textarea[aria-label^="Code content"]')
    .fill(CODE_TEXT);
  await page.getByRole("button", { name: "Add table block" }).click();
  await page.locator('[data-node-type="table"]').waitFor();

  // Link two knowledge entities from safe graph metadata.
  const picker = page.getByTestId("note-entity-picker");
  await picker.getByRole("checkbox", { name: /Fourier Analysis/ }).check();
  await picker
    .getByRole("checkbox", { name: /Decomposing periodic disturbance/ })
    .check();
  assert.equal(
    await picker.getByRole("checkbox", { name: /Fourier Analysis/ }).isChecked(),
    true,
  );

  await saveNowViaUi(page);

  const notesAfterSave = await readNotesStore(page);
  const storedMain = notesAfterSave.find((note) => note.id === mainNoteId);
  assert.ok(storedMain, "Stored note must exist after save");
  assert.equal(storedMain.title, mainTitle);
  assert.equal(storedMain.version, 2);
  assert.deepEqual(storedMain.tags, ["analysis", "signals"]);
  const serializedContent = JSON.stringify(storedMain.content);
  assert.ok(serializedContent.includes(INLINE_LATEX), "Inline LaTeX preserved");
  assert.ok(serializedContent.includes(BLOCK_LATEX), "Block LaTeX preserved");
  assert.ok(serializedContent.includes("return x  # exact"), "Code content preserved");
  assert.ok(serializedContent.includes('"type":"table"'), "Table structure preserved");
  assert.ok(serializedContent.includes("Derivation"), "Heading text preserved");
  assert.ok(serializedContent.includes("https://example.org/fourier"), "Safe link preserved");
  assert.ok(serializedContent.includes("bold"), "Bold mark preserved");
  assert.ok(
    !serializedContent.includes("<p>") && !serializedContent.includes("<div"),
    "Canonical content must not be raw HTML",
  );
  assert.ok(storedMain.plainText.includes("Unique search phrase omega zeta"));
  const linkRefs = await readStore(page, "noteEntities");
  assert.equal(
    linkRefs.filter((link) => link.noteId === mainNoteId).length,
    2,
    "Two entity associations persisted",
  );

  // Attachment upload through ticket lifecycle, metadata + byte integrity.
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Attach file" }).click(),
  ]);
  await chooser.setFiles({
    name: "diagram.png",
    mimeType: "image/png",
    buffer: PNG_BYTES,
  });
  await page
    .getByTestId("note-attachment-row")
    .filter({ hasText: "diagram.png" })
    .waitFor({ timeout: 15_000 });
  const attachmentRow = page
    .getByTestId("note-attachment-row")
    .filter({ hasText: "diagram.png" });
  assert.match(await attachmentRow.innerText(), /ready/i);
  assert.match(await attachmentRow.innerText(), /image\/png/);
  await page.waitForFunction(
    () => {
      const img = document.querySelector('[data-testid="note-attachments"] img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    },
    null,
    { timeout: 10_000 },
  );
  const attachmentRows = await readStore(page, "attachments");
  const storedAttachment = attachmentRows.find(
    (row) => row.entityType === "note" && row.entityId === mainNoteId,
  );
  assert.ok(storedAttachment, "Attachment record persisted");
  assert.equal(storedAttachment.state, "ready");
  assert.equal(storedAttachment.createdBy, IDS.userA);
  assert.equal(storedAttachment.workspaceId, IDS.workspaceA);
  assert.equal(storedAttachment.bytes, PNG_BYTES.length);
  assert.deepEqual(
    await readAttachmentBytesInPage(page, storedAttachment.id),
    [...PNG_BYTES],
    "Persisted attachment bytes must match uploaded bytes",
  );

  await shot(page, "fe08-02-editor-rich.png");

  // Reload and verify exact saved content, math, entities, attachment bytes.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  assert.equal(await page.getByLabel("Note title").inputValue(), mainTitle);
  assert.equal(
    await page.getByLabel("Inline LaTeX").inputValue(),
    INLINE_LATEX,
  );
  assert.equal(
    await page
      .locator('[data-node-type="blockMath"] textarea[aria-label^="LaTeX expression"]')
      .inputValue(),
    BLOCK_LATEX,
  );
  assert.ok(
    (
      await page
        .locator('[data-node-type="codeBlock"] textarea[aria-label^="Code content"]')
        .inputValue()
    ).includes("return x  # exact"),
  );
  assert.equal(
    await page
      .getByTestId("note-entity-picker")
      .getByRole("checkbox", { name: /Fourier Analysis/ })
      .isChecked(),
    true,
  );
  assert.equal(
    await page
      .getByTestId("note-entity-picker")
      .getByRole("checkbox", { name: /Decomposing periodic disturbance/ })
      .isChecked(),
    true,
  );
  await page
    .getByTestId("note-attachment-row")
    .filter({ hasText: "diagram.png" })
    .waitFor();
  await page.waitForFunction(
    () => {
      const img = document.querySelector('[data-testid="note-attachments"] img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    },
    null,
    { timeout: 10_000 },
  );
  const previewBytes = await page.evaluate(async () => {
    const img = document.querySelector('[data-testid="note-attachments"] img');
    if (!img) return null;
    const response = await fetch(img.src);
    return [...new Uint8Array(await response.arrayBuffer())];
  });
  assert.deepEqual(previewBytes, [...PNG_BYTES]);
  log(
    "FE-08 Scenario A2: create/edit/save/reload preserved rich text, exact inline+block LaTeX, code, table, link marks, tags, entity links and attachment bytes",
  );

  // Invalid attachment type rejected without creating an intent; remove cleans up.
  const [badChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Attach file" }).click(),
  ]);
  await badChooser.setFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("plain text not allowed"),
  });
  await page.getByRole("alert").filter({ hasText: /supported/i }).waitFor();
  assert.equal(
    (await page.getByTestId("note-attachment-row").count()),
    1,
    "Rejected upload must not add attachment rows",
  );

  const removeRow = page
    .getByTestId("note-attachment-row")
    .filter({ hasText: "diagram.png" });
  await removeRow.getByRole("button", { name: /Remove/ }).click();
  await removeRow.getByRole("button", { name: "Confirm remove" }).click();
  await page
    .getByTestId("note-attachment-row")
    .filter({ hasText: "diagram.png" })
    .waitFor({ state: "detached", timeout: 10_000 });
  const attachmentsAfterRemove = await readStore(page, "attachments");
  assert.equal(
    attachmentsAfterRemove.some(
      (row) => row.entityType === "note" && row.entityId === mainNoteId,
    ),
    false,
    "Removed attachment metadata is cleaned up",
  );
  const cleanupAfter = await readStore(page, "attachmentCleanup");
  assert.equal(cleanupAfter.length, 0, "Cleanup queue drained");
  log(
    "FE-08 Scenario A3: invalid MIME upload rejected safely; removal tombstoned, cleaned and left no orphan record",
  );

  // =========================================================================
  // Scenario B: search, filters, tags, archive/restore, deletion semantics
  // =========================================================================
  await gotoNotes(page);
  const candidateTitle = "Archive candidate note";
  const candidateId = await createNoteFromList(
    page,
    candidateTitle,
    "archive-me",
  );
  await page.getByLabel("Note title").waitFor();
  await page.locator('[data-node-type="paragraph"]').first().getByRole("button", { name: "Text", exact: true }).click();
  await page.locator('[data-node-type="paragraph"]').first().locator("textarea").first().fill("Short disposable body");
  await saveNowViaUi(page);
  const candidateUrl = page.url();
  assert.ok(candidateUrl.includes(candidateId));

  await gotoNotes(page);
  await page.getByLabel("Search notes").fill("zeta");
  await page.waitForTimeout(700);
  let cards = page.getByTestId("note-card");
  assert.equal(await cards.count(), 1);
  assert.ok((await cards.first().innerText()).includes(mainTitle));
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Filter by tag").selectOption("signals");
  await page.waitForTimeout(700);
  cards = page.getByTestId("note-card");
  assert.equal(await cards.count(), 1);
  assert.ok((await cards.first().innerText()).includes(mainTitle));
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.waitForTimeout(600);

  await page
    .getByTestId("note-card")
    .filter({ hasText: candidateTitle })
    .getByRole("button", { name: `Archive ${candidateTitle}` })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive note" }).click();
  await page.waitForTimeout(900);
  await page
    .getByTestId("note-card")
    .filter({ hasText: candidateTitle })
    .waitFor({ state: "detached" });
  await page.getByLabel("Note status").selectOption("archived");
  await page.waitForTimeout(700);
  const archivedCard = page
    .getByTestId("note-card")
    .filter({ hasText: candidateTitle });
  await archivedCard.waitFor();
  assert.match(await archivedCard.innerText(), /archived/i);
  await archivedCard.getByRole("button", { name: `Restore ${candidateTitle}` }).click();
  await page.waitForTimeout(800);
  await page.getByLabel("Note status").selectOption("active");
  await page.waitForTimeout(700);
  await page
    .getByTestId("note-card")
    .filter({ hasText: candidateTitle })
    .waitFor();
  await page
    .getByTestId("note-card")
    .filter({ hasText: candidateTitle })
    .getByRole("button", { name: `Archive ${candidateTitle}` })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive note" }).click();
  await page.waitForTimeout(800);
  log(
    "FE-08 Scenario B: search, tag/status filters, archive confirmation, archived listing and restoration all work with persisted state",
  );

  // =========================================================================
  // Scenario C: collections management within Notes
  // =========================================================================
  await gotoNotes(page);
  await page.getByRole("tab", { name: "Collections" }).click();
  await page.getByRole("button", { name: "New collection" }).click();
  await page.getByLabel("New collection name").fill("Wave reading set");
  await page.getByLabel("New collection description").fill("Ordered reading path");
  await page.getByRole("button", { name: "Create collection" }).click();
  await page.getByTestId("collection-detail").waitFor({ timeout: 10_000 });
  const collectionPicker = page.getByTestId("collection-entity-picker");
  await collectionPicker
    .getByRole("checkbox", { name: /Wave Phenomena/ })
    .check();
  await collectionPicker
    .getByRole("checkbox", { name: /Light as an electromagnetic wave/ })
    .check();
  await page.getByRole("button", { name: "Save members" }).click();
  await page.getByText("Collection membership saved.").waitFor();
  const members = await readStore(page, "collectionMembers");
  const activeCollection = (await readStore(page, "collections")).find(
    (row) => row.name === "Wave reading set",
  );
  assert.ok(activeCollection);
  const orderedMembers = members
    .filter((row) => row.collectionId === activeCollection.id)
    .sort((a, b) => a.ordinal - b.ordinal);
  assert.equal(orderedMembers.length, 2);
  assert.equal(orderedMembers[0].entityType, "observation");
  assert.equal(orderedMembers[1].entityType, "connection");
  await shot(page, "fe08-03-collections.png");

  await page.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(page);
  await page.getByRole("tab", { name: "Collections" }).click();
  await page
    .getByRole("button", { name: /Wave reading set/ })
    .click();
  await page.getByTestId("collection-detail").waitFor();
  assert.match(await page.getByTestId("collection-detail").innerText(), /version 2/i);
  await page
    .getByTestId("collection-detail")
    .getByRole("button", { name: "Archive collection" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Archive collection" })
    .click();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Wave reading set/ }).click();
  await page.getByRole("button", { name: "Restore collection" }).click();
  await page.getByText("Collection restored.").waitFor();
  await page.getByRole("button", { name: "Restore collection" }).waitFor({
    state: "detached",
  });
  log(
    "FE-08 Scenario C: collections create/edit/ordered members/archive/restore persist with safe metadata and version checks",
  );

  // =========================================================================
  // Scenario D: workspace backlinks and copy revealed Stage 2 to note
  // =========================================================================
  await page.goto(
    `${baseUrl}/observations/${IDS.observationFourier}`,
    { waitUntil: "networkidle" },
  );
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  const backlinks = page.getByTestId("workspace-backlinks");
  await backlinks.scrollIntoViewIfNeeded();
  await backlinks.getByRole("link", { name: mainTitle }).waitFor();
  await page.goto(
    `${baseUrl}/connections/${IDS.connectionWaveFourier}`,
    { waitUntil: "networkidle" },
  );
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  await page
    .getByTestId("workspace-backlinks")
    .getByRole("link", { name: mainTitle })
    .waitFor();

  // Locked Light Stage 2 canary must not leak into notes or searches.
  await page.goto(`${baseUrl}/observations/${IDS.observationLight}`, {
    waitUntil: "networkidle",
  });
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const lightBody = await page.evaluate(() => document.body.innerText);
  assert.ok(!lightBody.includes("STAGE2_CANARY"), "Locked Stage 2 canary must not appear");
  await gotoNotes(page);
  await page.getByLabel("Search notes").fill("STAGE2_CANARY");
  await page.waitForTimeout(800);
  assert.equal(await page.getByTestId("note-card").count(), 0);
  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes("STAGE2_CANARY"));
  await page.getByRole("button", { name: "Clear filters" }).click();

  // Reveal Fourier Stage 2, then explicitly copy to a note with attribution.
  await page.goto(
    `${baseUrl}/observations/${IDS.observationFourier}`,
    { waitUntil: "networkidle" },
  );
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  const revealButton = page
    .getByRole("button", { name: "Reveal Stage 2", exact: true })
    .first();
  if (await revealButton.isVisible().catch(() => false)) {
    await revealButton.click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Reveal Stage 2" })
      .click();
    await page.waitForTimeout(1300);
  }
  const copyButton = page.getByRole("button", {
    name: "Copy revealed research to note",
  });
  await copyButton.waitFor({ timeout: 15_000 });
  await copyButton.scrollIntoViewIfNeeded();
  await copyButton.click();
  await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  const copiedNoteId = page.url().split("/").pop();
  await page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(700);
  assert.equal(
    await page.getByLabel("Note title").inputValue(),
    "Fourier Analysis — Stage 2 notes",
  );
  const copiedBody = await page.evaluate(() => document.body.innerText);
  const copiedRecord = (await readNotesStore(page)).find(
    (row) => row.id === copiedNoteId,
  );
  assert.ok(copiedRecord, "Copied note persisted");
  const copiedContent = JSON.stringify(copiedRecord.content);
  assert.ok(copiedContent.includes("Copied from revealed Stage 2 research"));
  assert.ok(copiedContent.includes("Attribution: Fourier Analysis (Observation)"));
  const copiedLatex = [];
  const walkCopied = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.attrs?.latex) copiedLatex.push(node.attrs.latex);
    for (const child of node.content ?? []) walkCopied(child);
  };
  walkCopied(copiedRecord.content.doc);
  assert.ok(
    copiedLatex.some((latex) =>
      latex.includes(
        "F(\\omega)=\\int_{-\\infty}^{\\infty} f(t)e^{-i\\omega t}\\,dt",
      ),
    ),
    "Exact revealed Fourier LaTeX preserved in copied note",
  );
  assert.ok(copiedContent.includes("example.org/synthetic/fourier-revealed"));
  assert.ok(copiedRecord.tags.includes("stage-2-copy"));
  assert.ok(!copiedBody.includes("STAGE2_CANARY"));
  await page
    .getByTestId("note-entity-picker")
    .getByRole("checkbox", { name: /Fourier Analysis/ })
    .waitFor();
  assert.equal(
    await page
      .getByTestId("note-entity-picker")
      .getByRole("checkbox", { name: /Fourier Analysis/ })
      .isChecked(),
    true,
  );
  await page.getByRole("button", { name: "Save", exact: true }).click().catch(() => {});
  log(
    "FE-08 Scenario D: workspace backlinks show linked notes; locked Stage 2 canary stays absent from notes/search; explicit copy creates attributed note preserving revealed exact LaTeX and entity link",
  );

  // =========================================================================
  // Scenario E: save failure recovery, navigation guard, draft recovery
  // =========================================================================
  await page.goto(`${baseUrl}/notes/${mainNoteId}`, {
    waitUntil: "networkidle",
  });
  await page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  const draftTitle = "Draft survives simulated failure";
  await page.getByLabel("Note title").fill(draftTitle);
  await page.evaluate(() => window.__SYMPOSIUM_DEMO__.workspace.failNextWrite());
  await attemptSave(page);
  await page.getByTestId("note-save-error").waitFor({ timeout: 10_000 });
  assert.ok(
    (await page.getByTestId("note-save-error").innerText()).includes(
      "draft is preserved",
    ),
  );
  assert.equal(await page.getByLabel("Note title").inputValue(), draftTitle);
  const serverBeforeRetry = (await readNotesStore(page)).find(
    (row) => row.id === mainNoteId,
  );
  assert.equal(serverBeforeRetry.title, mainTitle, "Failed save must not mutate persisted note");

  // In-app navigation guard -> leave without saving -> draft recovered on return.
  await page.getByRole("link", { name: "Notes", exact: true }).first().click();
  await page.getByRole("dialog").waitFor({ timeout: 5_000 });
  assert.ok(
    (await page.getByRole("dialog").innerText()).includes("Leave with unsaved changes?"),
  );
  await page.getByRole("button", { name: "Stay" }).click();
  assert.equal(page.url().endsWith(`/notes/${mainNoteId}`), true);

  await page.getByRole("link", { name: "Notes", exact: true }).first().click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Leave without saving" }).click();
  await page.waitForURL(/\/notes$/, { timeout: 10_000 });
  await waitForNotesHeading(page);

  await page.goto(`${baseUrl}/notes/${mainNoteId}`, {
    waitUntil: "networkidle",
  });
  await page.getByTestId("note-draft-recovered").waitFor({ timeout: 15_000 });
  assert.equal(await page.getByLabel("Note title").inputValue(), draftTitle);
  const serverBeforeDraftSave = (await readNotesStore(page)).find(
    (row) => row.id === mainNoteId,
  );
  assert.equal(serverBeforeDraftSave.title, mainTitle);
  await page.getByRole("button", { name: "Keep editing" }).click();
  await waitForSaved(page, 15_000);
  const savedDraft = (await readNotesStore(page)).find(
    (row) => row.id === mainNoteId,
  );
  assert.equal(savedDraft.title, draftTitle);
  log(
    "FE-08 Scenario E: simulated save failure retained the draft without mutating persistence; in-app navigation guard offered Stay/Leave; draft recovered locally and saved on retry",
  );

  // =========================================================================
  // Scenario F: two-tab conflict, stale write protection, reload / save-as-new
  // =========================================================================
  await page.getByLabel("Note title").fill("Tab one authoritative title");
  await saveNowViaUi(page);

  const page2 = await context.newPage();
  await page2.goto(`${baseUrl}/notes/${mainNoteId}`, {
    waitUntil: "networkidle",
  });
  await page2.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await page2.waitForTimeout(600);
  assert.equal(
    await page2.getByLabel("Note title").inputValue(),
    "Tab one authoritative title",
  );

  await page.getByLabel("Note title").fill("Tab one second edit");
  await saveNowViaUi(page);

  await page2.getByLabel("Note title").fill("Tab two conflicting draft");
  await attemptSave(page2);
  const conflictPanel = page2.getByTestId("note-conflict-panel");
  await conflictPanel.waitFor({ timeout: 10_000 });
  await shot(page2, "fe08-04-conflict.png");
  assert.equal(
    await page2.getByLabel("Note title").inputValue(),
    "Tab two conflicting draft",
  );
  assert.ok((await conflictPanel.innerText()).includes("Tab one second edit"));
  const persistedAfterConflict = (await readNotesStore(page2)).find(
    (row) => row.id === mainNoteId,
  );
  assert.equal(
    persistedAfterConflict.title,
    "Tab one second edit",
    "Stale tab must not overwrite the newer server state",
  );

  // Reload latest recovers cleanly.
  await conflictPanel.getByRole("button", { name: "Reload latest" }).click();
  await page2.waitForFunction(
    () =>
      document.querySelector('input[aria-label="Note title"]')?.value ===
        "Tab one second edit" &&
      !document.querySelector('[data-testid="note-conflict-panel"]'),
    null,
    { timeout: 10_000 },
  );
  await waitForSaved(page2);

  // Trigger conflict again and preserve work as a new note.
  await page.getByLabel("Note title").fill("Tab one third edit");
  await saveNowViaUi(page);
  await page2.getByLabel("Note title").fill("Conflict copy preserved");
  await attemptSave(page2);
  await page2.getByTestId("note-conflict-panel").waitFor({ timeout: 10_000 });
  const notesBeforeCopy = await readNotesStore(page2);
  await page2
    .getByTestId("note-conflict-panel")
    .getByRole("button", { name: "Save as new note" })
    .click();
  await page2.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await page2.waitForTimeout(700);
  const copyNoteId = page2.url().split("/").pop();
  assert.notEqual(copyNoteId, mainNoteId);
  assert.equal(
    await page2.getByLabel("Note title").last().inputValue(),
    "Conflict copy preserved",
  );
  const notesAfterCopy = await readNotesStore(page2);
  assert.equal(notesAfterCopy.length, notesBeforeCopy.length + 1);
  const originalAfterCopy = notesAfterCopy.find((row) => row.id === mainNoteId);
  assert.equal(originalAfterCopy.title, "Tab one third edit");
  assert.ok(
    !notesAfterCopy.some(
      (row) =>
        row.id !== copyNoteId &&
        row.title === "Conflict copy preserved",
    ),
  );
  await page2.close();
  log(
    "FE-08 Scenario F: two-tab stale save produced conflict without overwriting; Reload latest and Save as new note both recovered drafts correctly",
  );

  // =========================================================================
  // Scenario G: read failure recovery, actor/workspace isolation, cache scope
  // =========================================================================
  await gotoNotes(page);
  await page.evaluate(() => window.__SYMPOSIUM_DEMO__.workspace.failNextRead());
  await page.getByLabel("Note status").selectOption("all");
  await page.getByRole("alert").filter({ hasText: "Notes could not be loaded" }).waitFor({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "Retry" }).first().click();
  await page.getByTestId("note-card").first().waitFor({ timeout: 10_000 });

  // Positive control: populated query cache entries exist for workspace A.
  const cacheA = await queryCacheEntries(page);
  const noteCacheA = cacheA.filter(
    (entry) =>
      Array.isArray(entry.queryKey) &&
      entry.queryKey[0] === "workspace" &&
      entry.queryKey[1] === "notes" &&
      entry.queryKey[2] === IDS.workspaceA &&
      entry.queryKey[3] === IDS.userA,
  );
  assert.ok(noteCacheA.length > 0, "Workspace A note query cache must be populated");
  assert.ok(
    noteCacheA.some((entry) => cachedListItems(entry).length > 0),
    "Workspace A cache entry must contain real note data",
  );
  assert.ok(
    JSON.stringify(cacheA).includes("Tab one third edit"),
    "Positive control: cached workspace A notes include permitted session data",
  );

  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 30_000 });
  await switchDemoSession(page, "Rowan");
  await gotoNotes(page);
  const bodyB = await page.evaluate(() => document.body.innerText);
  assert.ok(!bodyB.includes("Tab one third edit"));
  assert.ok(!bodyB.includes("Fourier Analysis — Stage 2 notes"));
  const cardsB = page.getByTestId("note-card");
  assert.equal(await cardsB.count(), 0, "Workspace B must not see workspace A notes");
  await page.getByText("No notes yet").waitFor({ timeout: 10_000 });
  const cacheB = await queryCacheEntries(page);
  assert.ok(
    cacheB.some(
      (entry) =>
        Array.isArray(entry.queryKey) &&
        entry.queryKey[0] === "workspace" &&
        entry.queryKey[1] === "notes" &&
        entry.queryKey[2] === IDS.workspaceB &&
        entry.queryKey[3] === IDS.userB &&
        entry.status === "success" &&
        (Array.isArray(entry.data?.items) ||
          Array.isArray(entry.data?.pages)),
    ),
    "Positive control: workspace B note query succeeded with real response data",
  );
  const cacheBText = JSON.stringify(cacheB);
  assert.ok(!cacheBText.includes("Tab one third edit"));
  assert.ok(!cacheBText.includes("Fourier Analysis — Stage 2 notes"));
  const leftoverA = cacheB.filter((entry) =>
    JSON.stringify(entry.queryKey).includes(IDS.workspaceA),
  );
  assert.ok(
    leftoverA.every(
      (entry) => entry.data === null && entry.status !== "success",
    ),
    "No populated workspace A query data may survive a session switch",
  );

  // Direct URL in workspace B must not expose the private note.
  await page.goto(`${baseUrl}/notes/${mainNoteId}`, {
    waitUntil: "networkidle",
  });
  await page.getByRole("heading", { name: "This note could not be opened" }).waitFor({
    timeout: 15_000,
  });
  assert.ok(
    !(await page.evaluate(() => document.body.innerText)).includes("Tab one third edit"),
  );

  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 30_000 });
  await switchDemoSession(page, "Avery");
  await gotoNotes(page);
  await page
    .getByTestId("note-card")
    .filter({ hasText: "Tab one third edit" })
    .waitFor({ timeout: 10_000 });
  log(
    "FE-08 Scenario G: read failure recovered via Retry; actor/workspace switching cleared notes cache and DOM; positive query-cache controls verified; direct URL denied cross-workspace access",
  );

  // =========================================================================
  // Scenario H: themes, responsive mobile, keyboard and reduced motion
  // =========================================================================
  const visual = await freshPage("fe08-visual");
  await gotoNotes(visual.page);
  const visualNoteId = await createNoteFromList(
    visual.page,
    "Theme and responsive note",
    "visual, math",
  );
  const visualPara = visual.page.locator('[data-node-type="paragraph"]').first();
  await visualPara.getByRole("button", { name: "Text", exact: true }).click();
  await visualPara
    .locator("textarea")
    .first()
    .fill("A calm notebook page with exact LaTeX: ");
  await visualPara.getByRole("button", { name: "Inline math" }).click();
  await visualPara.getByLabel("Inline LaTeX").fill("a^2 + b^2 = c^2");
  await visual.page.getByRole("button", { name: "Add math block" }).click();
  await visual.page
    .locator('[data-node-type="blockMath"] textarea[aria-label^="LaTeX expression"]')
    .fill("\\int_0^1 x^2 dx = \\frac{1}{3}");
  await saveNowViaUi(visual.page);

  for (const [theme, file] of [
    ["Obsidian", "fe08-05-obsidian.png"],
    ["Pearl", "fe08-06-pearl.png"],
    ["Sand", "fe08-07-sand.png"],
  ]) {
    await setTheme(visual.page, theme);
    assert.equal(
      await visual.page.evaluate(() => document.documentElement.dataset.theme),
      theme.toLowerCase(),
    );
    await shot(visual.page, file);
  }
  const colors = await visual.page.evaluate(() => {
    const body = getComputedStyle(document.body);
    return { background: body.backgroundColor, color: body.color };
  });
  assert.notEqual(colors.background, "rgba(0, 0, 0, 0)");

  await setTheme(visual.page, "Obsidian");
  await visual.page.setViewportSize({ width: 390, height: 844 });
  await visual.page.reload({ waitUntil: "networkidle" });
  await visual.page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await visual.page.waitForTimeout(500);
  const mobileGeometry = await visual.page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    titleVisible: Boolean(
      document.querySelector('input[aria-label="Note title"]'),
    ),
    saveVisible: Boolean(
      [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Save",
      ),
    ),
  }));
  assert.equal(
    mobileGeometry.scrollWidth <= mobileGeometry.innerWidth + 1,
    true,
    `No horizontal overflow at 390px (${JSON.stringify(mobileGeometry)})`,
  );
  assert.equal(mobileGeometry.titleVisible, true);
  await shot(visual.page, "fe08-08-mobile.png");

  // Keyboard: Escape closes create dialog; focus moves into dialog.
  await visual.page.setViewportSize({ width: 1440, height: 1000 });
  await gotoNotes(visual.page);
  await visual.page.getByRole("button", { name: "New note" }).click();
  await visual.page.getByRole("dialog").waitFor();
  await visual.page.waitForTimeout(200);
  const focusInDialog = await visual.page.evaluate(() =>
    Boolean(document.activeElement?.closest('[role="dialog"]')),
  );
  assert.equal(focusInDialog, true, "Dialog should receive focus");
  await visual.page.keyboard.press("Escape");
  await visual.page.getByRole("dialog").waitFor({ state: "detached" });
  // Keyboard traversal reaches interactive controls.
  await visual.page.keyboard.press("Tab");
  await visual.page.keyboard.press("Tab");
  const focusedTag = await visual.page.evaluate(
    () => document.activeElement?.tagName ?? "",
  );
  assert.ok(focusedTag.length > 0);
  void visualNoteId;

  // Reduced motion: no excessive animations and editor stays functional.
  await visual.context.close();
  const reduced = await freshPage("fe08-reduced", {
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 1000 },
  });
  await gotoNotes(reduced.page);
  await reduced.page.getByRole("button", { name: "New note" }).click();
  await reduced.page.getByLabel("Note title").fill("Reduced motion note");
  await reduced.page.getByRole("button", { name: "Create note" }).click();
  await reduced.page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 10_000 });
  await reduced.page.getByLabel("Note title").waitFor();
  await reduced.page.waitForTimeout(500);
  assert.ok(
    !(await reduced.page.evaluate(() => document.body.innerText)).includes(
      "Could not be opened",
    ),
  );
  await reduced.context.close();
  log(
    "FE-08 Scenario H: Obsidian/Pearl/Sand themes captured, 390px layout had no overflow, dialog focus/escape keyboard behaviour passed, reduced-motion editor remained functional",
  );

  // =========================================================================
  // Scenario I: R1 boundary regressions — 101 notes, search/tags/lifecycle,
  // 115-entity picker search/continuation and cross-workspace isolation
  // =========================================================================
  const boundary = await freshPage("fe08-r1-boundary");
  await gotoNotes(boundary.page);
  await seedBoundaryNotesAndEntities(boundary.page);
  await boundary.page.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(boundary.page);
  await boundary.page.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  assert.equal(await boundary.page.getByTestId("note-card").count(), 50);
  assert.ok(
    (await boundary.page.evaluate(() => document.body.innerText)).includes(
      "101 notes",
    ),
    "Active total must reflect all 101 notes beyond the first page",
  );
  await boundary.page.getByRole("button", { name: "Load more notes" }).click();
  await boundary.page.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 100,
    null,
    { timeout: 10_000 },
  );
  await boundary.page.getByRole("button", { name: "Load more notes" }).click();
  await boundary.page.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 101,
    null,
    { timeout: 10_000 },
  );
  const noteHrefs = await boundary.page
    .getByTestId("note-card")
    .locator("a")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("href")));
  assert.equal(noteHrefs.length, 101);
  assert.equal(new Set(noteHrefs).size, 101, "Pages must not duplicate canonical note ids");
  assert.ok(noteHrefs.includes(`/notes/${IDS.boundaryNote}`));
  await boundary.page.getByTestId("notes-end").waitFor();
  assert.match(await boundary.page.getByTestId("notes-end").innerText(), /All 101 notes loaded/);

  await boundary.page.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(boundary.page);
  await boundary.page.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  assert.equal(
    await boundary.page.getByTestId("note-card").count(),
    50,
    "Reload must preserve bounded first-page retrieval",
  );
  await boundary.page.getByLabel("Search notes").fill("Unique boundary note phrase");
  await boundary.page.waitForTimeout(800);
  const boundarySearchCards = boundary.page.getByTestId("note-card");
  assert.equal(await boundarySearchCards.count(), 1);
  assert.ok(
    (await boundarySearchCards.first().innerText()).includes("Boundary note 000"),
    "Search must reach notes beyond the initial page",
  );
  await boundarySearchCards
    .first()
    .getByRole("link", { name: "Boundary note 000" })
    .click();
  await boundary.page.waitForURL(new RegExp(`/notes/${IDS.boundaryNote}$`), {
    timeout: 15_000,
  });
  await boundary.page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  assert.equal(await boundary.page.getByLabel("Note title").inputValue(), "Boundary note 000");

  await gotoNotes(boundary.page);
  const boundaryTagOptions = await boundary.page
    .getByLabel("Filter by tag")
    .locator("option")
    .allInnerTexts();
  assert.ok(
    boundaryTagOptions.includes("beyond-boundary-tag"),
    "Tag filter catalog must include tags from notes beyond the first page",
  );
  assert.ok(boundaryTagOptions.includes("archived-boundary-tag"));
  await boundary.page
    .getByLabel("Filter by tag")
    .selectOption("beyond-boundary-tag");
  await boundary.page.waitForTimeout(700);
  assert.equal(await boundary.page.getByTestId("note-card").count(), 1);
  assert.ok(
    (await boundary.page.getByTestId("note-card").first().innerText()).includes(
      "Boundary note 000",
    ),
  );
  await boundary.page.getByRole("button", { name: "Clear filters" }).click();
  await boundary.page.waitForTimeout(500);
  await boundary.page.getByLabel("Note status").selectOption("archived");
  await boundary.page.waitForTimeout(700);
  assert.equal(await boundary.page.getByTestId("note-card").count(), 1);
  assert.ok(
    (await boundary.page.getByTestId("note-card").first().innerText()).includes(
      "Archived boundary note",
    ),
    "Archived lifecycle view must find archived notes beyond the active pages",
  );
  await boundary.page.getByLabel("Note status").selectOption("active");
  await boundary.page.waitForTimeout(500);

  await boundary.page.getByRole("button", { name: "New note" }).click();
  await boundary.page.getByLabel("Note title").fill("Boundary entity association note");
  await boundary.page.getByRole("button", { name: "Create note" }).click();
  await boundary.page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  const associationNoteId = boundary.page.url().split("/").pop();
  await boundary.page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  const boundaryPicker = boundary.page.getByTestId("note-entity-picker");
  await boundaryPicker.getByRole("checkbox").first().waitFor({ timeout: 15_000 });
  const initialPickerCount = await boundaryPicker.getByRole("checkbox").count();
  await boundaryPicker.getByRole("button", { name: "Load more entities" }).click();
  await boundary.page.waitForFunction(
    (previous) =>
      document.querySelectorAll(
        '[data-testid="note-entity-picker"] input[type="checkbox"]',
      ).length > previous,
    initialPickerCount,
    { timeout: 10_000 },
  );
  const expandedPickerIds = await boundaryPicker
    .locator('input[type="checkbox"]')
    .evaluateAll((elements) => elements.map((element) => element.id));
  assert.equal(
    new Set(expandedPickerIds).size,
    expandedPickerIds.length,
    "Entity pages must not duplicate canonical UUIDs",
  );
  assert.ok(expandedPickerIds.length > initialPickerCount);
  await boundaryPicker.getByLabel("Filter entities").fill("Boundary observation 000");
  const boundaryTarget = boundaryPicker.getByRole("checkbox", {
    name: /Boundary observation 000/,
  });
  await boundaryTarget.waitFor({ timeout: 10_000 });
  await boundaryTarget.check();
  assert.equal(await boundaryTarget.isChecked(), true);
  await saveNowViaUi(boundary.page);
  const boundaryNotesStore = await readNotesStore(boundary.page);
  assert.ok(boundaryNotesStore.some((row) => row.id === associationNoteId));
  const boundaryEntityLinks = await readStore(boundary.page, "noteEntities");
  assert.ok(
    boundaryEntityLinks.some(
      (link) =>
        link.noteId === associationNoteId &&
        link.entityType === "observation" &&
        link.entityId === IDS.boundaryObservation,
    ),
    "Search-discovered entity beyond the initial graph page must persist canonically",
  );

  await boundary.page.goto(`${baseUrl}/observations/${IDS.boundaryObservation}`, {
    waitUntil: "networkidle",
  });
  await boundary.page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  const boundaryBacklinks = boundary.page.getByTestId("workspace-backlinks");
  await boundaryBacklinks.scrollIntoViewIfNeeded();
  await boundaryBacklinks
    .getByRole("link", { name: "Boundary entity association note" })
    .waitFor({ timeout: 15_000 });

  await boundary.page.goto(`${baseUrl}/notes/${associationNoteId}`, {
    waitUntil: "networkidle",
  });
  await boundary.page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  await boundary.page.waitForTimeout(600);
  const reloadedPicker = boundary.page.getByTestId("note-entity-picker");
  await reloadedPicker.getByRole("checkbox").first().waitFor({ timeout: 15_000 });
  await reloadedPicker.getByLabel("Filter entities").fill("Boundary observation 000");
  const reloadedTarget = reloadedPicker.getByRole("checkbox", {
    name: /Boundary observation 000/,
  });
  await reloadedTarget.waitFor({ timeout: 10_000 });
  assert.equal(await reloadedTarget.isChecked(), true);
  assert.ok(
    (
      await reloadedPicker
        .getByRole("list", { name: "Selected entities" })
        .innerText()
    ).includes("Boundary observation 000"),
  );

  await boundary.page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await boundary.page
    .locator('[aria-label="Graph counts"]')
    .waitFor({ timeout: 30_000 });
  await switchDemoSession(boundary.page, "Rowan");
  await gotoNotes(boundary.page);
  await boundary.page.getByText("No notes yet").waitFor({ timeout: 10_000 });
  assert.equal(await boundary.page.getByTestId("note-card").count(), 0);
  assert.ok(
    !(await boundary.page.evaluate(() => document.body.innerText)).includes(
      "Boundary note 000",
    ),
  );
  await boundary.page.getByRole("button", { name: "New note" }).click();
  await boundary.page.getByLabel("Note title").fill("Rowan boundary note");
  await boundary.page.getByRole("button", { name: "Create note" }).click();
  await boundary.page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await boundary.page.getByLabel("Note title").waitFor({ timeout: 15_000 });
  const rowanPicker = boundary.page.getByTestId("note-entity-picker");
  await rowanPicker.getByLabel("Filter entities").fill("Boundary observation 000");
  await rowanPicker
    .getByText("No entities match this filter.")
    .waitFor({ timeout: 10_000 });
  assert.equal(
    await rowanPicker
      .getByRole("checkbox", { name: /Boundary observation 000/ })
      .count(),
    0,
    "Workspace B entity search must not resolve workspace A entities",
  );
  await boundary.page.goto(`${baseUrl}/observations/${IDS.boundaryObservation}`, {
    waitUntil: "networkidle",
  });
  await boundary.page
    .getByRole("heading", { name: "Observation not found" })
    .waitFor({ timeout: 15_000 });
  assert.ok(
    !(await boundary.page.evaluate(() => document.body.innerText)).includes(
      "Boundary observation 000",
    ),
  );
  await boundary.context.close();
  log(
    "FE-08 Scenario I (R1): 101 notes paginated with canonical dedupe, search/tag/lifecycle discovery beyond first page, reload persistence; 115-entity picker pagination + workspace-wide search selected and persisted an association across reload; workspace B isolation and direct URL denial passed",
  );

  // =========================================================================
  // Scenario J: R2 concurrent mutations — cross-tab archive/restore/create,
  // outstanding-page mutation validation, auto-restart and accurate completion
  // =========================================================================
  const concurrency = await freshPage("fe08-r2-concurrency-a");
  const tabA = concurrency.page;
  const tabB = await concurrency.context.newPage();
  harness.watch(tabB, "fe08-r2-concurrency-b");
  await gotoNotes(tabA);
  await seedConcurrentNotes(tabA);
  await tabA.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(tabA);
  await tabA.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  await gotoNotes(tabB);
  await tabB.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  assert.equal(await tabA.getByTestId("note-card").count(), 50);
  assert.ok(
    (await tabA.evaluate(() => document.body.innerText)).includes("101 notes"),
  );

  const tabBCard100 = tabB
    .getByTestId("note-card")
    .filter({ hasText: "Concurrent note 100" });
  await tabBCard100
    .getByRole("button", { name: "Archive Concurrent note 100" })
    .click();
  await tabB
    .getByRole("dialog")
    .getByRole("button", { name: "Archive note" })
    .click();
  await tabA.waitForFunction(
    () => {
      const text = document.body.innerText ?? "";
      return text.includes("100 notes") && !text.includes("Concurrent note 100");
    },
    null,
    { timeout: 15_000 },
  );
  assert.equal(await tabA.getByTestId("note-card").count(), 50);
  await tabA.getByRole("button", { name: "Load more notes" }).click();
  await tabA.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 100,
    null,
    { timeout: 10_000 },
  );
  const afterArchiveHrefs = await tabA
    .getByTestId("note-card")
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(afterArchiveHrefs.length, 100);
  assert.equal(new Set(afterArchiveHrefs).size, 100);
  assert.ok(
    afterArchiveHrefs.includes("/notes/90000000-0000-4000-8000-000000000050"),
    "Record skipped by stale offset pagination must remain reachable after cross-tab archive",
  );
  assert.ok(
    !afterArchiveHrefs.includes("/notes/90000000-0000-4000-8000-000000000100"),
  );
  await tabA.getByTestId("notes-end").waitFor();
  assert.match(
    await tabA.getByTestId("notes-end").innerText(),
    /All 100 notes loaded/,
  );

  await tabA.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(tabA);
  await tabA.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  assert.equal(await tabA.getByTestId("note-card").count(), 50);
  await tabA.evaluate(() =>
    window.__SYMPOSIUM_DEMO__.workspace.holdNextListRead(),
  );
  await tabA.getByRole("button", { name: "Load more notes" }).click();
  await tabA.getByText("Loading more notes…").waitFor({ timeout: 10_000 });
  await archiveNoteDirectly(
    tabB,
    "90000000-0000-4000-8000-000000000090",
    "2026-12-21T00:00:00.000Z",
  );
  await tabA.evaluate(() =>
    window.__SYMPOSIUM_DEMO__.workspace.releaseListRead(),
  );
  await tabA.waitForFunction(
    () => {
      const text = document.body.innerText ?? "";
      return (
        text.includes("All 99 notes loaded.") &&
        !text.includes("Concurrent note 090")
      );
    },
    null,
    { timeout: 15_000 },
  );
  assert.equal(await tabA.getByTestId("note-card").count(), 99);
  const outstandingHrefs = await tabA
    .getByTestId("note-card")
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(new Set(outstandingHrefs).size, 99);
  assert.ok(
    outstandingHrefs.includes("/notes/90000000-0000-4000-8000-000000000050"),
  );
  assert.ok(
    outstandingHrefs.includes("/notes/90000000-0000-4000-8000-000000000000"),
  );
  assert.ok(
    !outstandingHrefs.includes("/notes/90000000-0000-4000-8000-000000000090"),
  );

  await tabB.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(tabB);
  await tabB.getByLabel("Note status").selectOption("archived");
  await tabB.waitForTimeout(700);
  const archived100 = tabB
    .getByTestId("note-card")
    .filter({ hasText: "Concurrent note 100" });
  await archived100.waitFor({ timeout: 10_000 });
  await archived100
    .getByRole("button", { name: "Restore Concurrent note 100" })
    .click();
  await tabA.waitForFunction(
    () => {
      const text = document.body.innerText ?? "";
      return text.includes("100 notes") && text.includes("Concurrent note 100");
    },
    null,
    { timeout: 15_000 },
  );

  await tabB.getByLabel("Note status").selectOption("active");
  await tabB.waitForTimeout(500);
  await tabB.getByRole("button", { name: "New note" }).click();
  await tabB.getByLabel("Note title").fill("Concurrent created note");
  await tabB.getByRole("button", { name: "Create note" }).click();
  await tabB.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await tabA.waitForFunction(
    () => {
      const text = document.body.innerText ?? "";
      return (
        text.includes("101 notes") && text.includes("Concurrent created note")
      );
    },
    null,
    { timeout: 15_000 },
  );
  await tabA.getByRole("button", { name: "Load more notes" }).click();
  await tabA.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 100,
    null,
    { timeout: 10_000 },
  );
  await tabA.getByRole("button", { name: "Load more notes" }).click();
  await tabA.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 101,
    null,
    { timeout: 10_000 },
  );
  const finalHrefs = await tabA
    .getByTestId("note-card")
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(finalHrefs.length, 101);
  assert.equal(new Set(finalHrefs).size, 101);
  assert.ok(
    finalHrefs.includes("/notes/90000000-0000-4000-8000-000000000050"),
  );
  assert.ok(
    finalHrefs.includes("/notes/90000000-0000-4000-8000-000000000000"),
  );
  assert.ok(
    !finalHrefs.includes("/notes/90000000-0000-4000-8000-000000000090"),
  );
  assert.match(
    await tabA.getByTestId("notes-end").innerText(),
    /All 101 notes loaded/,
  );
  await tabA.getByLabel("Note status").selectOption("archived");
  await tabA.waitForTimeout(700);
  assert.equal(await tabA.getByTestId("note-card").count(), 1);
  assert.ok(
    (await tabA.getByTestId("note-card").first().innerText()).includes(
      "Concurrent note 090",
    ),
    "Archived view must reflect the directly archived record after refresh",
  );
  await concurrency.context.close();
  log(
    "FE-08 Scenario J (R2): cross-tab archive reset the list and preserved the previously skipped record; mutation during a held outstanding page request triggered snapshot conflict, bounded auto-restart and accurate 99-note completion; restore/create broadcasts and archived lifecycle view converged to the persisted 101-note dataset",
  );

  // =========================================================================
  // Scenario K: R3 authoritative revision — 201 persisted notes with row 075
  // archived and row 125 restored below head timestamps; head/total unchanged
  // =========================================================================
  const later = await freshPage("fe08-r3-later-pages");
  const laterTabA = later.page;
  const laterTabB = await later.context.newPage();
  harness.watch(laterTabB, "fe08-r3-later-pages-b");
  await gotoNotes(laterTabA);
  await seedLaterNotes(laterTabA);
  await laterTabA.reload({ waitUntil: "networkidle" });
  await waitForNotesHeading(laterTabA);
  await laterTabA.getByTestId("note-card").first().waitFor({ timeout: 10_000 });
  assert.equal(await laterTabA.getByTestId("note-card").count(), 50);
  assert.ok(
    (await laterTabA.evaluate(() => document.body.innerText)).includes(
      "200 notes",
    ),
  );
  await laterTabA.getByRole("button", { name: "Load more notes" }).click();
  await laterTabA.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 100,
    null,
    { timeout: 10_000 },
  );
  await laterTabA.getByRole("button", { name: "Load more notes" }).click();
  await laterTabA.waitForFunction(
    () => document.querySelectorAll('[data-testid="note-card"]').length === 150,
    null,
    { timeout: 10_000 },
  );
  assert.ok(
    (await laterTabA.evaluate(() => document.body.innerText)).includes(
      "Later note 075",
    ),
  );
  assert.ok(
    !(await laterTabA.evaluate(() => document.body.innerText)).includes(
      "Later note 125",
    ),
  );

  await gotoNotes(laterTabB);
  await mutateLaterNotes(laterTabB);
  await laterTabA.getByRole("button", { name: "Load more notes" }).click();
  await laterTabA.waitForFunction(
    () => {
      const text = document.body.innerText ?? "";
      return (
        text.includes("All 200 notes loaded.") &&
        !text.includes("Later note 075")
      );
    },
    null,
    { timeout: 20_000 },
  );
  assert.equal(await laterTabA.getByTestId("note-card").count(), 200);
  const laterHrefs = await laterTabA
    .getByTestId("note-card")
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(laterHrefs.length, 200);
  assert.equal(new Set(laterHrefs).size, 200);
  assert.ok(
    laterHrefs.includes("/notes/90000000-0000-4000-8000-000000000125"),
    "Restored row 125 must be discovered after authoritative revision conflict",
  );
  assert.ok(
    !laterHrefs.includes("/notes/90000000-0000-4000-8000-000000000075"),
    "Archived row 075 must not remain visible after revision conflict",
  );
  await later.context.close();
  log(
    "FE-08 Scenario K (R3): 201 persisted notes (200 active, 125 archived); later-page archive 075 + restore 125 with unchanged first-page head/total and below-head increasing timestamps was rejected by authoritative revision conflict, auto-restarted to a coherent 200-note snapshot including 125 and excluding 075 with accurate completion",
  );

  await context.close();

  assert.equal(
    consoleErrors.length,
    0,
    `Console/page errors detected: ${consoleErrors.join("\n")}`,
  );
  console.log(`\nFE-08 verification completed: ${harness.results.length} groups passed, 0 console errors`);
} catch (error) {
  console.error("\nFE-08 verification failed:", error);
  console.error("Console errors:", consoleErrors);
  try {
    await shot(page, "fe08-failure.png");
  } catch {
    // Best-effort failure capture.
  }
  await browser.close();
  process.exit(1);
}

await browser.close();
