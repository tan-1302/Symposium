import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import { chromium } from "@playwright/test";

/**
 * Consolidated UI refinement browser verification.
 * Covers sign-in discoverability, profile/settings scrolling, shared shell
 * scrolling, dialog scroll-lock cleanup, theme tokens, reduced motion,
 * keyboard navigation, Stage 2 locked-state privacy, redesigned interactions
 * and responsive layouts. It does not replace the existing milestone suites.
 */

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3000";
const evidenceDir = path.resolve(
  process.env.UI_REFINEMENT_EVIDENCE_DIR ??
    "../Symposium-verification-evidence/ui-refinement/verification",
);
fs.mkdirSync(evidenceDir, { recursive: true });

const THEME_KEY = "symposium.theme.v1";
const INTRO_COOKIE = "symposium_intro_seen";
const LOCKED_OBSERVATION = "10000000-0000-4000-8000-000000000001";
const CANARY = "STAGE2_CANARY_DO_NOT_LEAK";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
function log(name) {
  results.push(name);
  console.log(`PASS ${name}`);
}

async function newPage(options = {}) {
  const {
    theme = "obsidian",
    viewport = { width: 1440, height: 900 },
    reducedMotion = "no-preference",
    introSeen = true,
  } = options;
  const context = await browser.newContext({ viewport, reducedMotion });
  await context.addInitScript(
    ({ key, value }) => {
      try {
        if (window.localStorage.getItem(key) === null) {
          window.localStorage.setItem(key, value);
        }
      } catch {}
    },
    { key: THEME_KEY, value: theme },
  );
  if (introSeen) {
    await context.addCookies([
      { name: INTRO_COOKIE, value: "1", url: baseUrl },
    ]);
  }
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return { context, page, errors };
}

async function signOut(page) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (await page.getByTestId("login-sign-out").isVisible().catch(() => false)) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(600);
  }
  await page.getByTestId("login-email").waitFor({ timeout: 15000 });
}

async function signInDemo(page, username = "avery.chen") {
  await signOut(page);
  await page.getByTestId(`login-demo-account-${username}`).waitFor({
    timeout: 15000,
  });
  await page.getByTestId(`login-demo-account-${username}`).click();
  await page.waitForTimeout(900);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(evidenceDir, `${name}.png`) });
}

function parseRgb(value) {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  return parts.slice(0, 3);
}
function luminance([r, g, b]) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
async function tokenColors(page, pairs) {
  return page.evaluate((tokenPairs) => {
    const out = {};
    for (const [name, bgToken, fgToken] of tokenPairs) {
      const probe = document.createElement("div");
      probe.style.position = "fixed";
      probe.style.visibility = "hidden";
      probe.style.backgroundColor = `var(${bgToken})`;
      probe.style.color = `var(${fgToken})`;
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      out[name] = {
        bg: cs.backgroundColor,
        fg: cs.color,
      };
      probe.remove();
    }
    return out;
  }, pairs);
}
async function scrollEvidence(page, testId) {
  return page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return null;
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
    const target = el.lastElementChild?.lastElementChild ?? el.lastElementChild;
    const rect = el.getBoundingClientRect();
    const targetRect = target?.getBoundingClientRect();
    return {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      overflowY: getComputedStyle(el).overflowY,
      // At the bottom of the scroll range the final content block's bottom edge
      // must be visible inside the scroll viewport.
      reachable: targetRect
        ? targetRect.bottom <= rect.bottom + 2 && targetRect.bottom > rect.top + 8
        : null,
      windowScrollY: window.scrollY,
      sidebarVisible: (() => {
        const nav = document.querySelector('nav[aria-label="Primary navigation"]');
        if (!nav) return null;
        const r = nav.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.width > 0;
      })(),
    };
  }, testId);
}

/* 1. Authentication discoverability, visibility toggle, sign-out redirect */
{
  const { context, page, errors } = await newPage();
  await page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
  const introSignIn = page.getByRole("link", { name: "Sign in", exact: true }).first();
  assert.equal(await introSignIn.isVisible(), true, "Intro must expose a Sign in link");
  assert.equal(
    await page.getByRole("link", { name: /Create account/i }).first().isVisible(),
    true,
    "Intro must expose account creation",
  );
  await introSignIn.click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await page.getByRole("heading", { name: "Sign in to Symposium" }).waitFor();
  // Demo mode auto-restores a fake default session asynchronously; wait for
  // that resolution, then explicitly sign out to reveal the form.
  await page.waitForTimeout(900);
  const signedInVisible = await page.getByTestId("login-signed-in").isVisible().catch(() => false);
  if (signedInVisible) {
    await page.getByTestId("login-sign-out").click();
  }
  await page.getByTestId("login-email").waitFor({ timeout: 15000 });
  assert.equal(await page.getByTestId("login-email").isVisible(), true);
  assert.equal(await page.getByTestId("login-password").isVisible(), true);
  assert.equal(
    await page.getByTestId("auth-mode-badge").textContent(),
    "Demo mode",
  );
  // Visibility toggle keeps the value and is keyboard operable.
  await page.getByTestId("login-password").fill("synthetic-passphrase");
  assert.equal(
    await page.getByTestId("login-password").getAttribute("type"),
    "password",
  );
  const toggle = page.getByTestId("login-password-visibility");
  assert.equal(await toggle.getAttribute("aria-label"), "Show password");
  await toggle.focus();
  await page.keyboard.press("Enter");
  assert.equal(
    await page.getByTestId("login-password").getAttribute("type"),
    "text",
  );
  assert.equal(
    await page.getByTestId("login-password").inputValue(),
    "synthetic-passphrase",
  );
  assert.equal(await toggle.getAttribute("aria-label"), "Hide password");
  await page.keyboard.press("Enter");
  assert.equal(
    await page.getByTestId("login-password").getAttribute("type"),
    "password",
  );
  await shot(page, "signin-form-toggle");

  // Register and recovery routes remain reachable from the sign-in footer.
  await page.getByRole("link", { name: "Create a demo account" }).click();
  await page.waitForURL(/\/register/, { timeout: 15000 });
  await page.getByRole("heading", { name: "Create a demo account" }).waitFor();
  assert.equal(await page.getByTestId("register-email").isVisible(), true);
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  await page.getByRole("link", { name: "Forgot passphrase?" }).click();
  await page.waitForURL(/\/reset-password/, { timeout: 15000 });
  await page.getByRole("heading", { name: "Request a recovery link" }).waitFor();
  // Unauthenticated protected route redirects to sign-in.
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await page.getByTestId("login-email").waitFor({ timeout: 15000 });

  // Sign in through the real mock form, then verify returning-user entry.
  await page.getByTestId("login-email").fill("avery@symposium.test");
  await page.getByTestId("login-password").fill("synthetic-passphrase");
  await page.getByTestId("login-submit").click();
  await page.waitForURL(/\/home/, { timeout: 20000 });
  await page.getByRole("heading", { name: /Welcome back, Avery/ }).waitFor();
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  await page.waitForURL(/\/home/, { timeout: 15000 });
  // Authenticated users visiting /login see the account panel, not a form.
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  assert.equal(await page.getByTestId("login-signed-in").isVisible(), true);
  assert.equal(await page.getByTestId("login-email").isVisible().catch(() => false), false);
  await page.getByTestId("login-sign-out").click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
  await page.getByTestId("login-email").waitFor({ timeout: 15000 });
  // Sign back in for following scenarios.
  await signInDemo(page, "avery.chen");
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /Welcome back/ }).waitFor();
  assert.deepEqual(errors, [], `Auth console errors: ${errors.join(" | ")}`);
  log("Sign-in route reachable from intro; sign-out, recovery, register, protected redirect and returning entry verified");
  await context.close();
}

/* 2. Profile & settings scrolling with wheel, keyboard and shell preservation */
{
  const { context, page, errors } = await newPage();
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-stat-observations").waitFor({ timeout: 20000 });
  const profileGeom = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="profile-scroll"]');
    const main = document.querySelector("main");
    return {
      exists: Boolean(el),
      overflowY: el ? getComputedStyle(el).overflowY : null,
      scrollHeight: el?.scrollHeight ?? 0,
      clientHeight: el?.clientHeight ?? 0,
      mainOverflow: main ? getComputedStyle(main).overflow : null,
      mainId: main?.id ?? null,
    };
  });
  assert.equal(profileGeom.exists, true);
  assert.equal(profileGeom.overflowY, "auto");
  assert.equal(profileGeom.mainOverflow, "hidden");
  assert.ok(
    profileGeom.scrollHeight > profileGeom.clientHeight + 20,
    `Profile must overflow its scroll region (${profileGeom.scrollHeight}/${profileGeom.clientHeight})`,
  );
  const box = await page.locator('[data-testid="profile-scroll"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(300);
  const wheeled = await page.locator('[data-testid="profile-scroll"]').evaluate((el) => el.scrollTop);
  assert.ok(wheeled > 100, `Profile wheel scroll failed (scrollTop ${wheeled})`);
  // Keyboard reaches the collections section at the bottom.
  await page.getByRole("link", { name: "Open research notebook" }).focus();
  await page.waitForTimeout(250);
  const bottom = await scrollEvidence(page, "profile-scroll");
  assert.equal(bottom.reachable, true);
  assert.equal(bottom.windowScrollY, 0);
  assert.equal(bottom.sidebarVisible, true);
  assert.equal(bottom.scrollTop > 0, true);
  await shot(page, "profile-bottom");
  // Focused bottom link is inside the viewport when tabbed/focused.
  const linkBox = await page.getByRole("link", { name: "Open research notebook" }).boundingBox();
  assert.ok(linkBox && linkBox.y >= 0 && linkBox.y + linkBox.height <= 900);

  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-version").waitFor({ timeout: 20000 });
  const settingsGeom = await page.locator('[data-testid="settings-scroll"]').evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  assert.equal(settingsGeom.overflowY, "auto");
  assert.ok(settingsGeom.scrollHeight > settingsGeom.clientHeight + 200);
  const settingsBox = await page.locator('[data-testid="settings-scroll"]').boundingBox();
  await page.mouse.move(
    settingsBox.x + settingsBox.width / 2,
    settingsBox.y + settingsBox.height / 2,
  );
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(300);
  const settingsWheeled = await page
    .locator('[data-testid="settings-scroll"]')
    .evaluate((el) => el.scrollTop);
  assert.ok(settingsWheeled > 150, `Settings wheel scroll failed (scrollTop ${settingsWheeled})`);
  const settingsBottom = await scrollEvidence(page, "settings-scroll");
  assert.equal(settingsBottom.reachable, true);
  assert.equal(settingsBottom.windowScrollY, 0);
  assert.equal(settingsBottom.sidebarVisible, true);
  await page.locator("#settings-cache-reuse").waitFor({ state: "attached" });
  await shot(page, "settings-bottom");

  // Dialog scroll lock cleanup: open the destructive dialog, close it, then scroll again.
  const bodyBefore = await page.evaluate(() => ({
    style: document.body.getAttribute("style"),
    pointerEvents: getComputedStyle(document.body).pointerEvents,
    overflow: getComputedStyle(document.body).overflow,
  }));
  await page.getByTestId("open-delete-account").click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(
    await dialog.evaluate((el) => getComputedStyle(el).overflowY),
    "auto",
    "Dialog content must own vertical scrolling",
  );
  assert.ok(
    (await dialog.boundingBox()).height <= 900,
    "Dialog must fit the viewport",
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForTimeout(350);
  const bodyAfter = await page.evaluate(() => ({
    style: document.body.getAttribute("style"),
    pointerEvents: getComputedStyle(document.body).pointerEvents,
    overflow: getComputedStyle(document.body).overflow,
    scrollLocked: document.body.hasAttribute("data-scroll-locked"),
  }));
  assert.equal(bodyAfter.pointerEvents, bodyBefore.pointerEvents);
  assert.equal(bodyAfter.overflow, bodyBefore.overflow);
  assert.equal((bodyAfter.style ?? "").trim(), (bodyBefore.style ?? "").trim());
  assert.equal(bodyAfter.scrollLocked, false, "Dialog left a stale body scroll lock");
  const scrollBefore = await page
    .locator('[data-testid="settings-scroll"]')
    .evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(250);
  const scrollAfter = await page
    .locator('[data-testid="settings-scroll"]')
    .evaluate((el) => el.scrollTop);
  assert.notEqual(scrollAfter, scrollBefore, "Scrolling must work after dialog close");
  assert.deepEqual(errors, [], `Scroll console errors: ${errors.join(" | ")}`);
  log("Profile and Settings scroll via wheel/keyboard, reach bottom content, keep shell fixed and restore dialog scroll locks");
  await context.close();
}

/* 3. Shared shell scrolling across content routes and graph independence */
{
  const { context, page, errors } = await newPage();
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByTestId("home-scroll").waitFor();
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="Workspace summary"] .numeric')?.textContent?.trim() !== "—",
  );
  const homeBox = await page.locator('[data-testid="home-scroll"]').boundingBox();
  await page.mouse.move(homeBox.x + 300, homeBox.y + 300);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(350);
  const homeScrollTop = await page
    .locator('[data-testid="home-scroll"]')
    .evaluate((el) => el.scrollTop);
  assert.ok(homeScrollTop > 200, `Home wheel scroll failed (${homeScrollTop})`);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  // Shell main stays the fixed clipping viewport for graph performance.
  assert.equal(
    await page.locator("main").first().evaluate((el) => getComputedStyle(el).overflow),
    "hidden",
  );

  await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
  await page.locator('[data-scroll-region]').first().waitFor();
  assert.equal(
    await page.locator('[data-scroll-region]').first().evaluate((el) => getComputedStyle(el).overflowY),
    "auto",
  );
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.locator('[data-scroll-region]').first().waitFor();
  assert.equal(
    await page.locator('[data-scroll-region]').first().evaluate((el) => getComputedStyle(el).overflowY),
    "auto",
  );

  await page.goto(`${baseUrl}/observations/${LOCKED_OBSERVATION}`, { waitUntil: "networkidle" });
  await page.getByTestId("stage2-locked").waitFor({ timeout: 20000 });
  const workspaceScroll = await page.locator('[data-scroll-region]').first().evaluate((el) => ({
    overflowY: getComputedStyle(el).overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  assert.equal(workspaceScroll.overflowY, "auto");
  assert.ok(workspaceScroll.scrollHeight > workspaceScroll.clientHeight + 40);
  await page.evaluate(() => {
    const el = document.querySelector('[data-scroll-region]');
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await page.waitForTimeout(300);
  assert.equal(
    await page.locator('[data-scroll-region]').first().evaluate((el) => el.scrollTop > 0),
    true,
  );
  const lastSectionReachable = await page.evaluate(() => {
    const el = document.querySelector('[data-scroll-region]');
    const rect = el.getBoundingClientRect();
    const last = el.querySelector("#revisions") ?? el.lastElementChild;
    const target = last.getBoundingClientRect();
    return { bottom: target.bottom, containerBottom: rect.bottom };
  });
  assert.ok(
    lastSectionReachable.bottom <= lastSectionReachable.containerBottom + 80,
    "Research workspace end must be reachable",
  );

  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.getByTestId("graph-page-status").waitFor({ timeout: 20000 });
  await page.waitForTimeout(700);
  const canvas = await page.locator(".react-flow__pane").first().boundingBox();
  assert.ok(canvas);
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.equal(
    await page.locator("main").first().evaluate((el) => getComputedStyle(el).overflow),
    "hidden",
  );
  assert.equal(await page.locator(".react-flow__minimap").isVisible(), true);
  assert.equal(await page.getByRole("button", { name: "Fit graph to screen" }).isVisible(), true);
  assert.deepEqual(errors, [], `Shell scroll console errors: ${errors.join(" | ")}`);
  log("Home, Notes, Checklist, Research workspace and Playground retain consistent shell scrolling and independent graph canvas");
  await context.close();
}

/* 4. Theme refinement, semantic tokens, contrast and persistence */
{
  const { context, page } = await newPage();
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-version").waitFor({ timeout: 20000 });
  const group = page
    .locator('section[aria-labelledby="appearance-heading"]')
    .getByRole("group", { name: "Appearance theme" });
  const expected = {
    Obsidian: { canvas: "rgb(0, 0, 0)", attr: "obsidian" },
    Pearl: { canvas: "rgb(255, 255, 255)", attr: "pearl" },
    Sand: { canvas: "rgb(229, 211, 184)", attr: "sand" },
  };
  const surfaces = new Set();
  for (const [name, exp] of Object.entries(expected)) {
    await group.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await page.waitForFunction(
      (attr) => document.documentElement.getAttribute("data-theme") === attr,
      exp.attr,
    );
    await page.waitForTimeout(250);
    const tokens = await tokenColors(page, [
      ["canvas", "--canvas", "--foreground"],
      ["muted", "--surface", "--muted-foreground"],
      ["subtle", "--surface", "--subtle-foreground"],
    ]);
    const canvasProbe = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--canvas)";
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const root = getComputedStyle(document.documentElement);
      return {
        color,
        focus: root.getPropertyValue("--focus-ring").trim(),
        tint: root.getPropertyValue("--tint").trim(),
        danger: root.getPropertyValue("--danger").trim(),
        dangerBorder: root.getPropertyValue("--danger-border").trim(),
        success: root.getPropertyValue("--success").trim(),
        successBorder: root.getPropertyValue("--success-border").trim(),
        warning: root.getPropertyValue("--warning").trim(),
        cardBg: getComputedStyle(document.querySelector(".surface-card")).backgroundColor,
        cardColor: getComputedStyle(document.querySelector(".surface-card")).color,
      };
    });
    assert.equal(canvasProbe.color, exp.canvas, `${name} canvas mismatch`);
    assert.ok(canvasProbe.focus.length > 0, `${name} focus token missing`);
    assert.ok(canvasProbe.tint.length > 0, `${name} tint token missing`);
    assert.ok(canvasProbe.danger.length > 0 && canvasProbe.dangerBorder.length > 0);
    assert.ok(canvasProbe.success.length > 0 && canvasProbe.successBorder.length > 0);
    assert.ok(canvasProbe.warning.length > 0);
    surfaces.add(canvasProbe.cardBg);
    for (const [key, pair] of Object.entries(tokens)) {
      const bg = parseRgb(pair.bg);
      const fg = parseRgb(pair.fg);
      assert.ok(bg && fg, `${name} ${key} unresolved`);
      const ratio = contrast(bg, fg);
      assert.ok(ratio >= 4.5, `${name} ${key} contrast ${ratio.toFixed(2)} < 4.5`);
    }
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("settings-version").waitFor({ timeout: 20000 });
    assert.equal(
      await page.evaluate(() => document.documentElement.getAttribute("data-theme")),
      exp.attr,
      `${name} theme did not persist`,
    );
  }
  assert.equal(surfaces.size, 3, "Theme surfaces must use distinct semantic backgrounds");
  await group.getByRole("button", { name: /^Obsidian/ }).click();
  await page.waitForTimeout(250);
  log("Obsidian, Pearl and Sand themes expose centralized tokens, exact canvases, WCAG contrast and persistence");
  await context.close();
}

/* 5. Reduced motion, keyboard navigation and dialog focus handling */
{
  const { context, page } = await newPage({ reducedMotion: "reduce" });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByTestId("home-scroll").waitFor();
  const motion = await page.evaluate(() => {
    const el = document.querySelector(".page-transition");
    const btn = document.querySelector('[data-testid="home-scroll"] button');
    return {
      transitionDuration: el ? getComputedStyle(el).animationDuration : null,
      reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
      btnDuration: btn ? getComputedStyle(btn).transitionDuration : null,
    };
  });
  assert.equal(motion.reduce, true);
  assert.ok(
    motion.transitionDuration && parseFloat(motion.transitionDuration) <= 0.01,
    `Reduced-motion route animation not disabled (${motion.transitionDuration})`,
  );
  // Keyboard: focus indicator and dialog focus trap / restore.
  const reveal = page.getByRole("link", { name: /Explore the Playground/ });
  await reveal.focus();
  await page.keyboard.press("Shift+Tab");
  const focusStyle = await page.evaluate(() => {
    const el = document.activeElement;
    const cs = getComputedStyle(el);
    return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, tag: el.tagName };
  });
  assert.notEqual(focusStyle.outlineStyle, "none", "Keyboard focus indicator missing");
  assert.notEqual(focusStyle.outlineWidth, "0px");
  // Quick capture dialog opens, traps focus and restores to trigger on Escape.
  const capture = page.locator('section[aria-labelledby="home-capture-heading"] button').first();
  await capture.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  for (let i = 0; i < 14; i += 1) {
    await page.keyboard.press("Tab");
    assert.equal(
      await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      true,
      "Focus escaped the dialog",
    );
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForTimeout(250);
  assert.equal(
    await page.evaluate(() => Boolean(document.activeElement?.closest('section[aria-labelledby="home-capture-heading"]'))),
    true,
    "Focus was not restored to the capture trigger",
  );
  log("Reduced-motion preferences disable route motion; keyboard focus indicators, dialog trap and Escape restore verified");
  await context.close();
}

/* 6. Stage 2 locked-state privacy and explicit reveal */
{
  const { context, page } = await newPage();
  await page.goto(`${baseUrl}/observations/${LOCKED_OBSERVATION}`, { waitUntil: "networkidle" });
  await page.getByTestId("stage2-locked").waitFor({ timeout: 20000 });
  const lockedState = await page.evaluate((canary) => {
    const html = document.documentElement.outerHTML;
    const storage = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      storage.push(`${key}=${localStorage.getItem(key)}`);
    }
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      storage.push(`${key}=${sessionStorage.getItem(key)}`);
    }
    const hiddenWithCanary = [...document.querySelectorAll("body *")].filter(
      (el) =>
        (el.hidden || el.getAttribute("aria-hidden") === "true" || getComputedStyle(el).display === "none") &&
        (el.textContent ?? "").includes(canary),
    ).length;
    return {
      htmlHasCanary: html.includes(canary),
      storageHasCanary: storage.join("\n").includes(canary),
      revealedPresent: Boolean(document.querySelector('[data-testid="stage2-revealed"]')),
      hiddenWithCanary,
      text: document.body.innerText,
    };
  }, CANARY);
  assert.equal(lockedState.htmlHasCanary, false, "Locked Stage 2 canary leaked in DOM/HTML");
  assert.equal(lockedState.storageHasCanary, false, "Locked Stage 2 canary leaked in storage");
  assert.equal(lockedState.revealedPresent, false);
  assert.equal(lockedState.hiddenWithCanary, 0, "Locked content must not be hidden via CSS");
  assert.ok(lockedState.text.includes("Stage 2 is locked"));
  assert.ok(lockedState.text.includes("Reveal"));
  await page.getByTestId("stage2-locked").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, "stage2-locked");
  await page.getByRole("button", { name: "Reveal Stage 2" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.match(
    await dialog.innerText(),
    /independent investigation comes first/i,
  );
  await page.getByTestId("reveal-stage2-confirm").click();
  await page.getByTestId("stage2-revealed").waitFor({ timeout: 20000 });
  await page.waitForTimeout(400);
  assert.equal(await page.getByTestId("stage2-locked").count(), 0);
  const revealedText = await page.getByTestId("stage2-revealed").innerText();
  assert.ok(revealedText.length > 20, "Revealed Stage 2 must render authorized content");
  const revealedDom = await page.evaluate(() => document.documentElement.outerHTML);
  assert.ok(revealedDom.includes("STAGE2_CANARY_DO_NOT_LEAK"), "Revealed content should be authorized and rendered");
  await shot(page, "stage2-revealed");
  log("Stage 2 remains absent from browser markup until explicit reveal; authorized content transitions in after confirmation");
  await context.close();
}

/* 7. Redesigned Home interaction checks */
{
  const { context, page, errors } = await newPage();
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: /Welcome back, Avery/ }).waitFor();
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="Workspace summary"] .numeric')?.textContent?.trim() !== "—",
  );
  await page.waitForTimeout(500);
  const home = await page.evaluate(() => {
    const summary = document.querySelector('[aria-label="Workspace summary"]');
    const cards = summary ? [...summary.children] : [];
    return {
      cardCount: document.querySelectorAll(".surface-card").length,
      summary: cards.map((card) => [
        card.children[0]?.textContent?.trim(),
        card.children[1]?.textContent?.trim(),
      ]),
      captureButtons: document.querySelectorAll(
        'section[aria-labelledby="home-capture-heading"] button',
      ).length,
      featured: document.querySelectorAll(
        'section[aria-labelledby="home-featured-heading"] li button',
      ).length,
      stickyGlass: document
        .querySelector('[data-testid="home-scroll"] .sticky')
        ?.className.includes("glass-chrome"),
      hasPrompt: document.body.innerText.includes("What are you curious about?"),
      hasFakeActivity: /AI suggests|Recommended for you|Generated insight/i.test(
        document.body.innerText,
      ),
      surfaceCardThemes: document.querySelector(".surface-card")
        ? getComputedStyle(document.querySelector(".surface-card")).backgroundColor
        : null,
    };
  });
  assert.ok(home.cardCount >= 8, `Home surface-card count ${home.cardCount}`);
  assert.deepEqual(home.summary, [
    ["Observations", "10"],
    ["Self-Observations", "4"],
    ["Connections", "8"],
    ["Self-Strings", "5"],
  ]);
  assert.equal(home.captureButtons, 4);
  assert.equal(home.featured, 6);
  assert.equal(home.stickyGlass, false);
  assert.equal(home.hasPrompt, true);
  assert.equal(home.hasFakeActivity, false);
  // Sticky header gains glass chrome and Playground action on scroll.
  await page.locator('[data-testid="home-scroll"]').evaluate((el) => {
    el.scrollTop = 420;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await page.waitForTimeout(450);
  const scrolledHeader = await page.evaluate(() => ({
    glass: document
      .querySelector('[data-testid="home-scroll"] .sticky')
      ?.className.includes("glass-chrome"),
    actions: [...document.querySelectorAll('[data-testid="home-scroll"] .sticky a')].filter((a) =>
      /Open Playground/.test(a.textContent ?? ""),
    ).length,
  }));
  assert.equal(scrolledHeader.glass, true);
  assert.equal(scrolledHeader.actions, 1);
  // Quick capture still opens the existing creation drawer.
  await page.locator('[data-testid="home-scroll"]').evaluate((el) => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll", { bubbles: true }));
  });
  await page.waitForTimeout(300);
  await page.locator('section[aria-labelledby="home-capture-heading"] button').first().click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.deepEqual(errors, [], `Home console errors: ${errors.join(" | ")}`);
  log("Redesigned Home preserves metrics, ranked starting points, quick capture, sticky glass header and honest empty states");
  await context.close();
}

/* 8. Responsive audit across representative viewports */
{
  const { context, page } = await newPage();
  const viewports = [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ];
  const routes = ["/home", "/profile", "/settings", "/notes", "/checklist", "/playground", "/intro"];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    for (const route of routes) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" });
      if (route === "/home") {
        await page.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 20000 });
        await page.waitForTimeout(450);
      } else if (route === "/profile") {
        await page.getByTestId("profile-stat-observations").waitFor({ timeout: 20000 });
      } else if (route === "/settings") {
        await page.getByTestId("settings-version").waitFor({ timeout: 20000 });
      } else if (route === "/intro") {
        await page.getByRole("button", { name: "Enter Symposium" }).waitFor({ timeout: 20000 });
      } else {
        await page.waitForTimeout(900);
      }
      const layout = await page.evaluate(() => {
        const vw = window.innerWidth;
        const clippedByScroll = (el) => {
          let node = el.parentElement;
          while (node && node !== document.body) {
            const cs = getComputedStyle(node);
            if (
              (cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.overflowX === "hidden") &&
              node.scrollWidth > node.clientWidth + 1
            ) {
              return true;
            }
            node = node.parentElement;
          }
          return false;
        };
        const offenders = [];
        for (const el of document.querySelectorAll("a, button, input, select, textarea, [role=tab]")) {
          if (el.closest(".react-flow") || el.closest('[aria-hidden="true"]') || clippedByScroll(el)) continue;
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > vw + 1.5 || rect.left < -1.5) {
            offenders.push({
              tag: el.tagName,
              label: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 32),
              left: Math.round(rect.left),
              right: Math.round(rect.right),
            });
          }
        }
        const scrollRegions = [...document.querySelectorAll("[data-scroll-region]")].map((el) => ({
          overflowX: getComputedStyle(el).overflowX,
          overflowY: getComputedStyle(el).overflowY,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
        return {
          vw,
          docScrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          offenders: offenders.slice(0, 4),
          scrollRegions,
        };
      });
      assert.ok(
        layout.docScrollWidth <= layout.vw + 1 && layout.bodyScrollWidth <= layout.vw + 1,
        `${route} at ${viewport.width}px overflows the document (${layout.docScrollWidth}/${layout.vw})`,
      );
      assert.deepEqual(
        layout.offenders,
        [],
        `${route} at ${viewport.width}px has clipped interactive controls: ${JSON.stringify(layout.offenders)}`,
      );
      for (const region of layout.scrollRegions) {
        assert.equal(region.overflowX === "hidden" || region.overflowX === "clip", true);
        assert.equal(region.overflowY, "auto");
      }
      if (route === "/playground" && viewport.width <= 390) {
        // Mobile HUD must remain keyboard/touch reachable without covering the page.
        const actions = page.getByTestId("graph-hud-actions");
        const strip = await actions.evaluate((el) => ({
          overflowX: getComputedStyle(el).overflowX,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
        assert.ok(["auto", "scroll"].includes(strip.overflowX));
        await actions.evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
        });
        const lastBox = await page.getByRole("button", { name: "Arrange graph layout" }).boundingBox();
        assert.ok(lastBox && lastBox.x >= 0 && lastBox.x + lastBox.width <= viewport.width + 2);
        assert.equal(await page.locator(".react-flow__minimap").isVisible(), false);
      }
      if ((route === "/profile" || route === "/settings") && viewport.width <= 390) {
        const testId = route === "/profile" ? "profile-scroll" : "settings-scroll";
        const proof = await scrollEvidence(page, testId);
        assert.equal(proof?.reachable, true, `${route} bottom not reachable at ${viewport.width}px`);
        assert.equal(proof?.windowScrollY, 0);
        if (route === "/profile") await shot(page, `mobile-profile-bottom-${viewport.width}`);
        if (route === "/settings") await shot(page, `mobile-settings-bottom-${viewport.width}`);
      }
      if (route === "/settings" && viewport.width <= 390) {
        // Dialog must fit inside small viewports and scroll internally.
        await page.getByTestId("open-delete-account").scrollIntoViewIfNeeded();
        await page.getByTestId("open-delete-account").click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        const box = await dialog.boundingBox();
        assert.ok(box && box.height <= viewport.height, `Dialog taller than ${viewport.height}px viewport`);
        assert.equal(await dialog.evaluate((el) => getComputedStyle(el).overflowY), "auto");
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await page.waitForTimeout(250);
      }
    }
  }
  log("Responsive layouts at 320–1920px avoid document overflow and clipped controls; mobile scroll, HUD and dialogs verified");
  await context.close();
}

/* 9. Auth mobile layout and overflow */
{
  const { context, page } = await newPage({ viewport: { width: 390, height: 844 } });
  await signOut(page);
  await page.waitForTimeout(300);
  const authLayout = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    vw: window.innerWidth,
    visibleThemeSwitchers: [...document.querySelectorAll('[role="group"][aria-label="Appearance theme"]')]
      .filter((el) => el.getBoundingClientRect().width > 0).length,
    h1: document.querySelector("h1")?.textContent,
    tagline: /learning across dimensions/i.test(document.body.innerText),
  }));
  assert.ok(authLayout.docScrollWidth <= authLayout.vw + 1);
  assert.equal(authLayout.visibleThemeSwitchers, 1);
  assert.equal(authLayout.h1, "Sign in to Symposium");
  assert.equal(authLayout.tagline, true);
  await shot(page, "mobile-signin");
  // Scroll to bottom of sign-in page; demo identities and footer reachable.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(250);
  assert.equal(
    await page.evaluate(() => window.scrollY > 0),
    true,
    "Sign-in page should scroll naturally on mobile",
  );
  log("Mobile sign-in layout fits 390px, exposes brand identity and one visible theme control");
  await context.close();
}

await browser.close();
console.log(`\nUI refinement verification passed: ${results.length} groups.`);
