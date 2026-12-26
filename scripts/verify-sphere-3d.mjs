import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { chromium } from "@playwright/test";

import { createHarness, IDS } from "./fe07-r1-helpers.mjs";

/**
 * Targeted browser verification for the experimental genuine 3D Sphere.
 * Covers lazy loading, real WebGL rendering, orbit/zoom, hover, selection,
 * connected-path emphasis, individual sphere dragging along the spherical
 * surface, scoped persistence, reset controls, keyboard access, research
 * navigation, shared backgrounds, all nine themes, reduced motion, graceful
 * fallback (no WebGL + context loss), classic Sphere preservation and
 * performance at 100/500/1000 nodes.
 */

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const evidenceDir = path.resolve(
  process.env.SPHERE3D_EVIDENCE_DIR ??
    "../Symposium-verification-evidence/sphere-3d",
);
fs.mkdirSync(evidenceDir, { recursive: true });
const INTRO_COOKIE = "symposium_intro_seen";
const THEMES = [
  ["obsidian", "Obsidian"],
  ["pearl", "Pearl"],
  ["sand", "Sand"],
  ["ember", "Ember"],
  ["glacier", "Glacier"],
  ["oxford", "Oxford"],
  ["rose", "Rosé"],
  ["abyss", "Abyss"],
  ["saffron", "Saffron"],
];
const SPHERE_WORKLOAD_SPECS = {
  100: { nodeCount: 100, pairCount: 200 },
  500: { nodeCount: 500, pairCount: 1000 },
  1000: { nodeCount: 1000, pairCount: 2000 },
};
const SPHERE_PERF_THRESHOLDS = {
  initialLoadMs: 5000,
  fps: 24,
  hoverLatencyMs: 400,
  selectionLatencyMs: 400,
  zoomLatencyMs: 400,
  dragFps: 24,
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, evidenceDir);
const perfResults = {};
let failure = null;

async function setCookie(context) {
  await context.addCookies([{ name: INTRO_COOKIE, value: "1", url: baseUrl }]);
}

async function waitReady(page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-testid="sphere3d-surface"]')
        ?.getAttribute("data-ready") === "true",
    null,
    { timeout: 45_000 },
  );
  await page.waitForTimeout(420);
}

async function openSphere3D(page) {
  await harness.gotoPlayground(page);
  await harness.switchView(page, "Sphere");
  await page.locator('[data-testid="sphere-experience-3d"]').waitFor();
  await page.locator('[data-testid="sphere-experience-3d"]').click();
  await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
  await waitReady(page);
}

async function findVisibleNode(page) {
  return page.evaluate(() => {
    const probe = window.__symposiumSphere3D;
    const surface = document
      .querySelector('[data-testid="sphere3d-surface"]')
      .getBoundingClientRect();
    for (const id of probe.getNodeIds()) {
      const pos = probe.getNodeScreenPosition(id);
      if (!pos || !pos.visible || !pos.front) continue;
      const x = surface.left + pos.x;
      const y = surface.top + pos.y;
      if (x < surface.left + 45 || x > surface.right - 45) continue;
      if (y < surface.top + 45 || y > surface.bottom - 45) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || top.getAttribute("data-testid") !== "sphere3d-canvas") continue;
      return { id, x, y };
    }
    return null;
  });
}

async function waitForState(page, predicate, timeout = 6000) {
  const started = Date.now();
  let state = null;
  while (Date.now() - started < timeout) {
    state = await page.evaluate(() => window.__symposiumSphere3D?.getState() ?? null);
    if (state && predicate(state)) return state;
    await page.waitForTimeout(40);
  }
  return state;
}

async function seedSphereWorkload(page, spec, scope = IDS) {
  const { nodeCount, pairCount } = spec;
  const base = Date.parse("2026-12-15T09:00:00.000Z");
  await page.evaluate(
    async ({ nodeCount, pairCount, workspaceId, userId, base }) => {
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
      const ids = [];
      for (let index = 0; index < nodeCount; index += 1) {
        const id = nodeId(index);
        ids.push(id);
        tx.objectStore("observations").put({
          id,
          workspaceId,
          createdBy: userId,
          kind: "self-observation",
          origin: "self_observation",
          title: `Synthetic sphere thought ${index}`,
          safeSummary: `Synthetic private thought ${index}`,
          dimension: "synthetic",
          tags: ["performance"],
          status: "ready",
          activeRevisionId: null,
          rawContext: null,
          version: 1,
          createdAt: stamp(index + 1),
          updatedAt: stamp(index + 1),
        });
      }
      const putSelfString = (id, memberIds, title, stampValue) => {
        tx.objectStore("connections").put({
          id,
          workspaceId,
          createdBy: userId,
          kind: "self-string",
          title,
          safeSummary: "Synthetic self-string relationship",
          rationale: "Synthetic personal rationale.",
          style: { tone: "normal", weight: 1, dash: "dashed" },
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
        const first = ids[(index * 2) % nodeCount];
        let second = ids[(index * 2 + 1) % nodeCount];
        if (second === first) second = ids[(index + 1) % nodeCount];
        putSelfString(
          connectionId("9", index),
          [first, second],
          `Synthetic thread ${index}`,
          stamp(100000 + index),
        );
      }
      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { nodeCount, pairCount, workspaceId: scope.workspaceId, userId: scope.userId, base },
  );
  return {
    nodeCount,
    relationships: pairCount,
    renderedSegments: pairCount,
  };
}

try {
  /* ------------------------------------------------------------------ */
  /* 1. Lazy loading, genuine 3D rendering, classic Sphere default       */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await harness.freshPage("sphere3d-core", {
      viewport: { width: 1440, height: 1000 },
    });
    await setCookie(context);
    await harness.gotoPlayground(page);
    const defaultView = await page
      .locator('[data-testid="playground-canvas"]')
      .getAttribute("data-view");
    assert.equal(defaultView, "canvas", "Canvas remains the default Playground mode");

    await harness.switchView(page, "Sphere");
    await page.locator('[data-testid="sphere-view-bar"]').waitFor();
    assert.equal(
      await page.locator('[data-testid="sphere-experience-classic"]').getAttribute("aria-pressed"),
      "true",
      "Existing Sphere stays the default Sphere experience",
    );
    assert.ok(
      (await page.locator(".react-flow").count()) > 0,
      "Classic Sphere renders the existing React Flow implementation",
    );
    await harness.shot(page, "01-classic-sphere-default.png");

    const scriptsBefore = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => /\.js(\?|$)/.test(name)),
    );
    const startedEnable = Date.now();
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
    await waitReady(page);
    const enableMs = Date.now() - startedEnable;

    const scriptsAfter = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => /\.js(\?|$)/.test(name)),
    );
    const newScripts = scriptsAfter.filter((name) => !scriptsBefore.includes(name));
    assert.ok(newScripts.length >= 1, "The experimental renderer chunk is requested lazily only after opt-in");

    const core = await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="sphere3d-canvas"]');
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      const probe = window.__symposiumSphere3D;
      return {
        webgl: Boolean(gl),
        stats: probe?.getStats(),
        state: probe?.getState(),
        nodeIds: probe?.getNodeIds().length,
        edgeCount: probe?.getEdgeCount(),
        switchThreeD: document.querySelector('[data-testid="sphere-experience-3d"]')?.getAttribute("aria-pressed"),
        hasControls: Boolean(document.querySelector('[data-testid="sphere3d-reset-layout"]')),
        background: document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant"),
      };
    });
    assert.equal(core.webgl, true, "The 3D sphere renders with a real WebGL context");
    assert.equal(core.nodeIds, 8, "Sphere data scope preserved (8 personal/bridged entities)");
    assert.equal(core.edgeCount, 5, "Canonical relationship segments preserved (5)");
    assert.ok(core.stats.triangles > 5000, "Genuine mesh geometry is rendered");
    assert.ok(core.stats.drawCalls >= 6, "Instanced spheres, arcs, shell and graticule render");
    assert.equal(core.switchThreeD, "true");
    assert.equal(core.hasControls, true);
    assert.equal(core.background, "grid", "Shared Playground background renders behind the 3D scene");
    harness.log(
      `Experimental 3D Sphere loads lazily (${enableMs}ms), renders genuine WebGL geometry (${core.stats.triangles} triangles, ${core.stats.drawCalls} draw calls) with the existing Sphere data scope (8 nodes / 5 canonical segments)`,
    );
    await harness.shot(page, "02-3d-default-obsidian.png");

    /* Hover ------------------------------------------------------------- */
    const target = await findVisibleNode(page);
    assert.ok(target, "A front-facing node is available for interaction");
    const hoverStart = Date.now();
    await page.mouse.move(target.x - 70, target.y - 50);
    await page.waitForTimeout(120);
    await page.mouse.move(target.x, target.y);
    await page.waitForFunction(
      (id) => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-hovered-node") === id,
      target.id,
      { timeout: 3000 },
    );
    const hoverLatencyMs = Date.now() - hoverStart;
    await page.waitForTimeout(250);
    const hover = await page.evaluate(() => {
      const probe = window.__symposiumSphere3D;
      const surface = document.querySelector('[data-testid="sphere3d-surface"]');
      const anchor = document.querySelector('[data-testid="sphere3d-hover-anchor"]');
      return {
        state: probe.getState(),
        title: surface.getAttribute("data-hovered-title"),
        anchorVisible: anchor.getAttribute("data-visible"),
        anchorText: anchor.textContent?.trim() ?? "",
      };
    });
    assert.equal(hover.state.hoveredNodeId, target.id, "Hovering a sphere illuminates the hovered entity");
    assert.ok(hover.state.relatedNodeCount >= 2, "Connected entities receive emphasis on hover");
    assert.ok(hover.state.highlightSegments >= 1, "Genuine incident relationship arcs are highlighted");
    assert.equal(hover.anchorVisible, "true", "Whole-sphere hover reveals the title tooltip");
    assert.ok(hover.anchorText.includes(hover.title), "The hover tooltip shows the complete title");
    await harness.shot(page, "03-3d-hover-obsidian.png");

    /* Selection --------------------------------------------------------- */
    const selectStart = Date.now();
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(
      (id) => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-selected-node") === id,
      target.id,
      { timeout: 2000 },
    );
    const selectionLatencyMs = Date.now() - selectStart;
    await page.mouse.move(target.x - 220, target.y - 140);
    await page.waitForTimeout(300);
    const selected = await page.evaluate(() => {
      const surface = document.querySelector('[data-testid="sphere3d-surface"]');
      const anchor = document.querySelector('[data-testid="sphere3d-selected-anchor"]');
      const open = document.querySelector('[data-testid="sphere3d-open-research"]');
      const probe = window.__symposiumSphere3D;
      return {
        selected: surface.getAttribute("data-selected-node"),
        state: probe.getState(),
        anchorVisible: anchor.getAttribute("data-visible"),
        anchorText: anchor.textContent?.trim() ?? "",
        openHref: open?.getAttribute("href") ?? null,
        inspector: document.querySelector('aside[aria-label="Inspector"]')?.textContent ?? "",
      };
    });
    assert.equal(selected.selected, target.id, "Clicking a sphere selects the canonical entity");
    assert.equal(selected.state.relatedNodeCount >= 2, true);
    assert.equal(selected.anchorVisible, "true", "Selected sphere keeps persistent illumination and label");
    assert.equal(selected.openHref, `/observations/${target.id}`, "Research navigation targets the entity workspace");
    assert.ok(selected.inspector.length > 20, "Selection stays synchronized with the shell inspector");
    await harness.shot(page, "04-3d-selected-obsidian.png");
    console.log(
      `INFO demo hover ${hoverLatencyMs}ms selection ${selectionLatencyMs}ms`,
    );

    /* Individual sphere dragging along the surface ---------------------- */
    await page.mouse.move(target.x, target.y);
    await page.waitForTimeout(200);
    const dragStart = await page.evaluate((id) => {
      const probe = window.__symposiumSphere3D;
      return { pos: probe.getNodeScreenPosition(id) };
    }, target.id);
    await page.mouse.down();
    await page.mouse.move(target.x + 80, target.y + 52, { steps: 12 });
    await page.waitForTimeout(160);
    const during = await page.evaluate((id) => ({
      pos: window.__symposiumSphere3D.getNodeScreenPosition(id),
      state: window.__symposiumSphere3D.getState(),
    }), target.id);
    assert.equal(during.state.draggingNodeId, target.id, "Dragging state is distinct from orbiting");
    assert.ok(
      Math.hypot(during.pos.x - dragStart.pos.x, during.pos.y - dragStart.pos.y) > 8,
      "Sphere moves along the spherical surface during drag",
    );
    await harness.shot(page, "05-3d-dragging-obsidian.png");
    await page.mouse.up();
    await page.waitForTimeout(450);
    const dropped = await page.evaluate((id) => {
      const probe = window.__symposiumSphere3D;
      const keys = Object.keys(localStorage).filter((key) => key.includes("sphere3d.positions"));
      return {
        pos: probe.getNodeScreenPosition(id),
        state: probe.getState(),
        keys,
        stored: keys[0] ? JSON.parse(localStorage.getItem(keys[0]) ?? "{}")[id] : null,
      };
    }, target.id);
    assert.equal(dropped.state.draggingNodeId, null);
    assert.equal(dropped.state.selectedNodeId, target.id, "Drag release does not lose the canonical selection");
    assert.ok(
      dropped.keys.includes(`symposium.sphere3d.positions.v1:${IDS.workspaceA}:${IDS.userA}`),
      "Manual 3D positions persist under a workspace + account scoped key",
    );
    assert.ok(dropped.stored, "Dragged entity position is stored as a unit vector");
    assert.ok(
      Math.abs(Math.hypot(dropped.stored.x, dropped.stored.y, dropped.stored.z) - 1) < 1e-6,
      "Persisted 3D position is a normalized spherical vector",
    );
    await harness.shot(page, "06-3d-dropped-obsidian.png");

    /* Persistence across reload ----------------------------------------- */
    await page.reload({ waitUntil: "networkidle" });
    await harness.waitForGraph(page);
    await harness.switchView(page, "Sphere");
    assert.equal(
      await page.locator('[data-testid="sphere-experience-classic"]').getAttribute("aria-pressed"),
      "true",
      "Reload safely defaults to the existing Sphere",
    );
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
    await waitReady(page);
    const reloaded = await page.evaluate((id) => {
      const probe = window.__symposiumSphere3D;
      return {
        hasProbe: Boolean(probe),
        pos: probe?.getNodeScreenPosition(id),
        stored: (() => {
          const key = Object.keys(localStorage).find((item) => item.includes("sphere3d.positions"));
          return key ? JSON.parse(localStorage.getItem(key) ?? "{}")[id] : null;
        })(),
      };
    }, target.id);
    assert.ok(reloaded.hasProbe, "3D probe available after reload");
    assert.ok(
      reloaded.stored &&
        Math.abs(reloaded.stored.x - dropped.stored.x) < 1e-6 &&
        Math.abs(reloaded.stored.y - dropped.stored.y) < 1e-6,
      "Manual position survives refresh for the same authorized workspace",
    );
    assert.ok(
      reloaded.pos && Math.hypot(reloaded.pos.x - dropped.pos.x, reloaded.pos.y - dropped.pos.y) < 3,
      "Reloaded sphere renders at the persisted position",
    );
    harness.log(
      "Individual sphere dragging moves along the true spherical surface, tracks relationships, persists scoped unit vectors across refresh and respects canonical identity",
    );

    /* Orbit, zoom, reset controls --------------------------------------- */
    const canvasBox = await page.locator('[data-testid="sphere3d-canvas"]').boundingBox();
    // Drive the camera with real pointer events dispatched at display refresh
    // rate (rAF) from an empty corner of the globe, then read sampled frames.
    const orbitSample = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const canvas = document.querySelector('[data-testid="sphere3d-canvas"]');
          const rect = canvas.getBoundingClientRect();
          const startX = rect.left + 60;
          const startY = rect.top + rect.height - 110;
          const fire = (type, x, y, buttons) =>
            canvas.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                pointerId: 91,
                pointerType: "mouse",
                isPrimary: true,
                button: 0,
                buttons,
                clientX: x,
                clientY: y,
              }),
            );
          window.__symposiumSphere3D.resetFrameSamples();
          const yawBefore = window.__symposiumSphere3D.getState().yaw;
          fire("pointerdown", startX, startY, 1);
          const startedAt = performance.now();
          function step(now) {
            const elapsed = (now - startedAt) / 1000;
            fire("pointermove", startX + elapsed * 150, startY - elapsed * 42, 1);
            if (elapsed < 1.15) {
              requestAnimationFrame(step);
            } else {
              fire("pointerup", startX + elapsed * 150, startY - elapsed * 42, 0);
              requestAnimationFrame(() => requestAnimationFrame(() => {
                resolve({
                  yawBefore,
                  yawAfter: window.__symposiumSphere3D.getState().yaw,
                  stats: window.__symposiumSphere3D.getStats(),
                  elapsedMs: performance.now() - startedAt,
                });
              }));
            }
          }
          requestAnimationFrame(step);
        }),
    );
    const rotationDelta = Math.abs(orbitSample.yawAfter - orbitSample.yawBefore);
    assert.ok(rotationDelta > 0.4, "Click-and-drag on the surface rotates the camera around the sphere");
    await page.waitForTimeout(250);
    await harness.shot(page, "07-3d-rotated-obsidian.png");

    const zoomBefore = await page.evaluate(() => ({
      distance: window.__symposiumSphere3D.getState().distance,
      label: document.querySelector('[data-testid="sphere3d-zoom"]')?.textContent,
    }));
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
    const zoomStart = Date.now();
    await page.mouse.wheel(0, -420);
    await waitForState(page, (state) => state.distance < zoomBefore.distance * 0.92);
    const zoomLatencyMs = Date.now() - zoomStart;
    const zoomAfter = await page.evaluate(() => ({
      distance: window.__symposiumSphere3D.getState().distance,
      label: document.querySelector('[data-testid="sphere3d-zoom"]')?.textContent,
    }));
    assert.ok(zoomAfter.distance < zoomBefore.distance, "Scroll zoom moves the perspective camera closer");
    assert.notEqual(zoomAfter.label, zoomBefore.label, "Zoom readout follows camera distance");
    await harness.shot(page, "08-3d-zoomed-obsidian.png");

    await page.locator('[data-testid="sphere3d-zoom-out"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="sphere3d-zoom-in"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="sphere3d-fit"]').click();
    await page.waitForTimeout(450);
    await page.locator('[data-testid="sphere3d-reset-orientation"]').click();
    const resetView = await waitForState(
      page,
      (state) => Math.abs(state.yaw - 0.42) < 0.02 && Math.abs(state.pitch - 0.16) < 0.02,
    );
    assert.ok(Math.abs(resetView.yaw - 0.42) < 0.02, "Reset orientation restores the default view");
    assert.ok(Math.abs(resetView.pitch - 0.16) < 0.02, "Reset orientation restores the default pitch");

    await page.locator('[data-testid="sphere3d-reset-layout"]').click();
    await page.waitForTimeout(600);
    const resetLayout = await page.evaluate((id) => {
      const probe = window.__symposiumSphere3D;
      return {
        stored: Object.keys(localStorage).filter((key) => key.includes("sphere3d.positions")),
        pos: probe.getNodeScreenPosition(id),
      };
    }, target.id);
    assert.equal(resetLayout.stored.length, 0, "Reset layout clears stored manual positions");
    assert.notEqual(
      resetLayout.pos && Math.round(resetLayout.pos.x),
      Math.round(dropped.pos.x),
      "Reset layout restores the deterministic spherical arrangement",
    );
    harness.log(
      `3D camera supports orbit rotation, wheel zoom (${zoomLatencyMs}ms), zoom controls, fit-to-view, reset orientation and reset layout`,
    );

    /* Keyboard access --------------------------------------------------- */
    await page.locator('[data-testid="sphere3d-surface"]').focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(100);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(80);
    const focused = await page.evaluate(() => ({
      focused: document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-focused-node"),
      live: document.querySelector('[data-testid="sphere3d-live"]')?.textContent ?? "",
    }));
    assert.ok(focused.focused, "Arrow keys move keyboard focus across entities");
    assert.ok(focused.live.includes("Focused node"), "Keyboard focus is announced via aria-live");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="sphere3d-focus-anchor"]')?.getAttribute("data-visible") === "true",
      null,
      { timeout: 6000 },
    );
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    const keyboardSelected = await page.evaluate(() => ({
      selected: document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-selected-node"),
      live: document.querySelector('[data-testid="sphere3d-live"]')?.textContent ?? "",
    }));
    assert.equal(keyboardSelected.selected, focused.focused, "Enter selects the keyboard-focused entity");
    assert.ok(keyboardSelected.live.includes("Selected"), "Selection is announced via aria-live");
    await harness.shot(page, "09-3d-keyboard-focus-obsidian.png");
    harness.log(
      "Keyboard users can traverse entities with arrow keys, hear the focused entity via aria-live, see its 3D focus ring/label and select with Enter",
    );

    /* Shared backgrounds + pointer illumination over WebGL -------------- */
    const bgPoint = {
      x: canvasBox.x + canvasBox.width / 2,
      y: canvasBox.y + canvasBox.height / 2,
    };
    const bgBefore = await page.evaluate(() => {
      const bg = document.querySelector('[data-testid="playground-background"]');
      return {
        pointerEvents: getComputedStyle(bg).pointerEvents,
        variant: bg.getAttribute("data-variant"),
      };
    });
    await page.mouse.move(bgPoint.x, bgPoint.y);
    await page.waitForTimeout(350);
    const bgAfter = await page.evaluate(() => {
      const bg = document.querySelector('[data-testid="playground-background"]');
      return {
        active: bg.getAttribute("data-pointer-active"),
        px: bg.style.getPropertyValue("--playground-px"),
      };
    });
    assert.equal(bgBefore.pointerEvents, "none", "Background never intercepts pointer events");
    assert.equal(bgAfter.active, "true", "Pointer illumination stays active over the 3D canvas");
    assert.match(bgAfter.px, /^\d+(\.\d+)?%$/);
    await page.locator('[data-testid="background-dotted"]').click();
    await page.waitForTimeout(350);
    const dotted = await page.evaluate(() => ({
      variant: document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant"),
      ready: document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-ready"),
    }));
    assert.equal(dotted.variant, "dotted", "Dotted background works behind the 3D sphere");
    assert.equal(dotted.ready, "true", "Background switch does not disturb the 3D scene");
    await harness.shot(page, "10-3d-dotted-background-obsidian.png");
    await page.locator('[data-testid="background-grid"]').click();
    await page.waitForTimeout(250);
    harness.log(
      "Both shared atmospheric backgrounds render behind the 3D sphere and keep pointer illumination working without intercepting camera or node interaction",
    );

    /* Research navigation ------------------------------------------------ */
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    const researchNode = await findVisibleNode(page);
    assert.ok(researchNode);
    await page.mouse.move(researchNode.x, researchNode.y);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(250);
    await page.locator('[data-testid="sphere3d-open-research"]').click();
    await page.waitForURL(/\/observations\//, { timeout: 15_000 });
    assert.ok(page.url().includes(researchNode.id), "Open research navigates to the selected entity workspace");
    harness.log("Research navigation opens the canonical observation workspace from the 3D sphere");

    await context.close();
  }

  /* ------------------------------------------------------------------ */
  /* 2. Nine themes + reduced motion                                     */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await harness.freshPage("sphere3d-themes", {
      viewport: { width: 1440, height: 1000 },
    });
    await setCookie(context);
    await openSphere3D(page);
    const target = await findVisibleNode(page);
    assert.ok(target);
    await page.mouse.move(target.x, target.y);
    await page.waitForTimeout(180);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(200);
    await page.mouse.move(target.x, target.y - 40);
    await page.waitForTimeout(180);

    for (const [value, label] of THEMES) {
      await page.getByRole("button", { name: `${label} theme` }).first().click();
      await page.waitForFunction((name) => document.documentElement.dataset.theme === name, value);
      await page.waitForTimeout(420);
      const themeState = await page.evaluate(() => {
        const probe = window.__symposiumSphere3D;
        const computed = getComputedStyle(document.documentElement);
        return {
          theme: document.documentElement.dataset.theme,
          ready: document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-ready"),
          palette: probe?.getPalette(),
          tokenLitMid: computed.getPropertyValue("--web-sphere-lit-mid").trim().toLowerCase(),
          tokenHalo: computed.getPropertyValue("--web-sphere-halo").trim().toLowerCase(),
          selected: document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-selected-node"),
        };
      });
      assert.equal(themeState.ready, "true", `${label}: 3D scene stays operational`);
      assert.equal(themeState.theme, value);
      assert.equal(
        themeState.palette.litMid.toLowerCase(),
        themeState.tokenLitMid,
        `${label}: spherical materials follow theme tokens`,
      );
      assert.equal(
        themeState.palette.halo.toLowerCase(),
        themeState.tokenHalo,
        `${label}: halo illumination follows theme tokens`,
      );
      if (value === "ember") {
        assert.equal(themeState.palette.litMid.toLowerCase(), "#ff681c");
        assert.equal(themeState.palette.selected.toLowerCase(), "#ff681c");
        assert.equal(themeState.palette.halo.toLowerCase(), "#ff681c");
      }
      await harness.shot(page, `11-theme-${value}-3d.png`);
    }
    harness.log(
      "All nine themes update 3D spherical materials, lighting, relationship colours, halo and labels through theme tokens (Ember uses #FF681C interaction illumination)",
    );
    await context.close();

    const reduced = await harness.freshPage("sphere3d-reduced", {
      viewport: { width: 1280, height: 860 },
      reducedMotion: "reduce",
    });
    await setCookie(reduced.context);
    await openSphere3D(reduced.page);
    const reducedBox = await reduced.page.locator('[data-testid="sphere3d-canvas"]').boundingBox();
    const beforeState = await reduced.page.evaluate(() => window.__symposiumSphere3D.getState());
    await reduced.page.mouse.move(reducedBox.x + 90, reducedBox.y + reducedBox.height - 180);
    await reduced.page.mouse.down();
    await reduced.page.mouse.move(reducedBox.x + 230, reducedBox.y + reducedBox.height - 210, { steps: 8 });
    await reduced.page.mouse.up();
    await reduced.page.waitForTimeout(80);
    const afterState = await reduced.page.evaluate(() => window.__symposiumSphere3D.getState());
    assert.ok(
      Math.abs(afterState.yaw - beforeState.yaw) > 0.4,
      "Reduced motion keeps camera control without inertial smoothing",
    );
    assert.equal(
      await reduced.page.locator('[data-testid="sphere3d-surface"]').getAttribute("data-ready"),
      "true",
    );
    harness.log("Reduced-motion preferences keep the 3D sphere usable with immediate camera changes");
    await reduced.context.close();
  }

  /* ------------------------------------------------------------------ */
  /* 3. Graceful fallback: no WebGL + context loss                       */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await harness.freshPage("sphere3d-nowebgl", {
      viewport: { width: 1440, height: 1000 },
    });
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function patched(type, ...rest) {
        if (typeof type === "string" && type.includes("webgl")) return null;
        return original.call(this, type, ...rest);
      };
    });
    await setCookie(context);
    await harness.gotoPlayground(page);
    await harness.switchView(page, "Sphere");
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-notice"]').waitFor({ timeout: 10_000 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="sphere-experience-classic"]')?.getAttribute("aria-pressed") === "true",
      null,
      { timeout: 5000 },
    );
    const fallback = await page.evaluate(() => ({
      notice: document.querySelector('[data-testid="sphere3d-notice"]')?.textContent ?? "",
      classic: document.querySelector('[data-testid="sphere-experience-classic"]')?.getAttribute("aria-pressed"),
      reactFlow: Boolean(document.querySelector(".react-flow")),
      surface3d: Boolean(document.querySelector('[data-testid="sphere3d-surface"]')),
    }));
    assert.ok(fallback.notice.includes("WebGL is not supported"), "Unavailable WebGL is explained");
    assert.equal(fallback.classic, "true", "The existing Sphere remains the active fallback");
    assert.equal(fallback.reactFlow, true, "Classic Sphere continues rendering after fallback");
    assert.equal(fallback.surface3d, false);
    await harness.shot(page, "12-fallback-no-webgl.png");
    await page.getByRole("button", { name: "Dismiss" }).click();
    harness.log("When WebGL is unavailable the Playground automatically keeps the existing Sphere and explains why");
    await context.close();

    const lost = await harness.freshPage("sphere3d-context-loss", {
      viewport: { width: 1440, height: 1000 },
    });
    await setCookie(lost.context);
    await openSphere3D(lost.page);
    const lostResult = await lost.page.evaluate(async () => {
      const canvas = document.querySelector('[data-testid="sphere3d-canvas"]');
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      const extension = gl?.getExtension("WEBGL_lose_context");
      if (!extension) return { supported: false };
      extension.loseContext();
      return { supported: true };
    });
    if (lostResult.supported) {
      await lost.page.locator('[data-testid="sphere3d-notice"]').waitFor({ timeout: 10_000 });
      await lost.page.waitForFunction(() => Boolean(document.querySelector(".react-flow")), null, {
        timeout: 8000,
      });
      const recovered = await lost.page.evaluate(() => ({
        notice: document.querySelector('[data-testid="sphere3d-notice"]')?.textContent ?? "",
        classic: document.querySelector('[data-testid="sphere-experience-classic"]')?.getAttribute("aria-pressed"),
        reactFlow: Boolean(document.querySelector(".react-flow")),
        probe: Boolean(window.__symposiumSphere3D),
      }));
      assert.ok(recovered.notice.includes("Graphics context lost"), "Context loss is reported");
      assert.equal(recovered.classic, "true");
      assert.equal(recovered.reactFlow, true, "Classic Sphere recovers after a WebGL context loss");
      assert.equal(recovered.probe, false, "The failed 3D renderer is disposed");
      await harness.shot(lost.page, "13-fallback-context-loss.png");
      harness.log("A lost WebGL context disposes the experimental renderer and safely restores the existing Sphere");
    } else {
      harness.log("WEBGL_lose_context was unavailable in this environment; context-loss fallback handled by code path");
    }
    await lost.context.close();
  }

  /* ------------------------------------------------------------------ */
  /* 4. Performance: 100 / 500 / 1000 entities in Sphere scope           */
  /* ------------------------------------------------------------------ */
  for (const size of [100, 500, 1000]) {
    const spec = SPHERE_WORKLOAD_SPECS[size];
    const { context, page } = await harness.freshPage(`sphere3d-perf-${size}`, {
      viewport: { width: 1440, height: 1000 },
    });
    await setCookie(context);
    await harness.gotoPlayground(page);
    const fixture = await seedSphereWorkload(page, spec, {
      workspaceId: IDS.workspaceB,
      userId: IDS.userB,
    });
    await harness.openDemoControls(page);
    await page.getByRole("button", { name: /Rowan/ }).first().click();
    await page.waitForTimeout(900);
    await harness.waitForGraph(page);
    await harness.switchView(page, "Sphere");
    await page.waitForTimeout(500);
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
    await page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="sphere3d-surface"]')
          ?.getAttribute("data-ready") === "true",
      null,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(300);

    // Load every page of the Sphere projection with the 3D scene active.
    let guard = 0;
    let stableRounds = 0;
    while (guard < 140) {
      guard += 1;
      const loaded = await page.evaluate(
        () => window.__symposiumSphere3D?.getStats().nodes ?? 0,
      );
      if (loaded >= fixture.nodeCount) break;
      const more = page.locator('[data-testid="graph-load-more"]');
      if ((await more.count()) === 0) {
        await page.waitForTimeout(150);
        continue;
      }
      if (await more.first().isDisabled()) {
        await page.waitForTimeout(120);
        continue;
      }
      try {
        await more.first().click({ timeout: 2500 });
      } catch {
        await page.waitForTimeout(160);
        continue;
      }
      const startedWait = Date.now();
      let progressed = false;
      while (Date.now() - startedWait < 8000) {
        const now = await page.evaluate(
          () => window.__symposiumSphere3D?.getStats().nodes ?? 0,
        );
        const remaining = await page.locator('[data-testid="graph-load-more"]').count();
        if (now > loaded || remaining === 0) {
          progressed = true;
          break;
        }
        await page.waitForTimeout(80);
      }
      if (progressed) stableRounds = 0;
      else {
        stableRounds += 1;
        if (stableRounds >= 3) break;
      }
    }
    await page.waitForFunction(
      (expected) => window.__symposiumSphere3D?.getStats().nodes === expected,
      fixture.nodeCount,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(450);

    // Fresh initial mount with the full graph cached: client-side Home →
    // Playground remounts the 3D scene over already-loaded data without
    // mounting the classic React Flow Sphere for 1000 cards.
    await page.locator('nav[aria-label="Primary navigation"] a', { hasText: "Home" }).click();
    await page.waitForURL(/\/home$/, { timeout: 15_000 });
    await page.waitForTimeout(350);
    const mountStarted = Date.now();
    await page.locator('nav[aria-label="Primary navigation"] a', { hasText: "Playground" }).click();
    await page.waitForFunction(
      (expected) => {
        const surface = document.querySelector('[data-testid="sphere3d-surface"]');
        return (
          surface?.getAttribute("data-ready") === "true" &&
          window.__symposiumSphere3D?.getStats().nodes === expected
        );
      },
      fixture.nodeCount,
      { timeout: 60_000 },
    );
    const loadMs = Date.now() - mountStarted;
    await page.waitForTimeout(500);

    const base = await page.evaluate(() => {
      const probe = window.__symposiumSphere3D;
      return { stats: probe.getStats(), state: probe.getState() };
    });
    assert.equal(base.stats.nodes, fixture.nodeCount, `${size}: all eligible Sphere entities are rendered`);
    assert.equal(base.stats.edges, fixture.renderedSegments, `${size}: all canonical relationship segments are rendered`);

    const canvasBox = await page.locator('[data-testid="sphere3d-canvas"]').boundingBox();

    // Orbit rotation sampled at display refresh rate from an empty corner.
    const orbitSample = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const canvas = document.querySelector('[data-testid="sphere3d-canvas"]');
          const rect = canvas.getBoundingClientRect();
          const startX = rect.left + 60;
          const startY = rect.top + rect.height - 110;
          const fire = (type, x, y, buttons) =>
            canvas.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                pointerId: 91,
                pointerType: "mouse",
                isPrimary: true,
                button: 0,
                buttons,
                clientX: x,
                clientY: y,
              }),
            );
          window.__symposiumSphere3D.resetFrameSamples();
          const yawBefore = window.__symposiumSphere3D.getState().yaw;
          fire("pointerdown", startX, startY, 1);
          const startedAt = performance.now();
          function step(now) {
            const elapsed = (now - startedAt) / 1000;
            fire("pointermove", startX + elapsed * 150, startY - elapsed * 42, 1);
            if (elapsed < 1.15) {
              requestAnimationFrame(step);
            } else {
              fire("pointerup", startX + elapsed * 150, startY - elapsed * 42, 0);
              requestAnimationFrame(() => requestAnimationFrame(() => {
                resolve({
                  yawBefore,
                  yawAfter: window.__symposiumSphere3D.getState().yaw,
                  stats: window.__symposiumSphere3D.getStats(),
                  elapsedMs: performance.now() - startedAt,
                });
              }));
            }
          }
          requestAnimationFrame(step);
        }),
    );
    const rotationDelta = Math.abs(orbitSample.yawAfter - orbitSample.yawBefore);
    await page.waitForTimeout(220);

    const perfTarget = await findVisibleNode(page);
    assert.ok(perfTarget, `${size}: visible node available for interaction timing`);

    // Hover latency.
    await page.mouse.move(perfTarget.x - 60, perfTarget.y - 40);
    await page.waitForTimeout(80);
    const hoverStart = Date.now();
    await page.mouse.move(perfTarget.x, perfTarget.y);
    await page.waitForFunction(
      (id) => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-hovered-node") === id,
      perfTarget.id,
      { timeout: 4000 },
    );
    const hoverLatencyMs = Date.now() - hoverStart;

    // Selection latency.
    const selectStart = Date.now();
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForFunction(
      (id) => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-selected-node") === id,
      perfTarget.id,
      { timeout: 4000 },
    );
    const selectionLatencyMs = Date.now() - selectStart;

    // Zoom latency.
    const distanceBefore = await page.evaluate(() => window.__symposiumSphere3D.getState().distance);
    const zoomStart = Date.now();
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
    await page.mouse.wheel(0, -300);
    await waitForState(page, (state) => state.distance < distanceBefore * 0.95, 4000);
    const zoomLatencyMs = Date.now() - zoomStart;
    await page.locator('[data-testid="sphere3d-fit"]').click();
    await page.waitForTimeout(400);

    // Individual sphere drag sampled at display refresh rate.
    const dragTarget = await findVisibleNode(page);
    assert.ok(dragTarget, `${size}: visible node available for drag timing`);
    const dragSample = await page.evaluate(
      (point) =>
        new Promise((resolve) => {
          const canvas = document.querySelector('[data-testid="sphere3d-canvas"]');
          const fire = (type, x, y, buttons) =>
            canvas.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                pointerId: 92,
                pointerType: "mouse",
                isPrimary: true,
                button: 0,
                buttons,
                clientX: x,
                clientY: y,
              }),
            );
          window.__symposiumSphere3D.resetFrameSamples();
          const before = window.__symposiumSphere3D.getNodeScreenPosition(point.id);
          fire("pointermove", point.x, point.y, 0);
          fire("pointerdown", point.x, point.y, 1);
          const startAt = performance.now();
          let sawDragging = null;
          function step(now) {
            const elapsed = (now - startAt) / 1000;
            fire("pointermove", point.x + elapsed * 46, point.y + elapsed * 26, 1);
            const state = window.__symposiumSphere3D.getState();
            if (state.draggingNodeId === point.id) sawDragging = state.draggingNodeId;
            if (elapsed < 1.05) {
              requestAnimationFrame(step);
            } else {
              fire("pointerup", point.x + elapsed * 46, point.y + elapsed * 26, 0);
              requestAnimationFrame(() => requestAnimationFrame(() => {
                resolve({
                  before,
                  after: window.__symposiumSphere3D.getNodeScreenPosition(point.id),
                  sawDragging,
                  stats: window.__symposiumSphere3D.getStats(),
                  dropped: window.__symposiumSphere3D.getState(),
                });
              }));
            }
          }
          requestAnimationFrame(step);
        }),
      dragTarget,
    );
    await page.waitForTimeout(350);
    assert.equal(dragSample.sawDragging, dragTarget.id, `${size}: sphere drag active`);
    assert.equal(dragSample.dropped.draggingNodeId, null, `${size}: drag releases cleanly`);
    assert.ok(
      dragSample.after &&
        Math.hypot(dragSample.after.x - dragSample.before.x, dragSample.after.y - dragSample.before.y) > 6,
      `${size}: dragged sphere follows the pointer`,
    );

    const perf = {
      nodes: fixture.nodeCount,
      relationships: fixture.relationships,
      renderedSegments: fixture.renderedSegments,
      initialLoadMs: loadMs,
      orbitRotationMs: Number(orbitSample.elapsedMs.toFixed(1)),
      orbitYawDelta: Number(rotationDelta.toFixed(3)),
      orbitFps: orbitSample.stats.fps === null ? null : Number(orbitSample.stats.fps.toFixed(1)),
      orbitAverageFrameMs:
        orbitSample.stats.averageFrameMs === null ? null : Number(orbitSample.stats.averageFrameMs.toFixed(2)),
      orbitSampleFrames: orbitSample.stats.sampledFrames,
      dragFps: dragSample.stats.fps === null ? null : Number(dragSample.stats.fps.toFixed(1)),
      dragAverageFrameMs:
        dragSample.stats.averageFrameMs === null ? null : Number(dragSample.stats.averageFrameMs.toFixed(2)),
      hoverLatencyMs,
      selectionLatencyMs,
      zoomLatencyMs,
      drawCalls: dragSample.stats.drawCalls,
      triangles: dragSample.stats.triangles,
      geometries: dragSample.stats.geometries,
      textures: dragSample.stats.textures,
    };
    perfResults[size] = perf;
    console.log(`PERF_SPHERE_3D ${size} ${JSON.stringify(perf)}`);

    assert.ok(
      perf.initialLoadMs <= SPHERE_PERF_THRESHOLDS.initialLoadMs,
      `${size}: initial load ${perf.initialLoadMs}ms within ${SPHERE_PERF_THRESHOLDS.initialLoadMs}ms`,
    );
    if (perf.orbitFps !== null) {
      assert.ok(perf.orbitFps >= SPHERE_PERF_THRESHOLDS.fps, `${size}: orbit rotation ${perf.orbitFps} fps within threshold`);
    }
    if (perf.dragFps !== null) {
      assert.ok(perf.dragFps >= SPHERE_PERF_THRESHOLDS.dragFps, `${size}: sphere drag ${perf.dragFps} fps within threshold`);
    }
    assert.ok(perf.orbitYawDelta > 0.4, `${size}: rotation responds to pointer movement`);
    assert.ok(perf.hoverLatencyMs <= SPHERE_PERF_THRESHOLDS.hoverLatencyMs, `${size}: hover latency bounded`);
    assert.ok(perf.selectionLatencyMs <= SPHERE_PERF_THRESHOLDS.selectionLatencyMs, `${size}: selection latency bounded`);
    assert.ok(perf.zoomLatencyMs <= SPHERE_PERF_THRESHOLDS.zoomLatencyMs, `${size}: zoom latency bounded`);
    if (size === 500) await harness.shot(page, "14-perf-500-nodes.png");
    if (size === 1000) await harness.shot(page, "15-perf-1000-nodes.png");
    await context.close();
  }
  harness.log(
    `Experimental 3D Sphere performance measured at 100/500/1000 entities (${JSON.stringify(perfResults)})`,
  );

  /* ------------------------------------------------------------------ */
  /* 5. Console cleanliness                                              */
  /* ------------------------------------------------------------------ */
  const unexpected = harness.consoleErrors.filter(
    (message) => !/WEBGL_lose_context|context lost|Context Lost/i.test(message),
  );
  assert.deepEqual(unexpected, [], "No console errors during 3D Sphere verification");
  console.log(`\nExperimental 3D Sphere verification passed: ${harness.results.length} groups.`);
} catch (error) {
  failure = error;
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}

if (failure) {
  throw failure;
}
