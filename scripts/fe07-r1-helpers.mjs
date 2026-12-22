import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

export const IDS = {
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
  layoutA: "40000000-0000-4000-8000-000000000001",
};

export const PERF_HARDWARE = {
  platform: process.platform,
  release: os.release(),
  cpu: os.cpus()[0]?.model ?? "unknown",
  logicalCpus: os.cpus().length,
  totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
  node: process.version,
  browser: "installed Chrome channel (headless)",
};

export const WORKLOAD_SPECS = {
  100: { nodeCount: 100, pairCount: 180, tripleCount: 10 },
  500: { nodeCount: 500, pairCount: 900, tripleCount: 50 },
  1000: { nodeCount: 1000, pairCount: 1800, tripleCount: 100 },
};

export function syntheticNodeId(index) {
  return `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

export function syntheticConnectionId(prefix, index) {
  return `${prefix}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

export function createHarness(browser, baseUrl, shotDir) {
  fs.mkdirSync(shotDir, { recursive: true });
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

  async function waitForGraph(page) {
    await page
      .locator('[aria-label="Graph counts"]')
      .waitFor({ timeout: 30_000 });
    await page.waitForTimeout(250);
  }

  async function gotoPlayground(page) {
    await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
    await waitForGraph(page);
  }

  async function waitForCounts(page, expected, timeout = 30_000) {
    await page.waitForFunction(
      ({ nodes, relationships }) => {
        const text = (
          document.querySelector('[aria-label="Graph counts"]')?.textContent ?? ""
        )
          .replace(/\s+/g, " ")
          .trim();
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

  async function queryCacheEntries(page) {
    const entries = await page.evaluate(
      () => window.__SYMPOSIUM_DEMO__?.queryCache?.() ?? null,
    );
    assert.ok(Array.isArray(entries), "Query cache inspection unavailable");
    return entries;
  }

  async function queryCacheText(page) {
    return JSON.stringify(await queryCacheEntries(page));
  }

  async function graphCacheEntry(page, workspaceId, userId, viewKey) {
    const entries = await queryCacheEntries(page);
    return entries.find((entry) => {
      const key = entry.queryKey;
      return (
        Array.isArray(key) &&
        key[0] === "graph" &&
        key[1] === workspaceId &&
        key[2] === userId &&
        key[3] === viewKey
      );
    });
  }

  async function openDemoControls(page) {
    const isOpen = await page.evaluate(() =>
      [...document.querySelectorAll("details")].some(
        (details) =>
          details.open &&
          (details.querySelector("summary")?.textContent ?? "").includes("Demo"),
      ),
    );
    if (!isOpen) {
      await page.locator("details summary").filter({ hasText: "Demo" }).click();
      await page.waitForTimeout(250);
    }
  }

  async function switchSession(page, displayName) {
    await openDemoControls(page);
    await page.getByRole("button", { name: new RegExp(displayName) }).first().click();
    await page.waitForTimeout(900);
    await waitForGraph(page);
  }

  async function switchView(page, label) {
    const group = page.locator('[aria-label="Graph view"]');
    await group.getByRole("button", { name: label, exact: true }).click();
    await page.waitForTimeout(500);
  }

  async function shot(page, name) {
    await page.screenshot({ path: path.join(shotDir, name) });
  }

  return {
    consoleErrors,
    results,
    log,
    watch,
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
  };
}

/** Builds an approved 100/500/1000 node workload with a 2x edge-segment mix. */
export async function seedWorkloadGraph(page, spec, scope = IDS) {
  const { nodeCount, pairCount, tripleCount } = spec;
  const base = Date.parse("2026-12-15T09:00:00.000Z");
  await page.evaluate(
    async ({ nodeCount, pairCount, tripleCount, workspaceId, userId, base }) => {
      const names = (await indexedDB.databases())
        .map((item) => item.name)
        .filter((name) => name && name.startsWith("symposium-demo"));
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(names[0]);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const nodeId = (index) =>
        `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const connectionId = (prefix, index) =>
        `${prefix}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
      const stamp = (offsetSeconds) =>
        new Date(base + offsetSeconds * 1000).toISOString();
      const tx = db.transaction(
        ["observations", "connections", "connectionMembers"],
        "readwrite",
      );
      const nodeIds = [];
      for (let index = 0; index < nodeCount; index += 1) {
        const id = nodeId(index);
        nodeIds.push(id);
        tx.objectStore("observations").put({
          id,
          workspaceId,
          createdBy: userId,
          kind: "observation",
          origin: "manual",
          title: `Synthetic workload observation ${index}`,
          safeSummary: `Synthetic safe workload summary ${index}`,
          dimension: "synthetic",
          tags: ["performance"],
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: stamp(index + 1),
          updatedAt: stamp(index + 1),
        });
      }
      const putConnection = (id, memberIds, title, stampValue) => {
        tx.objectStore("connections").put({
          id,
          workspaceId,
          createdBy: userId,
          kind: "connection",
          title,
          safeSummary: "Synthetic workload relationship",
          memberIds,
          status: "ready",
          activeRevisionId: null,
          version: 1,
          createdAt: stampValue,
          updatedAt: stampValue,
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
      for (let index = 0; index < pairCount; index += 1) {
        const first = nodeIds[(index * 2) % nodeCount];
        let second = nodeIds[(index * 2 + 1) % nodeCount];
        if (second === first) second = nodeIds[(index + 1) % nodeCount];
        putConnection(
          connectionId("9", index),
          [first, second],
          `Synthetic pair ${index}`,
          stamp(100000 + index),
        );
      }
      for (let index = 0; index < tripleCount; index += 1) {
        const members = [
          nodeIds[index % nodeCount],
          nodeIds[(index + 1) % nodeCount],
          nodeIds[(index + 2) % nodeCount],
        ];
        putConnection(
          connectionId("a", index),
          members,
          `Synthetic multi-member ${index}`,
          stamp(200000 + index),
        );
      }
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    {
      nodeCount,
      pairCount,
      tripleCount,
      workspaceId: scope.workspaceId,
      userId: scope.userId,
      base,
    },
  );
  return {
    nodeCount,
    pairCount,
    tripleCount,
    canonicalRelationships: pairCount + tripleCount,
    renderedEdgeSegments: pairCount + tripleCount * 2,
  };
}

/**
 * Expected visible graph from a page snapshot after the Canvas projection:
 * relationships with any unloaded endpoint are omitted (no dangling edges).
 */
export function expectedCanvasProjection(snapshot) {
  const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
  const relationships = snapshot.relationships.filter((relationship) =>
    relationship.memberIds.every((id) => nodeIds.has(id)),
  );
  const edgePairs = [];
  for (const relationship of relationships) {
    const [first, ...others] = relationship.memberIds;
    for (const other of others) {
      edgePairs.push([first, other]);
    }
  }
  return {
    nodeCount: snapshot.nodes.length,
    relationshipCount: relationships.length,
    edgeCount: edgePairs.length,
    edgePairs,
  };
}

/** Merges infinite-query pages into the effective loaded Canvas projection. */
export function mergeCachedPages(pages) {
  const nodes = new Map();
  const relationships = new Map();
  for (const page of pages) {
    for (const node of page.snapshot.nodes) nodes.set(node.id, node);
    for (const relationship of page.snapshot.relationships) {
      relationships.set(relationship.id, relationship);
    }
  }
  const snapshot = {
    nodes: [...nodes.values()],
    relationships: [...relationships.values()],
  };
  return {
    snapshot,
    projection: expectedCanvasProjection(snapshot),
  };
}

export function computeExpectedFocusProjection(snapshot, depth = 1) {
  const nodes = snapshot.nodes;
  const relationships = snapshot.relationships;
  if (nodes.length === 0) {
    return { rootId: null, nodeIds: [], edgeCount: 0 };
  }
  const degree = new Map(nodes.map((node) => [node.id, 0]));
  for (const relationship of relationships) {
    for (const memberId of relationship.memberIds) {
      if (degree.has(memberId)) {
        degree.set(memberId, (degree.get(memberId) ?? 0) + 1);
      }
    }
  }
  const rootId = [...nodes].sort(
    (left, right) =>
      (degree.get(right.id) ?? 0) - (degree.get(left.id) ?? 0) ||
      left.id.localeCompare(right.id),
  )[0].id;
  const adjacency = new Map(nodes.map((node) => [node.id, new Set()]));
  for (const relationship of relationships) {
    for (let index = 0; index < relationship.memberIds.length; index += 1) {
      for (
        let other = index + 1;
        other < relationship.memberIds.length;
        other += 1
      ) {
        const source = relationship.memberIds[index];
        const target = relationship.memberIds[other];
        if (!adjacency.has(source) || !adjacency.has(target)) continue;
        adjacency.get(source).add(target);
        adjacency.get(target).add(source);
      }
    }
  }
  const distances = new Map([[rootId, 0]]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift();
    const distance = distances.get(current) ?? 0;
    if (distance >= depth) continue;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (distances.has(neighbor)) continue;
      distances.set(neighbor, distance + 1);
      queue.push(neighbor);
    }
  }
  const included = new Set(distances.keys());
  const induced = relationships.filter((relationship) =>
    relationship.memberIds.every((id) => included.has(id)),
  );
  return {
    rootId,
    nodeIds: [...included],
    edgeCount: induced.reduce(
      (sum, relationship) => sum + Math.max(0, relationship.memberIds.length - 1),
      0,
    ),
  };
}

export async function waitForReactFlowReadiness(
  page,
  { snapshot, projection, rootId = null, timeout = 30_000 },
) {
  const loadedIds = snapshot.nodes.map((node) => node.id);
  const expected = projection ?? expectedCanvasProjection(snapshot);
  const edgePairs = expected.edgePairs ?? [];
  try {
    await page.waitForFunction(
      ({ loadedIds, loadedCount, edgePairs, rootId }) => {
        const nodes = [...document.querySelectorAll(".react-flow__node")];
        const edges = [...document.querySelectorAll(".react-flow__edge")];
        const minimapNodes = document.querySelectorAll(
          ".react-flow__minimap-node",
        );
        // React Flow's minimap mirrors every node known to its measured store;
        // bounded loading therefore must produce exactly the loaded page size.
        if (minimapNodes.length !== loadedCount) return false;
        if (loadedCount > 0 && nodes.length === 0) return false;
        const viewport = document.querySelector(".react-flow__viewport");
        const transform = viewport ? getComputedStyle(viewport).transform : "";
        if (!transform || transform === "none") return false;
        const loaded = new Set(loadedIds);
        const visible = new Set();
        for (const node of nodes) {
          const id = node.getAttribute("data-id");
          if (!id || !loaded.has(id)) return false;
          const rect = node.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          if (!node.style.transform) return false;
          visible.add(id);
        }
        if (rootId && !visible.has(rootId)) return false;
        let induced = 0;
        for (const [source, target] of edgePairs) {
          if (visible.has(source) && visible.has(target)) induced += 1;
        }
        // React Flow renders all edges whose endpoints are visible plus any
        // edge whose path crosses the viewport; never more than the loaded set.
        if (edges.length < induced) return false;
        if (edges.length > edgePairs.length) return false;
        return true;
      },
      {
        loadedIds,
        loadedCount: expected.nodeCount,
        edgePairs,
        rootId,
      },
      { timeout },
    );
  } catch (error) {
    const actual = await page.evaluate(() => ({
      visibleNodes: document.querySelectorAll(".react-flow__node").length,
      visibleEdges: document.querySelectorAll(".react-flow__edge").length,
      minimapNodes: document.querySelectorAll(".react-flow__minimap-node").length,
      nodeIds: [...document.querySelectorAll(".react-flow__node")].map((node) =>
        node.getAttribute("data-id"),
      ),
      viewport: document.querySelector(".react-flow__viewport")
        ? getComputedStyle(document.querySelector(".react-flow__viewport")).transform
        : null,
      canvasText:
        document.querySelector('[data-testid="playground-canvas"]')?.textContent?.slice(0, 500) ??
        null,
    }));
    throw new Error(
      `React Flow readiness timeout: expected ${JSON.stringify({
        loadedNodes: expected.nodeCount,
        loadedEdges: expected.edgeCount,
        rootId,
      })}, actual ${JSON.stringify(actual)} (${error.message})`,
    );
  }
}

export async function waitForRenderedPage(page, entry, { pageIndex = null } = {}) {
  const pages = entry?.data?.pages ?? [];
  const snapshot =
    pageIndex === null
      ? mergeCachedPages(pages).snapshot
      : pages[pageIndex].snapshot;
  const projection = expectedCanvasProjection(snapshot);
  await waitForReactFlowReadiness(page, { snapshot, projection });
  return projection;
}

export async function measurePan(page) {
  const pane = page.locator(".react-flow__pane").first();
  const box = await pane.boundingBox();
  assert.ok(box && box.width > 50 && box.height > 50, "React Flow pane must be visible");
  const readViewport = () =>
    page.evaluate(() => {
      const viewport = document.querySelector(".react-flow__viewport");
      const transform = viewport ? getComputedStyle(viewport).transform : "none";
      const match = transform.match(/matrix\(([^)]+)\)/);
      if (!match) return { transform, x: 0, y: 0, scale: 1 };
      const parts = match[1].split(",").map(Number);
      return { transform, x: parts[4], y: parts[5], scale: parts[0] };
    });
  const before = await readViewport();
  const framePromise = page.evaluate(
    () =>
      new Promise((resolve) => {
        const frames = [];
        let last = performance.now();
        const started = last;
        window.__fe07StopPan = () => {
          resolve({
            frames,
            elapsedMs: performance.now() - started,
          });
        };
        const tick = (time) => {
          frames.push(time - last);
          last = time;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let step = 1; step <= 18; step += 1) {
    await page.mouse.move(cx - step * 12, cy - step * 5, { steps: 2 });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.evaluate(() => window.__fe07StopPan?.());
  const frameData = await framePromise;
  const after = await readViewport();
  const displacement = Math.hypot(after.x - before.x, after.y - before.y);
  const samples = frameData.frames.filter((value) => value > 0);
  const sorted = [...samples].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  return {
    before,
    after,
    displacementPx: Number(displacement.toFixed(1)),
    frames: samples.length,
    elapsedMs: Number(frameData.elapsedMs.toFixed(1)),
    fps: Number(
      (samples.length / Math.max(1, frameData.elapsedMs / 1000)).toFixed(1),
    ),
    p95FrameMs: Number(p95.toFixed(2)),
  };
}

export async function measureZoom(page) {
  const pane = page.locator(".react-flow__pane").first();
  const box = await pane.boundingBox();
  assert.ok(box);
  const before = await page.evaluate(() => {
    const viewport = document.querySelector(".react-flow__viewport");
    return viewport ? getComputedStyle(viewport).transform : "none";
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -260);
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => {
    const viewport = document.querySelector(".react-flow__viewport");
    return viewport ? getComputedStyle(viewport).transform : "none";
  });
  assert.notEqual(before, after, "Zoom interaction must change the actual viewport transform");
  return { before, after };
}

export async function selectNode(page, id) {
  let node = page.locator(`[data-entity-id="${id}"]:visible`).first();
  if ((await node.count()) === 0) {
    const fit = page.getByRole("button", { name: "Fit graph to screen" });
    if ((await fit.count()) > 0) {
      await fit.click();
      await page.waitForTimeout(700);
    }
    node = page.locator(`[data-entity-id="${id}"]:visible`).first();
  }
  await node.waitFor({ timeout: 10_000 });
  await node.click({ position: { x: 80, y: 28 } });
  await page.waitForTimeout(350);
}
