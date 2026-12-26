import path from "node:path";
import fs from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

import { createHarness, IDS, WORKLOAD_SPECS, seedWorkloadGraph } from "./fe07-r1-helpers.mjs";

/**
 * Captures actual application screenshots for the playground refinement
 * assignment (Web, backgrounds, global interactions, themes, 3D fallback
 * references) into docs/screenshots/playground-refinement and re-verifies the
 * Web/background/button behaviours while capturing.
 */
const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const evidenceRoot = path.resolve("docs/screenshots/playground-refinement");
const dirs = {
  web: path.join(evidenceRoot, "web"),
  backgrounds: path.join(evidenceRoot, "backgrounds"),
  interactions: path.join(evidenceRoot, "global-interactions"),
  themes: path.join(evidenceRoot, "themes"),
};
for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });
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

function isEmberTint(value) {
  const rgb = value.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (rgb) {
    return (
      Number(rgb[1]) > 230 &&
      Number(rgb[2]) > 80 &&
      Number(rgb[2]) < 170 &&
      Number(rgb[3]) < 120
    );
  }
  const srgb = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (srgb) {
    const r = Number(srgb[1]);
    const g = Number(srgb[2]);
    const b = Number(srgb[3]);
    return r > 0.6 && g > 0.24 && g < 0.64 && b < 0.42 && r > g * 1.6 && g > b * 1.4;
  }
  return false;
}
const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, evidenceRoot);
const report = { web: [], backgrounds: [], interactions: [], themes: [], checks: [] };

async function newPage(label, options = {}) {
  const { context, page } = await harness.freshPage(label, {
    viewport: { width: 1440, height: 1000 },
    ...options,
  });
  await context.addCookies([{ name: INTRO_COOKIE, value: "1", url: baseUrl }]);
  return { context, page };
}

async function shotClip(page, box, file, pad = 26) {
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const width = Math.min(1440 - x, Math.ceil(box.width + pad * 2));
  const height = Math.min(1000 - y, Math.ceil(box.height + pad * 2));
  await page.screenshot({ path: file, clip: { x, y, width, height } });
}

async function hoverLocator(page, locator) {
  const box = await locator.boundingBox();
  assert.ok(box, "hover target must be visible");
  await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.46);
  await page.waitForTimeout(320);
  return box;
}

async function setTheme(page, value, label) {
  const button = page.getByRole("button", { name: `${label} theme` }).first();
  await button.click();
  await page.waitForFunction((name) => document.documentElement.dataset.theme === name, value);
  await page.waitForTimeout(360);
}

async function pickWebNode(page) {
  return page.evaluate(() => {
    const groups = [...document.querySelectorAll(".web-graph-node-group")];
    for (const group of groups) {
      const id = group.getAttribute("data-web-node-id");
      const edge = document.querySelector(
        `.web-graph-edge[data-web-source="${id}"], .web-graph-edge[data-web-target="${id}"]`,
      );
      if (!edge) continue;
      const hit = group.querySelector(".web-graph-node-hit").getBoundingClientRect();
      const x = hit.x + hit.width / 2;
      const y = hit.y + hit.height / 2;
      const top = document.elementFromPoint(x, y);
      if (!top || !group.contains(top)) continue;
      if (y < 210 || y > 850 || x < 380 || x > 980) continue;
      return { id, x, y };
    }
    return null;
  });
}

try {
  /* ------------------------------------------------------------------ */
  /* A. Web spherical nodes, hover, selection, dragging, persistence    */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await newPage("evidence-web");
    await harness.gotoPlayground(page);
    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => document.querySelectorAll("[data-web-node-id]").length > 0);
    await page.waitForTimeout(700);

    const surface = await page.evaluate(() => {
      const groups = [...document.querySelectorAll(".web-graph-node-group")];
      const zoom = document.querySelector('[aria-label="Current zoom"]')?.textContent;
      const radii = groups.map((g) => Number(g.querySelector(".web-graph-node-visible")?.getAttribute("r")));
      return { nodes: groups.length, zoom, minDiameter: Math.min(...radii) * 2, maxDiameter: Math.max(...radii) * 2 };
    });
    assert.ok(surface.minDiameter >= 11.5 && surface.maxDiameter <= 18.5, "Ordinary spheres render at 12–18px");
    await page.screenshot({ path: path.join(dirs.web, "01-web-normal-small-graph-obsidian.png") });
    report.web.push("01-web-normal-small-graph-obsidian.png");
    report.checks.push(`Web ordinary spheres: ${surface.nodes} nodes, diameters ${surface.minDiameter.toFixed(1)}–${surface.maxDiameter.toFixed(1)}px at ${surface.zoom}`);

    const target = await pickWebNode(page);
    assert.ok(target, "Web node available");
    await page.mouse.move(target.x - 90, target.y - 60);
    await page.waitForTimeout(120);
    await page.mouse.move(target.x, target.y);
    await page.waitForTimeout(380);
    const hover = await page.evaluate((id) => {
      const group = document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`);
      const label = document.querySelector(".web-graph-hover-label");
      return {
        hovered: group?.classList.contains("is-hovered"),
        labelVisible: label?.getAttribute("opacity") === "1",
        labelText: label?.textContent ?? "",
        haloOpacity: group ? getComputedStyle(group.querySelector(".web-graph-node-halo") ?? group).opacity : null,
        relatedNodes: document.querySelectorAll(".web-graph-node-group.is-related").length,
        relatedEdges: document.querySelectorAll(".web-graph-edge.is-related").length,
      };
    }, target.id);
    assert.equal(hover.hovered, true, "Hovered sphere receives whole-sphere illumination");
    assert.equal(hover.labelVisible, true, "Hover reveals the complete title");
    assert.ok(hover.relatedNodes >= 2 && hover.relatedEdges >= 1, "Actual connected relationships highlight");
    await page.screenshot({ path: path.join(dirs.web, "02-web-hover-whole-sphere-relationships-obsidian.png") });
    report.web.push("02-web-hover-whole-sphere-relationships-obsidian.png");
    report.checks.push(`Web hover: whole-sphere lit material + halo, label "${hover.labelText.trim()}", ${hover.relatedNodes} related nodes / ${hover.relatedEdges} edge segment(s) highlighted`);

    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(420);
    await page.screenshot({ path: path.join(dirs.web, "03-web-selected-persistent-obsidian.png") });
    report.web.push("03-web-selected-persistent-obsidian.png");

    // Drag before/after with edge + label tracking assertions.
    await page.mouse.move(target.x, target.y);
    await page.waitForTimeout(220);
    const before = await page.evaluate((id) => {
      const group = document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`);
      const edge = document.querySelector(`.web-graph-edge[data-web-source="${id}"], .web-graph-edge[data-web-target="${id}"]`);
      const label = group.querySelector(".web-graph-label");
      const r = label?.getBoundingClientRect();
      return {
        transform: group.getAttribute("transform"),
        edge: edge.getAttribute("x1") + "," + edge.getAttribute("y1") + "," + edge.getAttribute("x2") + "," + edge.getAttribute("y2"),
        label: r ? { x: r.x, y: r.y } : null,
        pan: document.querySelector(".web-graph > g")?.style.transform ?? "",
      };
    }, target.id);
    await page.screenshot({ path: path.join(dirs.web, "04-web-before-drag-obsidian.png") });
    await page.mouse.down();
    await page.mouse.move(target.x + 96, target.y + 58, { steps: 12 });
    await page.waitForTimeout(160);
    const during = await page.evaluate((id) => {
      const surface = document.querySelector('[data-testid="web-graph-surface"]');
      const group = document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`);
      const edge = document.querySelector(`.web-graph-edge[data-web-source="${id}"], .web-graph-edge[data-web-target="${id}"]`);
      const label = group.querySelector(".web-graph-label");
      const r = label?.getBoundingClientRect();
      return {
        dragging: group.classList.contains("is-dragging"),
        transform: group.getAttribute("transform"),
        edge: edge.getAttribute("x1") + "," + edge.getAttribute("y1") + "," + edge.getAttribute("x2") + "," + edge.getAttribute("y2"),
        label: r ? { x: r.x, y: r.y } : null,
        pan: document.querySelector(".web-graph > g")?.style.transform ?? "",
        surfaceDragging: surface?.className.includes("web-graph--dragging"),
      };
    }, target.id);
    await page.mouse.up();
    await page.waitForTimeout(450);
    const after = await page.evaluate((id) => {
      const group = document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`);
      const edge = document.querySelector(`.web-graph-edge[data-web-source="${id}"], .web-graph-edge[data-web-target="${id}"]`);
      const label = group.querySelector(".web-graph-label");
      const r = label?.getBoundingClientRect();
      return {
        transform: group.getAttribute("transform"),
        edge: edge.getAttribute("x1") + "," + edge.getAttribute("y1") + "," + edge.getAttribute("x2") + "," + edge.getAttribute("y2"),
        label: r ? { x: r.x, y: r.y } : null,
        stored: Object.keys(localStorage).filter((key) => key.includes("web.positions")),
        selected: group.classList.contains("is-selected"),
      };
    }, target.id);
    assert.equal(during.dragging, true, "Dragging state active");
    assert.notEqual(during.transform, before.transform, "Sphere transforms continuously during drag");
    assert.notEqual(during.edge, before.edge, "Edges track the dragged sphere continuously");
    assert.ok(during.label && before.label && Math.hypot(during.label.x - before.label.x, during.label.y - before.label.y) > 8, "Label tracks the dragged sphere");
    assert.equal(during.pan, before.pan, "Node drag never pans the Playground");
    assert.notEqual(after.transform, before.transform, "Position stable after release");
    assert.ok(after.stored.includes(`symposium.web.positions.v1:${IDS.workspaceA}:${IDS.userA}`), "Manual Web positions persisted (account + workspace scoped)");
    await page.mouse.move(target.x - 100, target.y - 70);
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(dirs.web, "05-web-after-drag-obsidian.png") });
    report.web.push("04-web-before-drag-obsidian.png", "05-web-after-drag-obsidian.png");
    report.checks.push(`Web drag: ${before.transform} → ${after.transform}; edge endpoints and label tracked; pan unchanged; stored key ${after.stored[0]}`);

    // Reload persistence + reset layout.
    await page.reload({ waitUntil: "networkidle" });
    await harness.waitForGraph(page);
    await harness.switchView(page, "Web");
    await page.waitForFunction(() => document.querySelectorAll("[data-web-node-id]").length > 0);
    await page.waitForTimeout(600);
    const reloaded = await page.evaluate((id) => document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)?.getAttribute("transform"), target.id);
    assert.equal(reloaded, after.transform, "Manual Web position restored after refresh");
    await page.getByRole("button", { name: "Reset layout" }).click();
    await page.waitForTimeout(600);
    const reset = await page.evaluate((id) => ({
      transform: document.querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)?.getAttribute("transform"),
      stored: Object.keys(localStorage).filter((key) => key.includes("web.positions")),
    }), target.id);
    assert.equal(reset.stored.length, 0, "Reset layout clears stored Web positions");
    assert.notEqual(reset.transform, after.transform, "Reset layout restores deterministic arrangement");
    await page.screenshot({ path: path.join(dirs.web, "06-web-reset-layout-obsidian.png") });
    report.web.push("06-web-reset-layout-obsidian.png");
    report.checks.push(`Web persistence: reload restored ${reloaded}; reset layout restored ${reset.transform} and cleared storage`);

    // Larger graph (~100 nodes) in Web view.
    const fixture = await seedWorkloadGraph(page, WORKLOAD_SPECS[100], { workspaceId: IDS.workspaceB, userId: IDS.userB });
    await harness.openDemoControls(page);
    await page.getByRole("button", { name: /Rowan/ }).first().click();
    await page.waitForTimeout(900);
    await harness.waitForGraph(page);
    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
    let guard = 0;
    while (guard < 40) {
      guard += 1;
      const more = page.locator('[data-testid="graph-load-more"]');
      if ((await more.count()) === 0) break;
      try {
        await more.first().click({ timeout: 2000 });
      } catch {
        await page.waitForTimeout(150);
        continue;
      }
      await page.waitForTimeout(350);
    }
    await page.waitForFunction(
      (count) => document.querySelectorAll(".web-graph-node-group").length === count,
      fixture.nodeCount,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(650);
    const larger = await page.evaluate(() => ({
      nodes: document.querySelectorAll(".web-graph-node-group").length,
      edgeMode: document.querySelector('[data-testid="web-graph-surface"]')?.getAttribute("data-edge-mode"),
      detail: document.querySelector('[data-testid="web-graph-surface"]')?.getAttribute("data-node-detail"),
      zoom: document.querySelector('[aria-label="Current zoom"]')?.textContent,
    }));
    assert.equal(larger.nodes, fixture.nodeCount);
    await page.screenshot({ path: path.join(dirs.web, "07-web-larger-graph-100-nodes.png") });
    report.web.push("07-web-larger-graph-100-nodes.png");
    report.checks.push(`Web larger graph: ${larger.nodes} nodes, edge mode ${larger.edgeMode}, node detail ${larger.detail}, zoom ${larger.zoom}`);
    await context.close();
  }

  /* ------------------------------------------------------------------ */
  /* B. Shared Grid / Dotted backgrounds with pointer illumination      */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await newPage("evidence-backgrounds");
    await harness.gotoPlayground(page);
    await page.waitForTimeout(500);
    const bgPoint = { x: 690, y: 480 };
    await page.mouse.move(bgPoint.x, bgPoint.y);
    await page.waitForTimeout(420);
    const grid = await page.evaluate(() => {
      const bg = document.querySelector('[data-testid="playground-background"]');
      return {
        variant: bg?.getAttribute("data-variant"),
        active: bg?.getAttribute("data-pointer-active"),
        px: bg?.style.getPropertyValue("--playground-px"),
        py: bg?.style.getPropertyValue("--playground-py"),
        pointerEvents: bg ? getComputedStyle(bg).pointerEvents : null,
      };
    });
    assert.equal(grid.variant, "grid");
    assert.equal(grid.active, "true");
    assert.ok(grid.px && grid.py);
    assert.equal(grid.pointerEvents, "none");
    await page.screenshot({ path: path.join(dirs.backgrounds, "01-canvas-grid-pointer-illumination-obsidian.png") });

    await page.locator('[data-testid="background-dotted"]').click();
    await page.mouse.move(bgPoint.x + 120, bgPoint.y - 40);
    await page.waitForTimeout(420);
    const dotted = await page.evaluate(() => {
      const bg = document.querySelector('[data-testid="playground-background"]');
      return {
        variant: bg?.getAttribute("data-variant"),
        active: bg?.getAttribute("data-pointer-active"),
        stored: localStorage.getItem("symposium.playground.background.v1"),
        pressed: document.querySelector('[data-testid="background-dotted"]')?.getAttribute("aria-pressed"),
      };
    });
    assert.equal(dotted.variant, "dotted");
    assert.equal(dotted.stored, "dotted");
    assert.equal(dotted.pressed, "true");
    await page.screenshot({ path: path.join(dirs.backgrounds, "02-canvas-dotted-pointer-illumination-obsidian.png") });

    // Reload keeps the Dotted preference and applies it in every Playground view.
    await page.reload({ waitUntil: "networkidle" });
    await harness.waitForGraph(page);
    await page.waitForTimeout(450);
    const views = [
      ["Canvas", "canvas"],
      ["Web", "web"],
      ["Focus", "focus"],
      ["Cluster", "cluster"],
      ["Sphere", "sphere"],
    ];
    const viewEvidence = [];
    for (const [label, key] of views) {
      await harness.switchView(page, label);
      await page.waitForTimeout(750);
      const state = await page.evaluate(() => {
        const bg = document.querySelector('[data-testid="playground-background"]');
        const surface = document.querySelector('[data-testid="playground-surface"]');
        return { variant: bg?.getAttribute("data-variant"), view: surface?.getAttribute("data-view") };
      });
      assert.equal(state.variant, "dotted", `${label} keeps the shared Dotted background`);
      viewEvidence.push(`${label}:${state.variant}`);
      if (label !== "Canvas") {
        await page.screenshot({ path: path.join(dirs.backgrounds, `03-${key}-dotted-obsidian.png`) });
      }
    }
    // Grid across views (Web, Focus, Cluster, Sphere).
    await page.locator('[data-testid="background-grid"]').click();
    await page.waitForTimeout(350);
    const gridEvidence = [];
    for (const [label, key] of views) {
      await harness.switchView(page, label);
      await page.waitForTimeout(700);
      await page.mouse.move(720, 470);
      await page.waitForTimeout(250);
      const state = await page.evaluate(() => ({
        variant: document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-variant"),
        active: document.querySelector('[data-testid="playground-background"]')?.getAttribute("data-pointer-active"),
      }));
      assert.equal(state.variant, "grid", `${label} keeps the shared Grid background`);
      gridEvidence.push(`${label}:${state.variant}`);
      if (label === "Web" || label === "Focus" || label === "Cluster" || label === "Sphere") {
        await page.screenshot({ path: path.join(dirs.backgrounds, `04-${key}-grid-obsidian.png`) });
      }
    }
    report.backgrounds.push(
      "01-canvas-grid-pointer-illumination-obsidian.png",
      "02-canvas-dotted-pointer-illumination-obsidian.png",
      "03-web-dotted-obsidian.png",
      "03-focus-dotted-obsidian.png",
      "03-cluster-dotted-obsidian.png",
      "03-sphere-dotted-obsidian.png",
      "04-web-grid-obsidian.png",
      "04-focus-grid-obsidian.png",
      "04-cluster-grid-obsidian.png",
      "04-sphere-grid-obsidian.png",
    );
    report.checks.push(`Backgrounds: pointer illumination active (${grid.px},${grid.py}); Grid/Dotted persist across reload and all five views — dotted [${viewEvidence.join(", ")}]; grid [${gridEvidence.join(", ")}]`);
    await context.close();
  }

  /* ------------------------------------------------------------------ */
  /* C. Global full-surface button interactions + Ember accent          */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await newPage("evidence-interactions");
    await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { level: 1, name: /^Welcome back/ }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(550);

    const controls = [
      [page.getByRole("link", { name: /Explore the Playground/ }), "01-home-primary-hover-obsidian.png"],
      [page.getByRole("button", { name: /Capture a Self-Observation/ }), "02-home-outline-reference-hover-obsidian.png"],
      [page.getByRole("button", { name: /Create an Observation/ }).first(), "03-home-secondary-hover-obsidian.png"],
      [page.getByRole("link", { name: /Replay intro/ }), "04-home-ghost-hover-obsidian.png"],
    ];
    const interactionChecks = [];
    for (const [locator, file] of controls) {
      const first = locator.first();
      const box = await hoverLocator(page, first);
      const state = await first.evaluate((el) => ({
        beforeOpacity: getComputedStyle(el, "::before").opacity,
        afterOpacity: getComputedStyle(el, "::after").opacity,
        border: getComputedStyle(el).borderTopColor,
        shadow: getComputedStyle(el).boxShadow !== "none",
        pointerX: el.style.getPropertyValue("--pointer-x"),
      }));
      assert.equal(state.beforeOpacity, "1", `${file}: full-surface accent wash visible on hover`);
      assert.ok(state.pointerX, `${file}: pointer-responsive internal highlight active`);
      interactionChecks.push({ file, ...state });
      await shotClip(page, box, path.join(dirs.interactions, file), 30);
    }

    // Selected theme card (full-perimeter accent emphasis).
    const themeCard = page.getByRole("button", { name: "Obsidian theme" }).first();
    await hoverLocator(page, themeCard);
    await page.screenshot({
      path: path.join(dirs.interactions, "05-theme-card-selected-hover-obsidian.png"),
      clip: { x: 0, y: 760, width: 310, height: 210 },
    });

    // Ember stronger orange: buttons and Playground controls.
    await setTheme(page, "ember", "Ember");
    const emberAccent = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim());
    assert.equal(emberAccent.toLowerCase(), "#ff681c");
    const emberOutline = page.getByRole("button", { name: /Capture a Self-Observation/ });
    const emberOutlineBox = await hoverLocator(page, emberOutline);
    const emberOutlineState = await emberOutline.evaluate((el) => ({
      border: getComputedStyle(el).borderTopColor,
      beforeOpacity: getComputedStyle(el, "::before").opacity,
    }));
    assert.ok(isEmberTint(emberOutlineState.border), `Ember outline hover border is orange: ${emberOutlineState.border}`);
    await shotClip(page, emberOutlineBox, path.join(dirs.interactions, "06-ember-outline-hover.png"), 30);
    const emberPrimary = page.getByRole("link", { name: /Explore the Playground/ });
    const emberPrimaryBox = await hoverLocator(page, emberPrimary);
    await shotClip(page, emberPrimaryBox, path.join(dirs.interactions, "07-ember-primary-hover.png"), 30);

    await harness.gotoPlayground(page);
    await page.waitForTimeout(600);
    // Sidebar hover.
    const sidebarNav = page.locator('nav[aria-label="Primary navigation"] a').nth(4);
    const navBox = await sidebarNav.boundingBox();
    await page.mouse.move(navBox.x + navBox.width * 0.5, navBox.y + navBox.height * 0.5);
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(dirs.interactions, "08-sidebar-hover-ember.png"), clip: { x: 0, y: 0, width: 310, height: 520 } });
    // Playground toolbar hover.
    const toolbar = page.locator('[data-testid="quick-capture-button"]');
    const toolbarBox = await hoverLocator(page, toolbar);
    const toolbarState = await toolbar.evaluate((el) => ({
      beforeOpacity: getComputedStyle(el, "::before").opacity,
      border: getComputedStyle(el).borderTopColor,
    }));
    assert.equal(toolbarState.beforeOpacity, "1");
    assert.ok(isEmberTint(toolbarState.border), `Ember toolbar hover border is orange: ${toolbarState.border}`);
    await shotClip(page, toolbarBox, path.join(dirs.interactions, "09-playground-toolbar-hover-ember.png"), 26);
    // View tab hover.
    const webTab = page.locator('[aria-label="Graph view"]').getByRole("button", { name: "Web", exact: true });
    const tabBox = await hoverLocator(page, webTab);
    await shotClip(page, tabBox, path.join(dirs.interactions, "10-view-tab-hover-ember.png"), 20);
    // Playground selected background control hover.
    await page.locator('[data-testid="background-dotted"]').click();
    const dottedButton = page.getByRole("button", { name: "Dotted background" });
    await dottedButton.hover();
    await page.waitForTimeout(320);
    const pressed = await dottedButton.evaluate((el) => ({
      pressed: el.getAttribute("aria-pressed"),
      border: getComputedStyle(el).borderTopColor,
      beforeOpacity: getComputedStyle(el, "::before").opacity,
    }));
    assert.equal(pressed.pressed, "true");
    assert.ok(isEmberTint(pressed.border), `Ember selected control border is orange: ${pressed.border}`);
    const dottedBox = await dottedButton.boundingBox();
    await shotClip(page, dottedBox, path.join(dirs.interactions, "11-selected-control-hover-ember.png"), 22);
    // Ember Web selected / hover spheres.
    await harness.switchView(page, "Web");
    await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
    await page.waitForFunction(() => document.querySelectorAll("[data-web-node-id]").length > 0);
    await page.waitForTimeout(650);
    const emberTarget = await pickWebNode(page);
    assert.ok(emberTarget);
    await page.mouse.move(emberTarget.x, emberTarget.y);
    await page.waitForTimeout(360);
    await page.screenshot({ path: path.join(dirs.interactions, "12-ember-web-hover-orange-sphere.png") });
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(dirs.interactions, "13-ember-web-selected-orange.png") });
    report.interactions.push(...interactionChecks.map((item) => item.file), "05-theme-card-selected-hover-obsidian.png", "06-ember-outline-hover.png", "07-ember-primary-hover.png", "08-sidebar-hover-ember.png", "09-playground-toolbar-hover-ember.png", "10-view-tab-hover-ember.png", "11-selected-control-hover-ember.png", "12-ember-web-hover-orange-sphere.png", "13-ember-web-selected-orange.png");
    report.checks.push(`Buttons: primary/secondary/outline/ghost all show full-surface ::before illumination (opacity 1) + pointer highlights; Ember accent ${emberAccent} on borders/selected controls/Web sphere paths`);
    await context.close();
  }

  /* ------------------------------------------------------------------ */
  /* D. All nine themes: Web hover + selected + button hover            */
  /* ------------------------------------------------------------------ */
  {
    const { context, page } = await newPage("evidence-themes");
    await harness.gotoPlayground(page);
    for (const [value, label] of THEMES) {
      await setTheme(page, value, label);
      const currentView = await page.locator('[data-testid="playground-canvas"]').getAttribute("data-view");
      if (currentView !== "web") {
        await harness.switchView(page, "Web");
        await page.locator('[data-testid="web-graph-surface"]').waitFor({ timeout: 20_000 });
        await page.waitForFunction(() => document.querySelectorAll("[data-web-node-id]").length > 0);
        await page.waitForTimeout(650);
      }
      const target = await pickWebNode(page);
      assert.ok(target, `${label}: web node available`);
      await page.mouse.move(target.x - 70, target.y - 50);
      await page.waitForTimeout(110);
      await page.mouse.move(target.x, target.y);
      await page.waitForTimeout(360);
      const palette = await page.evaluate(() => {
        const computed = getComputedStyle(document.documentElement);
        return {
          theme: document.documentElement.dataset.theme,
          litMid: computed.getPropertyValue("--web-sphere-lit-mid").trim().toLowerCase(),
          halo: computed.getPropertyValue("--web-sphere-halo").trim().toLowerCase(),
          selected: computed.getPropertyValue("--web-node-selected").trim().toLowerCase(),
        };
      });
      assert.equal(palette.theme, value);
      await page.screenshot({ path: path.join(dirs.themes, `01-${value}-web-hover.png`) });
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(dirs.themes, `02-${value}-web-selected.png`) });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      report.themes.push({ value, palette });
    }
    report.checks.push(`All nine themes captured with hover + selected Web states: ${report.themes.map((t) => `${t.value}(${t.palette.litMid}/${t.palette.selected})`).join(", ")}`);
    await context.close();
  }

  /* ------------------------------------------------------------------ */
  /* E. Console cleanliness                                              */
  /* ------------------------------------------------------------------ */
  assert.deepEqual(harness.consoleErrors, [], "No console errors while capturing refinement evidence");
  fs.writeFileSync(path.join(evidenceRoot, "evidence-manifest.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ captured: { web: report.web.length, backgrounds: report.backgrounds.length, interactions: report.interactions.length, themes: report.themes.length }, checks: report.checks }, null, 2));
  console.log("Evidence capture completed.");
} finally {
  await browser.close();
}
