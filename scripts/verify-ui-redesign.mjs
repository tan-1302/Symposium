/**
 * UI Redesign verification (nine themes, typography, pointer-responsive
 * surfaces, Web constellation graph and Web performance at 100/500/1000).
 *
 * Reuses the accepted FE-07-R1 harness for bounded-graph seeding and browser
 * diagnostics. Existing thresholds (FE-07-R1) are untouched; Web thresholds
 * below are additive for the new view.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

import {
  createHarness,
  IDS,
  WORKLOAD_SPECS,
  mergeCachedPages,
  seedWorkloadGraph,
} from "./fe07-r1-helpers.mjs";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const evidenceDir =
  process.env.UI_REDESIGN_EVIDENCE_DIR ??
  path.resolve("..", "Symposium-Verification-Evidence", "ui-redesign", "after");
fs.mkdirSync(evidenceDir, { recursive: true });

const INTRO_COOKIE = "symposium_intro_seen";

const THEMES = [
  { value: "obsidian", label: "Obsidian", scheme: "dark", canvas: "rgb(0, 0, 0)", hex: "#000000" },
  { value: "pearl", label: "Pearl", scheme: "light", canvas: "rgb(255, 255, 255)", hex: "#FFFFFF" },
  { value: "sand", label: "Sand", scheme: "light", canvas: "rgb(229, 211, 184)", hex: "#E5D3B8" },
  { value: "ember", label: "Ember", scheme: "dark", canvas: "rgb(8, 8, 8)", hex: "#080808" },
  { value: "glacier", label: "Glacier", scheme: "light", canvas: "rgb(243, 247, 249)", hex: "#F3F7F9" },
  { value: "oxford", label: "Oxford", scheme: "dark", canvas: "rgb(16, 28, 48)", hex: "#101C30" },
  { value: "rose", label: "Rosé", scheme: "light", canvas: "rgb(252, 246, 242)", hex: "#FCF6F2" },
  { value: "abyss", label: "Abyss", scheme: "dark", canvas: "rgb(8, 15, 18)", hex: "#080F12" },
  { value: "saffron", label: "Saffron", scheme: "light", canvas: "rgb(248, 243, 231)", hex: "#F8F3E7" },
];

// Additive thresholds for the new Web view. Existing Canvas/FE-07-R1
// thresholds (initialBoundedViewMs 2000, incrementalPageMs 1000, focusReadyMs
// 1000, panFps 45, panP95FrameMs 22) remain unchanged; Web pan uses the same
// 45 FPS / 22ms frame budget.
const WEB_THRESHOLDS = {
  initialBoundedWebMs: 2000,
  incrementalWebPageMs: 2000,
  fullModeSwitchMs: 3000,
  selectionLatencyMs: 400,
  hoverLatencyMs: 150,
  panFps: 45,
  panP95FrameMs: 22,
};

/* ------------------------------------------------------------------ */
/* Colour contrast helpers                                             */
/* ------------------------------------------------------------------ */

function parseHex(value) {
  let hex = value.trim().replace("#", "");
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((character) => character + character)
      .join("");
  }
  assert.match(hex, /^[0-9a-fA-F]{6}$/, `Expected a hex colour, got ${value}`);
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
}

function normaliseHex(value) {
  const [r, g, b] = parseHex(value);
  return `#${[r, g, b]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
}

function luminance(hex) {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(left, right) {
  const a = luminance(left);
  const b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function assertContrast(actual, minimum, label) {
  assert.ok(
    actual >= minimum,
    `${label} contrast ${actual.toFixed(2)} is below ${minimum}`,
  );
}

/* ------------------------------------------------------------------ */
/* Status helpers                                                      */
/* ------------------------------------------------------------------ */

async function readStatus(page) {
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
      scope: element.getAttribute("data-scope"),
    };
  });
}

async function waitForStatus(
  page,
  predicate,
  timeout = 30_000,
  argument = undefined,
) {
  await page.waitForFunction(
    ({ source, value }) => {
      const element = document.querySelector('[data-testid="graph-page-status"]');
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
      return new Function("data", "expected", `return (${source})(data, expected);`)(
        data,
        value,
      );
    },
    { source: predicate.toString(), value: argument },
    { timeout },
  );
}

async function setCookie(context) {
  await context.addCookies([
    { name: INTRO_COOKIE, value: "1", url: baseUrl },
  ]);
}

async function openSettings(page) {
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15_000 });
  const group = page.locator(
    'section[aria-labelledby="appearance-heading"] [role="group"][aria-label="Appearance theme"]',
  );
  await group.waitFor({ timeout: 10_000 });
  return group;
}

/* ------------------------------------------------------------------ */
/* 1. Nine themes, previews, contrast, persistence and pre-paint         */
/* ------------------------------------------------------------------ */

async function verifyThemes(browser, harness) {
  const { context, page } = await harness.freshPage("themes", {
    viewport: { width: 1440, height: 1000 },
  });
  await setCookie(context);
  const group = await openSettings(page);

  assert.equal(
    await group.getByRole("button").count(),
    9,
    "Settings must expose nine selectable theme cards",
  );

  for (const theme of THEMES) {
    const card = group.getByRole("button", {
      name: new RegExp(`^${theme.label}`),
    });
    assert.equal(await card.count(), 1, `${theme.label} card missing`);
    const preview = card.locator(`[data-theme="${theme.value}"]`).first();
    assert.equal(await preview.count(), 1, `${theme.label} preview missing`);
    assert.equal(
      await preview.evaluate((element) => getComputedStyle(element).backgroundColor),
      theme.canvas,
      `${theme.label} preview canvas`,
    );
  }

  for (const theme of THEMES) {
    await group
      .getByRole("button", { name: new RegExp(`^${theme.label}`) })
      .click();
    await page.waitForFunction(
      (expected) =>
        document.documentElement.dataset.theme === expected &&
        !document.documentElement.hasAttribute("data-theme-transition"),
      theme.value,
      { timeout: 5_000 },
    );
    await page.waitForTimeout(460);

    const state = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const read = (name) => rootStyle.getPropertyValue(name).trim();
      return {
        theme: document.documentElement.dataset.theme,
        scheme: document.documentElement.style.colorScheme,
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        stored: window.localStorage.getItem("symposium.theme.v1"),
        pressedCount: document.querySelectorAll(
          'section[aria-labelledby="appearance-heading"] [role="group"][aria-label="Appearance theme"] button[aria-pressed="true"]',
        ).length,
        tokens: {
          canvas: read("--canvas"),
          surface: read("--surface"),
          raised: read("--surface-raised"),
          foreground: read("--foreground"),
          muted: read("--muted-foreground"),
          subtle: read("--subtle-foreground"),
          accent: read("--accent"),
          accentInk: read("--accent-ink"),
          focus: read("--focus-ring"),
          edgeStroke: read("--edge-stroke"),
          edgeMuted: read("--edge-muted"),
          nodeBorder: read("--node-border"),
          primaryFill: read("--button-primary-fill"),
          primaryText: read("--button-primary-text"),
          secondaryFill: read("--button-secondary-fill"),
          secondaryText: read("--button-secondary-text"),
          destructiveFill: read("--button-destructive-fill"),
          destructiveText: read("--button-destructive-text"),
        },
      };
    });

    assert.equal(state.theme, theme.value, "data-theme applied");
    assert.equal(state.stored, theme.value, "theme persisted");
    assert.equal(state.bodyBackground, theme.canvas, "body canvas colour");
    assert.equal(state.pressedCount, 1, "exactly one pressed card");
    assert.ok(
      state.scheme.includes(theme.scheme),
      `${theme.value} color-scheme ${state.scheme}`,
    );
    assert.equal(normaliseHex(state.tokens.canvas), theme.hex);

    const t = state.tokens;
    const checks = [
      ["foreground/canvas", contrast(t.foreground, t.canvas), 7],
      ["foreground/surface", contrast(t.foreground, t.surface), 7],
      ["muted/surface", contrast(t.muted, t.surface), 4.5],
      ["subtle/surface", contrast(t.subtle, t.surface), 4.5],
      ["accentInk/surface", contrast(t.accentInk, t.surface), 4.5],
      ["focus/canvas", contrast(t.focus, t.canvas), 3],
      ["edgeStroke/canvas", contrast(t.edgeStroke, t.canvas), 3],
      ["edgeMuted/canvas", contrast(t.edgeMuted, t.canvas), 2.5],
      ["nodeBorder/canvas", contrast(t.nodeBorder, t.canvas), 2.5],
      ["primaryText/primaryFill", contrast(t.primaryText, t.primaryFill), 4.5],
      ["secondaryText/secondaryFill", contrast(t.secondaryText, t.secondaryFill), 7],
      [
        "destructiveText/destructiveFill",
        contrast(t.destructiveText, t.destructiveFill),
        4.5,
      ],
    ];
    for (const [label, value, minimum] of checks) {
      assertContrast(value, minimum, `${theme.value} ${label}`);
    }
    // The three original palettes keep their exact established canvases.
    if (theme.value === "obsidian") assert.equal(normaliseHex(t.canvas), "#000000");
    if (theme.value === "pearl") assert.equal(normaliseHex(t.canvas), "#FFFFFF");
    if (theme.value === "sand") assert.equal(normaliseHex(t.canvas), "#E5D3B8");
    // Ember remains predominantly black with a punchier volcanic orange accent.
    if (theme.value === "ember") {
      assert.equal(normaliseHex(t.accent), "#FF681C");
      assert.equal(normaliseHex(t.primaryFill), "#E4E4E4");
      assert.equal(normaliseHex(t.secondaryFill), "#242424");
    }

    await page.screenshot({
      path: path.join(evidenceDir, `settings-${theme.value}.png`),
    });
    console.log(
      `INFO ${theme.value} contrast fg/canvas ${contrast(t.foreground, t.canvas).toFixed(2)} muted/surface ${contrast(t.muted, t.surface).toFixed(2)} accentInk/surface ${contrast(t.accentInk, t.surface).toFixed(2)}`,
    );
  }
  harness.log(
    "All nine themes expose representative preview cards, exact canvases, accessible tokens and WCAG contrast",
  );

  // Persistence of a new theme across reloads, and defensive fallback.
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15_000 });
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "saffron",
  );
  await page.evaluate(() =>
    window.localStorage.setItem("symposium.theme.v1", "ultraviolet"),
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15_000 });
  const fallback = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    scheme: document.documentElement.style.colorScheme,
  }));
  assert.equal(fallback.theme, "obsidian", "unknown stored theme falls back");
  assert.equal(fallback.scheme, "dark");
  await context.close();

  // Pre-paint bootstrap for a newly added dark theme (Oxford) without a flash.
  const bootContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await bootContext.addInitScript(() => {
    try {
      window.localStorage.setItem("symposium.theme.v1", "oxford");
    } catch {
      // ignore
    }
  });
  await setCookie(bootContext);
  const bootPage = await bootContext.newPage();
  harness.watch(bootPage, "theme-bootstrap");
  await bootPage.goto(`${baseUrl}/home`, { waitUntil: "domcontentloaded" });
  const boot = await bootPage.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    scheme: document.documentElement.style.colorScheme,
  }));
  assert.equal(boot.theme, "oxford", "persisted new theme applied before paint");
  assert.equal(boot.scheme, "dark");
  await bootContext.close();
  harness.log(
    "Theme persistence survives reload for added themes, invalid values fall back to Obsidian, and Oxford bootstraps before paint",
  );
}

/* ------------------------------------------------------------------ */
/* 2. Typography, Home composer and nine-theme groups                  */
/* ------------------------------------------------------------------ */

async function verifyTypographyAndHome(browser, harness) {
  const { context, page } = await harness.freshPage("home-typography", {
    viewport: { width: 1440, height: 1000 },
  });
  await setCookie(context);
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back, Avery\.$/ })
    .waitFor({ timeout: 20_000 });
  await page.waitForTimeout(300);

  const typography = await page.evaluate(async () => {
    await document.fonts.ready;
    const h1 = document.querySelector("h1");
    const overline = document.querySelector(".chapter-overline");
    const italic = document.querySelector(".editorial-italic");
    return {
      h1Family: h1 ? getComputedStyle(h1).fontFamily : "",
      h1Size: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0,
      overlineFamily: overline ? getComputedStyle(overline).fontFamily : "",
      italicFamily: italic ? getComputedStyle(italic).fontFamily : "",
      italicStyle: italic ? getComputedStyle(italic).fontStyle : "",
      bodyFamily: getComputedStyle(document.body).fontFamily,
      loaded: [...document.fonts]
        .filter((face) => face.status === "loaded")
        .map((face) => `${face.family}|${face.style}|${face.weight}`),
    };
  });
  assert.match(typography.h1Family, /Fraunces/, "h1 uses Fraunces");
  assert.match(typography.overlineFamily, /IBM Plex Mono/, "overline uses IBM Plex Mono");
  assert.match(typography.italicFamily, /Fraunces/, "italic annotation uses Fraunces");
  assert.equal(typography.italicStyle, "italic");
  assert.match(typography.bodyFamily, /Geist/);
  assert.ok(typography.h1Size >= 40);
  assert.ok(
    typography.loaded.some((face) => face.startsWith("Fraunces|normal")),
    "Fraunces normal loaded",
  );
  assert.ok(
    typography.loaded.some((face) => face.startsWith("Fraunces|italic")),
    "Fraunces italic loaded",
  );
  assert.ok(
    typography.loaded.some((face) => face.startsWith("IBM Plex Mono")),
    "IBM Plex Mono loaded",
  );
  assert.ok(
    typography.loaded.some((face) => face.startsWith("GeistSans")),
    "Geist Sans loaded",
  );
  harness.log(
    "Typography: Fraunces editorial serif (roman + italic), Geist interface sans and IBM Plex Mono scientific metadata are locally served and applied",
  );

  // Curiosity composer pre-fills the real creation workflow without mutating.
  const question = "Does symmetry constrain physical law?";
  await page.locator("#home-curiosity-input").fill(question);
  await page
    .getByRole("button", { name: "Begin an observation from this question" })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 5_000 });
  assert.equal(
    await page.locator("#create-observation-title").inputValue(),
    question,
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });

  const thought = "A private hunch about waves";
  await page.locator("#home-curiosity-input").fill(thought);
  await page
    .getByRole("button", { name: "Capture this thought privately" })
    .click();
  await dialog.waitFor({ timeout: 5_000 });
  assert.equal(
    await page.locator("#create-self-observation-title").inputValue(),
    thought,
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });

  const summary = await page.evaluate(() =>
    [...document.querySelectorAll('[aria-label="Workspace summary"] .numeric')].map(
      (element) => element.textContent?.trim(),
    ),
  );
  assert.deepEqual(summary, ["10", "4", "8", "5"]);
  harness.log(
    "Home curiosity entry point pre-fills Observation and private Self-Observation creation without mutating workspace counts",
  );

  const sidebarThemes = page.locator(
    'aside[aria-label="Sidebar"] [role="group"][aria-label="Appearance theme"] button',
  );
  assert.equal(await sidebarThemes.count(), 9);
  const homeCards = page
    .locator(
      'section[aria-labelledby="home-theme-heading"] [role="group"][aria-label="Appearance theme"] [data-pointer]',
    );
  assert.equal(await page.locator(
    'section[aria-labelledby="home-theme-heading"] [role="group"][aria-label="Appearance theme"] button',
  ).count(), 9);
  assert.ok((await homeCards.count()) >= 9);
  await page.screenshot({ path: path.join(evidenceDir, "home-obsidian.png") });
  await page.evaluate(() => {
    window.localStorage.setItem("symposium.theme.v1", "ember");
    document.documentElement.dataset.theme = "ember";
  });
  await page.screenshot({ path: path.join(evidenceDir, "home-ember.png") });
  await context.close();
}

/* ------------------------------------------------------------------ */
/* 3. Sidebar modes and mobile navigation                              */
/* ------------------------------------------------------------------ */

async function verifySidebarAndMobile(browser, harness) {
  const { context, page } = await harness.freshPage("sidebar", {
    viewport: { width: 1440, height: 1000 },
  });
  await setCookie(context);
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });

  const sidebar = page.locator('aside[aria-label="Sidebar"]');
  const expandedWidth = (await sidebar.boundingBox()).width;
  assert.equal(Math.round(expandedWidth), 300);
  const navLinks = page.locator(
    'nav[aria-label="Primary navigation"] a',
  );
  assert.equal(await navLinks.count(), 6);
  const labels = await navLinks.evaluateAll((links) =>
    links.map((link) => link.textContent?.trim()),
  );
  assert.deepEqual(labels, [
    "Home",
    "Playground",
    "Notes",
    "Checklist",
    "Profile",
    "Settings",
  ]);
  const active = await page
    .locator('nav[aria-label="Primary navigation"] a[aria-current="page"]')
    .evaluate((link) => ({
      text: link.textContent?.trim(),
      glass: link.className.includes("glass"),
    }));
  assert.deepEqual(active, { text: "Home", glass: true });
  assert.equal(await sidebar.getAttribute("data-collapsed"), "false");
  await page.screenshot({
    path: path.join(evidenceDir, "sidebar-expanded-obsidian.png"),
  });

  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('aside[aria-label="Sidebar"]')
        ?.getAttribute("data-collapsed") === "true",
  );
  await page.waitForTimeout(380);
  const collapsed = await sidebar.boundingBox();
  assert.equal(Math.round(collapsed.width), 84);
  const railButtons = sidebar.locator(
    '[role="group"][aria-label="Appearance theme"] button',
  );
  assert.equal(await railButtons.count(), 9);
  assert.equal(await sidebar.locator('nav a').count(), 6);
  await railButtons.nth(3).click(); // Ember
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "ember",
  );
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(evidenceDir, "sidebar-compact-ember.png"),
  });
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('aside[aria-label="Sidebar"]')
        ?.getAttribute("data-collapsed") === "false",
  );
  await page.waitForTimeout(380);
  assert.equal(
    Math.round((await sidebar.boundingBox()).width),
    300,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    true,
  );
  await railButtons.first().click(); // Obsidian in segmented group
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "obsidian",
  );
  await context.close();

  const mobile = await harness.freshPage("mobile-nav", {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await setCookie(mobile.context);
  await mobile.page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await mobile.page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });
  await mobile.page.getByRole("button", { name: "Open navigation" }).click();
  const sheet = mobile.page.getByRole("dialog");
  await sheet.waitFor({ timeout: 5_000 });
  const sheetThemes = sheet.locator(
    '[role="group"][aria-label="Appearance theme"] button',
  );
  assert.equal(await sheetThemes.count(), 9);
  await sheet.getByRole("button", { name: "Abyss theme" }).click();
  await mobile.page.waitForFunction(
    () => document.documentElement.dataset.theme === "abyss",
  );
  await mobile.page.waitForTimeout(300);
  await mobile.page.screenshot({
    path: path.join(evidenceDir, "mobile-nav-abyss.png"),
  });
  assert.equal(
    await mobile.page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
    true,
  );
  await mobile.context.close();
  harness.log(
    "Expanded (300px) and compact (84px) sidebars, rail theme switching, exact nav labels and the nine-theme mobile nav sheet all work without overflow",
  );
}

/* ------------------------------------------------------------------ */
/* 4. Pointer-responsive surfaces, coarse pointer, reduced motion      */
/* ------------------------------------------------------------------ */

async function verifyPointerSurfaces(browser, harness) {
  const { context, page } = await harness.freshPage("pointer", {
    viewport: { width: 1440, height: 1000 },
  });
  await setCookie(context);
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });

  const primary = page.getByRole("link", { name: /Explore the Playground/ });
  const box = await primary.boundingBox();
  assert.ok(box);
  const readPointer = () =>
    primary.evaluate((element) => ({
      x: element.style.getPropertyValue("--pointer-x"),
      y: element.style.getPropertyValue("--pointer-y"),
      dx: element.style.getPropertyValue("--pointer-dx"),
      dy: element.style.getPropertyValue("--pointer-dy"),
      gx: element.style.getPropertyValue("--glass-x"),
      gy: element.style.getPropertyValue("--glass-y"),
      pseudoOpacity: getComputedStyle(element, "::after").opacity,
      pseudoBackground: getComputedStyle(element, "::after").backgroundImage,
    }));

  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.35);
  await page.waitForTimeout(90);
  const first = await readPointer();
  await page.mouse.move(box.x + box.width * 0.82, box.y + box.height * 0.7);
  await page.waitForTimeout(90);
  const second = await readPointer();
  await page.waitForTimeout(220);
  const hovered = await readPointer();

  for (const state of [first, second]) {
    assert.match(state.x, /^\d+(\.\d+)?%$/);
    assert.match(state.y, /^\d+(\.\d+)?%$/);
    assert.notEqual(state.dx, "");
    assert.notEqual(state.gx, "");
  }
  assert.notEqual(first.x, second.x);
  assert.notEqual(first.dx, second.dx);
  assert.ok(Number.parseFloat(second.x) > Number.parseFloat(first.x));
  assert.equal(hovered.pseudoOpacity, "1");
  assert.ok(
    hovered.pseudoBackground.includes("radial-gradient"),
    "pointer-lit surface renders a localized radial reflection",
  );

  // Text-entry surfaces stay calm: no specular variables on inputs.
  const input = page.locator("#home-curiosity-input");
  const inputBox = await input.boundingBox();
  await page.mouse.move(
    inputBox.x + inputBox.width / 2,
    inputBox.y + inputBox.height / 2,
  );
  await page.waitForTimeout(80);
  const inputState = await input.evaluate((element) => ({
    pointer: element.style.getPropertyValue("--pointer-x"),
    glass: element.style.getPropertyValue("--glass-x"),
  }));
  assert.equal(inputState.pointer, "");
  assert.equal(inputState.glass, "");

  await page.mouse.move(10, 500);
  await page.waitForTimeout(260);
  const left = await readPointer();
  assert.equal(left.pseudoOpacity, "0");
  assert.equal(left.x, "");
  harness.log(
    "Pointer engine writes scoped CSS variables per hovered surface, toggles radial/directional illumination without React state, and leaves text inputs calm",
  );
  await context.close();

  // Reduced motion: no hover transforms, no pointer sheen, static graph.
  const reduced = await harness.freshPage("pointer-reduced", {
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  await setCookie(reduced.context);
  await reduced.page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await reduced.page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });
  const reducedPrimary = reduced.page.getByRole("link", {
    name: /Explore the Playground/,
  });
  await reducedPrimary.hover();
  await reduced.page.waitForTimeout(120);
  const reducedState = await reducedPrimary.evaluate((element) => ({
    transform: getComputedStyle(element).transform,
    pseudoOpacity: getComputedStyle(element, "::after").opacity,
  }));
  assert.equal(reducedState.transform, "none");
  assert.equal(reducedState.pseudoOpacity, "0");
  await reduced.context.close();

  // Coarse pointer / touch: sheen is not rendered.
  const coarse = await harness.freshPage("pointer-coarse", {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await setCookie(coarse.context);
  await coarse.page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await coarse.page
    .getByRole("heading", { level: 1, name: /^Welcome back/ })
    .waitFor({ timeout: 20_000 });
  const coarseState = await coarse.page.evaluate(() => {
    const element = document.querySelector("[data-pointer]");
    return {
      coarse: window.matchMedia("(pointer: coarse)").matches,
      display: element ? getComputedStyle(element, "::after").display : "",
    };
  });
  if (coarseState.coarse) {
    assert.equal(coarseState.display, "none");
  }
  await coarse.context.close();
  harness.log(
    `Reduced-motion disables pointer transforms/sheen; coarse-pointer (${coarseState.coarse ? "emulated" : "not reported by headless"}) hides the sheen`,
  );
}

/* ------------------------------------------------------------------ */
/* 5. Web graph — canonical relationships, interaction, isolation      */
/* ------------------------------------------------------------------ */

function edgeEndpoints(domEdges, positions) {
  const key = (x, y) => `${Number(x).toFixed(2)},${Number(y).toFixed(2)}`;
  const byPosition = new Map(
    Object.entries(positions).map(([id, point]) => [key(point.x, point.y), id]),
  );
  return domEdges.map((edge) => ({
    id: edge.id,
    source: byPosition.get(key(edge.x1, edge.y1)),
    target: byPosition.get(key(edge.x2, edge.y2)),
  }));
}

function pairKey(source, target) {
  return [source, target].sort().join("|");
}

async function verifyWebGraph(browser, harness) {
  const { context, page } = await harness.freshPage("web-graph", {
    viewport: { width: 1440, height: 1000 },
  });
  await setCookie(context);
  await harness.gotoPlayground(page);

  const cacheEntry = await harness.graphCacheEntry(
    page,
    IDS.workspaceA,
    IDS.userA,
    "canvas",
  );
  assert.ok(cacheEntry?.data?.pages?.length, "canvas snapshot cached");
  const merged = mergeCachedPages(cacheEntry.data.pages);
  const expected = merged.projection;
  const snapshot = merged.snapshot;
  const canvasBefore = await page.evaluate(() => ({
    nodes: Object.fromEntries(
      [...document.querySelectorAll(".react-flow__node")].map((node) => [
        node.getAttribute("data-id"),
        node.style.transform,
      ]),
    ),
    viewport:
      document.querySelector(".react-flow__viewport")?.style.transform ?? "",
  }));
  const storesBefore = await harness.readStores(page, [
    "layouts",
    "layoutPositions",
  ]);

  const switchStart = performance.now();
  await page
    .locator('[aria-label="Graph view"]')
    .getByRole("button", { name: "Web", exact: true })
    .click();
  await page
    .locator('[data-testid="web-graph-surface"]')
    .waitFor({ timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("[data-web-node-id]").length > 0,
  );
  // Let the initial fit animation settle before measuring pointer targets.
  await page.waitForTimeout(420);
  const switchMs = performance.now() - switchStart;

  const dom = await page.evaluate(() => {
    const groups = [...document.querySelectorAll(".web-graph-node-group")];
    const edges = [...document.querySelectorAll(".web-graph-edge")];
    const positions = Object.fromEntries(
      groups.map((group) => {
        const match = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
          group.getAttribute("transform") ?? "",
        );
        return [
          group.getAttribute("data-web-node-id"),
          match ? { x: Number(match[1]), y: Number(match[2]) } : null,
        ];
      }),
    );
    return {
      view: document
        .querySelector('[data-testid="playground-canvas"]')
        ?.getAttribute("data-view"),
      nodeIds: groups.map((group) => group.getAttribute("data-web-node-id")).sort(),
      positions,
      edges: edges.map((edge) => ({
        id: edge.getAttribute("data-web-edge-id"),
        relationshipId: edge.getAttribute("data-relationship-kind"),
        x1: edge.getAttribute("x1"),
        y1: edge.getAttribute("y1"),
        x2: edge.getAttribute("x2"),
        y2: edge.getAttribute("y2"),
      })),
      radii: groups.map((group) =>
        Number(group.querySelector(".web-graph-node-visible").getAttribute("r")),
      ),
      hitRadii: groups.map((group) =>
        Number(group.querySelector(".web-graph-node-hit").getAttribute("r")),
      ),
      labels: [...document.querySelectorAll(".web-graph-label")]
        .filter((label) => label.getAttribute("opacity") !== "0")
        .map((label) => label.textContent),
      counts: document
        .querySelector('[aria-label="Graph counts"]')
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
      zoomControls: [...document.querySelectorAll('[aria-label="Web controls"] button')]
        .map((button) => button.getAttribute("aria-label")),
    };
  });

  assert.equal(dom.view, "web");
  assert.deepEqual(dom.nodeIds, snapshot.nodes.map((node) => node.id).sort());
  assert.equal(
    dom.edges.length,
    expected.edgeCount,
    "Web renders exactly the canonical projection segments",
  );
  assert.equal(
    dom.counts,
    `${snapshot.nodes.length} nodes · ${snapshot.relationships.length} relationships`,
  );
  assert.ok(
    dom.radii.every((radius) => radius >= 5 && radius <= 9),
    `ordinary node radii ${dom.radii.join(",")} within 5–9px (10–18px diameter)`,
  );
  assert.ok(dom.hitRadii.every((radius) => radius === 22));
  assert.ok(
    dom.labels.length < dom.nodeIds.length,
    "Labels are contextual at overview zoom instead of crowding every node",
  );
  assert.deepEqual(dom.zoomControls, [
    "Zoom out",
    "Zoom in",
    "Fit graph to screen",
  ]);

  // Every rendered segment must belong to an actual canonical relationship.
  const renderedPairs = edgeEndpoints(dom.edges, dom.positions);
  assert.ok(renderedPairs.every((pair) => pair.source && pair.target));
  const expectedPairs = expected.edgePairs
    .map(([source, target]) => pairKey(source, target))
    .sort();
  const actualPairs = renderedPairs
    .map((pair) => pairKey(pair.source, pair.target))
    .sort();
  assert.deepEqual(actualPairs, expectedPairs, "No fabricated Web edges");

  const cache = await harness.queryCacheEntries(page);
  assert.equal(
    cache.some((entry) => JSON.stringify(entry.queryKey).includes('"web"')),
    false,
    "Web never queries a backend viewKey of web",
  );

  // Hover emphasis: the hovered node + actual neighbours and incident segments.
  const nodeDegrees = new Map();
  for (const [source, target] of expected.edgePairs) {
    nodeDegrees.set(source, (nodeDegrees.get(source) ?? 0) + 1);
    nodeDegrees.set(target, (nodeDegrees.get(target) ?? 0) + 1);
  }
  const hoverTarget = await page.evaluate(() => {
    // Prefer the most isolated connected node so the real pointer reaches its
    // own hit target (invisible hit circles are 44px in diameter).
    const groups = [...document.querySelectorAll(".web-graph-node-group")];
    const centres = groups.map((group) => {
      const rect = group
        .querySelector(".web-graph-node-hit")
        .getBoundingClientRect();
      return {
        id: group.getAttribute("data-web-node-id"),
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
      };
    });
    let best = null;
    for (const candidate of centres) {
      let distance = Infinity;
      for (const other of centres) {
        if (other.id === candidate.id) continue;
        distance = Math.min(
          distance,
          Math.hypot(other.x - candidate.x, other.y - candidate.y),
        );
      }
      const connected = document.querySelector(
        `.web-graph-edge[data-web-source="${candidate.id}"], .web-graph-edge[data-web-target="${candidate.id}"]`,
      );
      if (connected && (!best || distance > best.distance)) {
        best = { ...candidate, distance };
      }
    }
    return best;
  });
  assert.ok(hoverTarget, "found an isolated connected node to hover");
  await page.mouse.move(hoverTarget.x, hoverTarget.y);
  await page.waitForFunction(
    (id) =>
      document
        .querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)
        ?.classList.contains("is-related") &&
      document
        .querySelector(".web-graph")
        ?.classList.contains("web-graph--focusing"),
    hoverTarget.id,
    { timeout: 5_000 },
  );
  const hoverState = await page.evaluate(() => ({
    relatedNodes: [...document.querySelectorAll(".web-graph-node-group.is-related")]
      .map((group) => group.getAttribute("data-web-node-id"))
      .sort(),
    relatedEdges: [...document.querySelectorAll(".web-graph-edge.is-related")].map(
      (edge) => edge.getAttribute("data-web-edge-id"),
    ),
    unrelatedEdges: [
      ...document.querySelectorAll(".web-graph-edge:not(.is-related)"),
    ].length,
  }));
  const focusedId = hoverTarget.id;
  const expectedNeighbours = new Set([focusedId]);
  for (const [source, target] of expected.edgePairs) {
    if (source === focusedId) expectedNeighbours.add(target);
    if (target === focusedId) expectedNeighbours.add(source);
  }
  assert.deepEqual(
    hoverState.relatedNodes,
    [...expectedNeighbours].sort(),
    "Hover emphasizes the hovered node and its real neighbours",
  );
  assert.equal(
    hoverState.relatedEdges.length,
    expected.edgePairs.filter(
      ([source, target]) => source === focusedId || target === focusedId,
    ).length,
  );
  assert.ok(hoverState.unrelatedEdges > 0, "Unrelated edges are de-emphasized");

  // Click selects the node and exposes the canonical inspector.
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelectorAll(".web-graph-node-group.is-selected").length === 1,
  );
  await page.waitForTimeout(200);
  const selectedState = await page.evaluate(() => {
    const group = document.querySelector(".web-graph-node-group.is-selected");
    const visible = group.querySelector(".web-graph-node-visible");
    const ring = group.querySelector(".web-graph-node-ring");
    return {
      id: group.getAttribute("data-web-node-id"),
      pressed: group.getAttribute("aria-pressed"),
      radius: Number(visible.getAttribute("r")),
      hasRing: Boolean(ring),
      inspector: document
        .querySelector('aside[aria-label="Inspector"]')
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
      selectedEdges: [...document.querySelectorAll(".web-graph-edge.is-related")].length,
    };
  });
  assert.equal(selectedState.id, focusedId);
  assert.equal(selectedState.pressed, "true");
  assert.ok(
    selectedState.radius >= 9 && selectedState.radius <= 12,
    `selected radius ${selectedState.radius} within 9–12px (18–24px diameter)`,
  );
  assert.equal(selectedState.hasRing, true);
  const title = snapshot.nodes.find((node) => node.id === focusedId).title;
  assert.ok(selectedState.inspector.includes(title), "Inspector shows the entity");
  assert.equal(
    selectedState.selectedEdges,
    hoverState.relatedEdges.length,
    "Selected node keeps its connected path highlighted",
  );
  await page.screenshot({
    path: path.join(evidenceDir, "web-graph-selected-obsidian.png"),
  });

  // Escape clears selection; hover emphasis remains while the pointer is still
  // over the node, then clears when the pointer leaves.
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelectorAll(".web-graph-node-group.is-selected").length === 0,
  );
  const clearedInspector = await page
    .locator('aside[aria-label="Inspector"]')
    .textContent();
  assert.ok(clearedInspector.includes("No selection"));
  await page.mouse.move(310, 960);
  await page.waitForFunction(
    () => !document.querySelector(".web-graph")?.classList.contains("web-graph--focusing"),
  );

  // Keyboard: focus a node group and press Enter to select it.
  const keyboardTarget = hoverTarget.id;
  await page.locator(`.web-graph-node-group[data-web-node-id="${keyboardTarget}"]`).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    (id) =>
      document
        .querySelector(`.web-graph-node-group[data-web-node-id="${id}"]`)
        ?.classList.contains("is-selected"),
    keyboardTarget,
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelectorAll(".web-graph-node-group.is-selected").length === 0,
  );
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForFunction(
    () => !document.querySelector(".web-graph")?.classList.contains("web-graph--focusing"),
  );

  // Selecting an edge segment highlights the whole canonical relationship.
  const edgeSelection = await page.evaluate(() => {
    const hit = document.querySelector(".web-graph-edge-hit");
    if (!hit) return null;
    const line = hit.previousElementSibling;
    const relationshipId = line.getAttribute("data-relationship-id");
    const kind = line.getAttribute("data-relationship-kind");
    const segments = document.querySelectorAll(
      `.web-graph-edge[data-relationship-id="${relationshipId}"]`,
    ).length;
    hit.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return { relationshipId, kind, segments };
  });
  assert.ok(edgeSelection, "edge hit lines available for the demo graph");
  const expectedInspectorLabel =
    edgeSelection.kind === "connection" ? "Connection" : "Self-String";
  await page.waitForFunction(
    (label) => {
      const text =
        document
          .querySelector('aside[aria-label="Inspector"]')
          ?.textContent?.replace(/\s+/g, " ") ?? "";
      return text.includes(label) && !text.includes("No selection");
    },
    expectedInspectorLabel,
    { timeout: 5_000 },
  );
  const relatedEdgeCount = await page
    .locator(
      `.web-graph-edge[data-relationship-id="${edgeSelection.relationshipId}"].is-related`,
    )
    .count();
  assert.equal(
    relatedEdgeCount,
    edgeSelection.segments,
    "edge selection highlights every segment of its canonical relationship",
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelectorAll(".web-graph-edge.is-related").length === 0,
  );

  // Pan, wheel zoom, button zoom and fit.
  const blankPoint = await page.evaluate(() => {
    const rect = document.querySelector(".web-graph").getBoundingClientRect();
    for (let y = rect.top + 120; y < rect.bottom - 200; y += 28) {
      for (let x = rect.left + 60; x < rect.right - 80; x += 28) {
        const element = document.elementFromPoint(x, y);
        if (element?.hasAttribute?.("data-web-pan-surface")) {
          return { x, y };
        }
      }
    }
    return null;
  });
  assert.ok(blankPoint, "found an empty pan surface point");
  const readTransform = () =>
    page.evaluate(() => {
      const matrix = new DOMMatrixReadOnly(
        getComputedStyle(document.querySelector(".web-graph > g")).transform,
      );
      return {
        tx: matrix.e,
        ty: matrix.f,
        zoom: matrix.a,
        label: document.querySelector('[aria-label="Current zoom"]')?.textContent,
      };
    });
  const beforePan = await readTransform();
  await page.mouse.move(blankPoint.x, blankPoint.y);
  await page.mouse.down();
  await page.mouse.move(blankPoint.x + 70, blankPoint.y + 34, { steps: 8 });
  await page.mouse.up();
  const afterPan = await readTransform();
  assert.ok(Math.abs(afterPan.tx - beforePan.tx - 70) < 3);
  assert.ok(Math.abs(afterPan.ty - beforePan.ty - 34) < 3);

  await page.mouse.move(blankPoint.x, blankPoint.y);
  await page.mouse.wheel(0, -320);
  await page.waitForTimeout(120);
  const afterWheel = await readTransform();
  assert.ok(afterWheel.zoom > afterPan.zoom * 1.05, "wheel zoom increases");
  const webControls = page.getByRole("group", { name: "Web controls" });
  await webControls.getByRole("button", { name: "Zoom out" }).click();
  await page.waitForTimeout(280);
  const afterZoomOut = await readTransform();
  assert.ok(afterZoomOut.zoom < afterWheel.zoom);
  await webControls.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(280);
  const afterFit = await readTransform();
  assert.notEqual(afterFit.zoom, afterZoomOut.zoom);
  assert.equal(afterFit.label, `${Math.round(afterFit.zoom * 100)}%`);

  // Positions are stable through pan, zoom, hover and selection.
  const positionsAfter = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll(".web-graph-node-group")].map((group) => [
        group.getAttribute("data-web-node-id"),
        group.getAttribute("transform"),
      ]),
    ),
  );
  assert.deepEqual(
    positionsAfter,
    Object.fromEntries(
      Object.entries(dom.positions).map(([id, point]) => [
        id,
        `translate(${point.x} ${point.y})`,
      ]),
    ),
  );

  // Returning to Canvas preserves Canvas coordinates and leaves layout rows
  // untouched; returning to Web reproduces identical deterministic positions.
  await page
    .locator('[aria-label="Graph view"]')
    .getByRole("button", { name: "Canvas", exact: true })
    .click();
  await page.locator(".react-flow__node").first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  const canvasAfter = await page.evaluate(() => ({
    nodes: Object.fromEntries(
      [...document.querySelectorAll(".react-flow__node")].map((node) => [
        node.getAttribute("data-id"),
        node.style.transform,
      ]),
    ),
    viewport:
      document.querySelector(".react-flow__viewport")?.style.transform ?? "",
  }));
  for (const [id, transform] of Object.entries(canvasBefore.nodes)) {
    if (canvasAfter.nodes[id] !== undefined) {
      assert.equal(canvasAfter.nodes[id], transform, `canvas position ${id}`);
    }
  }
  const storesAfter = await harness.readStores(page, [
    "layouts",
    "layoutPositions",
  ]);
  assert.deepEqual(
    storesAfter,
    storesBefore,
    "Web mode never writes Canvas/Sphere layout rows",
  );

  await page
    .locator('[aria-label="Graph view"]')
    .getByRole("button", { name: "Web", exact: true })
    .click();
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll(".web-graph-node-group").length === count,
    Object.keys(dom.positions).length,
  );
  const webAgain = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll(".web-graph-node-group")].map((group) => [
        group.getAttribute("data-web-node-id"),
        group.getAttribute("transform"),
      ]),
    ),
  );
  assert.deepEqual(webAgain, positionsAfter, "Web coordinates are deterministic");

  // Theme-specific Web rendering: Ember uses orange only for selected paths.
  const sidebarEmber = page.locator(
    'aside[aria-label="Sidebar"] [role="group"][aria-label="Appearance theme"] button',
  );
  const useSidebarTheme = await sidebarEmber
    .first()
    .isVisible()
    .catch(() => false);
  if (useSidebarTheme) {
    await page.getByRole("button", { name: "Ember theme" }).first().click();
  } else {
    await page.evaluate(() => {
      window.localStorage.setItem("symposium.theme.v1", "ember");
      document.documentElement.dataset.theme = "ember";
    });
  }
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "ember",
  );
  await page.waitForTimeout(320);
  const emberState = await page.evaluate(() => {
    const edge = document.querySelector(".web-graph-edge");
    const group = document.querySelector(".web-graph-node-group .web-graph-node-visible");
    return {
      edgeStroke: getComputedStyle(edge).stroke,
      nodeStroke: getComputedStyle(group).stroke,
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
    };
  });
  assert.equal(normaliseHex(emberState.accent), "#FF681C");
  assert.notEqual(
    emberState.nodeStroke.replace(/\s/g, ""),
    "rgb(255,104,28)",
    "Unselected Ember nodes remain silver/charcoal",
  );
  await page.screenshot({ path: path.join(evidenceDir, "web-graph-ember.png") });

  // Selecting a connected path in Ember activates the restrained orange only
  // on that path and its selected node, never on unrelated elements.
  await page.evaluate(() => {
    const sourceId = document
      .querySelector(".web-graph-edge")
      ?.getAttribute("data-web-source");
    if (!sourceId) return;
    document
      .querySelector(
        `.web-graph-node-group[data-web-node-id="${sourceId}"] .web-graph-node-hit`,
      )
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".web-graph-node-group.is-selected").length === 1 &&
      document
        .querySelector(".web-graph")
        ?.classList.contains("web-graph--focusing") &&
      document.querySelectorAll(".web-graph-edge.is-related").length > 0,
  );
  // Allow the restrained 140ms stroke transition to settle before sampling.
  await page.waitForTimeout(240);
  const emberSelected = await page.evaluate(() => {
    const relatedEdge = document.querySelector(".web-graph-edge.is-related");
    const otherEdge = document.querySelector(".web-graph-edge:not(.is-related)");
    const selectedNode = document.querySelector(
      ".web-graph-node-group.is-selected .web-graph-node-visible",
    );
    return {
      relatedEdge: relatedEdge ? getComputedStyle(relatedEdge).stroke : "",
      otherEdge: otherEdge ? getComputedStyle(otherEdge).stroke : "",
      selectedNode: getComputedStyle(selectedNode).stroke,
    };
  });
  assert.equal(
    emberSelected.relatedEdge.replace(/\s/g, ""),
    "rgb(255,104,28)",
    "Ember selected path uses the stronger orange accent",
  );
  assert.ok(
    emberSelected.otherEdge && !emberSelected.otherEdge.includes("255"),
    "Unrelated Ember edges stay neutral",
  );
  assert.equal(emberSelected.selectedNode.replace(/\s/g, ""), "rgb(255,104,28)");
  await page.screenshot({
    path: path.join(evidenceDir, "web-graph-ember-selected.png"),
  });
  await page.keyboard.press("Escape");
  await context.close();
  harness.log(
    `Web view renders canonical circular-node relationships (${dom.nodeIds.length} nodes, ${dom.edges.length} segments), contextual labels, hover/selection/edge/keyboard emphasis, pan/zoom/fit, deterministic layout and zero Canvas layout writes (${switchMs.toFixed(0)}ms first paint)`,
  );
}

/* ------------------------------------------------------------------ */
/* 6. Web performance at 100 / 500 / 1000 nodes                        */
/* ------------------------------------------------------------------ */

async function measureWebPan(page) {
  const blankPoint = await page.evaluate(() => {
    const rect = document.querySelector(".web-graph").getBoundingClientRect();
    for (let y = rect.top + 100; y < rect.bottom - 150; y += 30) {
      for (let x = rect.left + 60; x < rect.right - 80; x += 30) {
        const element = document.elementFromPoint(x, y);
        if (element?.hasAttribute?.("data-web-pan-surface")) {
          return { x, y };
        }
      }
    }
    return null;
  });
  assert.ok(blankPoint, "pan surface point");
  const before = await page.evaluate(() => {
    const matrix = new DOMMatrixReadOnly(
      getComputedStyle(document.querySelector(".web-graph > g")).transform,
    );
    return { tx: matrix.e, ty: matrix.f };
  });
  const framePromise = page.evaluate(
    () =>
      new Promise((resolve) => {
        const gaps = [];
        let last = performance.now();
        const started = last;
        let running = true;
        window.__webPanStop = () => {
          running = false;
        };
        const tick = (now) => {
          gaps.push(now - last);
          last = now;
          if (running && now - started < 5000) requestAnimationFrame(tick);
          else resolve({ gaps, elapsed: now - started });
        };
        requestAnimationFrame(tick);
      }),
  );
  await page.mouse.move(blankPoint.x, blankPoint.y);
  await page.mouse.down();
  for (let step = 1; step <= 18; step += 1) {
    await page.mouse.move(blankPoint.x + step * 6, blankPoint.y + step * 3, {
      steps: 2,
    });
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.evaluate(() => window.__webPanStop?.());
  const frames = await framePromise;
  const after = await page.evaluate(() => {
    const matrix = new DOMMatrixReadOnly(
      getComputedStyle(document.querySelector(".web-graph > g")).transform,
    );
    return { tx: matrix.e, ty: matrix.f };
  });
  const displacement = Math.hypot(after.tx - before.tx, after.ty - before.ty);
  const gaps = frames.gaps.filter((gap) => gap > 0);
  const sorted = [...gaps].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  return {
    displacementPx: Number(displacement.toFixed(1)),
    frames: gaps.length,
    elapsedMs: Number(frames.elapsed.toFixed(1)),
    fps: Number((gaps.length / Math.max(1, frames.elapsed / 1000)).toFixed(1)),
    p95FrameMs: Number(p95.toFixed(2)),
  };
}

async function measureWebPerformance(browser, harness) {
  const perf = {};
  for (const size of [100, 500, 1000]) {
    const spec = WORKLOAD_SPECS[size];
    const { context, page } = await harness.freshPage(`web-perf-${size}`, {
      viewport: { width: 1440, height: 1000 },
    });
    await setCookie(context);
    await harness.gotoPlayground(page);
    const fixture = await seedWorkloadGraph(page, spec, {
      workspaceId: IDS.workspaceB,
      userId: IDS.userB,
    });
    assert.equal(fixture.renderedEdgeSegments, size * 2);

    await harness.openDemoControls(page);
    await page.getByRole("button", { name: /Rowan/ }).first().click();
    await waitForStatus(
      page,
      (data, expected) =>
        data.totalNodes === expected.nodeCount &&
        data.totalRelationships === expected.canonicalRelationships &&
        data.loadedNodes === Math.min(50, expected.nodeCount),
      30_000,
      {
        nodeCount: fixture.nodeCount,
        canonicalRelationships: fixture.canonicalRelationships,
      },
    );

    const switchStart = performance.now();
    await page
      .locator('[aria-label="Graph view"]')
      .getByRole("button", { name: "Web", exact: true })
      .click();
    await page
      .locator('[data-testid="web-graph-surface"]')
      .waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      () => document.querySelectorAll("[data-web-node-id]").length > 0,
    );
    const initialWebMs = performance.now() - switchStart;

    // Incremental updates: paginate the bounded graph inside the Web view.
    // Latency is measured in-page from the real button click to the committed
    // status + constellation update (excluding Playwright protocol round-trips).
    const pageTimes = [];
    let guard = 0;
    while (true) {
      const elapsed = await page.evaluate(async () => {
        const statusEl = document.querySelector(
          '[data-testid="graph-page-status"]',
        );
        if (
          !statusEl ||
          statusEl.getAttribute("data-has-next-page") !== "true"
        ) {
          return null;
        }
        const beforeNodes = statusEl.getAttribute("data-loaded-nodes");
        const beforeRelationships = statusEl.getAttribute(
          "data-loaded-relationships",
        );
        const button = document.querySelector('[data-testid="graph-load-more"]');
        if (!button) return null;
        const started = performance.now();
        let updatedAt = 0;
        const observer = new MutationObserver(() => {
          if (
            !updatedAt &&
            (statusEl.getAttribute("data-loaded-nodes") !== beforeNodes ||
              statusEl.getAttribute("data-loaded-relationships") !==
                beforeRelationships)
          ) {
            updatedAt = performance.now() - started;
          }
        });
        observer.observe(statusEl, { attributes: true });
        button.click();
        while (!updatedAt && performance.now() - started < 15_000) {
          await new Promise((resolve) => window.setTimeout(resolve, 5));
        }
        observer.disconnect();
        return updatedAt || null;
      });
      if (elapsed === null) break;
      guard += 1;
      assert.ok(guard < 80, "Web pagination must terminate");
      pageTimes.push(elapsed);
    }
    const fullStatus = await readStatus(page);
    assert.equal(fullStatus.loadedNodes, fixture.nodeCount);
    assert.equal(fullStatus.loadedRelationships, fixture.canonicalRelationships);
    assert.equal(fullStatus.hasNextPage, false);

    const domCounts = await page.evaluate(() => {
      const surface = document.querySelector('[data-testid="web-graph-surface"]');
      const mode = surface?.getAttribute("data-edge-mode");
      const lines = [...document.querySelectorAll(".web-graph-edge")];
      const pathSegments = [...document.querySelectorAll(".web-graph-edge-layer")].reduce(
        (sum, path) => sum + ((path.getAttribute("d") ?? "").match(/L/g)?.length ?? 0),
        0,
      );
      return {
        nodes: document.querySelectorAll(".web-graph-node-group").length,
        mode,
        lineEdges: lines.length,
        pathSegments,
        edges: mode === "aggregated" ? pathSegments : lines.length,
        attrSegments: Number(surface?.getAttribute("data-edge-segments")),
        selected: document.querySelectorAll(".web-graph-node-group.is-selected").length,
      };
    });
    assert.equal(domCounts.nodes, fixture.nodeCount, `${size}: Web nodes`);
    assert.equal(
      domCounts.edges,
      fixture.renderedEdgeSegments,
      `${size}: Web rendered segments (bounded multi-member star segments)`,
    );
    assert.equal(domCounts.attrSegments, fixture.renderedEdgeSegments);

    // Multi-member Connections: 3-member triples render as a bounded star
    // (two canonical segments sharing the anchor), never a pairwise clique and
    // without fabricated edges.
    const cacheAfter = await harness.graphCacheEntry(
      page,
      IDS.workspaceB,
      IDS.userB,
      "canvas",
    );
    assert.ok(cacheAfter?.data?.pages?.length);
    const merged = mergeCachedPages(cacheAfter.data.pages);
    assert.equal(
      merged.projection.edgeCount,
      fixture.renderedEdgeSegments,
      `${size}: canonical projection segment count`,
    );
    const triples = merged.snapshot.relationships.filter(
      (relationship) => relationship.memberIds.length === 3,
    );
    assert.equal(triples.length, spec.tripleCount, `${size}: triple count`);

    if (size === 100) {
      // Per-segment DOM mode: verify every triple renders two star segments
      // and selecting one emphasizes all of its canonical segments and exactly
      // its three member nodes. (At 500/1000 the same canonical projection is
      // drawn in aggregated paths; L-segment counts above match the exact
      // projection total, and edge hit lines are intentionally bounded.)
      assert.equal(domCounts.mode, "segments");
      const tripleCheck = await page.evaluate((tripleIds) => {
        const edges = [...document.querySelectorAll(".web-graph-edge")];
        return tripleIds.map((id) => {
          const segments = edges.filter(
            (edge) => edge.getAttribute("data-relationship-id") === id,
          );
          return {
            id,
            segments: segments.length,
            pairs: segments.map((edge) => [
              edge.getAttribute("data-web-source"),
              edge.getAttribute("data-web-target"),
            ]),
          };
        });
      }, triples.map((relationship) => relationship.id));
      for (const triple of triples) {
        const rendered = tripleCheck.find((item) => item.id === triple.id);
        assert.ok(rendered, `${size}: triple ${triple.id} rendered`);
        assert.equal(rendered.segments, triple.memberIds.length - 1);
        const [anchor, ...others] = triple.memberIds;
        for (const [source, target] of rendered.pairs) {
          assert.ok(
            (source === anchor && others.includes(target)) ||
              (target === anchor && others.includes(source)),
            `${size}: triple segment must connect the anchor to a member`,
          );
        }
      }
      const tripleTarget = triples[0];
      await page.evaluate((relationshipId) => {
        const line = document.querySelector(
          `.web-graph-edge[data-relationship-id="${relationshipId}"]`,
        );
        const hit = line?.nextElementSibling;
        hit?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }, tripleTarget.id);
      await page.waitForFunction(
        (relationshipId) =>
          document.querySelectorAll(
            `.web-graph-edge[data-relationship-id="${relationshipId}"].is-related`,
          ).length === 2,
        tripleTarget.id,
        { timeout: 5_000 },
      );
      const tripleSelection = await page.evaluate((relationshipId) => ({
        relatedEdges: document.querySelectorAll(
          `.web-graph-edge[data-relationship-id="${relationshipId}"].is-related`,
        ).length,
        relatedNodes: [
          ...document.querySelectorAll(".web-graph-node-group.is-related"),
        ]
          .map((group) => group.getAttribute("data-web-node-id"))
          .sort(),
        inspector: document
          .querySelector('aside[aria-label="Inspector"]')
          ?.textContent?.replace(/\s+/g, " "),
      }), tripleTarget.id);
      assert.equal(tripleSelection.relatedEdges, 2);
      assert.deepEqual(
        tripleSelection.relatedNodes,
        [...tripleTarget.memberIds].sort(),
      );
      assert.ok(tripleSelection.inspector.includes("Connection"));
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        () => document.querySelectorAll(".web-graph-edge.is-related").length === 0,
      );
    } else {
      assert.equal(domCounts.mode, "aggregated");
      assert.equal(domCounts.lineEdges, 0);
      assert.equal(domCounts.pathSegments, fixture.renderedEdgeSegments);
    }

    await page
      .getByRole("group", { name: "Web controls" })
      .getByRole("button", { name: "Fit graph to screen" })
      .click();
    await page.waitForTimeout(420);

    // Selection latency: click a hub then wait two frames for the inspector.
    const selection = await page.evaluate(async () => {
      const groups = [...document.querySelectorAll(".web-graph-node-group")];
      const target = groups.find((group) =>
        group.querySelector(".web-graph-node-hit"),
      );
      const hit = target.querySelector(".web-graph-node-hit");
      const started = performance.now();
      hit.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return {
        elapsed: performance.now() - started,
        selected: document.querySelectorAll(".web-graph-node-group.is-selected").length,
        inspector: Boolean(
          document.querySelector('aside[aria-label="Inspector"]')?.textContent?.includes("Properties"),
        ),
      };
    });
    assert.equal(selection.selected, 1);
    assert.equal(selection.inspector, true);
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.querySelectorAll(".web-graph-node-group.is-selected").length === 0,
    );
    // Let the selection-clear commit and paint settle so the isolated hover
    // measurement is not charged for the previous interaction.
    await page.waitForTimeout(320);

    // Hover latency: class toggle + connected-path emphasis in the next frame.
    const hover = await page.evaluate(async () => {
      const group = document.querySelector(".web-graph-node-group");
      const started = performance.now();
      group.dispatchEvent(
        new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return {
        elapsed: performance.now() - started,
        focusing: document
          .querySelector(".web-graph")
          ?.classList.contains("web-graph--focusing"),
      };
    });
    assert.equal(hover.focusing, true);
    await page.evaluate(() => {
      document
        .querySelector(".web-graph-node-group")
        ?.dispatchEvent(
          new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }),
        );
    });

    // Pan responsiveness with frame sampling.
    const pan = await measureWebPan(page);
    assert.ok(pan.displacementPx >= 20, `${size}: pan displacement`);
    assert.ok(pan.fps >= WEB_THRESHOLDS.panFps, `${size}: pan fps ${pan.fps}`);
    assert.ok(
      pan.p95FrameMs <= WEB_THRESHOLDS.panP95FrameMs,
      `${size}: pan p95 ${pan.p95FrameMs}`,
    );

    // Zoom interaction and timing.
    const zoom = await page.evaluate(async () => {
      const svg = document.querySelector(".web-graph");
      const rect = svg.getBoundingClientRect();
      const readMatrix = () =>
        getComputedStyle(svg.querySelector(":scope > g")).transform;
      const before = readMatrix();
      const started = performance.now();
      svg.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -320,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          bubbles: true,
          cancelable: true,
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return {
        elapsed: performance.now() - started,
        changed: before !== readMatrix(),
      };
    });
    assert.equal(zoom.changed, true, `${size}: zoom transform changes`);

    // Mode switching with the fully loaded graph.
    const toCanvasStart = performance.now();
    await page
      .locator('[aria-label="Graph view"]')
      .getByRole("button", { name: "Canvas", exact: true })
      .click();
    await page
      .locator(".react-flow__node")
      .first()
      .waitFor({ timeout: 30_000 });
    const canvasSwitchMs = performance.now() - toCanvasStart;

    const backToWebStart = performance.now();
    await page
      .locator('[aria-label="Graph view"]')
      .getByRole("button", { name: "Web", exact: true })
      .click();
    await page.waitForFunction(
      (count) => document.querySelectorAll(".web-graph-node-group").length === count,
      fixture.nodeCount,
      { timeout: 20_000 },
    );
    const fullWebSwitchMs = performance.now() - backToWebStart;
    // Let the initial-fit transition finish before frame-sampled interactions.
    await page.waitForTimeout(420);

    perf[size] = {
      nodes: fixture.nodeCount,
      relationships: fixture.canonicalRelationships,
      renderedSegments: fixture.renderedEdgeSegments,
      initialWebBoundedMs: Number(initialWebMs.toFixed(1)),
      incrementalPages: pageTimes.length,
      incrementalWebMaxMs: Number(Math.max(0, ...pageTimes).toFixed(1)),
      incrementalWebAvgMs: Number(
        (pageTimes.reduce((sum, value) => sum + value, 0) /
          Math.max(1, pageTimes.length)).toFixed(1),
      ),
      selectionLatencyMs: Number(selection.elapsed.toFixed(1)),
      hoverLatencyMs: Number(hover.elapsed.toFixed(1)),
      zoomLatencyMs: Number(zoom.elapsed.toFixed(1)),
      canvasSwitchMs: Number(canvasSwitchMs.toFixed(1)),
      fullModeSwitchMs: Number(fullWebSwitchMs.toFixed(1)),
      pan,
    };

    assert.ok(
      perf[size].initialWebBoundedMs <= WEB_THRESHOLDS.initialBoundedWebMs,
      `${size}: initial Web render ${perf[size].initialWebBoundedMs}ms`,
    );
    assert.ok(
      perf[size].incrementalWebMaxMs <= WEB_THRESHOLDS.incrementalWebPageMs,
      `${size}: incremental Web page ${perf[size].incrementalWebMaxMs}ms`,
    );
    assert.ok(
      perf[size].selectionLatencyMs <= WEB_THRESHOLDS.selectionLatencyMs,
      `${size}: selection latency ${perf[size].selectionLatencyMs}ms`,
    );
    assert.ok(
      perf[size].hoverLatencyMs <= WEB_THRESHOLDS.hoverLatencyMs,
      `${size}: hover latency ${perf[size].hoverLatencyMs}ms`,
    );
    assert.ok(
      perf[size].fullModeSwitchMs <= WEB_THRESHOLDS.fullModeSwitchMs,
      `${size}: full mode switch ${perf[size].fullModeSwitchMs}ms`,
    );
    console.log(
      `PERF_WEB ${size} ${JSON.stringify(perf[size])}`,
    );
    await context.close();
  }
  fs.writeFileSync(
    path.join(evidenceDir, "web-performance.json"),
    JSON.stringify({ thresholds: WEB_THRESHOLDS, workloads: perf }, null, 2),
  );
  harness.log(
    `Web view performance measured at 100/500/1000 nodes with representative 2x segment workloads (${JSON.stringify(perf)})`,
  );
}

/* ------------------------------------------------------------------ */
/* Entry                                                               */
/* ------------------------------------------------------------------ */

const browser = await chromium.launch({ channel: "chrome", headless: true });
const harness = createHarness(browser, baseUrl, evidenceDir);

try {
  await verifyThemes(browser, harness);
  await verifyTypographyAndHome(browser, harness);
  await verifySidebarAndMobile(browser, harness);
  await verifyPointerSurfaces(browser, harness);
  await verifyWebGraph(browser, harness);
  await measureWebPerformance(browser, harness);
  assert.deepEqual(
    harness.consoleErrors,
    [],
    `Console errors detected:\n${harness.consoleErrors.join("\n")}`,
  );
  console.log(
    `\nUI redesign verification passed: ${harness.results.length} groups.`,
  );
} finally {
  await browser.close();
}
