import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

/**
 * Final FE-03 regression gate: all three themes, navigation, animations,
 * existing entity management and browser console/hydration error capture.
 * Runs against a built production server (`next build && next start -p 3100`).
 */
const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const THEME_STORAGE_KEY = "symposium.theme.v1";
const INTRO_COOKIE = "symposium_intro_seen";

const THEME_CASES = [
  { value: "obsidian", label: "Obsidian", background: "rgb(0, 0, 0)" },
  { value: "pearl", label: "Pearl", background: "rgb(255, 255, 255)" },
  { value: "sand", label: "Sand", background: "rgb(229, 211, 184)" },
];

const NAVIGATION = [
  { href: "/home", heading: null },
  { href: "/playground", heading: null },
  { href: "/notes", heading: "Research notebook" },
  { href: "/checklist", heading: "Research tracking" },
  { href: "/profile", heading: "Researcher identity" },
  { href: "/settings", heading: "Workspace configuration" },
];

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const consoleIssues = [];
const log = (message) => {
  results.push(message);
  console.log(`PASS ${message}`);
};

function watch(page, label) {
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") {
      consoleIssues.push(`${label}: console error: ${text}`);
    }
    if (/hydrat/i.test(text)) {
      consoleIssues.push(`${label}: hydration message: ${text}`);
    }
  });
  page.on("pageerror", (error) => {
    consoleIssues.push(`${label}: page error: ${error.message}`);
  });
}

function watchContext(context, label) {
  context.on("page", (page) => watch(page, label));
}

async function waitForHome(page) {
  await page
    .getByRole("heading", { level: 1, name: /^Welcome back, / })
    .waitFor({ timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const summary = document.querySelector('[aria-label="Workspace summary"]');
      return Boolean(summary) && !summary.textContent.includes("—");
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function waitForGraph(page, nodes = null, relationships = null) {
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

  if (nodes === null || relationships === null) return;

  const counts = await page
    .locator('[aria-label="Graph counts"]')
    .first()
    .evaluate((element) => element.textContent.replace(/\s+/g, " ").trim());
  assert.equal(
    counts,
    `${nodes} nodes · ${relationships} relationships`,
    `expected ${nodes} nodes / ${relationships} relationships, saw "${counts}"`,
  );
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

async function activeHeading(page) {
  return (await page.locator("h1:visible").first().textContent())?.trim() ?? "";
}

async function readIntroSnapshot(page) {
  return page.evaluate((storageKey) => {
    const mark = document.querySelector(".intro-mark");
    const rises = [...document.querySelectorAll(".intro-rise")];
    const sphere = document.querySelector(".knowledge-sphere");
    const orbit = document.querySelector(".sphere-orbit--a");
    const svg =
      sphere?.tagName.toLowerCase() === "svg" ? sphere : sphere?.querySelector("svg");
    const numbers = [];
    for (const element of svg?.querySelectorAll("*") ?? []) {
      for (const attribute of element.attributes) {
        if (attribute.name === "transform") {
          for (const match of attribute.value.matchAll(/-?\d+(?:\.\d+)?/g)) {
            numbers.push(match[0]);
          }
          continue;
        }
        if (/^-?\d+(?:\.\d+)?$/.test(attribute.value)) {
          numbers.push(attribute.value);
        }
      }
    }
    return {
      theme: document.documentElement.dataset.theme,
      storedTheme: window.localStorage.getItem(storageKey),
      background: getComputedStyle(document.body).backgroundColor,
      markAnimation: mark ? getComputedStyle(mark).animationName : null,
      riseAnimations: rises.map((el) => getComputedStyle(el).animationName),
      spherePaused: sphere?.getAttribute("data-paused") ?? null,
      orbitAnimation: orbit ? getComputedStyle(orbit).animationName : null,
      orbitTransform: orbit ? getComputedStyle(orbit).transform : null,
      coordinates: numbers,
      cookie: document.cookie,
    };
  }, THEME_STORAGE_KEY);
}

async function runThemeScenario(theme) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  watchContext(context, theme.label);
  await context.addInitScript(
    ({ key, value }) => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Storage can be unavailable; the scenario still exercises the default.
      }
    },
    { key: THEME_STORAGE_KEY, value: theme.value },
  );
  const page = await context.newPage();

  // 1. Fresh first visit: cinematic intro in the persisted theme.
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  assert.equal(await activeHeading(page), "SYMPOSIUM");
  const intro = await readIntroSnapshot(page);
  assert.equal(intro.theme, theme.value, "intro theme");
  assert.equal(intro.storedTheme, theme.value, "stored theme");
  assert.equal(intro.background, theme.background, "intro canvas colour");
  assert.match(intro.markAnimation ?? "", /symposium-intro-mark/);
  assert.ok(intro.riseAnimations.length >= 3, "intro rise choreography");
  assert.ok(
    intro.riseAnimations.every((name) => name.includes("symposium-intro-rise")),
    `intro rise animations: ${intro.riseAnimations.join(", ")}`,
  );
  assert.equal(intro.spherePaused, "false");
  assert.match(intro.orbitAnimation ?? "", /symposium-orbit-spin/);
  assert.ok(intro.coordinates.length > 50, "sphere geometry sampled");
  assert.ok(
    intro.coordinates.every(
      (value) => /^-?\d+(\.\d{1,3})?$/.test(value) && !/^-0(\.0+)?$/.test(value),
    ),
    "sphere coordinates normalized to three decimals",
  );
  assert.ok(!intro.cookie.includes(INTRO_COOKIE), "no intro cookie yet");
  await page.waitForTimeout(420);
  const orbitLater = await page.evaluate(
    () => getComputedStyle(document.querySelector(".sphere-orbit--a")).transform,
  );
  assert.notEqual(intro.orbitTransform, orbitLater, "orbital sphere animates");
  log(
    `${theme.label}: Intro renders choreography, orbital sphere, ${intro.coordinates.length} normalized coordinates and no hydration drift`,
  );

  // 2. Enter -> Home with route transition, metrics, parallax and scroll reveal.
  await page.getByRole("button", { name: "Enter Symposium" }).click();
  await page.waitForURL(/\/home$/);
  await waitForHome(page);
  const home = await page.evaluate(() => {
    const transition = document.querySelector(".page-transition");
    const reveals = [
      ...document.querySelectorAll('[data-testid="home-scroll"] .scroll-reveal'),
    ];
    const metrics = [
      ...document.querySelectorAll('[aria-label="Workspace summary"] .numeric'),
    ].map((element) => element.textContent.trim());
    return {
      transitionAnimation: transition
        ? getComputedStyle(transition).animationName
        : null,
      revealCount: reveals.length,
      lastRevealVisible: reveals.at(-1)?.classList.contains("is-visible"),
      metrics,
    };
  });
  assert.equal(
    home.transitionAnimation?.includes("symposium-route-in"),
    true,
    `route transition: ${home.transitionAnimation}`,
  );
  assert.ok(home.revealCount >= 2, `scroll reveal elements: ${home.revealCount}`);
  assert.equal(home.lastRevealVisible, false, "below-fold reveal starts hidden");
  assert.deepEqual(home.metrics, ["10", "4", "8", "5"]);

  const parallaxAt = async () =>
    page.evaluate(() => {
      const element = document.querySelector('[style*="--parallax-y"]');
      const raw = element?.style.getPropertyValue("--parallax-y") ?? "";
      return raw ? Number.parseFloat(raw) : Number.NaN;
    });
  await scrollHome(page, 0);
  await page.waitForTimeout(240);
  const parallaxTop = await parallaxAt();
  await scrollHome(page, 460);
  const parallaxScrolled = await parallaxAt();
  assert.ok(Number.isFinite(parallaxTop) && Number.isFinite(parallaxScrolled));
  assert.ok(
    Math.abs(parallaxTop) <= 42.5 && Math.abs(parallaxScrolled) <= 42.5,
    "parallax stays within 42px",
  );
  assert.notEqual(parallaxTop, parallaxScrolled);
  await page.evaluate(() => {
    const reveals = [
      ...document.querySelectorAll('[data-testid="home-scroll"] .scroll-reveal'),
    ];
    const last = reveals.at(-1);
    const container = document.querySelector('[data-testid="home-scroll"]');
    if (!last || !container) {
      throw new Error("reveal or scroll container missing");
    }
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
  log(
    `${theme.label}: Home loads real metrics, route transition, bounded parallax (${parallaxTop}px -> ${parallaxScrolled}px) and scroll reveal`,
  );

  // 3. Navigation across every primary destination.
  const sidebarHrefs = await page
    .locator('nav[aria-label="Primary navigation"] a:visible')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  assert.deepEqual(
    sidebarHrefs,
    NAVIGATION.map((item) => item.href),
    "primary navigation order",
  );

  for (const item of NAVIGATION) {
    await page
      .locator(
        `nav[aria-label="Primary navigation"] a[href="${item.href}"]:visible`,
      )
      .first()
      .click();
    await page.waitForURL(new RegExp(`${item.href}$`));
    await page.waitForFunction(
      (href) =>
        document
          .querySelector(
            `nav[aria-label="Primary navigation"] a[href="${href}"]:not([hidden])`,
          )
          ?.getAttribute("aria-current") === "page",
      item.href,
      { timeout: 5_000 },
    );
    if (item.href === "/home") {
      await waitForHome(page);
      assert.match(await activeHeading(page), /^Welcome back, /);
    } else if (item.href === "/playground") {
      await waitForGraph(page, 14, 13);
      assert.equal(await page.locator("h1:visible").count(), 0);
    } else {
      assert.equal(await activeHeading(page), item.heading);
      if (item.href === "/settings") {
        assert.ok(
          (await page
            .locator("button:visible")
            .filter({ hasText: /Obsidian|Pearl|Sand/ })
            .count()) >= 3,
          "settings theme cards",
        );
      }
    }
  }
  log(
    `${theme.label}: primary navigation reaches ${NAVIGATION.map((item) => item.href).join(", ")} with correct active state`,
  );

  // 4. Returning visitor: real 307 from the request boundary and replay route.
  await context.addCookies([{ name: INTRO_COOKIE, value: "1", url: baseUrl }]);
  const boundary = await context.request.get(`${baseUrl}/`, {
    maxRedirects: 0,
  });
  assert.equal(boundary.status(), 307, "returning visitor 307");
  assert.equal(
    new URL(boundary.headers().location, baseUrl).pathname,
    "/home",
    "307 target",
  );
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await waitForHome(page);
  assert.match(page.url(), /\/home$/);

  await page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
  assert.match(page.url(), /\/intro$/);
  assert.equal(await activeHeading(page), "SYMPOSIUM");
  log(
    `${theme.label}: returning visit 307s to Home and /intro replays without redirect`,
  );

  // 5. Existing entity management: create, edit and archive an Observation.
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await waitForGraph(page, 14, 13);

  const title = `Regression ${theme.label} ${Date.now()}`;
  await page
    .locator('button[aria-label="Create knowledge"]:visible')
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.locator("#create-observation-title").fill(title);
  await dialog
    .locator("#create-observation-summary")
    .fill("Final regression verification");
  await dialog.locator("#create-observation-dimension").fill("verification");
  await dialog.locator("#create-observation-tags").fill("regression");
  await dialog.locator("#create-observation-tags").press("Enter");
  await dialog.getByRole("button", { name: "Create Observation" }).click();
  await dialog.waitFor({ state: "detached", timeout: 20_000 });
  await waitForGraph(page, 15, 13);
  await page
    .getByRole("heading", { name: title })
    .waitFor({ timeout: 10_000 });

  const editedTitle = `${title} edited`;
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.waitFor();
  await editDialog.locator("#edit-title").fill(editedTitle);
  await editDialog.locator("#edit-summary").fill("Edited by final regression");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await editDialog.waitFor({ state: "detached", timeout: 20_000 });
  await page
    .getByRole("heading", { name: editedTitle })
    .waitFor({ timeout: 10_000 });

  await page.getByRole("button", { name: "Archive", exact: true }).click();
  const archiveDialog = page.getByRole("dialog");
  await archiveDialog.waitFor();
  await archiveDialog.getByRole("button", { name: "Archive…" }).click();
  await archiveDialog.getByRole("button", { name: "Confirm archive" }).click();
  await archiveDialog.waitFor({ state: "detached", timeout: 20_000 });
  await waitForGraph(page, 14, 13);
  assert.equal(
    await page.getByRole("heading", { name: editedTitle }).count(),
    0,
    "archived node removed",
  );
  log(
    `${theme.label}: entity management create -> edit -> archive round-trips without AI or data loss`,
  );

  const issues = consoleIssues.filter((issue) =>
    issue.startsWith(`${theme.label}:`),
  );
  assert.deepEqual(
    issues,
    [],
    `${theme.label} browser console issues:\n${issues.join("\n")}`,
  );
  log(
    `${theme.label}: zero browser console errors, page errors or hydration warnings`,
  );

  await context.close();
}

try {
  for (const theme of THEME_CASES) {
    await runThemeScenario(theme);
  }

  if (consoleIssues.length > 0) {
    console.error(consoleIssues.join("\n"));
    assert.fail(`Browser console issues: ${consoleIssues.length}`);
  }

  console.log(`\n${results.length} final regression checks passed.`);
} finally {
  await browser.close();
}
