import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "@playwright/test";

import { createHarness } from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-09");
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
  observationWave: "10000000-0000-4000-8000-000000000003",
  connectionWaveFourier: "20000000-0000-4000-8000-000000000003",
  boundaryChecklist: "95000000-0000-4000-8000-000000000000",
  boundaryObservation: "93000000-0000-4000-8000-000000000000",
};

function cachedListItems(entry) {
  if (Array.isArray(entry?.data?.items)) return entry.data.items;
  if (Array.isArray(entry?.data?.pages)) {
    return entry.data.pages.flatMap((page) =>
      Array.isArray(page?.items) ? page.items : [],
    );
  }
  return [];
}

function pad(value) {
  return String(value).padStart(2, "0");
}

async function seedLaterChecklists(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["checklists"], "readwrite");
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const pad12 = (index) => String(index).padStart(12, "0");
    const pad3 = (index) => String(index).padStart(3, "0");
    const stamp = (index) => new Date(base + index * 1000).toISOString();
    for (let index = 0; index <= 200; index += 1) {
      tx.objectStore("checklists").put({
        id: `95000000-0000-4000-8000-${pad12(index)}`,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        title: `Later checklist ${pad3(index)}`,
        description: `Later checklist description ${index}`,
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

async function mutateLaterChecklists(page) {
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
    const revisionKey = `dataset-revision:${workspaceId}:checklists`;
    const requestValue = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const mutate = async (checklistId, stamp, status) => {
      const tx = db.transaction(["checklists", "meta"], "readwrite");
      const checklistStore = tx.objectStore("checklists");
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
      const record = await requestValue(checklistStore.get(checklistId));
      if (!record) throw new Error(`Later checklist ${checklistId} not found`);
      record.status = status;
      record.version = record.version + 1;
      record.updatedAt = stamp;
      await requestValue(checklistStore.put(record));
      await requestValue(
        metaStore.put({
          key: revisionKey,
          value: {
            kind: "dataset-revision",
            workspaceId,
            dataset: "checklists",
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
      "95000000-0000-4000-8000-000000000075",
      "2026-12-20T09:01:15.500Z",
      "archived",
    );
    await mutate(
      "95000000-0000-4000-8000-000000000125",
      "2026-12-20T09:02:05.500Z",
      "active",
    );
    db.close();
  });
}

async function seedConcurrentChecklists(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(["checklists"], "readwrite");
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const pad12 = (index) => String(index).padStart(12, "0");
    const pad3 = (index) => String(index).padStart(3, "0");
    const stamp = (offsetSeconds) =>
      new Date(base + offsetSeconds * 1000).toISOString();
    for (let index = 0; index < 101; index += 1) {
      tx.objectStore("checklists").put({
        id: `95000000-0000-4000-8000-${pad12(index)}`,
        workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        createdBy: "11111111-1111-4111-8111-111111111111",
        title: `Concurrent checklist ${pad3(index)}`,
        description: `Concurrent checklist description ${index}`,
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

async function archiveChecklistDirectly(page, id, updatedAt) {
  await page.evaluate(
    async ({ checklistId, stamp }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(["checklists", "meta"], "readwrite");
      const store = tx.objectStore("checklists");
      const metaStore = tx.objectStore("meta");
      const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const revisionKey = `dataset-revision:${workspaceId}:checklists`;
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
        const request = store.get(checklistId);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!record) {
        throw new Error(`Checklist ${checklistId} not found for direct mutation`);
      }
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
            dataset: "checklists",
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
    { checklistId: id, stamp: updatedAt },
  );
}

async function seedBoundaryChecklistsAndEntities(page) {
  await page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(
      [
        "checklists",
        "checklistItems",
        "checklistItemEntities",
        "observations",
      ],
      "readwrite",
    );
    const base = Date.parse("2026-12-20T09:00:00.000Z");
    const padId = (index) => String(index).padStart(12, "0");
    const stamp = (offsetSeconds) =>
      new Date(base + offsetSeconds * 1000).toISOString();
    const workspaceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const userId = "11111111-1111-4111-8111-111111111111";
    for (let index = 0; index < 101; index += 1) {
      tx.objectStore("checklists").put({
        id: `95000000-0000-4000-8000-${padId(index)}`,
        workspaceId,
        createdBy: userId,
        title: `Boundary checklist ${String(index).padStart(3, "0")}`,
        description: `Boundary checklist description ${index}`,
        status: "active",
        version: 1,
        createdAt: stamp(index + 1),
        updatedAt: stamp(index + 1),
      });
    }
    tx.objectStore("checklists").put({
      id: "95000000-0000-4000-8000-000000000101",
      workspaceId,
      createdBy: userId,
      title: "Archived boundary checklist",
      description: "Archived checklist beyond the active pages",
      status: "archived",
      version: 1,
      createdAt: stamp(0),
      updatedAt: stamp(0),
    });
    const itemStamp = stamp(500);
    const putItem = (
      id,
      checklistId,
      title,
      archivedAt,
      entityType,
      entityId,
    ) => {
      tx.objectStore("checklistItems").put({
        id,
        workspaceId,
        checklistId,
        createdBy: userId,
        title,
        description: `Boundary item ${title}`,
        status: "todo",
        priority: "normal",
        dueAt: null,
        sortOrder: 1,
        completedAt: null,
        archivedAt,
        version: archivedAt ? 2 : 1,
        createdAt: itemStamp,
        updatedAt: itemStamp,
      });
      tx.objectStore("checklistItemEntities").put({
        key: `${id}:${entityType}:${entityId}`,
        workspaceId,
        itemId: id,
        entityType,
        entityId,
      });
    };
    putItem(
      "96000000-0000-4000-8000-000000000001",
      "95000000-0000-4000-8000-000000000000",
      "Boundary linked task",
      null,
      "observation",
      "10000000-0000-4000-8000-000000000005",
    );
    putItem(
      "96000000-0000-4000-8000-000000000002",
      "95000000-0000-4000-8000-000000000001",
      "Archived linked task",
      itemStamp,
      "observation",
      "10000000-0000-4000-8000-000000000005",
    );
    putItem(
      "96000000-0000-4000-8000-000000000003",
      "95000000-0000-4000-8000-000000000100",
      "Unrelated wave task",
      null,
      "observation",
      "10000000-0000-4000-8000-000000000003",
    );
    for (let index = 0; index < 115; index += 1) {
      const id = `93000000-0000-4000-8000-${padId(index)}`;
      const created =
        index === 0 ? "2026-12-10T00:00:00.000Z" : stamp(3600 + index);
      tx.objectStore("observations").put({
        id,
        workspaceId,
        createdBy: userId,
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

function toLocalInput(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function futureLocalInput() {
  const date = new Date();
  date.setDate(date.getDate() + 2);
  date.setHours(18, 30, 0, 0);
  return toLocalInput(date);
}

function pastLocalInput() {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  date.setHours(9, 0, 0, 0);
  return toLocalInput(date);
}

async function gotoChecklist(page) {
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Research tracking" }).waitFor({
    timeout: 20_000,
  });
}

async function waitForProgress(page, text) {
  await page.waitForFunction(
    (expected) =>
      (
        document.querySelector('[data-testid="checklist-progress"]')?.innerText ??
        ""
      )
        .replace(/\s+/g, " ")
        .includes(expected),
    text,
    { timeout: 12_000 },
  );
}

async function waitForSuccessStatus(page, text) {
  await page.waitForFunction(
    (expected) =>
      (document.body.innerText ?? "").includes(expected),
    text,
    { timeout: 12_000 },
  );
}

async function addItem(page, { title, description = "", priority, status, due, entity }) {
  await page.getByLabel("new task title").fill(title);
  if (description) await page.getByLabel("new task description").fill(description);
  if (status) await page.getByLabel("new task status").selectOption(status);
  if (priority) await page.getByLabel("new task priority").selectOption(priority);
  if (due) await page.getByLabel("new task due date in local time").fill(due);
  if (entity) {
    await page
      .getByTestId("new-entity-picker")
      .getByRole("checkbox", { name: new RegExp(entity) })
      .check();
  }
  await page.getByRole("button", { name: "Add task" }).click();
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: title })
    .waitFor({ timeout: 12_000 });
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
  await page.waitForTimeout(220);
}

async function switchDemoSession(page, displayName) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 30_000 });
  await openDemoControls(page);
  await page
    .locator("details")
    .filter({ hasText: "Demo" })
    .getByRole("button", { name: new RegExp(displayName) })
    .first()
    .click();
  await page.waitForTimeout(1000);
}

try {
  const futureDue = futureLocalInput();
  const pastDue = pastLocalInput();
  const { context, page } = await freshPage("fe09-main");
  await gotoChecklist(page);
  await page.getByText("No checklists yet").waitFor();
  await shot(page, "fe09-01-checklist-empty.png");
  log("FE-09 Scenario A1: empty Checklist state renders with create entry");

  // =========================================================================
  // Scenario A: create checklist/items, derived progress, exact due UTC, links
  // =========================================================================
  await page.getByRole("button", { name: "New checklist" }).click();
  await page.getByLabel("Checklist title").fill("Fourier revision plan");
  await page
    .getByLabel("Checklist description")
    .fill("Weekly tasks for the Fourier analysis milestone");
  await page.getByRole("button", { name: "Create checklist" }).click();
  await page.waitForURL(/\/checklist\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  const checklistId = page.url().split("/").pop();
  await page.getByRole("heading", { name: "Fourier revision plan" }).waitFor({
    timeout: 15_000,
  });
  await waitForProgress(page, "No items yet");
  assert.match(await page.getByTestId("checklist-progress").innerText(), /0%/);
  await shot(page, "fe09-02-checklist-detail-empty.png");

  await addItem(page, {
    title: "Re-read convolution notes",
    description: "Focus on theorem proofs",
    priority: "high",
    due: futureDue,
    entity: "Fourier Analysis",
  });
  await waitForProgress(page, "0 of 1 complete");
  await addItem(page, {
    title: "Write practice problems",
    description: "Three worked examples",
  });
  await waitForProgress(page, "0 of 2 complete");
  await addItem(page, {
    title: "Check convergence conditions",
    status: "in_progress",
    priority: "low",
    due: pastDue,
    entity: "Decomposing periodic disturbance",
  });
  await waitForProgress(page, "0 of 3 complete");

  const itemsAfterCreate = await readStore(page, "checklistItems");
  const storedChecklist = (
    await readStore(page, "checklists")
  ).find((row) => row.id === checklistId);
  assert.ok(storedChecklist);
  assert.equal(storedChecklist.workspaceId, IDS.workspaceA);
  assert.equal(storedChecklist.createdBy, IDS.userA);
  const firstItem = itemsAfterCreate.find(
    (row) => row.title === "Re-read convolution notes",
  );
  assert.ok(firstItem);
  assert.equal(firstItem.checklistId, checklistId);
  assert.equal(firstItem.status, "todo");
  assert.equal(firstItem.priority, "high");
  assert.equal(firstItem.sortOrder, 1);
  assert.equal(firstItem.completedAt, null);
  assert.equal(firstItem.dueAt, new Date(futureDue).toISOString());
  assert.ok(firstItem.dueAt.endsWith("Z"));
  const itemLinks = await readStore(page, "checklistItemEntities");
  assert.equal(
    itemLinks.filter((link) => link.itemId === firstItem.id).length,
    1,
  );
  const thirdItem = itemsAfterCreate.find(
    (row) => row.title === "Check convergence conditions",
  );
  assert.equal(thirdItem?.status, "in_progress");
  assert.equal(thirdItem?.sortOrder, 3);
  assert.equal(thirdItem?.dueAt, new Date(pastDue).toISOString());

  const thirdRow = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Check convergence conditions" });
  assert.match(await thirdRow.innerText(), /overdue/i);
  assert.match(await thirdRow.innerText(), /In progress/i);
  assert.match(await thirdRow.innerText(), /Low priority/i);
  const firstRow = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Re-read convolution notes" });
  assert.match(await firstRow.innerText(), /High priority/i);
  assert.ok(
    (await firstRow.innerText()).includes("Fourier Analysis"),
    "Linked entity title displayed from safe metadata",
  );
  await shot(page, "fe09-03-items.png");
  log(
    "FE-09 Scenario A2: checklist and three items created; derived progress, priority/status/overdue labels, entity links and local->UTC due dates verified in IndexedDB",
  );

  // Completion, undo, reopen.
  const toggleFirst = firstRow.getByRole("checkbox", {
    name: "Mark Re-read convolution notes complete",
  });
  await toggleFirst.click();
  await waitForProgress(page, "1 of 3 complete");
  assert.match(await page.getByTestId("checklist-progress").innerText(), /33%/);
  assert.equal(
    await firstRow
      .getByRole("checkbox", { name: "Reopen Re-read convolution notes" })
      .getAttribute("aria-checked"),
    "true",
  );
  const doneRecord = (
    await readStore(page, "checklistItems")
  ).find((row) => row.id === firstItem.id);
  assert.equal(doneRecord.status, "done");
  assert.ok(doneRecord.completedAt);
  assert.equal(doneRecord.version, 2);
  await page.getByRole("button", { name: "Undo" }).click();
  await waitForProgress(page, "0 of 3 complete");
  const undoRecord = (
    await readStore(page, "checklistItems")
  ).find((row) => row.id === firstItem.id);
  assert.equal(undoRecord.status, "todo");
  assert.equal(undoRecord.completedAt, null);
  assert.equal(undoRecord.version, 3);

  await firstRow
    .getByRole("checkbox", { name: "Mark Re-read convolution notes complete" })
    .click();
  await waitForProgress(page, "1 of 3 complete");
  await firstRow
    .getByRole("checkbox", { name: "Reopen Re-read convolution notes" })
    .click();
  await waitForProgress(page, "0 of 3 complete");
  await firstRow
    .getByRole("checkbox", { name: "Mark Re-read convolution notes complete" })
    .click();
  await waitForProgress(page, "1 of 3 complete");
  log(
    "FE-09 Scenario A3: completion, undo, reopen and re-complete updated persisted state, completedAt and derived progress consistently",
  );

  // Edit item 2 (title/status/priority/link) -> progress 2 of 3.
  const secondRow = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Write practice problems" });
  await secondRow.getByRole("button", { name: /Edit Write practice problems/ }).click();
  const editFormRow = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Edit task" });
  await editFormRow.getByLabel(/task title/).fill("Write three practice problems");
  await editFormRow.getByLabel(/task status/).selectOption("done");
  await editFormRow.getByLabel(/task priority/).selectOption("high");
  await editFormRow
    .getByTestId(/edit-.*-entity-picker/)
    .getByRole("checkbox", { name: /Wave Phenomena/ })
    .check();
  await editFormRow.getByRole("button", { name: "Save task" }).click();
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Write three practice problems" })
    .waitFor();
  await waitForProgress(page, "2 of 3 complete");
  assert.match(await page.getByTestId("checklist-progress").innerText(), /67%/);
  const editedSecond = (
    await readStore(page, "checklistItems")
  ).find((row) => row.title === "Write three practice problems");
  assert.ok(editedSecond);
  assert.equal(editedSecond.status, "done");
  assert.equal(editedSecond.priority, "high");
  assert.ok(editedSecond.completedAt);
  const editedLinks = (await readStore(page, "checklistItemEntities")).filter(
    (link) => link.itemId === editedSecond.id,
  );
  assert.equal(editedLinks.length, 1);

  // Reorder: move third item up, persist, reload.
  const orderBefore = (
    await readStore(page, "checklistItems")
  )
    .filter((row) => row.checklistId === checklistId && row.archivedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((row) => row.title);
  assert.deepEqual(orderBefore, [
    "Re-read convolution notes",
    "Write three practice problems",
    "Check convergence conditions",
  ]);
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Check convergence conditions" })
    .getByRole("button", { name: "Move Check convergence conditions up" })
    .click();
  await waitForSuccessStatus(page, "Reordered");
  const orderAfter = (
    await readStore(page, "checklistItems")
  )
    .filter((row) => row.checklistId === checklistId && row.archivedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((row) => row.title);
  assert.deepEqual(orderAfter, [
    "Re-read convolution notes",
    "Check convergence conditions",
    "Write three practice problems",
  ]);
  const checklistAfterReorder = (
    await readStore(page, "checklists")
  ).find((row) => row.id === checklistId);
  assert.equal(checklistAfterReorder.version, 2);
  assert.equal(
    checklistAfterReorder.status,
    "active",
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Fourier revision plan" }).waitFor({
    timeout: 15_000,
  });
  await page.waitForTimeout(600);
  const visibleOrder = await page
    .getByTestId("checklist-item")
    .locator("h3")
    .allInnerTexts();
  assert.deepEqual(visibleOrder, orderAfter);
  await waitForProgress(page, "2 of 3 complete");
  log(
    "FE-09 Scenario A4: item edit propagated links/completion; accessible reorder persisted sortOrder 1..3 and checklist version, survived reload with stable progress",
  );

  // Filters.
  await page.getByLabel("Filter tasks by status").selectOption("done");
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("checklist-item").count(), 2);
  const doneFilterText = await page.getByTestId("checklist-items").innerText();
  assert.ok(doneFilterText.includes("Write three practice problems"));
  assert.ok(doneFilterText.includes("Re-read convolution notes"));
  await page.getByLabel("Filter tasks by status").selectOption("all");
  await page.getByLabel("Filter tasks by priority").selectOption("high");
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("checklist-item").count(), 2);
  await page.getByLabel("Filter tasks by priority").selectOption("all");
  await page.getByLabel("Filter tasks by due date").selectOption("overdue");
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("checklist-item").count(), 1);
  assert.match(
    await page.getByTestId("checklist-item").first().innerText(),
    /Check convergence conditions/,
  );
  await page.getByLabel("Filter tasks by due date").selectOption("next7");
  await page.waitForTimeout(250);
  assert.equal(await page.getByTestId("checklist-item").count(), 1);
  assert.match(
    await page.getByTestId("checklist-item").first().innerText(),
    /Re-read convolution notes/,
  );
  await page.getByLabel("Search tasks").fill("practice");
  await page.getByLabel("Filter tasks by due date").selectOption("all");
  await page.waitForTimeout(300);
  assert.equal(await page.getByTestId("checklist-item").count(), 1);
  assert.match(
    await page.getByTestId("checklist-item").first().innerText(),
    /Write three practice problems/,
  );
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.getByTestId("checklist-item").count(), 3);
  log(
    "FE-09 Scenario A5: status, priority, overdue, next-7-days and search filters operate on persisted task state",
  );

  // Removal updates progress to 2 of 2 (100%) and preserves archived item links.
  const thirdRowReloaded = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Check convergence conditions" });
  await thirdRowReloaded
    .getByRole("button", { name: /Remove Check convergence conditions/ })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Remove task" })
    .click();
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Check convergence conditions" })
    .waitFor({ state: "detached" });
  await waitForProgress(page, "2 of 2 complete");
  assert.match(await page.getByTestId("checklist-progress").innerText(), /100%/);
  const archivedThird = (
    await readStore(page, "checklistItems")
  ).find((row) => row.title === "Check convergence conditions");
  assert.ok(archivedThird.archivedAt);
  assert.equal(
    (await readStore(page, "checklistItemEntities")).filter(
      (link) => link.itemId === archivedThird.id,
    ).length,
    1,
    "Archived item keeps its entity links without dangling removal",
  );
  await shot(page, "fe09-04-progress.png");

  // Reopen item2 -> 1 of 2 = 50%; verify after reload.
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Write three practice problems" })
    .getByRole("checkbox", { name: /Reopen Write three practice problems/ })
    .click();
  await waitForProgress(page, "1 of 2 complete");
  assert.match(await page.getByTestId("checklist-progress").innerText(), /50%/);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Fourier revision plan" }).waitFor();
  await waitForProgress(page, "1 of 2 complete");
  assert.equal(await page.getByTestId("checklist-item").count(), 2);
  log(
    "FE-09 Scenario A6: removal excluded task from progress (100%), preserved archived links; reopening persisted 1 of 2 (50%) across reload",
  );

  // Header edit.
  await page.getByLabel("Edit checklist title").fill("Fourier revision plan v2");
  await page
    .getByLabel("Edit checklist description")
    .fill("Updated weekly research tracking");
  await page.getByRole("button", { name: "Save checklist details" }).click();
  await page.getByText("Checklist details saved.").waitFor();
  const checklistAfterHeader = (
    await readStore(page, "checklists")
  ).find((row) => row.id === checklistId);
  assert.equal(checklistAfterHeader.title, "Fourier revision plan v2");
  assert.equal(checklistAfterHeader.version, 3);
  log("FE-09 Scenario A7: checklist title/description edit persisted with version bump");

  // =========================================================================
  // Scenario B: error recovery + idempotent retry on create
  // =========================================================================
  const itemsBeforeFailure = (
    await readStore(page, "checklistItems")
  ).filter((row) => row.checklistId === checklistId).length;
  await page.getByLabel("new task title").fill("Retry idempotent task");
  await page.evaluate(() => window.__SYMPOSIUM_DEMO__.workspace.failNextWrite());
  await page.getByRole("button", { name: "Add task" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: /Simulated save failure/i })
    .waitFor({ timeout: 10_000 });
  assert.equal(await page.getByLabel("new task title").inputValue(), "Retry idempotent task");
  assert.equal(
    (
      await readStore(page, "checklistItems")
    ).filter((row) => row.checklistId === checklistId).length,
    itemsBeforeFailure,
    "Failed create must not persist an item",
  );
  await page.getByRole("button", { name: "Add task" }).click();
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Retry idempotent task" })
    .waitFor();
  await page.waitForTimeout(500);
  assert.equal(
    (
      await readStore(page, "checklistItems")
    ).filter((row) => row.checklistId === checklistId).length,
    itemsBeforeFailure + 1,
    "Retry created exactly one item",
  );
  await waitForProgress(page, "1 of 3 complete");
  log(
    "FE-09 Scenario B: simulated create failure retained form draft and did not persist; retry reused idempotency key and created exactly one item",
  );

  // =========================================================================
  // Scenario C: stale/concurrent updates across two tabs
  // =========================================================================
  const page2 = await context.newPage();
  await page2.goto(`${baseUrl}/checklist/${checklistId}`, {
    waitUntil: "networkidle",
  });
  await page2.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor({
    timeout: 15_000,
  });
  await page2.waitForTimeout(600);

  const staleRowPage2 = page2
    .getByTestId("checklist-item")
    .filter({ hasText: "Write three practice problems" });
  await staleRowPage2
    .getByRole("button", { name: /Edit Write three practice problems/ })
    .click();
  // Page 1 changes the same item first.
  await page
    .getByTestId("checklist-item")
    .filter({ hasText: "Write three practice problems" })
    .getByRole("checkbox", { name: /Mark Write three practice problems complete/ })
    .click();
  await waitForProgress(page, "2 of 3 complete");
  // Page 2 saves stale edit -> conflict retained in form.
  const staleEdit = page2
    .getByTestId("checklist-item")
    .filter({ hasText: "Edit task" });
  await staleEdit.getByLabel(/task title/).fill("Stale overwrite attempt");
  await staleEdit.getByRole("button", { name: "Save task" }).click();
  await page2
    .getByRole("alert")
    .filter({ hasText: /modified elsewhere/i })
    .waitFor({ timeout: 10_000 });
  assert.equal(
    await staleEdit.getByLabel(/task title/).inputValue(),
    "Stale overwrite attempt",
    "Conflicting draft stays in the form",
  );
  const afterConflictItems = (await readStore(page2, "checklistItems")).filter(
    (row) => row.checklistId === checklistId,
  );
  const originalSecond = afterConflictItems.find(
    (row) => row.title === "Write three practice problems",
  );
  assert.ok(originalSecond, "Stale edit did not overwrite title");
  assert.equal(originalSecond.status, "done");
  assert.ok(!afterConflictItems.some((row) => row.title === "Stale overwrite attempt"));

  await page2
    .getByRole("alert")
    .filter({ hasText: /modified elsewhere/i })
    .getByRole("button", { name: "Reload latest" })
    .click();
  await page2.waitForTimeout(800);
  assert.equal(
    await page2.getByTestId("checklist-item").filter({ hasText: "Edit task" }).count(),
    0,
  );

  // Stale checklist-level reorder: page1 saves header (version bump); page2 stale reorder conflicts.
  await page.getByLabel("Edit checklist description").fill("Concurrent description update");
  await page.getByRole("button", { name: "Save checklist details" }).click();
  await page.getByText("Checklist details saved.").waitFor();
  await page2.waitForTimeout(400);
  await page2
    .getByTestId("checklist-item")
    .filter({ hasText: "Re-read convolution notes" })
    .getByRole("button", { name: "Move Re-read convolution notes down" })
    .click();
  await page2
    .getByRole("alert")
    .filter({ hasText: /changed elsewhere/i })
    .waitFor({ timeout: 10_000 });
  const orderAfterStaleReorder = (
    await readStore(page2, "checklistItems")
  )
    .filter((row) => row.checklistId === checklistId && row.archivedAt === null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((row) => row.title);
  assert.deepEqual(orderAfterStaleReorder, [
    "Re-read convolution notes",
    "Write three practice problems",
    "Retry idempotent task",
  ]);
  await page2
    .getByRole("alert")
    .filter({ hasText: /changed elsewhere/i })
    .getByRole("button", { name: "Reload latest" })
    .click();
  await page2.waitForTimeout(700);
  await page2.close();
  log(
    "FE-09 Scenario C: two-tab stale item edit and stale reorder both surfaced conflicts, kept drafts, and did not overwrite valid persisted state or order",
  );

  // =========================================================================
  // Scenario D: workspace backlinks, archive preview/restore, list lifecycle
  // =========================================================================
  await page.goto(
    `${baseUrl}/observations/${IDS.observationFourier}`,
    { waitUntil: "networkidle" },
  );
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  const backlinks = page.getByTestId("workspace-backlinks");
  await backlinks.scrollIntoViewIfNeeded();
  await backlinks
    .getByRole("link", { name: "Re-read convolution notes" })
    .waitFor();
  assert.ok((await backlinks.innerText()).includes("Fourier revision plan v2"));
  await page
    .getByRole("link", { name: "Re-read convolution notes" })
    .click();
  await page.waitForURL(new RegExp(`/checklist/${checklistId}$`), {
    timeout: 15_000,
  });
  await page.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor();

  await page.goto(
    `${baseUrl}/observations/${IDS.observationWave}`,
    { waitUntil: "networkidle" },
  );
  await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20_000 });
  await page
    .getByTestId("workspace-backlinks")
    .getByRole("link", { name: "Write three practice problems" })
    .waitFor();
  await page
    .getByTestId("workspace-backlinks")
    .getByRole("link", { name: "Write three practice problems" })
    .click();
  await page.waitForURL(new RegExp(`/checklist/${checklistId}$`), {
    timeout: 15_000,
  });
  await page.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor();

  // Archive from detail with confirmation preview.
  await page.getByRole("button", { name: "Archive checklist" }).click();
  const archiveDialog = page.getByRole("dialog");
  await archiveDialog.waitFor();
  await page.waitForTimeout(400);
  const previewText = await archiveDialog.innerText();
  assert.match(previewText, /3 items/i);
  assert.match(previewText, /2 complete/i);
  assert.match(previewText, /2 linked entities/i);
  await shot(page, "fe09-05-archive-preview.png");
  await archiveDialog.getByRole("button", { name: "Archive checklist" }).click();
  await page.waitForURL(/\/checklist$/, { timeout: 15_000 });
  await page.getByRole("heading", { name: "Research tracking" }).waitFor();
  await page.getByText("No active checklists").waitFor();
  const archivedCard = page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" });
  await archivedCard.waitFor();
  assert.match(await archivedCard.innerText(), /archived/i);
  await shot(page, "fe09-06-archived-list.png");

  await archivedCard
    .getByRole("link", { name: "Fourier revision plan v2" })
    .click();
  await page.waitForURL(new RegExp(`/checklist/${checklistId}$`), {
    timeout: 15_000,
  });
  await page.getByText("This checklist is archived and read-only").waitFor();
  assert.equal(await page.getByRole("button", { name: "Add task" }).count(), 0);
  assert.equal(
    await page.getByTestId("checklist-item").first().getByRole("checkbox").isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "Restore checklist" }).click();
  await page.getByText("Checklist restored.").waitFor();
  await page.getByRole("button", { name: "Add task" }).waitFor();
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Research tracking" }).waitFor();
  await page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" })
    .waitFor();

  // Archive from list preview, then restore from list.
  const activeCard = page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" });
  await activeCard
    .getByRole("button", { name: "Archive Fourier revision plan v2" })
    .click();
  const listDialog = page.getByRole("dialog");
  await listDialog.waitFor();
  await page.waitForTimeout(500);
  assert.match(await listDialog.innerText(), /3 items/i);
  assert.match(await listDialog.innerText(), /2 entity links/i);
  await listDialog.getByRole("button", { name: "Archive checklist" }).click();
  await page.waitForTimeout(900);
  await page.getByText("No active checklists").waitFor();
  const archivedAgain = page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" });
  await archivedAgain
    .getByRole("button", { name: "Restore Fourier revision plan v2" })
    .click();
  await page.waitForTimeout(900);
  await page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" })
    .waitFor();
  log(
    "FE-09 Scenario D: workspace backlinks linked to checklist detail; archive preview reported items/completion/links; detail and list archive/restore preserved items and links",
  );

  // =========================================================================
  // Scenario E: read failure recovery, actor/workspace isolation, cache scope
  // =========================================================================
  const cacheA = await queryCacheEntries(page);
  const checklistCacheA = cacheA.filter(
    (entry) =>
      Array.isArray(entry.queryKey) &&
      entry.queryKey[0] === "workspace" &&
      entry.queryKey[1] === "checklists" &&
      entry.queryKey[2] === IDS.workspaceA &&
      entry.queryKey[3] === IDS.userA &&
      entry.status === "success" &&
      cachedListItems(entry).length > 0,
  );
  assert.ok(
    checklistCacheA.length > 0,
    "Positive control: workspace A checklist list cache contains real data",
  );
  assert.ok(
    JSON.stringify(cacheA).includes("Fourier revision plan v2"),
    "Positive control: cached workspace A checklist data present before switch",
  );

  await switchDemoSession(page, "Rowan");
  await gotoChecklist(page);
  await page.getByText("No checklists yet").waitFor({ timeout: 10_000 });
  assert.equal(await page.getByTestId("checklist-card").count(), 0);
  assert.ok(
    !(await page.evaluate(() => document.body.innerText)).includes(
      "Fourier revision plan v2",
    ),
  );
  const cacheB = await queryCacheEntries(page);
  assert.ok(
    cacheB.some(
      (entry) =>
        Array.isArray(entry.queryKey) &&
        entry.queryKey[0] === "workspace" &&
        entry.queryKey[1] === "checklists" &&
        entry.queryKey[2] === IDS.workspaceB &&
        entry.queryKey[3] === IDS.userB &&
        entry.status === "success" &&
        (Array.isArray(entry.data?.items) ||
          Array.isArray(entry.data?.pages)),
    ),
    "Positive control: workspace B checklist query succeeded with response data",
  );
  assert.ok(!JSON.stringify(cacheB).includes("Fourier revision plan v2"));
  assert.ok(
    cacheB
      .filter((entry) =>
        JSON.stringify(entry.queryKey).includes(IDS.workspaceA),
      )
      .every((entry) => entry.data === null && entry.status !== "success"),
    "No populated workspace A query data may survive session switch",
  );

  await page.goto(`${baseUrl}/checklist/${checklistId}`, {
    waitUntil: "networkidle",
  });
  await page
    .getByRole("heading", { name: "This checklist could not be opened" })
    .waitFor({ timeout: 15_000 });
  assert.ok(
    !(await page.evaluate(() => document.body.innerText)).includes(
      "Fourier revision plan v2",
    ),
  );

  // Read failure recovery on list (same SPA runtime; no reload resetting the fault).
  await switchDemoSession(page, "Avery");
  await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Research notebook" }).waitFor();
  await page.evaluate(() => window.__SYMPOSIUM_DEMO__.workspace.failNextRead());
  await page.getByRole("link", { name: "Checklist", exact: true }).first().click();
  await page.getByRole("heading", { name: "Research tracking" }).waitFor();
  await page
    .getByRole("alert")
    .filter({ hasText: "Checklists could not be loaded" })
    .waitFor({ timeout: 12_000 });
  await page.getByRole("button", { name: "Retry" }).first().click();
  await page
    .getByTestId("checklist-card")
    .filter({ hasText: "Fourier revision plan v2" })
    .waitFor({ timeout: 10_000 });
  log(
    "FE-09 Scenario E: positive cache controls verified; session switch cleared populated data; direct URL denied; read failure recovered via Retry",
  );

  // =========================================================================
  // Scenario F: themes, mobile, keyboard, reduced motion
  // =========================================================================
  for (const [theme, file] of [
    ["Obsidian", "fe09-07-obsidian.png"],
    ["Pearl", "fe09-08-pearl.png"],
    ["Sand", "fe09-09-sand.png"],
  ]) {
    await setTheme(page, theme);
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.theme),
      theme.toLowerCase(),
    );
    await shot(page, file);
  }
  await setTheme(page, "Obsidian");
  await page.goto(`${baseUrl}/checklist/${checklistId}`, {
    waitUntil: "networkidle",
  });
  await page.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor();
  await page.waitForTimeout(500);
  await shot(page, "fe09-10-detail-obsidian.png");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor();
  await page.waitForTimeout(500);
  const mobileGeometry = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    progressVisible: Boolean(
      document.querySelector('[data-testid="checklist-progress"]'),
    ),
  }));
  assert.equal(
    mobileGeometry.scrollWidth <= mobileGeometry.innerWidth + 1,
    true,
    `No horizontal overflow at 390px (${JSON.stringify(mobileGeometry)})`,
  );
  assert.equal(mobileGeometry.progressVisible, true);
  await shot(page, "fe09-11-mobile.png");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await gotoChecklist(page);
  await page.getByRole("button", { name: "New checklist" }).click();
  await page.getByRole("dialog").waitFor();
  await page.waitForTimeout(200);
  assert.equal(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    ),
    true,
  );
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });

  // Keyboard toggle completion via Space on focused checkbox.
  await page.goto(`${baseUrl}/checklist/${checklistId}`, {
    waitUntil: "networkidle",
  });
  await page.getByRole("heading", { name: "Fourier revision plan v2" }).waitFor();
  const keyboardRow = page
    .getByTestId("checklist-item")
    .filter({ hasText: "Re-read convolution notes" });
  const keyboardCheckbox = keyboardRow.getByRole("checkbox");
  const wasChecked = await keyboardCheckbox.getAttribute("aria-checked");
  await keyboardCheckbox.focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(900);
  assert.notEqual(
    await keyboardRow.getByRole("checkbox").getAttribute("aria-checked"),
    wasChecked,
    "Keyboard Space toggles completion",
  );
  // Restore prior completion state for cleanliness.
  await keyboardRow.getByRole("checkbox").click();
  await page.waitForTimeout(600);

  const reduced = await freshPage("fe09-reduced", {
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 1000 },
  });
  await gotoChecklist(reduced.page);
  await reduced.page.getByRole("button", { name: "New checklist" }).click();
  await reduced.page.getByLabel("Checklist title").fill("Reduced motion checklist");
  await reduced.page.getByRole("button", { name: "Create checklist" }).click();
  await reduced.page.waitForURL(/\/checklist\/[0-9a-f-]{36}$/, {
    timeout: 15_000,
  });
  await reduced.page.getByRole("heading", { name: "Reduced motion checklist" }).waitFor();
  const reducedDuration = await reduced.page.evaluate(() => {
    const bar = document.querySelector('[role="progressbar"] > div');
    return bar ? getComputedStyle(bar).transitionDuration : "none";
  });
  assert.ok(
    reducedDuration === "none" ||
      Number.parseFloat(reducedDuration) <= 0.01,
    `Reduced-motion disables progress width transition (${reducedDuration})`,
  );
  await reduced.context.close();
  log(
    "FE-09 Scenario F: all three themes captured; mobile 390px had no overflow; dialog focus/Escape and keyboard completion toggle passed; reduced motion disabled progress transition",
  );

  // =========================================================================
  // Scenario G: R1 boundary regressions — 101 checklists, backlinks beyond
  // the old prefix, 115-entity checklist item picker and isolation
  // =========================================================================
  const boundary = await freshPage("fe09-r1-boundary");
  await gotoChecklist(boundary.page);
  await seedBoundaryChecklistsAndEntities(boundary.page);
  await boundary.page.reload({ waitUntil: "networkidle" });
  await boundary.page
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  await boundary.page
    .getByTestId("checklist-card")
    .first()
    .waitFor({ timeout: 10_000 });
  const activeSection = boundary.page.locator(
    'section[aria-labelledby="active-checklists-heading"]',
  );
  const archivedSection = boundary.page.locator(
    'section[aria-labelledby="archived-checklists-heading"]',
  );
  const activeCards = activeSection.getByTestId("checklist-card");
  assert.equal(await activeCards.count(), 50);
  assert.match(
    await activeSection
      .getByRole("heading", { name: /Active checklists/ })
      .innerText(),
    /101/,
  );
  assert.equal(await archivedSection.getByTestId("checklist-card").count(), 1);
  assert.ok(
    (await archivedSection.innerText()).includes("Archived boundary checklist"),
    "Archived lifecycle view must remain reachable without traversing active pages",
  );
  await boundary.page
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await boundary.page.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 100,
    null,
    { timeout: 10_000 },
  );
  await boundary.page
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await boundary.page.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 101,
    null,
    { timeout: 10_000 },
  );
  const checklistHrefs = await activeCards
    .locator("a")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("href")));
  assert.equal(checklistHrefs.length, 101);
  assert.equal(
    new Set(checklistHrefs).size,
    101,
    "Checklist pages must not duplicate canonical checklist ids",
  );
  assert.ok(checklistHrefs.includes(`/checklist/${IDS.boundaryChecklist}`));
  await boundary.page.getByTestId("checklists-active-end").waitFor();
  assert.match(
    await boundary.page.getByTestId("checklists-active-end").innerText(),
    /All 101 active checklists loaded/,
  );

  await boundary.page.reload({ waitUntil: "networkidle" });
  await boundary.page
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  await boundary.page
    .getByTestId("checklist-card")
    .first()
    .waitFor({ timeout: 10_000 });
  assert.equal(await activeCards.count(), 50);
  await boundary.page
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await boundary.page.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 100,
    null,
    { timeout: 10_000 },
  );
  await boundary.page
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await boundary.page.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 101,
    null,
    { timeout: 10_000 },
  );

  await boundary.page.goto(
    `${baseUrl}/observations/${IDS.observationFourier}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { level: 1 })
    .waitFor({ timeout: 20_000 });
  const boundaryBacklinks = boundary.page.getByTestId("workspace-backlinks");
  await boundaryBacklinks.scrollIntoViewIfNeeded();
  await boundaryBacklinks
    .getByRole("link", { name: "Boundary linked task" })
    .waitFor({ timeout: 15_000 });
  assert.ok(!(await boundaryBacklinks.innerText()).includes("Archived linked task"));
  await boundaryBacklinks
    .getByRole("link", { name: "Boundary linked task" })
    .click();
  await boundary.page.waitForURL(/\/checklist\/95000000-0000-4000-8000-000000000000$/, {
    timeout: 15_000,
  });
  await boundary.page
    .getByRole("heading", { name: "Boundary checklist 000" })
    .waitFor({ timeout: 15_000 });
  await boundary.page
    .getByTestId("checklist-item")
    .filter({ hasText: "Boundary linked task" })
    .waitFor({ timeout: 10_000 });
  await boundary.page.reload({ waitUntil: "networkidle" });
  await boundary.page
    .getByRole("heading", { name: "Boundary checklist 000" })
    .waitFor({ timeout: 15_000 });
  await boundary.page
    .getByTestId("checklist-item")
    .filter({ hasText: "Boundary linked task" })
    .waitFor({ timeout: 10_000 });
  await boundary.page.goto(
    `${baseUrl}/observations/${IDS.observationFourier}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { level: 1 })
    .waitFor({ timeout: 20_000 });
  await boundary.page
    .getByTestId("workspace-backlinks")
    .getByRole("link", { name: "Boundary linked task" })
    .waitFor({ timeout: 15_000 });

  await boundary.page.goto(
    `${baseUrl}/observations/${IDS.observationWave}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { level: 1 })
    .waitFor({ timeout: 20_000 });
  const waveBacklinks = boundary.page.getByTestId("workspace-backlinks");
  await waveBacklinks
    .getByRole("link", { name: "Unrelated wave task" })
    .waitFor({ timeout: 15_000 });
  assert.ok(
    !(await waveBacklinks.innerText()).includes("Boundary linked task"),
    "Unrelated task links must not appear for another entity",
  );

  await boundary.page.goto(
    `${baseUrl}/checklist/${IDS.boundaryChecklist}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { name: "Boundary checklist 000" })
    .waitFor({ timeout: 15_000 });
  await boundary.page.getByLabel("new task title").fill("Boundary entity task");
  const boundaryNewPicker = boundary.page.getByTestId("new-entity-picker");
  await boundaryNewPicker.getByLabel("Filter entities").fill("Boundary observation 000");
  const boundaryNewTarget = boundaryNewPicker.getByRole("checkbox", {
    name: /Boundary observation 000/,
  });
  await boundaryNewTarget.waitFor({ timeout: 10_000 });
  await boundaryNewTarget.check();
  await boundary.page.getByRole("button", { name: "Add task" }).click();
  const entityTaskRow = boundary.page
    .getByTestId("checklist-item")
    .filter({ hasText: "Boundary entity task" });
  await entityTaskRow.waitFor({ timeout: 12_000 });
  const boundaryItems = await readStore(boundary.page, "checklistItems");
  const boundaryEntityTask = boundaryItems.find(
    (row) => row.title === "Boundary entity task",
  );
  assert.ok(boundaryEntityTask);
  const boundaryItemLinks = await readStore(
    boundary.page,
    "checklistItemEntities",
  );
  assert.ok(
    boundaryItemLinks.some(
      (link) =>
        link.itemId === boundaryEntityTask.id &&
        link.entityType === "observation" &&
        link.entityId === IDS.boundaryObservation,
    ),
    "Search-discovered entity beyond the initial graph page must persist as a canonical task link",
  );

  await boundary.page.reload({ waitUntil: "networkidle" });
  await boundary.page
    .getByRole("heading", { name: "Boundary checklist 000" })
    .waitFor({ timeout: 15_000 });
  const reloadedTaskRow = boundary.page
    .getByTestId("checklist-item")
    .filter({ hasText: "Boundary entity task" });
  await reloadedTaskRow.waitFor({ timeout: 10_000 });
  await reloadedTaskRow
    .getByRole("button", { name: /Edit Boundary entity task/ })
    .click();
  const reloadedEditRow = boundary.page
    .getByTestId("checklist-item")
    .filter({ hasText: "Edit task" });
  const reloadedEditPicker = reloadedEditRow.getByTestId(/edit-.*-entity-picker/);
  await reloadedEditPicker
    .getByLabel("Filter entities")
    .fill("Boundary observation 000");
  const reloadedEditTarget = reloadedEditPicker.getByRole("checkbox", {
    name: /Boundary observation 000/,
  });
  await reloadedEditTarget.waitFor({ timeout: 10_000 });
  assert.equal(await reloadedEditTarget.isChecked(), true);

  await boundary.page.goto(
    `${baseUrl}/observations/${IDS.boundaryObservation}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { level: 1 })
    .waitFor({ timeout: 20_000 });
  const taskBacklinks = boundary.page.getByTestId("workspace-backlinks");
  await taskBacklinks.scrollIntoViewIfNeeded();
  await taskBacklinks
    .getByRole("link", { name: "Boundary entity task" })
    .waitFor({ timeout: 15_000 });

  await switchDemoSession(boundary.page, "Rowan");
  await gotoChecklist(boundary.page);
  await boundary.page.getByText("No checklists yet").waitFor({ timeout: 10_000 });
  assert.equal(await boundary.page.getByTestId("checklist-card").count(), 0);
  assert.ok(
    !(await boundary.page.evaluate(() => document.body.innerText)).includes(
      "Boundary checklist 000",
    ),
  );
  await boundary.page.goto(
    `${baseUrl}/checklist/${IDS.boundaryChecklist}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { name: "This checklist could not be opened" })
    .waitFor({ timeout: 15_000 });
  assert.ok(
    !(await boundary.page.evaluate(() => document.body.innerText)).includes(
      "Boundary checklist 000",
    ),
  );
  await boundary.page.goto(
    `${baseUrl}/observations/${IDS.boundaryObservation}`,
    { waitUntil: "networkidle" },
  );
  await boundary.page
    .getByRole("heading", { name: "Observation not found" })
    .waitFor({ timeout: 15_000 });
  await boundary.context.close();
  log(
    "FE-09 Scenario G (R1): 101 checklists paginated with canonical dedupe and lifecycle grouping; linked task in oldest checklist surfaced, navigated, reloaded and unrelated/archived links excluded; 115-entity picker search associated a persisted checklist task across reload; workspace B isolation passed",
  );

  // =========================================================================
  // Scenario H: R2 concurrent mutations — cross-tab archive/restore/create,
  // outstanding-page mutation validation, auto-restart and accurate totals
  // =========================================================================
  const concurrency = await freshPage("fe09-r2-concurrency-a");
  const tabA = concurrency.page;
  const tabB = await concurrency.context.newPage();
  harness.watch(tabB, "fe09-r2-concurrency-b");
  await gotoChecklist(tabA);
  await seedConcurrentChecklists(tabA);
  await tabA.reload({ waitUntil: "networkidle" });
  await tabA
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  await tabA
    .getByTestId("checklist-card")
    .first()
    .waitFor({ timeout: 10_000 });
  await gotoChecklist(tabB);
  await tabB
    .getByTestId("checklist-card")
    .first()
    .waitFor({ timeout: 10_000 });
  const activeSectionA = tabA.locator(
    'section[aria-labelledby="active-checklists-heading"]',
  );
  const archivedSectionA = tabA.locator(
    'section[aria-labelledby="archived-checklists-heading"]',
  );
  const activeCardsA = activeSectionA.getByTestId("checklist-card");
  assert.equal(await activeCardsA.count(), 50);
  assert.match(
    await activeSectionA
      .getByRole("heading", { name: /Active checklists/ })
      .innerText(),
    /101/,
  );

  const tabBCard100 = tabB
    .getByTestId("checklist-card")
    .filter({ hasText: "Concurrent checklist 100" });
  await tabBCard100
    .getByRole("button", { name: "Archive Concurrent checklist 100" })
    .click();
  await tabB
    .getByRole("dialog")
    .getByRole("button", { name: "Archive checklist" })
    .click();
  await tabA.waitForFunction(
    () => {
      const section = document.querySelector(
        'section[aria-labelledby="active-checklists-heading"]',
      );
      const text = (section?.innerText ?? "").toLowerCase();
      return (
        text.includes("active checklists (100)") &&
        !text.includes("concurrent checklist 100")
      );
    },
    null,
    { timeout: 15_000 },
  );
  assert.equal(await activeCardsA.count(), 50);
  await tabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await tabA.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 100,
    null,
    { timeout: 10_000 },
  );
  const afterArchiveHrefs = await activeCardsA
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(afterArchiveHrefs.length, 100);
  assert.equal(new Set(afterArchiveHrefs).size, 100);
  assert.ok(
    afterArchiveHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000050",
    ),
    "Checklist skipped by stale offsets must remain reachable after cross-tab archive",
  );
  assert.ok(
    !afterArchiveHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000100",
    ),
  );
  await tabA.getByTestId("checklists-active-end").waitFor();
  assert.match(
    await tabA.getByTestId("checklists-active-end").innerText(),
    /All 100 active checklists loaded/,
  );

  await tabA.reload({ waitUntil: "networkidle" });
  await tabA
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  await tabA
    .getByTestId("checklist-card")
    .first()
    .waitFor({ timeout: 10_000 });
  assert.equal(await activeCardsA.count(), 50);
  await tabA.evaluate(() =>
    window.__SYMPOSIUM_DEMO__.workspace.holdNextListRead(),
  );
  await tabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await tabA
    .getByText("Loading more active checklists…")
    .waitFor({ timeout: 10_000 });
  await archiveChecklistDirectly(
    tabB,
    "95000000-0000-4000-8000-000000000090",
    "2026-12-21T00:00:00.000Z",
  );
  await tabA.evaluate(() =>
    window.__SYMPOSIUM_DEMO__.workspace.releaseListRead(),
  );
  await tabA.waitForFunction(
    () => {
      const section = document.querySelector(
        'section[aria-labelledby="active-checklists-heading"]',
      );
      const text = (section?.innerText ?? "").toLowerCase();
      return (
        text.includes("all 99 active checklists loaded.") &&
        !text.includes("concurrent checklist 090")
      );
    },
    null,
    { timeout: 15_000 },
  );
  assert.equal(await activeCardsA.count(), 99);
  const outstandingHrefs = await activeCardsA
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(new Set(outstandingHrefs).size, 99);
  assert.ok(
    outstandingHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000050",
    ),
  );
  assert.ok(
    outstandingHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000000",
    ),
  );
  assert.ok(
    !outstandingHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000090",
    ),
  );

  await tabB.reload({ waitUntil: "networkidle" });
  await tabB
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  const archived100Card = tabB
    .getByTestId("checklist-card")
    .filter({ hasText: "Concurrent checklist 100" });
  await archived100Card.waitFor({ timeout: 10_000 });
  await archived100Card
    .getByRole("button", { name: "Restore Concurrent checklist 100" })
    .click();
  await tabA.waitForFunction(
    () => {
      const active = (
        document.querySelector(
          'section[aria-labelledby="active-checklists-heading"]',
        )?.innerText ?? ""
      ).toLowerCase();
      return (
        active.includes("active checklists (100)") &&
        active.includes("concurrent checklist 100")
      );
    },
    null,
    { timeout: 15_000 },
  );

  await tabB.getByRole("button", { name: "New checklist" }).click();
  await tabB.getByLabel("Checklist title").fill("Concurrent created checklist");
  await tabB.getByRole("button", { name: "Create checklist" }).click();
  await tabB.waitForURL(/\/checklist\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await tabA.waitForFunction(
    () => {
      const active = (
        document.querySelector(
          'section[aria-labelledby="active-checklists-heading"]',
        )?.innerText ?? ""
      ).toLowerCase();
      return (
        active.includes("active checklists (101)") &&
        active.includes("concurrent created checklist")
      );
    },
    null,
    { timeout: 15_000 },
  );
  await tabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await tabA.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 100,
    null,
    { timeout: 10_000 },
  );
  await tabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await tabA.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 101,
    null,
    { timeout: 10_000 },
  );
  const finalHrefs = await activeCardsA
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(finalHrefs.length, 101);
  assert.equal(new Set(finalHrefs).size, 101);
  assert.ok(
    finalHrefs.includes("/checklist/95000000-0000-4000-8000-000000000050"),
  );
  assert.ok(
    finalHrefs.includes("/checklist/95000000-0000-4000-8000-000000000000"),
  );
  assert.ok(
    !finalHrefs.includes("/checklist/95000000-0000-4000-8000-000000000090"),
  );
  assert.match(
    await tabA.getByTestId("checklists-active-end").innerText(),
    /All 101 active checklists loaded/,
  );
  assert.equal(
    await archivedSectionA.getByTestId("checklist-card").count(),
    1,
  );
  assert.ok(
    (await archivedSectionA.innerText()).includes("Concurrent checklist 090"),
    "Archived checklist group must reflect the directly archived record",
  );
  await concurrency.context.close();
  log(
    "FE-09 Scenario H (R2): cross-tab archive reset active pagination and preserved record 050; mutation during a held outstanding page request triggered snapshot conflict, bounded auto-restart and accurate 99-checklist completion; restore/create broadcasts and archived grouping converged to the persisted 101-checklist dataset",
  );

  // =========================================================================
  // Scenario I: R3 authoritative revision — 201 persisted checklists with row
  // 075 archived and row 125 restored below head timestamps
  // =========================================================================
  const later = await freshPage("fe09-r3-later-pages");
  const laterTabA = later.page;
  const laterTabB = await later.context.newPage();
  harness.watch(laterTabB, "fe09-r3-later-pages-b");
  await gotoChecklist(laterTabA);
  await seedLaterChecklists(laterTabA);
  await laterTabA.reload({ waitUntil: "networkidle" });
  await laterTabA
    .getByRole("heading", { name: "Research tracking" })
    .waitFor({ timeout: 20_000 });
  const laterActiveSection = laterTabA.locator(
    'section[aria-labelledby="active-checklists-heading"]',
  );
  const laterActiveCards = laterActiveSection.getByTestId("checklist-card");
  await laterActiveCards.first().waitFor({ timeout: 10_000 });
  assert.equal(await laterActiveCards.count(), 50);
  assert.match(
    await laterActiveSection
      .getByRole("heading", { name: /Active checklists/ })
      .innerText(),
    /200/,
  );
  await laterTabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await laterTabA.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 100,
    null,
    { timeout: 10_000 },
  );
  await laterTabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await laterTabA.waitForFunction(
    () =>
      document.querySelectorAll(
        'section[aria-labelledby="active-checklists-heading"] [data-testid="checklist-card"]',
      ).length === 150,
    null,
    { timeout: 10_000 },
  );
  assert.ok((await laterActiveSection.innerText()).includes("Later checklist 075"));
  assert.ok(!(await laterActiveSection.innerText()).includes("Later checklist 125"));

  await gotoChecklist(laterTabB);
  await mutateLaterChecklists(laterTabB);
  await laterTabA
    .getByRole("button", { name: "Load more active checklists" })
    .click();
  await laterTabA.waitForFunction(
    () => {
      const section = document.querySelector(
        'section[aria-labelledby="active-checklists-heading"]',
      );
      const text = (section?.innerText ?? "").toLowerCase();
      return (
        text.includes("all 200 active checklists loaded.") &&
        !text.includes("later checklist 075")
      );
    },
    null,
    { timeout: 20_000 },
  );
  assert.equal(await laterActiveCards.count(), 200);
  const laterHrefs = await laterActiveCards
    .locator("a")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("href")),
    );
  assert.equal(laterHrefs.length, 200);
  assert.equal(new Set(laterHrefs).size, 200);
  assert.ok(
    laterHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000125",
    ),
    "Restored checklist 125 must be discovered after revision conflict",
  );
  assert.ok(
    !laterHrefs.includes(
      "/checklist/95000000-0000-4000-8000-000000000075",
    ),
    "Archived checklist 075 must not remain visible after revision conflict",
  );
  await later.context.close();
  log(
    "FE-09 Scenario I (R3): 201 persisted checklists (200 active, 125 archived); later-page archive 075 + restore 125 with unchanged head/total and below-head increasing timestamps was rejected by authoritative revision conflict, auto-restarted to a coherent 200-checklist snapshot including 125 and excluding 075 with accurate completion",
  );

  await context.close();
  assert.equal(
    consoleErrors.length,
    0,
    `Console/page errors detected: ${consoleErrors.join("\n")}`,
  );
  console.log(
    `\nFE-09 verification completed: ${harness.results.length} groups passed, 0 console errors`,
  );
} catch (error) {
  console.error("\nFE-09 verification failed:", error);
  console.error("Console errors:", consoleErrors);
  try {
    await shot(page, "fe09-failure.png");
  } catch {
    // Best-effort failure capture.
  }
  await browser.close();
  process.exit(1);
}

await browser.close();
