import path from "node:path";
import fs from "node:fs";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SYMPOSIUM_URL ?? "http://localhost:3100";
const outDir = path.resolve(
  process.env.UI_REDESIGN_SHOT_DIR ??
    "../Symposium-Verification-Evidence/ui-redesign/before",
);
fs.mkdirSync(outDir, { recursive: true });

const THEME_KEY = "symposium.theme.v1";
const INTRO_COOKIE = "symposium_intro_seen";
const LOCKED_OBSERVATION = "10000000-0000-4000-8000-000000000001";

const browser = await chromium.launch({ channel: "chrome", headless: true });

async function newPage({ theme = "obsidian", viewport = { width: 1440, height: 900 }, introSeen = true } = {}) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(
    ({ key, value }) => {
      try {
        if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value);
      } catch {}
    },
    { key: THEME_KEY, value: theme },
  );
  if (introSeen) await context.addCookies([{ name: INTRO_COOKIE, value: "1", url: baseUrl }]);
  const page = await context.newPage();
  return { context, page };
}

async function shot(page, name) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log("SHOT", name);
}

async function signOut(page) {
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  if (await page.getByTestId("login-sign-out").isVisible().catch(() => false)) {
    await page.getByTestId("login-sign-out").click();
    await page.waitForTimeout(700);
  }
  await page.getByTestId("login-email").waitFor({ timeout: 15000 });
}

async function signIn(page, username) {
  await signOut(page);
  await page.getByTestId(`login-demo-account-${username}`).waitFor({ timeout: 15000 });
  await page.getByTestId(`login-demo-account-${username}`).click();
  await page.waitForTimeout(1000);
}

async function setTheme(page, theme) {
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
      document.documentElement.dataset.theme = value;
    },
    { key: THEME_KEY, value: theme },
  );
  await page.waitForTimeout(450);
}

// Intro in three themes
{
  const { context, page } = await newPage({
    theme: "obsidian",
    viewport: { width: 1440, height: 900 },
    introSeen: false,
  });
  for (const theme of ["obsidian", "pearl", "sand"]) {
    await page.goto(`${baseUrl}/intro`, { waitUntil: "networkidle" });
    await setTheme(page, theme);
    await shot(page, `intro-${theme}`);
  }
  await context.close();
}

// Signed-out login
{
  const { context, page } = await newPage();
  await signOut(page);
  await shot(page, "login-obsidian");
  await context.close();
}

// Home, profile, settings, notes, checklist, collections in themes
for (const theme of ["obsidian", "pearl", "sand"]) {
  const { context, page } = await newPage({ theme });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: /^Welcome back, / }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);
  await shot(page, `home-${theme}`);
  if (theme === "obsidian") {
    await page.locator('[data-testid="home-scroll"]').evaluate((el) => {
      el.scrollTop = el.scrollHeight * 0.55;
    });
    await shot(page, "home-obsidian-mid");
  }
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-scroll").waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await shot(page, `profile-${theme}`);
  if (theme === "obsidian") {
    await page.getByTestId("profile-scroll").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await shot(page, "profile-obsidian-bottom");
  }
  await page.goto(`${baseUrl}/settings`, { waitUntil: "networkidle" });
  await page.getByTestId("settings-scroll").waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await shot(page, `settings-${theme}`);
  if (theme === "obsidian") {
    await page.getByTestId("settings-scroll").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await shot(page, "settings-obsidian-bottom");
  }
  await page.goto(`${baseUrl}/notes`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, `notes-${theme}`);
  await page.goto(`${baseUrl}/checklist`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await shot(page, `checklist-${theme}`);
  await context.close();
}

// Playground canvas + sidebar states
{
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  await shot(page, "playground-canvas-obsidian");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.waitForTimeout(700);
  await shot(page, "playground-canvas-compact-sidebar");
  await page.getByRole("button", { name: "Expand sidebar" }).click();
  await page.waitForTimeout(700);
  await setTheme(page, "pearl");
  await shot(page, "playground-canvas-pearl");
  await setTheme(page, "sand");
  await shot(page, "playground-canvas-sand");
  await context.close();
}

// Research workspace locked + revealed + stage2
{
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/observations/${LOCKED_OBSERVATION}`, { waitUntil: "networkidle" });
  await page.getByTestId("observation-workspace").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1200);
  await shot(page, "research-obsidian-top");
  await page.locator('[data-testid="observation-workspace"] [data-scroll-region], [data-testid="observation-workspace"]').first().evaluate((el) => {
    el.scrollTop = el.scrollHeight * 0.35;
  }).catch(() => {});
  await page.waitForTimeout(500);
  await shot(page, "research-obsidian-locked");
  await page.getByTestId("stage2-locked").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, "research-obsidian-stage2-locked");
  await page.getByRole("button", { name: "Reveal Stage 2" }).click();
  await page.getByTestId("reveal-stage2-confirm").waitFor({ timeout: 10000 });
  await shot(page, "research-reveal-dialog");
  await page.getByTestId("reveal-stage2-confirm").click();
  await page.getByTestId("stage2-revealed").waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  await page.getByTestId("stage2-revealed").scrollIntoViewIfNeeded();
  await shot(page, "research-obsidian-stage2-revealed");
  await setTheme(page, "sand");
  await page.evaluate(() => {
    const region = document.querySelector('[data-testid="observation-workspace"] [data-scroll-region]');
    if (region) region.scrollTop = 0;
  });
  await shot(page, "research-sand-top");
  await context.close();
}

// Admin
{
  const { context, page } = await newPage({ theme: "obsidian" });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await signIn(page, "morgan.admin");
  await page.goto(`${baseUrl}/admin`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  await shot(page, "admin-obsidian-overview");
  await context.close();
}

// Mobile
{
  const { context, page } = await newPage({ theme: "obsidian", viewport: { width: 390, height: 844 } });
  await page.goto(`${baseUrl}/home`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1, name: /^Welcome back, / }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(900);
  await shot(page, "mobile-home-obsidian");
  await page.goto(`${baseUrl}/playground`, { waitUntil: "networkidle" });
  await page.locator('[aria-label="Graph counts"]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1000);
  await shot(page, "mobile-playground-obsidian");
  await page.goto(`${baseUrl}/profile`, { waitUntil: "networkidle" });
  await page.getByTestId("profile-scroll").waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  await shot(page, "mobile-profile-obsidian");
  await signOut(page);
  await shot(page, "mobile-login-obsidian");
  await context.close();
}

await browser.close();
console.log("DONE", outDir);
