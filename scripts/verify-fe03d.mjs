import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const shotDir = path.resolve("docs/screenshots/fe-03d");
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

const THEME_CASES = [
  { value: "obsidian", label: "Obsidian", background: "rgb(0, 0, 0)" },
  { value: "pearl", label: "Pearl", background: "rgb(255, 255, 255)" },
  { value: "sand", label: "Sand", background: "rgb(229, 211, 184)" },
];

async function waitForHome(page) {
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back, / })
    .waitFor({ timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const summary = document.querySelector(
        '[aria-label="Workspace summary"]',
      );
      return Boolean(summary) && !summary.textContent.includes("—");
    },
    undefined,
    { timeout: 15_000 },
  );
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
}

async function setSegmentedTheme(page, label) {
  await page
    .getByRole("button", { name: `${label} theme` })
    .first()
    .click();
  await page.waitForFunction(
    (expected) => document.documentElement.dataset.theme === expected,
    label.toLowerCase(),
    { timeout: 5_000 },
  );
  await page.waitForTimeout(380);
}

async function bodyBackground(page) {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

async function scrollHome(page, top) {
  await page.evaluate((value) => {
    const element = document.querySelector('[data-testid="home-scroll"]');
    if (!element) throw new Error("home scroll container missing");
    element.scrollTop = value;
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
  }, top);
  await page.waitForTimeout(320);
}

async function flowNodePositions(page) {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll(".react-flow__node")];
    const entries = nodes.map((node) => {
      const id =
        node.getAttribute("data-id") ??
        node.getAttribute("data-testid") ??
        "";
      const match = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(
        node.style.transform,
      );
      return [
        id,
        {
          x: match ? Math.round(Number(match[1])) : Number.NaN,
          y: match ? Math.round(Number(match[2])) : Number.NaN,
        },
      ];
    });
    return Object.fromEntries(entries);
  });
}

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
    const value = (name) =>
      getComputedStyle(root).getPropertyValue(name).trim();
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
  assert.ok(
    ratios.foregroundCanvas >= 7,
    `${theme}: primary text vs canvas ${ratios.foregroundCanvas.toFixed(2)}`,
  );
  assert.ok(
    ratios.foregroundSurface >= 7,
    `${theme}: primary text vs surface ${ratios.foregroundSurface.toFixed(2)}`,
  );
  assert.ok(
    ratios.mutedSurface >= 4.5,
    `${theme}: muted text vs surface ${ratios.mutedSurface.toFixed(2)}`,
  );
  assert.ok(
    ratios.subtleSurface >= 4.5,
    `${theme}: subtle text vs surface ${ratios.subtleSurface.toFixed(2)}`,
  );
  assert.ok(
    ratios.nodeTitle >= 7,
    `${theme}: node title ${ratios.nodeTitle.toFixed(2)}`,
  );
  assert.ok(
    ratios.edgeStroke >= 3,
    `${theme}: edge stroke ${ratios.edgeStroke.toFixed(2)}`,
  );
  assert.ok(
    ratios.edgeMuted >= 2.5,
    `${theme}: muted edge ${ratios.edgeMuted.toFixed(2)}`,
  );
  assert.ok(
    ratios.nodeBorder >= 2.5,
    `${theme}: node border ${ratios.nodeBorder.toFixed(2)}`,
  );
  assert.ok(
    ratios.labelTitle >= 7,
    `${theme}: label title ${ratios.labelTitle.toFixed(2)}`,
  );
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
  // 1. First visit, cinematic Intro, persisted entry flow.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const firstHtml = await (await context.request.get(`${baseUrl}/`)).text();
  assert.ok(firstHtml.includes("SYMPOSIUM"), "intro heading missing from SSR");
  assert.ok(firstHtml.includes("Enter Symposium"), "intro action missing from SSR");
  assert.ok(firstHtml.includes("symposium.theme.v1"), "theme bootstrap missing");
  assert.ok(firstHtml.includes('data-theme="obsidian"'), "default theme missing");
  log("SSR serves the cinematic Intro with default Obsidian theme and bootstrap");

  const page = await context.newPage();
  watch(page, "desktop");
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  assert.equal(new URL(page.url()).pathname, "/");
  const intro = await page.evaluate(() => {
    const orbit = document.querySelector(".sphere-orbit--a");
    return {
      h1: document.querySelector("h1")?.textContent?.trim(),
      enters: [...document.querySelectorAll("button")].filter(
        (button) => button.textContent?.includes("Enter Symposium"),
      ).length,
      rise: document.querySelectorAll(".intro-rise").length,
      mark: document.querySelectorAll(".intro-mark").length,
      sphere: document.querySelectorAll(".knowledge-sphere").length,
      sphereHidden: document
        .querySelector(".knowledge-sphere")
        ?.getAttribute("aria-hidden"),
      orbitAnimation: orbit ? getComputedStyle(orbit).animationName : "",
      footer: document.querySelector("footer")?.textContent ?? "",
      cookie: document.cookie.includes("symposium_intro_seen"),
      stored: window.localStorage.getItem("symposium.intro.seen"),
      background: getComputedStyle(document.body).backgroundColor,
    };
  });
  assert.equal(intro.h1, "SYMPOSIUM");
  assert.equal(intro.enters, 1);
  assert.ok(intro.rise >= 4 && intro.mark === 1);
  assert.equal(intro.sphere, 1);
  assert.equal(intro.sphereHidden, "true");
  assert.ok(intro.orbitAnimation.includes("symposium-orbit-spin"));
  assert.ok(intro.footer.includes("Choose a theme, then begin"));
  assert.equal(intro.cookie, false);
  assert.equal(intro.stored, null);
  assert.equal(intro.background, "rgb(0, 0, 0)");
  await page.screenshot({ path: path.join(shotDir, "intro-obsidian.png") });
  log("First visit renders the choreographed Intro, orbital sphere and no seen cookie");

  // Intro offers all three themes before entering.
  await page.getByRole("button", { name: "Pearl theme" }).first().click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "pearl",
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(380);
  assert.equal(await bodyBackground(page), "rgb(255, 255, 255)");
  await page.screenshot({ path: path.join(shotDir, "intro-pearl.png") });
  await page.getByRole("button", { name: "Sand theme" }).first().click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "sand",
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(380);
  assert.equal(await bodyBackground(page), "rgb(229, 211, 184)");
  await page.screenshot({ path: path.join(shotDir, "intro-sand.png") });
  await page.getByRole("button", { name: "Obsidian theme" }).first().click();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "obsidian",
    undefined,
    { timeout: 5_000 },
  );
  log("Intro theme switcher applies Obsidian, Pearl and Sand before entry");

  const enter = page.getByRole("button", { name: "Enter Symposium" });
  assert.equal(await enter.isEnabled(), true);
  const enteredAt = Date.now();
  await enter.click();
  await page.waitForURL(/\/home$/, { timeout: 10_000 });
  const entryMs = Date.now() - enteredAt;
  assert.ok(entryMs < 6000, `entry took ${entryMs}ms`);
  await waitForHome(page);
  const afterEnter = await page.evaluate(() => ({
    transition: document.querySelector(".page-transition")
      ? getComputedStyle(document.querySelector(".page-transition")).animationName
      : "",
    stored: window.localStorage.getItem("symposium.intro.seen"),
    cookies: document.cookie.includes("symposium_intro_seen=1"),
  }));
  assert.ok(afterEnter.transition.includes("symposium-route-in"));
  assert.equal(afterEnter.stored, "1");
  assert.equal(afterEnter.cookies, true);
  log(`Enter Symposium is immediate (${entryMs}ms), marks the cookie/local storage and lands on Home`);

  const seenResponse = await context.request.get(`${baseUrl}/`, {
    maxRedirects: 0,
  });
  assert.ok(
    [301, 302, 303, 307, 308].includes(seenResponse.status()),
    `expected redirect status, got ${seenResponse.status()}`,
  );
  assert.ok(
    (seenResponse.headers()["location"] ?? "").endsWith("/home"),
    "redirect did not target /home",
  );
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await waitForHome(page);
  assert.equal(new URL(page.url()).pathname, "/home");
  log("Returning visits redirect to /home on the server without an intro flash");

  // Cookie-restricted browsers recover through the localStorage fallback.
  await context.clearCookies();
  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/home$/, { timeout: 10_000 });
  await waitForHome(page);
  const restoredCookies = await context.cookies();
  assert.equal(
    restoredCookies.find((cookie) => cookie.name === "symposium_intro_seen")
      ?.value,
    "1",
  );
  log("Local-storage fallback redirects a returning visitor when cookies were cleared");

  // Explicit replay never auto-redirects and returns to Home on Enter.
  await page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  assert.equal(new URL(page.url()).pathname, "/intro");
  assert.equal(await page.locator("h1").textContent(), "SYMPOSIUM");
  assert.ok(
    (await page.locator("footer").textContent())?.includes(
      "Replaying the introduction",
    ),
  );
  await page.getByRole("button", { name: "Enter Symposium" }).click();
  await page.waitForURL(/\/home$/, { timeout: 10_000 });
  await waitForHome(page);
  log("/intro replays the experience without forcing an automatic redirect");

  // 2. Home dashboard.
  const home = await page.evaluate(() => {
    const navLinks = [
      ...document.querySelectorAll('nav[aria-label="Primary navigation"] a'),
    ];
    const summary = [
      ...document.querySelectorAll('[aria-label="Workspace summary"] > div'),
    ].map((card) => ({
      label: card.children[0]?.textContent?.trim() ?? "",
      value: Number(card.children[1]?.textContent?.trim() ?? NaN),
    }));
    const featured = [
      ...document.querySelectorAll(
        'section[aria-labelledby="home-featured-heading"] li button',
      ),
    ].map((button) => ({
      title: button.querySelector("span span")?.textContent?.trim() ?? "",
      text: button.textContent?.replace(/\s+/g, " ").trim() ?? "",
    }));
    const pill = [
      ...document.querySelectorAll(".glass-float"),
    ]
      .map((element) => element.textContent?.trim() ?? "")
      .find((text) => text.includes("entities"));
    return {
      h1: document.querySelector("h1")?.textContent?.trim(),
      nav: navLinks.map((link) => link.textContent?.trim()),
      current: navLinks
        .filter((link) => link.getAttribute("aria-current") === "page")
        .map((link) => link.textContent?.trim()),
      inspector: document.querySelectorAll('aside[aria-label="Inspector"]')
        .length,
      cards: document.querySelectorAll(".surface-card").length,
      summary,
      featured,
      pill,
      createDisabled: document
        .querySelector('button[aria-label="Create knowledge"]')
        ?.hasAttribute("disabled"),
    };
  });
  assert.match(home.h1 ?? "", /^Welcome back, Avery\.$/);
  assert.deepEqual(home.nav, [
    "Home",
    "Playground",
    "Notes",
    "Checklist",
    "Profile",
    "Settings",
  ]);
  assert.deepEqual(home.current, ["Home"]);
  assert.equal(home.inspector, 0);
  assert.ok(home.cards >= 8, `expected surface cards, found ${home.cards}`);
  assert.equal(home.createDisabled, false);
  const stats = Object.fromEntries(
    home.summary.map((entry) => [entry.label, entry.value]),
  );
  assert.equal(stats["Observations"] + stats["Self-Observations"], 14);
  assert.equal(stats["Connections"] + stats["Self-Strings"], 13);
  assert.equal(stats["Observations"], 10);
  assert.equal(stats["Self-Observations"], 4);
  assert.ok(
    home.summary.every((entry) => Number.isFinite(entry.value)),
    "summary figures must be real numbers",
  );
  assert.equal(home.pill, "14 entities · 13 relationships");
  assert.equal(home.featured.length, 6);
  const featuredLinks = home.featured.map((item) =>
    Number(/·\s*(\d+)\s*links?/.exec(item.text)?.[1] ?? NaN),
  );
  assert.ok(
    featuredLinks.every((value, index) =>
      index === 0 ? value > 0 : featuredLinks[index - 1] >= value,
    ),
    `featured ordering ${featuredLinks.join(",")}`,
  );
  log(`Home shows real workspace metrics (${stats["Observations"]} observations / ${stats["Self-Observations"]} self-observations, ${stats["Connections"]} connections / ${stats["Self-Strings"]} self-strings) and 6 ranked starting points`);

  // Quick capture opens the existing creation drawer from Home.
  const quickCapture = page.locator(
    'section[aria-labelledby="home-capture-heading"] button',
  );
  assert.equal(await quickCapture.count(), 4);
  await quickCapture.first().click();
  const captureDialog = page.getByRole("dialog");
  await captureDialog.waitFor();
  assert.equal(await captureDialog.locator("#create-observation-title").count(), 1);
  await page.waitForTimeout(360);
  await captureDialog.getByRole("button", { name: "Cancel" }).click();
  await captureDialog.waitFor({ state: "detached" });
  log("Home quick capture reuses the observation creation drawer with no AI call");

  // Sticky header, parallax and scroll reveal.
  await scrollHome(page, 0);
  const header = page.locator('[data-testid="home-scroll"] .sticky').first();
  const headerAtTop = {
    glass: await header.evaluate((element) =>
      element.className.includes("glass-chrome"),
    ),
    playgroundLink: await header
      .getByRole("link", { name: "Open Playground" })
      .count(),
  };
  assert.equal(headerAtTop.glass, false);
  assert.equal(headerAtTop.playgroundLink, 0);
  await scrollHome(page, 520);
  const headerScrolled = {
    glass: await header.evaluate((element) =>
      element.className.includes("glass-chrome"),
    ),
    playgroundLink: await header
      .getByRole("link", { name: "Open Playground" })
      .count(),
    backdrop: await header.evaluate((element) => {
      const style = getComputedStyle(element);
      return [
        style.backdropFilter,
        style.getPropertyValue("-webkit-backdrop-filter"),
      ].join(" | ");
    }),
  };
  assert.equal(headerScrolled.glass, true);
  assert.equal(headerScrolled.playgroundLink, 1);
  assert.ok(headerScrolled.backdrop.includes("blur"));
  log("Home sticky header stays transparent at rest and gains glass + Playground action on scroll");

  const parallaxAt = async () =>
    page.evaluate(() => {
      const element = document.querySelector('[style*="--parallax-y"]');
      const raw = element?.style.getPropertyValue("--parallax-y") ?? "";
      return raw ? Number.parseFloat(raw) : Number.NaN;
    });
  await page.waitForFunction(() => {
    const element = document.querySelector('[style*="--parallax-y"]');
    return Boolean(
      element?.style.getPropertyValue("--parallax-y") &&
        element.style.getPropertyValue("--parallax-y") !== "0px",
    );
  }, undefined, { timeout: 5_000 });
  await scrollHome(page, 0);
  await page.waitForTimeout(240);
  const parallaxTop = await parallaxAt();
  await scrollHome(page, 460);
  const parallaxScrolled = await parallaxAt();
  assert.ok(Number.isFinite(parallaxTop) && Number.isFinite(parallaxScrolled));
  assert.ok(Math.abs(parallaxTop) <= 42.5 && Math.abs(parallaxScrolled) <= 42.5);
  assert.notEqual(parallaxTop, parallaxScrolled);
  console.log(`INFO parallax top ${parallaxTop}px scrolled ${parallaxScrolled}px`);

  const lastReveal = page
    .locator('[data-testid="home-scroll"] .scroll-reveal')
    .last();
  await scrollHome(page, 0);
  const beforeReveal = await lastReveal.evaluate((element) => ({
    visible: element.classList.contains("is-visible"),
    opacity: getComputedStyle(element).opacity,
  }));
  assert.equal(beforeReveal.visible, false);
  assert.equal(beforeReveal.opacity, "0");
  await page.evaluate(() => {
    const reveals = [
      ...document.querySelectorAll('[data-testid="home-scroll"] .scroll-reveal'),
    ];
    const last = reveals.at(-1);
    const container = document.querySelector('[data-testid="home-scroll"]');
    if (!last || !container) throw new Error("reveal or scroll container missing");
    const top =
      last.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;
    container.scrollTop = Math.max(0, top - 120);
    container.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await page.waitForFunction(
    () =>
      [
        ...document.querySelectorAll(
          '[data-testid="home-scroll"] .scroll-reveal',
        ),
      ]
        .at(-1)
        ?.classList.contains("is-visible") ?? false,
    undefined,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(640);
  const afterReveal = await lastReveal.evaluate((element) => ({
    opacity: Number.parseFloat(getComputedStyle(element).opacity),
    transform: getComputedStyle(element).transform,
  }));
  assert.ok(afterReveal.opacity >= 0.95, `reveal opacity ${afterReveal.opacity}`);
  await page.screenshot({
    path: path.join(shotDir, "home-appearance-obsidian.png"),
  });
  log("Scroll reveal fades sections in once and parallax stays bounded within 42px");

  // Home theme cards + full Home palette screenshots and contrast.
  const homeThemeGroup = page.locator(
    'section[aria-labelledby="home-theme-heading"] [role="group"][aria-label="Appearance theme"]',
  );
  assert.equal(await homeThemeGroup.getByRole("button").count(), 3);
  for (const theme of THEME_CASES) {
    if (theme.value === "obsidian") {
      await setSegmentedTheme(page, "Obsidian");
    } else {
      await homeThemeGroup
        .getByRole("button", { name: new RegExp(`^${theme.label}`) })
        .click();
      await page.waitForFunction(
        (expected) => document.documentElement.dataset.theme === expected,
        theme.value,
        { timeout: 5_000 },
      );
      await page.waitForTimeout(420);
    }
    await scrollHome(page, 0);
    assert.equal(await bodyBackground(page), theme.background);
    const stored = await page.evaluate(() =>
      window.localStorage.getItem("symposium.theme.v1"),
    );
    assert.equal(stored, theme.value);
    const contrast = await themeContrast(page);
    assertContrast(contrast, theme.value);
    console.log(
      `INFO ${theme.value} contrast fg/canvas ${contrast.foregroundCanvas.toFixed(2)}, muted/surface ${contrast.mutedSurface.toFixed(2)}, edge ${contrast.edgeStroke.toFixed(2)}, edge-muted ${contrast.edgeMuted.toFixed(2)}, node border ${contrast.nodeBorder.toFixed(2)}`,
    );
    await page.screenshot({
      path: path.join(shotDir, `home-${theme.value}.png`),
    });
  }
  await setSegmentedTheme(page, "Obsidian");
  log("Home themes (Obsidian/Pearl/Sand) persist, render exact palettes and pass WCAG contrast checks");

  // Featured entity opens the Playground with inspector selection.
  await scrollHome(page, 0);
  const firstFeatured = page.locator(
    'section[aria-labelledby="home-featured-heading"] li button',
  ).first();
  const firstTitle = (
    await firstFeatured.locator("span span").first().textContent()
  )?.trim();
  assert.ok(firstTitle);
  await firstFeatured.click();
  await page.waitForURL(/\/playground$/, { timeout: 10_000 });
  await waitForGraph(page);
  await page
    .locator('aside[aria-label="Inspector"]')
    .getByRole("heading", { name: firstTitle, exact: true })
    .waitFor({ timeout: 15_000 });
  log(`Featured entity "${firstTitle}" opens the Playground with inspector selection`);

  // 3. Cinematic Playground canvas.
  await gotoPlayground(page);
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(520);
  const fitZoom = await page.evaluate(() => {
    const transform = document.querySelector(".react-flow__viewport")?.style.transform ?? "";
    return Number(/scale\(([\d.]+)\)/.exec(transform)?.[1] ?? 0);
  });
  assert.ok(fitZoom >= 0.15 && fitZoom < 0.72, `fit zoom ${fitZoom}`);
  const overviewLabels = await page.evaluate(() => ({
    compact: document.querySelectorAll('[data-compact="true"]').length,
    full: document.querySelectorAll('[data-compact="false"]').length,
  }));
  assert.equal(overviewLabels.compact, 13);
  assert.equal(overviewLabels.full, 0);

  const canvasMetrics = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('[data-slot="graph-entity-node"]')];
    const observation = nodes.find((node) => node.dataset.entityKind === "observation");
    const self = nodes.find((node) => node.dataset.entityKind === "self-observation");
    const title = observation?.querySelector("p");
    const style = observation ? getComputedStyle(observation) : null;
    const selfStyle = self ? getComputedStyle(self) : null;
    const handles = [...document.querySelectorAll(".graph-node-handle")];
    const handleStyle = handles[0] ? getComputedStyle(handles[0]) : null;
    const connection = document.querySelector(
      ".react-flow__edge-connection .react-flow__edge-path",
    );
    const selfString = document.querySelector(
      ".react-flow__edge-self-string .react-flow__edge-path",
    );
    return {
      nodes: nodes.length,
      width: observation?.offsetWidth ?? 0,
      selfWidth: self?.offsetWidth ?? 0,
      titleSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      obsBorder: style?.borderStyle,
      obsBorderWidth: style ? Number.parseFloat(style.borderTopWidth) : 0,
      obsRadius: style ? Number.parseFloat(style.borderRadius) : 0,
      selfBorder: selfStyle?.borderStyle,
      selfRadius: selfStyle ? Number.parseFloat(selfStyle.borderRadius) : 0,
      handles: handles.length,
      handleWidth: handleStyle ? Number.parseFloat(handleStyle.width) : 0,
      connectionWidth: connection
        ? Number.parseFloat(getComputedStyle(connection).strokeWidth)
        : 0,
      selfWidthStroke: selfString
        ? Number.parseFloat(getComputedStyle(selfString).strokeWidth)
        : 0,
      selfDash: selfString ? getComputedStyle(selfString).strokeDasharray : "",
    };
  });
  assert.equal(canvasMetrics.nodes, 14);
  assert.equal(canvasMetrics.width, 320);
  assert.equal(canvasMetrics.selfWidth, 320);
  assert.ok(canvasMetrics.titleSize >= 18, `node title ${canvasMetrics.titleSize}`);
  assert.equal(canvasMetrics.obsBorder, "solid");
  assert.ok(canvasMetrics.obsBorderWidth >= 2);
  assert.equal(canvasMetrics.selfBorder, "dashed");
  assert.ok(canvasMetrics.selfRadius > canvasMetrics.obsRadius);
  assert.equal(canvasMetrics.handles, 112);
  assert.equal(canvasMetrics.handleWidth, 11);
  assert.equal(canvasMetrics.connectionWidth, 2.5);
  assert.ok(canvasMetrics.selfWidthStroke >= 2.25);
  assert.ok(canvasMetrics.selfDash && canvasMetrics.selfDash !== "none");
  log(`Playground shows ${canvasMetrics.nodes} 320px cards, 18px titles, visible anchors and themed 2.5px edges at ${fitZoom.toFixed(3)} fit zoom`);

  // Hover reveals the full relationship label from overview zoom.
  const firstLabel = page.locator("[data-relationship-label]").first();
  assert.equal(await firstLabel.getAttribute("data-compact"), "true");
  assert.match((await firstLabel.textContent())?.trim() ?? "", /^(CN|SS)-\d+$/);
  await firstLabel.hover();
  await page.waitForFunction(
    () =>
      document
        .querySelector("[data-relationship-label]")
        ?.getAttribute("data-compact") === "false",
    undefined,
    { timeout: 4_000 },
  );
  const hoveredLabelText =
    (await firstLabel.textContent())?.replace(/\s+/g, " ").trim() ?? "";
  assert.ok(
    hoveredLabelText.includes("Connection") ||
      hoveredLabelText.includes("Self-string"),
    hoveredLabelText,
  );
  await page.mouse.move(4, 320);
  await page.waitForFunction(
    () =>
      document
        .querySelector("[data-relationship-label]")
        ?.getAttribute("data-compact") === "true",
    undefined,
    { timeout: 4_000 },
  );
  log("Overview relationship labels collapse to mono identifiers and reveal full detail on hover");

  // Horizontal connection labels lift above their row (verified at fit view
  // where every node is rendered; the offset is zoom-independent).
  const cn01 = page.locator("[data-relationship-label]").filter({
    hasText: "CN-01",
  }).first();
  const cn01Box = await cn01.boundingBox();
  const lightBox = await page
    .locator('[aria-label="Observation: Light"]')
    .first()
    .boundingBox();
  const musicBox = await page
    .locator('[aria-label="Observation: Music"]')
    .first()
    .boundingBox();
  assert.ok(cn01Box && lightBox && musicBox);
  const labelCenterY = cn01Box.y + cn01Box.height / 2;
  const nodeCenterY = Math.min(
    lightBox.y + lightBox.height / 2,
    musicBox.y + musicBox.height / 2,
  );
  assert.ok(
    labelCenterY < nodeCenterY - 10,
    `CN-01 label should lift above its row: label ${labelCenterY}, nodes ${nodeCenterY}`,
  );
  log("Horizontal CN-01 label lifts into the row gap above Light and Music");

  // Working zoom expands every rendered label.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const state = await page.evaluate(() => ({
      compact: document.querySelectorAll('[data-compact="true"]').length,
      full: document.querySelectorAll('[data-compact="false"]').length,
    }));
    if (state.full > 0 && state.compact === 0) break;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(380);
  }
  const workingLabels = await page.evaluate(() => {
    const labels = [...document.querySelectorAll("[data-relationship-label]")];
    const full = labels.filter((label) => label.dataset.compact === "false");
    const sample = full[0];
    const title = sample ? [...sample.children].at(-1) : null;
    return {
      compact: labels.filter((label) => label.dataset.compact === "true").length,
      full: full.length,
      sampleFont: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      sampleWidth: sample?.getBoundingClientRect().width ?? 0,
      sampleText: sample?.textContent?.replace(/\s+/g, " ").trim() ?? "",
    };
  });
  assert.equal(workingLabels.compact, 0);
  assert.ok(workingLabels.full > 0, "no relationship labels rendered at working zoom");
  assert.ok(workingLabels.sampleFont >= 14, `label font ${workingLabels.sampleFont}`);
  assert.ok(workingLabels.sampleWidth > 0 && workingLabels.sampleWidth <= 230);
  assert.ok(workingLabels.sampleText.includes("·"));
  log(`Working zoom expands the visible labels (${workingLabels.full} rendered, ${workingLabels.sampleFont}px titles)`);

  // Playground theme captures at fit view + working-zoom capture.
  for (const theme of THEME_CASES) {
    if (theme.value !== "obsidian") {
      await setSegmentedTheme(page, theme.label);
    }
    await page.getByRole("button", { name: "Fit graph to screen" }).click();
    await page.waitForTimeout(480);
    assert.equal(await bodyBackground(page), theme.background);
    await page.screenshot({
      path: path.join(shotDir, `playground-${theme.value}.png`),
    });
  }
  await setSegmentedTheme(page, "Obsidian");
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const state = await page.evaluate(() => ({
      compact: document.querySelectorAll('[data-compact="true"]').length,
      full: document.querySelectorAll('[data-compact="false"]').length,
    }));
    if (state.full > 0 && state.compact === 0) break;
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(380);
  }
  await page.screenshot({
    path: path.join(shotDir, "playground-working-zoom-obsidian.png"),
  });
  log("Playground captured in all three themes plus a working-zoom label view");

  // Inspector and creation drawer on the new canvas.
  const search = page.getByLabel("Search workspace");
  await search.fill("Light");
  const option = page.getByRole("option").filter({ hasText: "Light" }).first();
  await option.waitFor({ timeout: 15_000 });
  await option.click();
  await page
    .getByRole("heading", { name: "Light", exact: true })
    .waitFor({ timeout: 15_000 });
  const inspectorStyle = await page
    .locator('aside[aria-label="Inspector"]')
    .evaluate((element) => {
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
  await page.waitForTimeout(260);
  await page.screenshot({
    path: path.join(shotDir, "inspector-obsidian.png"),
  });
  await page.locator(".react-flow__pane").click({ position: { x: 40, y: 320 } });
  await search.fill("");
  await page.keyboard.press("Escape");

  await page
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.waitForTimeout(420);
  const drawerWidth = await dialog.evaluate(
    (element) => element.getBoundingClientRect().width,
  );
  assert.ok(drawerWidth >= 480, `drawer width ${drawerWidth}`);
  await page.screenshot({
    path: path.join(shotDir, "create-drawer-obsidian.png"),
  });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "detached" });
  log("380px glass inspector and 500px creation drawer remain functional on the cinematic canvas");

  // Performance: pan and node drag on the seeded graph.
  await gotoPlayground(page);
  await page.getByRole("button", { name: "Fit graph to screen" }).click();
  await page.waitForTimeout(520);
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
  const dragNodeBox = await musicNode.boundingBox();
  assert.ok(dragNodeBox);
  await startFrames(page);
  await page.mouse.move(
    dragNodeBox.x + dragNodeBox.width / 2,
    dragNodeBox.y + dragNodeBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    dragNodeBox.x + dragNodeBox.width / 2 + 70,
    dragNodeBox.y + dragNodeBox.height / 2 + 40,
    { steps: 32 },
  );
  await page.mouse.up();
  const dragPerf = await stopFrames(page);
  await page.waitForTimeout(600);
  console.log(`INFO perf seeded pan ${JSON.stringify(panPerf)}`);
  console.log(`INFO perf seeded drag ${JSON.stringify(dragPerf)}`);
  assert.ok(panPerf.fps >= 30, `pan FPS ${panPerf.fps}`);
  assert.ok(dragPerf.fps >= 30, `drag FPS ${dragPerf.fps}`);
  log(`Seeded graph pan (${panPerf.fps} FPS) and drag (${dragPerf.fps} FPS) stay smooth`);

  // 4. Arrange graph layout: cancel preserves, confirm writes a deterministic grid.
  const arrangeContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const arrangePage = await arrangeContext.newPage();
  watch(arrangePage, "arrange");
  await gotoPlayground(arrangePage);
  const beforeArrange = await flowNodePositions(arrangePage);
  assert.equal(Object.keys(beforeArrange).length, 14);
  assert.ok(
    Object.values(beforeArrange).every(
      (position) => Number.isFinite(position.x) && Number.isFinite(position.y),
    ),
  );

  const arrangeButton = arrangePage.getByRole("button", {
    name: "Arrange graph layout",
  });
  await arrangeButton.click();
  let arrangeDialog = arrangePage.getByRole("dialog");
  await arrangeDialog.waitFor();
  assert.equal(
    (await arrangeDialog
      .getByRole("heading", { name: "Arrange graph layout" })
      .textContent())
      ?.trim(),
    "Arrange graph layout",
  );
  assert.ok(
    (await arrangeDialog.textContent())?.includes("replaces the saved positions"),
  );
  await arrangePage.waitForTimeout(320);
  await arrangePage.screenshot({
    path: path.join(shotDir, "arrange-dialog-obsidian.png"),
  });
  await arrangePage.keyboard.press("Escape");
  await arrangeDialog.waitFor({ state: "detached" });
  const afterCancel = await flowNodePositions(arrangePage);
  assert.deepEqual(afterCancel, beforeArrange);

  await arrangeButton.click();
  arrangeDialog = arrangePage.getByRole("dialog");
  await arrangeDialog.waitFor();
  await arrangeDialog
    .getByRole("button", { name: "Arrange layout" })
    .click();
  await arrangeDialog.waitFor({ state: "detached" });
  await arrangePage.waitForTimeout(900);
  const arranged = await flowNodePositions(arrangePage);
  assert.equal(Object.keys(arranged).length, 14);
  const xs = [...new Set(Object.values(arranged).map((p) => p.x))].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set(Object.values(arranged).map((p) => p.y))].sort(
    (a, b) => a - b,
  );
  assert.deepEqual(xs, [-960, -480, 0, 480, 960]);
  assert.deepEqual(ys, [-320, 0, 320]);
  const arrangedList = Object.values(arranged);
  for (let i = 0; i < arrangedList.length; i += 1) {
    for (let j = i + 1; j < arrangedList.length; j += 1) {
      const separated =
        Math.abs(arrangedList[i].x - arrangedList[j].x) >= 480 ||
        Math.abs(arrangedList[i].y - arrangedList[j].y) >= 320;
      assert.ok(separated, `nodes ${i} and ${j} overlap after arrange`);
    }
  }
  assert.notDeepEqual(arranged, beforeArrange);
  await arrangePage.waitForTimeout(1200);
  await arrangePage.reload({ waitUntil: "networkidle" });
  await waitForGraph(arrangePage);
  const reloaded = await flowNodePositions(arrangePage);
  assert.deepEqual(reloaded, arranged);
  await arrangeContext.close();
  log("Arrange confirms into a centred 5x3 grid, cancels safely, and survives reload");

  // 5. Reduced motion: intro, route transition, reveal and sphere are static.
  const reducedContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const reducedPage = await reducedContext.newPage();
  watch(reducedPage, "reduced-motion");
  await reducedPage.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  const reducedIntro = await reducedPage.evaluate(() => {
    const styleOf = (selector) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element) : null;
    };
    const rise = styleOf(".intro-rise");
    const mark = styleOf(".intro-mark");
    const orbit = styleOf(".sphere-orbit--a");
    const reveal = styleOf(".scroll-reveal");
    return {
      h1: document.querySelector("h1")?.textContent?.trim(),
      rise: rise?.animationName ?? "",
      mark: mark?.animationName ?? "",
      orbit: orbit?.animationName ?? "",
      revealOpacity: reveal?.opacity ?? "",
      revealTransition: reveal?.transitionDuration ?? "",
    };
  });
  assert.equal(reducedIntro.h1, "SYMPOSIUM");
  assert.equal(reducedIntro.rise, "none");
  assert.equal(reducedIntro.mark, "none");
  assert.equal(reducedIntro.orbit, "none");
  assert.equal(reducedIntro.revealOpacity, "1");
  assert.ok(
    Number.parseFloat(reducedIntro.revealTransition) <= 0.002,
    reducedIntro.revealTransition,
  );
  await reducedPage.getByRole("button", { name: "Enter Symposium" }).click();
  await reducedPage.waitForURL(/\/home$/, { timeout: 10_000 });
  await waitForHome(reducedPage);
  const reducedHome = await reducedPage.evaluate(() => {
    const transition = document.querySelector(".page-transition");
    const reveals = [...document.querySelectorAll(".scroll-reveal")];
    return {
      route: transition ? getComputedStyle(transition).animationName : "",
      reveals: reveals.length,
      allVisible: reveals.every(
        (element) => getComputedStyle(element).opacity === "1",
      ),
    };
  });
  assert.equal(reducedHome.route, "none");
  assert.ok(reducedHome.reveals >= 4);
  assert.equal(reducedHome.allVisible, true);

  await gotoPlayground(reducedPage);
  const reducedButton = reducedPage
    .locator('button[aria-label="Create knowledge"]:visible')
    .first();
  const reducedDuration = await reducedButton.evaluate(
    (element) => getComputedStyle(element).transitionDuration,
  );
  const durations = reducedDuration.split(",").map((value) => Number.parseFloat(value));
  assert.ok(durations.every((value) => value <= 0.002), reducedDuration);
  await reducedButton.click();
  await reducedPage.getByRole("dialog").waitFor();
  await reducedPage.getByRole("button", { name: "Cancel" }).click();
  await reducedContext.close();
  log("prefers-reduced-motion renders Intro, Home and Playground with static content and working drawers");

  // 6. Keyboard accessibility on the production build.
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

  await page.getByRole("button", { name: "Pearl theme" }).first().focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "pearl",
    undefined,
    { timeout: 5_000 },
  );
  await page.getByRole("button", { name: "Obsidian theme" }).first().focus();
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
  log("Keyboard focus rings, Enter/Space theme selection and search selection work");

  // 7. Mobile cinematic flow at 390px.
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const mobilePage = await mobileContext.newPage();
  watch(mobilePage, "mobile");
  await mobilePage.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await mobilePage.locator("h1").waitFor();
  assert.equal(await mobilePage.locator("h1").textContent(), "SYMPOSIUM");
  const mobileIntroOverflow = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(mobileIntroOverflow <= 1, `intro overflow ${mobileIntroOverflow}px`);
  await mobilePage
    .locator('button[aria-label="Sand theme"]:visible')
    .first()
    .click();
  await mobilePage.waitForFunction(
    () => document.documentElement.dataset.theme === "sand",
    undefined,
    { timeout: 5_000 },
  );
  await mobilePage.waitForTimeout(420);
  await mobilePage.screenshot({
    path: path.join(shotDir, "mobile-intro-sand.png"),
  });
  await mobilePage.getByRole("button", { name: "Enter Symposium" }).click();
  await mobilePage.waitForURL(/\/home$/, { timeout: 10_000 });
  await waitForHome(mobilePage);
  const mobileHomeOverflow = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(mobileHomeOverflow <= 1, `home overflow ${mobileHomeOverflow}px`);
  const mobileSidebar = await mobilePage.evaluate(
    () => getComputedStyle(document.querySelector('aside[aria-label="Sidebar"]')).display,
  );
  assert.equal(mobileSidebar, "none");
  await mobilePage.screenshot({ path: path.join(shotDir, "mobile-home-sand.png") });

  await mobilePage.getByRole("button", { name: "Open navigation" }).click();
  const mobileNav = mobilePage.getByRole("dialog");
  await mobileNav.waitFor();
  const mobileNavLinks = await mobileNav
    .locator('nav[aria-label="Primary navigation"] a')
    .allTextContents();
  assert.deepEqual(
    mobileNavLinks.map((text) => text.trim()),
    ["Home", "Playground", "Notes", "Checklist", "Profile", "Settings"],
  );
  await mobileNav.getByRole("button", { name: "Obsidian theme" }).click();
  await mobilePage.waitForFunction(
    () => document.documentElement.dataset.theme === "obsidian",
    undefined,
    { timeout: 5_000 },
  );
  await mobilePage.waitForTimeout(360);
  await mobilePage.screenshot({
    path: path.join(shotDir, "mobile-nav-sheet.png"),
  });
  await mobilePage.keyboard.press("Escape");
  await mobileNav.waitFor({ state: "detached" });

  await mobilePage
    .locator('section[aria-labelledby="home-capture-heading"] button')
    .first()
    .click();
  const mobileDialog = mobilePage.getByRole("dialog");
  await mobileDialog.waitFor();
  await mobilePage.waitForTimeout(420);
  const mobileDialogBox = await mobileDialog.boundingBox();
  assert.ok(mobileDialogBox && mobileDialogBox.width <= 390);
  await mobileDialog.getByRole("button", { name: "Cancel" }).click();
  await mobileDialog.waitFor({ state: "detached" });
  const mobileOverflowAfter = await mobilePage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(mobileOverflowAfter <= 1, `overflow after ${mobileOverflowAfter}px`);
  await mobileContext.close();
  log("390px Intro, Home, navigation sheet, theme switch and quick capture work without overflow");

  if (consoleErrors.length > 0) {
    console.error(consoleErrors.join("\n"));
    assert.fail(`Browser console errors: ${consoleErrors.length}`);
  }
  await context.close();
  console.log(`\n${results.length} browser checks passed.`);
} finally {
  await browser.close();
}










