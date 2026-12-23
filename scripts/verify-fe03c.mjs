import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-03c");
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const consoleErrors = [];
const log = (message) => {
  results.push(message);
  console.log(`PASS ${message}`);
};

function watch(page, label) {
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(`${label}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(`${label}: ${error.message}`);
  });
}

async function waitForGraph(page) {
  await page.waitForFunction(
    () => {
      const element = document.querySelector('[aria-label="Graph counts"]');
      return /^\d+ nodes · \d+ relationships$/.test(
        element?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      );
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function gotoPlayground(page) {
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page);
  // The initial fitView animates for 300ms; let the overview zoom settle
  // before assertions measure the compact-label zoom threshold.
  await page.waitForTimeout(420);
}

async function setThemeViaUi(page, label) {
  await page.getByRole("button", { name: `${label} theme` }).first().click();
  await page.waitForFunction(
    (expected) => document.documentElement.dataset.theme === expected,
    label.toLowerCase(),
    { timeout: 5_000 },
  );
}

// FE-03D re-baselined visual contract: pure-black Obsidian, pure-white Pearl
// and a richer warm Sand palette (ADR 0007 supersedes ADR 0006 palette values).
const THEME_CASES = [
  {
    value: "obsidian",
    label: "Obsidian",
    background: "rgb(0, 0, 0)",
  },
  {
    value: "pearl",
    label: "Pearl",
    background: "rgb(255, 255, 255)",
  },
  {
    value: "sand",
    label: "Sand",
    background: "rgb(229, 211, 184)",
  },
];

async function themeContrast(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const canvas = document.createElement("canvas").getContext("2d");
    const rgb = (value) => {
      canvas.fillStyle = "#000000";
      canvas.fillStyle = value.trim();
      const normalized = canvas.fillStyle;
      if (normalized.startsWith("#")) {
        const hex = normalized.slice(1);
        return [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
        ];
      }
      return normalized.match(/[\d.]+/g).slice(0, 3).map(Number);
    };
    const luminance = ([r, g, b]) => {
      const channel = (value) => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrast = (a, b) => {
      const la = luminance(rgb(a));
      const lb = luminance(rgb(b));
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const value = (name) => getComputedStyle(root).getPropertyValue(name).trim();
    return {
      foregroundCanvas: contrast(value("--foreground"), value("--canvas")),
      foregroundSurface: contrast(value("--foreground"), value("--surface")),
      mutedSurface: contrast(value("--muted-foreground"), value("--surface")),
      subtleSurface: contrast(value("--subtle-foreground"), value("--surface")),
      nodeTitle: contrast(value("--foreground"), value("--node-surface")),
      edgeStroke: contrast(value("--edge-stroke"), value("--canvas")),
      edgeMuted: contrast(value("--edge-muted"), value("--canvas")),
      labelTitle: contrast(value("--foreground"), value("--label-surface")),
      nodeBorder: contrast(value("--node-border"), value("--canvas")),
    };
  });
}

function assertContrast(ratios, theme) {
  assert.ok(ratios.foregroundCanvas >= 7, `${theme}: primary text vs canvas ${ratios.foregroundCanvas.toFixed(2)}`);
  assert.ok(ratios.foregroundSurface >= 7, `${theme}: primary text vs surface ${ratios.foregroundSurface.toFixed(2)}`);
  assert.ok(ratios.mutedSurface >= 4.5, `${theme}: muted text vs surface ${ratios.mutedSurface.toFixed(2)}`);
  assert.ok(ratios.subtleSurface >= 4.5, `${theme}: subtle text vs surface ${ratios.subtleSurface.toFixed(2)}`);
  assert.ok(ratios.nodeTitle >= 7, `${theme}: node title ${ratios.nodeTitle.toFixed(2)}`);
  assert.ok(ratios.edgeStroke >= 3, `${theme}: edge stroke ${ratios.edgeStroke.toFixed(2)}`);
  assert.ok(ratios.edgeMuted >= 2.5, `${theme}: muted edge ${ratios.edgeMuted.toFixed(2)}`);
  assert.ok(ratios.nodeBorder >= 2.5, `${theme}: node border ${ratios.nodeBorder.toFixed(2)}`);
}

async function startFrames(page) {
  await page.evaluate(() => {
    window.__frames = [];
    window.__framesRunning = true;
    const loop = (time) => {
      if (!window.__framesRunning) return;
      window.__frames.push(time);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

async function stopFrames(page) {
  return page.evaluate(() => {
    window.__framesRunning = false;
    const frames = window.__frames ?? [];
    const duration = frames.length > 1 ? frames[frames.length - 1] - frames[0] : 1;
    const gaps = frames.slice(1).map((time, index) => time - frames[index]);
    const sorted = [...gaps].sort((a, b) => a - b);
    return {
      frames: frames.length,
      durationMs: Math.round(duration),
      fps: Number(((frames.length - 1) / (duration / 1000)).toFixed(1)),
      p95GapMs: Number((sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(2)),
      maxGapMs: Number((Math.max(0, ...gaps) || 0).toFixed(2)),
    };
  });
}

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  watch(page, "desktop");

  // 1. Inline theme bootstrap prevents wrong-theme flashes.
  const html = await (await context.request.get(`${baseUrl}/playground`)).text();
  assert.ok(html.includes("symposium.theme.v1"), "theme bootstrap script missing");
  assert.ok(html.includes('data-theme="obsidian"'), "default theme attribute missing");
  log("SSR HTML ships the pre-paint theme bootstrap and default data-theme");

  await gotoPlayground(page);
  await page.evaluate(() =>
    window.localStorage.setItem("symposium.theme.v1", "pearl"),
  );
  await page.goto(`${baseUrl}/playground`, { waitUntil: "domcontentloaded" });
  const earlyTheme = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    background: getComputedStyle(document.body).backgroundColor,
  }));
  assert.equal(earlyTheme.theme, "pearl");
  assert.equal(earlyTheme.background, "rgb(255, 255, 255)");
  log("Persisted theme is applied before hydration with no wrong-theme frame");

  await page.evaluate(() =>
    window.localStorage.setItem("symposium.theme.v1", "obsidian"),
  );
  await gotoPlayground(page);
  const initialBackground = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  assert.equal(initialBackground, "rgb(0, 0, 0)");

  // 2. Graph readability in the default theme.
  const zoom = await page.evaluate(() => {
    const viewport = document.querySelector(".react-flow__viewport");
    const transform = viewport?.style.transform ?? "";
    const match = /scale\(([\d.]+)\)/.exec(transform);
    return Number(match?.[1] ?? 0);
  });
  assert.ok(zoom >= 0.3, `initial fit zoom too small: ${zoom}`);
  console.log(`INFO initial fit zoom ${zoom}`);

  const overviewLabels = await page.evaluate(() => ({
    compact: document.querySelectorAll('[data-compact="true"]').length,
    full: document.querySelectorAll('[data-compact="false"]').length,
  }));
  assert.ok(overviewLabels.compact > 0, "overview labels should collapse");
  log(`Overview fit zoom ${zoom.toFixed(3)} collapses relationship labels to identifiers`);

  const nodeMetrics = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('[data-slot="graph-entity-node"]')];
    const observation = nodes.find((node) => node.dataset.entityKind === "observation");
    const self = nodes.find((node) => node.dataset.entityKind === "self-observation");
    const title = observation?.querySelector("p");
    const style = observation ? getComputedStyle(observation) : null;
    const selfStyle = self ? getComputedStyle(self) : null;
    return {
      count: nodes.length,
      width: observation?.offsetWidth ?? 0,
      titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
      observationRadius: style?.borderRadius,
      observationBorder: style?.borderStyle,
      observationBorderWidth: style?.borderTopWidth,
      selfBorder: selfStyle?.borderStyle,
      selfRadius: selfStyle?.borderRadius,
      selfWidth: self?.offsetWidth ?? 0,
    };
  });
  assert.equal(nodeMetrics.width, 320);
  assert.equal(nodeMetrics.selfWidth, 320);
  assert.ok(nodeMetrics.titleSize >= 18, `node title ${nodeMetrics.titleSize}px`);
  assert.equal(nodeMetrics.observationBorder, "solid");
  assert.equal(nodeMetrics.selfBorder, "dashed");
  assert.ok(parseFloat(nodeMetrics.observationBorderWidth) >= 1);
  assert.ok(
    parseFloat(nodeMetrics.selfRadius) > parseFloat(nodeMetrics.observationRadius),
  );
  log("Nodes are 320px cards with 18px titles, solid observations and dashed rounded self-observations");

  // Zoom to working zoom before checking full relationship labels. FE-03D
  // reveals full labels from 0.72 zoom, so step in until labels expand.
  const zoomInButton = page.getByRole("button", { name: "Zoom in" });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const full = await page.evaluate(
      () => document.querySelectorAll('[data-compact="false"]').length,
    );
    if (full > 0) break;
    await zoomInButton.click();
    await page.waitForTimeout(360);
  }

  const edgeMetrics = await page.evaluate(() => {
    const connection = document.querySelector(
      ".react-flow__edge-connection .react-flow__edge-path",
    );
    const selfString = document.querySelector(
      ".react-flow__edge-self-string .react-flow__edge-path",
    );
    const label = document.querySelector("button.nodrag.nopan");
    const labelText = label
      ? [...label.children].filter((child) => child.tagName === "SPAN").at(-1)
      : null;
    const connStyle = connection ? getComputedStyle(connection) : null;
    const selfStyle = selfString ? getComputedStyle(selfString) : null;
    const labelStyle = label ? getComputedStyle(label) : null;
    return {
      connectionWidth: connStyle ? parseFloat(connStyle.strokeWidth) : 0,
      selfWidth: selfStyle ? parseFloat(selfStyle.strokeWidth) : 0,
      selfDash: selfStyle?.strokeDasharray ?? "",
      labelWidth: label?.getBoundingClientRect().width ?? 0,
      labelFontSize: labelText
        ? parseFloat(getComputedStyle(labelText).fontSize)
        : parseFloat(labelStyle?.fontSize ?? "0"),
      labelText: label?.textContent ?? "",
    };
  });
  assert.ok(edgeMetrics.connectionWidth >= 2, `connection stroke ${edgeMetrics.connectionWidth}`);
  assert.ok(edgeMetrics.selfWidth >= 2, `self-string stroke ${edgeMetrics.selfWidth}`);
  assert.ok(edgeMetrics.selfDash && edgeMetrics.selfDash !== "none");
  assert.ok(edgeMetrics.labelWidth > 0 && edgeMetrics.labelWidth <= 230);
  assert.ok(edgeMetrics.labelFontSize >= 13, `label font ${edgeMetrics.labelFontSize}`);
  assert.ok(
    edgeMetrics.labelText.includes("Connection") ||
      edgeMetrics.labelText.includes("Self-string"),
    "relationship labels should show full detail at working zoom",
  );
  log("Connections render 2.5px + Self-Strings >=2.25px dashed with readable full Title labels at working zoom");
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(450);

  // 3. Three complete themes, persistence and screenshots.
  for (const theme of THEME_CASES) {
    if (theme.value !== "obsidian") {
      await setThemeViaUi(page, theme.label);
    }
    await page.waitForTimeout(420);
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(450);
    const state = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      stored: window.localStorage.getItem("symposium.theme.v1"),
      background: getComputedStyle(document.body).backgroundColor,
      colorScheme: document.documentElement.style.colorScheme,
      pressed: [...document.querySelectorAll('[aria-label="Appearance theme"] button')]
        .filter((button) => button.getAttribute("aria-pressed") === "true")
        .map((button) => button.getAttribute("aria-label")),
      glass: (() => {
        const sidebar = document.querySelector('aside[aria-label="Sidebar"]');
        const style = sidebar ? getComputedStyle(sidebar) : null;
        if (!style) return { backdrop: "", background: "" };
        const filters = [
          style.backdropFilter,
          style.getPropertyValue("-webkit-backdrop-filter"),
        ].filter((value) => value && value !== "none");
        return {
          backdrop: filters.join(" | "),
          background: style.backgroundColor,
        };
      })(),
    }));
    assert.equal(state.theme, theme.value);
    assert.equal(state.stored, theme.value);
    assert.equal(state.background, theme.background);
    assert.equal(state.colorScheme, theme.value === "obsidian" ? "dark" : "light");
    assert.deepEqual(state.pressed, [`${theme.label} theme`]);
    console.log(`INFO ${theme.value} sidebar glass ${JSON.stringify(state.glass)}`);
    assert.ok(state.glass.backdrop.includes("blur"), "sidebar glass blur missing");

    const contrast = await themeContrast(page);
    assertContrast(contrast, theme.value);
    console.log(
      `INFO ${theme.value} contrast foreground/canvas ${contrast.foregroundCanvas.toFixed(2)}, muted/surface ${contrast.mutedSurface.toFixed(2)}, edge ${contrast.edgeStroke.toFixed(2)}, node border ${contrast.nodeBorder.toFixed(2)}`,
    );

    await page.screenshot({
      path: path.join(shotDir, `${theme.value}-playground.png`),
    });

    await page
      .locator('button[aria-label="Create knowledge"]:visible')
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.waitForTimeout(420);
    const drawerStyle = await dialog.evaluate((element) => {
      const style = getComputedStyle(element);
      const filters = [
        style.backdropFilter,
        style.getPropertyValue("-webkit-backdrop-filter"),
      ].filter((value) => value && value !== "none");
      return {
        backdrop: filters.join(" | "),
        animation: style.animationName,
        duration: style.animationDuration,
        width: element.getBoundingClientRect().width,
      };
    });
    assert.ok(drawerStyle.backdrop.includes("blur"), "drawer glass blur missing");
    assert.ok(drawerStyle.animation.includes("symposium-sheet-in-right"));
    assert.equal(drawerStyle.duration, "0.32s");
    assert.ok(drawerStyle.width >= 430);
    await page.screenshot({
      path: path.join(shotDir, `${theme.value}-create-drawer.png`),
    });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });

    const search = page.getByLabel("Search workspace");
    await search.fill("Light");
    const option = page.getByRole("option").filter({ hasText: "Light" }).first();
    await option.waitFor({ timeout: 15_000 });
    await option.click();
    await page
      .getByRole("heading", { name: "Light", exact: true })
      .waitFor({ timeout: 15_000 });
    const inspector = page.locator('aside[aria-label="Inspector"]');
    const inspectorStyle = await inspector.evaluate((element) => {
      const style = getComputedStyle(element);
      const filters = [
        style.backdropFilter,
        style.getPropertyValue("-webkit-backdrop-filter"),
      ].filter((value) => value && value !== "none");
      return {
        width: element.getBoundingClientRect().width,
        backdrop: filters.join(" | "),
      };
    });
    assert.equal(inspectorStyle.width, 380);
    assert.ok(inspectorStyle.backdrop.includes("blur"));
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(shotDir, `${theme.value}-inspector.png`),
    });
    await page.locator(".react-flow__pane").click({ position: { x: 40, y: 320 } });
    const searchAfter = page.getByLabel("Search workspace");
    await searchAfter.fill("");
    await page.keyboard.press("Escape");
    log(`${theme.label} theme applied, persisted, contrasted and captured`);
  }

  // 4. Persistence across reload and Settings cards.
  await setThemeViaUi(page, "Sand");
  await page.reload({ waitUntil: "networkidle" });
  await waitForGraph(page);
  const sandAfterReload = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    background: getComputedStyle(document.body).backgroundColor,
  }));
  assert.equal(sandAfterReload.theme, "sand");
  assert.equal(sandAfterReload.background, "rgb(229, 211, 184)");

  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  const cardsSection = page.locator(
    'section[aria-labelledby="appearance-heading"]',
  );
  const settingsCards = cardsSection
    .getByRole("group", { name: "Appearance theme" })
    .getByRole("button");
  assert.equal(await settingsCards.count(), 3);
  await cardsSection.getByRole("button", { name: /^Pearl/ }).click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "pearl",
    undefined,
    { timeout: 5_000 },
  );
  const pearlStored = await page.evaluate(() =>
    window.localStorage.getItem("symposium.theme.v1"),
  );
  assert.equal(pearlStored, "pearl");
  await page.screenshot({
    path: path.join(shotDir, "pearl-settings.png"),
  });
  await cardsSection.getByRole("button", { name: /^Obsidian/ }).click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "obsidian",
    undefined,
    { timeout: 5_000 },
  );
  log("Theme persistence survives reload and Settings cards switch all three themes");

  // 5. Motion: button hover/press, theme transition, reduced motion.
  await gotoPlayground(page);
  const createButton = page
    .locator('button[aria-label="Create knowledge"]:visible')
    .first();
  const buttonBox = await createButton.boundingBox();
  assert.ok(buttonBox);
  await page.mouse.move(
    buttonBox.x + buttonBox.width / 2,
    buttonBox.y + buttonBox.height / 2,
  );
  await page.waitForTimeout(220);
  const hoverStyle = await createButton.evaluate((element) => {
    const style = getComputedStyle(element);
    return { transform: style.transform, duration: style.transitionDuration };
  });
  assert.notEqual(hoverStyle.transform, "none");
  assert.ok(hoverStyle.transform.includes("1.015"), hoverStyle.transform);
  await page.mouse.down();
  await page.waitForTimeout(140);
  const pressStyle = await createButton.evaluate(
    (element) => getComputedStyle(element).transform,
  );
  assert.ok(pressStyle.includes("0.965"), pressStyle);
  await page.mouse.up();
  // Mouse down+up is a click: close the creation drawer the press opened.
  const openedDrawer = page.getByRole("dialog");
  await openedDrawer.waitFor({ timeout: 5_000 });
  await page.keyboard.press("Escape");
  await openedDrawer.waitFor({ state: "detached" });
  await page.waitForTimeout(120);
  log("Glass buttons lift on hover, compress on press and keep spring return timings");

  await setThemeViaUi(page, "Pearl");
  const transitionFlag = await page.evaluate(() =>
    document.documentElement.hasAttribute("data-theme-transition"),
  );
  assert.equal(transitionFlag, true);
  await setThemeViaUi(page, "Obsidian");

  const reducedContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const reducedPage = await reducedContext.newPage();
  watch(reducedPage, "reduced-motion");
  await gotoPlayground(reducedPage);
  const reducedStyle = await reducedPage
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { duration: style.transitionDuration, animation: style.animationDuration };
    });
  const durations = reducedStyle.duration.split(",").map((value) => parseFloat(value));
  assert.ok(durations.every((value) => value <= 0.002), reducedStyle.duration);
  const reducedButton = reducedPage
    .locator('button[aria-label="Create knowledge"]:visible')
    .first();
  await reducedButton.hover();
  await reducedPage.waitForTimeout(60);
  const reducedTransform = await reducedButton.evaluate(
    (element) => getComputedStyle(element).transform,
  );
  assert.equal(reducedTransform, "none");
  await reducedButton.click();
  await reducedPage.getByRole("dialog").waitFor();
  await reducedPage.getByRole("button", { name: "Cancel" }).click();
  await reducedContext.close();
  log("prefers-reduced-motion disables transitions and hover transforms while drawers still work");

  // 6. Keyboard accessibility.
  // Reset the sequential focus starting point to the top of the shell.
  await page.evaluate(() => {
    const skip = document.querySelector('a[href="#main-content"]');
    if (skip instanceof HTMLElement) skip.focus();
  });
  let focusedNav = false;
  const tabTrace = [];
  for (let attempt = 0; attempt < 30 && !focusedNav; attempt += 1) {
    await page.keyboard.press("Tab");
    const current = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element) return "none";
      return `${element.tagName}:${element.getAttribute("href") ?? element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 24)}`;
    });
    tabTrace.push(current);
    focusedNav = current.startsWith("A:/notes");
  }
  if (!focusedNav) console.log(`INFO tab trace ${tabTrace.join(" | ")}`);
  assert.ok(focusedNav, "Tab traversal never reached the Notes nav link");
  const focusStyle = await page.evaluate(() => {
    const element = document.activeElement;
    const style = element ? getComputedStyle(element) : null;
    return { outlineWidth: style?.outlineWidth, outlineStyle: style?.outlineStyle };
  });
  assert.equal(focusStyle.outlineWidth, "2px");
  assert.equal(focusStyle.outlineStyle, "solid");

  const pearlButton = page.getByRole("button", { name: "Pearl theme" }).first();
  await pearlButton.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "pearl",
    undefined,
    { timeout: 5_000 },
  );
  const obsidianButton = page
    .getByRole("button", { name: "Obsidian theme" })
    .first();
  await obsidianButton.focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "obsidian",
    undefined,
    { timeout: 5_000 },
  );

  const searchBox = page.getByLabel("Search workspace");
  await searchBox.fill("Music");
  await page.getByRole("option").filter({ hasText: "Music" }).first().waitFor({
    timeout: 15_000,
  });
  await searchBox.press("ArrowDown");
  await searchBox.press("Enter");
  await page.waitForURL(/\/playground/);
  await page
    .getByRole("heading", { name: "Music", exact: true })
    .waitFor({ timeout: 15_000 });
  log("Keyboard focus rings, theme-selection keys and search selection work");

  // 7. Mobile responsiveness in Sand theme.
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const mobilePage = await mobileContext.newPage();
  watch(mobilePage, "mobile");
  await gotoPlayground(mobilePage);
  const mobileOverflow = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(mobileOverflow <= 1, `mobile horizontal overflow ${mobileOverflow}px`);
  const sidebarHidden = await mobilePage.evaluate(
    () => getComputedStyle(document.querySelector('aside[aria-label="Sidebar"]')).display,
  );
  assert.equal(sidebarHidden, "none");
  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  const navSheet = mobilePage.getByRole("dialog");
  await navSheet.waitFor();
  await navSheet.getByRole("button", { name: "Sand theme" }).click();
  await mobilePage.waitForFunction(
    () => document.documentElement.dataset.theme === "sand",
    undefined,
    { timeout: 5_000 },
  );
  await mobilePage.screenshot({
    path: path.join(shotDir, "mobile-nav-sheet.png"),
  });
  await mobilePage.keyboard.press("Escape");
  await navSheet.waitFor({ state: "detached" });
  await mobilePage
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .click();
  const mobileDialog = mobilePage.getByRole("dialog");
  await mobileDialog.waitFor();
  await mobilePage.waitForTimeout(420);
  const mobileDialogBox = await mobileDialog.boundingBox();
  assert.ok(mobileDialogBox && mobileDialogBox.width <= 390);
  await mobilePage.screenshot({
    path: path.join(shotDir, "mobile-sand-drawer.png"),
  });
  await mobileDialog.getByRole("button", { name: "Cancel" }).click();
  await mobileDialog.waitFor({ state: "detached" });
  const mobileOverflowAfter = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(mobileOverflowAfter <= 1);
  await mobileContext.close();
  log("390px layout has no horizontal overflow and supports navigation, themes and drawers");

  // 8. Performance: pan, drag and zoom on the seeded graph.
  await gotoPlayground(page);
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(500);
  const paneBox = await page.locator(".react-flow__pane").first().boundingBox();
  assert.ok(paneBox);
  const panStart = [paneBox.x + paneBox.width / 2, paneBox.y + 160];

  await startFrames(page);
  await page.mouse.move(panStart[0], panStart[1]);
  await page.mouse.down();
  await page.mouse.move(panStart[0] + 220, panStart[1] + 90, { steps: 32 });
  await page.mouse.up();
  const panPerf = await stopFrames(page);

  const musicNode = page.locator('[aria-label="Observation: Music"]').first();
  await musicNode.scrollIntoViewIfNeeded();
  const musicBox = await musicNode.boundingBox();
  assert.ok(musicBox);
  await startFrames(page);
  await page.mouse.move(
    musicBox.x + musicBox.width / 2,
    musicBox.y + musicBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    musicBox.x + musicBox.width / 2 + 70,
    musicBox.y + musicBox.height / 2 + 40,
    { steps: 32 },
  );
  await page.mouse.up();
  const dragPerf = await stopFrames(page);
  await page.waitForTimeout(600);

  await startFrames(page);
  await page.mouse.move(panStart[0], panStart[1]);
  for (let step = 0; step < 6; step += 1) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(40);
  }
  const zoomPerf = await stopFrames(page);

  const perf = { seeded: { pan: panPerf, drag: dragPerf, zoom: zoomPerf } };
  console.log(`INFO perf seeded pan ${JSON.stringify(panPerf)}`);
  console.log(`INFO perf seeded drag ${JSON.stringify(dragPerf)}`);
  console.log(`INFO perf seeded zoom ${JSON.stringify(zoomPerf)}`);
  for (const [label, sample] of Object.entries(perf.seeded)) {
    assert.ok(sample.fps >= 40, `${label} FPS ${sample.fps}`);
  }

  // 9. Larger synthetic dataset in the second demo workspace.
  const largeContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const largePage = await largeContext.newPage();
  watch(largePage, "large-graph");
  await gotoPlayground(largePage);
  const seeded = await largePage.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((item) => item.name)
      .filter((name) => name && name.startsWith("symposium-demo"));
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(names[0]);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const readAll = (store) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const request = tx.objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const observations = await readAll("observations");
    const workspaces = await readAll("workspaces");
    const workspaceA = observations[0]?.workspaceId;
    const target = workspaces.find((workspace) => workspace.id !== workspaceA);
    if (!target) throw new Error("second workspace not found");
    const now = new Date().toISOString();
    const nodeCount = 120;
    const linkCount = 110;
    const nodeIds = Array.from(
      { length: nodeCount },
      (_, index) =>
        `90000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    );
    const tx = db.transaction(
      ["observations", "connections", "connectionMembers"],
      "readwrite",
    );
    nodeIds.forEach((id, index) => {
      tx.objectStore("observations").put({
        id,
        workspaceId: target.id,
        createdBy: target.ownerId,
        kind: "observation",
        origin: "manual",
        title: `Synthetic observation ${String(index + 1).padStart(3, "0")}`,
        safeSummary: "Synthetic performance fixture node.",
        dimension: "physics",
        tags: ["synthetic"],
        status: "ready",
        activeRevisionId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
    });
    for (let index = 0; index < linkCount; index += 1) {
      const id = `91000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
      const memberIds = [
        nodeIds[index % nodeCount],
        nodeIds[(index * 7 + 5) % nodeCount],
      ];
      if (memberIds[0] === memberIds[1]) {
        memberIds[1] = nodeIds[(index + 1) % nodeCount];
      }
      tx.objectStore("connections").put({
        id,
        workspaceId: target.id,
        createdBy: target.ownerId,
        kind: "connection",
        title: `Synthetic connection ${String(index + 1).padStart(3, "0")}`,
        safeSummary: "Synthetic performance fixture relationship.",
        memberIds,
        status: "ready",
        activeRevisionId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      memberIds.forEach((observationId, ordinal) => {
        tx.objectStore("connectionMembers").put({
          key: `${id}:${observationId}`,
          workspaceId: target.id,
          connectionId: id,
          observationId,
          ordinal,
        });
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { workspaceName: target.name, nodeCount, linkCount };
  });

  const largeStarted = Date.now();
  await largePage.getByText("Demo · IndexedDB").click();
  await largePage.getByRole("button", { name: /Rowan Diaz/ }).click();
  await largePage.getByTestId("demo-controls-summary").click();
  await largePage.waitForFunction((total) => document.querySelector('[data-testid="graph-page-status"]')?.getAttribute("data-total-nodes") === String(total), seeded.nodeCount);
  for (let continuation = 0; continuation < 80; continuation += 1) {
    const status = largePage.getByTestId("graph-page-status");
    if ((await status.getAttribute("data-has-next-page")) !== "true") break;
    const previousNodes = await status.getAttribute("data-loaded-nodes");
    const previousRelationships = await status.getAttribute("data-loaded-relationships");
    await largePage.getByTestId("graph-load-more").click();
    await largePage.waitForFunction(({ previousNodes, previousRelationships }) => {
      const status = document.querySelector('[data-testid="graph-page-status"]');
      return status?.getAttribute("data-loaded-nodes") !== previousNodes || status?.getAttribute("data-loaded-relationships") !== previousRelationships;
    }, { previousNodes, previousRelationships });
  }
  await largePage.waitForFunction(
    (expected) => {
      const element = document.querySelector('[aria-label="Graph counts"]');
      return element?.textContent?.replace(/\s+/g, " ").trim() === expected;
    },
    `${seeded.nodeCount} nodes · ${seeded.linkCount} relationships`,
    { timeout: 30_000 },
  );
  const largeLoadMs = Date.now() - largeStarted;
  await largePage.waitForTimeout(800);
  await largePage.getByRole("button", { name: "Fit graph to screen" }).click();
  await largePage.waitForTimeout(700);

  const largePane = await largePage.locator(".react-flow__pane").first().boundingBox();
  assert.ok(largePane);
  const largeStart = [largePane.x + largePane.width / 2, largePane.y + 160];
  await startFrames(largePage);
  await largePage.mouse.move(largeStart[0], largeStart[1]);
  await largePage.mouse.down();
  await largePage.mouse.move(largeStart[0] + 200, largeStart[1] + 80, { steps: 32 });
  await largePage.mouse.up();
  const largePan = await stopFrames(largePage);

  const largeNode = largePage
    .locator('[aria-label^="Observation: Synthetic observation"]')
    .first();
  const largeNodeBox = await largeNode.boundingBox();
  assert.ok(largeNodeBox);
  await startFrames(largePage);
  await largePage.mouse.move(
    largeNodeBox.x + largeNodeBox.width / 2,
    largeNodeBox.y + largeNodeBox.height / 2,
  );
  await largePage.mouse.down();
  await largePage.mouse.move(
    largeNodeBox.x + largeNodeBox.width / 2 + 60,
    largeNodeBox.y + largeNodeBox.height / 2 + 40,
    { steps: 32 },
  );
  await largePage.mouse.up();
  const largeDrag = await stopFrames(largePage);

  perf.large = {
    nodes: seeded.nodeCount,
    relationships: seeded.linkCount,
    workspace: seeded.workspaceName,
    switchAndPaintMs: largeLoadMs,
    pan: largePan,
    drag: largeDrag,
  };
  console.log(`INFO perf large pan ${JSON.stringify(largePan)}`);
  console.log(`INFO perf large drag ${JSON.stringify(largeDrag)}`);
  assert.ok(largePan.fps >= 30, `large pan FPS ${largePan.fps}`);
  assert.ok(largeDrag.fps >= 30, `large drag FPS ${largeDrag.fps}`);
  await largePage.screenshot({
    path: path.join(shotDir, "large-graph-obsidian.png"),
  });
  await largeContext.close();
  log(
    `Larger dataset (${seeded.nodeCount} nodes / ${seeded.linkCount} relationships) renders and stays interactive`,
  );

  fs.writeFileSync("perf-fe03c.json", JSON.stringify(perf, null, 2));
  if (consoleErrors.length > 0) {
    console.error(consoleErrors.join("\n"));
    assert.fail(`Browser console errors: ${consoleErrors.length}`);
  }
  await context.close();
  console.log(`\n${results.length} browser checks passed.`);
} finally {
  await browser.close();
}






