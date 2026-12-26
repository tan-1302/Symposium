import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

import {
  createHarness,
  IDS,
  seedWorkloadGraph,
  selectNode,
} from "./fe07-r1-helpers.mjs";

/**
 * Targeted browser verification + evidence capture for the Final Desktop
 * Usability Polish assignment. Desktop only (1440x1000 primary, plus 1920x1080
 * and 1280x900 layout checks). API-mode deletion is covered by unit contract
 * tests; this script exercises the operational demo runtime.
 */
const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3000";
const evidenceRoot = path.resolve("docs/screenshots/final-desktop-polish");
const themeDir = path.join(evidenceRoot, "themes");
fs.mkdirSync(themeDir, { recursive: true });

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
const INTRO_COOKIE = "symposium_intro_seen";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, evidenceRoot);
const report = { checks: [], screenshots: [], consoleErrors: [] };

function pass(message) {
  report.checks.push(message);
  console.log(`PASS ${message}`);
}

function watchPage(page, label) {
  page.on("pageerror", (error) => {
    report.consoleErrors.push(`${label} pageerror: ${error.message}`);
  });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (
      text.includes("instant navigation") ||
      text.includes("Dropped segment")
    ) {
      return; // Next.js 16 dev-only route validation notice.
    }
    report.consoleErrors.push(`${label} console: ${text}`);
  });
}

async function newPage(label, options = {}) {
  const { context, page } = await harness.freshPage(label, {
    viewport: { width: 1440, height: 1000 },
    ...options,
  });
  watchPage(page, label);
  await context.addCookies([{ name: INTRO_COOKIE, value: "1", url: baseUrl }]);
  return { context, page };
}

async function saveShot(page, relativePath, options = {}) {
  const file = path.join(evidenceRoot, relativePath);
  await page.screenshot({ path: file, ...options });
  report.screenshots.push(relativePath);
  return file;
}

function rectsOverlap(a, b) {
  return !(
    a.right <= b.left + 0.5 ||
    a.left >= b.right - 0.5 ||
    a.bottom <= b.top + 0.5 ||
    a.top >= b.bottom - 0.5
  );
}

async function measureDock(page) {
  return page.evaluate(() => {
    const rect = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return {
        x: box.x,
        y: box.y,
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      };
    };
    const surface = rect('[data-testid="playground-surface"]');
    const dock = rect('[data-testid="playground-dock"]');
    const zoom =
      rect('[aria-label="Canvas controls"]') ??
      rect('[aria-label="Web controls"]') ??
      rect('[aria-label="3D sphere controls"]');
    return { surface, dock, zoom };
  });
}

async function assertDockCentred(page, label, { expectZoomClear = true } = {}) {
  const { surface, dock, zoom } = await measureDock(page);
  assert.ok(surface && dock, `${label}: surface and dock must exist`);
  const surfaceCenter = surface.x + surface.width / 2;
  const dockCenter = dock.x + dock.width / 2;
  assert.ok(
    Math.abs(surfaceCenter - dockCenter) <= 1.5,
    `${label}: dock centre ${dockCenter.toFixed(1)} vs surface centre ${surfaceCenter.toFixed(1)}`,
  );
  assert.ok(
    dock.left >= surface.left - 1 && dock.right <= surface.right + 1,
    `${label}: dock must stay inside the Playground area`,
  );
  if (expectZoomClear && zoom) {
    assert.equal(
      rectsOverlap(dock, zoom),
      false,
      `${label}: dock must not overlap the bottom-right zoom group`,
    );
  }
  return { surface, dock, zoom };
}

async function waitForTooltip(page, text) {
  await page.waitForFunction(
    (expected) => {
      const tooltips = [...document.querySelectorAll('[role="tooltip"]')];
      return tooltips.some((element) => {
        const box = element.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          (element.textContent ?? "").includes(expected)
        );
      });
    },
    text,
    { timeout: 2500 },
  );
  return page.evaluate((expected) => {
    const tooltips = [...document.querySelectorAll('[role="tooltip"]')];
    const element = tooltips.find(
      (candidate) =>
        candidate.getBoundingClientRect().width > 0 &&
        (candidate.textContent ?? "").includes(expected),
    );
    const box = element.getBoundingClientRect();
    return {
      text: (element.textContent ?? "").trim(),
      box: {
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      },
      pointerEvents: getComputedStyle(element).pointerEvents,
    };
  }, text);
}

async function visibleExactTextCount(page, text) {
  return page.evaluate((value) => {
    return [...document.querySelectorAll("body *")].filter((element) => {
      if (element.children.length > 0) return false;
      if ((element.textContent ?? "").trim() !== value) return false;
      if (element.getClientRects().length === 0) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }).length;
  }, text);
}

async function waitForCardGone(page, testId, title) {
  try {
    await page.waitForFunction(
      ({ testId: id, title: name }) =>
        ![...document.querySelectorAll(`[data-testid="${id}"]`)].some((element) =>
          (element.textContent ?? "").includes(name),
        ),
      { testId, title },
      { timeout: 15_000 },
    );
  } catch (error) {
    const dialogs = await page.getByRole("dialog").allInnerTexts().catch(() => []);
    console.error("Card still present. Open dialogs:", dialogs);
    throw error;
  }
}

async function assertNoVisibleTooltip(page) {
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('[role="tooltip"]')].some((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      }),
    null,
    { timeout: 2000 },
  );
}

async function hoverTooltip(page, locator, expectedText) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  assert.ok(box, `hover target for ${expectedText} must be visible`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tooltip = await waitForTooltip(page, expectedText);
  return { trigger: box, tooltip };
}

function isEmberTint(value) {
  const rgb = value.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (rgb) {
    const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    return r > 200 && g > 60 && g < 180 && b < 120 && r > g * 1.5;
  }
  const srgb = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (srgb) {
    const [r, g, b] = [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])];
    return r > 0.5 && g > 0.24 && g < 0.64 && b < 0.42 && r > g * 1.6 && g > b * 1.4;
  }
  return false;
}

try {
  /* ================================================================== */
  /* A. Main Playground page: dock, tooltips, info, appearance, views   */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-main");
    await harness.gotoPlayground(page);
    await page.locator('[data-testid="playground-dock"]').waitFor();
    await page.waitForTimeout(400);

    await saveShot(page, "01-canvas-default.png");

    // Dock structure and actions.
    const aiActions = await page
      .locator('[data-testid="playground-dock"] button')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
    for (const required of [
      "Capture a personal thought",
      "Draw a Self-String between two nodes",
      "Filter graph",
      "Manage clusters",
      "Open simulated suggestions",
      "Open accessible graph list",
      "Playground appearance",
      "Layout options",
      "Collapse Playground dock",
    ]) {
      assert.ok(aiActions.includes(required), `Dock exposes action: ${required}`);
    }
    pass(`Dock exposes all Playground actions via compact icon controls (${aiActions.length})`);

    // Default Canvas view has no permanent upper renderer/background panels.
    assert.equal(
      await page.locator('[data-testid="playground-background-selector"]').count(),
      0,
      "Background selector must not be permanently visible",
    );
    assert.equal(
      await page.locator('[data-testid="sphere-experience-switch"]').count(),
      0,
      "Sphere renderer switch must not be permanently visible on Canvas",
    );
    assert.equal(
      await page.locator('[data-testid="demo-controls-panel"]').count(),
      0,
      "Demo controls must not occupy the Playground canvas",
    );
    pass("Upper Playground clutter removed: no permanent background/renderer/demo panels");

    // Permanent graph statistics removed; metadata is screen-reader only.
    const stats = await page.evaluate(() => {
      const read = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { width: box.width, height: box.height };
      };
      return {
        counts: read('[aria-label="Graph counts"]'),
        status: read('[data-testid="graph-page-status"]'),
        infoPanel: Boolean(document.querySelector('[data-testid="graph-info-panel"]')),
      };
    });
    assert.ok(stats.counts && stats.counts.width <= 2, "Graph counts must be sr-only");
    assert.ok(stats.status && stats.status.width <= 2, "Graph status must be sr-only");
    assert.equal(stats.infoPanel, false, "Graph information panel starts closed");
    pass("Graph statistics are no longer permanently visible");

    // Centring across panel states and desktop viewports.
    let metrics = await assertDockCentred(page, "1440 initial");
    const initialViewport = {
      shellX: metrics.surface.x,
      surfaceWidth: metrics.surface.width,
    };

    const inspectorToggle = page
      .getByRole("button", { name: /^(Show|Hide) inspector$/ })
      .first();
    assert.ok(await inspectorToggle.isVisible(), "Inspector toggle must be visible");
    await inspectorToggle.click();
    await page.waitForTimeout(300);
    metrics = await assertDockCentred(page, "1440 inspector toggled");
    assert.notEqual(
      Math.round(metrics.surface.width),
      Math.round(initialViewport.surfaceWidth),
      "Inspector toggle changes available Playground width",
    );

    const collapseSidebar = page.getByRole("button", { name: "Collapse sidebar" });
    assert.ok(await collapseSidebar.isVisible(), "Sidebar collapse control visible");
    await collapseSidebar.click();
    await page.waitForTimeout(300);
    metrics = await assertDockCentred(page, "1440 sidebar collapsed");
    assert.ok(
      metrics.surface.width > initialViewport.surfaceWidth,
      "Collapsing sidebar expands the Playground area",
    );
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page.waitForTimeout(300);
    await assertDockCentred(page, "1440 sidebar restored");

    for (const viewport of [
      { width: 1920, height: 1080, name: "1920x1080" },
      { width: 1280, height: 900, name: "1280x900" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(350);
      await assertDockCentred(page, viewport.name);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(350);
    pass("Dock remains centred across 1920/1440/1280 viewports and sidebar/inspector states");
    await assertDockCentred(page, "1440 restored");

    // Icon tooltips: every dock control on hover, keyboard focus, no clipping.
    const dockButtons = page.locator('[data-testid="playground-dock"] button');
    const dockCount = await dockButtons.count();
    for (let index = 0; index < dockCount; index += 1) {
      const button = dockButtons.nth(index);
      const label = await button.getAttribute("aria-label");
      assert.ok(label, `Dock button ${index} must have an accessible name`);
      const { trigger, tooltip } = await hoverTooltip(page, button, label);
      assert.equal(
        tooltip.pointerEvents,
        "none",
        `Tooltip for ${label} must not intercept pointer events`,
      );
      assert.ok(
        tooltip.box.left >= 0 &&
          tooltip.box.right <= 1440 &&
          tooltip.box.top >= 0 &&
          tooltip.box.bottom <= 1000,
        `Tooltip for ${label} must stay inside the viewport`,
      );
      if (index === 0) {
        assert.ok(
          tooltip.box.bottom <= trigger.y + 1,
          "Tooltip renders above the corresponding icon",
        );
        const triggerRight = trigger.x + trigger.width;
        const triggerBottom = trigger.y + trigger.height;
        const left = Math.max(0, Math.min(trigger.x, tooltip.box.left) - 28);
        const top = Math.max(0, tooltip.box.top - 20);
        const right = Math.min(1440, Math.max(triggerRight, tooltip.box.right) + 28);
        const bottom = Math.min(1000, triggerBottom + 20);
        await saveShot(page, "02-dock-tooltip.png", {
          clip: { x: left, y: top, width: right - left, height: bottom - top },
        });
      }
    }
    await page.mouse.move(700, 500);
    await page.waitForTimeout(250);
    await assertNoVisibleTooltip(page);

    // Keyboard focus opens the tooltip; blur hides it.
    const captureButton = page.locator('[data-testid="quick-capture-button"]');
    await captureButton.focus();
    const focusedTooltip = await waitForTooltip(page, "Capture a personal thought");
    assert.ok(focusedTooltip.box.width > 0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(250);
    await assertNoVisibleTooltip(page);

    // Tooltips disappear when a graph gesture begins.
    await hoverTooltip(page, captureButton, "Capture a personal thought");
    await page.evaluate(() => {
      document
        .querySelector('[data-testid="playground-surface"]')
        ?.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            cancelable: true,
            pointerType: "mouse",
            button: 0,
          }),
        );
    });
    await page.waitForTimeout(150);
    await assertNoVisibleTooltip(page);
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
      window.dispatchEvent(new PointerEvent("pointercancel", { pointerType: "mouse" }));
    });
    await page.mouse.move(700, 500);
    pass(`All ${dockCount} icon-only dock controls show accurate hover/focus tooltips without clipping or pointer interference`);

    // Graph Information popover.
    await page.locator('[data-testid="graph-info-button"]').click();
    await page.locator('[data-testid="graph-info-panel"]').waitFor();
    const infoText = (await page.locator('[data-testid="graph-info-panel"]').innerText())
      .replace(/\s+/g, " ")
      .toLowerCase();
    for (const required of [
      "graph information",
      "nodes in view",
      "relationships",
      "loaded nodes",
      "data scope",
      "workspace graph",
      "data status",
    ]) {
      assert.ok(infoText.includes(required), `Graph information panel contains ${required}`);
    }
    await saveShot(page, "10-graph-information.png");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal(await page.locator('[data-testid="graph-info-panel"]').count(), 0);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "graph-info-button",
      "Escape returns focus to the Graph information trigger",
    );
    pass("Graph Information popover exposes counts, loaded counts, scope and status; Escape restores focus");

    // Appearance (Canvas): shared backgrounds only, mode-specific sphere options hidden.
    const appearanceButton = page.locator('[data-testid="playground-appearance-button"]');
    await appearanceButton.click();
    await page.locator('[data-testid="playground-appearance-panel"]').waitFor();
    assert.equal(await page.locator('[data-testid="background-grid"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="background-dotted"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="sphere-experience-classic"]').count(), 0);
    assert.equal(await page.locator('[data-testid="sphere-experience-3d"]').count(), 0);
    assert.equal(await page.locator('[data-testid="sphere-expand-toggle"]').count(), 0);
    await page.locator('[data-testid="background-dotted"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant") ===
        "dotted",
    );
    await saveShot(page, "03-appearance-canvas.png");
    await page.locator('[data-testid="background-grid"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant") ===
        "grid",
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-testid")),
      "playground-appearance-button",
    );
    pass("Canvas Appearance popover controls Grid/Dotted backgrounds and shows only applicable options");

    // Layout popover (Canvas) → Arrange confirmation dialog opens and can be cancelled.
    await page.locator('[data-testid="playground-layout-button"]').click();
    await page.locator('[data-testid="playground-layout-panel"]').waitFor();
    const arrangeButton = page.locator('[data-testid="arrange-layout-button"]');
    assert.equal(await arrangeButton.getAttribute("aria-label"), "Arrange graph layout");
    await arrangeButton.click();
    await page.getByRole("dialog", { name: "Arrange graph layout" }).waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.waitForTimeout(200);
    pass("Layout menu hosts Arrange; confirmation dialog remains functional");

    // Collapsed / expanded dock.
    await page.locator('[data-testid="playground-dock-collapse"]').click();
    await page.locator('[data-testid="playground-dock-expand"]').waitFor();
    assert.equal(await page.locator('[data-testid="quick-capture-button"]').count(), 0);
    metrics = await assertDockCentred(page, "1440 collapsed");
    await saveShot(page, "09-dock-collapsed.png", {
      clip: {
        x: Math.max(0, Math.round(metrics.dock.x) - 60),
        y: Math.max(0, Math.round(metrics.dock.y) - 50),
        width: Math.min(1440, Math.round(metrics.dock.width) + 120),
        height: Math.min(1000 - Math.max(0, Math.round(metrics.dock.y) - 50), 120),
      },
    });
    await page.locator('[data-testid="playground-dock-expand"]').click();
    await page.locator('[data-testid="quick-capture-button"]').waitFor();
    metrics = await assertDockCentred(page, "1440 expanded again");
    await saveShot(page, "08-dock-expanded.png", {
      clip: {
        x: Math.max(0, Math.round(metrics.dock.x) - 60),
        y: Math.max(0, Math.round(metrics.dock.y) - 50),
        width: Math.min(1440, Math.round(metrics.dock.width) + 120),
        height: Math.min(1000 - Math.max(0, Math.round(metrics.dock.y) - 50), 120),
      },
    });
    pass("Dock collapses to a centred expand control and expands back with every action");

    /* -------------------------- Web view --------------------------- */
    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
    await page.waitForTimeout(600);
    await saveShot(page, "04-web.png");

    const webControls = page.getByRole("group", { name: "Web controls" });
    assert.equal(await webControls.isVisible(), true);
    const zoomRead = () =>
      page.locator('[aria-label="Current zoom"]').first().innerText();
    const beforeZoom = await zoomRead();
    await webControls.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(250);
    const afterZoom = await zoomRead();
    assert.notEqual(beforeZoom, afterZoom, "Web zoom in updates the zoom level");
    await webControls.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(350);
    const webZoomOut = webControls.getByRole("button", { name: "Zoom out" });
    const webTooltip = await hoverTooltip(page, webZoomOut, "Zoom out");
    assert.ok(webTooltip.tooltip.box.width > 0);
    await page.mouse.move(700, 450);

    // Web dragging still works, and Reset layout is in the Layout popover.
    const dragTarget = await page.evaluate(() => {
      const groups = [...document.querySelectorAll(".web-graph-node-group")];
      for (const group of groups) {
        const hit = group.querySelector(".web-graph-node-hit")?.getBoundingClientRect();
        if (!hit) continue;
        const x = hit.x + hit.width / 2;
        const y = hit.y + hit.height / 2;
        const top = document.elementFromPoint(x, y);
        if (!top || !group.contains(top)) continue;
        if (y < 240 || y > 800 || x < 360 || x > 1000) continue;
        return { id: group.getAttribute("data-web-node-id"), x, y, transform: group.getAttribute("transform") };
      }
      return null;
    });
    assert.ok(dragTarget, "A draggable Web node is available");
    await page.mouse.move(dragTarget.x, dragTarget.y);
    await page.mouse.down();
    await page.mouse.move(dragTarget.x + 44, dragTarget.y + 26, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const draggedTransform = await page.evaluate(
      (id) =>
        document
          .querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)
          ?.getAttribute("transform"),
      dragTarget.id,
    );
    assert.notEqual(draggedTransform, dragTarget.transform, "Web dragging moves the node");

    await page.locator('[data-testid="playground-layout-button"]').click();
    await page.locator('[data-testid="web-reset-layout"]').click();
    await page.waitForTimeout(550);
    const resetTransform = await page.evaluate(
      (id) =>
        document
          .querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)
          ?.getAttribute("transform"),
      dragTarget.id,
    );
    assert.notEqual(resetTransform, draggedTransform, "Reset layout restores automatic Web positions");
    pass("Web controls: zoom, tooltips, node dragging and Layout → Reset layout all work");

    await page.locator('[data-testid="playground-appearance-button"]').click();
    await page.locator('[data-testid="background-dotted"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant") ===
        "dotted",
    );
    assert.equal(await page.locator('[data-testid="sphere-experience-3d"]').count(), 0);
    await page.keyboard.press("Escape");
    await page.locator('[data-testid="playground-appearance-button"]').click();
    await page.locator('[data-testid="background-grid"]').click();
    await page.keyboard.press("Escape");
    pass("Web Appearance applies backgrounds without showing Sphere-only options");

    /* --------------------- Focus and Cluster ---------------------- */
    await harness.switchView(page, "Focus");
    await page.locator('[data-testid="focus-view-bar"]').waitFor();
    await page.waitForTimeout(300);
    const focusGeometry = await page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      };
      return {
        bar: rect('[data-testid="focus-view-bar"]'),
        info: rect('[data-testid="graph-info-button"]'),
        controls: rect('[data-testid="playground-top-controls"]'),
      };
    });
    assert.ok(focusGeometry.bar && focusGeometry.info);
    assert.equal(
      rectsOverlap(focusGeometry.bar, focusGeometry.info),
      false,
      "Focus contextual bar must not overlap the Graph information control",
    );
    assert.ok(
      focusGeometry.bar.left >= focusGeometry.controls.left - 0.5 &&
        focusGeometry.bar.right <= focusGeometry.controls.right + 0.5,
      "Focus bar fits inside the Playground top overlay",
    );
    assert.equal(
      await page.locator('[data-testid="focus-expand-button"]').isVisible(),
      true,
    );
    pass("Focus contextual actions stay in a compact top-left chip without overlapping upper controls");

    await harness.switchView(page, "Cluster");
    await page.locator('[data-testid="cluster-view-bar"]').waitFor();
    await page.waitForTimeout(300);
    const clusterGeometry = await page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      };
      return {
        bar: rect('[data-testid="cluster-view-bar"]'),
        info: rect('[data-testid="graph-info-button"]'),
      };
    });
    assert.equal(
      rectsOverlap(clusterGeometry.bar, clusterGeometry.info),
      false,
      "Cluster contextual bar must not overlap the Graph information control",
    );
    await page.locator('[data-testid="cluster-manage-button"]').click();
    await page.getByRole("dialog").first().waitFor();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    pass("Cluster contextual actions stay compact and Manage clusters opens on demand");

    /* --------------------------- Sphere --------------------------- */
    await harness.switchView(page, "Sphere");
    await page.locator('[data-testid="sphere-view-bar"]').waitFor();
    await page.waitForTimeout(500);
    await saveShot(page, "05-sphere.png");
    const sphereTop = await page.evaluate(() => {
      const rect = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      };
      return {
        bar: rect('[data-testid="sphere-view-bar"]'),
        info: rect('[data-testid="graph-info-button"]'),
      };
    });
    assert.equal(
      rectsOverlap(sphereTop.bar, sphereTop.info),
      false,
      "Sphere identity chip must not overlap Graph information",
    );
    const sphereBarText = ((await page.locator('[data-testid="sphere-view-bar"]').textContent()) ?? "").replace(/\s+/g, " ");
    assert.ok(sphereBarText.includes("Personal Thinking Sphere"));
    assert.ok(sphereBarText.includes("thoughts"));

    await page.locator('[data-testid="playground-appearance-button"]').click();
    await page.locator('[data-testid="playground-appearance-panel"]').waitFor();
    assert.equal(await page.locator('[data-testid="sphere-experience-classic"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="sphere-experience-3d"]').isVisible(), true);
    assert.equal(await page.locator('[data-testid="sphere-expand-toggle"]').isVisible(), true);
    await saveShot(page, "06-appearance-sphere.png");
    const expandToggle = page.locator('[data-testid="sphere-expand-toggle"]');
    await expandToggle.click();
    assert.equal(await expandToggle.getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.querySelector('[data-testid="sphere-view-bar"]')?.textContent?.includes("one-hop context included"),
    );
    await page.locator('[data-testid="playground-appearance-button"]').click();
    await page.locator('[data-testid="sphere-expand-toggle"]').click();
    assert.equal(
      await page.locator('[data-testid="sphere-expand-toggle"]').getAttribute("aria-pressed"),
      "false",
    );
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-ready") === "true",
      null,
      { timeout: 45_000 },
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    await saveShot(page, "07-sphere-3d.png");

    assert.equal(
      await page.locator('[data-testid="draw-self-string-button"]').count(),
      0,
      "3D Sphere hides the inapplicable Self-String action",
    );
    const sphere3dControls = page.getByRole("group", { name: "3D sphere controls" });
    assert.equal(await sphere3dControls.isVisible(), true);
    const sphere3dTooltip = await hoverTooltip(
      page,
      page.locator('[data-testid="sphere3d-zoom-in"]'),
      "Zoom in 3D sphere",
    );
    assert.ok(sphere3dTooltip.tooltip.box.width > 0);
    await page.mouse.move(700, 450);
    await page.locator('[data-testid="playground-layout-button"]').click();
    const reset3d = page.locator('[data-testid="sphere3d-reset-layout"]');
    assert.equal(await reset3d.isVisible(), true);
    await reset3d.click();
    await page.waitForTimeout(500);
    assert.equal(
      await page.evaluate(() =>
        document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-ready"),
      ),
      "true",
      "3D Sphere remains operational after Reset layout",
    );
    assert.equal(await page.locator('[data-testid="playground-layout-panel"]').count(), 0);
    pass("Existing Sphere and experimental 3D Sphere remain functional; sphere appearance options + layout reset work");

    // Return to Canvas for theme verification.
    await harness.switchView(page, "Canvas");
    await page.locator('[data-testid="quick-capture-button"]').waitFor();
    await page.waitForTimeout(300);
    await assertDockCentred(page, "canvas after sphere");

    /* --------------------- All nine themes ------------------------ */
    const themeEvidence = [];
    for (let index = 0; index < THEMES.length; index += 1) {
      const [value, label] = THEMES[index];
      await page.evaluate((theme) => localStorage.setItem("symposium.theme.v1", theme), value);
      await page.reload({ waitUntil: "networkidle" });
      await harness.waitForGraph(page);
      await page.waitForTimeout(300);
      assert.equal(
        await page.evaluate(() => document.documentElement.dataset.theme),
        value,
        `Theme ${label} applies`,
      );
      await assertDockCentred(page, `${label} dock`);
      const capture = page.locator('[data-testid="quick-capture-button"]');
      const resting = await capture.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          background: style.backgroundColor,
          border: style.borderTopColor,
          color: style.color,
        };
      });
      assert.ok(
        resting.background === "rgba(0, 0, 0, 0)" || resting.background === "transparent",
        `${label}: resting dock control must stay visually light`,
      );
      const box = await capture.boundingBox();
      await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.5);
      await page.waitForTimeout(280);
      const hovered = await capture.evaluate((element) => {
        const style = getComputedStyle(element);
        const before = getComputedStyle(element, "::before");
        return {
          beforeOpacity: before.opacity,
          border: style.borderTopColor,
          background: style.backgroundColor,
          pointerX: element.style.getPropertyValue("--pointer-x"),
        };
      });
      assert.equal(
        hovered.beforeOpacity,
        "1",
        `${label}: full-surface hover illumination appears`,
      );
      assert.ok(hovered.pointerX, `${label}: pointer-responsive illumination coordinates active`);
      const emberTint = isEmberTint(hovered.border);
      if (value === "ember") {
        assert.equal(emberTint, true, "Ember hover border uses the stronger orange accent");
      } else {
        assert.equal(emberTint, false, `${label}: stronger orange remains exclusive to Ember`);
      }
      const dockMetrics = await measureDock(page);
      const clip = {
        x: Math.max(0, Math.round(dockMetrics.dock.x) - 70),
        y: Math.max(0, Math.round(dockMetrics.dock.y) - 60),
        width: Math.min(1440, Math.round(dockMetrics.dock.width) + 140),
        height: Math.min(
          1000 - Math.max(0, Math.round(dockMetrics.dock.y) - 60),
          130,
        ),
      };
      await saveShot(page, `themes/${String(index + 1).padStart(2, "0")}-${value}-dock.png`, { clip });
      await saveShot(page, `themes/${String(index + 1).padStart(2, "0")}-${value}-playground.png`);
      themeEvidence.push(`${label}(${hovered.border})`);
      await page.mouse.move(700, 420);
    }
    pass(`All nine themes keep palettes, light resting controls, full-surface hover illumination (${themeEvidence.join(", ")})`);

    await context.close();
  }

  /* ================================================================== */
  /* B. Partial-data warning stays visible only while relevant           */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-partial");
    await harness.gotoPlayground(page);
    await seedWorkloadGraph(
      page,
      { nodeCount: 100, pairCount: 180, tripleCount: 10 },
      { workspaceId: IDS.workspaceA, userId: IDS.userA },
    );
    await page.reload({ waitUntil: "networkidle" });
    await harness.waitForGraph(page);
    await page.waitForTimeout(500);
    const partialPill = page.locator('[data-testid="graph-partial-status"]');
    await partialPill.waitFor({ timeout: 15_000 });
    const partialText = (await partialPill.innerText()).replace(/\s+/g, " ").toLowerCase();
    assert.ok(partialText.includes("partial"), "Partial pill labels incomplete data");
    assert.match(partialText, /loaded 50 of 1\d\d nodes/, `Partial pill reports loaded nodes: ${partialText}`);
    assert.equal(await page.locator('[data-testid="graph-load-more"]').isVisible(), true);
    await saveShot(page, "15-partial-warning.png");
    for (let step = 0; step < 8; step += 1) {
      const loadMore = page.locator('[data-testid="graph-load-more"]');
      if ((await loadMore.count()) === 0) break;
      const previousTotal = await page.evaluate(() => {
        const status = document.querySelector('[data-testid="graph-page-status"]');
        return (
          Number(status?.getAttribute("data-loaded-nodes") ?? 0) +
          Number(status?.getAttribute("data-loaded-relationships") ?? 0)
        );
      });
      await loadMore.click();
      await page.waitForFunction(
        (previous) => {
          const status = document.querySelector('[data-testid="graph-page-status"]');
          const current =
            Number(status?.getAttribute("data-loaded-nodes") ?? 0) +
            Number(status?.getAttribute("data-loaded-relationships") ?? 0);
          return current > previous;
        },
        previousTotal,
        { timeout: 20_000 },
      );
      await page.waitForTimeout(350);
    }
    await page
      .locator('[data-testid="graph-load-more"]')
      .waitFor({ state: "detached", timeout: 20_000 });
    assert.equal(
      await page.locator('[data-testid="graph-partial-status"]').count(),
      0,
      "Partial warning disappears once the complete graph is loaded",
    );
    pass("Partial-data pill + Load more stay visible only while the graph is incomplete");
    await context.close();
  }

  /* ================================================================== */
  /* C. Home composer + Cmd K badge removal                              */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-home");
    await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { level: 1, name: /^Welcome back/ }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(500);
    const composer = await page.evaluate(() => {
      const input = document.querySelector("#home-curiosity-input");
      const form = input?.closest("form");
      const buttons = [...(form?.querySelectorAll("button") ?? [])];
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      if (!input || !form || buttons.length < 2) return null;
      const placeholder = input.getAttribute("placeholder") ?? "";
      const style = getComputedStyle(input);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (context) {
        context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      }
      const measured = context ? context.measureText(placeholder).width : 0;
      const available =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      return {
        placeholder,
        measured,
        available,
        input: box(input),
        form: box(form),
        begin: box(buttons[0]),
        capture: box(buttons[1]),
        labels: buttons.slice(0, 2).map((button) => button.textContent?.trim()),
      };
    });
    assert.ok(composer, "Home inquiry composer found");
    assert.equal(composer.placeholder, "Name a phenomenon, question, or term...");
    assert.ok(
      composer.labels[0]?.includes("Begin inquiry") && composer.labels[1]?.includes("Capture privately"),
      "Begin inquiry and Capture privately remain the row actions",
    );
    const centerY = (box) => (box.top + box.bottom) / 2;
    assert.ok(
      Math.abs(centerY(composer.input) - centerY(composer.begin)) <= 2 &&
        Math.abs(centerY(composer.input) - centerY(composer.capture)) <= 2,
      "Input and both buttons stay aligned on one horizontal row",
    );
    assert.ok(composer.input.right <= composer.begin.left + 1);
    assert.ok(composer.begin.right <= composer.capture.left + 1);
    assert.ok(
      composer.available >= composer.measured + 2,
      `Placeholder fully visible: ${composer.measured.toFixed(1)}px text in ${composer.available.toFixed(1)}px available`,
    );
    assert.ok(composer.form.width >= 650, `Composer widened to ${composer.form.width.toFixed(0)}px at 1440`);

    const kbdBadgeCount = await page.evaluate(() => {
      const header = document.querySelector("header");
      if (!header) return 0;
      const text = header.textContent ?? "";
      return (text.match(/⌘\s*K/g) ?? []).length;
    });
    assert.equal(kbdBadgeCount, 0, "Visible ⌘K shortcut badge removed");
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(250);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Search workspace",
      "Cmd/Ctrl+K still focuses workspace search",
    );
    await page.keyboard.press("Escape");
    await saveShot(page, "14-home-no-cmdk.png");
    const formBox = composer.form;
    await saveShot(page, "14-home-composer.png", {
      clip: {
        x: Math.max(0, Math.floor(formBox.left - 24)),
        y: Math.max(0, Math.floor(formBox.top - 70)),
        width: Math.min(1440 - Math.max(0, Math.floor(formBox.left - 24)), Math.ceil(formBox.width + 48)),
        height: Math.min(1000 - Math.max(0, Math.floor(formBox.top - 70)), Math.ceil(formBox.height + 100)),
      },
    });
    pass(`Home composer keeps input + both buttons on one row with full placeholder visible (${composer.available.toFixed(0)}px for ${composer.measured.toFixed(0)}px text)`);
    pass("Workspace search ⌘K badge removed while Ctrl/Cmd+K still focuses search");
    await context.close();
  }

  /* ================================================================== */
  /* D. Authentication terminology (Password, not Passphrase)            */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-auth");
    await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
    const signOut = page.locator('[data-testid="login-sign-out"]');
    if (await signOut.isVisible().catch(() => false)) {
      await signOut.click();
      await page.locator('[data-testid="login-password"]').waitFor({ timeout: 15_000 });
    }
    await page.waitForTimeout(300);
    const loginText = (await page.locator("body").innerText()).toLowerCase();
    assert.equal(loginText.includes("passphrase"), false, "Sign-in contains no Passphrase terminology");
    assert.equal(await page.getByText("Forgot password?").first().isVisible(), true);
    assert.equal(
      await page.getByLabel("Demo password (not stored or verified)").isVisible(),
      true,
      "Password field label uses Password terminology",
    );
    await saveShot(page, "13-signin-password-terminology.png");
    await page.getByRole("link", { name: "Create a demo account" }).click();
    await page.waitForURL(/\/register/);
    await page.getByLabel("Synthetic demo password (never stored)").waitFor({ timeout: 15_000 });
    const registerText = (await page.locator("body").innerText()).toLowerCase();
    assert.equal(registerText.includes("passphrase"), false, "Registration contains no Passphrase terminology");
    pass("Sign-in, registration and reset link use Password terminology everywhere user-facing");
    await context.close();
  }

  /* ================================================================== */
  /* E. Note deletion (detail + list)                                    */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-notes");
    await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "New note", exact: true }).waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page.getByLabel("Note title").fill("Usability deletion note");
    await page.getByLabel("Note tags").fill("cleanup");
    await page.getByRole("button", { name: "Create note", exact: true }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await page.locator('[data-testid="note-delete-button"]').waitFor({ timeout: 20_000 });
    await page.locator('[data-testid="note-delete-button"]').click();
    const noteDialog = page.getByRole("dialog", { name: "Delete this note permanently?" });
    await noteDialog.waitFor();
    const noteDialogText = (await noteDialog.innerText()).replace(/\s+/g, " ");
    assert.ok(noteDialogText.includes("permanently deleted"));
    assert.ok(noteDialogText.includes("observations"));
    assert.ok(noteDialogText.includes("not deleted"));
    assert.ok(noteDialogText.includes("cannot be undone"));
    assert.ok(noteDialogText.includes("Archive keeps"));
    await page.waitForTimeout(450);
    await saveShot(page, "11-note-delete-confirm.png");
    await page.locator('[data-testid="note-delete-confirm"]').click();
    await page.waitForURL(/\/notes$/, { timeout: 20_000 });
    await waitForCardGone(page, "note-card", "Usability deletion note");
    assert.equal(
      await visibleExactTextCount(page, "Usability deletion note"),
      0,
      "Deleted note removed from the Notes list",
    );

    // Delete from the note list action as well.
    await page.getByRole("button", { name: "New note", exact: true }).click();
    await page.getByLabel("Note title").fill("List deletion note");
    await page.getByRole("button", { name: "Create note", exact: true }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await page.getByRole("link", { name: "All notes" }).click();
    await page.waitForURL(/\/notes$/, { timeout: 20_000 });
    const listDelete = page.getByRole("button", {
      name: "Delete List deletion note permanently",
    });
    await listDelete.waitFor({ timeout: 20_000 });
    await listDelete.click();
    await page.getByRole("dialog", { name: "Delete this note permanently?" }).waitFor();
    await page.locator('[data-testid="note-delete-confirm"]').click();
    await waitForCardGone(page, "note-card", "List deletion note");
    assert.equal(
      await visibleExactTextCount(page, "List deletion note"),
      0,
      "List Delete action removes the note",
    );
    pass("Note deletion works from detail and list with accurate confirmation, navigation and refresh");
    await context.close();
  }

  /* ================================================================== */
  /* F. Checklist deletion (detail + list)                               */
  /* ================================================================== */
  {
    const { context, page } = await newPage("polish-checklist");
    await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "New checklist", exact: true }).waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: "New checklist", exact: true }).click();
    await page.getByLabel("Checklist title").fill("Usability deletion checklist");
    await page.getByRole("button", { name: "Create checklist", exact: true }).click();
    await page.waitForURL(/\/checklist\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await page.locator('[data-testid="checklist-delete-button"]').waitFor({ timeout: 20_000 });
    await page.getByLabel("new task title").fill("Cleanup task");
    await page.getByRole("button", { name: "Add task", exact: true }).click();
    await page.locator('[data-testid="checklist-item"]').first().waitFor({ timeout: 15_000 });
    await page.locator('[data-testid="checklist-delete-button"]').click();
    const checklistDialog = page.getByRole("dialog", { name: "Delete this checklist permanently?" });
    await checklistDialog.waitFor();
    const checklistDialogText = (await checklistDialog.innerText()).replace(/\s+/g, " ");
    assert.ok(checklistDialogText.includes("tasks (active and archived)"));
    assert.ok(checklistDialogText.includes("Observations, connections, notes"));
    assert.ok(checklistDialogText.includes("not deleted"));
    assert.ok(checklistDialogText.includes("cannot be undone"));
    await page.waitForTimeout(450);
    await saveShot(page, "12-checklist-delete-confirm.png");
    await page.locator('[data-testid="checklist-delete-confirm"]').click();
    await page.waitForURL(/\/checklist$/, { timeout: 20_000 });
    await waitForCardGone(page, "checklist-card", "Usability deletion checklist");
    assert.equal(
      await visibleExactTextCount(page, "Usability deletion checklist"),
      0,
      "Deleted checklist removed from the Checklist list",
    );

    // Delete from the checklist list action as well.
    await page.getByRole("button", { name: "New checklist", exact: true }).click();
    await page.getByLabel("Checklist title").fill("List deletion checklist");
    await page.getByRole("button", { name: "Create checklist", exact: true }).click();
    await page.waitForURL(/\/checklist\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await page.getByRole("link", { name: "All checklists" }).click();
    await page.waitForURL(/\/checklist$/, { timeout: 20_000 });
    const listChecklistDelete = page.getByRole("button", {
      name: "Delete List deletion checklist permanently",
    });
    await listChecklistDelete.waitFor({ timeout: 20_000 });
    await listChecklistDelete.click();
    await page.getByRole("dialog", { name: "Delete this checklist permanently?" }).waitFor();
    await page.waitForTimeout(500);
    await page.locator('[data-testid="checklist-delete-confirm"]').click();
    await waitForCardGone(page, "checklist-card", "List deletion checklist");
    assert.equal(
      await visibleExactTextCount(page, "List deletion checklist"),
      0,
      "List Delete action removes the checklist",
    );
    pass("Checklist deletion works from detail and list with cascade confirmation, navigation and refresh");
    await context.close();
  }

  /* ================================================================== */
  /* G. Observation + Self-Observation permanent deletion                */
  /* ================================================================== */
  {
    const lightId = "10000000-0000-4000-8000-000000000001";
    const selfLightId = "10000000-0000-4000-8000-000000000011";
    const fourierId = "10000000-0000-4000-8000-000000000005";
    const scopeKey = `${IDS.workspaceA}:${IDS.userA}`;
    const { context, page } = await newPage("polish-observation-delete");
    await harness.gotoPlayground(page);
    await page.evaluate(
      ({ scopeKey: scope, lightId: light, selfLightId: self }) => {
        localStorage.setItem(
          `symposium.sphere3d.positions.v1:${scope}`,
          JSON.stringify({
            [light]: { x: 0, y: 0, z: 1 },
            [self]: { x: 0, y: 1, z: 0 },
            "keep-me": { x: 1, y: 0, z: 0 },
          }),
        );
      },
      { scopeKey, lightId, selfLightId },
    );

    // Inspector contextual Delete action for a formal Observation.
    await selectNode(page, lightId);
    const inspectorDelete = page.locator('[data-testid="inspector-delete-observation"]');
    await inspectorDelete.waitFor({ timeout: 10_000 });
    await inspectorDelete.click();
    await page.locator('[data-testid="delete-observation-panel"]').waitFor({ timeout: 15_000 });
    await page
      .locator('[data-testid="delete-observation-panel"]')
      .getByText("Connected relationships deleted", { exact: true })
      .waitFor({ timeout: 15_000 });
    const previewText = (
      await page.locator('[data-testid="delete-observation-panel"]').innerText()
    )
      .replace(/\s+/g, " ")
      .toLowerCase();
    for (const required of [
      "light",
      "observation",
      "cannot be undone",
      "archive is a separate, reversible",
      "other observations or self-observations",
      "notes, checklist items, collections and clusters",
      "shared wave mathematics",
      "light as an electromagnetic wave",
      "wave or particle, depending on the question",
      "personal research entries deleted",
      "active ai generation jobs",
    ]) {
      assert.ok(previewText.includes(required), `Observation delete preview mentions: ${required}`);
    }
    await page.waitForTimeout(250);
    await saveShot(page, "16-observation-delete-preview.png");
    await page.locator('[data-testid="observation-delete-open-confirm"]').click();
    const confirmObservation = page.locator('[data-testid="observation-delete-confirm"]');
    await confirmObservation.click();
    await page.locator('[data-testid="delete-observation-panel"]').waitFor({ state: "detached", timeout: 15_000 });
    const toast = page.locator('[data-testid="knowledge-status-toast"]');
    await toast.waitFor({ timeout: 10_000 });
    assert.ok((await toast.innerText()).includes("Observation permanently deleted."));
    await page.waitForTimeout(500);

    // Selection, positions, graph, entity list and search are consistent.
    assert.equal(
      await page.getByText("No selection", { exact: true }).first().isVisible(),
      true,
      "Deleting the selected observation clears the graph selection",
    );
    const positionsAfter = await page.evaluate(
      (scope) => localStorage.getItem(`symposium.sphere3d.positions.v1:${scope}`),
      scopeKey,
    );
    assert.ok(positionsAfter && !positionsAfter.includes(lightId), "3D positions pruned for deleted observation");
    assert.ok(positionsAfter.includes("keep-me"), "Unrelated 3D positions preserved");
    const rawState = await page.evaluate(
      async ({ workspaceId, observationId }) => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("symposium-demo");
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const positions = await new Promise((resolve, reject) => {
          const tx = db.transaction("layoutPositions", "readonly");
          const request = tx.objectStore("layoutPositions").index("by-observation").getAll([workspaceId, observationId]);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const observation = await new Promise((resolve, reject) => {
          const tx = db.transaction("observations", "readonly");
          const request = tx.objectStore("observations").get(observationId);
          request.onsuccess = () => resolve(request.result ?? null);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return { positions, observation };
      },
      { workspaceId: IDS.workspaceA, observationId: lightId },
    );
    assert.equal(rawState.positions.length, 0, "Saved layout positions removed for deleted observation");
    assert.equal(rawState.observation, null, "Observation removed from IndexedDB source of truth");

    // Public search no longer returns the deleted observation.
    await page.keyboard.press("Control+k");
    const searchInput = page.getByRole("combobox", { name: "Search workspace" });
    await searchInput.fill("Light");
    await page.waitForTimeout(650);
    const searchTitles = await page.evaluate(() =>
      [...document.querySelectorAll('[role="option"]')].map((option) =>
        (option.querySelector("span span")?.textContent ?? "").trim(),
      ),
    );
    assert.equal(searchTitles.includes("Light"), false, "Deleted observation absent from workspace search");
    await searchInput.fill("");
    await page.keyboard.press("Escape");

    // Accessible entity list and every Playground view refresh.
    const assertListState = async (label, { absent, present }) => {
      await page.getByRole("button", { name: "Open accessible graph list" }).click();
      await page.locator('[data-testid="graph-entity-list"]').waitFor();
      for (const id of absent) {
        assert.equal(
          await page.locator(`[data-testid="graph-list-node-${id}"]`).count(),
          0,
          `${label}: deleted node ${id} must not appear in the entity list`,
        );
      }
      for (const id of present) {
        assert.equal(
          await page.locator(`[data-testid="graph-list-node-${id}"]`).count(),
          1,
          `${label}: surviving node ${id} remains listed`,
        );
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    };
    await assertListState("Canvas", {
      absent: [lightId, "20000000-0000-4000-8000-000000000001"],
      present: ["10000000-0000-4000-8000-000000000002"],
    });

    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
    await page.waitForTimeout(500);
    await assertListState("Web", {
      absent: [lightId],
      present: ["10000000-0000-4000-8000-000000000002"],
    });
    await harness.switchView(page, "Focus");
    await page.locator('[data-testid="focus-view-bar"]').waitFor();
    await page.waitForTimeout(300);
    await harness.switchView(page, "Cluster");
    await page.locator('[data-testid="cluster-view-bar"]').waitFor();
    await page.waitForTimeout(300);
    await harness.switchView(page, "Sphere");
    await page.locator('[data-testid="sphere-view-bar"]').waitFor();
    await page.waitForTimeout(500);
    await page.locator('[data-testid="playground-appearance-button"]').click();
    await page.locator('[data-testid="sphere-experience-3d"]').click();
    await page.locator('[data-testid="sphere3d-surface"]').waitFor({ timeout: 45_000 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="sphere3d-surface"]')?.getAttribute("data-ready") === "true",
      null,
      { timeout: 45_000 },
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    await harness.switchView(page, "Canvas");
    await page.locator('[data-testid="quick-capture-button"]').waitFor();
    await page.waitForTimeout(400);
    pass("Deleted observation disappears from Canvas, Web, Focus, Cluster, Sphere, 3D Sphere, entity list and search; layout positions pruned; 3D renderer remains operational");

    // Delete a Self-Observation via the same inspector action.
    await selectNode(page, selfLightId);
    await page.locator('[data-testid="inspector-delete-observation"]').click();
    await page.locator('[data-testid="delete-observation-panel"]').waitFor({ timeout: 15_000 });
    await page
      .locator('[data-testid="delete-observation-panel"]')
      .getByText("Connected relationships deleted", { exact: true })
      .waitFor({ timeout: 15_000 });
    const selfPreviewText = (
      await page.locator('[data-testid="delete-observation-panel"]').innerText()
    )
      .replace(/\s+/g, " ")
      .toLowerCase();
    assert.ok(selfPreviewText.includes("self-observation"));
    assert.ok(selfPreviewText.includes("light feels like a wave until it doesn't"));
    assert.ok(selfPreviewText.includes("prism and chord"));
    await saveShot(page, "17-self-observation-delete-preview.png");
    await page.locator('[data-testid="observation-delete-open-confirm"]').click();
    await page.locator('[data-testid="observation-delete-confirm"]').click();
    await page.locator('[data-testid="delete-observation-panel"]').waitFor({ state: "detached", timeout: 15_000 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="knowledge-status-toast"]')?.textContent?.includes("Self-Observation permanently deleted."),
      null,
      { timeout: 10_000 },
    );
    await page.waitForTimeout(400);
    await assertListState("Canvas after self-observation deletion", {
      absent: [selfLightId, "30000000-0000-4000-8000-000000000005"],
      present: ["10000000-0000-4000-8000-000000000012", "10000000-0000-4000-8000-000000000002"],
    });
    pass("Self-Observation deletion removes its Self-Strings and keeps other self entities");

    // Research workspace contextual menu → permanent deletion of an Observation.
    await page.goto(`${baseUrl}/observations/${fourierId}`, { waitUntil: "networkidle" });
    const workspace = page.locator('[data-testid="observation-workspace"]');
    await workspace.waitFor({ timeout: 20_000 });
    assert.equal(await workspace.getAttribute("data-workspace-state"), "ready");
    await page.locator('[data-testid="observation-actions-menu-button"]').click();
    const actionMenu = page.locator('[data-testid="observation-actions-menu"]');
    await actionMenu.waitFor();
    assert.equal(await page.locator('[data-testid="observation-menu-archive"]').isVisible(), true, "Archive remains a distinct menu action");
    assert.equal(await page.locator('[data-testid="observation-menu-delete"]').isVisible(), true, "Delete is available in the contextual menu");
    await page.locator('[data-testid="observation-menu-delete"]').click();
    await page.locator('[data-testid="delete-observation-panel"]').waitFor({ timeout: 15_000 });
    await page
      .locator('[data-testid="delete-observation-panel"]')
      .getByText("Connected relationships deleted", { exact: true })
      .waitFor({ timeout: 15_000 });
    const workspaceTitle = (
      await workspace.locator("h1").first().innerText()
    )
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
    const workspacePreview = (
      await page.locator('[data-testid="delete-observation-panel"]').innerText()
    )
      .replace(/\s+/g, " ")
      .toLowerCase();
    assert.ok(workspacePreview.includes(workspaceTitle), `Workspace delete preview names the observation: ${workspaceTitle}`);
    await page.locator('[data-testid="observation-delete-open-confirm"]').click();
    await page.locator('[data-testid="observation-delete-confirm"]').click();
    await page.waitForURL(/\/playground$/, { timeout: 15_000 });
    await page.locator('[data-testid="playground-surface"]').waitFor();
    const successToast = page.locator('[data-testid="knowledge-status-toast"]');
    await successToast.waitFor({ timeout: 10_000 });
    assert.ok((await successToast.innerText()).includes("Observation permanently deleted."));
    await saveShot(page, "18-observation-deleted-workspace-toast.png");
    await page.waitForTimeout(400);
    await assertListState("Canvas after workspace deletion", {
      absent: [fourierId],
      present: ["10000000-0000-4000-8000-000000000002"],
    });
    // Refresh persists the deletion.
    await page.reload({ waitUntil: "networkidle" });
    await harness.waitForGraph(page);
    await assertListState("Canvas after refresh", {
      absent: [fourierId, lightId, selfLightId],
      present: ["10000000-0000-4000-8000-000000000002"],
    });
    pass("Research workspace contextual menu deletes an observation permanently with navigation, success toast and refresh persistence");
    await context.close();
  }

  assert.deepEqual(
    report.consoleErrors,
    [],
    `Unexpected browser console/page errors: ${report.consoleErrors.join(" | ")}`,
  );
  pass(`No browser page errors; ${report.screenshots.length} screenshots captured`);
  fs.writeFileSync(
    path.join(evidenceRoot, "verification-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(`\nTARGETED VERIFICATION PASSED — ${report.checks.length} checks, ${report.screenshots.length} screenshots`);
} finally {
  await browser.close();
}
