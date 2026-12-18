import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const IDS = {
  workspaceA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  userA: "11111111-1111-4111-8111-111111111111",
  light: "10000000-0000-4000-8000-000000000001",
  music: "10000000-0000-4000-8000-000000000002",
  selfLight: "10000000-0000-4000-8000-000000000011",
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
const page = await context.newPage();
const pageErrors = [];
const results = [];

page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("dialog", (dialog) => void dialog.accept());

const log = (message) => {
  results.push(message);
  console.log(`PASS ${message}`);
};

function ws() {
  return page.locator('[data-testid="observation-workspace"]:visible');
}

async function waitReady() {
  await page
    .locator(
      '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
    )
    .waitFor({ timeout: 15_000 });
  await page.waitForTimeout(420);
}

async function openWorkspace(id) {
  await page.goto(`${baseUrl}/observations/${id}`, {
    waitUntil: "networkidle",
  });
  await waitReady();
}

async function readStore(storeName) {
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

async function attachmentDataByteLength(id) {
  return page.evaluate(async (targetId) => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    if (!names[0]) return 0;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction("attachments", "readonly");
      const request = tx.objectStore("attachments").get(targetId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return record?.data?.byteLength ?? 0;
  }, id);
}

async function putStore(storeName, record) {
  await page.evaluate(
    async ({ store, value }) => {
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
        tx.objectStore(store).put(value);
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { store: storeName, value: record },
  );
}

async function deleteStoreKey(storeName, key) {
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

async function draftFiles() {
  return page.evaluate(() =>
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith("symposium.research.draft.v1"))
      .map((key) => ({
        key,
        value: JSON.parse(window.localStorage.getItem(key) ?? "null"),
      })),
  );
}

async function draftFor(slot) {
  const files = await draftFiles();
  return files.find((item) => item.key.endsWith(`:${slot}`)) ?? null;
}

async function waitForDraftWithText(slot, text, timeout = 4000) {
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

async function waitSaved() {
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="research-autosave-status"]')
        ?.getAttribute("data-status") === "saved",
    undefined,
    { timeout: 10000 },
  );
}

async function createEntry(title, body, saveName = "Save hypothesis") {
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill(title);
  await dialog
    .getByRole("textbox", { name: "Paragraph 1 text", exact: true })
    .fill(body);
  await dialog.getByRole("button", { name: saveName }).click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await ws().locator("article", { hasText: title }).first().waitFor({ timeout: 12000 });
}

const PARAGRAPH = {
  name: "Paragraph 1 text",
  exact: true,
};

try {
  // -------------------------------------------------------------------------
  // 1. Exact Codex autosave identity reproduction.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 autosave identity");
  await dialog.getByRole("textbox", PARAGRAPH).fill("First committed body");
  await waitForDraftWithText("new:hypothesis", "First committed body");
  const preCreateDraft = await draftFor("new:hypothesis");
  assert.ok(preCreateDraft);
  assert.equal(preCreateDraft.value.schemaVersion, 3);
  assert.equal(preCreateDraft.value.entryId, null);
  assert.equal(preCreateDraft.value.baseVersion, null);
  assert.ok(preCreateDraft.value.createIdempotencyKey);
  const creationKey = preCreateDraft.value.createIdempotencyKey;

  await waitSaved();
  let matching = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 autosave identity",
  );
  assert.equal(matching.length, 1);
  assert.equal(matching[0].version, 1);
  const originalId = matching[0].id;

  await dialog
    .getByRole("textbox", PARAGRAPH)
    .fill("Pending local body after creation");
  await waitForDraftWithText("new:hypothesis", "Pending local body after creation");
  const pendingDraft = await draftFor("new:hypothesis");
  assert.equal(pendingDraft.value.schemaVersion, 3);
  assert.equal(pendingDraft.value.entryId, originalId);
  assert.equal(pendingDraft.value.baseVersion, 1);
  assert.equal(pendingDraft.value.createIdempotencyKey, creationKey);
  assert.equal(pendingDraft.value.workspaceId, IDS.workspaceA);
  assert.equal(pendingDraft.value.userId, IDS.userA);
  assert.deepEqual(pendingDraft.value.entityRef, {
    type: "observation",
    id: IDS.light,
  });
  assert.equal(pendingDraft.value.type, "hypothesis");
  assert.ok(pendingDraft.value.draftId);

  // Reload before the next repository autosave fires.
  await page.reload({ waitUntil: "networkidle" });
  await waitReady();
  await ws().getByRole("button", { name: "New hypothesis" }).click();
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

  matching = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 autosave identity",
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
    (await draftFiles()).some((item) => item.key.endsWith(":new:hypothesis")),
    false,
  );
  log(
    "Autosave identity recovery keeps exactly one entry with the original UUID, updated content and version 1→2 progression",
  );

  // -------------------------------------------------------------------------
  // 2. Creation committed but response/identity persistence interrupted.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 interrupted response");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Committed before interrupted response");
  await waitForDraftWithText(
    "new:hypothesis",
    "Committed before interrupted response",
  );
  const interruptedDraft = await draftFor("new:hypothesis");
  const interruptedKey = interruptedDraft.value.createIdempotencyKey;
  await waitSaved();
  let interruptedEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 interrupted response",
  );
  assert.equal(interruptedEntries.length, 1);
  assert.equal(interruptedEntries[0].version, 1);
  const interruptedId = interruptedEntries[0].id;

  // Simulate the browser closing after commit but before the returned identity
  // was persisted: restore the original pre-identity draft with pending edits.
  await page.evaluate(
    ({ key, value, pendingText }) => {
      const next = JSON.parse(JSON.stringify(value));
      next.entryId = null;
      next.baseVersion = null;
      next.blocks = [
        {
          type: "paragraph",
          content: [{ type: "text", text: pendingText }],
        },
      ];
      next.savedAt = new Date().toISOString();
      window.localStorage.setItem(key, JSON.stringify(next));
    },
    {
      key: interruptedDraft.key,
      value: interruptedDraft.value,
      pendingText: "Pending edit after interrupted response",
    },
  );
  await page.reload({ waitUntil: "networkidle" });
  await waitReady();
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  const interruptedSave = dialog.getByRole("button", { name: "Save changes" });
  await interruptedSave.waitFor({ timeout: 8000 });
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
    "Pending edit after interrupted response",
  );
  assert.equal(await dialog.getByTestId("restored-draft-conflict").count(), 0);
  await interruptedSave.click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await page.waitForTimeout(300);
  interruptedEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 interrupted response",
  );
  assert.equal(interruptedEntries.length, 1);
  assert.equal(interruptedEntries[0].id, interruptedId);
  assert.equal(interruptedEntries[0].version, 2);
  assert.ok(
    JSON.stringify(interruptedEntries[0].content).includes(
      "Pending edit after interrupted response",
    ),
  );
  const resolvedKey = await page.evaluate(
    async ({ key }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction("idempotency", "readonly");
        const request = tx.objectStore("idempotency").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return rows.filter((row) => row.key === key).length;
    },
    { key: interruptedKey },
  );
  assert.equal(resolvedKey, 1);
  log(
    "Committed creation with an interrupted response recovers by idempotency resolution instead of creating a duplicate",
  );

  // -------------------------------------------------------------------------
  // 3. Rapid edits and explicit Save overlapping the autosave path.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 rapid and overlap");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Rapid alpha");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Rapid beta");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Rapid gamma final");
  await waitSaved();
  let rapidEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 rapid and overlap",
  );
  assert.equal(rapidEntries.length, 1);
  assert.equal(rapidEntries[0].version, 1);
  const rapidId = rapidEntries[0].id;
  assert.ok(JSON.stringify(rapidEntries[0].content).includes("Rapid gamma final"));
  assert.ok(!JSON.stringify(rapidEntries[0].content).includes("Rapid alpha"));

  await dialog
    .getByRole("textbox", PARAGRAPH)
    .fill("Explicit save overlapping autosave");
  await page.waitForTimeout(1400);
  const explicitButton = dialog.getByRole("button", { name: "Save changes" });
  await explicitButton.click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await page.waitForTimeout(300);
  rapidEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 rapid and overlap",
  );
  assert.equal(rapidEntries.length, 1);
  assert.equal(rapidEntries[0].id, rapidId);
  assert.equal(rapidEntries[0].version, 2);
  assert.ok(
    JSON.stringify(rapidEntries[0].content).includes(
      "Explicit save overlapping autosave",
    ),
  );
  log(
    "Rapid edits keep the latest intended content and an explicit Save racing autosave does not duplicate the entry",
  );

  // -------------------------------------------------------------------------
  // 4. Stale restored create-origin draft requires explicit resolution.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 stale restored creation");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Stale base v1");
  await waitSaved();
  let staleEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 stale restored creation",
  );
  const staleId = staleEntries[0].id;
  await dialog.getByRole("textbox", PARAGRAPH).fill("Local pending stale body");
  await waitForDraftWithText("new:hypothesis", "Local pending stale body");
  const staleDraft = await draftFor("new:hypothesis");
  assert.equal(staleDraft.value.entryId, staleId);
  assert.equal(staleDraft.value.baseVersion, 1);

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
    target.version = 2;
    target.content = {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "External newer v2 content" }],
          },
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
  }, staleId);

  await page.reload({ waitUntil: "networkidle" });
  await waitReady();
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByTestId("restored-draft-conflict").waitFor({ timeout: 8000 });
  const staleConflictText = await dialog
    .getByTestId("restored-draft-conflict")
    .innerText();
  assert.ok(staleConflictText.includes("v1"));
  assert.ok(staleConflictText.includes("v2"));
  assert.equal(
    await dialog.getByRole("button", { name: "Save changes" }).isDisabled(),
    true,
  );
  staleEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 stale restored creation",
  );
  assert.equal(staleEntries.length, 1);
  assert.equal(staleEntries[0].version, 2);
  assert.ok(JSON.stringify(staleEntries[0].content).includes("External newer v2 content"));
  assert.ok(!JSON.stringify(staleEntries[0].content).includes("Local pending stale body"));

  await dialog.getByRole("button", { name: "Keep my draft on latest" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await page.waitForTimeout(300);
  staleEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 stale restored creation",
  );
  assert.equal(staleEntries.length, 1);
  assert.equal(staleEntries[0].id, staleId);
  assert.equal(staleEntries[0].version, 3);
  assert.ok(JSON.stringify(staleEntries[0].content).includes("Local pending stale body"));
  log(
    "A stale restored draft from a create-origin entry conflicts explicitly and updates the original entry only after resolution",
  );

  // -------------------------------------------------------------------------
  // 5. Deleted entry is not silently resurrected on draft recovery.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 deleted restored creation");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Before deletion base");
  await waitSaved();
  const deletedEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 deleted restored creation",
  );
  const deletedId = deletedEntries[0].id;
  await dialog.getByRole("textbox", PARAGRAPH).fill("Pending draft before deletion");
  await waitForDraftWithText("new:hypothesis", "Pending draft before deletion");
  await deleteStoreKey("researchEntries", deletedId);
  await page.reload({ waitUntil: "networkidle" });
  await waitReady();
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page
    .getByRole("alert", { name: "Deleted research entry recovery" })
    .waitFor({ timeout: 8000 });
  assert.equal(
    (await readStore("researchEntries")).filter(
      (record) => record.title === "R2 deleted restored creation",
    ).length,
    0,
  );
  assert.ok(
    (await draftFiles()).some((item) =>
      JSON.stringify(item.value).includes("Pending draft before deletion"),
    ),
  );
  await dialog.getByRole("button", { name: "Save as new entry" }).click();
  await dialog.waitFor({ state: "detached", timeout: 12000 });
  await page.waitForTimeout(300);
  const recreatedEntries = (await readStore("researchEntries")).filter(
    (record) => record.title === "R2 deleted restored creation",
  );
  assert.equal(recreatedEntries.length, 1);
  assert.notEqual(recreatedEntries[0].id, deletedId);
  assert.ok(
    JSON.stringify(recreatedEntries[0].content).includes(
      "Pending draft before deletion",
    ),
  );
  log(
    "A deleted entry referenced by a create-origin draft is never resurrected; Save as new entry creates one explicitly confirmed replacement",
  );

  // -------------------------------------------------------------------------
  // 6. Codex-controlled Blob.arrayBuffer barrier attachment scenario.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.selfLight);
  await page.evaluate(() => {
    const original = Blob.prototype.arrayBuffer;
    window.__r2OriginalArrayBuffer = original;
    window.__r2Released = false;
    window.__r2Waiter = null;
    Blob.prototype.arrayBuffer = function patchedArrayBuffer() {
      if (window.__r2Released) return original.call(this);
      return new Promise((resolve, reject) => {
        window.__r2Waiter = () => original.call(this).then(resolve, reject);
      });
    };
  });
  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl4sAAAAASUVORK5CYII=",
    "base64",
  );
  await page.locator("#attachment-upload").setInputFiles({
    name: "r2-race.png",
    mimeType: "image/png",
    buffer: pngBytes,
  });
  await page.waitForFunction(() => typeof window.__r2Waiter === "function", undefined, {
    timeout: 8000,
  });
  const pendingAttachments = (await readStore("attachments")).filter(
    (row) => row.filename === "r2-race.png",
  );
  assert.equal(pendingAttachments.length, 1);
  assert.equal(pendingAttachments[0].state, "pending");
  assert.equal(pendingAttachments[0].data, undefined);
  const raceAttachmentId = pendingAttachments[0].id;
  assert.equal(await attachmentDataByteLength(raceAttachmentId), 0);

  // A second tab/removal deletes the pending intent while byte processing is paused.
  await deleteStoreKey("attachments", raceAttachmentId);
  assert.equal(
    (await readStore("attachments")).some((row) => row.id === raceAttachmentId),
    false,
  );

  await page.evaluate(() => {
    window.__r2Released = true;
    window.__r2Waiter?.();
  });
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="observation-workspace"]')
        ?.innerText.includes("removed before finalization"),
    undefined,
    { timeout: 8000 },
  );
  await page.waitForTimeout(700);
  const attachmentsAfterRace = await readStore("attachments");
  assert.equal(
    attachmentsAfterRace.some((row) => row.id === raceAttachmentId),
    false,
    "resumed finalization recreated the removed attachment",
  );
  assert.equal(await attachmentDataByteLength(raceAttachmentId), 0);
  assert.equal(
    attachmentsAfterRace.filter((row) => row.filename === "r2-race.png").length,
    0,
  );
  assert.equal(
    await page
      .locator('[data-attachment-id][data-attachment-state="ready"]')
      .filter({ hasText: "r2-race.png" })
      .count(),
    0,
  );
  await page.evaluate(() => {
    if (window.__r2OriginalArrayBuffer) {
      Blob.prototype.arrayBuffer = window.__r2OriginalArrayBuffer;
    }
  });

  // Control: a normal upload finalizes, and removal deletes the ready record.
  await page.locator("#attachment-upload").setInputFiles({
    name: "r2-ready.png",
    mimeType: "image/png",
    buffer: pngBytes,
  });
  const readyRow = page
    .locator('[data-attachment-id][data-attachment-state="ready"]')
    .filter({ hasText: "r2-ready.png" })
    .first();
  await readyRow.waitFor({ timeout: 12000 });
  const readyAttachment = (await readStore("attachments")).find(
    (row) => row.filename === "r2-ready.png",
  );
  assert.equal(readyAttachment?.state, "ready");
  assert.equal(await attachmentDataByteLength(readyAttachment.id), pngBytes.length);
  await ws().getByRole("button", { name: "Remove attachment r2-ready.png" }).click();
  await ws()
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm remove" })
    .click();
  await page.waitForTimeout(600);
  assert.equal(
    (await readStore("attachments")).some((row) => row.id === readyAttachment.id),
    false,
  );
  log(
    "Attachment removal during paused Blob.arrayBuffer finalization leaves the attachment and its binary content absent; normal upload/removal still work",
  );

  // -------------------------------------------------------------------------
  // 7. Malformed research metadata no longer crashes the list.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await createEntry("R2 valid beside malformed", "Valid body survives", "Save hypothesis");
  const malformedId = "77777777-7777-4777-8777-7777777777a1";
  const malformedRecord = {
    id: malformedId,
    workspaceId: IDS.workspaceA,
    createdBy: IDS.userA,
    entityType: "observation",
    entityId: IDS.light,
    entityRef: { type: "observation", id: IDS.light },
    type: "hypothesis",
    content: {
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "R2_PRIVATE_METADATA_CANARY" }],
          },
        ],
      },
    },
    title: "R2 private malformed title",
    version: 1,
    createdAt: "2026-12-17T10:00:00.000Z",
    updatedAt: null,
  };
  await putStore("researchEntries", malformedRecord);
  await page.reload({ waitUntil: "networkidle" });
  await waitReady();
  await ws()
    .locator("article", { hasText: "R2 valid beside malformed" })
    .first()
    .waitFor({ timeout: 10000 });
  const unavailableCard = ws().locator(`[data-unavailable-research="${malformedId}"]`);
  await unavailableCard.waitFor({ timeout: 10000 });
  assert.ok(
    (await unavailableCard.innerText()).includes("cannot be safely displayed"),
  );
  const html = await page.content();
  assert.ok(!html.includes("R2_PRIVATE_METADATA_CANARY"));
  assert.ok(!html.includes("R2 private malformed title"));
  const storedMalformed = (await readStore("researchEntries")).find(
    (row) => row.id === malformedId,
  );
  assert.deepEqual(storedMalformed, malformedRecord);
  log(
    "Malformed research metadata with a null timestamp is isolated as unavailable while valid entries remain accessible and raw records stay untouched",
  );

  // -------------------------------------------------------------------------
  // 8. Draft scope isolation: a copied draft cannot redirect into another entity.
  // -------------------------------------------------------------------------
  await openWorkspace(IDS.light);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#research-entry-title").fill("R2 entity scoped draft");
  await dialog.getByRole("textbox", PARAGRAPH).fill("Entity A pending body");
  await waitForDraftWithText("new:hypothesis", "Entity A pending body");
  const lightDraft = await draftFor("new:hypothesis");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog
    .getByRole("alertdialog")
    .getByRole("button", { name: "Keep draft & close" })
    .click();
  await dialog.waitFor({ state: "detached" });
  const copiedKey = `symposium.research.draft.v1:${IDS.workspaceA}:${IDS.userA}:observation:${IDS.music}:new:hypothesis`;
  await page.evaluate(
    ({ key, raw }) => window.localStorage.setItem(key, raw),
    { key: copiedKey, raw: JSON.stringify(lightDraft.value) },
  );
  await openWorkspace(IDS.music);
  await ws().getByRole("button", { name: "New hypothesis" }).click();
  dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.waitForTimeout(600);
  assert.equal(await dialog.getByText("Unsaved local draft restored").count(), 0);
  assert.equal(await dialog.locator("#research-entry-title").inputValue(), "");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(
    (await readStore("researchEntries")).filter(
      (record) => record.title === "R2 entity scoped draft",
    ).length,
    0,
  );
  const originalStillThere = await page.evaluate(
    ({ key, title }) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw).title === title : false;
    },
    { key: lightDraft.key, title: "R2 entity scoped draft" },
  );
  assert.equal(originalStillThere, true);
  log(
    "A draft copied into another entity's slot is rejected by scope validation and cannot redirect a pending save",
  );

  assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(" | ")}`);
  console.log(`\nFE-04-R2 browser verification passed (${results.length} groups).`);
} finally {
  await browser.close();
}
