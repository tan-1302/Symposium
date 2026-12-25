import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "@playwright/test";

import {
  IDS,
  PERF_HARDWARE,
  WORKLOAD_SPECS,
  createHarness,
  seedWorkloadGraph,
  syntheticConnectionId,
  syntheticNodeId,
  expectedCanvasProjection,
  mergeCachedPages,
  computeExpectedFocusProjection,
  waitForReactFlowReadiness,
  measurePan,
  measureZoom,
  selectNode,
} from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-07-r1");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, shotDir);
const {
  consoleErrors,
  results,
  log,
  freshPage,
  waitForGraph,
  gotoPlayground,
  waitForCounts,
  readStore,
  readStores,
  queryCacheEntries,
  queryCacheText,
  graphCacheEntry,
  openDemoControls,
  switchSession,
  switchView,
  shot,
} = harness;

const perfResults = {};

async function pageStatus(page) {
  return page.evaluate(() => {
    const element = document.querySelector('[data-testid="graph-page-status"]');
    if (!element) return null;
    return {
      loadedNodes: Number(element.getAttribute("data-loaded-nodes")),
      totalNodes: Number(element.getAttribute("data-total-nodes")),
      loadedRelationships: Number(
        element.getAttribute("data-loaded-relationships"),
      ),
      totalRelationships: Number(
        element.getAttribute("data-total-relationships"),
      ),
      hasNextPage: element.getAttribute("data-has-next-page") === "true",
      partial: element.getAttribute("data-partial") === "true",
      scope: element.getAttribute("data-scope"),
      text: element.textContent?.replace(/\s+/g, " ").trim() ?? "",
    };
  });
}

async function waitForStatus(page, predicate, argument, timeout = 30_000) {
  try {
    await page.waitForFunction(
      ({ predicateSource, argument }) => {
        const element = document.querySelector(
          '[data-testid="graph-page-status"]',
        );
        if (!element) return false;
        const data = {
          loadedNodes: Number(element.getAttribute("data-loaded-nodes")),
          totalNodes: Number(element.getAttribute("data-total-nodes")),
          loadedRelationships: Number(
            element.getAttribute("data-loaded-relationships"),
          ),
          totalRelationships: Number(
            element.getAttribute("data-total-relationships"),
          ),
          hasNextPage: element.getAttribute("data-has-next-page") === "true",
          partial: element.getAttribute("data-partial") === "true",
          scope: element.getAttribute("data-scope"),
        };
        // eslint-disable-next-line no-new-func
        return Boolean(new Function("data", "arg", `return (${predicateSource})(data, arg)`)(data, argument));
      },
      { predicateSource: predicate.toString(), argument },
      { timeout },
    );
  } catch (error) {
    const actual = await pageStatus(page);
    throw new Error(
      `Status wait timeout: predicate=${predicate.toString()} arg=${JSON.stringify(argument)} actual=${JSON.stringify(actual)} (${error.message})`,
    );
  }
}

async function waitForMergedRendered(page, workspaceId, userId, viewKey = "canvas") {
  await page.waitForTimeout(100);
  const entry = await graphCacheEntry(page, workspaceId, userId, viewKey);
  assert.ok(entry?.data?.pages?.length, `Missing populated graph cache for ${viewKey}`);
  const merged = mergeCachedPages(entry.data.pages);
  const projection = merged.projection;
  await waitForReactFlowReadiness(page, {
    snapshot: merged.snapshot,
    projection,
  });
  return { entry, merged, projection };
}

async function seedPaginationFixture(page) {
  await page.evaluate(
    async ({ workspaceId, userId }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const base = Date.parse("2026-12-15T09:00:00.000Z");
      const T = (offsetSeconds) =>
        new Date(base + offsetSeconds * 1000).toISOString();
      const nodeId = (index) =>
        `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const connectionId = (index) =>
        `90000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const tx = db.transaction(
        [
          "observations",
          "connections",
          "connectionMembers",
          "layouts",
          "layoutPositions",
        ],
        "readwrite",
      );
      const richDoc = (text) => ({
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
      const observations = [];
      for (let index = 0; index < 126; index += 1) {
        const self = index >= 120;
        const stamp = T(index + 1);
        const record = {
          id: nodeId(index),
          workspaceId,
          createdBy: userId,
          kind: self ? "self-observation" : "observation",
          origin: self ? "self_observation" : "manual",
          title: self
            ? `Synthetic personal thought ${index}`
            : `Synthetic formal observation ${index}`,
          safeSummary: `Synthetic safe summary ${index}`,
          dimension: self ? "perception" : "physics",
          tags: ["synthetic", self ? "personal" : "formal"],
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: stamp,
          updatedAt: stamp,
          ...(self
            ? { rawContext: richDoc(`Private raw context ${index}`) }
            : {}),
        };
        observations.push(record);
        tx.objectStore("observations").put(record);
      }
      let connectionIndex = 0;
      const putRelationship = (kind, memberIds, title) => {
        const id = connectionId(connectionIndex);
        const stamp = T(5000 + connectionIndex);
        tx.objectStore("connections").put({
          id,
          workspaceId,
          createdBy: userId,
          kind,
          title,
          safeSummary: `Synthetic relationship ${connectionIndex}`,
          ...(kind === "self-string"
            ? {
                rationale: `Personal rationale ${connectionIndex}`,
                style: { tone: "normal", weight: 1, dash: "dashed" },
              }
            : {}),
          memberIds,
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: stamp,
          updatedAt: stamp,
        });
        memberIds.forEach((observationId, ordinal) => {
          tx.objectStore("connectionMembers").put({
            key: `${id}:${observationId}`,
            workspaceId,
            connectionId: id,
            observationId,
            ordinal,
          });
        });
        connectionIndex += 1;
        return id;
      };
      for (let index = 0; index < 80; index += 1) {
        putRelationship(
          "connection",
          [nodeId(index), nodeId(index + 1)],
          `Synthetic pair ${index}`,
        );
      }
      for (let index = 0; index < 5; index += 1) {
        putRelationship(
          "connection",
          [nodeId(index), nodeId(index + 50), nodeId(index + 100)],
          `Synthetic triple ${index}`,
        );
      }
      for (let index = 0; index < 4; index += 1) {
        putRelationship(
          "self-string",
          [nodeId(120 + index), nodeId(index)],
          `Synthetic personal thread ${index}`,
        );
      }
      const multiSpanId = putRelationship(
        "connection",
        [nodeId(125), nodeId(80), nodeId(0)],
        "Synthetic multi-page connection",
      );
      const layoutId = "40000000-0000-4000-8000-000000000002";
      tx.objectStore("layouts").put({
        id: layoutId,
        workspaceId,
        userId,
        viewKey: "canvas",
        viewport: { x: 25, y: 35, zoom: 0.9 },
        version: 1,
        updatedAt: T(3000),
      });
      tx.objectStore("layoutPositions").put({
        key: `${layoutId}:${nodeId(125)}`,
        workspaceId,
        layoutId,
        observationId: nodeId(125),
        x: 123,
        y: 456,
        pinned: true,
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
      return multiSpanId;
    },
    { workspaceId: IDS.workspaceB, userId: IDS.userB },
  );
  return {
    totalNodes: 126,
    totalRelationships: 90,
    expectedSegments: 80 + 5 * 2 + 4 + 2,
    multiSpanId: syntheticConnectionId("9", 89),
  };
}

try {
  // =========================================================================
  // Scenario M — Bounded graph pagination
  // =========================================================================
  {
    console.log("\n=== Scenario M: Bounded graph pagination ===");
    const { context, page } = await freshPage("scenario-M");
    await gotoPlayground(page);
    const fixture = await seedPaginationFixture(page);
    assert.equal(fixture.multiSpanId, syntheticConnectionId("9", 89));
    await switchSession(page, "Rowan");
    await waitForStatus(
      page,
      (data) => data.loadedNodes === 50 && data.totalNodes === 126,
      null,
    );
    const firstEntry = await graphCacheEntry(
      page,
      IDS.workspaceB,
      IDS.userB,
      "canvas",
    );
    assert.equal(firstEntry.data.pages.length, 1);
    const firstSnapshot = firstEntry.data.pages[0].snapshot;
    assert.equal(firstSnapshot.nodes.length, 50, "Initial repository page is bounded to 50 nodes");
    assert.equal(firstSnapshot.relationships.length, 50, "Initial repository page is bounded to 50 relationships");
    assert.deepEqual(firstSnapshot.counts, {
      nodes: fixture.totalNodes,
      relationships: fixture.totalRelationships,
    });
    assert.equal(firstSnapshot.page.loaded.nodes, 50);
    assert.equal(firstSnapshot.page.partial, true);
    assert.ok(firstSnapshot.nextCursor, "Initial page must issue a continuation cursor");
    const firstProjection = expectedCanvasProjection(firstSnapshot);
    await waitForReactFlowReadiness(page, {
      snapshot: firstSnapshot,
      projection: firstProjection,
    });
    assert.ok(firstProjection.nodeCount < fixture.totalNodes);
    assert.equal(
      await page.locator(".react-flow__minimap-node").count(),
      50,
      "React Flow store contains only the bounded first page",
    );
    const firstStatus = await pageStatus(page);
    assert.equal(firstStatus.loadedNodes, 50);
    assert.equal(firstStatus.totalNodes, 126);
    assert.equal(firstStatus.partial, true);
    assert.match(firstStatus.text, /Loaded 50 of 126 nodes/);

    // Failure and retry after a page-fetch error keeps existing data intact.
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.failNextRead());
    await page.locator('[data-testid="graph-load-more"]').click();
    await page.locator('[data-testid="graph-load-more-error"]').waitFor({ timeout: 10_000 });
    const afterFailure = await pageStatus(page);
    assert.equal(afterFailure.loadedNodes, 50, "Failed page fetch must not discard loaded nodes");
    assert.equal(await page.locator(".react-flow__minimap-node").count(), 50);
    await page.locator('[data-testid="graph-load-more-retry"]').click();
    await waitForStatus(page, (data) => data.loadedNodes === 100, null);
    const mergedSecond = await waitForMergedRendered(
      page,
      IDS.workspaceB,
      IDS.userB,
    );
    assert.equal(mergedSecond.entry.data.pages.length, 2);
    const secondIds = mergedSecond.merged.snapshot.nodes.map((node) => node.id);
    assert.equal(new Set(secondIds).size, secondIds.length, "No duplicate canonical nodes after continuation");
    assert.equal(
      mergedSecond.entry.data.pages[1].snapshot.nodes.length,
      50,
      "Second page is itself bounded",
    );

    // Repeated clicks while a continuation read is pending coalesce into one request.
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.holdNextRead());
    await page.evaluate(() => {
      const button = document.querySelector('[data-testid="graph-load-more"]');
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await page.waitForTimeout(150);
    assert.equal(
      (await pageStatus(page)).loadedNodes,
      100,
      "Held continuation must not partially update loaded counts",
    );
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.releaseRead());
    await waitForStatus(
      page,
      (data) =>
        data.loadedNodes === 126 &&
        data.loadedRelationships === 90 &&
        !data.hasNextPage,
      null,
    );
    const finalMerged = await waitForMergedRendered(
      page,
      IDS.workspaceB,
      IDS.userB,
    );
    assert.equal(
      finalMerged.entry.data.pages.length,
      3,
      "Concurrent duplicate clicks must not create duplicate continuation pages",
    );
    const allNodes = finalMerged.merged.snapshot.nodes;
    const allRelationships = finalMerged.merged.snapshot.relationships;
    assert.equal(allNodes.length, fixture.totalNodes);
    assert.equal(allRelationships.length, fixture.totalRelationships);
    assert.equal(new Set(allNodes.map((node) => node.id)).size, fixture.totalNodes);
    assert.equal(
      new Set(allRelationships.map((link) => link.id)).size,
      fixture.totalRelationships,
    );
    const multiSpan = allRelationships.find(
      (link) => link.id === fixture.multiSpanId,
    );
    assert.deepEqual(multiSpan.memberIds, [
      syntheticNodeId(125),
      syntheticNodeId(80),
      syntheticNodeId(0),
    ]);
    assert.equal(
      finalMerged.projection.nodeCount,
      126,
      "All canonical nodes are rendered on the final page",
    );
    assert.equal(
      finalMerged.projection.edgeCount,
      fixture.expectedSegments,
      "Rendered edge segments equal canonical pair/multi-member expansion",
    );
    assert.equal(finalMerged.projection.relationshipCount, 90);
    const endStatus = await pageStatus(page);
    assert.equal(endStatus.hasNextPage, false);
    assert.equal(endStatus.partial, false);
    assert.equal(
      await page.locator('[data-testid="graph-end-of-results"]').count(),
      1,
    );
    assert.equal(await page.locator('[data-testid="graph-load-more"]').count(), 0);
    const domIds = await page
      .locator(".react-flow__node")
      .evaluateAll((elements) => elements.map((el) => el.getAttribute("data-id")));
    assert.equal(new Set(domIds).size, domIds.length);
    assert.ok(domIds.length > 0, "Visible nodes must be rendered");
    assert.ok(
      domIds.every((id) => allNodes.some((node) => node.id === id)),
      "Rendered nodes must belong to the loaded canonical set",
    );
    assert.equal(
      await page.locator(".react-flow__minimap-node").count(),
      126,
      "React Flow store contains the complete merged canonical node set",
    );
    await context.close();
    log("Scenario M: bounded initial retrieval (50/126 nodes, 50/90 relationships), retry-after-failure, coalesced concurrent continuation clicks and final page preserved all canonical identities without duplicates");
  }

  // =========================================================================
  // Scenario N — Pagination integrity across views, filters and scopes
  // =========================================================================
  {
    console.log("\n=== Scenario N: Pagination integrity, Sphere bridges and scope changes ===");
    const { context, page } = await freshPage("scenario-N");
    await gotoPlayground(page);
    const selfId = syntheticNodeId(500);
    const bridgeId = syntheticNodeId(501);
    const oneHopId = syntheticNodeId(502);
    await page.evaluate(
      async ({ workspaceId, userId }) => {
        const names = (await indexedDB.databases())
          .map((item) => item.name)
          .filter((name) => name && name.startsWith("symposium-demo"));
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open(names[0]);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const base = Date.parse("2026-12-15T10:00:00.000Z");
        const T = (offsetSeconds) =>
          new Date(base + offsetSeconds * 1000).toISOString();
        const nodeId = (index) =>
          `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
        const richDoc = (text) => ({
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
        const tx = db.transaction(
          [
            "observations",
            "connections",
            "connectionMembers",
            "layouts",
            "layoutPositions",
          ],
          "readwrite",
        );
        for (let index = 0; index < 120; index += 1) {
          const stamp = T(100 + index);
          tx.objectStore("observations").put({
            id: nodeId(index),
            workspaceId,
            createdBy: userId,
            kind: "observation",
            origin: "manual",
            title: `Synthetic formal observation ${index}`,
            safeSummary: `Synthetic safe formal summary ${index}`,
            dimension: "physics",
            tags: ["synthetic", "formal"],
            status: "ready",
            activeRevisionId: null,
            version: 1,
            createdAt: stamp,
            updatedAt: stamp,
          });
        }
        tx.objectStore("observations").put({
          id: nodeId(500),
          workspaceId,
          createdBy: userId,
          kind: "self-observation",
          origin: "self_observation",
          title: "Old personal thought for Sphere",
          safeSummary: "Old personal thought safe summary",
          dimension: "perception",
          tags: ["personal", "optics"],
          status: "ready",
          activeRevisionId: null,
          rawContext: richDoc("Private old thought FE07_R1_PAGE_CANARY"),
          version: 1,
          createdAt: T(1),
          updatedAt: T(1),
        });
        tx.objectStore("observations").put({
          id: nodeId(501),
          workspaceId,
          createdBy: userId,
          kind: "observation",
          origin: "manual",
          title: "Old bridged formal observation",
          safeSummary: "Bridged formal summary",
          dimension: "physics",
          tags: ["optics"],
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: T(2),
          updatedAt: T(2),
        });
        tx.objectStore("observations").put({
          id: nodeId(502),
          workspaceId,
          createdBy: userId,
          kind: "observation",
          origin: "manual",
          title: "One-hop formal context observation",
          safeSummary: "One-hop formal summary",
          dimension: "physics",
          tags: ["optics"],
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: T(3),
          updatedAt: T(3),
        });
        const putConnection = (id, kind, memberIds, title, stamp) => {
          tx.objectStore("connections").put({
            id,
            workspaceId,
            createdBy: userId,
            kind,
            title,
            safeSummary: `${title} summary`,
            ...(kind === "self-string"
              ? {
                  rationale: "Preserved personal bridge rationale",
                  style: { tone: "strong", weight: 2, dash: "dashed" },
                }
              : {}),
            memberIds,
            status: "ready",
            activeRevisionId: null,
            version: 1,
            createdAt: stamp,
            updatedAt: stamp,
          });
          memberIds.forEach((observationId, ordinal) => {
            tx.objectStore("connectionMembers").put({
              key: `${id}:${observationId}`,
              workspaceId,
              connectionId: id,
              observationId,
              ordinal,
            });
          });
        };
        putConnection(
          "b1000000-0000-4000-8000-000000000001",
          "self-string",
          [nodeId(500), nodeId(501)],
          "Old personal-to-formal bridge",
          T(5000),
        );
        putConnection(
          "b1000000-0000-4000-8000-000000000002",
          "connection",
          [nodeId(501), nodeId(502)],
          "Formal one-hop context link",
          T(4999),
        );
        const layoutId = "40000000-0000-4000-8000-000000000003";
        tx.objectStore("layouts").put({
          id: layoutId,
          workspaceId,
          userId,
          viewKey: "canvas",
          viewport: { x: 25, y: 35, zoom: 0.9 },
          version: 1,
          updatedAt: T(6000),
        });
        tx.objectStore("layoutPositions").put({
          key: `${layoutId}:${nodeId(119)}`,
          workspaceId,
          layoutId,
          observationId: nodeId(119),
          x: 123,
          y: 456,
          pinned: true,
        });
        await new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve(undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        db.close();
      },
      { workspaceId: IDS.workspaceB, userId: IDS.userB },
    );

    await switchSession(page, "Rowan");
    await page.locator('[data-testid="demo-controls-summary"]').click();
    await page.waitForTimeout(250);
    await waitForStatus(
      page,
      (data) =>
        data.loadedNodes === 50 &&
        data.totalNodes === 123 &&
        data.totalRelationships === 2,
      null,
    );
    const page1 = await waitForMergedRendered(page, IDS.workspaceB, IDS.userB);
    assert.equal(page1.projection.nodeCount, 50);
    assert.equal(
      page1.projection.edgeCount,
      0,
      "Relationships with unloaded endpoints must be deferred, not rendered dangling",
    );
    assert.equal(await page.locator(".react-flow__edge").count(), 0);
    assert.equal(
      page1.entry.data.pages[0].snapshot.relationships.length,
      2,
      "Canonical relationships are materialized while endpoints remain deferred",
    );

    // Selection, saved position and viewport persist across page expansion.
    const anchorId = syntheticNodeId(119);
    await page.locator(`[data-entity-id="${anchorId}"]:visible`).first().click({
      position: { x: 80, y: 28 },
    });
    await page.locator('aside[aria-label="Inspector"]').waitFor({ timeout: 10_000 });
    const beforeExpand = await page.evaluate((id) => {
      const node = document.querySelector(`.react-flow__node[data-id="${id}"]`);
      const viewport = document.querySelector(".react-flow__viewport");
      const rect = node?.getBoundingClientRect();
      return {
        rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        viewport: viewport ? getComputedStyle(viewport).transform : null,
      };
    }, anchorId);
    assert.ok(beforeExpand.rect);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.holdNextRead());
    await page.locator('[data-testid="graph-load-more"]').click();
    await page.waitForTimeout(120);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.releaseRead());
    await waitForStatus(page, (data) => data.loadedNodes === 100, null);
    await waitForMergedRendered(page, IDS.workspaceB, IDS.userB);
    const afterExpand = await page.evaluate((id) => {
      const node = document.querySelector(`.react-flow__node[data-id="${id}"]`);
      const viewport = document.querySelector(".react-flow__viewport");
      const rect = node?.getBoundingClientRect();
      return {
        rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        viewport: viewport ? getComputedStyle(viewport).transform : null,
      };
    }, anchorId);
    assert.ok(afterExpand.rect);
    assert.ok(
      Math.abs(afterExpand.rect.x - beforeExpand.rect.x) <= 1 &&
        Math.abs(afterExpand.rect.y - beforeExpand.rect.y) <= 1,
      "Loading another page must preserve existing node position",
    );
    assert.equal(
      afterExpand.viewport,
      beforeExpand.viewport,
      "Loading another page must preserve the viewport transform",
    );
    assert.ok(
      (await page.locator('aside[aria-label="Inspector"]').innerText()).length > 0,
      "Selection state must survive incremental loading",
    );

    // Filter change during a pending continuation: base page still merges,
    // and the projection immediately reflects the current filter.
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.holdNextRead());
    await page.locator('[data-testid="graph-load-more"]').click();
    await page.waitForTimeout(100);
    await page.locator('[data-testid="filters-button"]').click();
    await page.locator('[data-testid="graph-filter-sheet"]').waitFor();
    await page.locator('[data-testid="filter-kind-self-observation"]').check();
    await page.locator('[data-testid="graph-filter-sheet"]').getByRole("button", { name: "Done" }).click();
    await page.locator('[data-testid="graph-filter-sheet"]').waitFor({ state: "detached" });
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.releaseRead());
    await waitForStatus(
      page,
      (data) =>
        data.loadedNodes === 123 &&
        data.loadedRelationships === 2 &&
        !data.hasNextPage,
      null,
    );
    await waitForCounts(page, { nodes: 1, relationships: 0 });
    const filteredMerged = await graphCacheEntry(
      page,
      IDS.workspaceB,
      IDS.userB,
      "canvas",
    );
    assert.equal(filteredMerged.data.pages.length, 3);
    const mergedIds = mergeCachedPages(filteredMerged.data.pages).snapshot.nodes.map(
      (node) => node.id,
    );
    assert.equal(new Set(mergedIds).size, 123);
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(700);
    assert.equal(
      await page.locator(".react-flow__minimap-node").count(),
      1,
      "Filtered projection hides loaded formal nodes without changing fetched data",
    );
    assert.equal(await page.locator(`[data-entity-id="${selfId}"]`).count(), 1);
    assert.equal(await page.locator(".react-flow__edge").count(), 0);
    // Clear filter: full projection returns, no stale filter or duplicate nodes.
    await page.locator('[data-testid="filters-button"]').click();
    await page.locator('[data-testid="graph-filter-sheet"]').waitFor();
    await page.locator('[data-testid="filter-clear"]').click();
    await page.locator('[data-testid="graph-filter-sheet"]').getByRole("button", { name: "Done" }).click();
    await waitForCounts(page, { nodes: 123, relationships: 2 });
    const clearedMerged = await waitForMergedRendered(
      page,
      IDS.workspaceB,
      IDS.userB,
    );
    assert.equal(clearedMerged.projection.edgeCount, 2);
    assert.equal(await page.locator(".react-flow__minimap-node").count(), 123);

    // Sphere query bounded context keeps the old personal-to-formal bridge
    // even though its endpoints were outside the Canvas first page.
    await switchView(page, "Sphere");
    await waitForStatus(
      page,
      (data) =>
        data.scope === "sphere" &&
        data.totalNodes === 123 &&
        data.totalRelationships === 2,
      null,
    );
    const sphereEntry = await graphCacheEntry(
      page,
      IDS.workspaceB,
      IDS.userB,
      "sphere",
    );
    const spherePage = sphereEntry.data.pages[0].snapshot;
    assert.equal(spherePage.page.scope, "sphere");
    assert.equal(spherePage.nextCursor, null);
    const sphereNodeIds = new Set(spherePage.nodes.map((node) => node.id));
    assert.ok(sphereNodeIds.has(selfId));
    assert.ok(sphereNodeIds.has(bridgeId));
    assert.ok(sphereNodeIds.has(oneHopId));
    assert.ok(spherePage.nodes.length < 123, "Sphere retrieval is not a full Canvas load");
    assert.equal(spherePage.relationships.length, 2);
    await waitForCounts(page, { nodes: 2, relationships: 1 });
    const baseIds = await page
      .locator("[data-entity-id]")
      .evaluateAll((elements) => elements.map((el) => el.getAttribute("data-entity-id")));
    assert.ok(baseIds.includes(selfId));
    assert.ok(baseIds.includes(bridgeId));
    assert.ok(!baseIds.includes(oneHopId));
    await page.locator('[data-testid="sphere-expand-toggle"]').click();
    await waitForCounts(page, { nodes: 3, relationships: 2 });
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(700);
    await page.locator(`[data-entity-id="${oneHopId}"]`).waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".react-flow__minimap-node").count(), 3);
    assert.equal(await page.locator(`[data-entity-id="${oneHopId}"]`).count(), 1);
    const sphereCache = await queryCacheText(page);
    assert.ok(!sphereCache.includes("FE07_R1_PAGE_CANARY"), "Private raw context must stay out of query cache");
    const sphereEntryText = JSON.stringify(
      await graphCacheEntry(page, IDS.workspaceB, IDS.userB, "sphere"),
    );
    assert.ok(
      !sphereEntryText.includes(syntheticNodeId(10)),
      "Unrelated formal observations must not enter Sphere cache",
    );

    // Workspace switch during a pending Canvas continuation must discard the
    // old scope result and never leak workspace B into workspace A.
    await page.reload({ waitUntil: "networkidle" });
    await waitForGraph(page);
    await switchView(page, "Canvas");
    // Session persisted as Rowan; reload is Canvas first page again.
    await waitForStatus(page, (data) => data.loadedNodes === 50 && data.scope === "workspace", null);
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.holdNextRead());
    await page.locator('[data-testid="graph-load-more"]').click();
    await page.waitForTimeout(100);
    await switchSession(page, "Avery");
    await waitForStatus(
      page,
      (data) => data.totalNodes === 14 && data.loadedNodes === 14,
      null,
    );
    await page.evaluate(() => window.__SYMPOSIUM_DEMO__.graph.releaseRead());
    await page.waitForTimeout(700);
    const switchStatus = await pageStatus(page);
    assert.equal(switchStatus.totalNodes, 14);
    assert.equal(switchStatus.loadedNodes, 14);
    const entriesA = await queryCacheEntries(page);
    assert.ok(
      entriesA.every((entry) => !JSON.stringify(entry.queryKey).includes(IDS.workspaceB)),
      "Pending workspace B response must not populate workspace A cache",
    );
    const domAfterSwitch = await page.evaluate(() => document.body.innerText + document.documentElement.innerHTML);
    assert.ok(!domAfterSwitch.includes("Synthetic formal observation"));
    assert.ok(!domAfterSwitch.includes("Old personal thought for Sphere"));
    // Switching back restores Rowan first bounded page (no stale cursor/page chain).
    await switchSession(page, "Rowan");
    await waitForStatus(page, (data) => data.loadedNodes === 50, null);
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(700);
    await waitForMergedRendered(page, IDS.workspaceB, IDS.userB);
    const domIdsAfterReturn = await page
      .locator("[data-entity-id]")
      .evaluateAll((elements) => elements.map((el) => el.getAttribute("data-entity-id")));
    assert.equal(new Set(domIdsAfterReturn).size, domIdsAfterReturn.length);
    await context.close();
    log("Scenario N: multi-member/page-deferred relationships avoided dangling edges, Sphere preserved old personal-to-formal bridges and one-hop expansion, filters applied during pending retrieval, positions/selection/viewport survived expansion, and actor/workspace switching discarded stale pending pages");
  }

  // =========================================================================
  // Scenario O — Migrated generation recovery
  // =========================================================================
  {
    console.log("\n=== Scenario O: Populated v6 migration and migrated generation recovery ===");
    // First obtain a real repository-generated cache record from a disposable profile.
    const cacheSource = await freshPage("scenario-O-cache-source");
    await gotoPlayground(cacheSource.page);
    const seedStores = await readStores(cacheSource.page, [
      "meta",
      "workspaces",
      "observations",
      "connections",
      "connectionMembers",
      "layouts",
      "layoutPositions",
      "revisions",
      "reveals",
      "sources",
      "sourceLinks",
      "researchEntries",
    ]);
    await cacheSource.page.goto(`${baseUrl}/observations/${IDS.music}`, {
      waitUntil: "networkidle",
    });
    await cacheSource.page
      .locator(
        '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
      )
      .waitFor({ timeout: 30_000 });
    await cacheSource.page
      .locator('nav[aria-label="Workspace sections"] a[href="#stage-1"]')
      .click();
    await cacheSource.page
      .locator('[data-testid="generation-panel"]')
      .getByRole("button", { name: "Generate research", exact: true })
      .click();
    await cacheSource.page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="generation-status"]')
          ?.getAttribute("data-job-state") === "succeeded",
      undefined,
      { timeout: 30_000 },
    );
    const cacheRecords = await readStore(cacheSource.page, "generationCache");
    const lightCache = cacheRecords.find((record) => record.fixtureKey === "obs:music");
    assert.ok(lightCache, "Disposable generation must produce a real Music cache record");
    await cacheSource.context.close();

    const { context, page } = await freshPage("scenario-O");
    await context.route(`${baseUrl}/__fe07_r1_blank`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><head><title>blank</title></head><body></body></html>",
      }),
    );
    await context.route(`${baseUrl}/favicon.ico`, (route) =>
      route.fulfill({ status: 204, body: "" }),
    );
    await page.goto(`${baseUrl}/__fe07_r1_blank`, { waitUntil: "domcontentloaded" });
    const cacheTargetId = "b7000000-0000-4000-8000-000000000001";
    const paidJobId = "f1000000-0000-4000-8000-000000000001";
    const cacheHitJobId = "f1000000-0000-4000-8000-000000000002";
    const manualSourceId = "61000000-0000-4000-8000-000000000001";
    const manualLinkKey = `manual:${manualSourceId}:observation:${IDS.light}`;
    const attachmentId = "e1000000-0000-4000-8000-000000000001";
    const idempotencyKey = "fe07-r1-migration-preserved-idempotency";
    const sphereLayoutId = "40000000-0000-4000-8000-000000000098";
    const attachmentBytes = [137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 254, 255];
    const T = "2026-12-15T09:30:00.000Z";
    const periodKey = await page.evaluate(() => new Date().toISOString().slice(0, 10));
    const paidJobSnapshot = await page.evaluate(
      async ({
        seedStores,
        lightCache,
        workspaceA,
        userA,
        cacheTargetId,
        paidJobId,
        cacheHitJobId,
        manualSourceId,
        manualLinkKey,
        attachmentId,
        idempotencyKey,
        sphereLayoutId,
        attachmentBytes,
        T,
        periodKey,
        lightId,
        waveId,
      }) => {
        await new Promise((resolve, reject) => {
          const request = indexedDB.deleteDatabase("symposium-demo");
          request.onsuccess = () => resolve(undefined);
          request.onerror = () => reject(request.error);
          request.onblocked = () => reject(new Error("delete blocked"));
        });
        const open = (version, upgrade) =>
          new Promise((resolve, reject) => {
            const request = indexedDB.open("symposium-demo", version);
            if (upgrade) request.onupgradeneeded = () => upgrade(request.result, request.transaction);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
        const db = await open(6, (database, tx) => {
          database.createObjectStore("meta", { keyPath: "key" });
          database.createObjectStore("workspaces", { keyPath: "id" });
          const observations = database.createObjectStore("observations", { keyPath: "id" });
          observations.createIndex("by-workspace", "workspaceId");
          observations.createIndex("by-workspace-kind", ["workspaceId", "kind"]);
          observations.createIndex("by-workspace-updated", ["workspaceId", "updatedAt"]);
          const connections = database.createObjectStore("connections", { keyPath: "id" });
          connections.createIndex("by-workspace", "workspaceId");
          connections.createIndex("by-workspace-kind", ["workspaceId", "kind"]);
          connections.createIndex("by-workspace-updated", ["workspaceId", "updatedAt"]);
          const members = database.createObjectStore("connectionMembers", { keyPath: "key" });
          members.createIndex("by-workspace", "workspaceId");
          members.createIndex("by-connection", ["workspaceId", "connectionId"]);
          members.createIndex("by-observation", ["workspaceId", "observationId"]);
          const layouts = database.createObjectStore("layouts", { keyPath: "id" });
          layouts.createIndex("by-workspace", "workspaceId");
          layouts.createIndex("by-workspace-user-view", ["workspaceId", "userId", "viewKey"], { unique: true });
          const positions = database.createObjectStore("layoutPositions", { keyPath: "key" });
          positions.createIndex("by-layout", ["workspaceId", "layoutId"]);
          positions.createIndex("by-observation", ["workspaceId", "observationId"]);
          const revisions = database.createObjectStore("revisions", { keyPath: "id" });
          revisions.createIndex("by-entity", ["workspaceId", "entityType", "entityId"]);
          revisions.createIndex("by-entity-revision", ["workspaceId", "entityType", "entityId", "revisionNo"], { unique: true });
          const reveals = database.createObjectStore("reveals", { keyPath: "key" });
          reveals.createIndex("by-entity", ["workspaceId", "userId", "entityType", "entityId"]);
          const sources = database.createObjectStore("sources", { keyPath: "id" });
          sources.createIndex("by-workspace", "workspaceId");
          const links = database.createObjectStore("sourceLinks", { keyPath: "key" });
          links.createIndex("by-entity", ["workspaceId", "entityType", "entityId"]);
          const research = database.createObjectStore("researchEntries", { keyPath: "id" });
          research.createIndex("by-entity", ["workspaceId", "entityType", "entityId"]);
          research.createIndex("by-workspace-updated", ["workspaceId", "updatedAt"]);
          const idempotency = database.createObjectStore("idempotency", { keyPath: "scopeKey" });
          idempotency.createIndex("by-workspace", "workspaceId");
          idempotency.createIndex("by-created", "createdAt");
          const attachments = database.createObjectStore("attachments", { keyPath: "id" });
          attachments.createIndex("by-workspace", "workspaceId");
          attachments.createIndex("by-entity", ["workspaceId", "entityType", "entityId"]);
          const jobs = database.createObjectStore("generationJobs", { keyPath: "id" });
          jobs.createIndex("by-workspace-actor", ["workspaceId", "requestedBy"]);
          jobs.createIndex("by-target", ["workspaceId", "target.type", "target.id"]);
          jobs.createIndex("by-actor-target", ["workspaceId", "requestedBy", "target.type", "target.id"]);
          const quota = database.createObjectStore("generationQuota", { keyPath: "key" });
          quota.createIndex("by-user", "userId");
          quota.createIndex("by-user-period", ["userId", "periodKey"]);
          const cache = database.createObjectStore("generationCache", { keyPath: "key" });
          cache.createIndex("by-scope", ["workspaceId", "requestedBy"]);
          cache.createIndex("by-scope-fixture", ["workspaceId", "requestedBy", "fixtureKey"]);
          void tx;
        });
        const tx = db.transaction(
          [
            "meta",
            "workspaces",
            "observations",
            "connections",
            "connectionMembers",
            "layouts",
            "layoutPositions",
            "revisions",
            "reveals",
            "sources",
            "sourceLinks",
            "researchEntries",
            "idempotency",
            "attachments",
            "generationJobs",
            "generationQuota",
            "generationCache",
          ],
          "readwrite",
        );
        for (const store of [
          "meta",
          "workspaces",
          "connections",
          "connectionMembers",
          "layouts",
          "layoutPositions",
          "revisions",
          "reveals",
          "sources",
          "sourceLinks",
          "researchEntries",
        ]) {
          for (const record of seedStores[store] ?? []) {
            tx.objectStore(store).put(record);
          }
        }
        for (const record of seedStores.observations ?? []) {
          tx.objectStore("observations").put(record);
        }
        const waveBefore = (seedStores.observations ?? []).find(
          (record) => record.id === waveId,
        );
        const cacheTarget = {
          id: cacheTargetId,
          workspaceId: workspaceA,
          createdBy: userA,
          kind: "observation",
          origin: "manual",
          title: "Music",
          safeSummary: "Migrated cache-hit target formal observation.",
          dimension: "physics",
          tags: ["optics"],
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: T,
          updatedAt: T,
        };
        tx.objectStore("observations").put(cacheTarget);
        tx.objectStore("sources").put({
          id: manualSourceId,
          workspaceId: workspaceA,
          createdBy: userA,
          title: "Migrated manual source",
          url: "https://example.org/migrated-manual",
          authors: ["Preserved Author"],
          publisher: "Demo Press",
          publishedAt: "2026-01-02T00:00:00.000Z",
          retrievedAt: "2026-01-03T00:00:00.000Z",
          sourceType: "web",
          snippet: "Preserved manual snippet.",
        });
        tx.objectStore("sourceLinks").put({
          key: manualLinkKey,
          workspaceId: workspaceA,
          sourceId: manualSourceId,
          entityType: "observation",
          entityId: lightId,
          revisionId: null,
          citationKey: "migrated-manual",
          visibility: "pre_reveal",
        });
        tx.objectStore("idempotency").put({
          scopeKey: `${workspaceA}:${userA}:create:observation:${idempotencyKey}`,
          workspaceId: workspaceA,
          userId: userA,
          operation: "create:observation",
          key: idempotencyKey,
          requestHash: "fe07-r1-preserved-hash",
          resultId: lightId,
          createdAt: T,
        });
        tx.objectStore("attachments").put({
          id: attachmentId,
          workspaceId: workspaceA,
          createdBy: userA,
          entityType: "observation",
          entityId: lightId,
          entityRef: { type: "observation", id: lightId },
          filename: "migrated-proof.png",
          mime: "image/png",
          bytes: attachmentBytes.length,
          state: "ready",
          createdAt: T,
          updatedAt: T,
          data: new Uint8Array(attachmentBytes).buffer,
        });
        tx.objectStore("layouts").put({
          id: sphereLayoutId,
          workspaceId: workspaceA,
          userId: userA,
          viewKey: "sphere",
          viewport: { x: 8, y: -9, zoom: 1.05 },
          version: 1,
          updatedAt: T,
        });
        tx.objectStore("layoutPositions").put({
          key: `${sphereLayoutId}:${lightId}`,
          workspaceId: workspaceA,
          layoutId: sphereLayoutId,
          observationId: lightId,
          x: 77,
          y: 88,
          pinned: false,
        });
        tx.objectStore("generationCache").put(lightCache);
        tx.objectStore("generationQuota").put({
          key: `${userA}:${periodKey}`,
          userId: userA,
          periodKey,
          allowance: 5,
          used: 0,
          reserved: 1,
          workspaceUsage: { [workspaceA]: { used: 0, reserved: 1 } },
          createdAt: T,
          updatedAt: T,
          resetsAt: new Date(Date.parse(`${periodKey}T00:00:00.000Z`) + 86_400_000).toISOString(),
        });
        const baseJob = {
          workspaceId: workspaceA,
          requestedBy: userA,
          operation: "observation",
          attempt: 1,
          maxAttempts: 3,
          safeErrorCode: null,
          retryable: true,
          result: null,
          revisionId: null,
          createdAt: T,
          updatedAt: T,
          startedAt: null,
          completedAt: null,
        };
        tx.objectStore("generationJobs").put({
          ...baseJob,
          id: paidJobId,
          target: { type: "observation", id: waveId },
          targetVersion: waveBefore.version,
          memberSnapshot: null,
          fixtureKey: "obs:wave phenomena",
          state: "queued",
          cacheStatus: "miss",
          cacheKey: null,
          cacheIdentity: null,
          quotaUnits: 1,
          quotaState: "reserved",
          quotaPeriodKey: periodKey,
        });
        tx.objectStore("generationJobs").put({
          ...baseJob,
          id: cacheHitJobId,
          target: { type: "observation", id: cacheTargetId },
          targetVersion: cacheTarget.version,
          memberSnapshot: null,
          fixtureKey: lightCache.fixtureKey,
          state: "queued",
          cacheStatus: "hit",
          cacheKey: lightCache.cacheKey,
          cacheIdentity: lightCache.canonicalIdentity,
          quotaUnits: 0,
          quotaState: "none",
          quotaPeriodKey: null,
        });
        await new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve(undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        const serialize = (value) => {
          if (value instanceof ArrayBuffer) return { bytes: [...new Uint8Array(value)] };
          if (ArrayBuffer.isView(value)) {
            return { bytes: [...new Uint8Array(value.buffer, value.byteOffset, value.byteLength)] };
          }
          if (Array.isArray(value)) {
            return value.map(serialize).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
          }
          if (value && typeof value === "object") {
            return Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((key) => [key, serialize(value[key])]),
            );
          }
          return value;
        };
        const snapshot = {};
        for (const store of [
          "meta",
          "workspaces",
          "observations",
          "connections",
          "connectionMembers",
          "layouts",
          "layoutPositions",
          "revisions",
          "reveals",
          "sources",
          "sourceLinks",
          "researchEntries",
          "idempotency",
          "attachments",
          "generationJobs",
          "generationQuota",
          "generationCache",
        ]) {
          const rows = await new Promise((resolve, reject) => {
            const request = db.transaction(store, "readonly").objectStore(store).getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          snapshot[store] = JSON.stringify(serialize(rows));
        }
        db.close();
        return {
          snapshot,
          waveVersion: waveBefore.version,
          revisionCountWave: (seedStores.revisions ?? []).filter(
            (revision) => revision.entityId === waveId,
          ).length,
          revealCountBefore: (seedStores.reveals ?? []).length,
          cacheCountBefore: 1,
          sourceCountBefore: (seedStores.sources ?? []).length + 1,
        };
      },
      {
        seedStores,
        lightCache,
        workspaceA: IDS.workspaceA,
        userA: IDS.userA,
        cacheTargetId,
        paidJobId,
        cacheHitJobId,
        manualSourceId,
        manualLinkKey,
        attachmentId,
        idempotencyKey,
        sphereLayoutId,
        attachmentBytes,
        T,
        periodKey,
        lightId: IDS.light,
        waveId: IDS.wave,
      },
    );

    await gotoPlayground(page);
    const migrationInfo = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("symposium-demo");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const info = {
        version: db.version,
        stores: [...db.objectStoreNames],
        observationIndexes: [...db.transaction("observations", "readonly").objectStore("observations").indexNames],
        connectionIndexes: [...db.transaction("connections", "readonly").objectStore("connections").indexNames],
      };
      const serialize = (value) => {
        if (value instanceof ArrayBuffer) return { bytes: [...new Uint8Array(value)] };
        if (ArrayBuffer.isView(value)) {
          return { bytes: [...new Uint8Array(value.buffer, value.byteOffset, value.byteLength)] };
        }
        if (Array.isArray(value)) {
          return value.map(serialize).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        }
        if (value && typeof value === "object") {
          return Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, serialize(value[key])]),
          );
        }
        return value;
      };
      const after = {};
      for (const store of Object.keys({
        meta: 1, workspaces: 1, observations: 1, connections: 1,
        connectionMembers: 1, layouts: 1, layoutPositions: 1, revisions: 1,
        reveals: 1, sources: 1, sourceLinks: 1, researchEntries: 1,
        idempotency: 1, attachments: 1, generationJobs: 1,
        generationQuota: 1, generationCache: 1,
      })) {
        const rows = await new Promise((resolve, reject) => {
          const request = db.transaction(store, "readonly").objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        after[store] = JSON.stringify(serialize(rows));
      }
      db.close();
      return { info, after };
    });
    // FE-07-R1 originally asserted the v8 schema; accepted FE-08/FE-09 advanced
    // the additive schema to v9, which a populated v6 database now upgrades to.
    assert.equal(migrationInfo.info.version, 9);
    assert.ok(migrationInfo.info.stores.includes("clusters"));
    assert.ok(migrationInfo.info.stores.includes("clusterMembers"));
    assert.ok(migrationInfo.info.stores.includes("suggestions"));
    assert.ok(migrationInfo.info.observationIndexes.includes("by-workspace-status-updated"));
    assert.ok(migrationInfo.info.observationIndexes.includes("by-workspace-status-kind-updated"));
    assert.ok(migrationInfo.info.connectionIndexes.includes("by-workspace-status-updated"));
    for (const store of Object.keys(paidJobSnapshot.snapshot)) {
      assert.equal(
        migrationInfo.after[store],
        paidJobSnapshot.snapshot[store],
        `Store ${store} must be preserved exactly by v6 -> v8 migration`,
      );
    }

    // Resume the migrated quota-reserving job through the supported UI/service.
    await page.goto(`${baseUrl}/observations/${IDS.wave}`, {
      waitUntil: "networkidle",
    });
    await page
      .locator(
        '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
      )
      .waitFor({ timeout: 30_000 });
    await page
      .locator('nav[aria-label="Workspace sections"] a[href="#stage-1"]')
      .click();
    const observedStates = new Set();
    const deadline = Date.now() + 30_000;
    let paidFinalState = null;
    while (Date.now() < deadline) {
      const snapshot = await page.evaluate(() => {
        const status = document.querySelector('[data-testid="generation-status"]');
        return status
          ? {
              id: status.getAttribute("data-job-id"),
              state: status.getAttribute("data-job-state"),
            }
          : null;
      });
      if (snapshot?.state) observedStates.add(snapshot.state);
      if (snapshot?.id === paidJobId && snapshot.state === "succeeded") {
        paidFinalState = snapshot.state;
        break;
      }
      await page.waitForTimeout(100);
    }
    assert.equal(paidFinalState, "succeeded", "Migrated paid job must resume and succeed");
    assert.ok(observedStates.has("queued") || observedStates.has("retrieving"));
    let paidStores = await readStores(page, [
      "generationJobs",
      "generationQuota",
      "observations",
      "revisions",
      "sourceLinks",
      "sources",
      "reveals",
      "generationCache",
    ]);
    const paidJob = paidStores.generationJobs.find((job) => job.id === paidJobId);
    assert.equal(paidJob.id, paidJobId);
    assert.equal(paidJob.state, "succeeded");
    assert.equal(paidJob.quotaUnits, 1);
    assert.equal(paidJob.quotaState, "consumed");
    assert.equal(paidJob.quotaPeriodKey, periodKey);
    const paidRevisionId = paidJob.revisionId;
    assert.ok(paidRevisionId);
    const waveAfter = paidStores.observations.find((item) => item.id === IDS.wave);
    assert.equal(waveAfter.activeRevisionId, paidRevisionId);
    assert.equal(waveAfter.version, paidJobSnapshot.waveVersion + 1);
    const waveRevisions = paidStores.revisions.filter(
      (revision) => revision.entityId === IDS.wave,
    );
    assert.equal(
      waveRevisions.length,
      paidJobSnapshot.revisionCountWave + 1,
      "Exactly one intended revision was created by the migrated job",
    );
    const waveLinks = paidStores.sourceLinks.filter(
      (link) =>
        link.revisionId === paidRevisionId &&
        link.entityId === IDS.wave &&
        link.entityType === "observation",
    );
    assert.ok(waveLinks.length > 0);
    const sourceIds = new Set(paidStores.sources.map((source) => source.id));
    assert.ok(waveLinks.every((link) => sourceIds.has(link.sourceId)));
    const quotaKey = `${IDS.userA}:${periodKey}`;
    const quotaAfterPaid = paidStores.generationQuota.find((row) => row.key === quotaKey);
    assert.equal(quotaAfterPaid.used, 1);
    assert.equal(quotaAfterPaid.reserved, 0);
    assert.deepEqual(quotaAfterPaid.workspaceUsage[IDS.workspaceA], {
      used: 1,
      reserved: 0,
    });
    assert.equal(
      paidStores.generationJobs.filter((job) => job.quotaState === "reserved").length,
      0,
      "No orphan reservation may remain",
    );
    assert.ok(
      paidStores.generationCache.some((record) => record.fixtureKey === "obs:music"),
      "Cache state must be persisted by migrated generation",
    );
    assert.ok(
      !paidStores.reveals.some(
        (reveal) =>
          reveal.entityId === IDS.wave && reveal.revisionId === paidRevisionId,
      ),
      "Publication must not auto-reveal Stage 2",
    );

    // Explicit reveal through the supported workspace interaction.
    await page
      .locator('[data-testid="observation-workspace"] #stage-2')
      .getByRole("button", { name: "Reveal Stage 2" })
      .click();
    const revealDialog = page.getByRole("dialog").filter({ hasText: "Reveal Stage 2?" });
    await revealDialog.waitFor();
    await revealDialog.getByRole("button", { name: "Reveal Stage 2" }).click();
    await revealDialog.waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForTimeout(400);
    paidStores = await readStores(page, ["reveals"]);
    const waveReveals = paidStores.reveals.filter(
      (reveal) =>
        reveal.entityId === IDS.wave && reveal.revisionId === paidRevisionId,
    );
    assert.equal(waveReveals.length, 1);
    assert.equal(waveReveals[0].workspaceId, IDS.workspaceA);
    assert.equal(waveReveals[0].userId, IDS.userA);
    assert.equal(waveReveals[0].entityType, "observation");
    assert.equal(waveReveals[0].revisionId, paidRevisionId);

    // Resume the migrated zero-unit cache-hit job.
    const beforeHitStores = await readStores(page, [
      "generationQuota",
      "generationCache",
    ]);
    const quotaBeforeHit = beforeHitStores.generationQuota.find(
      (row) => row.key === quotaKey,
    );
    const lightCacheBeforeHit = beforeHitStores.generationCache.find(
      (record) => record.fixtureKey === "obs:music",
    );
    await page.goto(`${baseUrl}/observations/${cacheTargetId}`, {
      waitUntil: "networkidle",
    });
    await page
      .locator(
        '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
      )
      .waitFor({ timeout: 30_000 });
    await page
      .locator('nav[aria-label="Workspace sections"] a[href="#stage-1"]')
      .click();
    let hitFinalState = null;
    const hitDeadline = Date.now() + 30_000;
    while (Date.now() < hitDeadline) {
      const snapshot = await page.evaluate(() => {
        const status = document.querySelector('[data-testid="generation-status"]');
        return status
          ? {
              id: status.getAttribute("data-job-id"),
              state: status.getAttribute("data-job-state"),
            }
          : null;
      });
      if (snapshot?.id === cacheHitJobId && snapshot.state === "succeeded") {
        hitFinalState = snapshot.state;
        break;
      }
      await page.waitForTimeout(100);
    }
    assert.equal(hitFinalState, "succeeded", "Migrated cache-hit job must resume and succeed");
    const afterStores = await readStores(page, [
      "generationJobs",
      "generationQuota",
      "observations",
      "revisions",
      "sourceLinks",
      "sources",
      "reveals",
      "generationCache",
      "researchEntries",
      "attachments",
    ]);
    const hitJob = afterStores.generationJobs.find((job) => job.id === cacheHitJobId);
    assert.equal(hitJob.state, "succeeded");
    assert.equal(hitJob.quotaUnits, 0);
    assert.equal(hitJob.quotaState, "none");
    assert.equal(hitJob.quotaPeriodKey, null);
    assert.equal(hitJob.cacheStatus, "hit");
    const hitRevisionId = hitJob.revisionId;
    assert.ok(hitRevisionId);
    const cacheTargetAfter = afterStores.observations.find(
      (item) => item.id === cacheTargetId,
    );
    assert.equal(cacheTargetAfter.activeRevisionId, hitRevisionId);
    assert.equal(cacheTargetAfter.version, 2);
    assert.equal(
      afterStores.revisions.filter((revision) => revision.entityId === cacheTargetId)
        .length,
      1,
    );
    const hitLinks = afterStores.sourceLinks.filter(
      (link) =>
        link.revisionId === hitRevisionId &&
        link.entityId === cacheTargetId &&
        link.entityType === "observation",
    );
    assert.ok(hitLinks.length > 0);
    const sourceIdsAfterHit = new Set(afterStores.sources.map((source) => source.id));
    assert.ok(hitLinks.every((link) => sourceIdsAfterHit.has(link.sourceId)));
    const quotaAfterHit = afterStores.generationQuota.find((row) => row.key === quotaKey);
    assert.equal(quotaAfterHit.used, quotaBeforeHit.used, "Cache-hit publication must be quota-free");
    assert.equal(quotaAfterHit.reserved, quotaBeforeHit.reserved);
    assert.deepEqual(quotaAfterHit.workspaceUsage[IDS.workspaceA], {
      used: quotaBeforeHit.used,
      reserved: 0,
    });
    const lightCacheAfterHit = afterStores.generationCache.find(
      (record) => record.fixtureKey === "obs:music",
    );
    assert.ok(
      lightCacheAfterHit.hitCount >= (lightCacheBeforeHit?.hitCount ?? 0) + 1,
      "Cache-hit publication must record a cache hit",
    );
    assert.ok(
      !afterStores.reveals.some((reveal) => reveal.revisionId === hitRevisionId),
      "Cache-hit revision must not inherit reveal authorization",
    );
    // Original research / attachment bytes / attachment metadata are exact.
    const researchBefore = seedStores.researchEntries;
    assert.equal(afterStores.researchEntries.length, researchBefore.length);
    const attachmentAfter = afterStores.attachments.find(
      (record) => record.id === attachmentId,
    );
    assert.equal(attachmentAfter.state, "ready");
    const storedBytes = await page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("symposium-demo");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const record = await new Promise((resolve, reject) => {
        const request = db.transaction("attachments", "readonly").objectStore("attachments").get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return [...new Uint8Array(record.data)];
    }, attachmentId);
    assert.deepEqual(storedBytes, attachmentBytes);

    // Reload confirms persisted completion is idempotent and no duplicate
    // revision is published for either target.
    await page.reload({ waitUntil: "networkidle" });
    await page
      .locator(
        '[data-testid="observation-workspace"][data-workspace-state="ready"]:visible',
      )
      .waitFor({ timeout: 30_000 });
    const afterReload = await readStores(page, ["revisions", "generationJobs", "reveals"]);
    assert.equal(
      afterReload.revisions.filter((revision) => revision.entityId === cacheTargetId).length,
      1,
    );
    assert.equal(
      afterReload.revisions.filter((revision) => revision.entityId === IDS.wave).length,
      1,
    );
    assert.equal(
      afterReload.generationJobs.find((job) => job.id === cacheHitJobId).state,
      "succeeded",
    );
    await context.close();
    log("Scenario O: populated v6 database migrated additively to v8 with all stores byte-identical; migrated paid and zero-unit cache-hit jobs resumed via the supported generation service, published exactly one revision each, settled quota/period attribution without orphan reservations, preserved sources/cache/research/attachment bytes and required explicit scoped Stage 2 reveal");
  }

  // =========================================================================
  // Scenario P — Actual graph performance
  // =========================================================================
  {
    console.log("\n=== Scenario P: Actual graph performance and readiness ===");
    perfResults.hardware = PERF_HARDWARE;
    perfResults.repetitions = 1;
    perfResults.thresholds = {
      initialBoundedViewMs: 2000,
      incrementalPageMs: 1000,
      focusReadyMs: 1000,
      panDisplacementPx: 20,
      panFps: 45,
      panP95FrameMs: 22,
      fullyLoadedCompletes: true,
    };
    for (const size of [100, 500, 1000]) {
      const spec = WORKLOAD_SPECS[size];
      const { context, page } = await freshPage(`scenario-P-${size}`);
      await gotoPlayground(page);
      const fixture = await seedWorkloadGraph(page, spec, {
        workspaceId: IDS.workspaceB,
        userId: IDS.userB,
      });
      assert.equal(fixture.canonicalRelationships, spec.pairCount + spec.tripleCount);
      assert.equal(fixture.renderedEdgeSegments, size * 2);

      await openDemoControls(page);
      const initialStart = performance.now();
      await page.getByRole("button", { name: /Rowan/ }).first().click();
      await waitForStatus(
        page,
        (data, expected) =>
          data.totalNodes === expected.nodeCount &&
          data.totalRelationships === expected.canonicalRelationships &&
          data.loadedNodes === Math.min(50, expected.nodeCount),
        {
          nodeCount: fixture.nodeCount,
          canonicalRelationships: fixture.canonicalRelationships,
        },
        30_000,
      );
      const initialEntry = await graphCacheEntry(
        page,
        IDS.workspaceB,
        IDS.userB,
        "canvas",
      );
      const firstPageSnapshot = initialEntry.data.pages[0].snapshot;
      assert.ok(firstPageSnapshot.nodes.length <= 50);
      assert.ok(firstPageSnapshot.relationships.length <= 50);
      const firstProjection = expectedCanvasProjection(firstPageSnapshot);
      await waitForReactFlowReadiness(page, {
        snapshot: firstPageSnapshot,
        projection: firstProjection,
      });
      const initialBoundedViewMs = performance.now() - initialStart;

      const initialStatus = await pageStatus(page);
      assert.equal(initialStatus.loadedNodes, Math.min(50, fixture.nodeCount));
      assert.equal(initialStatus.totalNodes, fixture.nodeCount);
      assert.equal(initialStatus.totalRelationships, fixture.canonicalRelationships);
      assert.equal(
        await page.locator(".react-flow__minimap-node").count(),
        firstProjection.nodeCount,
      );
      const initialVisibleNodes = await page.locator(".react-flow__node").count();
      const initialVisibleEdges = await page.locator(".react-flow__edge").count();
      assert.ok(initialVisibleNodes > 0, "First page must render visible React Flow nodes");
      const initialNodeMeasurements = await page.evaluate(() =>
        [...document.querySelectorAll(".react-flow__node")].every((node) => {
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && Boolean(node.style.transform);
        }),
      );
      assert.equal(initialNodeMeasurements, true, "React Flow node measurement/layout initialization must complete");
      const initialViewportTransform = await page.evaluate(
        () => getComputedStyle(document.querySelector(".react-flow__viewport")).transform,
      );
      assert.ok(initialViewportTransform && initialViewportTransform !== "none");

      // Incremental page expansion: first continuation page.
      const beforeIncremental = await pageStatus(page);
      const incrementalStart = performance.now();
      await page.locator('[data-testid="graph-load-more"]').click();
      await waitForStatus(
        page,
        (data, previous) =>
          data.loadedNodes > previous.loadedNodes ||
          data.loadedRelationships > previous.loadedRelationships,
        {
          loadedNodes: beforeIncremental.loadedNodes,
          loadedRelationships: beforeIncremental.loadedRelationships,
        },
        30_000,
      );
      await waitForMergedRendered(page, IDS.workspaceB, IDS.userB);
      const incrementalPageMs = performance.now() - incrementalStart;
      const afterIncremental = await pageStatus(page);
      const incrementalEntry = await graphCacheEntry(
        page,
        IDS.workspaceB,
        IDS.userB,
        "canvas",
      );
      const incrementalMerged = mergeCachedPages(incrementalEntry.data.pages);
      assert.equal(
        await page.locator(".react-flow__minimap-node").count(),
        incrementalMerged.projection.nodeCount,
      );
      const incrementalVisibleNodes = await page.locator(".react-flow__node").count();
      const incrementalVisibleEdges = await page.locator(".react-flow__edge").count();
      assert.ok(
        incrementalVisibleNodes > 0,
        "Incremental page must render visible React Flow nodes",
      );

      // Fully load the approved workload through real continuation requests.
      const fullLoadStart = performance.now();
      let guard = 0;
      while (guard < 80) {
        const status = await pageStatus(page);
        if (!status.hasNextPage) break;
        const previous = {
          loadedNodes: status.loadedNodes,
          loadedRelationships: status.loadedRelationships,
        };
        await page.locator('[data-testid="graph-load-more"]').click();
        await waitForStatus(
          page,
          (data, previousValue) =>
            data.loadedNodes > previousValue.loadedNodes ||
            data.loadedRelationships > previousValue.loadedRelationships,
          previous,
          30_000,
        );
        guard += 1;
      }
      assert.ok(guard < 80, "Pagination must terminate");
      await waitForStatus(
        page,
        (data, expected) =>
          data.loadedNodes === expected.nodeCount &&
          data.loadedRelationships === expected.canonicalRelationships &&
          !data.hasNextPage,
        {
          nodeCount: fixture.nodeCount,
          canonicalRelationships: fixture.canonicalRelationships,
        },
        30_000,
      );
      const finalEntry = await graphCacheEntry(
        page,
        IDS.workspaceB,
        IDS.userB,
        "canvas",
      );
      const finalMerged = mergeCachedPages(finalEntry.data.pages);
      assert.equal(finalMerged.snapshot.nodes.length, fixture.nodeCount);
      assert.equal(
        finalMerged.snapshot.relationships.length,
        fixture.canonicalRelationships,
      );
      assert.equal(
        finalMerged.projection.edgeCount,
        fixture.renderedEdgeSegments,
      );
      await waitForReactFlowReadiness(page, {
        snapshot: finalMerged.snapshot,
        projection: finalMerged.projection,
        timeout: 30_000,
      });
      const fullLoadMs = performance.now() - fullLoadStart;
      assert.equal(
        await page.locator(".react-flow__minimap-node").count(),
        fixture.nodeCount,
      );
      const fullVisibleNodes = await page.locator(".react-flow__node").count();
      const fullVisibleEdges = await page.locator(".react-flow__edge").count();
      assert.ok(fullVisibleNodes > 0, "Fully loaded graph must render visible nodes");
      assert.ok(fullVisibleEdges > 0, "Fully loaded graph must render visible edges");

      // Actual panning interaction with viewport displacement and frame stats.
      const pan = await measurePan(page);
      assert.ok(
        pan.displacementPx >= perfResults.thresholds.panDisplacementPx,
        `${size}-node pan must measurably move the viewport (${pan.displacementPx}px)`,
      );
      const zoom = await measureZoom(page);

      // Focus readiness: actual rendered one-hop neighbourhood, not toolbar only.
      // Select a deterministic connected root node from the loaded graph.
      // The workload has 1000 nodes with 1900 canonical relationships, ensuring
      // most nodes have at least one connection for meaningful neighbourhood rendering.
      // Warm the independently keyed Focus pages before measuring its warm view
      // readiness. Page retrieval remains bounded; no cache/store injection.
      await switchView(page, "Focus");
      // Focus is a separate bounded query: wait until its first page has
      // produced the status HUD before paginating the warm-up loop.
      await page
        .locator('[data-testid="graph-page-status"]')
        .waitFor({ timeout: 30_000 });
      for (let pageNumber = 0; (await pageStatus(page)).hasNextPage; pageNumber += 1) {
        assert.ok(pageNumber < 80, "Focus pagination must terminate");
        const previous = (await graphCacheEntry(page, IDS.workspaceB, IDS.userB, "focus")).data.pages.length;
        await page.getByTestId("graph-load-more").click();
        await page.waitForFunction((previous) => window.__SYMPOSIUM_DEMO__.queryCache().some((entry) => entry.queryKey[0] === "graph" && entry.queryKey[3] === "focus" && entry.data?.pages?.length > previous), previous);
      }
      await switchView(page, "Canvas");
      await selectNode(page, syntheticNodeId(0));
      const focusStart = performance.now();
      await page
        .locator('[aria-label="Graph view"]')
        .getByRole("button", { name: "Focus", exact: true })
        .click();
      await page.locator('[data-testid="focus-view-bar"]').waitFor({ timeout: 30_000 });
      await waitForStatus(
        page,
        (data) => data.scope === "workspace",
        null,
        30_000,
      );
      const focusEntry = await graphCacheEntry(
        page,
        IDS.workspaceB,
        IDS.userB,
        "focus",
      );
      assert.ok(focusEntry?.data?.pages?.length);
      const focusSnapshot = mergeCachedPages(focusEntry.data.pages).snapshot;
      const focusExpected = computeExpectedFocusProjection(focusSnapshot, 1, syntheticNodeId(0));
      assert.ok(focusExpected.nodeIds.length > 1 && focusExpected.edgeCount > 0, "Connected Focus root must have a nonempty neighbourhood");
      assert.ok(focusExpected.rootId);
      const includedFocusIds = new Set(focusExpected.nodeIds);
      const focusExpectedSnapshot = {
        nodes: focusSnapshot.nodes.filter((node) => includedFocusIds.has(node.id)),
        relationships: focusSnapshot.relationships.filter((relationship) =>
          relationship.memberIds.every((id) => includedFocusIds.has(id)),
        ),
      };
      const focusExpectedProjection = expectedCanvasProjection(
        focusExpectedSnapshot,
      );
      assert.equal(focusExpectedProjection.nodeCount, focusExpected.nodeIds.length);
      assert.equal(focusExpectedProjection.edgeCount, focusExpected.edgeCount);
      await waitForReactFlowReadiness(page, {
        snapshot: focusExpectedSnapshot,
        projection: focusExpectedProjection,
        rootId: focusExpected.rootId,
      });
      const focusReadyMs = performance.now() - focusStart;
      assert.equal(
        await page.locator(".react-flow__minimap-node").count(),
        focusExpected.nodeIds.length,
      );
      const focusVisibleNodes = await page.locator(".react-flow__node").count();
      const focusVisibleEdges = await page.locator(".react-flow__edge").count();
      assert.ok(focusVisibleNodes > 0, "Focus neighbourhood must render visible nodes");
      assert.equal(
        await page.locator(`[data-id="${focusExpected.rootId}"]`).count(),
        1,
        "Focus root must be visibly rendered",
      );
      const focusBarText = await page.locator('[data-testid="focus-view-bar"]').innerText();
      const rootTitle = focusSnapshot.nodes.find((node) => node.id === focusExpected.rootId)?.title;
      assert.ok(rootTitle && focusBarText.includes(rootTitle.slice(0, 12)));

      const result = {
        workload: {
          nodes: fixture.nodeCount,
          canonicalRelationships: fixture.canonicalRelationships,
          renderedEdgeSegments: fixture.renderedEdgeSegments,
          pairConnections: fixture.pairCount,
          multiMemberConnections: fixture.tripleCount,
        },
        initialBoundedViewMs: Number(initialBoundedViewMs.toFixed(1)),
        initialLoadedNodes: initialStatus.loadedNodes,
        initialLoadedRelationships: initialStatus.loadedRelationships,
        initialRenderedNodes: initialVisibleNodes,
        initialRenderedEdges: initialVisibleEdges,
        initialProjectedNodes: firstProjection.nodeCount,
        initialProjectedEdges: firstProjection.edgeCount,
        initialTotalNodes: initialStatus.totalNodes,
        initialTotalRelationships: initialStatus.totalRelationships,
        incrementalPageMs: Number(incrementalPageMs.toFixed(1)),
        incrementalLoadedNodes: afterIncremental.loadedNodes,
        incrementalLoadedRelationships: afterIncremental.loadedRelationships,
        incrementalRenderedNodes: incrementalVisibleNodes,
        incrementalRenderedEdges: incrementalVisibleEdges,
        incrementalProjectedNodes: incrementalMerged.projection.nodeCount,
        incrementalProjectedEdges: incrementalMerged.projection.edgeCount,
        fullLoadMs: Number(fullLoadMs.toFixed(1)),
        fullLoadPages: finalEntry.data.pages.length,
        fullLoadedNodes: finalMerged.snapshot.nodes.length,
        fullLoadedCanonicalRelationships: finalMerged.snapshot.relationships.length,
        fullLoadedRenderedSegments: finalMerged.projection.edgeCount,
        fullRenderedNodes: fullVisibleNodes,
        fullRenderedEdges: fullVisibleEdges,
        focusReadyMs: Number(focusReadyMs.toFixed(1)),
        focusLoadedNodes: focusSnapshot.nodes.length,
        focusProjectionNodes: focusExpected.nodeIds.length,
        focusRenderedNodes: focusVisibleNodes,
        focusRenderedEdges: focusVisibleEdges,
        focusProjectionEdges: focusExpected.edgeCount,
        focusRootId: focusExpected.rootId,
        panDisplacementPx: pan.displacementPx,
        panFps: pan.fps,
        panP95FrameMs: pan.p95FrameMs,
        panFrames: pan.frames,
        panElapsedMs: pan.elapsedMs,
        zoomChanged: zoom.before !== zoom.after,
      };
      perfResults[String(size)] = result;
      console.log(`PERF ${size}: ${JSON.stringify(result)}`);
      assert.ok(
        result.initialBoundedViewMs <= perfResults.thresholds.initialBoundedViewMs,
        `${size}-node initial bounded graph view took ${result.initialBoundedViewMs}ms`,
      );
      assert.ok(
        result.incrementalPageMs <= perfResults.thresholds.incrementalPageMs,
        `${size}-node incremental page expansion took ${result.incrementalPageMs}ms`,
      );
      assert.ok(
        result.focusReadyMs <= perfResults.thresholds.focusReadyMs,
        `${size}-node rendered Focus readiness took ${result.focusReadyMs}ms`,
      );
      assert.ok(
        result.panFps >= perfResults.thresholds.panFps,
        `${size}-node actual pan FPS ${result.panFps} below ${perfResults.thresholds.panFps}`,
      );
      assert.ok(
        result.panP95FrameMs <= perfResults.thresholds.panP95FrameMs,
        `${size}-node pan p95 frame ${result.panP95FrameMs}ms above ${perfResults.thresholds.panP95FrameMs}ms`,
      );
      await context.close();
    }
    log(`Scenario P: representative 100/500/1000-node workloads with ${perfResults["100"].workload.renderedEdgeSegments}/${perfResults["500"].workload.renderedEdgeSegments}/${perfResults["1000"].workload.renderedEdgeSegments} rendered edge segments measured with real React Flow readiness, Focus neighbourhood and panning viewport displacement (${JSON.stringify(perfResults)})`);
  }

  // =========================================================================
  // Scenario Q — Mobile overlay integrity
  // =========================================================================
  {
    console.log("\n=== Scenario Q: Mobile overlay integrity ===");
    const viewports = [
      { name: "390x844", width: 390, height: 844, mobile: true },
      { name: "360x800", width: 360, height: 800, mobile: true },
      { name: "768x1024", width: 768, height: 1024, mobile: false },
      { name: "1280x800", width: 1280, height: 800, mobile: false },
      { name: "1440x1000", width: 1440, height: 1000, mobile: false },
    ];
    const overlapResults = [];
    for (const viewport of viewports) {
      const { context, page } = await freshPage(`scenario-Q-${viewport.name}`, {
        viewport: { width: viewport.width, height: viewport.height },
        hasTouch: viewport.mobile,
        isMobile: viewport.mobile,
      });
      await gotoPlayground(page);
      if (viewport.width < 1024) {
        await page
          .locator('[data-testid="mobile-view-switcher"]')
          .selectOption({ label: "Sphere" });
        await page.waitForTimeout(700);
      } else {
        await switchView(page, "Sphere");
      }
      await page.locator('[data-testid="sphere-view-bar"]').waitFor();
      const geometry = await page.evaluate(() => {
        const sphereBar = document
          .querySelector('[data-testid="sphere-view-bar"]')
          .getBoundingClientRect();
        const summary = document
          .querySelector('[data-testid="demo-controls-summary"]')
          .getBoundingClientRect();
        const canvasTop = document.querySelector('[data-testid="playground-canvas"]').getBoundingClientRect().top;
        const sphereText = document.querySelector('[data-testid="sphere-view-bar"]')
          .textContent ?? "";
        const overlaps = !(
          sphereBar.right <= summary.left + 0.5 ||
          sphereBar.left >= summary.right - 0.5 ||
          sphereBar.bottom <= summary.top + 0.5 ||
          sphereBar.top >= summary.bottom - 0.5
        );
        return {
          sphereBar: { x: sphereBar.x, y: sphereBar.y, width: sphereBar.width, height: sphereBar.height },
          summary: { x: summary.x, y: summary.y, width: summary.width, height: summary.height },
          overlaps,
          canvasTop,
          sphereText: sphereText.replace(/\s+/g, " ").trim(),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      assert.equal(geometry.overlaps, false, `Sphere heading/summary must not overlap demo controls at ${viewport.name}`);
      assert.equal(geometry.overflow, false, `No horizontal overflow at ${viewport.name}`);
      assert.ok(
        geometry.sphereText.includes("Personal Thinking Sphere") ||
          geometry.sphereText.includes("Sphere"),
        "Sphere heading must remain visible",
      );
      assert.ok(geometry.sphereText.includes("thoughts"), "Sphere summary counts must remain visible");
      if (viewport.width >= 1400) {
        assert.ok(
          geometry.sphereBar.y - geometry.canvasTop < 30 && geometry.summary.y - geometry.canvasTop < 30,
          "Desktop layout should keep both top overlays at the top edge",
        );
      } else {
        assert.ok(
          geometry.sphereBar.y >= geometry.summary.y + geometry.summary.height,
          "Compact layout should stack the Sphere bar below the demo summary",
        );
      }
      // Demo controls remain accessible and the Sphere toggle is interactive.
      await page.locator('[data-testid="demo-controls-summary"]').click();
      const detailsOpen = await page.evaluate(() =>
        [...document.querySelectorAll("details")].some((details) => details.open),
      );
      assert.equal(detailsOpen, true, "Demo controls must remain expandable");
      await page.locator('[data-testid="demo-controls-summary"]').click();
      await page.locator('[data-testid="sphere-expand-toggle"]').click();
      assert.equal(
        await page.locator('[data-testid="sphere-expand-toggle"]').getAttribute("aria-pressed"),
        "true",
        "Sphere controls must remain clickable and unobstructed",
      );
      const centerInteractive = await page.evaluate(() => {
        const canvas = document.querySelector('[data-testid="playground-canvas"]');
        const rect = canvas.getBoundingClientRect();
        const element = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return Boolean(element && !element.closest('[data-testid="sphere-view-bar"]') && !element.closest("details"));
      });
      assert.equal(centerInteractive, true, "Overlays must not intercept unrelated graph interaction");
      if (viewport.name === "390x844") {
        await shot(page, "fe07-r1-mobile-sphere-390x844.png");
      }
      overlapResults.push({ viewport: viewport.name, ...geometry });
      await context.close();
    }

    // All three approved themes remain intact at the corrected mobile size.
    for (const theme of ["obsidian", "pearl", "sand"]) {
      const { context, page } = await freshPage(`scenario-Q-theme-${theme}`, {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await gotoPlayground(page);
      await page.evaluate((value) => {
        localStorage.setItem("symposium.theme.v1", value);
      }, theme);
      await page.reload({ waitUntil: "networkidle" });
      await waitForGraph(page);
      await page
        .locator('[data-testid="mobile-view-switcher"]')
        .selectOption({ label: "Sphere" });
      await page.waitForTimeout(700);
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.theme),
        theme,
      );
      const overlap = await page.evaluate(() => {
        const sphereBar = document
          .querySelector('[data-testid="sphere-view-bar"]')
          .getBoundingClientRect();
        const summary = document
          .querySelector('[data-testid="demo-controls-summary"]')
          .getBoundingClientRect();
        return (
          sphereBar.right > summary.left + 0.5 &&
          sphereBar.left < summary.right - 0.5 &&
          sphereBar.bottom > summary.top + 0.5 &&
          sphereBar.top < summary.bottom - 0.5
        );
      });
      assert.equal(overlap, false, `Overlay overlap must remain fixed in ${theme} theme`);
      if (theme === "sand") {
        await shot(page, "fe07-r1-mobile-sphere-sand.png");
      }
      await context.close();
    }
    log(`Scenario Q: 390x844, 360x800, 768x1024, 1280x800 and 1440x1000 viewports have non-overlapping Sphere heading/summary and demo controls with accessible controls, no overflow, unobstructed graph center and intact Obsidian/Pearl/Sand themes (${JSON.stringify(overlapResults.map((item) => ({ viewport: item.viewport, overlaps: item.overlaps })))}); mobile screenshot captured`);
  }

  assert.equal(
    consoleErrors.length,
    0,
    `Console/page errors were captured:\n${consoleErrors.join("\n")}`,
  );
  console.log(`PERF_JSON ${JSON.stringify(perfResults)}`);
  console.log(`\nFE-07-R1 corrective browser verification completed (${results.length} groups).`);
} catch (error) {
  if (consoleErrors.length > 0) {
    console.error("Captured console/page errors:\n" + consoleErrors.join("\n"));
  }
  throw error;
} finally {
  await browser.close();
}
